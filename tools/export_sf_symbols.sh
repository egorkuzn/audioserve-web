#!/bin/sh
# Регенерация src/icons/sf-symbols.ts из системных SF Symbols (macOS).
# Требуется: brew install yapstudios/tap/sfsym
set -eu

SYMBOLS="
textformat.abc
clock
dot.radiowaves.left.and.right
arrow.down.circle
arrow.down.circle.fill
play.fill
play.circle
pause.fill
backward.fill
forward.fill
gobackward.15
goforward.15
speedometer
speaker.wave.3.fill
chevron.down
chevron.left
chevron.right
square.and.arrow.down
clock.arrow.circlepath
checkmark
checkmark.circle
waveform
circle.lefthalf.filled
trash
info.circle
rectangle.portrait.and.arrow.right
line.3.horizontal
xmark
music.note
"

OUT_DIR="$(mktemp -d)"
trap 'rm -rf "$OUT_DIR"' EXIT

cd "$(dirname "$0")/.."

for n in $SYMBOLS; do
  sfsym export "$n" --web-inline -o "$OUT_DIR/${n//./_}.svg"
done

python3 - "$OUT_DIR" > src/icons/sf-symbols.ts <<'EOF'
import json, os, sys
d = sys.argv[1]
print("// SF Symbols 7, векторные пути из системного рендерера macOS (sfsym).")
print("// Не редактировать вручную — регенерация: tools/export_sf_symbols.sh")
print("export const SF_SYMBOLS: Record<string, string> = {")
for f in sorted(os.listdir(d)):
    if f.endswith(".svg"):
        name = f[:-4].replace("_", ".")
        svg = open(os.path.join(d, f)).read().strip()
        print(f"  {json.dumps(name)}: {json.dumps(svg)},")
print("};")
EOF

echo "src/icons/sf-symbols.ts обновлён"
