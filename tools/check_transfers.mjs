// For every study pair, list each station where a fewest-transfer route could change trains,
// and report any that cannot be clicked on one of the maps. Usage: node tools/check_transfers.mjs
import { readFileSync } from 'node:fs';
import { network, stationName, scoreRoute } from '../lib/scoring.mjs';
import { PAIRS, PRACTICE } from '../lib/design.mjs';

const maps = JSON.parse(readFileSync(new URL('../lib/map-stations.json', import.meta.url), 'utf8'));
const hops = [];   // [line, from, to] reachable on one train
for (const p of network.patterns) for (let i = 0; i < p.stations.length; i++) for (let j = i + 1; j < p.stations.length; j++) hops.push([p.line, p.stations[i], p.stations[j]]);
const from = new Map();
for (const hop of hops) { if (!from.has(hop[1])) from.set(hop[1], []); from.get(hop[1]).push(hop); }

let problems = 0;
for (const p of [...PAIRS, ...PRACTICE]) {
  const used = new Map();   // station -> best extra stops among routes through it
  const note = legs => { const s = scoreRoute(p, legs, false); if (!s.legal || s.extraTransfers) return; for (const l of legs.slice(1)) used.set(l.from, Math.min(used.get(l.from) ?? 99, s.extraStops)); };
  if (p.level === 1) for (const [l1, , a] of from.get(p.from) || []) for (const [l2, , b] of from.get(a) || []) if (b === p.to && l2 !== l1) note([{ line: l1, from: p.from, to: a }, { line: l2, from: a, to: b }]);
  if (p.level === 2) for (const [l1, , a] of from.get(p.from) || []) for (const [l2, , b] of from.get(a) || []) if (l2 !== l1) for (const [l3, , c] of from.get(b) || []) if (c === p.to && l3 !== l2) note([{ line: l1, from: p.from, to: a }, { line: l2, from: a, to: b }, { line: l3, from: b, to: c }]);
  const rows = [...used].sort((x, y) => x[1] - y[1]);
  const missing = rows.filter(([id]) => !maps.geographic.stations[id] || !maps.diagram.stations[id]);
  console.log(`${p.id}: ${rows.length} possible transfer stations; best: ${rows.filter(r => r[1] === 0).map(r => stationName(r[0])).join(' | ') || '(direct)'}`);
  for (const [id, extra] of missing) { problems++; console.log(`   NOT CLICKABLE on ${!maps.geographic.stations[id] ? 'geographic' : ''}${!maps.diagram.stations[id] ? ' diagram' : ''}: ${stationName(id)} (${id}), +${extra} stops`); }
}
console.log(problems ? `${problems} station(s) need a manual label position.` : 'Every fewest-transfer change point is clickable on both maps.');
