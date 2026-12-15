# J.A.R.V.I.S.

Asistente personal de voz en español, al estilo de Iron Man, que funciona en el navegador. Su "cerebro" es Claude (Anthropic).

- Le hablas por el micrófono y te responde en voz alta, mientras va generando la respuesta.
- Modo **escucha continua**: di «Jarvis, ¿qué tiempo hace mañana en Madrid?» sin tocar nada.
- Hace **búsquedas web** para noticias, clima, resultados y otros datos actuales.
- Recuerda la conversación hasta que pulsas «Nueva conversación».
- También puedes escribirle.

## Gratis en Linux con Ollama (sin Claude)

Jarvis también puede funcionar **gratis y en local**, sin Claude: el modelo **Lexi 8B** (una versión sin censura de Llama 3.1) corre en tu propio equipo con [Ollama](https://ollama.com) y la voz natural la genera [Piper](https://github.com/rhasspy/piper), también en tu equipo. Basta con 16 GB de RAM y no hace falta tarjeta gráfica (aunque, solo con el procesador, cada respuesta tarda unos segundos).

Para instalarlo, abre un terminal en el PC con Linux y ejecuta:

```bash
curl -fsSL https://raw.githubusercontent.com/AlanReyes9/jarvis/claude/magical-bohr-5pgj47/linux/install.sh | bash
```

El instalador pone Ollama y el modelo (unos 5 GB, descargado de Hugging Face), Node.js si no lo tienes, la voz Piper, Jarvis en `~/.jarvis/app` y un servicio que lo arranca al iniciar sesión. También ofrece instalar Google Chrome, que hace falta para el micrófono. Al terminar, abre **Jarvis** desde el menú de aplicaciones o el escritorio.

**Control total, sin Claude.** Jarvis tiene sus propias herramientas: ejecutar comandos, leer y escribir archivos, mover cosas a la Papelera, abrir aplicaciones y webs, buscar en internet (DuckDuckGo o Bing, sin clave) y consultar el tiempo. Las acciones peligrosas, como borrar, mover, sobrescribir, desinstalar o matar procesos, **se bloquean hasta que respondes «sí»**. Nunca usa `sudo`.

**Calendario y otras apps (conectores MCP).** Añade servidores MCP en `~/.jarvis/mcp.json`, con el mismo formato que Claude, y reinicia Jarvis con `systemctl --user restart jarvis`:

```json
{ "mcpServers": { "calendario": { "command": "npx", "args": ["-y", "nombre-del-servidor-mcp"], "env": {} } } }
```

**Para cambiar de modelo**, descarga otro que admita herramientas (por ejemplo, `ollama pull qwen3:8b`, que usa las herramientas con más fiabilidad que Lexi), cambia `JARVIS_OLLAMA_MODEL` en `~/.jarvis/.env` y reinicia el servicio. Los modelos más pequeños gastan menos memoria, pero se equivocan más al usar las herramientas.

Para desinstalarlo:

```bash
systemctl --user disable --now jarvis; rm -rf ~/.jarvis ~/.local/bin/jarvis ~/.local/share/applications/jarvis.desktop ~/.config/systemd/user/jarvis.service
```

## Requisitos

- Node.js 18 o superior
- Claude Code con sesión iniciada (en local) o credenciales de la API de Anthropic (en Vercel)
- **Chrome o Edge** para la voz (Firefox y Safari no tienen reconocimiento de voz completo; el texto funciona igual)

## Instalar en Mac como app (Intel o Apple Silicon)

El instalador te pregunta qué cerebro quieres:

- **1) Gratis y local con Ollama** (opción por defecto): el modelo Lexi 8B corre en tu Mac, sin cuentas ni costes. Necesita **macOS Sonoma (14) o posterior** y, mejor, **16 GB de RAM**. En los Mac Intel no hay aceleración por GPU, así que cada respuesta tarda unos segundos. Tiene las mismas herramientas que en Linux y, además, maneja Calendario, Música, Recordatorios y otras apps del Mac con AppleScript.
- **2) Claude Code**: más listo y rápido; usa tu suscripción de Claude, sin clave de API.

1. Instala **Google Chrome**, que Jarvis usa para el micrófono. Si no tienes Node.js, el instalador lo descarga solo.
2. Abre **Terminal** y pega:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/AlanReyes9/jarvis/claude/magical-bohr-5pgj47/mac/install.sh | bash
   ```
   Si eliges Ollama, el instalador descarga Ollama y el modelo (unos 5 GB). Para elegir sin que pregunte, ejecuta `JARVIS_ENGINE=ollama bash` (o `JARVIS_ENGINE=claude bash`) en lugar de `bash` al final del comando.
3. Con Claude Code: si te avisa de que no tiene la sesión iniciada, escribe `claude` en Terminal, inicia sesión y sal con `/exit`.

Se crea **Jarvis.app** en Aplicaciones (con su icono). Ábrela desde Launchpad: arranca Jarvis en su propia ventana y, al cerrarla, se apaga. Para actualizar, repite el paso 2.

- Todo se guarda en `~/.jarvis` (configuración en `~/.jarvis/.env`, registro en `~/.jarvis/jarvis.log`).
- **Control total** (activado por defecto; se cambia en Ajustes). Con Ollama, Jarvis usa sus propias herramientas y pide tu «sí» antes de acciones peligrosas. Con Claude Code, Jarvis hace todo lo que hace Claude Code en tu Mac (comandos, archivos, apps) y usa tus conectores y MCP de Claude, como Google Calendar o Gmail. Los permisos los decide el modo «auto» de Claude Code, que aprueba lo seguro y bloquea lo arriesgado, y Jarvis confirma antes de acciones delicadas. Desactivado, solo busca y lee en la web.
- Conectores: Jarvis usa los mismos que ve Claude Code. Para comprobarlos, ejecuta `claude` en Terminal y escribe `/mcp`; los que pongan que necesitan autorización, actívalos desde ahí.
- El servidor solo acepta conexiones de tu propio Mac (no de la red ni de otras webs).
- Voz más natural: en **Ajustes del Sistema → Accesibilidad → Contenido leído → Voz del sistema → Gestionar voces**, descarga una voz española «Mejorada» o «Premium» (por ejemplo Jorge o Mónica) y elígela en Jarvis con «Probar voz».
- Desinstalar: `rm -rf ~/.jarvis /Applications/Jarvis.app`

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
| `JARVIS_BACKEND` | `claude-code` si está instalado (en local); `api` en Vercel | Motor: `ollama` (gratis, local), `claude-code` o `api` |
| `JARVIS_MODEL` | `claude-opus-5-5` | Modelo de Claude (motor `api`) |
| `JARVIS_CC_MODEL` | el de Claude Code | Modelo de Claude (motor `claude-code`) |
| `JARVIS_FULL_ACCESS` | `1` | `0` para que el control total empiece desactivado |
| `JARVIS_CC_PERMISSION` | `auto` | Modo de permisos de Claude Code en control total (`auto`, `acceptEdits`, `bypassPermissions`…) |
| `JARVIS_WORKDIR` | tu carpeta de usuario | Carpeta donde trabaja Jarvis en control total |
| `JARVIS_OLLAMA_MODEL` | `lexi:8b` | Modelo de Ollama (motor `ollama`); debe admitir herramientas |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Dónde está Ollama |
| `JARVIS_OLLAMA_THINK` | `0` | `1` para que el modelo razone antes de responder (más listo, más lento) |
| `JARVIS_MCP_CONFIG` | `~/.jarvis/mcp.json` | Conectores MCP del motor `ollama` |
| `JARVIS_SEARXNG_URL` | — | Tu instancia de SearXNG para las búsquedas (opcional) |
| `JARVIS_PIPER_VOICE` | la primera `.onnx` de `~/.jarvis/piper` | Voz de Piper |
| `JARVIS_EFFORT` | `low` | Esfuerzo de razonamiento (`low`, `medium`, `high`…). Más alto = más listo pero más lento |

## Estructura

```
server.js         Servidor Express: llama al motor con streaming y lo reenvía al navegador (SSE); voz Piper
ollama.js         Motor gratuito: Ollama + herramientas propias + conectores MCP
linux/            Instalador y lanzador para Linux
public/index.html Interfaz
public/style.css  Estilo HUD
public/app.js     Voz (Web Speech API), palabra de activación, streaming y UI
```

## Notas

- El historial se guarda en el navegador (pestaña actual) y se envía en cada mensaje; el servidor no guarda nada.
- El reconocimiento de voz de Chrome envía el audio a los servidores de Google.
- Si Claude rechaza una petición, el servidor reintenta automáticamente con otro modelo (fallback del lado del servidor).
- Costes: cada mensaje consume tokens de tu cuenta de Anthropic; las búsquedas web se cobran aparte.
