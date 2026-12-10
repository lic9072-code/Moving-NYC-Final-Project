// End-to-end check: drives one whole participant session in a real browser against a running
// server and saves screenshots. Usage: node tools/e2e.mjs [baseUrl] [screenshotDir] [source] [good|sloppy]
// Sources: test (sandbox), friends, mturk, connect (a Connect participant), connect-test (Connect's own test link).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { bestRoute } from '../lib/scoring.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] || 'http://127.0.0.1:3000', dir = process.argv[3] || 'e2e-shots', source = process.argv[4] || 'test';
const style = process.argv[5] || 'good';
mkdirSync(dir, { recursive: true });
const remote = !/\/\/(127\.0\.0\.1|localhost)/.test(base), proxy = remote && (process.env.HTTPS_PROXY || process.env.https_proxy);   // behind a proxy, a remote site needs it spelled out
const browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
let n = 0;
const shot = name => page.screenshot({ path: `${dir}/${String(++n).padStart(2, '0')}-${name}.png` });
const cfg = await (await fetch(base + '/api/study?action=config')).json();

// Screen position of a station label on the current map view.
const where = (map, id) => page.evaluate(g => {
  const img = document.querySelector('.map-img').getBoundingClientRect();
  return [img.left + (g[0] + g[2]) / 2 * img.width, img.top + (g[1] + g[3]) / 2 * img.height];
}, cfg.maps[map].stations[id].segs[0]);
async function clickStation(map, id) {
  const [x, y] = await where(map, id);
  await page.mouse.move(x - 60, y - 40, { steps: 4 }); await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.click(x, y);
}
async function answerAll(extra = {}) {
  for (const box of await page.$$('fieldset.q:not([hidden])')) {
    const id = await box.getAttribute('data-q');
    const input = await box.$(extra[id] ? `input[value="${extra[id]}"]` : 'input');
    await input.check();
  }
}

const worker = source === 'mturk' ? '&workerId=A' + Math.random().toString(36).slice(2, 14).toUpperCase().padEnd(12, 'X') : '';
const connect = source.startsWith('connect');
const sandbox = source === 'test' || source === 'connect-test';   // test runs go through the sandbox
const connectId = source === 'connect-test' ? 'TEST' : 'e2e' + Math.random().toString(36).slice(2, 12);
await page.goto(connect ? `${base}/?src=connect&reset=1&participantId=${connectId}&assignmentId=TEST&projectId=TEST`
  : sandbox ? `${base}/sandbox?reset=1` : `${base}/?src=${source}&reset=1${worker}`);
await page.waitForSelector('.consent');
await shot('consent');
await page.check('#agree');
await page.click('text=I agree — begin');

await page.waitForSelector('text=About you');
await page.click('button:has-text("Continue")');            // nothing answered: should complain
await page.waitForSelector('.q.unanswered');
await answerAll({ nyc_resident: 'never', ride_frequency: 'rarely', system_knowledge: '2', pointer: 'mouse' });
await shot('questionnaire');
await page.click('button:has-text("Continue")');

await page.waitForSelector('.quiz');
await shot('instructions');
await answerAll({ q_goal: 'b', q_timer: 'b', q_tools: 'b' });   // one wrong on purpose
await page.click('button:has-text("Check my answers")');
await page.waitForSelector('.quiz .q.unanswered');
await page.locator('.quiz').screenshot({ path: `${dir}/${String(++n).padStart(2, '0')}-quiz-wrong.png` });
await answerAll({ q_goal: 'a', q_timer: 'b', q_tools: 'b' });
await page.click('button:has-text("Check my answers")');

for (let i = 0; i < 10; i++) {
  await page.waitForSelector('.cover .ready, .card.center');
  if (await page.$('.card.center')) { await shot('block-intro'); await page.click('.card.center .btn.primary'); }
  await page.waitForSelector('.cover .ready .btn.primary:not([disabled])');
  const state = await page.evaluate(q => fetch('/api/study?action=state' + q).then(r => r.json()), sandbox ? '&sandbox=1' : '');
  const t = state.trial;
  if (i < 2 || i === 5) await shot('ready-' + t.key);
  await page.click('.cover .ready .btn.primary');
  await page.waitForSelector('.step.active .station-name');
  await page.waitForTimeout(150);

  if (i === 0) {   // show every kind of click feedback once
    await shot('find-start');
    const r = await page.locator('.viewer').boundingBox();
    await page.mouse.click(r.x + 30, r.y + 30);                       // empty area
    await page.waitForTimeout(250); await shot('click-empty');
    for (let k = 0; k < 8; k++) {                                     // zoom in on the target with the wheel, re-aiming like a person would
      const [x, y] = await where(t.map, t.from.id);
      await page.mouse.move(Math.max(r.x + 5, Math.min(r.x + r.width - 5, x)), Math.max(r.y + 5, Math.min(r.y + r.height - 5, y)));
      await page.mouse.wheel(0, -120); await page.waitForTimeout(40);
    }
    await page.waitForTimeout(300);
    const c = cfg.maps[t.map].stations[t.from.id].c;                  // then click a neighbouring station: wrong
    const dist = s => Math.hypot(s.c[0] - c[0], s.c[1] - c[1]);
    const other = Object.entries(cfg.maps[t.map].stations).filter(([id]) => id !== t.from.id).sort((a, b) => dist(a[1]) - dist(b[1]))[0][0];
    await clickStation(t.map, other);
    await page.waitForTimeout(300); await shot('click-wrong');
  }
  await clickStation(t.map, t.from.id);
  await page.waitForSelector('.step.done');
  if (i === 0) { await page.waitForTimeout(300); await shot('click-correct'); await page.click('text=Whole map'); await page.waitForTimeout(700); }
  await clickStation(t.map, t.to.id);
  await page.waitForSelector('.route');
  if (i === 0) await shot('plan-empty');

  const best = bestRoute(t.from.id, t.to.id);
  const sloppy = style === 'sloppy' && i % 3 === 2;
  if (sloppy && i % 2 === 0) {
    await page.click('text=skip this one'); await page.click('text=Yes, skip it');
  } else {
    const route = sloppy ? [{ line: '7', from: t.from.id, to: t.to.id }] : best.legs;
    for (let k = 0; k < route.length; k++) {
      if (k > 0) {
        await page.click('text=+ Add a transfer');
        const stop = route[k].from;
        if (cfg.maps[t.map].stations[stop] && k % 2) await clickStation(t.map, stop);
        else { await page.locator('.station-input').nth(k - 1).fill(cfg.stations.find(s => s.id === stop).label); await page.keyboard.press('Enter'); }
      }
      await page.locator('.line-btn').nth(k).click();
      if (i === 0 && k === 0) await shot('plan-train-picker');
      await page.locator('.line-grid .pick').nth(cfg.lines.findIndex(l => l.id === route[k].line)).click();
    }
    if (i === 0 || (t.hint && i < 5)) { await page.waitForTimeout(200); await shot('plan-filled-' + t.key); }
    await page.click('text=Submit route');
    await page.waitForSelector('.scale');
    if (i === 0) await shot('confidence');
    await page.locator('.scale-btn').nth(3).click();
  }
  if (t.practice) { await page.waitForSelector('.feedback'); if (i === 0) await shot('practice-feedback'); await page.click('.feedback .btn.primary'); }
}

await page.waitForSelector('text=A few final questions');
await answerAll({ attention: style === 'sloppy' ? '4' : '2', find_geographic: '4', plan_geographic: '3', find_diagram: '5', plan_diagram: '4', preference: 'diagram', outside_help: 'no' });
await page.locator('textarea').first().fill('Zoomed in on the borough first, then scanned for the name.');
await page.screenshot({ path: `${dir}/${String(++n).padStart(2, '0')}-final-questions.png`, fullPage: true });
await page.click('button:has-text("Finish")');
await page.waitForSelector('.code');
await shot('done');
console.log('completion code:', await page.textContent('.code'));
if (connect) {   // Connect participants are sent back to Connect: check the link, then let the automatic redirect happen without leaving the test
  const href = await page.getAttribute('a:has-text("Return to Connect")', 'href');
  await page.route(href, r => r.fulfill({ contentType: 'text/html', body: '<h1>Connect completion page (stub)</h1>' }));
  await page.waitForURL(href, { timeout: 25000 });
  console.log('connect: redirected to', href);
} else if (sandbox) { await page.click('text=Start another sandbox run'); await page.waitForSelector('.consent'); console.log('sandbox: start over returns to the first page'); }
console.log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'no browser errors');
await browser.close();
if (errors.length) process.exit(1);
