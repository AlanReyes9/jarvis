// J.A.R.V.I.S. — servidor
// Sirve la interfaz web y conecta con Claude (streaming por Server-Sent Events).
import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MODEL = process.env.JARVIS_MODEL || "claude-opus-5-5";
const EFFORT = process.env.JARVIS_EFFORT || "low"; // low = respuestas rápidas para conversación por voz
const USER_NAME = process.env.JARVIS_USER_NAME || "señor";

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

// Historial por sesión, en memoria. Se guarda el contenido completo de cada
// respuesta (incluidos bloques de búsqueda y de pensamiento) tal como llega.
const sessions = new Map();

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(here, "public")));

app.post("/api/reset", (req, res) => {
  sessions.delete(req.body?.sessionId);
  res.json({ ok: true });
});

app.post("/api/chat", async (req, res) => {
  const { message, sessionId: incoming, localTime } = req.body ?? {};
  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Mensaje vacío" });
  }
  const sessionId = incoming && sessions.has(incoming) ? incoming : randomUUID();
  const history = sessions.get(sessionId) ?? [];
  sessions.set(sessionId, history);

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("session", { sessionId });

  const stamp = typeof localTime === "string" ? localTime : new Date().toString();
  history.push({ role: "user", content: `[${stamp}] ${message.trim()}` });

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
          messages: history,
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
      history.push({ role: "assistant", content: final.content });

      if (final.stop_reason === "pause_turn") continue;
      if (final.stop_reason === "refusal") {
        send("text", { text: "Me temo que no puedo ayudarle con eso, " + USER_NAME + "." });
      }
      break;
    }
    send("done", {});
  } catch (err) {
    // Deja el historial válido: quita el mensaje de usuario si no hubo respuesta.
    if (history.at(-1)?.role === "user") history.pop();
    if (aborter.signal.aborted) return res.end();
    console.error(err);
    let text = "Ha ocurrido un error al contactar con mis sistemas.";
    if (err instanceof Anthropic.AuthenticationError) text = "No tengo credenciales válidas. Revise ANTHROPIC_API_KEY.";
    else if (err instanceof Anthropic.RateLimitError) text = "Estoy recibiendo demasiadas peticiones. Inténtelo en unos segundos.";
    else if (err instanceof Anthropic.APIConnectionError) text = "No consigo conectar con mis servidores.";
    send("error", { text });
  }
  res.end();
});

app.listen(PORT, () => {
  console.log(`J.A.R.V.I.S. en línea → http://localhost:${PORT}`);
});
