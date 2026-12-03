// Turns the raw interaction log of one trial into summary measures.
// Event formats (t = ms since the map appeared; x, y = map coordinates x 10000):
//   ['p', t, phase]                         phase starts: find_from | find_to | plan | done
//   ['m', t, x, y]                          cursor sample (at most ~20 per second, only when it moved)
//   ['v', t, zoomPct, cx, cy]               view: zoom (100 = whole map fits) and centre; sent at each phase start and after each change
//   ['c', t, x, y, result, stationId]       click: hit | wrong | miss (find phases), pick | nopick (plan)
//   ['h', t, 1|0]                           tab hidden / visible again
//   ['b', t, action, detail]                route-builder action
export const PHASES = ['find_from', 'find_to', 'plan'];

export function summarise(events) {
  const out = {};
  for (const p of PHASES) out[p] = { cursorPath: 0, samples: 0, zoomChanges: 0, viewChanges: 0, maxZoom: null, firstMoveMs: null, firstClickMs: null, clicks: 0, areaCells: 0 };
  if (!Array.isArray(events)) return out;
  let phase = null, start = 0, last = null, lastZoom = null, carried = false;
  const cells = Object.fromEntries(PHASES.map(p => [p, new Set()]));
  for (const e of events) {
    if (!Array.isArray(e)) continue;
    const [type, t] = e;
    if (type === 'p') { phase = PHASES.includes(e[2]) ? e[2] : null; start = t; last = null; carried = true; continue; }
    if (!phase) continue;
    const s = out[phase];
    if (type === 'm') {
      if (last) s.cursorPath += Math.hypot(e[2] - last[0], e[3] - last[1]) / 10000;
      else if (s.firstMoveMs === null) s.firstMoveMs = t - start;
      last = [e[2], e[3]]; s.samples++;
      // share of the map the cursor passed over, on a 20 x 20 grid
      cells[phase].add(Math.floor(e[2] / 500) + ':' + Math.floor(e[3] / 500));
    } else if (type === 'v') {
      // The first view event after a phase marker restates the view carried over from the phase before.
      if (!carried) { s.viewChanges++; if (lastZoom !== null && e[2] !== lastZoom) s.zoomChanges++; }
      carried = false;
      lastZoom = e[2];
      s.maxZoom = Math.max(s.maxZoom ?? 0, e[2]);
    } else if (type === 'c') {
      s.clicks++;
      if (s.firstClickMs === null) s.firstClickMs = t - start;
    }
  }
  for (const p of PHASES) { out[p].cursorPath = Math.round(out[p].cursorPath * 1000) / 1000; out[p].areaCells = cells[p].size; }
  return out;
}

// Clicks as rows, for export and for the dashboard overlay.
export function clicks(events) {
  const rows = []; let phase = null;
  for (const e of events || []) {
    if (e[0] === 'p') phase = e[2];
    else if (e[0] === 'c') rows.push({ phase, t: e[1], x: e[2] / 10000, y: e[3] / 10000, result: e[4], station: e[5] || '' });
  }
  return rows;
}

export function cursorTrace(events, wanted) {
  const pts = []; let phase = null;
  for (const e of events || []) {
    if (e[0] === 'p') phase = e[2];
    else if (e[0] === 'm' && phase === wanted) pts.push(e[2], e[3]);
  }
  return pts;
}
