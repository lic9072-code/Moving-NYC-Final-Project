"""Contact sheet of map crops with the matched label segments drawn on, for checking station positions by eye.
Usage: python3 tools/verify_sheet.py <map> <out.png> <stationId> [...]"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
net = json.loads((ROOT / 'lib/network.json').read_text())
data = json.loads((ROOT / 'lib/map-stations.json').read_text())
name, out, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
im = Image.open(ROOT / f'public/maps/{name}.webp').convert('RGB')
W, H = im.size
m = data[name]
half = int(0.058 * W); cell = 300; cols = 7
rows = (len(ids) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell, rows * (cell + 16)), 'white')
for n, sid in enumerate(ids):
    st = m['stations'].get(sid)
    tile = Image.new('RGB', (cell, cell + 16), '#ffdddd')
    d = ImageDraw.Draw(tile)
    if st:
        cx, cy = st['c'][0] * W, st['c'][1] * H
        crop = im.crop((int(cx - half), int(cy - half), int(cx + half), int(cy + half))).resize((cell, cell), Image.LANCZOS)
        tile.paste(crop, (0, 16)); k = cell / (2 * half)
        for x0, y0, x1, y1, hh in st['segs']:
            d.line([((x0 * W - cx + half) * k, (y0 * H - cy + half) * k + 16 + hh * W * k), ((x1 * W - cx + half) * k, (y1 * H - cy + half) * k + 16 + hh * W * k)], fill='red', width=2)
        if 'dot' in st:
            dx, dy = (st['dot'][0] * W - cx + half) * k, (st['dot'][1] * H - cy + half) * k + 16
            d.ellipse([dx - 9, dy - 9, dx + 9, dy + 9], outline='#00a000', width=2)
    d.rectangle([0, 0, cell, 15], fill='black')
    d.text((3, 2), f"{sid} {net['stations'][sid]['label'][:44]}" + ('' if st else '  MISSING'), fill='white')
    sheet.paste(tile, ((n % cols) * cell, (n // cols) * (cell + 16)))
sheet.save(out)
