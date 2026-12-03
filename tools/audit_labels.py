"""Audit station labels against the line work in the map PDFs.

For every placed station, measure how far its label is from the nearest drawn route of a colour
that actually serves it. A label far from all of its own lines is probably attached to the wrong
station (typically a same-name station on a parallel line). Usage: python3 tools/audit_labels.py [limit_pt]
"""
import json, math, sys, pathlib, collections
import pymupdf

ROOT = pathlib.Path(__file__).resolve().parent.parent
NET = json.loads((ROOT / 'lib/network.json').read_text())
TRUNK = {**dict.fromkeys('123', 'red'), **dict.fromkeys('456', 'green'), '7': 'purple', **dict.fromkeys('ACE', 'blue'), **dict.fromkeys('BDFM', 'orange'),
         'G': 'lime', **dict.fromkeys('JZ', 'brown'), 'L': 'grey', 'GS': 'grey', 'FS': 'grey', 'H': 'grey', **dict.fromkeys('NQRW', 'yellow'), 'SI': 'sir'}
REF = {'red': (0.93, 0.09, 0.30), 'green': (0.0, 0.65, 0.43), 'purple': (0.68, 0.24, 0.59), 'blue': (0.0, 0.54, 0.81), 'orange': (0.96, 0.53, 0.12),
       'lime': (0.46, 0.71, 0.26), 'brown': (0.66, 0.47, 0.21), 'grey': (0.58, 0.59, 0.60), 'yellow': (1.0, 0.83, 0.0)}


def classify(rgb):
    name, d = min(((n, math.dist(rgb, c)) for n, c in REF.items()), key=lambda x: x[1])
    return name if d < 0.16 else None


def route_points(page, min_width):
    pts = collections.defaultdict(list)
    for d in page.get_drawings():
        if not d.get('color') or (d.get('width') or 0) < min_width:
            continue
        name = classify(d['color'])
        if not name:
            continue
        for item in d['items']:
            if item[0] == 'l':
                a, b = item[1], item[2]; n = max(1, int(math.dist(a, b) / 3))
                pts[name] += [(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n) for k in range(n + 1)]
            elif item[0] == 'c':
                p = item[1:5]
                for k in range(13):
                    t = k / 12; u = 1 - t
                    pts[name].append((u**3 * p[0].x + 3 * u * u * t * p[1].x + 3 * u * t * t * p[2].x + t**3 * p[3].x, u**3 * p[0].y + 3 * u * u * t * p[1].y + 3 * u * t * t * p[2].y + t**3 * p[3].y))
    return pts


def label_distance(segs, W, H, points):
    """Distance in points from a label (segments as fractions of the page, or in points with W = H = 1) to a point set."""
    best = 1e9
    for x0, y0, x1, y1, *_ in segs:
        ax, ay, bx, by = x0 * W, y0 * H, x1 * W, y1 * H
        vx, vy = bx - ax, by - ay; l2 = vx * vx + vy * vy
        for px, py in points:
            t = max(0, min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) if l2 else 0
            best = min(best, math.hypot(px - ax - t * vx, py - ay - t * vy))
    return best


def colour_cost(segs, W, H, pts, lines):
    """0 when the route drawn closest to a label is one that serves the station; otherwise a penalty that
    grows with how much closer some other route is. `pts` comes from route_points()."""
    own = {TRUNK[l] for l in lines} & set(pts)
    if not own:
        return 0.0, None, None
    dist = {c: label_distance(segs, W, H, p) for c, p in pts.items()}
    d_own = min(dist[c] for c in own); d_any = min(dist.values())
    return (0.0 if d_own - d_any < 1.5 else 40 + 3 * (d_own - d_any)) + max(0, d_own - 35) * 3, d_own, min(dist, key=dist.get)


def audit(name):
    placed = json.loads((ROOT / 'lib/map-stations.json').read_text())[name]
    page = pymupdf.open(ROOT / f'tools/source/{name}.pdf')[0]
    W, H = page.rect.width, page.rect.height
    pts = route_points(page, 3.0)
    names = collections.Counter(n for s in NET['stations'].values() for n in set(s['name'].split(' / ')))
    flagged = []
    for sid, st in placed['stations'].items():
        s = NET['stations'][sid]
        cost, d_own, nearest = colour_cost(st['segs'], W, H, pts, s['lines'])
        if cost > 0:
            shared = any(names[n] > 1 for n in s['name'].split(' / '))
            flagged.append((not shared, -cost, sid, s['label'], '/'.join(s['lines']), d_own, nearest))
    print(f'{name}: {len(flagged)} of {len(placed["stations"])} labels are closer to a route that does not serve the station than to one that does')
    for unique, cost, sid, label, lines, d_own, nearest in sorted(flagged):
        print(f'  {"same-name" if not unique else "unique   "} {sid:5} {label[:42]:42} {lines:10} own route {d_own:4.0f} pt away, nearest is {nearest}')


if __name__ == '__main__':
    for m in ('diagram', 'geographic'):
        audit(m)
