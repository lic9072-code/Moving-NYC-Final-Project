// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.STUDY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'mnyc-test-'));
process.env.ADMIN_PASSWORD = 'test-password';
const { bestRoute, scoreRoute, linesAt } = await import('../lib/scoring.mjs');
const { PAIRS, PRACTICE, makePlan, cellKey, TRIAL_KEYS, trialSpec, publicTrial, PRE_SURVEY, POST_SURVEY } = await import('../lib/design.mjs');
const { summarise, clicks } = await import('../lib/metrics.mjs');
const { default: handler } = await import('../api/study.mjs');
const maps = JSON.parse(readFileSync(new URL('../lib/map-stations.json', import.meta.url), 'utf8'));

// ---------- scoring ----------
test('every pair needs exactly the number of transfers its level says', () => {
  for (const p of [...PAIRS, ...PRACTICE]) assert.equal(bestRoute(p.from, p.to).transfers, p.level, p.id);
  assert.deepEqual(PAIRS.map(p => p.level).sort().join(''), '000111111222');
});

test('routes are graded into the five outcome levels', () => {
  const o1 = PAIRS.find(p => p.id === 'O1');            // Pelham Bay Park -> 161 St-Yankee Stadium
  const best = scoreRoute(o1, bestRoute(o1.from, o1.to).legs, false);
  assert.equal(best.outcome, 'optimal'); assert.equal(best.extraStops, 0);
  const z2 = PAIRS.find(p => p.id === 'Z2');            // Grand Central -> Union Sq: 4/5 express is best, 6 local works
  assert.equal(scoreRoute(z2, [{ line: '4', from: z2.from, to: z2.to }], false).outcome, 'optimal');
  const local = scoreRoute(z2, [{ line: '6', from: z2.from, to: z2.to }], false);
  assert.equal(local.outcome, 'min_transfer'); assert.ok(local.extraStops > 0);
  const detour = scoreRoute(z2, [{ line: '6', from: z2.from, to: '632' }, { line: '4', from: '632', to: z2.to }], false);   // change at 33 St: the 4 does not stop there
  assert.equal(detour.legal, false);
  const viaBrooklynBridge = scoreRoute(z2, [{ line: '4', from: z2.from, to: '640' }, { line: '6', from: '640', to: z2.to }], false);
  assert.equal(viaBrooklynBridge.outcome, 'legal'); assert.equal(viaBrooklynBridge.extraTransfers, 1);
  assert.equal(scoreRoute(z2, [{ line: 'L', from: z2.from, to: z2.to }], false).outcome, 'invalid');
  assert.equal(scoreRoute(z2, [], true).outcome, 'skipped');
  assert.equal(scoreRoute(z2, [{ line: '4', from: z2.from, to: '640' }], false).legal, false, 'must end at the destination');
});

test('malformed routes are rejected rather than scored', () => {
  const z1 = PAIRS[0];
  assert.throws(() => scoreRoute(z1, null, false));
  assert.throws(() => scoreRoute(z1, Array(7).fill({ line: 'L', from: z1.from, to: z1.to }), false));
});

test('endpoint names never reveal the trains, and the hint lists the trains at the start', () => {
  for (const p of PAIRS) {
    assert.doesNotMatch(p.fromName + p.toName, /\([A-Z0-9/]+\)$/, p.id);
    assert.deepEqual(p.hintLines, linesAt(p.from));
  }
});

// ---------- maps ----------
test('every station a participant must find is clickable on both maps', () => {
  for (const p of [...PAIRS, ...PRACTICE]) for (const id of [p.from, p.to]) for (const m of ['geographic', 'diagram']) {
    const s = maps[m].stations[id];
    assert.ok(s && s.segs.length, `${id} on ${m}`);
    for (const g of s.segs) assert.ok(g.every(v => v >= 0 && v <= 1), `${id} coordinates on ${m}`);
  }
});

test('the change points of every best route are clickable on both maps', () => {
  for (const p of [...PAIRS, ...PRACTICE]) for (const leg of bestRoute(p.from, p.to).legs.slice(1)) {
    assert.ok(maps.geographic.stations[leg.from], `${p.id} ${leg.from} geographic`);
    assert.ok(maps.diagram.stations[leg.from], `${p.id} ${leg.from} diagram`);
  }
});

// ---------- design ----------
function seeded(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

test('each plan has the promised structure', () => {
  const rng = seeded(1);
  for (let k = 0; k < 200; k++) {
    const plan = makePlan({}, rng);
    assert.equal(plan.trials.length, 8);
    assert.equal(new Set(plan.trials.map(t => t.pair)).size, 8, 'no pair twice');
    for (const block of [1, 2]) {
      const b = plan.trials.filter(t => t.block === block);
      assert.equal(new Set(b.map(t => t.map)).size, 1, 'one map per block');
      assert.deepEqual(b.map(t => PAIRS.find(p => p.id === t.pair).level).sort().join(''), '0112');
      assert.equal(b.filter(t => t.hint).length, 2);
    }
    assert.notEqual(plan.trials[0].map, plan.trials[7].map);
    assert.equal(plan.trials[0].map, plan.firstMap);
    for (const level of [0, 1, 2]) {   // the hint is balanced within each difficulty level
      const l = plan.trials.filter(t => PAIRS.find(p => p.id === t.pair).level === level);
      assert.equal(l.filter(t => t.hint).length, l.length / 2);
    }
    assert.equal(plan.practice[0].map, plan.firstMap); assert.notEqual(plan.practice[1].map, plan.firstMap);
  }
});

test('assignment keeps cells and map order balanced, even with drop-outs', () => {
  const rng = seeded(7), counts = {};
  for (let k = 0; k < 96; k++) {
    const plan = makePlan(counts, rng);
    if (rng() < 0.25) continue;   // a quarter of people never finish and are not counted
    counts['order|' + plan.firstMap] = (counts['order|' + plan.firstMap] || 0) + 1;
    for (const t of plan.trials) counts[cellKey(t)] = (counts[cellKey(t)] || 0) + 1;
  }
  assert.ok(Math.abs(counts['order|geographic'] - counts['order|diagram']) <= 2);
  for (const level of [0, 1, 2]) {
    const cells = PAIRS.filter(p => p.level === level).flatMap(p => ['geographic', 'diagram'].flatMap(m => ['hint', 'none'].map(h => counts[`${p.id}|${m}|${h}`] || 0)));
    assert.ok(Math.max(...cells) - Math.min(...cells) <= 3, `level ${level}: ${cells}`);
  }
});

test('what the browser is told about a route contains no answer', () => {
  const plan = makePlan({}, seeded(3));
  for (const key of TRIAL_KEYS) {
    const pub = publicTrial(plan, key), spec = trialSpec(plan, key);
    assert.deepEqual(Object.keys(pub).sort(), ['block', 'from', 'hint', 'key', 'map', 'mapName', 'number', 'practice', 'to']);
    assert.equal(pub.hint === null, !spec.hint);
  }
});

// ---------- interaction metrics ----------
test('interaction logs are summarised per phase', () => {
  const m = summarise([['p', 0, 'find_from'], ['v', 0, 100, 5000, 5000], ['m', 100, 0, 0], ['m', 200, 3000, 4000], ['v', 300, 250, 4000, 4000], ['c', 900, 3000, 4000, 'wrong', 'X'], ['c', 1500, 3100, 4000, 'hit', 'Y'],
    ['p', 1500, 'find_to'], ['v', 1500, 250, 4000, 4000], ['m', 1600, 3100, 4000], ['p', 3000, 'plan'], ['v', 3000, 250, 4000, 4000], ['p', 9000, 'done'], ['m', 9100, 1, 1]]);
  assert.equal(m.find_from.cursorPath, 0.5); assert.equal(m.find_from.firstClickMs, 900); assert.equal(m.find_from.clicks, 2);
  assert.equal(m.find_from.zoomChanges, 1); assert.equal(m.find_from.maxZoom, 250);
  assert.equal(m.find_to.viewChanges, 0, 'the view restated at a phase start is not a change'); assert.equal(m.find_to.maxZoom, 250);
  assert.equal(m.plan.samples, 0);
  assert.equal(clicks([['p', 0, 'find_from'], ['c', 5, 1000, 2000, 'miss', '']])[0].x, 0.1);
});

// ---------- the API, end to end ----------
function call(action, { body, cookies = {}, method } = {}) {
  return new Promise(resolve => {
    const headers = { host: 'test', cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    const req = { method: method || (body ? 'POST' : 'GET'), url: '/api/study?action=' + action, headers, body };
    const out = { headers: {}, statusCode: 200 };
    const res = {
      setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; }, getHeader: k => out.headers[k.toLowerCase()],
      set statusCode(v) { out.statusCode = v; }, get statusCode() { return out.statusCode; },
      end: text => {
        for (const c of [].concat(out.headers['set-cookie'] || [])) { const [pair] = c.split(';'); const [k, v] = pair.split('='); cookies[k] = v; }
        resolve({ status: out.statusCode, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })(), cookies });
      },
    };
    handler(req, res);
  });
}
const firstAnswers = defs => Object.fromEntries(defs.map(q => [q.id, q.options[0][0]]));
const phases = { find_from: { ms: 9000, hiddenMs: 1000, wrong: 1, miss: 2, revealed: false }, find_to: { ms: 7000, hiddenMs: 0, wrong: 0, miss: 0, revealed: false }, plan: { ms: 30000, hiddenMs: 0 } };

async function wholeSession(start) {
  const cookies = {};
  let r = await call('start', { body: { consent: true, device: { windowW: 1400, windowH: 900, finePointer: true }, ...start }, cookies });
  assert.equal(r.status, 200, r.text); assert.equal(r.json.step, 'pre');
  r = await call('survey', { body: { which: 'pre', answers: firstAnswers(PRE_SURVEY) }, cookies }); assert.equal(r.json.step, 'instructions');
  r = await call('quiz', { body: { answers: { q_goal: 'c', q_timer: 'b', q_tools: 'b' } }, cookies }); assert.equal(r.json.passed, false); assert.deepEqual(r.json.wrong, ['q_goal']);
  r = await call('quiz', { body: { answers: { q_goal: 'a', q_timer: 'b', q_tools: 'b' } }, cookies }); assert.equal(r.json.passed, true);
  let state = r.json.state;
  const seen = [];
  for (const key of TRIAL_KEYS) {
    assert.equal(state.step, 'trial'); assert.equal(state.trial.key, key);
    assert.doesNotMatch(JSON.stringify(state), /reference|bestStops|hintLines|"tests"/, 'no answer key in the state');
    const t = state.trial; seen.push(t);
    const early = await call('answer', { body: { key, legs: [], skipped: true, phases }, cookies }); assert.equal(early.status, 400, 'cannot answer before the map was shown');
    await call('begin', { body: { key }, cookies });
    const legs = bestRoute(t.from.id, t.to.id).legs;
    r = await call('answer', { body: { key, legs, skipped: false, phases, confidence: 4, events: [['p', 0, 'find_from'], ['m', 50, 1, 2], ['c', 60, 1, 2, 'hit', t.from.id]], inputs: {}, view: {} }, cookies });
    assert.equal(r.status, 200, r.text);
    assert.equal(Boolean(r.json.feedback), t.practice, 'feedback only on practice routes');
    if (t.practice) assert.equal(r.json.feedback.outcome, 'optimal');
    const again = await call('answer', { body: { key, legs: [], skipped: true, phases }, cookies }); assert.equal(again.json.duplicate, true, 'a repeated submission does not overwrite');
    state = r.json.state;
  }
  assert.equal(state.step, 'post');
  r = await call('survey', { body: { which: 'post', answers: { ...firstAnswers(POST_SURVEY), attention: '2' }, comment: '=HYPERLINK("x")' }, cookies });
  assert.equal(r.json.step, 'done'); assert.match(r.json.code, /^MNYC-[0-9A-F]{8}$/);
  return { cookies, code: r.json.code, seen };
}

test('a whole session runs through the API and is stored, scored and exportable', async () => {
  const none = await call('state'); assert.equal(none.json.step, 'consent');
  assert.equal((await call('start', { body: { consent: false } })).status, 400);
  assert.equal((await call('start', { body: { consent: true, source: 'mturk', workerId: 'nope' } })).status, 400, 'MTurk needs a Worker ID');
  const { code, seen } = await wholeSession({ source: 'mturk', workerId: 'A1B2C3D4E5F6G7' });
  assert.equal(new Set(seen.filter(t => !t.practice).map(t => t.from.id)).size, 8);
  assert.equal(seen.filter(t => !t.practice && t.hint).length, 4);

  const back = await call('start', { body: { consent: true, source: 'mturk', workerId: 'a1b2c3d4e5f6g7' } });
  assert.equal(back.json.step, 'done'); assert.equal(back.json.code, code, 'the same worker gets the same code, not a second session');

  assert.equal((await call('summary')).status, 401);
  assert.equal((await call('login', { body: { password: 'wrong' } })).status, 401);
  const admin = {}; assert.equal((await call('login', { body: { password: 'test-password' }, cookies: admin })).status, 200);
  const s = (await call('summary', { cookies: admin })).json;
  assert.equal(s.participants.length, 1); assert.equal(s.participants[0].complete, true); assert.equal(s.participants[0].code, code);
  assert.equal(s.trials.length, 10); assert.ok(s.trials.every(t => t.outcome === 'optimal' && t.tFrom === 8000));
  assert.equal(Object.entries(s.cells.done).filter(([k]) => !k.startsWith('order')).reduce((n, [, v]) => n + v, 0), 8);
  assert.doesNotMatch(JSON.stringify(s), /A1B2C3D4E5F6G7/i, 'the Worker ID itself is never stored');

  const csv = (await call('export&kind=trials', { cookies: admin })).text;
  assert.equal(csv.trim().split('\r\n').length, 11);
  assert.match((await call('export&kind=participants', { cookies: admin })).text, /"'=HYPERLINK/, 'spreadsheet formulas in free text are neutralised');
  assert.equal((await call('export&kind=clicks', { cookies: admin })).text.trim().split('\r\n').length, 11);
  const tr = (await call(`traces&map=${seen[1].map}&pair=${s.trials[1].pair}&phase=find_from`, { cookies: admin })).json;
  assert.equal(tr.traces.length, 1); assert.deepEqual(tr.traces[0].pts, [1, 2]);
});

test('test sessions do not disturb the balance counters', async () => {
  const admin = {}; await call('login', { body: { password: 'test-password' }, cookies: admin });
  const before = (await call('summary', { cookies: admin })).json.cells;
  await wholeSession({ source: 'test' });
  const after = (await call('summary', { cookies: admin })).json;
  assert.deepEqual(after.cells, before); assert.equal(after.participants.length, 2);
});

test('the sandbox has its own session, is stored as a test run and stays out of the downloads', async () => {
  const cookies = {};
  assert.equal((await call('start', { body: { consent: true, source: 'friends' }, cookies })).json.step, 'pre');
  assert.equal((await call('state&sandbox=1', { cookies })).json.step, 'consent', 'a real session is not visible from the sandbox');
  const sb = await call('start&sandbox=1', { body: { consent: true, source: 'mturk', workerId: 'A1B2C3D4E5F6G7' }, cookies });
  assert.equal(sb.json.source, 'test', 'a sandbox run is always a test run'); assert.equal(sb.json.step, 'pre');
  assert.notEqual(cookies.mnyc_sandbox, cookies.mnyc_session);
  assert.equal((await call('state', { cookies })).json.source, 'friends');
  await call('leave&sandbox=1', { body: {}, cookies });
  assert.equal((await call('state&sandbox=1', { cookies })).json.step, 'consent');
  assert.equal((await call('state', { cookies })).json.step, 'pre', 'starting the sandbox over keeps the real session');

  const admin = {}; await call('login', { body: { password: 'test-password' }, cookies: admin });
  const lines = async q => (await call('export&kind=trials' + q, { cookies: admin })).text.trim().split('\r\n');
  const real = await lines(''), box = await lines('&scope=sandbox'), all = await lines('&scope=all');
  assert.ok(real.length > 1 && real.slice(1).every(r => !r.includes('"test"')), 'downloads leave sandbox runs out by default');
  assert.ok(box.length > 1 && box.slice(1).every(r => r.split(',')[1] === '"test"'));
  assert.equal(all.length, real.length + box.length - 1);
});

test('Connect participants are identified by their Connect ID and sent back to Connect at the end', async () => {
  assert.equal((await call('start', { body: { consent: true, source: 'connect' } })).status, 400, 'Connect needs a participant ID');
  assert.equal((await call('start', { body: { consent: true, source: 'connect', workerId: 'TEST' } })).status, 400, 'the test ID never becomes a real session');
  process.env.CONNECT_COMPLETION_URL = 'https://connect.cloudresearch.com/participant/project/abc123/complete';
  process.env.CONNECT_COMPLETION_CODE = 'SUBWAY42';
  const cookies = {};
  const first = await call('start', { body: { consent: true, source: 'connect', workerId: '6f2Ab9c-d', assignmentId: 'as1', hitId: 'proj1' }, cookies });
  assert.equal(first.json.platform, 'connect'); assert.equal(first.json.finish, undefined, 'the completion link is not handed out before the end');
  assert.doesNotMatch(JSON.stringify((await call('config')).json), /SUBWAY42|abc123/, 'nor is it in the public settings');
  const { code } = await wholeSession({ source: 'connect', workerId: 'c0nnect-Id_2', assignmentId: 'as2', hitId: 'proj1' });
  const back = await call('start', { body: { consent: true, source: 'connect', workerId: 'C0NNECT-ID_2' } });
  assert.equal(back.json.step, 'done'); assert.equal(back.json.code, code, 'one participation per Connect ID');
  assert.deepEqual(back.json.finish, { url: process.env.CONNECT_COMPLETION_URL, code: 'SUBWAY42' });

  process.env.CONNECT_COMPLETION_URL = 'javascript:alert(1)';
  assert.equal((await call('start', { body: { consent: true, source: 'connect', workerId: 'c0nnect-Id_2' } })).json.finish.url, '', 'only https links are used');
  process.env.CONNECT_COMPLETION_URL = 'https://connect.cloudresearch.com/participant/project/abc123/complete';

  const tryout = {};   // Connect's test link (participantId=TEST) is run by the browser as a sandbox session
  const sb = await call('start&sandbox=1', { body: { consent: true, source: 'connect', workerId: 'TEST' }, cookies: tryout });
  assert.equal(sb.json.source, 'test'); assert.equal(sb.json.platform, 'connect', 'a try-out still ends the way Connect participants will see it');

  const admin = {}; await call('login', { body: { password: 'test-password' }, cookies: admin });
  const people = (await call('summary', { cookies: admin })).json.participants;
  assert.ok(people.some(p => p.source === 'connect' && p.pid === 'c0nnect-Id_2' && p.complete), 'the Connect ID is kept as given, for approving submissions');
  const csv = (await call('export&kind=participants', { cookies: admin })).text.trim().split('\r\n');
  const col = n => csv[0].split(',').indexOf(`"${n}"`), row = csv.find(r => r.includes('c0nnect-Id_2')).split(',');
  assert.equal(row[col('platform')], '"connect"'); assert.equal(row[col('assignment_id')], '"as2"'); assert.equal(row[col('project_or_hit_id')], '"proj1"');
  assert.ok(csv.slice(1).every(r => !r.includes('"test"')), 'the try-out stays out of the download');
});
