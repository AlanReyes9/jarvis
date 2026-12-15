#!/bin/bash
# Ejecutable de Jarvis.app (Contents/MacOS/Jarvis).
# Arranca el servidor de Jarvis y lo abre en una ventana propia de Google Chrome,
# cuyo reconocimiento de voz funciona en español. Al cerrar la ventana, apaga el servidor.

JARVIS_HOME="$HOME/.jarvis"
APP_DIR="$JARVIS_HOME/app"
LOG="$JARVIS_HOME/jarvis.log"
PROFILE="$JARVIS_HOME/chrome"
export PATH="$JARVIS_HOME/node/bin:/Applications/Ollama.app/Contents/Resources:$HOME/.local/bin:$HOME/.claude/local:$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

alert() {
  osascript -e "display alert \"J.A.R.V.I.S.\" message \"$1\" as critical" >/dev/null 2>&1
}

if [ -f "$JARVIS_HOME/.env" ]; then
  set -a; . "$JARVIS_HOME/.env"; set +a
fi
export PORT=3456
URL="http://localhost:$PORT"
up() { curl -s -o /dev/null --max-time 2 "$URL/api/config"; }

NODE="$(command -v node)"
if [ -z "$NODE" ]; then
  alert "Falta Node.js. Vuelve a ejecutar el instalador de Jarvis."
  open "https://nodejs.org"
  exit 1
fi
if [ ! -f "$APP_DIR/server.js" ]; then
  alert "Jarvis no está instalado correctamente. Vuelve a ejecutar el instalador."
  exit 1
fi

# Motor gratuito: asegurarse de que Ollama está abierto.
if [ "$JARVIS_BACKEND" = "ollama" ] && ! curl -s -o /dev/null --max-time 2 http://127.0.0.1:11434/api/tags; then
  open -ga Ollama 2>/dev/null || open -ga "$HOME/Applications/Ollama.app" 2>/dev/null
  for _ in $(seq 1 60); do curl -s -o /dev/null --max-time 1 http://127.0.0.1:11434/api/tags && break; sleep 0.5; done
fi

STARTED=""
if ! up; then
  cd "$APP_DIR" || exit 1
  echo "---- $(date) ----" >> "$LOG"
  "$NODE" server.js >> "$LOG" 2>&1 &
  STARTED=$!
  for _ in $(seq 1 75); do up && break; sleep 0.2; done
  if ! up; then
    alert "El servidor de Jarvis no ha arrancado. Revisa el registro en ~/.jarvis/jarvis.log"
    kill "$STARTED" 2>/dev/null
    exit 1
  fi
fi

CHROME=""
for c in "/Applications/Google Chrome.app" "$HOME/Applications/Google Chrome.app"; do
  [ -d "$c" ] && CHROME="$c" && break
done

if [ -z "$CHROME" ]; then
  alert "Para usar el micrófono instala Google Chrome. Mientras tanto abro Jarvis en tu navegador (puedes escribirle)."
  open "$URL"
  # Sin Chrome el servidor sigue en segundo plano; se apaga al reiniciar el Mac.
  exit 0
fi

mkdir -p "$PROFILE"
open -W -na "$CHROME" --args \
  --user-data-dir="$PROFILE" \
  --app="$URL" \
  --no-first-run --no-default-browser-check \
  --window-size=900,1000

# Si esa ventana ya estaba abierta, `open` vuelve enseguida: esperar a que se cierre.
while pgrep -f -- "--user-data-dir=$PROFILE" >/dev/null 2>&1; do sleep 2; done

[ -n "$STARTED" ] && kill "$STARTED" 2>/dev/null
exit 0
