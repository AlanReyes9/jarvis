#!/bin/bash
# Instalador de J.A.R.V.I.S. para macOS (Intel y Apple Silicon).
# Uso, en Terminal:
#   curl -fsSL https://raw.githubusercontent.com/AlanReyes9/jarvis/claude/magical-bohr-5pgj47/mac/install.sh | bash
# Dos motores (pregunta cuál, o fíjalo con JARVIS_ENGINE=ollama | claude):
#   - ollama: gratis y local con Ollama y el modelo Lexi 8B (JARVIS_OLLAMA_MODEL para otro).
#   - claude: Claude Code con tu suscripción de Claude.
set -e

REPO="AlanReyes9/jarvis"
BRANCH="${JARVIS_BRANCH:-claude/magical-bohr-5pgj47}"
JARVIS_HOME="$HOME/.jarvis"
export PATH="$JARVIS_HOME/node/bin:/Applications/Ollama.app/Contents/Resources:$HOME/.local/bin:$HOME/.claude/local:$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

step() { printf '\n\033[1;36m▸ %s\033[0m\n' "$1"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$1"; }
fail() { printf '\033[1;31m✗ %s\033[0m\n' "$1"; exit 1; }

[ "$(uname)" = "Darwin" ] || fail "Este instalador es solo para macOS."

ask() { local a=""; if [ -r /dev/tty ]; then { read -r -p "$1" a </dev/tty; } 2>/dev/null || true; fi; echo "$a"; }

ENGINE="${JARVIS_ENGINE:-}"
if [ -z "$ENGINE" ]; then
  echo
  echo "¿Qué cerebro quieres para Jarvis?"
  echo "  1) Gratis y local con Ollama (modelo Lexi 8B, unos 5 GB; hacen falta 16 GB de RAM)"
  echo "  2) Claude Code (más listo y rápido; usa tu suscripción de Claude)"
  case "$(ask "Elige 1 o 2 [1]: ")" in 2) ENGINE=claude ;; *) ENGINE=ollama ;; esac
fi
MODEL="${JARVIS_OLLAMA_MODEL:-lexi:8b}"
LEXI_SOURCE="hf.co/bartowski/Llama-3.1-8B-Lexi-Uncensored-V2-GGUF:Q4_K_M"

step "Comprobando Node.js"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  echo "Instalando Node.js en ~/.jarvis/node…"
  case "$(uname -m)" in arm64) NARCH=arm64 ;; *) NARCH=x64 ;; esac
  VER="$(curl -fsSL https://nodejs.org/dist/index.json | grep -o '"version":"v22[^"]*"' | head -1 | cut -d'"' -f4)"
  [ -n "$VER" ] || fail "No pude consultar la versión de Node.js. ¿Hay conexión a internet?"
  rm -rf "$JARVIS_HOME/node" && mkdir -p "$JARVIS_HOME/node"
  curl -fsSL "https://nodejs.org/dist/$VER/node-$VER-darwin-$NARCH.tar.gz" | tar xz --strip-components=1 -C "$JARVIS_HOME/node"
  hash -r
fi
echo "Node.js $(node -v) ✓"

step "Comprobando Google Chrome (necesario para el micrófono)"
if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  echo "Google Chrome ✓"
else
  warn "No encuentro Google Chrome. Jarvis funcionará escribiendo, pero para hablarle instala Chrome: https://www.google.com/chrome/"
fi

if [ "$ENGINE" = "claude" ]; then
  step "Comprobando Claude Code"
  if ! command -v claude >/dev/null 2>&1; then
    echo "Instalando Claude Code…"
    curl -fsSL https://claude.ai/install.sh | bash || npm install -g @anthropic-ai/claude-code || \
      fail "No pude instalar Claude Code. Instálalo a mano (https://claude.com/claude-code) y repite."
    hash -r
  fi
  command -v claude >/dev/null 2>&1 || fail "Claude Code se instaló pero no lo encuentro. Cierra Terminal, ábrela de nuevo y repite."
  echo "Claude Code $(claude --version 2>/dev/null | head -1) ✓"
else
  step "Comprobando Ollama"
  MACOS_MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
  [ "$MACOS_MAJOR" -ge 14 ] || fail "Ollama necesita macOS Sonoma (14) o posterior y tu Mac tiene macOS $(sw_vers -productVersion). Actualiza macOS o elige el motor Claude Code (opción 2)."
  if ! command -v ollama >/dev/null 2>&1; then
    echo "Instalando Ollama…"
    DEST_O="/Applications"; [ -w "$DEST_O" ] || { DEST_O="$HOME/Applications"; mkdir -p "$DEST_O"; }
    OZ="$(mktemp -d)"
    curl -fsSL -o "$OZ/Ollama.zip" https://ollama.com/download/Ollama-darwin.zip
    ditto -xk "$OZ/Ollama.zip" "$DEST_O"
    rm -rf "$OZ"
    export PATH="$DEST_O/Ollama.app/Contents/Resources:$PATH"
    hash -r
  fi
  command -v ollama >/dev/null 2>&1 || fail "No encuentro Ollama. Instálalo desde https://ollama.com/download y repite."
  if ! curl -s -o /dev/null --max-time 2 http://127.0.0.1:11434/api/tags; then
    open -ga Ollama 2>/dev/null || open -ga "$HOME/Applications/Ollama.app" 2>/dev/null || (nohup ollama serve >/dev/null 2>&1 &)
    for _ in $(seq 1 60); do curl -s -o /dev/null --max-time 1 http://127.0.0.1:11434/api/tags && break; sleep 1; done
  fi
  curl -s -o /dev/null --max-time 2 http://127.0.0.1:11434/api/tags || fail "Ollama no arranca. Ábrelo desde Aplicaciones y repite."
  echo "Ollama ✓"
  step "Descargando el modelo $MODEL (unos 5 GB la primera vez)"
  if [ "$MODEL" = "lexi:8b" ]; then
    ollama pull "$LEXI_SOURCE" && ollama cp "$LEXI_SOURCE" lexi:8b
  else
    ollama pull "$MODEL"
  fi
  RAM_GB=$(( $(sysctl -n hw.memsize) / 1073741824 ))
  [ "$RAM_GB" -ge 16 ] || warn "Tu Mac tiene $RAM_GB GB de RAM: un modelo de 8B puede ir muy lento. Cierra otras apps mientras usas Jarvis."
fi

step "Descargando Jarvis"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" | tar -xz -C "$TMP"
SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"
[ -f "$SRC/server.js" ] || fail "La descarga no es válida."
mkdir -p "$JARVIS_HOME"
rm -rf "$JARVIS_HOME/app"
mv "$SRC" "$JARVIS_HOME/app"

step "Instalando dependencias"
(cd "$JARVIS_HOME/app" && npm install --omit=dev --no-audit --no-fund --loglevel=error)

if [ ! -f "$JARVIS_HOME/.env" ]; then
  step "Configuración"
  NAME="$(ask "¿Cómo quieres que te llame Jarvis? [señor]: ")"
  NAME="$(printf '%s' "${NAME:-señor}" | tr -d '"$`\\')"
  echo "JARVIS_USER_NAME=\"$NAME\"" > "$JARVIS_HOME/.env"
  chmod 600 "$JARVIS_HOME/.env"
fi
# Motor elegido (se cambia al reinstalar).
grep -v '^JARVIS_BACKEND=\|^JARVIS_OLLAMA_MODEL=' "$JARVIS_HOME/.env" > "$JARVIS_HOME/.env.tmp" || true
if [ "$ENGINE" = "claude" ]; then
  echo "JARVIS_BACKEND=claude-code" >> "$JARVIS_HOME/.env.tmp"
else
  printf 'JARVIS_BACKEND=ollama\nJARVIS_OLLAMA_MODEL=%s\n' "$MODEL" >> "$JARVIS_HOME/.env.tmp"
fi
mv "$JARVIS_HOME/.env.tmp" "$JARVIS_HOME/.env"
chmod 600 "$JARVIS_HOME/.env"
[ -f "$JARVIS_HOME/mcp.json" ] || echo '{ "mcpServers": {} }' > "$JARVIS_HOME/mcp.json"

if [ "$ENGINE" = "ollama" ] && [ ! -x "$JARVIS_HOME/piper/piper" ] && [ "$(uname -m)" = "x86_64" ]; then
  step "Instalando la voz natural (Piper)"
  P="$JARVIS_HOME/piper"; mkdir -p "$P"
  V="https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/es/es_ES/davefx/medium/es_ES-davefx-medium"
  if curl -fsSL https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_macos_x64.tar.gz | tar xz --strip-components=1 -C "$P" &&
     curl -fsSL -o "$P/es_ES-davefx-medium.onnx" "$V.onnx?download=true" &&
     curl -fsSL -o "$P/es_ES-davefx-medium.onnx.json" "$V.onnx.json?download=true" &&
     (cd "$P" && echo "Hola" | ./piper --model es_ES-davefx-medium.onnx --output_file "$TMP/t.wav" >/dev/null 2>&1) && [ -s "$TMP/t.wav" ]; then
    echo "Voz Piper ✓"
  else
    rm -rf "$P"
    warn "La voz Piper no funciona en este Mac; Jarvis usará las voces de macOS (puedes descargar «Jorge (mejorada)» en Ajustes > Accesibilidad > Contenido leído)."
  fi
fi

step "Creando la app Jarvis"
DEST="/Applications"
[ -w "$DEST" ] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
BUNDLE="$DEST/Jarvis.app"
rm -rf "$BUNDLE"
mkdir -p "$BUNDLE/Contents/MacOS" "$BUNDLE/Contents/Resources"
cp "$JARVIS_HOME/app/mac/launcher.sh" "$BUNDLE/Contents/MacOS/Jarvis"
chmod +x "$BUNDLE/Contents/MacOS/Jarvis"
cat > "$BUNDLE/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Jarvis</string>
  <key>CFBundleDisplayName</key><string>J.A.R.V.I.S.</string>
  <key>CFBundleIdentifier</key><string>local.jarvis.app</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>Jarvis</string>
  <key>CFBundleIconFile</key><string>Jarvis</string>
  <key>LSUIElement</key><true/>
  <key>LSMinimumSystemVersion</key><string>10.15</string>
</dict>
</plist>
PLIST

ICONSET="$TMP/Jarvis.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z "$s" "$s" "$JARVIS_HOME/app/mac/icon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$JARVIS_HOME/app/mac/icon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$BUNDLE/Contents/Resources/Jarvis.icns" || warn "No pude crear el icono (no pasa nada)."
touch "$BUNDLE"
echo "App creada en $BUNDLE ✓"

READY=1
if [ "$ENGINE" = "claude" ]; then
  step "Comprobando que Claude Code tiene la sesión iniciada"
  if echo "Responde solo: ok" | claude -p --tools "" >/dev/null 2>&1; then
    echo "Claude Code responde ✓"
    READY=1
  else
    warn "Claude Code no tiene la sesión iniciada. Escribe  claude  en Terminal, inicia sesión con tu cuenta de Claude y sal con /exit."
    READY=0
  fi
fi

printf '\n\033[1;32m✓ J.A.R.V.I.S. instalado.\033[0m Ábrelo desde Launchpad o desde %s.\n' "$DEST"
[ "$ENGINE" = "ollama" ] && echo "Motor: Ollama con $MODEL (gratis). Calendario, Música y otras apps del Mac: pídeselo y usará AppleScript."
echo "Para desinstalarlo: rm -rf ~/.jarvis \"$BUNDLE\""
[ "$READY" = 1 ] && open "$BUNDLE"
exit 0
