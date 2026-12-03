// Route network and scoring. The network is a frozen snapshot of MTA weekday midday service
// (see lib/network.json "assumptions"); both maps are scored against the same network.
import { readFileSync } from 'node:fs';

export const network = JSON.parse(readFileSync(new URL('./network.json', import.meta.url), 'utf8'));
export const lineName = l => ({ GS: 'S (42 St Shuttle)', FS: 'S (Franklin Av Shuttle)', H: 'S (Rockaway Park Shuttle)', SI: 'SIR' }[l] || l);
export const stationName = id => network.stations[id]?.label || id;
export const linesAt = id => [...new Set(network.patterns.filter(p => p.stations.includes(id)).map(p => p.line))].sort();

const byLine = new Map();
for (const p of network.patterns) {
  if (!byLine.has(p.line)) byLine.set(p.line, []);
  byLine.get(p.line).push(p.stations);
}
const adjacency = new Map();
for (const p of network.patterns) {
  for (let i = 0; i < p.stations.length - 1; i++) {
    if (!adjacency.has(p.stations[i])) adjacency.set(p.stations[i], []);
    adjacency.get(p.stations[i]).push({ to: p.stations[i + 1], line: p.line });
  }
}

class Heap {
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { let m = i; const l = 2 * i + 1, r = l + 1; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
  get size() { return this.a.length; }
}

// Fewest transfers first, then fewest stops. A stop is each station the train stops at after boarding.
const cache = new Map();
export function bestRoute(from, to) {
  const key = from + '>' + to;
  if (cache.has(key)) return cache.get(key);
  const heap = new Heap(), seen = new Map();
  heap.push([0, { station: from, line: '', transfers: 0, stops: 0, prev: null }]);
  while (heap.size) {
    const [cost, cur] = heap.pop();
    const k = cur.station + '|' + cur.line;
    if (seen.has(k) && seen.get(k) <= cost) continue;
    seen.set(k, cost);
    if (cur.station === to && cur.stops > 0) {
      const edges = [];
      for (let n = cur; n.prev; n = n.prev) edges.unshift({ from: n.prev.station, to: n.station, line: n.line });
      const legs = [];
      for (const e of edges) { if (legs.at(-1)?.line === e.line) legs.at(-1).to = e.to; else legs.push({ ...e }); }
      const result = { transfers: cur.transfers, stops: cur.stops, legs };
      cache.set(key, result);
      return result;
    }
    for (const e of adjacency.get(cur.station) || []) {
      const transfers = cur.transfers + (cur.line && cur.line !== e.line ? 1 : 0);
      heap.push([transfers * 10000 + cur.stops + 1, { station: e.to, line: e.line, transfers, stops: cur.stops + 1, prev: cur }]);
    }
  }
  throw Error('No route exists between these stations.');
}

function legDistance(line, from, to) {
  let best = Infinity;
  for (const st of byLine.get(line) || []) {
    const a = st.indexOf(from), b = st.indexOf(to);
    if (a >= 0 && b > a) best = Math.min(best, b - a);
  }
  return best;
}

/*
 Outcome levels (mutually exclusive, best to worst):
   optimal       legal, fewest transfers, fewest stops
   min_transfer  legal, fewest transfers, but more stops than necessary
   legal         legal, but more transfers than necessary
   invalid       cannot be ridden as described (a train does not serve a station, wrong direction, etc.)
   skipped       participant chose "I can't find a route"
 "legal" requires every leg to be a real through service, legs to connect, and the route to start
 and end at the assigned stations.
*/
export function scoreRoute(task, legs, skipped = false) {
  const best = bestRoute(task.from, task.to);
  const base = { bestTransfers: best.transfers, bestStops: best.stops, reference: best.legs };
  if (skipped) return { ...base, outcome: 'skipped', legal: false, issues: ['skipped'], legDetails: [], transfers: null, stops: null, extraTransfers: null, extraStops: null, firstProblemLeg: null };
  if (!Array.isArray(legs) || legs.length < 1 || legs.length > 6) throw Object.assign(Error('A route needs between one and six trains.'), { status: 400 });
  let stops = 0, through = true;
  const issues = new Set(), legDetails = [];
  legs.forEach((leg, index) => {
    if (!network.stations[leg?.from] || !network.stations[leg?.to] || typeof leg.line !== 'string' || !byLine.has(leg.line)) throw Object.assign(Error('Choose every train and station from the options given.'), { status: 400 });
    const here = [];
    const patterns = byLine.get(leg.line);
    const boards = patterns.some(st => st.includes(leg.from)), exits = patterns.some(st => st.includes(leg.to));
    if (!boards) here.push('line_not_at_boarding');
    if (!exits) here.push('line_not_at_exit');
    if (leg.from === leg.to) here.push('no_movement');
    const distance = legDistance(leg.line, leg.from, leg.to);
    if (boards && exits && leg.from !== leg.to && !Number.isFinite(distance)) here.push('no_through_service');
    if (Number.isFinite(distance)) stops += distance; else through = false;
    if (index > 0 && legs[index - 1].to !== leg.from) { through = false; here.push('disconnected_transfer'); }
    if (index === 0 && leg.from !== task.from) here.push('wrong_start');
    if (index === legs.length - 1 && leg.to !== task.to) here.push('wrong_destination');
    here.forEach(i => issues.add(i));
    legDetails.push({ leg: index + 1, line: leg.line, from: leg.from, to: leg.to, boardingServed: boards, exitServed: exits, stops: Number.isFinite(distance) ? distance : null, issues: here });
  });
  // Staying on the same train through a "transfer" is not a transfer; reversing direction is.
  let transfers = legs.length - 1;
  for (let i = 1; i < legs.length; i++) {
    if (legs[i].line !== legs[i - 1].line) continue;
    const continuous = byLine.get(legs[i].line).some(st => { const a = st.indexOf(legs[i - 1].from), b = st.indexOf(legs[i].from), c = st.indexOf(legs[i].to); return a >= 0 && a < b && b < c; });
    if (continuous) transfers--;
  }
  const endpoints = legs[0].from === task.from && legs.at(-1).to === task.to;
  const legal = through && endpoints;
  let outcome = 'invalid';
  if (legal) {
    if (transfers > best.transfers) { outcome = 'legal'; issues.add('extra_transfers'); }
    else if (stops > best.stops) { outcome = 'min_transfer'; issues.add('extra_stops'); }
    else outcome = 'optimal';
    if (transfers < best.transfers || (transfers === best.transfers && stops < best.stops)) issues.add('model_review');
  }
  return {
    ...base, outcome, legal, issues: [...issues], legDetails,
    transfers, stops: legal ? stops : null,
    extraTransfers: legal ? transfers - best.transfers : null,
    extraStops: legal && transfers === best.transfers ? stops - best.stops : null,
    firstProblemLeg: legDetails.find(l => l.issues.length)?.leg ?? null,
  };
}

export const issueLabels = {
  skipped: 'Skipped',
  line_not_at_boarding: 'Train does not stop at the boarding station',
  line_not_at_exit: 'Train does not stop at the exit or transfer station',
  no_through_service: 'Train serves both stations but not in that direction',
  disconnected_transfer: 'Transfer stations do not connect',
  no_movement: 'Same boarding and exit station',
  wrong_start: 'Wrong starting station',
  wrong_destination: 'Wrong destination station',
  extra_transfers: 'More transfers than necessary',
  extra_stops: 'More stops than necessary',
  model_review: 'Better than the reference route: check the scoring model',
};
export const routeText = legs => (legs || []).map(l => `${stationName(l.from)} → ${lineName(l.line)} → ${stationName(l.to)}`).join(' | ');
