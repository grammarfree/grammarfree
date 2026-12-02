#!/usr/bin/env python3
"""montage.py out.png cols cell [--crop x0,y0,x1,y1 as fractions] label=path ..."""
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols, cell = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
args = sys.argv[4:]
crop = None
if args and args[0] == '--crop':
    crop = [float(x) for x in args[1].split(',')]; args = args[2:]
items = [a.split('=', 1) for a in args]
rows = (len(items) + cols - 1) // cols
pad = 22
sheet = Image.new('RGB', (cols * cell, rows * (cell + pad)), '#ffffff')
d = ImageDraw.Draw(sheet)
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 14)
except Exception: font = ImageFont.load_default()
for i, (label, path) in enumerate(items):
    im = Image.open(path).convert('RGB')
    if crop:
        w, h = im.size; im = im.crop((int(crop[0]*w), int(crop[1]*h), int(crop[2]*w), int(crop[3]*h)))
    im = im.resize((cell, int(cell * im.size[1] / im.size[0])), Image.LANCZOS if im.size[0] >= cell else Image.NEAREST)
    x, y = (i % cols) * cell, (i // cols) * (cell + pad)
    sheet.paste(im.crop((0, 0, cell, min(cell, im.size[1]))), (x, y + pad))
    d.text((x + 4, y + 3), label, fill='#000', font=font)
sheet.save(out)
print(out, sheet.size)
