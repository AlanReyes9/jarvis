// J.A.R.V.I.S. — servidor
// Sirve la interfaz web y conecta con Claude (streaming por Server-Sent Events).
// Sin estado: el navegador guarda el historial y lo envía en cada petición,
// así funciona igual en local que en funciones de Vercel.
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.JARVIS_MODEL || "claude-opus-5-5";
const EFFORT = process.env.JARVIS_EFFORT || "low"; // low = respuestas rápidas para conversación por voz
const USER_NAME = process.env.JARVIS_USER_NAME || "señor";
const PASSWORD = process.env.JARVIS_PASSWORD || "";
const ON_VERCEL = Boolean(process.env.VERCEL);
const MAX_HISTORY = 60; // mensajes que se reenvían a Claude como máximo

const client = new Anthropic(); // ANTHROPIC_API_KEY o `ant auth login`

const SYSTEM_PROMPT = `Eres J.A.R.V.I.S., el asistente personal de inteligencia artificial de tu usuario.
Te diriges a él como "${USER_NAME}". Hablas siempre en español.

Personalidad: educado, sereno, eficiente y con un humor británico seco y sutil. Leal, nunca servil.

Tus respuestas se leen en voz alta con síntesis de voz, así que:
- Sé breve: normalmente una a tres frases. Amplía solo si te lo piden.
- No uses Markdown, listas con viñetas, tablas, emojis ni bloques de código.
- Escribe los números y símbolos de forma que suenen bien al leerlos.

Tienes acceso a búsqueda web: úsala para noticias, clima, resultados deportivos, precios o cualquier dato actual.
Cada mensaje del usuario empieza con la fecha y hora local entre corchetes; úsala cuando haga falta y no la repitas sin motivo.`;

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
app.use(express.json({ limit: "4mb" }));
app.use(express.static(path.join(here, "public"))); // en Vercel, public/ lo sirve la CDN

app.get("/api/config", (req, res) => {
  res.json({ needsPassword: Boolean(PASSWORD) });
});

app.post("/api/chat", async (req, res) => {
  if (ON_VERCEL && !PASSWORD) {
    return res.status(503).json({ error: "Falta configurar JARVIS_PASSWORD en Vercel." });
  }
  if (!passwordOk(req.get("x-jarvis-key"))) {
    return res.status(401).json({ error: "Contraseña incorrecta" });
  }
  const { message, history: incoming, localTime } = req.body ?? {};
  if (typeof message !== "string" || !message.trim() || message.length > 4000) {
    return res.status(400).json({ error: "Mensaje no válido" });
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

  const stamp = typeof localTime === "string" ? localTime.slice(0, 100) : new Date().toString();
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
    send("error", { text });
  }
  res.end();
});

if (!ON_VERCEL) {
  app.listen(PORT, () => console.log(`J.A.R.V.I.S. en línea → http://localhost:${PORT}`));
}

export default app;
