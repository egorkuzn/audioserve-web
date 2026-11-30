from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / "public"
ROOT.mkdir(parents=True, exist_ok=True)

for size, name in [(512, "icon-512.png"), (192, "icon-192.png"), (180, "icon-180.png"), (144, "favicon.png")]:
    image = Image.new("RGB", (size, size), "#111827")
    draw = ImageDraw.Draw(image)
    margin = size // 10
    draw.rounded_rectangle(
        (margin, margin, size - margin, size - margin),
        radius=size // 5,
        fill="#2563eb",
    )
    # Три спокойные волны Volna без текста, читаемые и на маленькой иконке.
    for row, amplitude in enumerate((0.10, 0.16, 0.10)):
        center_y = size * (0.34 + row * 0.16)
        points = []
        for step in range(81):
            x = size * (0.20 + 0.60 * step / 80)
            import math
            y = center_y + math.sin(step / 80 * math.tau) * size * amplitude * (1 if row != 1 else -1)
            points.append((x, y))
        draw.line(points, fill="#ffffff", width=max(3, size // 32), joint="curve")
    image.save(ROOT / name, optimize=True)
