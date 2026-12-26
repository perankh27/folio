#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_SRC="$ROOT_DIR/src-tauri/target/release/folio"
BIN_DST="$HOME/.local/bin/folio"
APP_DIR="$HOME/.local/share/applications"
ICON_SVG_DIR="$HOME/.local/share/icons/hicolor/scalable/apps"
ICON_PNG_DIR="$HOME/.local/share/icons/hicolor/128x128/apps"

if [[ "${1:-}" == "--rebuild" || ! -x "$BIN_SRC" ]]; then
  echo "Baue Folio Release-Binary (inkl. eingebettetem Frontend)..."
  pnpm --dir "$ROOT_DIR" tauri build --no-bundle
fi

mkdir -p "$HOME/.local/bin" "$APP_DIR" "$ICON_SVG_DIR" "$ICON_PNG_DIR"

install -m 755 "$BIN_SRC" "$BIN_DST"
install -m 644 "$ROOT_DIR/assets/folio.svg" "$ICON_SVG_DIR/folio.svg"
install -m 644 "$ROOT_DIR/src-tauri/icons/128x128.png" "$ICON_PNG_DIR/folio.png"

cat > "$APP_DIR/folio.desktop" <<EOF
[Desktop Entry]
Name=Folio
GenericName=Markdown Reader
Comment=Ruhiger, nativer Markdown-Reader für KDE Plasma
Exec=$BIN_DST %U
Icon=folio
Terminal=false
Type=Application
Categories=Office;Viewer;Documentation;
MimeType=text/markdown;text/x-markdown;
Keywords=markdown;md;reader;viewer;docs;
StartupWMClass=folio
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APP_DIR" || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
fi
if command -v kbuildsycoca6 >/dev/null 2>&1; then
  kbuildsycoca6 --noincremental >/dev/null 2>&1 || true
fi

echo "Folio wurde installiert:"
echo "  Binary:  $BIN_DST"
echo "  Desktop: $APP_DIR/folio.desktop"
echo "  Icon:    $ICON_SVG_DIR/folio.svg"
