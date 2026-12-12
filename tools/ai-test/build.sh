#!/bin/bash
# Baut eine Testkopie des Spiels ohne Three.js (Mock) nach $OUT (Standard /tmp/pixel-rts-test)
# und hängt die Hilfsfunktion window.__P.ev an, mit der Playwright Skripte im Modulbereich ausführt.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."; OUT="${OUT:-/tmp/pixel-rts-test}"
mkdir -p "$OUT/orders"; cp "$ROOT"/orders/*.png "$OUT/orders/"; cp "$ROOT"/*.js "$ROOT"/*.css "$ROOT"/index.html "$OUT"/; cp "$ROOT/brand.png" "$ROOT/wordmark.png" "$OUT/"; cp "$HERE/three-mock.js" "$OUT"/; mkdir -p "$OUT/terrain"; cp "$ROOT"/terrain/*.js "$OUT/terrain/"
mkdir -p "$OUT/missions"; cp "$ROOT"/missions/*.js "$OUT/missions/"
python3 - "$OUT" <<'PY'
import sys
p=sys.argv[1]+'/game.js'; s=open(p).read()
s=s.replace("https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","./three-mock.js")
s+="\nwindow.__P = { ev: (s, a) => eval(s)(a) };\n"
open(p,'w').write(s)
PY
echo "Testkopie: $OUT"
