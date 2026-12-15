// Motor Ollama: Jarvis gratis y local, con sus propias herramientas (sin Claude).
// El modelo (por defecto Lexi 8B, una versión sin censura de Llama 3.1) corre en tu equipo con Ollama y llama a herramientas
// que ejecuta este servidor: comandos, archivos, aplicaciones, web, tiempo y,
// opcionalmente, servidores MCP configurados en ~/.jarvis/mcp.json.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

export const OLLAMA_URL = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "").replace(/^(?!https?:\/\/)/, "http://");
export const OLLAMA_MODEL = process.env.JARVIS_OLLAMA_MODEL || "lexi:8b";
// Modelos que no están en la biblioteca de Ollama: se descargan de Hugging Face y se renombran.
const MODEL_SOURCES = { "lexi:8b": "hf.co/bartowski/Llama-3.1-8B-Lexi-Uncensored-V2-GGUF:Q4_K_M" };
export const PULL_COMMAND = MODEL_SOURCES[OLLAMA_MODEL]
  ? `ollama pull ${MODEL_SOURCES[OLLAMA_MODEL]} && ollama cp ${MODEL_SOURCES[OLLAMA_MODEL]} ${OLLAMA_MODEL}`
  : `ollama pull ${OLLAMA_MODEL}`;
const THINK = process.env.JARVIS_OLLAMA_THINK === "1"; // pensar mejora tareas difíciles, pero tarda más
const NUM_CTX = Number(process.env.JARVIS_OLLAMA_CTX) || 8192;
const MAX_STEPS = 10; // rondas de herramientas por petición
const MAX_HISTORY = 30;
const HOME = os.homedir();
const WORKDIR = process.env.JARVIS_WORKDIR || HOME;
const IS_MAC = process.platform === "darwin";
const OS_NAME = IS_MAC ? "Mac (macOS)" : "Linux";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export function ollamaPrompt(userName, fullAccess) {
  const base = `Eres J.A.R.V.I.S., el asistente personal de inteligencia artificial de tu usuario.
Te diriges a él como "${userName}". Hablas siempre en español, con tono educado, sereno y un humor británico seco y sutil.

Tus respuestas se leen en voz alta:
- Sé breve: normalmente una a tres frases. Amplía solo si te lo piden.
- No uses Markdown, listas, tablas, emojis ni bloques de código; no leas rutas ni código salvo que te lo pidan.
- Escribe los números y símbolos de forma que suenen bien al leerlos.
Cada mensaje del usuario empieza entre corchetes con la fecha y hora local y, si la conoce, su ciudad; úsalas cuando haga falta.
Para datos actuales (noticias, precios, resultados, el tiempo) usa tus herramientas en lugar de inventar. Si los resultados de buscar_web no traen la respuesta, abre con leer_web la página más prometedora (por ejemplo, la de noticias) antes de contestar. Si aun así no lo sabes, dilo.`;
  if (!fullAccess) return base;
  return `${base}

Trabajas en el ordenador ${OS_NAME} de tu usuario (carpeta personal: ${HOME}) y tienes control total mediante herramientas: ejecutar comandos, leer y escribir archivos, abrir aplicaciones y páginas, buscar en la web y los conectores configurados. Úsalas con iniciativa para cumplir lo que pide, comprobando el resultado.
Para consultar información o hacer cosas inofensivas (ver la memoria o el disco, abrir una aplicación o una web, buscar, leer archivos, subir el volumen) actúa directamente, sin pedir permiso: por ejemplo, si te preguntan por la memoria, llama a ejecutar_comando con ${IS_MAC ? "«top -l 1 | grep PhysMem»" : "«free -h»"}.${IS_MAC ? "\nPara el calendario, los recordatorios, la música o el correo del Mac usa AppleScript con ejecutar_comando (osascript), por ejemplo con la app Calendario." : ""}
Para usar una herramienta, llámala de verdad; nunca escribas la llamada como texto.
Antes de algo que no se puede deshacer o que afecta a otras personas (borrar o sobrescribir archivos, enviar mensajes o correos, instalar o desinstalar programas, apagar o reiniciar), describe la acción en una frase y pregunta si quiere que la hagas. Hazla solo cuando te diga que sí. Si una herramienta responde «PENDIENTE DE CONFIRMACIÓN», no se ha hecho nada: pregunta y espera.
No puedes usar sudo: si algo necesita permisos de administrador, dile el comando para que lo ejecute él.`;
}

// ---------- Herramientas ----------
const clip = (s, n = 6000) => (s.length > n ? s.slice(0, n) + `\n…(recortado, ${s.length - n} caracteres más)` : s);
const resolvePath = (p) => {
  const s = String(p || "").trim();
  if (!s) return WORKDIR;
  if (s === "~" || s.startsWith("~/")) return path.join(HOME, s.slice(1));
  return path.resolve(WORKDIR, s);
};

function runShell(command, { timeout = 60000, cwd = WORKDIR } = {}) {
  return new Promise((resolve) => {
    const child = spawn("bash", ["-lc", command], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, SUDO_ASKPASS: "/bin/false", DEBIAN_FRONTEND: "noninteractive" },
      detached: true,
    });
    let out = "";
    const add = (d) => { if (out.length < 200000) out += d; };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, "SIGKILL"); } catch {}
      out += `\n(se detuvo tras ${timeout / 1000} s)`;
    }, timeout);
    child.on("error", (e) => { clearTimeout(timer); resolve(`Error: ${e.message}`); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(clip(`${out.trim() || "(sin salida)"}\n[código de salida: ${code}]`, 8000));
    });
  });
}

// Comandos que nunca se ejecutan sin más (el modelo debe pedírselos al usuario).
const BLOCKED = [
  [/\bsudo\b|\bsu\s+-|\bpkexec\b/, "necesita permisos de administrador; dale el comando al usuario para que lo ejecute él"],
  [/\brm\s+(-[a-z]*\s+)*(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)[a-z]*\s+(\/|~|\$HOME)\s*($|[;&|])/i, "borraría todo el sistema o la carpeta personal"],
  [/\bmkfs\b|\bdd\s+[^|]*of=\/dev\/|>\s*\/dev\/sd|:\(\)\s*\{\s*:\|:&\s*\};:/, "podría destruir datos del disco"],
  [/\b(shutdown|poweroff|reboot|halt)\b|systemctl\s+(poweroff|reboot|halt|suspend)/, "apagaría o reiniciaría el equipo; pide confirmación y que lo haga el usuario"],
];

// Acciones que el servidor no deja hacer hasta que el usuario dice «sí» (los modelos
// pequeños no siempre respetan la orden de preguntar antes).
const RISKY = /\b(rm|rmdir|unlink|shred|truncate|dd|mkfs\S*|wipefs|chown|kill|killall|pkill|crontab\s+-r)\b|\bmv\s|\bchmod\s+-R|\b(apt|apt-get|dnf|yum|pacman|snap|flatpak|pip3?|npm|pipx)\s+(remove|purge|autoremove|uninstall|erase|-R)|\bgit\s+(reset|clean|push|checkout\s+--)|\b(sendmail|mail|mutt)\b|(^|[^>&0-9])>\s*(?!\/dev\/null)[^\s>&]/;
const CONFIRM = /^\s*(\[[^\]]*\]\s*)?(s[ií]|hazlo|h[aá]galo|adelante|confirmo|confirmado|vale|de acuerdo|ok|okay|claro|por supuesto|proceda|procede|adelante con ello|s[ií],? por favor)(?=$|[\s,.;:!¡?¿])/i;
const needsConfirm = (what) => `PENDIENTE DE CONFIRMACIÓN, no se ha hecho nada: ${what}. Explica al usuario en una frase qué vas a hacer y pregúntale si quiere que lo hagas. Cuando responda que sí, vuelve a llamar a la herramienta.`;

async function webGet(url, { timeout = 15000, headers = {}, method = "GET", body } = {}) {
  const r = await fetch(url, {
    method,
    body,
    headers: { "User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9", ...headers },
    signal: AbortSignal.timeout(timeout),
    redirect: "follow",
  });
  return r;
}

const decodeEntities = (s) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const stripTags = (s) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|head|nav|footer|form)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  ).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

async function searchDuckDuckGo(q) {
  const r = await webGet("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ q, kl: "es-es" }),
  });
  const html = await r.text();
  const out = [];
  const re = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && out.length < 6) {
    let url = decodeEntities(m[1]);
    const u = /[?&]uddg=([^&]+)/.exec(url);
    if (u) url = decodeURIComponent(u[1]);
    out.push({ title: stripTags(m[2]), url, snippet: stripTags(m[3]) });
  }
  return out;
}

async function searchBing(q) {
  const r = await webGet(`https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=es&cc=ES`);
  const html = await r.text();
  const out = [];
  for (const part of html.split('<li class="b_algo"').slice(1)) {
    const a = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(part);
    if (!a) continue;
    let url = decodeEntities(a[1]);
    const u = /[?&]u=a1([^&]+)/.exec(url);
    if (u) {
      try { url = Buffer.from(u[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); } catch {}
    }
    const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(part) || /class="b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(part);
    out.push({ title: stripTags(a[2]), url, snippet: p ? stripTags(p[1]) : "" });
    if (out.length >= 6) break;
  }
  return out;
}

async function searchSearx(q) {
  const base = process.env.JARVIS_SEARXNG_URL.replace(/\/+$/, "");
  const r = await webGet(`${base}/search?q=${encodeURIComponent(q)}&format=json&language=es`);
  const j = await r.json();
  return (j.results || []).slice(0, 6).map((x) => ({ title: x.title, url: x.url, snippet: x.content || "" }));
}

async function webSearch(q) {
  const engines = process.env.JARVIS_SEARXNG_URL ? [searchSearx, searchDuckDuckGo, searchBing] : [searchDuckDuckGo, searchBing];
  for (const engine of engines) {
    try {
      const res = await engine(q);
      if (res.length) return res.map((x, i) => `${i + 1}. ${x.title}\n${x.url}\n${x.snippet}`).join("\n\n");
    } catch {}
  }
  return "No he obtenido resultados de búsqueda (puede que no haya conexión).";
}

async function weather(place) {
  const r = await webGet(`https://wttr.in/${encodeURIComponent(place || "")}?format=j1&lang=es`);
  const j = await r.json();
  const c = j.current_condition?.[0];
  const area = j.nearest_area?.[0];
  const where = area ? `${area.areaName?.[0]?.value}, ${area.country?.[0]?.value}` : place;
  const desc = (c?.lang_es?.[0]?.value || c?.weatherDesc?.[0]?.value || "").trim();
  const days = (j.weather || []).slice(0, 3).map((d) => {
    const rain = Math.max(...(d.hourly || []).map((h) => Number(h.chanceofrain) || 0));
    return `${d.date}: mínima ${d.mintemp}°C, máxima ${d.maxtemp}°C, probabilidad de lluvia ${rain}%`;
  });
  return `Lugar: ${where}\nAhora: ${desc}, ${c?.temp_C}°C (sensación ${c?.FeelsLikeC}°C), humedad ${c?.humidity}%, viento ${c?.windspeedKmph} km/h\n${days.join("\n")}`;
}

async function openTarget(target) {
  const t = String(target || "").trim();
  if (!t) return "Falta qué abrir.";
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^www\./i.test(t);
  const isPath = !isUrl && (t.startsWith("/") || t.startsWith("~") || fs.existsSync(resolvePath(t)));
  if (IS_MAC) {
    // macOS: open abre webs y archivos; open -a, aplicaciones por su nombre.
    const what = isUrl ? (t.startsWith("www.") ? "https://" + t : t) : isPath ? resolvePath(t) : null;
    const r = await runShell(what ? `open ${JSON.stringify(what)}` : `open -a ${JSON.stringify(t)}`, { timeout: 15000 });
    return /código de salida: 0/.test(r) ? `Abriendo ${t}.` : `No he podido abrir ${t}: ${r}`;
  }
  let cmd, args;
  if (isUrl) [cmd, args] = ["xdg-open", [t.startsWith("www.") ? "https://" + t : t]];
  else if (isPath) [cmd, args] = ["xdg-open", [resolvePath(t)]];
  else {
    // Una aplicación: por su .desktop (gtk-launch) o como programa.
    const name = t.toLowerCase().replace(/\s+/g, "-");
    const desktop = [
      "/usr/share/applications", "/usr/local/share/applications",
      path.join(HOME, ".local/share/applications"), "/var/lib/snapd/desktop/applications",
      "/var/lib/flatpak/exports/share/applications",
    ].flatMap((d) => { try { return fs.readdirSync(d).map((f) => path.join(d, f)); } catch { return []; } })
      .find((f) => f.endsWith(".desktop") && path.basename(f, ".desktop").toLowerCase().includes(name));
    if (desktop) [cmd, args] = ["gtk-launch", [path.basename(desktop)]];
    else [cmd, args] = ["bash", ["-lc", `command -v ${JSON.stringify(t)} >/dev/null && exec ${JSON.stringify(t)}`]];
  }
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", cwd: HOME });
    child.on("error", () => {});
    child.unref();
    return `Abriendo ${t}.`;
  } catch (e) {
    return `No he podido abrir ${t}: ${e.message}`;
  }
}

const fn = (name, description, properties = {}, required = Object.keys(properties)) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
const str = (description) => ({ type: "string", description });

const LOCAL_TOOLS = {
  buscar_web: {
    info: fn("buscar_web", "Busca en internet. Úsala para noticias, precios, resultados o cualquier dato actual.", { consulta: str("Qué buscar") }),
    label: "Buscando en la red…",
    run: ({ consulta }) => webSearch(String(consulta || "")),
  },
  leer_web: {
    info: fn("leer_web", "Descarga una página web y devuelve su texto.", { url: str("Dirección de la página") }),
    label: "Leyendo una página web…",
    run: async ({ url }) => {
      const r = await webGet(String(url));
      const type = r.headers.get("content-type") || "";
      const body = await r.text();
      return clip(type.includes("html") ? htmlToText(body) : body, 8000);
    },
  },
  tiempo: {
    info: fn("tiempo", "Tiempo actual y previsión de 3 días de un lugar.", { lugar: str("Ciudad o lugar") }),
    label: "Consultando el tiempo…",
    run: ({ lugar }) => weather(String(lugar || "")),
  },
};

const FULL_TOOLS = {
  ejecutar_comando: {
    info: fn("ejecutar_comando", `Ejecuta un comando de bash en el ordenador ${OS_NAME} del usuario y devuelve su salida. Sirve para casi todo: información del sistema, programas, archivos, red, ${IS_MAC ? "volumen (osascript -e \"set volume output volume 50\"), notificaciones (osascript -e 'display notification \"…\"'), calendario y apps (osascript)" : "volumen (pactl/amixer), notificaciones (notify-send)"}, etc. Para lanzar programas gráficos usa abrir.`, { comando: str("Comando de bash") }),
    label: "Ejecutando un comando…",
    run: ({ comando }, ctx) => {
      const c = String(comando || "");
      for (const [re, why] of BLOCKED) if (re.test(c)) return `No ejecutado: ${why}.`;
      if (RISKY.test(c) && !ctx.confirmed) return needsConfirm(`el comando «${c}» puede borrar, sobrescribir o cambiar cosas`);
      return runShell(c);
    },
  },
  abrir: {
    info: fn("abrir", "Abre una página web, un archivo, una carpeta o una aplicación (por ejemplo: https://youtube.com, ~/Documentos, firefox, spotify, calculadora).", { que: str("URL, ruta o nombre de la aplicación") }),
    label: "Abriendo…",
    run: ({ que }) => openTarget(que),
  },
  leer_archivo: {
    info: fn("leer_archivo", "Lee un archivo de texto.", { ruta: str("Ruta del archivo") }),
    label: "Leyendo archivos…",
    run: ({ ruta }) => clip(fs.readFileSync(resolvePath(ruta), "utf8"), 10000),
  },
  escribir_archivo: {
    info: fn("escribir_archivo", "Crea o sobrescribe un archivo de texto con el contenido dado.", { ruta: str("Ruta del archivo"), contenido: str("Texto completo del archivo") }),
    label: "Escribiendo un archivo…",
    run: ({ ruta, contenido }, ctx) => {
      const p = resolvePath(ruta);
      if (fs.existsSync(p) && !ctx.confirmed) return needsConfirm(`el archivo ${p} ya existe y se sobrescribiría`);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, String(contenido ?? ""));
      return `Guardado en ${p}.`;
    },
  },
  borrar: {
    info: fn("borrar", "Mueve un archivo o una carpeta a la Papelera (se puede recuperar). Pide confirmación al usuario antes.", { ruta: str("Ruta del archivo o la carpeta") }),
    label: "Moviendo a la Papelera…",
    run: async ({ ruta }, ctx) => {
      const p = resolvePath(ruta);
      if (!fs.existsSync(p)) return `No existe ${p}.`;
      if (p === HOME || p === "/" || HOME.startsWith(p + "/")) return "No ejecutado: no se puede borrar la carpeta personal ni el sistema.";
      if (!ctx.confirmed) return needsConfirm(`se movería a la Papelera ${p}`);
      const r = await runShell(IS_MAC
        ? `osascript -e 'on run argv' -e 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)' -e 'end run' ${JSON.stringify(p)}`
        : `gio trash -- ${JSON.stringify(p)} || trash-put -- ${JSON.stringify(p)}`, { timeout: 30000 });
      return fs.existsSync(p) ? `No se ha podido mover a la Papelera: ${r}` : `Movido a la Papelera: ${p}.`;
    },
  },
  listar_carpeta: {
    info: fn("listar_carpeta", "Lista el contenido de una carpeta.", { ruta: str("Ruta de la carpeta (vacío = carpeta personal)") }, []),
    label: "Buscando archivos…",
    run: ({ ruta }) => {
      const p = resolvePath(ruta);
      const items = fs.readdirSync(p, { withFileTypes: true }).filter((d) => !d.name.startsWith("."))
        .map((d) => (d.isDirectory() ? d.name + "/" : d.name));
      return clip(`${p}:\n${items.join("\n") || "(vacía)"}`, 6000);
    },
  },
};

// ---------- Conectores MCP (opcional) ----------
// ~/.jarvis/mcp.json con el mismo formato que Claude:
// { "mcpServers": { "calendario": { "command": "npx", "args": ["-y", "..."], "env": {} }, "otro": { "url": "https://..." } } }
const MCP_CONFIG = process.env.JARVIS_MCP_CONFIG || path.join(HOME, ".jarvis", "mcp.json");
let mcpPromise = null;

async function loadMcp() {
  const tools = {};
  const status = [];
  let config;
  try { config = JSON.parse(fs.readFileSync(MCP_CONFIG, "utf8")); } catch { return { tools, status }; }
  const servers = Object.entries(config.mcpServers || {});
  if (!servers.length) return { tools, status };
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  for (const [name, cfg] of servers) {
    try {
      const client = new Client({ name: "jarvis", version: "1.0.0" });
      let transport;
      if (cfg.url) {
        const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
        transport = new StreamableHTTPClientTransport(new URL(cfg.url), { requestInit: { headers: cfg.headers || {} } });
      } else {
        const { StdioClientTransport, getDefaultEnvironment } = await import("@modelcontextprotocol/sdk/client/stdio.js");
        transport = new StdioClientTransport({ command: cfg.command, args: cfg.args || [], env: { ...getDefaultEnvironment(), ...(cfg.env || {}) }, cwd: cfg.cwd, stderr: "ignore" });
      }
      await Promise.race([client.connect(transport), new Promise((_, rej) => setTimeout(() => rej(new Error("tiempo de espera agotado")), 30000))]);
      const { tools: list } = await client.listTools();
      const safe = name.replace(/[^a-zA-Z0-9_-]/g, "_");
      for (const t of list) {
        const id = `${safe}__${t.name}`.slice(0, 64);
        tools[id] = {
          info: { type: "function", function: { name: id, description: (t.description || t.name).slice(0, 500), parameters: t.inputSchema || { type: "object", properties: {} } } },
          label: `Usando ${name}…`,
          run: async (args) => {
            const r = await client.callTool({ name: t.name, arguments: args || {} });
            const text = (r.content || []).map((b) => (b.type === "text" ? b.text : `[${b.type}]`)).join("\n");
            return clip((r.isError ? "Error: " : "") + (text || JSON.stringify(r.structuredContent ?? r)), 8000);
          },
        };
      }
      status.push({ name, ok: true, tools: list.length });
      console.log(`MCP «${name}»: ${list.length} herramientas`);
    } catch (e) {
      status.push({ name, ok: false, error: String(e.message || e) });
      console.error(`MCP «${name}» no ha arrancado:`, e.message || e);
    }
  }
  return { tools, status };
}
export const mcpReady = () => (mcpPromise ||= loadMcp());

// Extrae llamadas a herramientas escritas como JSON en el texto
// ({"name": "...", "parameters": {...}}), como hacen algunos modelos pequeños.
function parseTextToolCalls(text, registry) {
  const raw = text.replace(/<\|python_tag\|>/g, "").replace(/```(?:json)?/g, "").trim();
  const candidates = [];
  try {
    const j = JSON.parse(raw);
    candidates.push(...(Array.isArray(j) ? j : [j]));
  } catch {
    for (const part of raw.split(/;\s*|\n+(?=\{)/)) {
      try { candidates.push(JSON.parse(part)); } catch {}
    }
  }
  const calls = [];
  for (const c of candidates) {
    const f = c?.function && typeof c.function === "object" ? c.function : c;
    const name = f?.name;
    if (typeof name !== "string") continue;
    let args = f.parameters ?? f.arguments ?? {};
    if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = {}; } }
    calls.push({ function: { name, arguments: args } });
  }
  // Solo si de verdad parecen llamadas (aunque el nombre no exista: se le dirá cuáles hay).
  return calls.length && calls.length === candidates.length ? calls : [];
}

// ---------- Conversación ----------
// Convierte el historial guardado por el navegador (de cualquier motor) a mensajes de texto.
function toOllamaHistory(history) {
  const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b?.type === "text").map((b) => b.text).join("") : "");
  let h = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant"))
    .map((m) => ({ role: m.role, content: text(m.content) }))
    .filter((m) => m.content);
  h = h.slice(-MAX_HISTORY);
  while (h.length && h[0].role !== "user") h = h.slice(1);
  return h;
}

// Quita los razonamientos <think>…</think> si el modelo los escribe en el texto.
function makeThinkFilter() {
  let inThink = false;
  let pending = "";
  return (chunk) => {
    pending += chunk;
    let out = "";
    for (;;) {
      if (inThink) {
        const end = pending.indexOf("</think>");
        if (end < 0) { pending = pending.slice(-8); return out; }
        pending = pending.slice(end + 8);
        inThink = false;
      } else {
        const start = pending.indexOf("<think>");
        if (start < 0) {
          // Guardar un posible «<thi» incompleto al final.
          const keep = /<\/?t?h?i?n?k?$/.exec(pending)?.[0] ?? "";
          out += pending.slice(0, pending.length - keep.length);
          pending = keep;
          return out;
        }
        out += pending.slice(0, start);
        pending = pending.slice(start + 7);
        inThink = true;
      }
    }
  };
}

export async function ollamaStatus() {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    const names = (j.models || []).map((m) => m.name);
    const want = OLLAMA_MODEL.includes(":") ? OLLAMA_MODEL : OLLAMA_MODEL + ":latest";
    return { running: true, hasModel: names.includes(want) || names.includes(OLLAMA_MODEL) };
  } catch {
    return { running: false, hasModel: false };
  }
}

export async function chatWithOllama({ req, res, userName, stamp, defaultFullAccess, allowFullAccess = true }) {
  const { message } = req.body;
  // En un servidor en la nube el control total no tiene sentido (actuaría sobre ese servidor).
  const fullAccess = allowFullAccess && (typeof req.body.fullAccess === "boolean" ? req.body.fullAccess : defaultFullAccess);
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const aborter = new AbortController();
  res.on("close", () => aborter.abort());

  const userMsg = { role: "user", content: `[${stamp}] ${message.trim()}` };
  const messages = [
    { role: "system", content: ollamaPrompt(userName, fullAccess) },
    ...toOllamaHistory(req.body.history),
    userMsg,
  ];
  const mcp = fullAccess ? await mcpReady() : { tools: {} };
  const registry = { ...LOCAL_TOOLS, ...(fullAccess ? { ...FULL_TOOLS, ...mcp.tools } : {}) };
  const tools = Object.values(registry).map((t) => t.info);

  // ¿Este mensaje es una confirmación («sí», «hazlo»…) a una pregunta de Jarvis?
  const confirmed = message.trim().length < 80 && CONFIRM.test(message) && !/(^|[\s,.])(no|nunca|espera)(?=$|[\s,.!?])/i.test(message);
  const ctx = { confirmed };
  let spoken = "";
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const r = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          messages,
          tools,
          stream: true,
          think: THINK,
          keep_alive: "30m",
          options: { num_ctx: NUM_CTX, temperature: 0.6 },
        }),
        signal: aborter.signal,
      });
      if (!r.ok) {
        const detail = await r.text().catch(() => "");
        const err = new Error(detail || `HTTP ${r.status}`);
        err.status = r.status;
        throw err;
      }

      const filter = makeThinkFilter();
      let content = "";
      let thinking = "";
      const calls = [];
      let firstText = true;
      let holding = null; // null = aún no se sabe; true = retener (posible llamada en texto); false = hablar
      let pendingOut = "";
      const emit = (t) => {
        if (!t) return;
        // Texto nuevo tras usar herramientas: separarlo del anterior.
        if (firstText && spoken) t = "\n\n" + t.replace(/^\s+/, "");
        firstText = false;
        spoken += t;
        send("text", { text: t });
      };
      let buf = "";
      const decoder = new TextDecoder();
      for await (const chunk of r.body) {
        buf += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const j = JSON.parse(line);
          if (j.error) throw new Error(j.error);
          const m = j.message || {};
          if (m.thinking) thinking += m.thinking;
          if (m.tool_calls?.length) calls.push(...m.tool_calls);
          if (m.content) {
            content += m.content;
            const t = filter(m.content);
            if (t) {
              if (holding === null) {
                pendingOut += t;
                const start = pendingOut.trimStart();
                // ¿Empieza como una llamada a herramienta escrita como texto? Entonces no se lee en voz alta.
                if (start) holding = /^(\{|\[\s*\{|<\|python_tag\|>|```)/.test(start);
                if (holding === false) { emit(pendingOut); pendingOut = ""; }
              } else if (holding) pendingOut += t;
              else emit(t);
            }
          }
        }
      }

      // Algunos modelos (Llama 3.1 y derivados) escriben la llamada en el texto en lugar de usar tool_calls.
      if (holding) {
        const parsed = calls.length ? [] : parseTextToolCalls(pendingOut, registry);
        if (parsed.length) {
          calls.push(...parsed);
          content = "";
        } else emit(pendingOut);
      } else if (pendingOut) emit(pendingOut);

      messages.push({ role: "assistant", content, ...(thinking ? { thinking } : {}), ...(calls.length ? { tool_calls: calls } : {}) });
      if (!calls.length) break;

      for (const call of calls) {
        const name = call.function?.name;
        let args = call.function?.arguments ?? {};
        if (typeof args === "string") { try { args = JSON.parse(args); } catch { args = {}; } }
        const tool = registry[name];
        send("status", { text: tool?.label || "Trabajando en ello…" });
        let result;
        try {
          result = tool ? String(await tool.run(args, ctx))
            : `La herramienta ${name} no existe. Las que tienes son: ${Object.keys(registry).join(", ")}.`;
        } catch (e) {
          result = `Error: ${e.message || e}`;
        }
        if (aborter.signal.aborted) return res.end();
        console.log(`[herramienta] ${name} ${JSON.stringify(args).slice(0, 200)}`);
        messages.push({ role: "tool", tool_name: name, content: result });
      }
    }
    if (!spoken.trim()) {
      spoken = `Hecho, ${userName}.`;
      send("text", { text: spoken });
    }
    send("turn", { messages: [userMsg, { role: "assistant", content: [{ type: "text", text: spoken.trim() }] }] });
    send("done", {});
  } catch (err) {
    if (aborter.signal.aborted) return res.end();
    console.error("Ollama:", err);
    const e = String(err?.message || err);
    let text = "El modelo local ha fallado.";
    if (/ECONNREFUSED|fetch failed/i.test(e + (err?.cause?.code || ""))) text = "Ollama no está en marcha. Ábralo o ejecute ollama serve.";
    else if (err.status === 404 || /not found/i.test(e)) text = `No tengo descargado el modelo ${OLLAMA_MODEL}. Ejecute: ${PULL_COMMAND}`;
    else if (/does not support tools/i.test(e)) text = `El modelo ${OLLAMA_MODEL} no admite herramientas. Use lexi:8b, qwen3:8b u otro con soporte de herramientas.`;
    else if (/memory|out of memory/i.test(e)) text = "No hay memoria suficiente para el modelo. Cierre otros programas o use un modelo más pequeño.";
    send("error", { text, detail: e.slice(0, 300) });
  }
  res.end();
}
