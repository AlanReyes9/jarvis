# J.A.R.V.I.S.

Asistente personal de voz en español, al estilo de Iron Man, que funciona en el navegador. Su "cerebro" es Claude (Anthropic).

- Le hablas por el micrófono y te responde en voz alta, mientras va generando la respuesta.
- Modo **escucha continua**: di «Jarvis, ¿qué tiempo hace mañana en Madrid?» sin tocar nada.
- Hace **búsquedas web** para noticias, clima, resultados y otros datos actuales.
- Recuerda la conversación hasta que pulsas «Nueva conversación».
- También puedes escribirle.

## Requisitos

- Node.js 18 o superior
- Claude Code con sesión iniciada (en local) o credenciales de la API de Anthropic (en Vercel)
- **Chrome o Edge** para la voz (Firefox y Safari no tienen reconocimiento de voz completo; el texto funciona igual)

## Instalar en Mac (lo más fácil)

En tu Mac, Jarvis usa **Claude Code** con tu suscripción de Claude: no necesitas clave de API.

1. Instala Node.js (versión LTS) desde https://nodejs.org.
2. Instala Claude Code e inicia sesión (solo la primera vez). En Terminal:
   ```bash
   npm install -g @anthropic-ai/claude-code
   ```
   ```bash
   claude
   ```
   Inicia sesión con tu cuenta de Claude y luego sal con `/exit`.
3. Descarga este repositorio (botón **Code → Download ZIP** en GitHub) y descomprímelo, por ejemplo en tu carpeta de usuario.
4. Haz doble clic en **Jarvis.command**. La primera vez macOS puede bloquearlo: clic derecho → **Abrir** → **Abrir**.

Se abre el navegador con Jarvis. Para apagarlo, cierra la ventana de Terminal. Usa Chrome para la voz.

Con Claude Code, Jarvis solo puede buscar y leer páginas web: no tiene acceso a tus archivos ni ejecuta comandos en tu Mac. Las conversaciones se guardan en `~/.jarvis/workspace` y cuentan para el límite de uso de tu plan de Claude.

## Puesta en marcha (manual)

```bash
npm install
```

Si tienes Claude Code instalado y con sesión iniciada, no necesitas nada más. Si no, para usar la API: inicia sesión con `ant auth login` (cuenta de Claude Console) **o** exporta una clave de API de https://platform.claude.com:

```bash
export ANTHROPIC_API_KEY="sk-ant-..."
```

```bash
npm start
```

Abre http://localhost:3000 y permite el acceso al micrófono.

## Desplegar en Vercel

El servidor exporta la app de Express, así que Vercel la detecta sola (`public/` lo sirve la CDN).

1. Importa el repositorio en Vercel (o despliega con `vercel deploy --prod`).
2. En **Settings → Environment Variables** añade:
   - `ANTHROPIC_API_KEY`: tu clave de API de Anthropic
   - `JARVIS_PASSWORD`: una contraseña; la web la pide la primera vez. Sin ella el servidor se niega a responder, para que nadie con el enlace gaste tu saldo.
3. Vuelve a desplegar para que se apliquen las variables.

## Cómo usarlo

| Acción | Cómo |
|---|---|
| Hablar una vez | Pulsa el reactor (o la barra espaciadora) y habla |
| Manos libres | Marca «Escucha continua» y empieza tus frases con «Jarvis…» |
| Interrumpir | Pulsa el reactor mientras habla |
| Cambiar la voz | Selector junto a los controles (se guarda) |

## Configuración (variables de entorno)

| Variable | Por defecto | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto del servidor (solo en local) |
| `JARVIS_PASSWORD` | — | Contraseña para usar Jarvis. **Obligatoria en Vercel** |
| `JARVIS_USER_NAME` | `señor` | Cómo te llama Jarvis |
| `JARVIS_BACKEND` | `claude-code` si está instalado (en local); `api` en Vercel | Motor: Claude Code o la API de Anthropic |
| `JARVIS_MODEL` | `claude-opus-5-5` | Modelo de Claude (motor `api`) |
| `JARVIS_CC_MODEL` | el de Claude Code | Modelo de Claude (motor `claude-code`) |
| `JARVIS_EFFORT` | `low` | Esfuerzo de razonamiento (`low`, `medium`, `high`…). Más alto = más listo pero más lento |

## Estructura

```
server.js         Servidor Express: llama a Claude con streaming y lo reenvía al navegador (SSE)
public/index.html Interfaz
public/style.css  Estilo HUD
public/app.js     Voz (Web Speech API), palabra de activación, streaming y UI
```

## Notas

- El historial se guarda en el navegador (pestaña actual) y se envía en cada mensaje; el servidor no guarda nada.
- El reconocimiento de voz de Chrome envía el audio a los servidores de Google.
- Si Claude rechaza una petición, el servidor reintenta automáticamente con otro modelo (fallback del lado del servidor).
- Costes: cada mensaje consume tokens de tu cuenta de Anthropic; las búsquedas web se cobran aparte.
