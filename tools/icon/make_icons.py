# Erzeugt die Pixelfront-Logodateien aus den freigegebenen Vorlagen.
# Aufruf im Repo-Wurzelverzeichnis: python3 tools/icon/make_icons.py (Pillow).
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent
brand = Image.open(SOURCE / 'brand-source.png').convert('RGBA')
icon = Image.open(SOURCE / 'icon-source.png').convert('RGB')
brand.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / 'brand.png', optimize=True)
for size in (192, 512):
    icon.resize((size, size), Image.Resampling.LANCZOS).save(ROOT / f'icon-{size}.png', optimize=True)
# Zusätzlicher Rand sorgt dafür, dass auch runde Android-Masken nichts abschneiden.
maskable = Image.new('RGB', (512, 512), icon.getpixel((0, 0)))
inner = icon.resize((350, 350), Image.Resampling.LANCZOS)
maskable.paste(inner, (81, 81))
maskable.save(ROOT / 'icon-maskable-512.png', optimize=True)
