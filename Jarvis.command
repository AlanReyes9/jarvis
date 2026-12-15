#!/bin/bash
# Doble clic para arrancar J.A.R.V.I.S. en tu Mac.
# Usa tu Claude Code (tu suscripción de Claude); no necesita clave de API.
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

pause_exit() { read -r -p "Pulsa Enter para cerrar…"; exit 1; }

if ! command -v node >/dev/null 2>&1; then
  echo "Falta Node.js. Instálalo desde https://nodejs.org (versión LTS) y vuelve a abrir este archivo."
  open "https://nodejs.org"
  pause_exit
fi

if ! command -v claude >/dev/null 2>&1; then
  echo "Falta Claude Code. Lo instalo ahora…"
  npm install -g @anthropic-ai/claude-code || {
    echo "No se pudo instalar. Prueba en Terminal: sudo npm install -g @anthropic-ai/claude-code"
    pause_exit
  }
fi

if [ ! -f .env ]; then
  echo
  echo "Primera vez. Asegúrate de haber iniciado sesión en Claude Code:"
  echo "si nunca lo has hecho, abre otra ventana de Terminal, escribe  claude  e inicia sesión."
  read -r -p "¿Cómo quieres que te llame Jarvis? [señor]: " NAME
  printf 'JARVIS_BACKEND=claude-code\nJARVIS_USER_NAME=%q\n' "${NAME:-señor}" > .env
  chmod 600 .env
fi

if [ ! -d node_modules ]; then
  echo "Instalando dependencias…"
  npm install --silent || { echo "Error al instalar."; pause_exit; }
fi

set -a; . ./.env; set +a
PORT="${PORT:-3000}"
(sleep 2 && open "http://localhost:$PORT") &
echo "J.A.R.V.I.S. arrancando en http://localhost:$PORT (cierra esta ventana para apagarlo)"
exec node server.js
