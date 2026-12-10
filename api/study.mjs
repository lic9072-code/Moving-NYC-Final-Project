// Single API endpoint: /api/study?action=...
import { randomBytes, createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { command, pipeline, getJson, setJson, mgetJson, hgetall, adminPassword, isHosted, storageMode } from '../lib/storage.mjs';
import { VERSION, PAIRS, MAP_NAMES, TRIAL_KEYS, PRE_SURVEY, POST_SURVEY, QUIZ, makePlan, trialSpec, publicTrial, pairById, cellKey } from '../lib/design.mjs';
import { network, scoreRoute, routeText, lineName, issueLabels } from '../lib/scoring.mjs';
import { summarise } from '../lib/metrics.mjs';
import { STUDY } from '../lib/config.mjs';
import { readFileSync } from 'node:fs';
import * as research from '../lib/research.mjs';
import { prefix, K } from '../lib/keys.mjs';

const mapStations = JSON.parse(readFileSync(new URL('../lib/map-stations.json', import.meta.url), 'utf8'));
const RECORDS = ['pre', 'quiz', 'post', 'done', ...TRIAL_KEYS.map(k => 't:' + k)];

const fail = (message, status = 400) => Object.assign(Error(message), { status });
const cookie = (req, name) => req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1);
function setCookie(res, name, value, maxAge) {
  const prev = res.getHeader('Set-Cookie');
  const next = `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHosted ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', prev ? [].concat(prev, next) : next);
}
const same = (a, b) => { const x = Buffer.from(a || ''), y = Buffer.from(b || ''); return x.length === y.length && timingSafeEqual(x, y); };
const num = (v, lo, hi, dflt = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; };
const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

async function adminToken() { return createHmac('sha256', await adminPassword()).update('mnyc-admin-session').digest('hex'); }
async function requireAdmin(req) { if (!same(cookie(req, 'mnyc_admin'), await adminToken())) throw fail('Please sign in.', 401); }
async function workerHash(id) { return createHmac('sha256', await adminPassword()).update('worker:' + id.toUpperCase()).digest('hex').slice(0, 32); }

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) for await (const chunk of req) { raw += chunk; if (raw.length > 1_500_000) throw fail('Request too large.', 413); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw fail('Malformed request.'); }
}

async function loadSession(req, name) {
  const id = cookie(req, name);
  if (!id || !/^[a-f0-9]{40}$/.test(id)) throw fail('No session.', 401);
  const s = await getJson(K.session(id));
  if (!s) throw fail('No session.', 401);
  return s;
}
async function records(s) {
  const values = await mgetJson(RECORDS.map(r => K.rec(s.id, r)));
  return Object.fromEntries(RECORDS.map((r, i) => [r, values[i]]));
}

// Recruiting platforms that pay participants. The platform is remembered separately from the source so a sandbox
// try-out of a platform link (source "test") still ends the way that platform's participants will see it.
const PLATFORMS = ['mturk', 'connect'];
const platformOf = s => s.platform || (s.source === 'mturk' ? 'mturk' : '');
// Where a Connect participant goes when they finish. CloudResearch Connect issues one completion link and one
// completion code per project; they are only handed out once the last question is answered.
function finish(s) {
  if (platformOf(s) !== 'connect') return null;
  const url = (process.env.CONNECT_COMPLETION_URL || '').trim();
  return { url: /^https:\/\/[^\s"'<>]+$/.test(url) ? url : '', code: clean(process.env.CONNECT_COMPLETION_CODE, 40) };
}

// What the participant's browser should show next. Never includes an answer key.
function view(s, rec) {
  const base = { id: s.id.slice(0, 8), source: s.source, platform: platformOf(s), storage: storageMode, total: 8 };
  if (!rec.pre) return { ...base, step: 'pre' };
  if (!rec.quiz) return { ...base, step: 'instructions' };
  const key = TRIAL_KEYS.find(k => !rec['t:' + k]);
  if (key) {
    const done = TRIAL_KEYS.filter(k => !k.startsWith('p') && rec['t:' + k]).length;
    return { ...base, step: 'trial', trial: publicTrial(s.plan, key), completed: done, blockStart: key === 'p1' || key === 'p2', firstMap: s.plan.firstMap };
  }
  if (!rec.post) return { ...base, step: 'post', mapOrder: [s.plan.firstMap, s.plan.firstMap === 'geographic' ? 'diagram' : 'geographic'] };
  return { ...base, step: 'done', code: rec.done?.code, mturk: s.source === 'mturk', finish: finish(s) };
}

function validateSurvey(defs, answers) {
  const out = {};
  for (const q of defs) {
    const v = answers?.[q.id];
    if (!q.options.some(o => o[0] === v)) throw fail('Please answer every question.');
    out[q.id] = v;
  }
  return out;
}

function validatePhase(p, withClicks) {
  const ms = num(p?.ms, 0, 3_600_000);
  const o = { ms: Math.round(ms), hiddenMs: Math.round(num(p?.hiddenMs, 0, ms)) };
  o.activeMs = o.ms - o.hiddenMs;
  if (withClicks) Object.assign(o, { wrong: num(p?.wrong, 0, 500), miss: num(p?.miss, 0, 500), revealed: p?.revealed === true });
  return o;
}

function validateEvents(events) {
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const e of events.slice(0, 12000)) {
    if (!Array.isArray(e) || e.length < 2 || e.length > 7 || typeof e[0] !== 'string' || e[0].length > 2) continue;
    out.push(e.map((v, i) => (i === 0 ? v : typeof v === 'number' ? Math.round(v) : clean(v, 40))));
  }
  return out;
}

// A route in words for practice feedback: "5 to Franklin Av-Medgar Evers College, then 4 to Crown Hts-Utica Av".
const plainRoute = legs => (legs || []).map(l => `${lineName(l.line)} to ${(network.stations[l.to]?.name || 'an unknown station').split(' / ')[0]}`).join(', then ');

const publicConfig = () => ({
  version: VERSION, study: { ...STUDY }, mapNames: MAP_NAMES,
  pre: PRE_SURVEY, post: POST_SURVEY, quiz: QUIZ.map(({ answer, ...q }) => q),
  stations: Object.values(network.stations).filter(s => !s.lines.includes("SI")).map(s => ({ id: s.id, label: s.label, name: s.name })).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })),
  lines: ['1', '2', '3', '4', '5', '6', '7', 'A', 'C', 'E', 'B', 'D', 'F', 'M', 'G', 'J', 'L', 'N', 'Q', 'R', 'W', 'GS', 'FS', 'H'].map(id => ({ id, label: lineName(id) })),
  maps: Object.fromEntries(Object.entries(mapStations).map(([m, v]) => [m, { aspect: v.width / v.height, stations: v.stations }])),
});

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json');
  try {
    const url = new URL(req.url, 'http://localhost');
    const action = url.searchParams.get('action') || 'state';
    if (!['GET', 'POST'].includes(req.method)) throw fail('Method not supported.', 405);
    if (req.method === 'POST' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw fail('Request origin is not allowed.', 403);
    const writes = ['start', 'survey', 'quiz', 'begin', 'answer', 'leave', 'login', 'logout'];
    if (writes.includes(action) && req.method !== 'POST') throw fail('Use POST for this request.', 405);
    const body = req.method === 'POST' ? await readBody(req) : {};
    // The sandbox (/sandbox) keeps its own session cookie, so a try-out never touches a real session in the same browser.
    const sandbox = url.searchParams.get('sandbox') === '1', sessionCookie = sandbox ? 'mnyc_sandbox' : 'mnyc_session';
    let out;

    if (action === 'config') {
      res.setHeader('Cache-Control', 'public, max-age=300');
      out = publicConfig();
    } else if (action === 'start') {
      if (body.consent !== true) throw fail('You need to agree to take part.');
      const asked = clean(body.source, 20).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'direct';
      const platform = PLATFORMS.includes(asked) ? asked : '';
      const source = sandbox ? 'test' : asked;
      const participantId = sandbox ? '' : clean(body.workerId, 64);
      const workerId = participantId.toUpperCase();
      if (source === 'mturk' && !/^A[A-Z0-9]{9,20}$/.test(workerId)) throw fail('Enter your Mechanical Turk Worker ID (it starts with “A”).');
      if (source === 'connect') {
        if (!/^[A-Z0-9_-]{4,64}$/.test(workerId)) throw fail('Your Connect ID is missing. Please open this study from its page on Connect.');
        if (workerId === 'TEST') throw fail('This is a test link. Reload the page to run it as a try-out.');   // the browser sends test links to the sandbox
      } else if (workerId && !/^[A-Z0-9]{6,32}$/.test(workerId)) throw fail('That ID does not look right.');
      let hash = null;
      if (workerId) {
        hash = await workerHash(workerId);
        const existingId = await command('GET', K.worker(hash));
        const existing = existingId && await getJson(K.session(existingId));
        if (existing) { // one participation per worker: resume or show the code again
          setCookie(res, sessionCookie, existing.id, 604800);
          out = { ...view(existing, await records(existing)), returning: true };
          res.statusCode = 200; res.end(JSON.stringify(out)); return;
        }
      }
      const counted = source !== 'test';
      const [assigned, done] = await Promise.all([hgetall(K.assigned), hgetall(K.done)]);
      const counts = {};
      for (const k of new Set([...Object.keys(assigned), ...Object.keys(done)])) {
        const d = done[k] || 0, a = assigned[k] || 0;
        counts[k] = d + 0.35 * Math.max(0, a - d);   // unfinished sessions count a little, finished ones fully
      }
      const plan = makePlan(counts);
      const d = body.device || {};
      const s = {
        id: randomBytes(20).toString('hex'), version: VERSION, createdAt: new Date().toISOString(), source, platform, workerHash: hash,
        participantId: source === 'connect' ? participantId : '',   // Connect IDs are kept so submissions can be approved; MTurk IDs were only ever stored hashed
        assignmentId: clean(body.assignmentId, 60), hitId: clean(body.hitId, 60), plan, counted,
        device: {
          userAgent: clean(req.headers['user-agent'], 300), language: clean(d.language, 20), platform: clean(d.platform, 40),
          screenW: num(d.screenW, 0, 20000), screenH: num(d.screenH, 0, 20000), windowW: num(d.windowW, 0, 20000), windowH: num(d.windowH, 0, 20000),
          pixelRatio: num(d.pixelRatio, 0, 10), touchPoints: num(d.touchPoints, 0, 20), finePointer: d.finePointer === true, canHover: d.canHover === true,
          utcOffsetMin: num(d.utcOffsetMin, -900, 900), colorDepth: num(d.colorDepth, 0, 64),
        },
      };
      if (hash && await command('SET', K.worker(hash), s.id, 'NX') === null) throw fail('Please reload the page.', 409);
      await setJson(K.session(s.id), s);
      const cmds = [['SADD', K.sessions, s.id]];
      if (counted) { cmds.push(['HINCRBY', K.assigned, 'order|' + plan.firstMap, 1]); for (const t of plan.trials) cmds.push(['HINCRBY', K.assigned, cellKey(t), 1]); }
      await pipeline(cmds);
      setCookie(res, sessionCookie, s.id, 604800);
      out = view(s, {});
    } else if (action === 'leave') {
      setCookie(res, sessionCookie, '', 0); out = { ok: true };
    } else if (['state', 'survey', 'quiz', 'begin', 'answer'].includes(action)) {
      let s;
      try { s = await loadSession(req, sessionCookie); }
      catch (e) { if (action !== 'state') throw e; res.statusCode = 200; res.end(JSON.stringify({ step: 'consent' })); return; }   // no session yet
      const rec = await records(s);
      const now = view(s, rec);
      if (action === 'state') {
        out = now;
      } else if (action === 'survey') {
        if (body.which === 'pre' && now.step === 'pre') {
          await setJson(K.rec(s.id, 'pre'), { answers: validateSurvey(PRE_SURVEY, body.answers), at: new Date().toISOString() }, true);
        } else if (body.which === 'post' && now.step === 'post') {
          const answers = validateSurvey(POST_SURVEY, body.answers);
          const code = 'MNYC-' + randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
          await setJson(K.rec(s.id, 'post'), { answers, comment: clean(body.comment, 2000), strategy: clean(body.strategy, 2000), at: new Date().toISOString() }, true);
          const first = await setJson(K.rec(s.id, 'done'), { code, at: new Date().toISOString(), durationMs: Date.now() - Date.parse(s.createdAt) }, true);
          if (first !== null && s.counted) {
            const cmds = [['HINCRBY', K.done, 'order|' + s.plan.firstMap, 1]];
            for (const t of s.plan.trials) cmds.push(['HINCRBY', K.done, cellKey(t), 1]);
            await pipeline(cmds);
          }
        } else if (!(body.which === 'pre' || body.which === 'post')) throw fail('Unknown questionnaire.');
        out = view(s, await records(s));
      } else if (action === 'quiz') {
        if (now.step !== 'instructions') { out = { passed: true, state: now }; }
        else {
          const wrong = QUIZ.filter(q => body.answers?.[q.id] !== q.answer).map(q => q.id);
          const attempts = await command('INCR', K.rec(s.id, 'quiztries'));
          if (!wrong.length) await setJson(K.rec(s.id, 'quiz'), { attempts, at: new Date().toISOString() }, true);
          out = { passed: !wrong.length, wrong, attempts, state: wrong.length ? now : view(s, await records(s)) };
        }
      } else if (action === 'begin') {
        if (now.step !== 'trial' || body.key !== now.trial.key) throw fail('This route has changed. Please reload the page.', 409);
        const [, count] = await pipeline([['SET', K.rec(s.id, 'b:' + body.key), String(Date.now()), 'NX'], ['INCR', K.rec(s.id, 'bn:' + body.key)]]);
        out = { ok: true, loads: count };
      } else { // answer
        const key = String(body.key);
        if (!TRIAL_KEYS.includes(key)) throw fail('Unknown route.');
        if (rec['t:' + key]) { out = { state: now, duplicate: true }; }   // a retry of an answer that was already saved
        else {
          if (now.step !== 'trial' || key !== now.trial.key) throw fail('Please finish the current route first.', 409);
          const [begunAt, loads] = await pipeline([['GET', K.rec(s.id, 'b:' + key)], ['GET', K.rec(s.id, 'bn:' + key)]]);
          if (!begunAt) throw fail('The map has not been loaded for this route.');
          const spec = trialSpec(s.plan, key), p = pairById(spec.pair);
          const skipped = body.skipped === true;
          const legs = skipped ? [] : (Array.isArray(body.legs) ? body.legs.map(l => ({ line: String(l?.line), from: String(l?.from), to: String(l?.to) })) : null);
          const score = scoreRoute(p, legs, skipped);
          const events = validateEvents(body.events);
          const phases = { find_from: validatePhase(body.phases?.find_from, true), find_to: validatePhase(body.phases?.find_to, true), plan: validatePhase(body.phases?.plan, false) };
          const serverElapsedMs = Date.now() - Number(begunAt);
          const clientTotal = phases.find_from.ms + phases.find_to.ms + phases.plan.ms;
          const record = {
            key, pair: p.id, level: p.level, map: spec.map, hint: spec.hint, block: spec.block, position: spec.position ?? null, practice: spec.practice,
            legs, skipped, score, phases, metrics: summarise(events),
            confidence: body.confidence == null ? null : num(body.confidence, 1, 5),
            inputs: { clickPicks: num(body.inputs?.clickPicks, 0, 99), typedPicks: num(body.inputs?.typedPicks, 0, 99), lineChanges: num(body.inputs?.lineChanges, 0, 999), legsAdded: num(body.inputs?.legsAdded, 0, 99), legsRemoved: num(body.inputs?.legsRemoved, 0, 99) },
            view: { windowW: num(body.view?.windowW, 0, 20000), windowH: num(body.view?.windowH, 0, 20000), mapW: num(body.view?.mapW, 0, 20000), mapH: num(body.view?.mapH, 0, 20000), pixelRatio: num(body.view?.pixelRatio, 0, 10), fullscreen: body.view?.fullscreen === true },
            loads: Number(loads) || 1, serverElapsedMs, timingMismatch: clientTotal > serverElapsedMs + 15000,
            begunAt: new Date(Number(begunAt)).toISOString(), submittedAt: new Date().toISOString(),
          };
          await setJson(K.rec(s.id, 't:' + key), record, true);
          if (events.length) await setJson(K.rec(s.id, 'e:' + key), events, true);
          out = { state: view(s, await records(s)) };
          if (spec.practice) {
            out.feedback = {
              outcome: score.outcome, issues: score.issues.map(i => issueLabels[i] || i), yours: plainRoute(legs), reference: plainRoute(score.reference),
              transfers: score.transfers, stops: score.stops, bestTransfers: score.bestTransfers, bestStops: score.bestStops,
            };
          }
        }
      }
    } else if (action === 'login') {
      const bucket = Math.floor(Date.now() / 60000);
      const ip = createHash('sha256').update(String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '')).digest('hex').slice(0, 16);
      const key = prefix + 'login:' + bucket + ':' + ip;
      const n = await command('INCR', key);
      if (n === 1) await command('EXPIRE', key, 120);
      if (n > 10) throw fail('Too many attempts. Wait a minute and try again.', 429);
      if (!same(String(body.password || ''), await adminPassword())) throw fail('That password is not correct.', 401);
      setCookie(res, 'mnyc_admin', await adminToken(), 43200);
      out = { ok: true };
    } else if (action === 'logout') {
      setCookie(res, 'mnyc_admin', '', 0); out = { ok: true };
    } else if (['summary', 'export', 'traces'].includes(action)) {
      await requireAdmin(req);
      if (action === 'summary') out = await research.summary();
      else if (action === 'traces') out = await research.traces(url.searchParams);
      else {
        const file = await research.exportFile(url.searchParams.get('kind') || 'trials', url.searchParams.get('scope') || 'real');
        res.setHeader('Content-Type', file.type);
        res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
        res.statusCode = 200; res.end(file.body); return;
      }
    } else throw fail('Not found.', 404);
    res.statusCode = 200;
    res.end(JSON.stringify(out));
  } catch (e) {
    const known = e.status || e.expose;
    res.statusCode = e.status || 503;
    res.end(JSON.stringify({ error: known ? e.message : 'The study could not save or load data. Please try again in a moment.' }));
    if (!known) console.error(e);
  }
}
