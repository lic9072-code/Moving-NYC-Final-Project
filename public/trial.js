// One route: an untimed "ready" card, then three timed phases on the map
// (find the start, find the destination, plan the route), then a confidence rating.
import { h, MapViewer, stationAt, labelPoint } from './viewer.js';

const COLORS = { 1: '#EE352E', 2: '#EE352E', 3: '#EE352E', 4: '#00933C', 5: '#00933C', 6: '#00933C', 7: '#B933AD', A: '#0039A6', C: '#0039A6', E: '#0039A6',
  B: '#FF6319', D: '#FF6319', F: '#FF6319', M: '#FF6319', G: '#6CBE45', J: '#996633', L: '#A7A9AC', N: '#FCCC0A', Q: '#FCCC0A', R: '#FCCC0A', W: '#FCCC0A', GS: '#808183', FS: '#808183', H: '#808183' };
const SHUTTLES = { GS: '42 St', FS: 'Franklin Av', H: 'Rockaway Park' };
export function bullet(id) {
  const dark = ['N', 'Q', 'R', 'W'].includes(id);
  const b = h('span', { class: 'bullet' + (dark ? ' dark' : ''), style: `background:${COLORS[id] || '#555'}` }, SHUTTLES[id] ? 'S' : id);
  return SHUTTLES[id] ? h('span', { class: 'shuttle' }, b, h('small', {}, SHUTTLES[id])) : b;
}
const norm = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function runTrial({ app, cfg, state, api, next }) {
  const t = state.trial, map = cfg.maps[t.map];
  const byId = Object.fromEntries(cfg.stations.map(s => [s.id, s]));
  const searchable = cfg.stations.map(s => ({ ...s, key: norm(s.label) }));
  const plainName = id => byId[id]?.name.split(' / ')[0] || 'a different station';
  const now = () => performance.now();

  // ---------- state ----------
  const phases = { find_from: { ms: 0, hiddenMs: 0, wrong: 0, miss: 0, revealed: false }, find_to: { ms: 0, hiddenMs: 0, wrong: 0, miss: 0, revealed: false }, plan: { ms: 0, hiddenMs: 0 } };
  const inputs = { clickPicks: 0, typedPicks: 0, lineChanges: 0, legsAdded: 0, legsRemoved: 0 };
  const events = [];
  const legs = [{ line: null }], transfers = [];
  let phase = null, phaseStart = 0, t0 = 0, hiddenSince = null, revealTimer = null, revealMark = null, revealOffered = false;
  let openLeg = null, activeSlot = null, transferMarks = [], lastMove = 0, lastXY = '', stepMsg = null, confirmSkip = false, missing = false, finished = false;
  const log = (type, ...rest) => { if (events.length < 11500) events.push([type, Math.round(now() - t0), ...rest]); };

  // ---------- layout ----------
  const viewerEl = h('div', { class: 'viewer' });
  const toastEl = h('div', { class: 'toast', role: 'status', 'aria-live': 'assertive' });
  const cover = h('div', { class: 'cover' });
  const panel = h('aside', { class: 'panel' });
  const title = t.practice ? 'Practice route' : `Route ${t.number} of ${state.total}`;
  app.replaceChildren(h('div', { class: 'trial' }, h('div', { class: 'mapwrap' }, viewerEl, toastEl, cover), panel));
  const viewer = new MapViewer(viewerEl, { src: `/maps/${t.map}.webp`, aspect: map.aspect });
  viewer.enabled = false;
  viewerEl.classList.add('hidden-map');

  let toastTimer;
  function toast(kind, text, ms = 2600) {
    toastEl.className = 'toast show ' + kind; toastEl.textContent = text;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // ---------- ready card (untimed) ----------
  function readyCard(note) {
    const ok = () => innerWidth >= cfg.study.minWindow.width && innerHeight >= cfg.study.minWindow.height;
    const start = h('button', { class: 'btn primary big', type: 'button', disabled: true }, 'Loading the map…');
    const warn = h('p', { class: 'warn' });
    let loaded = false;
    const refresh = () => {
      warn.textContent = ok() ? '' : `Please make this window larger (at least ${cfg.study.minWindow.width} × ${cfg.study.minWindow.height}) before you start. A full-screen window works best.`;
      start.disabled = !(loaded && ok());
      if (loaded) start.textContent = 'Start';
    };
    addEventListener('resize', refresh);
    viewer.ready.then(() => { loaded = true; refresh(); }, () => { warn.textContent = 'The map could not be loaded. Check your connection and reload the page.'; });
    start.addEventListener('click', async () => {
      start.disabled = true; start.textContent = 'Starting…';
      try { await api('begin', { key: t.key }); } catch (e) { warn.textContent = e.message; loaded = true; refresh(); return; }
      removeEventListener('resize', refresh);
      begin();
    });
    cover.replaceChildren(h('div', { class: 'card ready' },
      note && h('p', { class: 'saved' }, note),
      h('div', { class: 'eyebrow' }, t.mapName),
      h('h2', {}, title),
      t.practice
        ? h('p', {}, 'This one does not count. Afterwards you will see whether your route was the best one, so you know how the task works.')
        : h('p', {}, 'Work as quickly as you can while staying accurate.'),
      h('ul', { class: 'tips' },
        h('li', {}, h('b', {}, 'Zoom'), ' with the scroll wheel, a trackpad pinch, or the + and − buttons.'),
        h('li', {}, h('b', {}, 'Move'), ' the map by dragging it.'),
        h('li', {}, h('b', {}, 'Select'), ' a station by clicking its name.')),
      h('p', { class: 'muted' }, 'The map appears and the clock starts when you press Start.'),
      warn, start));
    refresh();
    renderPanel();
  }

  function begin() {
    cover.replaceChildren(); cover.classList.add('gone');
    viewerEl.classList.remove('hidden-map');
    viewer.setView(1, 0.5, 0.5, true);
    viewer.enabled = true;
    t0 = now();
    document.addEventListener('visibilitychange', onVisibility);
    addEventListener('beforeunload', guard);
    startPhase('find_from');
  }
  const guard = e => { e.preventDefault(); e.returnValue = ''; };
  function onVisibility() {
    if (!phase) return;
    if (document.hidden) { hiddenSince = now(); log('h', 1); }
    else { if (hiddenSince !== null) phases[phase].hiddenMs += now() - hiddenSince; hiddenSince = null; log('h', 0); }
  }

  function startPhase(p) {
    phase = p; phaseStart = now(); stepMsg = null; revealOffered = false;
    log('p', p);
    log('v', Math.round(viewer.z * 100), Math.round(viewer.cx * 1e4), Math.round(viewer.cy * 1e4));
    clearTimeout(revealTimer);
    if (p !== 'plan') revealTimer = setTimeout(() => { revealOffered = true; renderPanel(); }, cfg.study.revealAfterMs);
    renderPanel();
  }
  function endPhase() {
    if (hiddenSince !== null) { phases[phase].hiddenMs += now() - hiddenSince; hiddenSince = document.hidden ? now() : null; }
    phases[phase].ms = now() - phaseStart;
    clearTimeout(revealTimer);
  }

  // ---------- telemetry ----------
  viewer.onMove = (x, y) => {
    if (!phase || now() - lastMove < 50) return;
    const X = Math.round(Math.max(-0.1, Math.min(1.1, x)) * 1e4), Y = Math.round(Math.max(-0.1, Math.min(1.1, y)) * 1e4);
    if (X + ':' + Y === lastXY) return;
    lastMove = now(); lastXY = X + ':' + Y;
    if (events.length < 10500) log('m', X, Y);
  };
  viewer.onView = (z, cx, cy) => { if (phase) log('v', Math.round(z * 100), Math.round(cx * 1e4), Math.round(cy * 1e4)); };

  // ---------- clicks on the map ----------
  viewer.onClick = (x, y) => {
    if (!phase) return;
    const X = Math.round(x * 1e4), Y = Math.round(y * 1e4);
    const hit = stationAt(map, x, y, viewer.size.W);
    if (phase === 'plan') {
      if (hit && activeSlot !== null) {
        log('c', X, Y, 'pick', hit);
        transfers[activeSlot] = { id: hit, typed: false };
        inputs.clickPicks++; log('b', 'station', hit);
        activeSlot = transfers.findIndex(s => !s.id); if (activeSlot < 0) activeSlot = null;
        missing = false; renderPanel();
      } else {
        log('c', X, Y, 'nopick', hit || '');
        if (hit && !transfers.length) toast('neutral', 'To change trains at a station, press “Add a transfer” first.');
        else if (hit) toast('neutral', 'Click a transfer box on the right first, then the station.');
      }
      return;
    }
    const target = phase === 'find_from' ? t.from : t.to;
    if (!hit) {
      phases[phase].miss++; log('c', X, Y, 'miss', '');
      viewer.ping(x, y, 'miss');
      toast('neutral', 'No station name there. Click right on the station’s name.');
    } else if (hit === target.id) {
      log('c', X, Y, 'hit', hit);
      viewer.unmark(revealMark); revealMark = null;
      [...viewer.marks].filter(m => m.kind === 'bad').forEach(m => viewer.unmark(m));
      viewer.mark({ kind: 'good', segs: map.stations[hit].segs, label: phase === 'find_from' ? '✓ START' : '✓ DESTINATION' });
      viewer.ping(x, y, 'good'); viewer.flash('good');
      toast('good', `✓ Correct — that’s ${target.name}`);
      endPhase();
      startPhase(phase === 'find_from' ? 'find_to' : 'plan');
    } else {
      phases[phase].wrong++; log('c', X, Y, 'wrong', hit);
      viewer.mark({ kind: 'bad', segs: map.stations[hit].segs, label: '✕ ' + plainName(hit), ttl: 2600 });
      viewer.ping(x, y, 'bad'); viewer.flash('bad');
      toast('bad', `✕ Not that one — you clicked ${plainName(hit)}. Keep looking for ${target.name}.`, 3600);
      stepMsg = `✕ ${plainName(hit)} is not the right station. Keep looking.`;
      renderPanel();
    }
  };

  function reveal() {
    const target = phase === 'find_from' ? t.from : t.to, st = map.stations[target.id];
    phases[phase].revealed = true; log('b', 'reveal', phase);
    revealOffered = false; stepMsg = null;
    viewer.flyTo(Math.max(viewer.z, 5), ...labelPoint(st), 700);
    viewer.unmark(revealMark);
    revealMark = viewer.mark({ kind: 'reveal', segs: st.segs, label: 'It’s here — click it' });
    renderPanel();
  }

  // ---------- side panel ----------
  function stepBox(n, id, heading, body) {
    const order = ['find_from', 'find_to', 'plan'], i = order.indexOf(id), cur = order.indexOf(phase);
    const status = finished ? 'done' : !phase ? 'todo' : i < cur ? 'done' : i === cur ? 'active' : 'todo';
    return h('section', { class: 'step ' + status },
      h('div', { class: 'step-n' }, status === 'done' ? '✓' : n),
      h('div', { class: 'step-body' }, h('div', { class: 'step-title' }, heading), status === 'todo' ? null : body(status)));
  }
  function findBody(which, status) {
    const s = which === 'find_from' ? t.from : t.to;
    const out = [h('div', { class: 'station-name' }, s.name), h('div', { class: 'station-where' }, 'in ' + s.borough)];
    if (status === 'active') {
      out.push(h('p', { class: 'step-help' }, 'Find it on the map and click its name.'));
      if (stepMsg) out.push(h('p', { class: 'step-msg bad' }, stepMsg));
      if (phases[which].revealed) out.push(h('p', { class: 'step-msg' }, 'It is outlined on the map. Click it to continue.'));
      else if (revealOffered) out.push(h('button', { class: 'btn ghost small', type: 'button', onclick: reveal }, 'I can’t find it — show me'));
    }
    return out;
  }

  function setLine(i, id) {
    if (legs[i].line !== id) { legs[i].line = id; inputs.lineChanges++; log('b', 'line', id); }
    openLeg = null; missing = false; renderPanel();
  }
  function addTransfer() {
    transfers.push({ id: null }); legs.push({ line: null });
    activeSlot = transfers.length - 1; openLeg = null; inputs.legsAdded++; log('b', 'add', String(transfers.length));
    renderPanel();
  }
  function removeTransfer(i) {
    transfers.splice(i, 1); legs.splice(i + 1, 1);
    activeSlot = transfers.findIndex(s => !s.id); if (activeSlot < 0) activeSlot = null;
    openLeg = null; inputs.legsRemoved++; log('b', 'remove', String(i + 1));
    renderPanel();
  }

  function legRow(i) {
    const leg = legs[i];
    const button = h('button', { class: 'line-btn' + (leg.line ? '' : ' empty') + (missing && !leg.line ? ' missing' : ''), type: 'button', 'aria-expanded': String(openLeg === i),
      onclick: () => { openLeg = openLeg === i ? null : i; if (openLeg !== null) log('b', 'open', String(i + 1)); renderPanel(); } },
      leg.line ? [bullet(leg.line), h('span', {}, 'train'), h('span', { class: 'change' }, 'change')] : 'Choose a train ▾');
    return h('div', { class: 'leg' }, h('div', { class: 'leg-line' }, h('span', {}, 'Take the'), button),
      openLeg === i && h('div', { class: 'line-grid' }, cfg.lines.map(l => h('button', { type: 'button', class: 'pick' + (leg.line === l.id ? ' on' : ''), title: l.label + ' train', onclick: () => setLine(i, l.id) }, bullet(l.id)))));
  }

  function transferRow(i) {
    const slot = transfers[i], active = activeSlot === i;
    const list = h('div', { class: 'suggest' });
    const input = h('input', { type: 'text', class: 'station-input' + (missing && !slot.id ? ' missing' : ''), autocomplete: 'off', spellcheck: 'false', placeholder: 'Click it on the map, or type its name', 'aria-label': `Transfer station ${i + 1}`,
      value: slot.id ? (slot.typed ? byId[slot.id]?.label : plainName(slot.id)) : (slot.text || '') });
    let options = [], cursor = -1;
    const choose = s => { transfers[i] = { id: s.id, typed: true }; inputs.typedPicks++; log('b', 'typed', s.id); activeSlot = transfers.findIndex(x => !x.id); if (activeSlot < 0) activeSlot = null; missing = false; renderPanel(); };
    const paint = () => list.replaceChildren(...options.map((s, k) => h('button', { type: 'button', class: k === cursor ? 'on' : '', onmousedown: e => { e.preventDefault(); choose(s); } }, s.label)));
    input.addEventListener('focus', () => { if (activeSlot !== i) { activeSlot = i; panel.querySelectorAll('.transfer').forEach((el, k) => el.classList.toggle('active', k === i)); } });
    input.addEventListener('input', () => {
      transfers[i] = { id: null, text: input.value }; refreshMarks();
      const words = norm(input.value).split(' ').filter(Boolean);
      options = words.length ? searchable.filter(s => words.every(w => s.key.includes(w))).slice(0, 7) : [];
      cursor = options.length ? 0 : -1; paint();
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (options.length) { cursor = (cursor + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length; paint(); } }
      else if (e.key === 'Enter' && options[cursor]) { e.preventDefault(); choose(options[cursor]); }
      else if (e.key === 'Escape') { options = []; paint(); }
    });
    input.addEventListener('blur', () => { options = []; paint(); });
    return h('div', { class: 'transfer' + (active ? ' active' : '') },
      h('div', { class: 'stop-dot transfer-dot' }, i + 1),
      h('div', { class: 'transfer-body' },
        h('label', {}, 'Change trains at'),
        h('div', { class: 'input-wrap' }, input, list),
        active && !slot.id && h('div', { class: 'pick-help' }, '← Click the station’s name on the map')),
      h('button', { type: 'button', class: 'remove', title: 'Remove this transfer', 'aria-label': `Remove transfer ${i + 1}`, onclick: () => removeTransfer(i) }, '×'));
  }

  function refreshMarks() {
    transferMarks.forEach(m => viewer.unmark(m)); transferMarks = [];
    transfers.forEach((s, i) => { if (s.id && map.stations[s.id]) transferMarks.push(viewer.mark({ kind: 'transfer', segs: map.stations[s.id].segs, label: 'Transfer ' + (i + 1) })); });
  }

  function planBody() {
    const complete = legs.every(l => l.line) && transfers.every(s => s.id);
    return [
      h('p', { class: 'step-help' }, 'Best route = ', h('b', {}, 'fewest transfers'), '; if tied, ', h('b', {}, 'fewest stops'), '.'),
      t.hint && h('div', { class: 'hint' }, h('div', { class: 'hint-title' }, 'Hint'), h('div', {}, `Trains that stop at ${t.from.name}:`), h('div', { class: 'hint-lines' }, t.hint.map(bullet))),
      h('div', { class: 'route' },
        h('div', { class: 'stop' }, h('div', { class: 'stop-dot good' }, 'A'), h('div', {}, h('small', {}, 'Start'), h('b', {}, t.from.name))),
        legs.map((_, i) => [legRow(i), i < transfers.length && transferRow(i)]),
        h('div', { class: 'stop' }, h('div', { class: 'stop-dot good' }, 'B'), h('div', {}, h('small', {}, 'Destination'), h('b', {}, t.to.name)))),
      h('button', { class: 'btn ghost', type: 'button', disabled: legs.length >= 6, onclick: addTransfer }, '+ Add a transfer'),
      missing && h('p', { class: 'step-msg bad' }, 'Choose a train for every part of the route and a station for every transfer.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => { if (!complete) { missing = true; renderPanel(); return; } submit(false); } }, 'Submit route'),
      confirmSkip
        ? h('div', { class: 'confirm' }, h('p', {}, 'Skip this route? You cannot come back to it.'),
            h('button', { class: 'btn small', type: 'button', onclick: () => submit(true) }, 'Yes, skip it'),
            h('button', { class: 'btn ghost small', type: 'button', onclick: () => { confirmSkip = false; renderPanel(); } }, 'Keep trying'))
        : h('button', { class: 'link', type: 'button', onclick: () => { confirmSkip = true; renderPanel(); } }, 'I can’t work out a route — skip this one'),
    ];
  }

  function renderPanel() {
    const scroll = panel.scrollTop;
    panel.replaceChildren(...[
      h('div', { class: 'panel-head' }, h('span', { class: 'chip' + (t.practice ? ' practice' : '') }, title), h('span', { class: 'chip map' }, t.mapName)),
      stepBox(1, 'find_from', 'Find the start station', s => findBody('find_from', s)),
      stepBox(2, 'find_to', 'Find the destination', s => findBody('find_to', s)),
      stepBox(3, 'plan', 'Plan the best route', s => (s === 'active' ? planBody() : h('p', { class: 'step-help' }, 'Route submitted.'))),
      !phase && !finished && h('p', { class: 'muted pad' }, 'Each step appears once the one before it is done.')].filter(Boolean));
    panel.scrollTop = scroll;
    if (phase === 'plan') refreshMarks();
    panel.querySelector('.transfer.active')?.scrollIntoView({ block: 'nearest' });
  }

  // ---------- finishing ----------
  function submit(skipped) {
    endPhase(); log('p', 'done');
    phase = null; finished = true; viewer.enabled = false;
    document.removeEventListener('visibilitychange', onVisibility);
    const payload = {
      key: t.key, skipped, phases, events, inputs, confidence: null,
      legs: skipped ? [] : legs.map((l, i) => ({ line: l.line, from: i === 0 ? t.from.id : transfers[i - 1].id, to: i === legs.length - 1 ? t.to.id : transfers[i].id })),
      view: { windowW: innerWidth, windowH: innerHeight, mapW: viewerEl.clientWidth, mapH: viewerEl.clientHeight, pixelRatio: devicePixelRatio || 1, fullscreen: Boolean(document.fullscreenElement) || (innerHeight >= screen.height - 2) },
    };
    renderPanel();
    if (skipped) return send(payload);
    cover.classList.remove('gone');
    cover.replaceChildren(h('div', { class: 'card' },
      h('h2', {}, 'How confident are you that this is the best route?'),
      h('div', { class: 'scale' }, [['1', 'Not at all'], ['2', 'Slightly'], ['3', 'Somewhat'], ['4', 'Fairly'], ['5', 'Completely']].map(([v, label]) =>
        h('button', { type: 'button', class: 'scale-btn', onclick: () => { payload.confidence = Number(v); send(payload); } }, h('b', {}, v), h('span', {}, label)))),
      h('p', { class: 'muted' }, 'The clock has stopped.')));
  }

  async function send(payload) {
    cover.classList.remove('gone');
    cover.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'saving' }, 'Saving…')));
    let result, error;
    for (let attempt = 0; attempt < 4 && !result; attempt++) {
      try { result = await api('answer', payload); } catch (e) { error = e; if (e.status && e.status < 500 && e.status !== 409) break; await new Promise(r => setTimeout(r, 800 * 2 ** attempt)); }
    }
    if (!result) {
      cover.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Your answer has not been saved yet'), h('p', {}, error?.message || 'Check your internet connection.'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => send(payload) }, 'Try again')));
      return;
    }
    removeEventListener('beforeunload', guard);
    const done = note => { viewer.destroy(); next(result.state, note); };
    if (result.feedback) feedbackCard(result.feedback, () => done());
    else done('✓ Saved');
  }

  function feedbackCard(f, go) {
    const head = { optimal: ['good', '✓ That is the best route.'], min_transfer: ['mid', 'Your route works, but there is one with fewer stops.'], legal: ['mid', 'Your route works, but it uses more transfers than it needs.'],
      invalid: ['bad', '✕ That route does not work.'], skipped: ['mid', 'You skipped this practice route.'] }[f.outcome];
    cover.replaceChildren(h('div', { class: 'card feedback' },
      h('div', { class: 'eyebrow' }, 'Practice feedback'),
      h('h2', { class: head[0] }, head[1]),
      f.issues.length ? h('ul', {}, f.issues.map(i => h('li', {}, i))) : null,
      f.yours && h('p', {}, h('small', {}, 'Your route'), h('br'), f.yours + '.', f.outcome !== 'invalid' && ` (${f.transfers} transfer${f.transfers === 1 ? '' : 's'}, ${f.stops} stops)`),
      f.outcome !== 'optimal' && h('p', {}, h('small', {}, 'A best route'), h('br'), f.reference + '.', ` (${f.bestTransfers} transfer${f.bestTransfers === 1 ? '' : 's'}, ${f.bestStops} stops)`),
      h('p', { class: 'muted' }, 'On the routes that count you will not see feedback like this.'),
      h('button', { class: 'btn primary', type: 'button', onclick: go }, 'Continue')));
  }

  return { readyCard };
}
