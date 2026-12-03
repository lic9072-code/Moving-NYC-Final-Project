"""Crop a map region (PDF points) with a labelled grid, for reading off coordinates by eye.
Usage: python3 tools/grid_crop.py <map> <x0> <y0> <x1> <y1> <out.png> [zoom] [step]"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
PAGE = {'diagram': 1656.0, 'geographic': 1440.77}
name, x0, y0, x1, y1, out = sys.argv[1], *map(int, sys.argv[2:6]), sys.argv[6]
z = float(sys.argv[7]) if len(sys.argv) > 7 else 4
step = int(sys.argv[8]) if len(sys.argv) > 8 else 20
im = Image.open(ROOT / f'public/maps/{name}.webp').convert('RGB'); k = im.size[0] / PAGE[name]
c = im.crop((int(x0 * k), int(y0 * k), int(x1 * k), int(y1 * k))).resize((int((x1 - x0) * z), int((y1 - y0) * z)), Image.LANCZOS)
d = ImageDraw.Draw(c)
for x in range(x0 - x0 % step + step, x1, step):
    d.line([((x - x0) * z, 0), ((x - x0) * z, c.size[1])], fill=(255, 0, 0), width=1); d.text(((x - x0) * z + 2, 2), str(x), fill=(255, 0, 0))
for y in range(y0 - y0 % step + step, y1, step):
    d.line([(0, (y - y0) * z), (c.size[0], (y - y0) * z)], fill=(255, 0, 0), width=1); d.text((2, (y - y0) * z + 2), str(y), fill=(255, 0, 0))
c.save(out)
