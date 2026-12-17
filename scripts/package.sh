#!/usr/bin/env bash
# Builds a Chrome Web Store upload: dist/meet-autojoin-<version>.zip
# - strips the "key" field (the Web Store rejects it; the store assigns the ID)
# - includes only the files the extension needs at runtime
set -euo pipefail
cd "$(dirname "$0")/.."
FILES=(manifest.json background.js content.js config.js manual.js popup.html popup.css popup.js icons)
VERSION=$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")
if grep -q 'DEFAULT_CLIENT_ID = ""' config.js; then
  echo "warning: DEFAULT_CLIENT_ID in config.js is empty; users will have to bring their own OAuth client" >&2
fi
BUILD=$(mktemp -d)
cp -r "${FILES[@]}" "$BUILD/"
python3 - "$BUILD/manifest.json" <<'PY'
import json, sys
p = sys.argv[1]; m = json.load(open(p)); m.pop("key", None)
json.dump(m, open(p, "w"), indent=2)
PY
mkdir -p dist
OUT="dist/meet-autojoin-$VERSION.zip"
rm -f "$OUT"
(cd "$BUILD" && zip -qr - .) > "$OUT"
rm -rf "$BUILD"
echo "built $OUT"
