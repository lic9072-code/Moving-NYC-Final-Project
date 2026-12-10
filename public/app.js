// Participant flow: consent -> questionnaire -> instructions and check -> routes -> final questions -> code.
import { h } from './viewer.js';
import { runTrial, bullet } from './trial.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
// Paid participants arrive from CloudResearch Connect at /connect; Connect adds ?participantId=…&assignmentId=…&projectId=… to that
// address, so the study link itself carries no query string of its own. (?src=connect works too.)
const src = /^\/connect\/?$/.test(location.pathname) ? 'connect' : (params.get('src') || 'direct').toLowerCase();
const platform = ['mturk', 'connect'].includes(src) ? src : '';
const connectId = platform === 'connect' ? (params.get('participantId') || '').trim() : '';
// Sandbox: /sandbox (or ?src=test, or Connect's own test link with participantId=TEST) runs the whole study as a try-out that is kept out of the results.
const sandbox = /^\/sandbox\/?$/.test(location.pathname) || src === 'test' || /^test$/i.test(connectId);
let cfg, shownBlock = null;

async function api(action, body) {
  let res;
  try {
    res = await fetch('/api/study?action=' + action + (sandbox ? '&sandbox=1' : ''), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  } catch { throw Object.assign(Error('Could not reach the server. Check your internet connection.'), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(Error(data.error || 'Something went wrong. Please try again.'), { status: res.status });
  return data;
}

function progress(label, fraction) {
  const el = document.getElementById('progress');
  el.hidden = label == null;
  document.getElementById('progress-label').textContent = label || '';
  document.getElementById('progress-bar').style.width = Math.round((fraction || 0) * 100) + '%';
}
function page(wide, ...kids) {
  document.body.classList.toggle('wide', wide);
  app.replaceChildren(wide ? kids : h('div', { class: 'page' }, kids));
  scrollTo(0, 0);
}
const errorLine = () => h('p', { class: 'form-error', role: 'alert' });
async function busy(button, fn, err) {
  const label = button.textContent; button.disabled = true; button.textContent = 'One moment…'; err.textContent = '';
  try { await fn(); } catch (e) { err.textContent = e.message; button.disabled = false; button.textContent = label; }
}

// ---------- questionnaires ----------
function question(q, extra) {
  const scale = q.options.length === 5 && q.options.every(([v]) => /^[1-5]$/.test(v));
  return h('fieldset', { class: 'q' + (scale ? ' q-scale' : ''), 'data-q': q.id }, h('legend', {}, q.label), extra,
    h('div', { class: 'opts' }, q.options.map(([v, label]) => h('label', { class: 'opt' }, h('input', { type: 'radio', name: q.id, value: v }), h('span', {}, label)))));
}
function collect(form, defs) {
  const answers = {}; let first = null;
  for (const q of defs) {
    const box = form.querySelector(`[data-q="${q.id}"]`), picked = form.querySelector(`input[name="${q.id}"]:checked`);
    if (picked) answers[q.id] = picked.value;
    box.classList.toggle('unanswered', !picked);
    if (!picked && !first) first = box;
  }
  if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); return null; }
  return answers;
}

// ---------- pages ----------
function deviceInfo() {
  return { language: navigator.language, platform: navigator.userAgentData?.platform || navigator.platform, screenW: screen.width, screenH: screen.height, windowW: innerWidth, windowH: innerHeight,
    pixelRatio: devicePixelRatio || 1, touchPoints: navigator.maxTouchPoints || 0, finePointer: matchMedia('(any-pointer: fine)').matches, canHover: matchMedia('(any-hover: hover)').matches,
    utcOffsetMin: -new Date().getTimezoneOffset(), colorDepth: screen.colorDepth };
}
const deviceOk = () => matchMedia('(any-pointer: fine)').matches && Math.max(screen.width, innerWidth) >= cfg.study.minWindow.width;

function gate() {
  progress(null);
  page(false, h('div', { class: 'card' }, h('h1', {}, 'Please switch to a computer'),
    h('p', {}, 'This study uses large, detailed maps, so it only works on a laptop or desktop computer with a mouse or trackpad. It cannot be done on a phone or tablet.'),
    h('p', {}, 'Open this same link on a computer to take part. Thank you!')));
}

function consent() {
  progress(null);
  const s = cfg.study, mturk = platform === 'mturk' && !sandbox, connect = platform === 'connect', askId = mturk || (connect && !sandbox && !connectId);
  const preview = platform === 'mturk' && params.get('assignmentId') === 'ASSIGNMENT_ID_NOT_AVAILABLE';
  const agree = h('input', { type: 'checkbox', id: 'agree' });
  const worker = h('input', { type: 'text', id: 'worker', autocomplete: 'off', spellcheck: 'false', placeholder: connect ? 'Copy it from your Connect account' : 'e.g. A1B2C3D4E5F6G7', value: params.get('workerId') || '' });
  const err = errorLine();
  const start = h('button', { class: 'btn primary big', type: 'button' }, 'I agree — begin');
  start.addEventListener('click', () => busy(start, async () => {
    if (!agree.checked) throw Error('To take part, please tick the box above.');
    const state = await api('start', { consent: true, source: sandbox ? platform || 'test' : src, workerId: connect ? connectId || worker.value.trim() : mturk ? worker.value.trim() : '',
      assignmentId: params.get('assignmentId') || '', hitId: params.get('hitId') || params.get('projectId') || '', device: deviceInfo() });
    show(state);
  }, err));
  page(false,
    h('div', { class: 'card consent' },
      h('div', { class: 'eyebrow' }, s.institution + ' · Research study'),
      h('h1', {}, 'How do people read subway maps?'),
      h('p', { class: 'lead' }, `You are invited to take part in a research study on how people find stations and plan routes with transit maps. It takes about ${s.minutes} minutes.`),
      sandbox && h('p', { class: 'warn' }, 'This is the sandbox: a try-out that works exactly like the real study, but nothing you do here is counted in the results. Use “Start over” at the top whenever you like.'),
      h('div', { class: 'facts' },
        h('div', {}, h('b', {}, 'What you will do'), h('p', {}, 'Answer a few questions about yourself, then use two New York City subway maps to find stations and plan 8 routes (plus 2 practice routes), then answer a few closing questions. You do not need to know New York.')),
        h('div', {}, h('b', {}, 'What is recorded'), h('p', {}, 'Your answers; how long each step takes; where you click, move the cursor, zoom and pan on the map; and basic technical details of your device (screen and window size, browser type). We do not ask for your name, email address or location.', mturk ? ' Your Worker ID is used only to make sure each person takes part once and is stored in scrambled (hashed) form.' : '',
          connect && !sandbox ? ' Your Connect ID is saved with your responses so that your submission can be approved and paid.' : '')),
        (s.contact || s.irbNote) && h('div', {}, h('b', {}, 'Questions'), h('p', {}, s.contact && `Contact the researcher: ${s.contact}. `, s.irbNote))),
      h('div', { class: 'need' }, h('b', {}, 'You need: '), 'a laptop or desktop computer with a mouse or trackpad, a browser window at least 1000 pixels wide, and about ', s.minutes, ' minutes without interruptions.',
        s.payment && mturk ? ` You will be paid ${s.payment} through Mechanical Turk after you submit your completion code.` : '',
        s.payment && connect ? ` You will be paid ${s.payment} through Connect after you finish the study and return to Connect.` : ''),
      preview
        ? h('p', { class: 'warn' }, 'You are previewing this task. Accept the HIT on Mechanical Turk to begin.')
        : [askId && h('label', { class: 'field' }, h('span', {}, connect ? 'Your Connect ID' : 'Your Mechanical Turk Worker ID'), worker),
          h('label', { class: 'check' }, agree, h('span', {}, 'I have read the information above and I agree to take part.')),
          err, start]));
}

function pre(state) {
  progress('About you', 0.05);
  const form = h('form', {}, cfg.pre.map(q => question(q)));
  const years = form.querySelector('[data-q="nyc_years"]');
  form.addEventListener('change', e => {   // people who never lived in NYC are not asked how long they lived there
    if (e.target.name !== 'nyc_resident') return;
    const never = e.target.value === 'never';
    years.hidden = never;
    years.querySelectorAll('input').forEach(i => { i.checked = never && i.value === '0'; });
  });
  const err = errorLine(), go = h('button', { class: 'btn primary big', type: 'submit' }, 'Continue');
  form.append(err, go);
  form.addEventListener('submit', e => { e.preventDefault(); busy(go, async () => {
    const answers = collect(form, cfg.pre);
    if (!answers) throw Error('Please answer every question.');
    show(await api('survey', { which: 'pre', answers }));
  }, err); });
  page(false, h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'Before you start'), h('h1', {}, 'About you'),
    h('p', { class: 'lead' }, 'Nine quick questions. They help us interpret the results, and none of them identifies you.'), form));
}

function instructions(state) {
  progress('Instructions', 0.1);
  const form = h('form', { class: 'quiz' }, h('h2', {}, 'Quick check'), h('p', { class: 'muted' }, 'Three questions to make sure the instructions are clear.'), cfg.quiz.map(q => question(q)));
  const err = errorLine(), go = h('button', { class: 'btn primary big', type: 'submit' }, 'Check my answers and continue');
  form.append(err, go);
  form.addEventListener('submit', e => { e.preventDefault(); busy(go, async () => {
    const answers = collect(form, cfg.quiz);
    if (!answers) throw Error('Please answer all three questions.');
    const r = await api('quiz', { answers });
    if (r.passed) return show(r.state);
    cfg.quiz.forEach(q => form.querySelector(`[data-q="${q.id}"]`).classList.toggle('unanswered', r.wrong.includes(q.id)));
    throw Error(`${r.wrong.length === 1 ? 'One answer is' : r.wrong.length + ' answers are'} not right (outlined in red). Please re-read the instructions above and try again.`);
  }, err); });
  const step = (n, title, text) => h('li', {}, h('span', { class: 'step-n' }, n), h('div', {}, h('b', {}, title), h('p', {}, text)));
  page(false, h('div', { class: 'card' },
    h('div', { class: 'eyebrow' }, 'Instructions'), h('h1', {}, 'What you will do'),
    h('p', { class: 'lead' }, 'You will plan 8 subway routes, 4 on each of two maps. Every route has the same three steps:'),
    h('ol', { class: 'how' },
      step(1, 'Find the start station', 'We give you a station name. Find it on the map and click its name. A correct click turns green; a wrong click turns red and you keep looking.'),
      step(2, 'Find the destination', 'Then we give you the destination. Find it and click its name in the same way.'),
      step(3, 'Plan the best route', ['Tell us which train (or trains) to take. If the route needs a change of trains, add a transfer and click the station where you would change. ',
        h('span', { class: 'ex' }, 'Example: ', bullet('6'), ' to 125 St, then ', bullet('4'), '.')])),
    h('div', { class: 'rules' },
      h('h2', {}, 'What counts as the best route'),
      h('p', {}, 'The best route has the ', h('b', {}, 'fewest transfers'), '. If two routes have the same number of transfers, the one with the ', h('b', {}, 'fewest stops'), ' is better. Assume it is a normal weekday around midday and every train is running as the map shows.'),
      h('h2', {}, 'Good to know'),
      h('ul', {},
        h('li', {}, h('b', {}, 'You are timed only while a map is on screen.'), ' Each route starts when you press Start, so take a break between routes if you need one, not during them.'),
        h('li', {}, 'Work as quickly as you can while staying accurate. Each of the three steps is timed separately.'),
        h('li', {}, h('b', {}, 'Use only the map on screen.'), ' Please do not use Google Maps, another map, or another person. We are studying the maps, not testing you.'),
        h('li', {}, 'On some routes you will get a ', h('b', {}, 'hint'), ' in step 3 telling you which trains stop at the start station. On others you will not.'),
        h('li', {}, 'Zoom with the scroll wheel or a trackpad pinch, and drag to move the map. Station names are small, so you will need to zoom in.'),
        h('li', {}, 'Each map begins with a practice route that does not count.'))),
    form));
}

function block(state, go) {
  const second = state.trial.key === 'p2';
  progress(second ? 'Part 2 of 2' : 'Part 1 of 2', second ? 0.52 : 0.14);
  page(false, h('div', { class: 'card center' },
    h('div', { class: 'eyebrow' }, second ? 'Halfway there' : 'Ready to begin'),
    h('h1', {}, second ? `Part 2 of 2: ${state.trial.mapName}` : `Part 1 of 2: ${state.trial.mapName}`),
    second
      ? h('p', { class: 'lead' }, `Nicely done. The second half uses a different map, ${state.trial.mapName}. If you would like a short break, take it now: you are not being timed on this page.`)
      : h('p', { class: 'lead' }, `You will start with ${state.trial.mapName}.`),
    h('p', {}, 'First one practice route, then four routes that count.'),
    h('button', { class: 'btn primary big', type: 'button', onclick: go }, second ? 'Continue to Part 2' : 'Go to the practice route')));
}

function trial(state, note) {
  if (state.blockStart && shownBlock !== state.trial.key) { shownBlock = state.trial.key; return block(state, () => trial(state)); }
  const t = state.trial, doneSteps = state.completed + (t.practice ? t.block - 1 : t.block);
  progress(t.practice ? `Practice · ${t.mapName}` : `Route ${t.number} of ${state.total}`, 0.15 + 0.72 * doneSteps / 10);
  document.body.classList.add('wide');
  runTrial({ app, cfg, state, api, next: show }).readyCard(note);
}

function post(state) {
  progress('Final questions', 0.9);
  const thumb = m => h('figure', { class: 'thumb' }, h('img', { src: `/maps/${m}.webp`, alt: cfg.mapNames[m], loading: 'lazy' }), h('figcaption', {}, cfg.mapNames[m]));
  const byId = Object.fromEntries(cfg.post.map(q => [q.id, q]));
  const group = (m, i) => h('section', { class: 'map-group' }, thumb(m),
    h('div', {}, h('h2', {}, `${cfg.mapNames[m]} — the ${i ? 'second' : 'first'} map you used`), question(byId['find_' + m]), question(byId['plan_' + m])));
  const strategy = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Optional' }), comment = h('textarea', { rows: 3, maxlength: 2000, placeholder: 'Optional' });
  const form = h('form', {}, state.mapOrder.map(group),
    question(byId.attention),
    h('section', { class: 'both' }, thumb('geographic'), thumb('diagram')),
    ['preference', 'seen_geographic', 'seen_diagram', 'hint_helped', 'outside_help', 'interruptions'].map(id => question(byId[id])),
    h('label', { class: 'field' }, h('span', {}, 'How did you go about finding stations and planning routes? Did it differ between the maps?'), strategy),
    h('label', { class: 'field' }, h('span', {}, 'Anything else we should know: problems, confusing parts, thoughts about the maps?'), comment));
  const err = errorLine(), go = h('button', { class: 'btn primary big', type: 'submit' }, 'Finish');
  form.append(err, go);
  form.addEventListener('submit', e => { e.preventDefault(); busy(go, async () => {
    const answers = collect(form, cfg.post);
    if (!answers) throw Error('Please answer every question (the two text boxes are optional).');
    show(await api('survey', { which: 'post', answers, strategy: strategy.value, comment: comment.value }));
  }, err); });
  page(false, h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'Almost done'), h('h1', {}, 'A few final questions'),
    h('p', { class: 'lead' }, 'All eight routes are saved. These last questions take about two minutes.'), form));
}

function done(state) {
  progress('Finished', 1);
  const copy = h('button', { class: 'btn ghost small', type: 'button' }, 'Copy');
  const fin = state.finish;                    // set for participants who came from Connect
  const shownCode = fin ? fin.code || state.code : state.code;
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(shownCode); copy.textContent = 'Copied ✓'; } catch { copy.textContent = 'Select the code and copy it'; } });
  let returnBox = null;
  if (fin) {
    const codeBox = h('div', { class: 'code-box' }, h('small', {}, fin.url ? 'If the button does not work, enter this completion code on Connect' : 'Your completion code'), h('div', { class: 'code' }, shownCode), copy);
    if (fin.url) {
      const count = h('p', { class: 'muted' });
      let left = 15;
      const tick = () => { if (!count.isConnected && left < 15) return; count.textContent = `You will be sent back automatically in ${left} seconds.`; if (left-- <= 0) location.href = fin.url; else setTimeout(tick, 1000); };
      setTimeout(tick, 0);
      returnBox = [h('p', {}, h('b', {}, 'One last step: return to Connect so your submission is recorded and you are paid.')),
        h('p', {}, h('a', { class: 'btn primary big', href: fin.url }, 'Return to Connect')), count, codeBox];
    } else returnBox = [codeBox, h('p', {}, h('b', {}, 'Go back to Connect and enter this code'), ' to finish and receive your payment.')];
  }
  page(false, h('div', { class: 'card center' },
    h('div', { class: 'eyebrow' }, 'Finished'), h('h1', {}, 'Thank you!'),
    h('p', { class: 'lead' }, sandbox ? 'That is the whole study. This was a sandbox run, so it is not counted in the results.' : 'Your responses have been saved.'),
    sandbox && h('p', {}, h('button', { class: 'btn primary', type: 'button', onclick: startOver }, 'Start another sandbox run')),
    fin ? returnBox : [h('div', { class: 'code-box' }, h('small', {}, 'Your completion code'), h('div', { class: 'code' }, state.code), copy),
      state.mturk ? h('p', {}, h('b', {}, 'Go back to Mechanical Turk and paste this code into the HIT'), ' to receive your payment.') : h('p', { class: 'muted' }, 'You do not need to do anything with this code unless the researcher asked you for it.')],
    h('div', { class: 'debrief' }, h('h2', {}, 'What this study is about'),
      h('p', {}, 'New York City has two official subway maps. Map A is the geographic-style map, which follows the shape of the city. Map B is the diagram-style map introduced in 2025, which straightens the lines and spaces stations evenly. We are measuring whether people find stations and plan routes faster or more accurately on one than on the other, and whether being told which trains serve the starting station changes that.'),
      h('p', {}, 'Everyone gets a different random mix of routes, maps and hints. Please do not share details with others who might take part.'),
      cfg.study.contact && h('p', {}, 'Questions? Contact ', cfg.study.contact, '.')),
    !fin && h('p', { class: 'muted' }, 'You can now close this window.')));
}

function show(state, note) {
  document.body.classList.remove('wide');
  ({ consent, pre, instructions, trial, post, done })[state.step](state, note);
}

async function startOver() { try { await api('leave', {}); } finally { location.reload(); } }

async function boot() {
  try {
    if (sandbox) {
      document.title = 'Sandbox · Subway Map Study';
      document.querySelector('.brand').after(h('div', { class: 'sandbox' }, h('b', {}, 'Sandbox'), h('span', {}, 'Try-out — not counted in the results'),
        h('button', { class: 'btn ghost small', type: 'button', onclick: startOver }, 'Start over')));
    }
    cfg = await api('config');
    document.getElementById('inst').textContent = cfg.study.institution;
    if (params.has('reset')) {   // start over (used for testing)
      await api('leave', {});
      params.delete('reset'); history.replaceState(null, '', location.pathname + (params.size ? '?' + params : ''));
    }
    if (!deviceOk()) return gate();
    show(await api('state'));
  } catch (e) {
    page(false, h('div', { class: 'card' }, h('h1', {}, 'The study could not be loaded'), h('p', {}, e.message), h('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Reload')));
  }
}
boot();
