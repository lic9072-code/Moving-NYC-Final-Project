// Researcher dashboard: signs in, polls the summary every 20 seconds and redraws.
const root = document.getElementById('root'), tip = document.getElementById('tip');
const SVG = 'http://www.w3.org/2000/svg';
function h(tag, props, ...kids) {
  const svg = ['svg', 'rect', 'line', 'text', 'g', 'path', 'circle'].includes(tag);
  const el = svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
async function api(action, body) {
  const res = await fetch('/api/study?action=' + action, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(Error(data.error || 'Request failed.'), { status: res.status });
  return data;
}
function hover(el, text) {
  el.addEventListener('mousemove', e => { tip.hidden = false; tip.textContent = text; tip.style.left = Math.min(e.clientX + 12, innerWidth - 290) + 'px'; tip.style.top = e.clientY + 14 + 'px'; });
  el.addEventListener('mouseleave', () => { tip.hidden = true; });
  return el;
}

// ---------- statistics ----------
const sorted = a => [...a].sort((x, y) => x - y);
const quantile = (a, q) => { if (!a.length) return null; const s = sorted(a), i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const median = a => quantile(a, 0.5);
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const share = (rows, f) => (rows.length ? rows.filter(f).length / rows.length : null);
const T95 = [0, 12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04];
const t95 = df => (df <= 30 ? T95[df] : df <= 40 ? 2.02 : df <= 60 ? 2.0 : df <= 120 ? 1.98 : 1.96);
const sec = ms => (ms == null ? '–' : (ms / 1000).toFixed(1));
const pct = x => (x == null ? '–' : Math.round(x * 100) + '%');
const num = (x, d = 1) => (x == null ? '–' : (+x.toFixed(d) === 0 ? 0 : x).toFixed(d));
const fewest = r => r.outcome === 'optimal' || r.outcome === 'min_transfer';
const MAPS = ['geographic', 'diagram'];
const OUTCOMES = [['optimal', 'Best route', '--seq-1', '#fff'], ['min_transfer', 'Fewest transfers, extra stops', '--seq-2', '#fff'], ['legal', 'Works, extra transfers', '--seq-3', '#111'], ['invalid', 'Does not work', '--seq-4', '#111'], ['skipped', 'Skipped', '--seq-0', '#111']];

// ---------- chart pieces ----------
// Grouped vertical bars: groups along x, one bar per map. Values share one axis.
function bars({ groups, format = v => v.toFixed(1), max, height = 210, unit = '' }) {
  const W = 520, H = height, L = 38, R = 8, T = 16, B = 30;
  const top = max || Math.max(1e-9, ...groups.flatMap(g => g.values.map(v => v.value || 0))) * 1.15;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].map(x => x * (top > 1.2 ? 1 : 0.01)).find(s => top / s <= 5) || top / 4;
  const y = v => T + (H - T - B) * (1 - v / top);
  const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img' });
  for (let v = 0; v <= top + 1e-9; v += step) svg.append(h('line', { class: 'gridline', x1: L, x2: W - R, y1: y(v), y2: y(v) }), h('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, max === 1 ? Math.round(v * 100) + '%' : +v.toFixed(2)));
  const gw = (W - L - R) / groups.length, bw = Math.min(30, gw / 3.2);
  groups.forEach((g, i) => {
    const cx = L + gw * (i + 0.5);
    g.values.forEach((v, k) => {
      if (v.value == null) return;
      const x = cx + (k - g.values.length / 2) * (bw + 2) + 1, yy = y(v.value), hh = Math.max(1, y(0) - yy);
      const r = Math.min(4, hh);
      svg.append(hover(h('path', { class: 'bar', fill: `var(${v.color})`, d: `M${x},${y(0)} V${yy + r} q0,${-r} ${r},${-r} H${x + bw - r} q${r},0 ${r},${r} V${y(0)} Z` }), `${g.label} · ${v.name}: ${format(v.value)}${unit} (n = ${v.n})`),
        h('text', { class: 'val', x: x + bw / 2, y: yy - 4, 'text-anchor': 'middle' }, format(v.value)));
    });
    svg.append(h('text', { x: cx, y: H - 10, 'text-anchor': 'middle' }, g.label));
  });
  svg.append(h('line', { class: 'axis', x1: L, x2: W - R, y1: y(0), y2: y(0) }));
  return svg;
}
const mapLegend = S => h('div', { class: 'legend' }, MAPS.map((m, i) => h('span', {}, h('i', { style: `background:var(--series-${i + 1})` }), `${S.mapNames[m]} (${m})`)));
const byMap = (S, rows, f) => MAPS.map((m, i) => { const r = rows.filter(x => x.map === m); return { name: S.mapNames[m], color: `--series-${i + 1}`, value: f(r), n: r.length }; });
const card = (title, note, ...kids) => h('section', { class: 'card' }, h('h2', {}, title), note && h('p', { class: 'note' }, note), kids);
function table(head, rows, cls) {
  return h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((c, i) => h('th', { class: cls?.[i] }, c)))),
    h('tbody', {}, rows.length ? rows.map(r => h('tr', {}, r.map((c, i) => h('td', { class: cls?.[i] }, c)))) : h('tr', {}, h('td', { colspan: head.length, class: 'l' }, 'No data yet.')))));
}

// ---------- state ----------
let S = null, timer = null, traceKey = '';
const F = { source: 'real', complete: 'all', flagged: 'include', trace: { map: 'geographic', pair: 'Z1', phase: 'find_from' } };

function filtered() {
  const okSource = r => (F.source === 'real' ? r.source !== 'test' : F.source === 'everything' ? true : r.source === F.source);
  const people = S.participants.filter(p => okSource(p) && (F.complete === 'all' || p.complete) && (F.flagged === 'include' || !p.flags.length));
  const ids = new Set(people.map(p => p.sid));
  const trials = S.trials.filter(t => ids.has(t.sid) && !t.practice && (F.flagged === 'include' || !t.flags.length));
  return { people, trials, started: S.participants.filter(okSource) };
}

// Within-participant comparison: each person's own Map B value minus their Map A value.
function paired(trials, value, agg) {
  const by = {};
  for (const t of trials) { const v = value(t); if (v == null) continue; ((by[t.sid] ||= { geographic: [], diagram: [] })[t.map]).push(v); }
  const pairs = Object.values(by).filter(p => p.geographic.length && p.diagram.length).map(p => [agg(p.geographic), agg(p.diagram)]);
  const d = pairs.map(([a, b]) => b - a), n = d.length, m = mean(d), s = sd(d);
  const half = n > 1 ? t95(n - 1) * s / Math.sqrt(n) : null;
  return { n, a: mean(pairs.map(p => p[0])), b: mean(pairs.map(p => p[1])), diff: m, lo: half == null ? null : m - half, hi: half == null ? null : m + half, dz: s ? m / s : null };
}

function render() {
  const { people, trials, started } = filtered();
  const done = started.filter(p => p.complete);
  const sources = [...new Set(S.participants.map(p => p.source))].sort();
  const sel = (key, options) => h('select', { onchange: e => { F[key] = e.target.value; render(); } }, options.map(([v, l]) => h('option', { value: v, selected: F[key] === v }, l)));
  const scrollY = scrollY_();

  const kids = [
    h('div', { class: 'head' }, h('h1', {}, 'Subway Map Study · Results'),
      h('span', { class: 'note' }, `Design ${S.version} · updated ${new Date(S.generatedAt).toLocaleTimeString()} · refreshes every 20 s`, S.storage === 'local' ? ' · LOCAL TEST STORAGE' : '')),
    h('div', { class: 'filters' },
      h('label', {}, 'Source', sel('source', [['real', 'All real participants'], ...sources.map(s => [s, s === 'test' ? 'Sandbox runs only' : s]), ['everything', 'Everything incl. sandbox']])),
      h('label', {}, 'Sessions', sel('complete', [['all', 'All with saved routes'], ['complete', 'Completed only']])),
      h('label', {}, 'Quality flags', sel('flagged', [['include', 'Include flagged'], ['exclude', 'Exclude flagged']])),
      h('span', { class: 'spacer' }),
      h('a', { class: 'btn', href: '/sandbox', target: '_blank', rel: 'noopener' }, 'Open the sandbox ↗'),
      h('button', { class: 'btn', onclick: load }, 'Refresh now'),
      h('button', { class: 'btn', onclick: async () => { await api('logout', {}); location.reload(); } }, 'Sign out')),

    h('div', { class: 'tiles' },
      tile(started.length, 'Sessions started'), tile(done.length, 'Completed', started.length ? pct(done.length / started.length) + ' of started' : ''),
      tile(num(median(done.map(p => p.minutes).filter(x => x != null))), 'Median minutes', 'completed sessions'),
      tile(trials.length, 'Routes in view', `${new Set(trials.map(t => t.sid)).size} participants`),
      tile(pct(share(trials, fewest)), 'Fewest-transfer routes', 'primary accuracy'),
      tile(started.filter(p => p.flags.length).length, 'Flagged sessions', 'see table below')),

    h('div', { class: 'grid g2' },
      card('Time per step, by map', 'Median seconds per route, with the clock stopped while the tab was hidden. Lower is faster.', mapLegend(S),
        bars({ unit: ' s', groups: [['Find start', 'tFrom'], ['Find destination', 'tTo'], ['Plan route', 'tPlan']].map(([label, k]) => ({ label, values: byMap(S, trials, r => { const m = median(r.map(x => x[k])); return m == null ? null : m / 1000; }) })) })),
      card('Route quality, by map', 'Share of routes. A route counts as correct for the primary measure if it works and uses the fewest transfers.',
        h('div', { class: 'legend' }, OUTCOMES.map(([, label, c]) => h('span', {}, h('i', { style: `background:var(${c})` }), label))),
        h('div', { class: 'stack' }, MAPS.flatMap(m => { const r = trials.filter(t => t.map === m); return [h('b', {}, S.mapNames[m]),
          h('div', { class: 'track' }, OUTCOMES.map(([o, label, c, ink]) => { const k = r.filter(t => t.outcome === o).length; return k ? hover(h('div', { style: `flex:${k};background:var(${c});color:${ink}` }, k / r.length >= 0.08 ? pct(k / r.length) : ''), `${S.mapNames[m]} · ${label}: ${k} of ${r.length} (${pct(k / r.length)})`) : null; })),
          h('span', { class: 'note' }, 'n = ' + r.length)]; })),
        h('h3', { style: 'margin-top:18px' }, 'Fewest-transfer share by difficulty'), mapLegend(S),
        bars({ max: 1, height: 170, format: pct, groups: [0, 1, 2].map(l => ({ label: ['Direct', 'One transfer', 'Two transfers'][l], values: byMap(S, trials.filter(t => t.level === l), r => share(r, fewest)) })) }))),

    card('Each participant compared with themselves: Map B minus Map A', 'Every participant used both maps, so the fair comparison is within person. Per participant we take the median time (or the share of routes) on each map, then average the differences. The interval is a 95% t-interval; dz is the difference in standard-deviation units. Treat these as descriptive; the exported data support a full mixed-effects analysis.',
      (() => {
        const rows = [['Find start (s)', t => t.tFrom / 1000, median, 1], ['Find destination (s)', t => t.tTo / 1000, median, 1], ['Plan route (s)', t => (t.outcome === 'skipped' ? null : t.tPlan / 1000), median, 1],
          ['Wrong clicks per route', t => t.wrongFrom + t.wrongTo, mean, 2], ['Fewest-transfer routes (share)', t => (fewest(t) ? 1 : 0), mean, 2], ['Best routes (share)', t => (t.outcome === 'optimal' ? 1 : 0), mean, 2], ['Confidence (1–5)', t => t.confidence, mean, 2]];
        return table(['Measure', S.mapNames.geographic, S.mapNames.diagram, 'B − A', '95% interval', 'dz', 'Participants'],
          rows.map(([label, f, agg, d]) => { const p = paired(trials, f, agg); return [label, num(p.a, d), num(p.b, d), p.diff == null ? '–' : (+p.diff.toFixed(d) > 0 ? '+' : '') + num(p.diff, d), p.lo == null ? '–' : `${num(p.lo, d)} to ${num(p.hi, d)}`, num(p.dz, 2), p.n]; }));
      })()),

    h('div', { class: 'grid g2' },
      card('Line hint: planning time', 'Median seconds in the planning step. “Hint” = the participant was told which trains stop at the start station.', mapLegend(S),
        bars({ unit: ' s', height: 190, groups: [[true, 'Hint'], [false, 'No hint']].map(([v, label]) => ({ label, values: byMap(S, trials.filter(t => t.hint === v && t.outcome !== 'skipped'), r => { const m = median(r.map(x => x.tPlan)); return m == null ? null : m / 1000; }) })) })),
      card('Line hint: accuracy', 'Share of routes that work and use the fewest transfers.', mapLegend(S),
        bars({ max: 1, height: 190, format: pct, groups: [[true, 'Hint'], [false, 'No hint']].map(([v, label]) => ({ label, values: byMap(S, trials.filter(t => t.hint === v), r => share(r, fewest)) })) }))),

    h('div', { class: 'grid g2' },
      card('Finding stations', 'How people searched. Times are medians; “shown” means the participant asked to be shown the station after 45 seconds.',
        table(['Measure', S.mapNames.geographic, S.mapNames.diagram], [
          ['Wrong-station clicks per route', ...MAPS.map(m => num(mean(trials.filter(t => t.map === m).map(t => t.wrongFrom + t.wrongTo)), 2))],
          ['Routes with any wrong click', ...MAPS.map(m => pct(share(trials.filter(t => t.map === m), t => t.wrongFrom + t.wrongTo > 0)))],
          ['Station shown on request', ...MAPS.map(m => pct(share(trials.filter(t => t.map === m), t => t.revealedFrom || t.revealedTo)))],
          ['Cursor travel, find start (map widths)', ...MAPS.map(m => num(median(trials.filter(t => t.map === m).map(t => t.pathFrom)), 2))],
          ['Highest zoom while finding start', ...MAPS.map(m => { const z = median(trials.filter(t => t.map === m && t.zoomFrom).map(t => t.zoomFrom)); return z == null ? '–' : Math.round(z) + '%'; })],
          ['Confidence in route (1–5)', ...MAPS.map(m => num(mean(trials.filter(t => t.map === m && t.confidence).map(t => t.confidence)), 2))]])),
      card('Order and practice effects', 'Median seconds for all three steps together. If the first block is much slower on both maps, people were still learning the task; counterbalancing keeps that from favouring either map.',
        table(['', 'When it was the first map', 'When it was the second map'], MAPS.map(m => [S.mapNames[m], ...[true, false].map(first => { const r = trials.filter(t => t.map === m && t.mapFirst === first); return r.length ? `${sec(median(r.map(t => t.tFrom + t.tTo + t.tPlan)))} s (n = ${r.length})` : '–'; })])),
        h('h3', { style: 'margin-top:14px' }, 'By position in the session'),
        table(['Route number', ...[1, 2, 3, 4, 5, 6, 7, 8]], [['Median total (s)', ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => sec(median(trials.filter(t => t.position === i).map(t => t.tFrom + t.tTo + t.tPlan))))]]))),

    card('Station pairs', 'One row per pair. Times are median seconds; “correct” is the share of routes that work with the fewest transfers.',
      table(['Pair', 'From → To', 'Transfers', ...MAPS.flatMap(m => [`${S.mapNames[m]} n`, 'find start', 'find dest.', 'plan', 'correct', 'best'])],
        S.pairs.map(p => [p.id, `${p.from} → ${p.to}`, p.level, ...MAPS.flatMap(m => { const r = trials.filter(t => t.pair === p.id && t.map === m); return [r.length, sec(median(r.map(t => t.tFrom))), sec(median(r.map(t => t.tTo))), sec(median(r.map(t => t.tPlan))), pct(share(r, fewest)), pct(share(r, t => t.outcome === 'optimal'))]; })]), [null, 'l'])),

    card('Balance of the design', 'Completed sessions per pair × map × hint cell (test sessions never count). New participants are steered toward the emptiest cells, so these numbers should stay close together.',
      (() => {
        const cols = MAPS.flatMap(m => [[m, 'hint'], [m, 'none']]), top = Math.max(1, ...Object.entries(S.cells.done).filter(([k]) => !k.startsWith('order')).map(([, v]) => v));
        return [table(['Pair', ...cols.map(([m, x]) => `${S.mapNames[m]} · ${x === 'hint' ? 'hint' : 'no hint'}`), 'Total'], S.pairs.map(p => { const v = cols.map(([m, x]) => S.cells.done[`${p.id}|${m}|${x}`] || 0);
          return [`${p.id} · ${p.from} → ${p.to}`, ...v.map(n => h('span', { class: 'cell', style: `background:color-mix(in srgb, var(--series-1) ${Math.round(n / top * 70)}%, transparent)` }, n)), v.reduce((a, b) => a + b, 0)]; })),
        h('p', { class: 'note', style: 'margin-top:8px' }, `Map order among completed sessions: ${S.mapNames.geographic} first ${S.cells.done['order|geographic'] || 0}, ${S.mapNames.diagram} first ${S.cells.done['order|diagram'] || 0}. Started (incl. unfinished): ${S.cells.assigned['order|geographic'] || 0} and ${S.cells.assigned['order|diagram'] || 0}.`)];
      })()),

    h('div', { class: 'grid g2' },
      card('Who took part', `Answers to the opening questionnaire (${people.filter(p => p.pre).length} people in view).`,
        h('div', { class: 'grid g2' }, S.surveys.pre.map(q => dist(q, people.map(p => p.pre?.[q.id]).filter(Boolean))))),
      card('What they said afterwards', 'Closing questionnaire. Agreement runs from 1 (strongly disagree) to 5 (strongly agree).',
        (() => { const posts = people.map(p => p.post).filter(Boolean);
          return [table(['Statement', S.mapNames.geographic, S.mapNames.diagram], [['Easy to find stations (mean)', ...MAPS.map(m => num(mean(posts.map(a => +a['find_' + m])), 2))], ['Easy to work out routes (mean)', ...MAPS.map(m => num(mean(posts.map(a => +a['plan_' + m])), 2))],
            ['Had used this map before', ...MAPS.map(m => pct(share(posts, a => a['seen_' + m] === 'yes')))]]),
          h('div', { class: 'grid g2', style: 'margin-top:14px' }, ['preference', 'hint_helped', 'outside_help', 'interruptions'].map(id => dist(S.surveys.post.find(q => q.id === id), posts.map(a => a[id]))))]; })())),

    card('Where people looked and clicked', 'Cursor paths and clicks for one pair on one map, drawn over the map. Up to the 80 most recent routes.',
      h('div', { class: 'filters', style: 'position:static;margin-bottom:10px' },
        h('label', {}, 'Map', traceSel('map', MAPS.map(m => [m, S.mapNames[m]]))), h('label', {}, 'Pair', traceSel('pair', S.pairs.map(p => [p.id, `${p.id} · ${p.from} → ${p.to}`]))),
        h('label', {}, 'Step', traceSel('phase', [['find_from', 'Find start'], ['find_to', 'Find destination'], ['plan', 'Plan route']]))),
      h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--series-1)' }), 'Cursor path'), h('span', {}, h('i', { style: 'background:var(--good)' }), '● Correct click'), h('span', {}, h('i', { style: 'background:var(--critical)' }), '✕ Wrong station'), h('span', {}, h('i', { style: 'background:var(--text-secondary)' }), '○ Empty area / other')),
      h('div', { id: 'trace', class: 'trace' }), h('p', { id: 'trace-note', class: 'note' })),

    card('Sessions', 'Newest first. Use the participant ID to approve or reject Connect submissions. Flags mark data to inspect, not automatic exclusions.',
      table(['Session', 'Source', 'Participant ID', 'Started', 'Status', 'Minutes', 'First map', 'Window', 'Quiz tries', 'Code', 'Flags', 'Comment'],
        [...started].reverse().map(p => [p.sid, p.source, p.pid || '–', new Date(p.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), p.complete ? 'Completed' : 'Stopped at ' + p.step, p.minutes ?? '–', S.mapNames[p.firstMap], `${p.windowW}×${p.windowH}`, p.quizAttempts ?? '–', p.code || '–',
          p.flags.length ? p.flags.map(f => h('span', { class: 'flag' }, f.replaceAll('_', ' '))) : '–', [p.strategy, p.comment].filter(Boolean).join(' · ') || '–']), [null, 'l', 'l', 'l', 'l', null, 'l', null, null, 'l', 'l', 'wrapcell'])),

    card('Download the data', 'CSV files open in Excel, R or Python. One row per route, per participant, per train taken, or per click; the raw file has everything including cursor samples. '
      + (F.source === 'test' ? 'Source is set to sandbox, so these files contain sandbox runs only.' : F.source === 'everything' ? 'Source is set to everything, so these files include sandbox runs (source = test).' : 'Sandbox runs are left out of these files.'),
      h('div', { class: 'downloads' }, [['trials', 'Routes (CSV)'], ['participants', 'Participants (CSV)'], ['legs', 'Route legs (CSV)'], ['clicks', 'Clicks (CSV)'], ['raw', 'Everything, raw (JSON)']].map(([k, label]) => h('a', { class: 'btn', href: '/api/study?action=export&kind=' + k + '&scope=' + (F.source === 'test' ? 'sandbox' : F.source === 'everything' ? 'all' : 'real') }, label)))),
  ];
  root.replaceChildren(h('div', { class: 'wrap' }, kids));
  scrollTo(0, scrollY);
  traceKey = ''; drawTraces();
}
const scrollY_ = () => window.scrollY;
const tile = (value, label, sub) => h('div', { class: 'tile' }, h('b', {}, value ?? '–'), h('span', {}, label), sub && h('small', {}, sub));
const traceSel = (key, options) => h('select', { onchange: e => { F.trace[key] = e.target.value; drawTraces(); } }, options.map(([v, l]) => h('option', { value: v, selected: F.trace[key] === v }, l)));
function dist(q, answers) {
  const total = answers.length || 1;
  return h('div', {}, h('h3', {}, q.label.length > 70 ? q.label.slice(0, 68) + '…' : q.label),
    h('div', { class: 'dist' }, q.options.flatMap(([v, label]) => { const k = answers.filter(a => a === v).length; return [h('span', {}, label), h('div', {}, hover(h('div', { class: 'b', style: `width:${k / total * 100}%` }), `${label}: ${k} of ${answers.length}`)), h('span', {}, k)]; })));
}

async function drawTraces() {
  const box = document.getElementById('trace'), note = document.getElementById('trace-note');
  if (!box) return;
  const { map, pair, phase } = F.trace, key = [map, pair, phase, F.source].join('|');
  if (key === traceKey) return; traceKey = key;
  let data;
  try { data = await api(`traces&map=${map}&pair=${pair}&phase=${phase}${F.source === 'test' ? '&test=1' : ''}`); } catch (e) { note.textContent = e.message; return; }
  if (key !== traceKey) return;
  const img = h('img', { src: `/maps/${map}.webp`, alt: '' }), canvas = h('canvas');
  box.replaceChildren(img, canvas);
  note.textContent = data.total ? `${data.traces.length} route${data.traces.length === 1 ? '' : 's'} shown${data.total > data.traces.length ? ` of ${data.total}` : ''}. The ring marks the target station.` : 'No routes recorded for this combination yet.';
  await img.decode().catch(() => {});
  const w = box.clientWidth, hgt = w / data.aspect, dpr = devicePixelRatio || 1, css = getComputedStyle(document.documentElement);
  canvas.width = w * dpr; canvas.height = hgt * dpr;
  const c = canvas.getContext('2d'); c.scale(dpr, dpr);
  c.lineWidth = 1.5; c.lineJoin = 'round'; c.globalAlpha = Math.max(0.15, Math.min(0.7, 6 / (data.traces.length || 1)));
  c.strokeStyle = css.getPropertyValue('--series-1');
  for (const t of data.traces) { c.beginPath(); for (let i = 0; i < t.pts.length; i += 2) c[i ? 'lineTo' : 'moveTo'](t.pts[i] / 1e4 * w, t.pts[i + 1] / 1e4 * hgt); c.stroke(); }
  c.globalAlpha = 0.9;
  for (const t of data.traces) for (const k of t.clicks) {
    const x = k.x * w, y = k.y * hgt;
    if (k.result === 'hit' || k.result === 'pick') { c.fillStyle = css.getPropertyValue('--good'); c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }
    else if (k.result === 'wrong') { c.strokeStyle = css.getPropertyValue('--critical'); c.lineWidth = 2; c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 4, y + 4); c.moveTo(x + 4, y - 4); c.lineTo(x - 4, y + 4); c.stroke(); }
    else { c.strokeStyle = css.getPropertyValue('--text-secondary'); c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 3.5, 0, 7); c.stroke(); }
  }
  for (const p of [data.target, data.other]) if (p) { c.strokeStyle = '#111'; c.lineWidth = 2; c.beginPath(); c.arc(p[0] * w, p[1] * hgt, 10, 0, 7); c.stroke(); }
}

// ---------- sign-in and polling ----------
function login(message) {
  clearInterval(timer);
  const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Researcher password' }), err = h('p', { class: 'err' }, message || '');
  const form = h('form', { class: 'card login' }, h('h1', {}, 'Subway Map Study'), h('p', { class: 'note' }, 'Results are available to the research team only.'), pw, h('button', { class: 'btn primary', type: 'submit' }, 'Sign in'), err);
  form.addEventListener('submit', async e => { e.preventDefault(); try { await api('login', { password: pw.value }); start(); } catch (x) { err.textContent = x.message; } });
  root.replaceChildren(form); pw.focus();
}
async function load() {
  try { S = await api('summary'); render(); }
  catch (e) { if (e.status === 401) login(); else if (!S) login(e.message); }
}
function start() { load(); clearInterval(timer); timer = setInterval(() => { if (!document.hidden && !document.querySelector('select:focus')) load(); }, 20000); }
start();
