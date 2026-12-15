#!/bin/bash
# Instalador de J.A.R.V.I.S. para macOS (Intel y Apple Silicon).
# Uso, en Terminal:
#   curl -fsSL https://raw.githubusercontent.com/AlanReyes9/jarvis/claude/magical-bohr-5pgj47/mac/install.sh | bash
set -e

REPO="AlanReyes9/jarvis"
BRANCH="claude/magical-bohr-5pgj47"
JARVIS_HOME="$HOME/.jarvis"
export PATH="$HOME/.local/bin:$HOME/.claude/local:$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

step() { printf '\n\033[1;36m▸ %s\033[0m\n' "$1"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$1"; }
fail() { printf '\033[1;31m✗ %s\033[0m\n' "$1"; exit 1; }

[ "$(uname)" = "Darwin" ] || fail "Este instalador es solo para macOS."

step "Comprobando Node.js"
if ! command -v node >/dev/null 2>&1; then
  open "https://nodejs.org"
  fail "Falta Node.js. Instala la versión LTS desde nodejs.org (se acaba de abrir) y vuelve a ejecutar este comando."
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 18 ] || fail "Tu Node.js es muy antiguo (v$NODE_MAJOR). Instala la versión LTS desde nodejs.org."
echo "Node.js $(node -v) ✓"

step "Comprobando Google Chrome (necesario para el micrófono)"
if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  echo "Google Chrome ✓"
else
  warn "No encuentro Google Chrome. Jarvis funcionará escribiendo, pero para hablarle instala Chrome: https://www.google.com/chrome/"
fi

step "Comprobando Claude Code"
if ! command -v claude >/dev/null 2>&1; then
  echo "Instalando Claude Code…"
  curl -fsSL https://claude.ai/install.sh | bash || npm install -g @anthropic-ai/claude-code || \
    fail "No pude instalar Claude Code. Instálalo a mano (https://claude.com/claude-code) y repite."
  hash -r
fi
command -v claude >/dev/null 2>&1 || fail "Claude Code se instaló pero no lo encuentro. Cierra Terminal, ábrela de nuevo y repite."
echo "Claude Code $(claude --version 2>/dev/null | head -1) ✓"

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
  NAME=""
  if [ -r /dev/tty ]; then
    read -r -p "¿Cómo quieres que te llame Jarvis? [señor]: " NAME </dev/tty || true
  fi
  printf 'JARVIS_BACKEND=claude-code\nJARVIS_USER_NAME=%q\n' "${NAME:-señor}" > "$JARVIS_HOME/.env"
  chmod 600 "$JARVIS_HOME/.env"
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

step "Comprobando que Claude Code tiene la sesión iniciada"
if echo "Responde solo: ok" | claude -p --tools "" >/dev/null 2>&1; then
  echo "Claude Code responde ✓"
  READY=1
else
  warn "Claude Code no tiene la sesión iniciada. Escribe  claude  en Terminal, inicia sesión con tu cuenta de Claude y sal con /exit."
  READY=0
fi

printf '\n\033[1;32m✓ J.A.R.V.I.S. instalado.\033[0m Ábrelo desde Launchpad o desde %s.\n' "$DEST"
echo "Para desinstalarlo: rm -rf ~/.jarvis \"$BUNDLE\""
[ "$READY" = 1 ] && open "$BUNDLE"
exit 0
