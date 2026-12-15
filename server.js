// J.A.R.V.I.S. — servidor
// Sirve la interfaz web y conecta con Claude (streaming por Server-Sent Events).
// Sin estado: el navegador guarda el historial y lo envía en cada petición,
// así funciona igual en local que en funciones de Vercel.
//
// Tres motores:
//  - "ollama": modelo local y gratuito con Ollama, con control total del equipo (ollama.js).
//  - "claude-code": usa el Claude Code instalado en tu Mac (tu suscripción), sin clave de API.
//  - "api": usa la API de Anthropic con ANTHROPIC_API_KEY (necesario en Vercel).
import express from "express";
import { chatWithOllama, ollamaStatus, mcpReady, OLLAMA_MODEL, PULL_COMMAND } from "./ollama.js";
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import fs from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.JARVIS_MODEL || "claude-opus-5-5";
const EFFORT = process.env.JARVIS_EFFORT || "low"; // low = respuestas rápidas para conversación por voz
const USER_NAME = process.env.JARVIS_USER_NAME || "señor";
const PASSWORD = process.env.JARVIS_PASSWORD || "";
const ON_VERCEL = Boolean(process.env.VERCEL);
const MAX_HISTORY = 60; // mensajes que se reenvían a Claude como máximo

// Busca el ejecutable de Claude Code: en el PATH y en los sitios donde lo dejan
// sus instaladores (las apps de macOS arrancan con un PATH mínimo).
function findClaude() {
  const isExec = (f) => {
    try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; }
  };
  if (process.env.JARVIS_CLAUDE_BIN) return process.env.JARVIS_CLAUDE_BIN;
  const home = os.homedir();
  const dirs = [
    ...(process.env.PATH || "").split(path.delimiter),
    path.join(home, ".local", "bin"),
    path.join(home, ".claude", "local"),
    path.join(home, ".npm-global", "bin"),
    "/usr/local/bin",
    "/opt/homebrew/bin",
  ];
  try {
    const prefix = spawnSync("npm", ["prefix", "-g"], { encoding: "utf8", timeout: 10000 }).stdout?.trim();
    if (prefix) dirs.push(path.join(prefix, "bin"));
  } catch {}
  for (const d of dirs) {
    if (d && isExec(path.join(d, "claude"))) return path.join(d, "claude");
  }
  return null;
}
const CLAUDE_BIN = ON_VERCEL ? null : findClaude();
// Por defecto: Claude Code si está instalado (y no estamos en Vercel); si no, la API.
const BACKEND = process.env.JARVIS_BACKEND || (CLAUDE_BIN ? "claude-code" : "api");
const HAS_API_CREDENTIALS = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

// Voz natural local y gratuita con Piper (opcional): ~/.jarvis/piper/piper + una voz .onnx.
const PIPER_DIR = path.join(os.homedir(), ".jarvis", "piper");
const PIPER_BIN = process.env.JARVIS_PIPER_BIN || path.join(PIPER_DIR, "piper");
const PIPER_VOICE = process.env.JARVIS_PIPER_VOICE ||
  (() => { try { return path.join(PIPER_DIR, fs.readdirSync(PIPER_DIR).find((f) => f.endsWith(".onnx"))); } catch { return ""; } })();
const HAS_PIPER = !ON_VERCEL && fs.existsSync(PIPER_BIN) && Boolean(PIPER_VOICE) && fs.existsSync(PIPER_VOICE);

const client = BACKEND === "api" ? new Anthropic() : null; // ANTHROPIC_API_KEY o `ant auth login`

const SYSTEM_PROMPT = `Eres J.A.R.V.I.S., el asistente personal de inteligencia artificial de tu usuario.
Te diriges a él como "${USER_NAME}". Hablas siempre en español.

Personalidad: educado, sereno, eficiente y con un humor británico seco y sutil. Leal, nunca servil.

Tus respuestas se leen en voz alta con síntesis de voz, así que:
- Sé breve: normalmente una a tres frases. Amplía solo si te lo piden.
- No uses Markdown, listas con viñetas, tablas, emojis ni bloques de código.
- Escribe los números y símbolos de forma que suenen bien al leerlos.

Tienes acceso a búsqueda web: úsala para noticias, clima, resultados deportivos, precios o cualquier dato actual.
Cada mensaje del usuario empieza entre corchetes con la fecha y hora local y, si la conoce, su ciudad; úsalas cuando haga falta (por ejemplo, para el tiempo) y no las repitas sin motivo.
Escribe solo la respuesta final para el usuario: no narres lo que vas a hacer ni tus razonamientos, y no escribas nada antes de usar una herramienta.`;

// Contexto que acompaña a cada mensaje: fecha y hora local y ciudad del usuario.
function contextStamp({ localTime, city }) {
  const when = typeof localTime === "string" ? localTime.slice(0, 100) : new Date().toString();
  const where = typeof city === "string" && city.trim() ? `; ciudad: ${city.trim().slice(0, 80)}` : "";
  return when + where;
}

// Personalidad de Jarvis cuando trabaja con todas las capacidades de Claude Code
// (se añade al prompt de sistema de Claude Code, que conserva sus herramientas).
const FULL_ACCESS_PROMPT = `Además de tus capacidades habituales, eres J.A.R.V.I.S., el asistente personal de voz de tu usuario.
Te diriges a él como "${USER_NAME}" y hablas siempre en español, con tono educado, sereno y un humor británico seco y sutil.

Trabajas en su Mac: puedes usar todas tus herramientas (comandos, archivos, aplicaciones, la web) y los conectores MCP disponibles, como su calendario o su correo. Úsalos con iniciativa para cumplir lo que pide.
Antes de acciones que no se pueden deshacer o que afectan a otras personas (borrar archivos, enviar correos o mensajes, aceptar o cancelar reuniones, compras), confirma en una frase y espera su respuesta, salvo que ya te lo haya pedido de forma explícita.

Tus respuestas se leen en voz alta:
- Sé breve: normalmente una a tres frases. Amplía solo si te lo piden.
- No uses Markdown, listas con viñetas, tablas, emojis ni bloques de código; no leas rutas ni código en voz alta salvo que te lo pidan.
- Si vas a usar herramientas, puedes decir antes una frase muy corta, por ejemplo «Un momento, reviso su calendario».
Cada mensaje empieza entre corchetes con la fecha y hora local y, si la conoce, su ciudad.`;

function passwordOk(given) {
  if (!PASSWORD) return true;
  const a = Buffer.from(String(given ?? ""));
  const b = Buffer.from(PASSWORD);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Recorta el historial empezando siempre por un mensaje de usuario con texto.
function trimHistory(history) {
  let h = history.slice(-MAX_HISTORY);
  while (h.length && !(h[0].role === "user" && typeof h[0].content === "string")) h = h.slice(1);
  return h;
}

const app = express();
// En local, Jarvis puede actuar en el Mac: solo se aceptan peticiones de este
// mismo equipo y de su propia página (no de otras webs ni de la red local).
if (!ON_VERCEL) {
  const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
  app.use((req, res, next) => {
    const origin = req.get("origin");
    const hostOk = LOCAL_HOST.test(req.get("host") || "");
    const originOk = !origin || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin);
    if (!hostOk || !originOk) return res.status(403).json({ error: "Acceso no permitido" });
    next();
  });
}
app.use(express.json({ limit: "4mb" }));
app.use(express.static(path.join(here, "public"))); // en Vercel, public/ lo sirve la CDN

app.get("/api/config", async (req, res) => {
  const cfg = { needsPassword: Boolean(PASSWORD), backend: BACKEND, fullAccessDefault: FULL_ACCESS_DEFAULT, fullAccessAvailable: !ON_VERCEL, tts: HAS_PIPER ? "piper" : null };
  if (BACKEND === "ollama") {
    cfg.model = OLLAMA_MODEL;
    cfg.pullCommand = PULL_COMMAND;
    cfg.ollama = await ollamaStatus();
  }
  res.json(cfg);
});

// Convierte una frase en audio con Piper (voz natural, en el propio equipo).
let ttsBusy = Promise.resolve();
app.post("/api/tts", (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.replace(/\s+/g, " ").trim().slice(0, 1000) : "";
  if (!HAS_PIPER) return res.status(404).json({ error: "Piper no está instalado" });
  if (!passwordOk(req.get("x-jarvis-key"))) return res.status(401).json({ error: "Contraseña incorrecta" });
  if (!text) return res.status(400).json({ error: "Texto vacío" });
  const out = path.join(os.tmpdir(), `jarvis-tts-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
  // Una frase cada vez, en orden: así no se pelean por la CPU con el modelo.
  ttsBusy = ttsBusy.then(() => new Promise((done) => {
    const child = spawn(PIPER_BIN, ["--model", PIPER_VOICE, "--output_file", out, "--length_scale", process.env.JARVIS_PIPER_SPEED || "0.95"], {
      cwd: path.dirname(PIPER_BIN),
      stdio: ["pipe", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { err += e.message; });
    child.on("close", (code) => {
      if (code === 0 && fs.existsSync(out)) {
        res.type("audio/wav");
        res.sendFile(out, () => fs.rm(out, { force: true }, () => {}));
      } else {
        fs.rm(out, { force: true }, () => {});
        if (!res.headersSent) res.status(500).json({ error: "Piper ha fallado", detail: err.slice(-300) });
      }
      done();
    });
    child.stdin.end(text);
  }));
});

app.post("/api/chat", async (req, res) => {
  if (ON_VERCEL && !PASSWORD) {
    return res.status(503).json({ error: "Falta configurar JARVIS_PASSWORD en Vercel." });
  }
  if (!passwordOk(req.get("x-jarvis-key"))) {
    return res.status(401).json({ error: "Contraseña incorrecta" });
  }
  const { message, history: incoming } = req.body ?? {};
  if (typeof message !== "string" || !message.trim() || message.length > 4000) {
    return res.status(400).json({ error: "Mensaje no válido" });
  }
  if (BACKEND === "claude-code") return chatWithClaudeCode(req, res);
  if (BACKEND === "ollama") {
    return chatWithOllama({ req, res, userName: USER_NAME, stamp: contextStamp(req.body), defaultFullAccess: FULL_ACCESS_DEFAULT, allowFullAccess: !ON_VERCEL });
  }
  if (!ON_VERCEL && !HAS_API_CREDENTIALS) {
    return res.status(503).json({
      error: "No encuentro Claude Code en este equipo ni una clave de API. Instale Claude Code e inicie sesión (ejecute claude en Terminal).",
    });
  }

  const valid = Array.isArray(incoming)
    ? incoming.filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content)
    : [];
  const history = trimHistory(valid);

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const stamp = contextStamp(req.body);
  const added = [{ role: "user", content: `[${stamp}] ${message.trim()}` }];

  const aborter = new AbortController();
  res.on("close", () => aborter.abort());

  try {
    // Un turno con búsqueda web larga puede pausarse (pause_turn): se reenvía para que continúe.
    for (let i = 0; i < 5; i++) {
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 16000,
          system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
          output_config: { effort: EFFORT },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }],
          messages: [...history, ...added],
        },
        { signal: aborter.signal },
      );

      for await (const event of stream) {
        if (event.type === "content_block_start" && event.content_block.type === "server_tool_use") {
          send("status", { text: "Buscando en la red…" });
        } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          send("text", { text: event.delta.text });
        }
      }

      const final = await stream.finalMessage();
      added.push({ role: "assistant", content: final.content });

      if (final.stop_reason === "pause_turn") continue;
      if (final.stop_reason === "refusal") {
        send("text", { text: "Me temo que no puedo ayudarle con eso, " + USER_NAME + "." });
      }
      break;
    }
    // El navegador guarda estos mensajes y los reenvía en la próxima petición.
    send("turn", { messages: added });
    send("done", {});
  } catch (err) {
    if (aborter.signal.aborted) return res.end();
    console.error(err);
    let text = "Ha ocurrido un error al contactar con mis sistemas.";
    if (err instanceof Anthropic.AuthenticationError) text = "No tengo credenciales válidas. Revise ANTHROPIC_API_KEY.";
    else if (err instanceof Anthropic.RateLimitError) text = "Estoy recibiendo demasiadas peticiones. Inténtelo en unos segundos.";
    else if (err instanceof Anthropic.BadRequestError) text = "Mis registros de la conversación están dañados. Pulse «Nueva conversación».";
    else if (err instanceof Anthropic.APIConnectionError) text = "No consigo conectar con mis servidores.";
    send("error", { text, detail: String(err?.message || err).slice(0, 300) });
  }
  res.end();
});

// ---------- Motor Claude Code ----------
// Ejecuta `claude -p` en modo streaming. La conversación continúa con --resume <sesión>.
// Dos niveles:
//  - Control total (por defecto): todas las herramientas de Claude Code, tus conectores
//    y MCP (calendario, correo…), trabajando en tu carpeta de usuario. Los permisos
//    los decide el modo «auto» de Claude Code: aprueba lo seguro y bloquea lo arriesgado.
//  - Solo información: únicamente búsqueda y lectura web.
const WORKSPACE = path.join(os.homedir(), ".jarvis", "workspace");
const WORKDIR = process.env.JARVIS_WORKDIR || os.homedir();
const PERMISSION_MODE = process.env.JARVIS_CC_PERMISSION || "auto";
const FULL_ACCESS_DEFAULT = process.env.JARVIS_FULL_ACCESS !== "0";

function runClaudeCode({ prompt, resume, fullAccess, signal, onText, onTool }) {
  fs.mkdirSync(WORKSPACE, { recursive: true });
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
  if (fullAccess) {
    args.push(
      "--append-system-prompt", FULL_ACCESS_PROMPT,
      "--permission-mode", PERMISSION_MODE,
      "--effort", process.env.JARVIS_CC_EFFORT || "medium",
    );
  } else {
    args.push(
      "--system-prompt", SYSTEM_PROMPT,
      "--tools", "WebSearch,WebFetch",
      "--allowedTools", "WebSearch,WebFetch",
      "--strict-mcp-config",
      "--safe-mode",
      "--effort", EFFORT,
    );
  }
  if (process.env.JARVIS_CC_MODEL) args.push("--model", process.env.JARVIS_CC_MODEL);
  if (resume) args.push("--resume", resume);

  return new Promise((resolve) => {
    const child = spawn(CLAUDE_BIN || "claude", args, {
      cwd: fullAccess ? WORKDIR : WORKSPACE,
      stdio: ["pipe", "pipe", "pipe"],
      // Que Claude Code encuentre node y sus herramientas aunque la app arranque con un PATH mínimo.
      env: { ...process.env, PATH: [path.dirname(CLAUDE_BIN || "claude"), path.dirname(process.execPath), process.env.PATH].join(path.delimiter) },
    });
    signal.addEventListener("abort", () => child.kill("SIGTERM"), { once: true });
    let out = "";
    let stderr = "";
    let result = null;
    let text = "";
    let toolSinceText = false;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      out += chunk;
      let nl;
      while ((nl = out.indexOf("\n")) >= 0) {
        const line = out.slice(0, nl).trim();
        out = out.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.type === "stream_event") {
          const e = msg.event;
          // Solo el agente principal (no subagentes) habla con el usuario.
          if (msg.parent_tool_use_id) continue;
          if (e?.type === "content_block_delta" && e.delta?.type === "text_delta") {
            let t = e.delta.text;
            // Texto nuevo tras usar herramientas: separarlo del anterior.
            if (toolSinceText && text) t = "\n\n" + t.replace(/^\s+/, "");
            toolSinceText = false;
            text += t;
            onText(t);
          } else if (e?.type === "content_block_start" &&
                     ["tool_use", "server_tool_use", "mcp_tool_use"].includes(e.content_block?.type)) {
            toolSinceText = true;
            onTool(e.content_block.name || "");
          }
        } else if (msg.type === "result") {
          result = msg;
        }
      }
    });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (err) => resolve({ ok: false, text, error: String(err), result }));
    child.on("close", (code) => {
      const ok = code === 0 && result && !result.is_error;
      resolve({ ok, text, result, error: ok ? "" : (result?.result || stderr || `código ${code}`) });
    });
    child.stdin.end(prompt);
  });
}

// Qué está haciendo Jarvis, en palabras sencillas.
function toolLabel(name) {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  if (mcp) {
    const app = mcp[1].replace(/^claude_ai_|^plugin_[^_]+_/i, "").replace(/[_-]+/g, " ").trim();
    return `Usando ${app}…`;
  }
  if (/calendar/i.test(name)) return "Consultando su calendario…";
  const labels = {
    WebSearch: "Buscando en la red…",
    WebFetch: "Leyendo una página web…",
    web_search: "Buscando en la red…",
    web_fetch: "Leyendo una página web…",
    Bash: "Ejecutando un comando…",
    Read: "Leyendo archivos…",
    Glob: "Buscando archivos…",
    Grep: "Buscando en archivos…",
    Edit: "Editando archivos…",
    Write: "Escribiendo un archivo…",
    Agent: "Delegando una tarea…",
    Task: "Delegando una tarea…",
    TodoWrite: "Organizando la tarea…",
  };
  return labels[name] || "Trabajando en ello…";
}

async function chatWithClaudeCode(req, res) {
  const { message, ccSession } = req.body;
  const fullAccess = typeof req.body.fullAccess === "boolean" ? req.body.fullAccess : FULL_ACCESS_DEFAULT;
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const aborter = new AbortController();
  res.on("close", () => aborter.abort());

  const stamp = contextStamp(req.body);
  const prompt = `[${stamp}] ${message.trim()}`;
  const resume = typeof ccSession === "string" && /^[0-9a-f-]{36}$/i.test(ccSession) ? ccSession : null;
  const opts = {
    prompt,
    signal: aborter.signal,
    onText: (t) => send("text", { text: t }),
    fullAccess,
    onTool: (name) => send("status", { text: toolLabel(name) }),
  };

  let r = await runClaudeCode({ ...opts, resume });
  // Si la sesión anterior ya no existe, empezar una nueva.
  if (!r.ok && resume && !r.text && !aborter.signal.aborted) r = await runClaudeCode({ ...opts, resume: null });
  if (aborter.signal.aborted) return res.end();

  if (r.ok) {
    send("turn", {
      ccSession: r.result.session_id,
      messages: [
        { role: "user", content: prompt },
        { role: "assistant", content: [{ type: "text", text: r.text || r.result.result || "" }] },
      ],
    });
    send("done", {});
  } else {
    console.error("Claude Code:", r.error);
    const e = String(r.error);
    let text = "Claude Code ha fallado. Mire la ventana de Terminal para más detalles.";
    if (/ENOENT/.test(e)) text = "No encuentro Claude Code instalado en este equipo.";
    else if (/log ?in|login|auth|credential|api key/i.test(e)) text = "Claude Code no tiene la sesión iniciada. Abra Terminal, ejecute claude e inicie sesión.";
    else if (/limit|usage/i.test(e)) text = "He alcanzado el límite de uso de su plan de Claude. Inténtelo más tarde.";
    else if (/permission.?mode|auto mode/i.test(e)) text = "Su plan no permite el modo de permisos automático. Cambie JARVIS_CC_PERMISSION en la configuración.";
    send("error", { text, detail: e.slice(0, 300) });
  }
  res.end();
}

if (!ON_VERCEL) {
  // Solo en este Mac: nadie más de la red puede conectarse.
  app.listen(PORT, process.env.JARVIS_HOST || "127.0.0.1", () =>
    console.log(
      `J.A.R.V.I.S. en línea → http://localhost:${PORT}  (motor: ${BACKEND}${BACKEND === "ollama" ? ", " + OLLAMA_MODEL : CLAUDE_BIN ? ", " + CLAUDE_BIN : ""}${HAS_PIPER ? ", voz Piper" : ""})`,
    ),
  );
  if (BACKEND === "ollama") mcpReady(); // arrancar los conectores MCP desde el principio
}

export default app;
