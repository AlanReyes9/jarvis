#!/bin/bash
# Instalador de J.A.R.V.I.S. para Linux, gratis y local con Ollama (sin Claude).
# Uso (en un terminal, como tu usuario normal, no como root):
#   curl -fsSL https://raw.githubusercontent.com/AlanReyes9/jarvis/claude/magical-bohr-5pgj47/linux/install.sh | bash
#
# Instala: Ollama + modelo (Lexi 8B por defecto; JARVIS_OLLAMA_MODEL=qwen3:8b para otro), Node.js (en ~/.jarvis/node si hace falta),
# la voz natural Piper, Jarvis en ~/.jarvis/app, un servicio que lo arranca solo,
# y un icono «Jarvis» en el menú de aplicaciones que lo abre en una ventana de Google Chrome.
set -euo pipefail

REPO="AlanReyes9/jarvis"
BRANCH="${JARVIS_BRANCH:-claude/magical-bohr-5pgj47}"
JARVIS_HOME="$HOME/.jarvis"
APP_DIR="$JARVIS_HOME/app"
MODEL="${JARVIS_OLLAMA_MODEL:-lexi:8b}"
LEXI_SOURCE="hf.co/bartowski/Llama-3.1-8B-Lexi-Uncensored-V2-GGUF:Q4_K_M"
PORT=3456

say()  { printf '\033[1;36m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*"; exit 1; }
ask()  { local a=""; if [ -r /dev/tty ]; then { read -r -p "$1" a </dev/tty; } 2>/dev/null || true; fi; echo "$a"; }

[ "$(uname -s)" = "Linux" ] || die "Este instalador es para Linux."
[ "$(id -u)" -ne 0 ] || die "Ejecútalo como tu usuario normal (sin sudo); te pedirá la contraseña cuando haga falta."
ARCH="$(uname -m)"
case "$ARCH" in x86_64) NODE_ARCH=x64 ;; aarch64|arm64) NODE_ARCH=arm64 ;; *) die "Arquitectura no soportada: $ARCH" ;; esac

if command -v apt-get >/dev/null; then PKG="apt"; elif command -v dnf >/dev/null; then PKG="dnf"; elif command -v pacman >/dev/null; then PKG="pacman"; else PKG=""; fi
pkg_install() {
  case "$PKG" in
    apt) sudo apt-get update -qq && sudo apt-get install -y "$@" ;;
    dnf) sudo dnf install -y "$@" ;;
    pacman) sudo pacman -S --noconfirm --needed "$@" ;;
    *) warn "Instala a mano: $*" ;;
  esac
}

echo
say "Instalando J.A.R.V.I.S. (gratis, con Ollama)"
mkdir -p "$JARVIS_HOME"

# --- Herramientas básicas ---
NEED=()
for t in curl tar zstd; do command -v "$t" >/dev/null || NEED+=("$t"); done
command -v notify-send >/dev/null || NEED+=("libnotify-bin")
[ ${#NEED[@]} -gt 0 ] && { say "Instalando: ${NEED[*]}"; pkg_install "${NEED[@]}" || true; }

# --- Ollama ---
if ! command -v ollama >/dev/null; then
  say "Instalando Ollama…"
  curl -fsSL https://ollama.com/install.sh | sh
fi
if ! curl -s --max-time 3 http://127.0.0.1:11434/api/tags >/dev/null; then
  sudo systemctl enable --now ollama 2>/dev/null || (nohup ollama serve >/dev/null 2>&1 &)
  for _ in $(seq 1 30); do curl -s --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null && break; sleep 1; done
fi
say "Descargando el modelo $MODEL (unos 5 GB la primera vez)…"
if [ "$MODEL" = "lexi:8b" ]; then
  ollama pull "$LEXI_SOURCE" && ollama cp "$LEXI_SOURCE" lexi:8b
else
  ollama pull "$MODEL"
fi

# --- Node.js ≥ 18 ---
NODE_BIN=""
if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ]; then
  NODE_BIN="$(command -v node)"
else
  say "Instalando Node.js en ~/.jarvis/node…"
  VER="$(curl -fsSL https://nodejs.org/dist/index.json | grep -o '"version":"v22[^"]*"' | head -1 | cut -d'"' -f4)"
  rm -rf "$JARVIS_HOME/node" && mkdir -p "$JARVIS_HOME/node"
  curl -fsSL "https://nodejs.org/dist/$VER/node-$VER-linux-$NODE_ARCH.tar.xz" | tar xJ --strip-components=1 -C "$JARVIS_HOME/node"
  NODE_BIN="$JARVIS_HOME/node/bin/node"
fi
export PATH="$(dirname "$NODE_BIN"):$PATH"

# --- Jarvis ---
say "Descargando Jarvis…"
TMP="$(mktemp -d)"
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" | tar xz -C "$TMP" --strip-components=1
rm -rf "$APP_DIR" && mkdir -p "$APP_DIR"
cp -R "$TMP"/. "$APP_DIR"/
rm -rf "$TMP"
(cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund --loglevel=error)

# --- Voz natural Piper ---
PIPER="$JARVIS_HOME/piper"
if [ ! -x "$PIPER/piper" ] && [ "$ARCH" = "x86_64" -o "$ARCH" = "aarch64" ]; then
  say "Instalando la voz natural (Piper)…"
  mkdir -p "$PIPER"
  PARCH=$([ "$ARCH" = "x86_64" ] && echo x86_64 || echo aarch64)
  if curl -fsSL "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_${PARCH}.tar.gz" | tar xz --strip-components=1 -C "$PIPER"; then
    V="https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/es/es_ES/davefx/medium/es_ES-davefx-medium"
    curl -fsSL -o "$PIPER/es_ES-davefx-medium.onnx" "$V.onnx?download=true" &&
    curl -fsSL -o "$PIPER/es_ES-davefx-medium.onnx.json" "$V.onnx.json?download=true" ||
      { warn "No se pudo descargar la voz; Jarvis usará la del navegador."; rm -f "$PIPER"/*.onnx*; }
  else
    warn "No se pudo instalar Piper; Jarvis usará la voz del navegador."
  fi
fi

# --- Configuración ---
if [ ! -f "$JARVIS_HOME/.env" ]; then
  NAME="$(ask '¿Cómo quieres que te llame Jarvis? (Intro = «señor»): ')"
  {
    echo "JARVIS_BACKEND=ollama"
    echo "JARVIS_OLLAMA_MODEL=$MODEL"
    NAME="$(printf '%s' "${NAME:-señor}" | tr -d '"$`\\')"
    echo "JARVIS_USER_NAME=\"$NAME\""
  } > "$JARVIS_HOME/.env"
fi
# Si ya había configuración, usar el modelo que se acaba de instalar.
sed -i "s|^JARVIS_OLLAMA_MODEL=.*|JARVIS_OLLAMA_MODEL=$MODEL|" "$JARVIS_HOME/.env"
[ -f "$JARVIS_HOME/mcp.json" ] || echo '{ "mcpServers": {} }' > "$JARVIS_HOME/mcp.json"

# --- Servicio (arranca solo al iniciar sesión) ---
say "Creando el servicio de Jarvis…"
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/jarvis.service" <<EOF
[Unit]
Description=J.A.R.V.I.S. asistente de voz
After=network-online.target

[Service]
WorkingDirectory=$APP_DIR
EnvironmentFile=$JARVIS_HOME/.env
Environment=PORT=$PORT
Environment=PATH=$(dirname "$NODE_BIN"):$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$NODE_BIN $APP_DIR/server.js
Restart=on-failure

[Install]
WantedBy=default.target
EOF
if systemctl --user daemon-reload 2>/dev/null; then
  systemctl --user enable --now jarvis.service || warn "No se pudo activar el servicio; el icono arrancará Jarvis."
  systemctl --user restart jarvis.service 2>/dev/null || true
else
  warn "No hay systemd de usuario: el icono arrancará Jarvis cuando lo abras."
fi

# --- Navegador con reconocimiento de voz (Google Chrome) ---
if ! command -v google-chrome >/dev/null && ! command -v google-chrome-stable >/dev/null; then
  warn "El micrófono necesita Google Chrome (Chromium y Firefox no reconocen la voz)."
  if [ "$PKG" = "apt" ] && [ "$ARCH" = "x86_64" ] && [ "$(ask '¿Instalo Google Chrome ahora? [S/n]: ')" != "n" ]; then
    { curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb &&
      sudo apt-get install -y /tmp/chrome.deb; } || warn "No se pudo instalar Chrome; instálalo desde https://www.google.com/chrome/"
    rm -f /tmp/chrome.deb
  else
    warn "Instálalo desde https://www.google.com/chrome/ y abre Jarvis después."
  fi
fi

# --- Lanzador e icono ---
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons"
install -m 755 "$APP_DIR/linux/launcher.sh" "$HOME/.local/bin/jarvis"
cp "$APP_DIR/public/icon.png" "$HOME/.local/share/icons/jarvis.png"
cat > "$HOME/.local/share/applications/jarvis.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Jarvis
Comment=Asistente de voz J.A.R.V.I.S.
Exec=$HOME/.local/bin/jarvis
Icon=$HOME/.local/share/icons/jarvis.png
Terminal=false
Categories=Utility;
StartupWMClass=localhost__-Default
EOF
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
DESK="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
if [ -d "$DESK" ]; then
  cp "$HOME/.local/share/applications/jarvis.desktop" "$DESK/"
  chmod +x "$DESK/jarvis.desktop"
  gio set "$DESK/jarvis.desktop" metadata::trusted true 2>/dev/null || true
fi

echo
say "¡Listo! Abre «Jarvis» desde el menú de aplicaciones o el escritorio (o escribe: jarvis)."
echo "  Modelo: $MODEL · Configuración: ~/.jarvis/.env · Conectores: ~/.jarvis/mcp.json"
"$HOME/.local/bin/jarvis" >/dev/null 2>&1 &
