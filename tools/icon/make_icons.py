# Erzeugt die App-Icons (icon-192.png, icon-512.png, icon-maskable-512.png) für Pixelfront:
# schwebende Insel mit Panzer aus dem alten Icon (16-px-Raster), darunter "PIXEL / FRONT" in Pixelschrift.
# Aufruf aus dem Repo-Wurzelverzeichnis: python3 tools/icon/make_icons.py (braucht Pillow und tools/icon/island.png)
from PIL import Image, ImageDraw
BG = (15, 22, 38); YEL = (255, 225, 77); RED = (168, 53, 42); STAR = (223, 232, 248)
FONT = {  # Pixelschrift, 5 Zeilen hoch, variable Breite
 'P': ['111', '101', '111', '100', '100'], 'I': ['111', '010', '010', '010', '111'], 'X': ['101', '101', '010', '101', '101'],
 'E': ['111', '100', '110', '100', '111'], 'L': ['100', '100', '100', '100', '111'], 'F': ['111', '100', '110', '100', '100'],
 'R': ['110', '101', '110', '101', '101'], 'O': ['111', '101', '101', '101', '111'], 'N': ['1001', '1101', '1011', '1001', '1001'],
 'T': ['111', '010', '010', '010', '010'] }
def word_w(w, c): return (sum(len(FONT[ch][0]) for ch in w) + len(w) - 1) * c
def draw_word(d, w, x, y, c, sh):
  for col, dy in ((RED, sh), (YEL, 0)):
    cx = x
    for ch in w:
      g = FONT[ch]
      for r, row in enumerate(g):
        for k, b in enumerate(row):
          if b == '1': d.rectangle([cx + k * c, y + r * c + dy, cx + (k + 1) * c - 1, y + (r + 1) * c - 1 + dy], fill=col)
      cx += (len(g[0]) + 1) * c
def art(size=512):
  """Inhalt ohne Rand: Insel oben, Schrift unten, auf 512×512"""
  im = Image.new('RGB', (512, 512), BG); d = ImageDraw.Draw(im)
  isl = Image.open('tools/icon/island.png')  # Insel freigestellt, 16-px-Raster
  isl = isl.resize((isl.width * 10 // 16, isl.height * 10 // 16), Image.NEAREST)  # 16 → 10 px je Pixel, bleibt scharf
  im.paste(isl, ((512 - isl.width) // 2, 34), isl)
  c = 14
  for i, w in enumerate(['PIXEL', 'FRONT']): draw_word(d, w, (512 - word_w(w, c)) // 2, 318 + i * 6 * c + i * 4, c, 6)
  for x, y in [(60, 60), (440, 44), (452, 250), (48, 230), (100, 150)]: d.rectangle([x, y, x + 9, y + 9], fill=STAR)
  return im
a = art()
a.save('icon-512.png'); a.resize((192, 192), Image.NEAREST).save('icon-192.png')
m = Image.new('RGB', (512, 512), BG); s = a.resize((392, 392), Image.NEAREST); m.paste(s, (60, 60)); m.save('icon-maskable-512.png')  # sichere Zone für runde Masken
