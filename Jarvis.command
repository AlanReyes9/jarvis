#!/bin/bash
# Doble clic para arrancar J.A.R.V.I.S. en tu Mac.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Falta Node.js. Instálalo desde https://nodejs.org (versión LTS) y vuelve a abrir este archivo."
  open "https://nodejs.org"
  read -r -p "Pulsa Enter para cerrar…"
  exit 1
fi

if [ ! -f .env ]; then
  echo "Primera vez: necesito tu clave de API de Anthropic (https://platform.claude.com → API Keys)."
  read -r -s -p "Pega la clave y pulsa Enter (no se verá): " KEY
  echo
  read -r -p "¿Cómo quieres que te llame Jarvis? [señor]: " NAME
  printf 'ANTHROPIC_API_KEY=%q\nJARVIS_USER_NAME=%q\n' "$KEY" "${NAME:-señor}" > .env
  chmod 600 .env
fi

if [ ! -d node_modules ]; then
  echo "Instalando dependencias…"
  npm install --silent || { read -r -p "Error al instalar. Pulsa Enter para cerrar…"; exit 1; }
fi

set -a; . ./.env; set +a
PORT="${PORT:-3000}"
(sleep 2 && open "http://localhost:$PORT") &
echo "J.A.R.V.I.S. arrancando en http://localhost:$PORT (cierra esta ventana para apagarlo)"
exec node server.js
