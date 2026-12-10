// Researcher-side reads: dashboard summary, cursor traces, and file exports.
import { command, pipeline, hgetall, storageMode } from './storage.mjs';
import { K } from './keys.mjs';
import { VERSION, PAIRS, PRACTICE, TRIAL_KEYS, PRE_SURVEY, POST_SURVEY, MAP_NAMES, pairById } from './design.mjs';
import { routeText, stationName, issueLabels } from './scoring.mjs';
import { PHASES, clicks, cursorTrace } from './metrics.mjs';
import { readFileSync } from 'node:fs';

const mapStations = JSON.parse(readFileSync(new URL('./map-stations.json', import.meta.url), 'utf8'));
const NAMES = ['pre', 'quiz', 'post', 'done', ...TRIAL_KEYS.map(k => 't:' + k)];
const parse = v => (v ? JSON.parse(v) : null);

export async function loadAll({ events = false } = {}) {
  const ids = await command('SMEMBERS', K.sessions);
  const names = events ? [...NAMES, ...TRIAL_KEYS.map(k => 'e:' + k)] : NAMES;
  const out = [];
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    const results = await pipeline(chunk.map(id => ['MGET', K.session(id), ...names.map(n => K.rec(id, n))]));
    results.forEach(values => {
      const s = parse(values[0]);
      if (!s) return;
      out.push({ s, rec: Object.fromEntries(names.map((n, j) => [n, parse(values[j + 1])])) });
    });
  }
  return out.sort((a, b) => a.s.createdAt.localeCompare(b.s.createdAt));
}

function sessionFlags({ s, rec }) {
  const f = [];
  if (rec.post && rec.post.answers.attention !== '2') f.push('attention_check_failed');
  if (rec.post?.answers.outside_help === 'yes') f.push('used_outside_help');
  if ((rec.quiz?.attempts || 0) > 3) f.push('quiz_over_3_attempts');
  if (!s.device.finePointer || rec.pre?.answers.pointer === 'touch') f.push('touch_device');
  if (s.device.windowW < 1000) f.push('small_window');
  return f;
}
function trialFlags(t) {
  const f = [];
  const hidden = PHASES.reduce((n, p) => n + t.phases[p].hiddenMs, 0);
  if (hidden > 30000) f.push('away_over_30s');
  if (!t.skipped && t.phases.plan.activeMs < 3000) f.push('plan_under_3s');
  if (t.loads > 1) f.push('reloaded');
  if (t.timingMismatch) f.push('timing_mismatch');
  return f;
}
const lastStep = rec => rec.done ? 'done' : !rec.pre ? 'questionnaire' : !rec.quiz ? 'instructions' : (TRIAL_KEYS.find(k => !rec['t:' + k]) ? 'route ' + TRIAL_KEYS.find(k => !rec['t:' + k]) : 'final questions');

function trialRow(entry, key) {
  const { s, rec } = entry, t = rec['t:' + key], p = pairById(t.pair);
  return {
    sid: s.id.slice(0, 8), source: s.source, complete: Boolean(rec.done), key, practice: t.practice, pair: t.pair, level: t.level, map: t.map, hint: t.hint,
    block: t.block, position: t.position, mapFirst: s.plan.firstMap === t.map,
    from: p.fromName, to: p.toName,
    tFrom: t.phases.find_from.activeMs, tTo: t.phases.find_to.activeMs, tPlan: t.phases.plan.activeMs,
    wrongFrom: t.phases.find_from.wrong, wrongTo: t.phases.find_to.wrong, revealedFrom: t.phases.find_from.revealed, revealedTo: t.phases.find_to.revealed,
    outcome: t.score.outcome, extraStops: t.score.extraStops, extraTransfers: t.score.extraTransfers, issues: t.score.issues, confidence: t.confidence,
    pathFrom: t.metrics.find_from.cursorPath, pathTo: t.metrics.find_to.cursorPath, zoomFrom: t.metrics.find_from.maxZoom, zoomPlan: t.metrics.plan.maxZoom,
    route: routeText(t.legs), flags: trialFlags(t), sessionFlags: sessionFlags(entry),
  };
}

export async function summary() {
  const all = await loadAll();
  const [assigned, done] = await Promise.all([hgetall(K.assigned), hgetall(K.done)]);
  const trials = [];
  for (const e of all) for (const k of TRIAL_KEYS) if (e.rec['t:' + k]) trials.push(trialRow(e, k));
  const participants = all.map(e => ({
    sid: e.s.id.slice(0, 8), source: e.s.source, pid: e.s.participantId || '', createdAt: e.s.createdAt, complete: Boolean(e.rec.done), step: lastStep(e.rec),
    code: e.rec.done?.code || '', minutes: e.rec.done ? Math.round(e.rec.done.durationMs / 6000) / 10 : null, firstMap: e.s.plan.firstMap,
    windowW: e.s.device.windowW, windowH: e.s.device.windowH, pre: e.rec.pre?.answers || null, post: e.rec.post?.answers || null,
    comment: e.rec.post?.comment || '', strategy: e.rec.post?.strategy || '', quizAttempts: e.rec.quiz?.attempts || null, flags: sessionFlags(e),
  }));
  return {
    version: VERSION, storage: storageMode, generatedAt: new Date().toISOString(), mapNames: MAP_NAMES,
    pairs: PAIRS.map(p => ({ id: p.id, level: p.level, from: p.fromName, to: p.toName, tests: p.tests, bestStops: p.bestStops, hintLines: p.hintLines })),
    surveys: { pre: PRE_SURVEY, post: POST_SURVEY }, issueLabels, cells: { assigned, done }, trials, participants,
  };
}

// Cursor paths and clicks for one map x pair x phase, for the dashboard overlay.
export async function traces(params) {
  const map = params.get('map'), pair = params.get('pair'), phase = params.get('phase') || 'find_from';
  if (!mapStations[map] || !pairById(pair) || !PHASES.includes(phase)) throw Object.assign(Error('Unknown selection.'), { status: 400 });
  const all = await loadAll();
  const wanted = [];
  for (const e of all) for (const k of TRIAL_KEYS) { const t = e.rec['t:' + k]; if (t && t.map === map && t.pair === pair && (e.s.source === 'test') === (params.get('test') === '1')) wanted.push({ id: e.s.id, k, t }); }
  const picked = wanted.slice(-80);
  const raw = picked.length ? await pipeline(picked.map(w => ['GET', K.rec(w.id, 'e:' + w.k)])) : [];
  const p = pairById(pair), target = phase === 'find_to' ? p.to : p.from;
  return {
    map, pair, phase, total: wanted.length, aspect: mapStations[map].width / mapStations[map].height,
    target: mapStations[map].stations[phase === 'plan' ? p.from : target]?.c || null,
    other: phase === 'plan' ? mapStations[map].stations[p.to]?.c || null : null,
    traces: picked.map((w, i) => { const ev = parse(raw[i]) || []; return { sid: w.id.slice(0, 8), ms: w.t.phases[phase].activeMs, outcome: w.t.score.outcome, pts: cursorTrace(ev, phase), clicks: clicks(ev).filter(c => c.phase === phase) }; }),
  };
}

// ---------- exports ----------
function csvCell(v) {
  let s = v === null || v === undefined ? '' : Array.isArray(v) ? v.join(' | ') : String(v);
  if (/^\s*[=+@\-\t\r]/.test(s) && typeof v !== 'number') s = "'" + s;   // stop spreadsheets running text as formulas
  return '"' + s.replaceAll('"', '""') + '"';
}
const toCsv = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');

function trialsCsv(all) {
  const head = ['session_id', 'source', 'study_version', 'session_complete', 'first_map', 'trial_key', 'is_practice', 'trial_number', 'block', 'map', 'map_label', 'map_came_first', 'pair', 'min_transfers_needed', 'hint_shown', 'from_station', 'to_station',
    ...PHASES.flatMap(p => [`${p}_active_ms`, `${p}_raw_ms`, `${p}_hidden_ms`]),
    'find_from_wrong_clicks', 'find_from_empty_clicks', 'find_from_revealed', 'find_to_wrong_clicks', 'find_to_empty_clicks', 'find_to_revealed',
    'outcome', 'legal', 'fewest_transfers', 'optimal', 'skipped', 'transfers', 'stops', 'best_transfers', 'best_stops', 'extra_transfers', 'extra_stops', 'issues', 'first_problem_leg', 'n_trains', 'submitted_route', 'reference_route', 'confidence_1to5',
    ...PHASES.flatMap(p => [`${p}_cursor_path`, `${p}_first_move_ms`, `${p}_first_click_ms`, `${p}_view_changes`, `${p}_zoom_changes`, `${p}_max_zoom_pct`, `${p}_grid_cells_visited`]),
    'stations_picked_by_click', 'stations_picked_by_typing', 'train_selections', 'transfers_added', 'transfers_removed', 'window_w', 'window_h', 'map_w', 'map_h', 'pixel_ratio', 'page_loads', 'trial_flags', 'session_flags', 'began_utc', 'submitted_utc'];
  const rows = [head];
  for (const e of all) for (const k of TRIAL_KEYS) {
    const t = e.rec['t:' + k]; if (!t) continue;
    const p = pairById(t.pair), sc = t.score;
    rows.push([e.s.id.slice(0, 12), e.s.source, e.s.version, Boolean(e.rec.done), e.s.plan.firstMap, k, t.practice, t.practice ? '' : Number(k) + 1, t.block, t.map, MAP_NAMES[t.map], e.s.plan.firstMap === t.map, t.pair, t.level, t.hint, p.fromName, p.toName,
      ...PHASES.flatMap(ph => [t.phases[ph].activeMs, t.phases[ph].ms, t.phases[ph].hiddenMs]),
      t.phases.find_from.wrong, t.phases.find_from.miss, t.phases.find_from.revealed, t.phases.find_to.wrong, t.phases.find_to.miss, t.phases.find_to.revealed,
      sc.outcome, sc.legal, sc.legal && sc.extraTransfers === 0, sc.outcome === 'optimal', t.skipped, sc.transfers, sc.stops, sc.bestTransfers, sc.bestStops, sc.extraTransfers, sc.extraStops, sc.issues, sc.firstProblemLeg, t.legs.length, routeText(t.legs), routeText(sc.reference), t.confidence,
      ...PHASES.flatMap(ph => { const m = t.metrics[ph]; return [m.cursorPath, m.firstMoveMs, m.firstClickMs, m.viewChanges, m.zoomChanges, m.maxZoom, m.areaCells]; }),
      t.inputs.clickPicks, t.inputs.typedPicks, t.inputs.lineChanges, t.inputs.legsAdded, t.inputs.legsRemoved, t.view.windowW, t.view.windowH, t.view.mapW, t.view.mapH, t.view.pixelRatio, t.loads, trialFlags(t), sessionFlags(e), t.begunAt, t.submittedAt]);
  }
  return toCsv(rows);
}

function participantsCsv(all) {
  const d = ['userAgent', 'language', 'platform', 'screenW', 'screenH', 'windowW', 'windowH', 'pixelRatio', 'touchPoints', 'finePointer', 'canHover', 'utcOffsetMin', 'colorDepth'];
  const rows = [['session_id', 'source', 'study_version', 'started_utc', 'complete', 'last_step', 'finished_utc', 'total_minutes', 'completion_code', 'first_map', 'platform', 'participant_id', 'assignment_id', 'project_or_hit_id', 'worker_hash', 'quiz_attempts',
    ...PRE_SURVEY.map(q => 'pre_' + q.id), ...POST_SURVEY.map(q => 'post_' + q.id), 'comment', 'strategy', ...d.map(x => 'device_' + x), 'session_flags']];
  for (const e of all) {
    rows.push([e.s.id.slice(0, 12), e.s.source, e.s.version, e.s.createdAt, Boolean(e.rec.done), lastStep(e.rec), e.rec.done?.at, e.rec.done ? (e.rec.done.durationMs / 60000).toFixed(1) : '', e.rec.done?.code, e.s.plan.firstMap, e.s.platform || (e.s.source === 'mturk' ? 'mturk' : ''), e.s.participantId, e.s.assignmentId, e.s.hitId, e.s.workerHash, e.rec.quiz?.attempts,
      ...PRE_SURVEY.map(q => e.rec.pre?.answers[q.id]), ...POST_SURVEY.map(q => e.rec.post?.answers[q.id]), e.rec.post?.comment, e.rec.post?.strategy, ...d.map(x => e.s.device[x]), sessionFlags(e)]);
  }
  return toCsv(rows);
}

function legsCsv(all) {
  const rows = [['session_id', 'trial_key', 'pair', 'map', 'hint_shown', 'train_number', 'train', 'board_at', 'exit_at', 'train_stops_at_boarding', 'train_stops_at_exit', 'stops', 'problems']];
  for (const e of all) for (const k of TRIAL_KEYS) {
    const t = e.rec['t:' + k]; if (!t) continue;
    for (const l of t.score.legDetails) rows.push([e.s.id.slice(0, 12), k, t.pair, t.map, t.hint, l.leg, l.line, stationName(l.from), stationName(l.to), l.boardingServed, l.exitServed, l.stops, l.issues.map(i => issueLabels[i] || i)]);
  }
  return toCsv(rows);
}

function clicksCsv(all) {
  const rows = [['session_id', 'trial_key', 'pair', 'map', 'phase', 'ms_since_map_shown', 'x_0to1', 'y_0to1', 'result', 'station_id', 'station_name']];
  for (const e of all) for (const k of TRIAL_KEYS) {
    const t = e.rec['t:' + k]; if (!t) continue;
    for (const c of clicks(e.rec['e:' + k])) rows.push([e.s.id.slice(0, 12), k, t.pair, t.map, c.phase, c.t, c.x, c.y, c.result, c.station, c.station ? stationName(c.station) : '']);
  }
  return toCsv(rows);
}

// scope: 'real' (default) leaves sandbox runs out, 'sandbox' has only those, 'all' has both.
export async function exportFile(kind, scope = 'real') {
  const all = (await loadAll({ events: kind === 'clicks' || kind === 'raw' })).filter(e => scope === 'all' || (e.s.source === 'test') === (scope === 'sandbox'));
  const csv = { type: 'text/csv; charset=utf-8' };
  if (kind === 'trials') return { ...csv, name: 'moving-nyc-trials.csv', body: trialsCsv(all) };
  if (kind === 'participants') return { ...csv, name: 'moving-nyc-participants.csv', body: participantsCsv(all) };
  if (kind === 'legs') return { ...csv, name: 'moving-nyc-route-legs.csv', body: legsCsv(all) };
  if (kind === 'clicks') return { ...csv, name: 'moving-nyc-clicks.csv', body: clicksCsv(all) };
  if (kind === 'raw') return { type: 'application/json', name: 'moving-nyc-raw.json', body: JSON.stringify({ version: VERSION, exportedAt: new Date().toISOString(), pairs: [...PAIRS, ...PRACTICE], sessions: all.map(e => ({ session: { ...e.s, id: e.s.id.slice(0, 12) }, records: e.rec })) }) };
  throw Object.assign(Error('Unknown export.'), { status: 400 });
}
