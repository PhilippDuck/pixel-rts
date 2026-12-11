# Erzeugt das transparente Pixelfront-Logo und die PWA-Icons aus derselben Vorlage.
# Aufruf: python3 tools/icon/make_icons.py (Pillow).
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent
BG = (5, 10, 37, 255)
brand = Image.open(SOURCE / 'brand-source.png').convert('RGBA')
brand.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / 'brand.png', optimize=True)

def icon(size, span):
    im = Image.new('RGBA', (size, size), BG)
    logo = brand.resize((span, span), Image.Resampling.LANCZOS)
    im.alpha_composite(logo, ((size-span)//2, (size-span)//2))
    return im.convert('RGB')

for size in (192, 512):
    icon(size, size).save(ROOT / f'icon-{size}.png', optimize=True)
# Zusätzlicher Rand für runde Android-Masken.
icon(512, 400).save(ROOT / 'icon-maskable-512.png', optimize=True)
