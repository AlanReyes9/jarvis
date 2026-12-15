#!/bin/bash
# Abre J.A.R.V.I.S. en una ventana propia de Google Chrome (su reconocimiento de voz
# funciona en español). El servidor lo mantiene en marcha el servicio jarvis.service;
# si no está, lo arranca aquí.
JARVIS_HOME="$HOME/.jarvis"
APP_DIR="$JARVIS_HOME/app"
URL="http://localhost:3456"
export PATH="$JARVIS_HOME/node/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"

alert() {
  notify-send -i "$HOME/.local/share/icons/jarvis.png" "J.A.R.V.I.S." "$1" 2>/dev/null ||
    zenity --error --text="$1" 2>/dev/null || echo "$1" >&2
}
up() { curl -s -o /dev/null --max-time 2 "$URL/api/config"; }

if ! up; then
  systemctl --user start jarvis.service 2>/dev/null
  for _ in $(seq 1 25); do up && break; sleep 0.2; done
fi
if ! up; then
  [ -f "$JARVIS_HOME/.env" ] && { set -a; . "$JARVIS_HOME/.env"; set +a; }
  (cd "$APP_DIR" && PORT=3456 nohup node server.js >> "$JARVIS_HOME/jarvis.log" 2>&1 &)
  for _ in $(seq 1 75); do up && break; sleep 0.2; done
  up || { alert "El servidor de Jarvis no ha arrancado. Mira ~/.jarvis/jarvis.log"; exit 1; }
fi

CHROME="$(command -v google-chrome-stable || command -v google-chrome || true)"
if [ -z "$CHROME" ]; then
  alert "Para hablar con Jarvis instala Google Chrome. De momento lo abro en tu navegador (puedes escribirle)."
  exec xdg-open "$URL"
fi
mkdir -p "$JARVIS_HOME/chrome"
exec "$CHROME" --user-data-dir="$JARVIS_HOME/chrome" --app="$URL" \
  --no-first-run --no-default-browser-check --window-size=900,1000
