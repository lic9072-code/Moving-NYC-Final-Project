"""Locate every station label on the two MTA map PDFs.

Output: lib/map-stations.json
  {map: {width, height, stations: {stationId: {segs: [[x0,y0,x1,y1,halfHeight], ...], c: [x, y]}}}}
All coordinates are normalised to the page (0..1 on each axis), so they are
independent of the resolution the map image is rendered at.

Method
  1. Read every text line set in the station-label font of each PDF.
  2. Merge stacked lines into multi-line labels.
  3. Fit a smooth lat/lon -> page transform from stations whose names are unique
     and match a label exactly, then use it to predict where every other
     station should be.
  4. Solve a one-to-one assignment between station names and labels, where the
     cost combines name similarity and distance from the predicted position.
Run: python3 tools/extract_stations.py   (needs pymupdf, numpy, scipy)
"""
import json, re, sys, collections, difflib, math, unicodedata
from pathlib import Path
import numpy as np
import pymupdf
from scipy.interpolate import RBFInterpolator
from scipy.optimize import linear_sum_assignment

ROOT = Path(__file__).resolve().parent.parent
NET = json.loads((ROOT / 'lib/network.json').read_text())
MAPS = {
    'diagram': dict(fonts={('NHaasGroteskDSPro-55Rg', 8.7), ('NHaasGroteskDSPro-65Md', 8.7)}),
    'geographic': dict(fonts={('HelveticaLTPro-Bold', 7.5)}),
}
SYN = {'avenue': 'av', 'avs': 'av', 'sts': 'st', 'street': 'st', 'square': 'sq', 'center': 'ctr', 'centre': 'ctr',
       'heights': 'hts', 'parkway': 'pkwy', 'park': 'pk', 'boulevard': 'blvd', 'road': 'rd', 'plaza': 'plz',
       'terminal': 'term', 'junction': 'jct', 'washington': 'wash', 'brooklyn': 'bklyn', 'university': 'univ',
       'place': 'pl', 'beach': 'bch', 'mount': 'mt', 'saint': 'st', 'east': 'e', 'west': 'w', 'island': 'is',
       'grand': 'grand', 'concourse': 'concourse', 'point': 'pt', 'fort': 'ft', 'airport': 'airport'}


def norm(text):
    t = unicodedata.normalize('NFKD', text).lower().replace('’', '').replace("'", '')
    t = re.sub(r'[–—\-/().,&]', ' ', t)
    return [SYN.get(w, w) for w in t.split()]


def read_lines(page, fonts):
    lines = []
    for block in page.get_text('dict')['blocks']:
        if block['type'] != 0:
            continue
        for line in block['lines']:
            spans = [s for s in line['spans'] if any(s['font'] == f and abs(s['size'] - z) < 0.25 for f, z in fonts)]
            text = ''.join(s['text'] for s in spans).strip()
            if not text or not re.search(r'[A-Za-z0-9]', text):
                continue
            x0 = min(s['bbox'][0] for s in spans); y0 = min(s['bbox'][1] for s in spans)
            x1 = max(s['bbox'][2] for s in spans); y1 = max(s['bbox'][3] for s in spans)
            dx, dy = line['dir']
            size = spans[0]['size']
            if abs(dy) < 0.05:  # horizontal
                seg = [x0, (y0 + y1) / 2, x1, (y0 + y1) / 2]
            else:  # rotated: run the segment along the bbox diagonal, inset by the glyph height
                inset = size * 0.35
                if dx * dy > 0:
                    seg = [x0 + inset, y0 + inset, x1 - inset, y1 - inset]
                else:
                    seg = [x0 + inset, y1 - inset, x1 - inset, y0 + inset]
            lines.append(dict(text=text, seg=seg, hh=size * 0.62, rot=abs(dy) >= 0.05, box=[x0, y0, x1, y1]))
    return lines


def seg_dist(a, b):
    """Smallest distance between two label centre-lines (sampled; labels are short)."""
    def pts(s):
        return [(s[0] + (s[2] - s[0]) * t / 6, s[1] + (s[3] - s[1]) * t / 6) for t in range(7)]
    return min(math.dist(p, q) for p in pts(a) for q in pts(b))


def merge_labels(lines):
    """Candidate labels: every single line, plus every stack of 2-3 lines set directly against each other.

    Station names are often broken over several lines ("Far / Rockaway / Mott Av"), and the PDF does not
    say which lines belong together, so all tight groupings are offered and the name match decides.
    """
    n = len(lines)
    adjacent = collections.defaultdict(set)
    for i in range(n):
        for j in range(i + 1, n):
            a, b = lines[i], lines[j]
            if abs(a['box'][1] - b['box'][1]) > 40 or abs(a['box'][0] - b['box'][0]) > 160:
                continue
            if a['rot'] != b['rot']:
                continue
            if seg_dist(a['seg'], b['seg']) < (a['hh'] + b['hh']) * 1.05:
                adjacent[i].add(j); adjacent[j].add(i)
    groups = {(i,) for i in range(n)}
    for i in range(n):
        for j in adjacent[i]:
            groups.add(tuple(sorted((i, j))))
            for k in adjacent[j]:
                if k != i:
                    groups.add(tuple(sorted((i, j, k))))
    out = []
    for g in groups:
        part = sorted((lines[i] for i in g), key=lambda l: (round(l['seg'][1] + l['seg'][3]), l['seg'][0]))
        xs = [v for l in part for v in (l['seg'][0], l['seg'][2])]
        ys = [v for l in part for v in (l['seg'][1], l['seg'][3])]
        out.append(dict(tokens=sum((norm(l['text']) for l in part), []), lines=part,
                        c=[sum(xs) / len(xs), sum(ys) / len(ys)], key=tuple(id(l) for l in part)))
    return out


def sim(a, b):
    if a == b:
        return 1.0
    sa, sb = ' '.join(a), ' '.join(b)
    ratio = difflib.SequenceMatcher(None, sa, sb).ratio()
    ca, cb = collections.Counter(a), collections.Counter(b)
    inter = sum((ca & cb).values()); union = sum((ca | cb).values())
    return max(ratio * 0.97, inter / union if union else 0)


def station_parts():
    parts = []
    for s in NET['stations'].values():
        for name in dict.fromkeys(s['name'].split(' / ')):
            parts.append(dict(id=s['id'], name=name, tokens=norm(name), ll=[s['lon'], s['lat']]))
    return parts


def global_fit(placed):
    src = np.array([p['ll'] for p, _ in placed]); dst = np.array([l['c'] for _, l in placed])
    mean, scale = src.mean(0), src.std(0)
    f = RBFInterpolator((src - mean) / scale, dst, kernel='thin_plate_spline', smoothing=0.05)
    return lambda ll: f((np.atleast_2d(ll) - mean) / scale)


def neighbours():
    """Station id -> ids within two stops on any service pattern."""
    near = collections.defaultdict(set)
    for pattern in NET['patterns']:
        st = pattern['stations']
        for i, a in enumerate(st):
            for j in (i - 2, i - 1, i + 1, i + 2):
                if 0 <= j < len(st):
                    near[a].add(st[j])
    return near


def line_letters(page, labels):
    """Geographic map only: the small bold letters set beside each label name the trains that stop there."""
    letters = []
    for block in page.get_text('dict')['blocks']:
        if block['type'] != 0:
            continue
        for line in block['lines']:
            for s in line['spans']:
                t = s['text'].strip()
                if s['font'] == 'HelveticaLTPro-Bold' and abs(s['size'] - 6.4) < 0.2 and re.fullmatch(r'[A-Z0-9]', t):
                    letters.append((t, (s['bbox'][0] + s['bbox'][2]) / 2, (s['bbox'][1] + s['bbox'][3]) / 2))
    for l in labels:
        x0 = min(b['box'][0] for b in l['lines']); x1 = max(b['box'][2] for b in l['lines'])
        y0 = min(b['box'][1] for b in l['lines']); y1 = max(b['box'][3] for b in l['lines'])
        l['letters'] = {t for t, x, y in letters if x0 - 6 <= x <= x1 + 6 and y0 - 4 <= y <= y1 + 11}


def untangle(page, parts, labels, placed, G, lines_of):
    """Second pass over stations that share a name ("96 St" on the 1/2/3 and on the B/C).

    Position alone cannot tell parallel lines 60 pt apart from each other, so the first pass sometimes swaps
    such labels. Here every group of same-name stations is re-assigned to the identically worded labels
    jointly, preferring the assignment in which each label sits beside a route of a colour that serves
    its station (measured against the line work in the PDF), with predicted position as the tie-break.
    """
    from scipy.optimize import linear_sum_assignment
    from audit_labels import route_points, colour_cost
    pts = route_points(page, 3.0)
    groups = collections.defaultdict(list)
    for i, p in enumerate(parts):
        groups[tuple(p['tokens'])].append(i)
    by_tokens = collections.defaultdict(list)
    for j, l in enumerate(labels):
        by_tokens[tuple(l['tokens'])].append(j)
    moved = 0
    for tokens, members in groups.items():
        cands = by_tokens.get(tokens, [])
        if len(members) < 2 or len(cands) < 2:
            continue
        outside = set()
        for i, j in placed.items():
            if i not in members:
                outside |= set(labels[j]['key'])
        cands = [j for j in cands if not set(labels[j]['key']) & outside]
        if len(cands) < 2:
            continue
        cost = np.zeros((len(members), len(cands)))
        for a, i in enumerate(members):
            for b, j in enumerate(cands):
                segs = [l['seg'] for l in labels[j]['lines']]
                c = colour_cost(segs, 1, 1, pts, lines_of[parts[i]['id']])[0] + 0.15 * math.dist(G[i], labels[j]['c'])
                letters = labels[j].get('letters')
                if letters:
                    c += -25 if letters & lines_of[parts[i]['id']] else 80
                cost[a, b] = c
        rows, cols = linear_sum_assignment(cost)
        new = {members[a]: cands[b] for a, b in zip(rows, cols) if cost[a, b] < 110}
        for i in members:
            if placed.get(i) != new.get(i):
                moved += 1
            placed.pop(i, None)
        placed.update(new)
    print(f'  same-name pass: {moved} assignments changed')


def run(name, cfg):
    page = pymupdf.open(ROOT / f'tools/source/{name}.pdf')[0]
    W, H = page.rect.width, page.rect.height
    labels = merge_labels(read_lines(page, cfg['fonts']))
    if name == 'geographic':
        line_letters(page, labels)
    parts = station_parts()
    patterns_of = collections.defaultdict(list)
    for pattern in NET['patterns']:
        for sid in set(pattern['stations']):
            patterns_of[sid].append(pattern['stations'])
    lines_of = {s['id']: set(s['lines']) for s in NET['stations'].values()}
    names = collections.Counter(tuple(p['tokens']) for p in parts)
    label_names = collections.Counter(tuple(l['tokens']) for l in labels)
    S = np.array([[sim(p['tokens'], l['tokens']) for l in labels] for p in parts])
    C = np.array([l['c'] for l in labels])
    # 1. anchors: unique name, exactly one identical label; drop those far from a smooth fit of the rest
    anchors = [(i, j) for i, p in enumerate(parts) for j, l in enumerate(labels)
               if names[tuple(p['tokens'])] == 1 and label_names[tuple(l['tokens'])] == 1 and p['tokens'] == l['tokens']]
    f = global_fit([(parts[i], labels[j]) for i, j in anchors])
    resid = [math.dist(f(parts[i]['ll'])[0], labels[j]['c']) for i, j in anchors]
    anchors = [a for a, r in zip(anchors, resid) if r < 130]
    placed = dict(anchors)          # part index -> label index
    taken = set()
    for j in placed.values():
        taken |= set(labels[j]['key'])
    by_station = collections.defaultdict(list)
    for i, p in enumerate(parts):
        by_station[p['id']].append(i)
    # 2. grow outwards: always place the unplaced name whose best label is most certain
    f = global_fit([(parts[i], labels[j]) for i, j in placed.items()])
    G = f(np.array([p['ll'] for p in parts]))
    while True:
        best = None
        for i, p in enumerate(parts):
            if i in placed:
                continue
            pts = [labels[placed[k]]['c'] for k in by_station[p['id']] if k in placed]
            for st in patterns_of[p['id']]:
                at = st.index(p['id'])
                sides = []
                for step in (-1, 1):
                    for hop in range(1, 5):
                        q = at + step * hop
                        if not 0 <= q < len(st):
                            break
                        got = [labels[placed[k]]['c'] for k in by_station[st[q]] if k in placed]
                        if got:
                            sides.append((hop, np.mean(got, 0))); break
                if len(sides) == 2:
                    (ha, a), (hb, b) = sides
                    pts.append(a + (b - a) * ha / (ha + hb))
                elif sides and sides[0][0] <= 2:
                    pts.append(sides[0][1])
            if pts:
                pred, radius = np.mean(pts, 0), 70
            else:
                pred, radius = G[i], 110
            d = np.linalg.norm(C - pred, axis=1)
            for j in np.where((d < radius) & (S[i] >= 0.72))[0]:
                if set(labels[j]['key']) & taken:
                    continue
                cost = d[j] + (1 - S[i, j]) * 400 + (0 if pts else 60)
                letters = labels[j].get('letters')
                if letters:
                    cost += -25 if letters & lines_of[p['id']] else 80
                if best is None or cost < best[0]:
                    best = (cost, i, j)
        if best is None or best[0] > 190:
            break
        _, i, j = best
        placed[i] = j
        taken |= set(labels[j]['key'])
    untangle(page, parts, labels, placed, G, lines_of)
    stations = collections.defaultdict(lambda: dict(segs=[]))
    for i, j in placed.items():
        for line in labels[j]['lines']:
            x0, y0, x1, y1 = line['seg']
            stations[parts[i]['id']]['segs'].append([round(x0 / W, 5), round(y0 / H, 5), round(x1 / W, 5), round(y1 / H, 5), round(line['hh'] / W, 5)])
    manual = json.loads((ROOT / 'tools/manual-stations.json').read_text()).get(name, {})
    for sid, segs in manual.items():
        stations[sid] = dict(segs=[[round(x0 / W, 5), round(y0 / H, 5), round(x1 / W, 5), round(y1 / H, 5), round(5.4 / W, 5)] for x0, y0, x1, y1 in segs])
    for s in stations.values():
        xs = [v for g in s['segs'] for v in (g[0], g[2])]; ys = [v for g in s['segs'] for v in (g[1], g[3])]
        s['c'] = [round(sum(xs) / len(xs), 5), round(sum(ys) / len(ys), 5)]
    missing = [s for s in NET['stations'].values() if s['id'] not in stations and 'SI' not in s['lines']]
    print(f'{name}: {len(labels)} label candidates, {len(anchors)} anchors, {len(stations)}/{len(NET["stations"])} stations placed')
    print('  missing:', '; '.join(f"{s['id']} {s['label']}" for s in missing)[:1800])
    return dict(width=W, height=H, stations=stations)


if __name__ == '__main__':
    out = {name: run(name, cfg) for name, cfg in MAPS.items()}
    (ROOT / 'lib/map-stations.json').write_text(json.dumps(out, separators=(',', ':')))
