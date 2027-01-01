// Real-AI pilot of the Building Model on a branch preview, through the real app and the real server route.
// The installed Google Chrome opens as an ordinary window with its own profile (kept outside the repository; the owner's
// usual Chrome profile is not touched), so sign-in providers that refuse automated browsers accept it; the script only
// attaches to it through the local debugging port to observe the page. The owner signs in there with the test
// account; no password, token or key passes through this script, its output or any file it writes. The script then
// loads an openly licensed drawing, ticks AI consent, lets the app run its AI verification and geometry check, and
// records every AI call the page makes (role, skill, cost, decisions), stopping the page once the pilot budget is used.
// Analytics are blocked. Usage:
//   node tools/bm-validate/ai-pilot.mjs <preview-url> <drawing.dxf|ifc>[|<more drawings>] <profile-dir> <out.json> [budgetUsd=10] [--investigate]
// --investigate: afterwards click "Let AI investigate" and keep the agent's full conversation in the summary (use only
// with openly licensed development drawings: the conversation holds drawing extracts)
// --v2: the topology engine (?engine=v2), which runs the AI interpretation; --sheets: allow rendered sheet images to be
// sent (the app's own setting); --interpret-only: record the chat once the AI interpretation has been applied and close
// the page (the later verification and geometry check are not run); --keep-readings <file>: write the validated AI
// interpretation results to a local file (openly licensed development drawings only; never private drawings);
// --decide <ai|baseline> (with --interpret-only): press "Use AI-assisted" or "Keep drawing-only" on the first region the
// reconciliation left for the engineer, then save the project, reopen the saved file in a fresh page, save it again
// and compare the two saved models (rooms, areas, openings, reconciliation)
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
let closed = false;

const args = process.argv.slice(2).filter((a, i, l) => !a.startsWith("--") && l[i - 1] !== "--keep-readings" && l[i - 1] !== "--decide"), investigate = process.argv.includes("--investigate"), acceptAll = process.argv.includes("--accept-all"), v2 = process.argv.includes("--v2"), sheets = process.argv.includes("--sheets"), interpretOnly = process.argv.includes("--interpret-only"), keepAt = process.argv.indexOf("--keep-readings"), keepFile = keepAt > 0 ? process.argv[keepAt + 1] : null, readings = [], decideAt = process.argv.indexOf("--decide"), decide = decideAt > 0 ? process.argv[decideAt + 1] : null;
const [url, drawing, profile, out, budgetArg] = args;
if (!url || !drawing || !profile || !out) { console.error('usage: ai-pilot.mjs <preview-url> <drawing> <profile-dir> <out.json> [budgetUsd]'); process.exit(2); }
const budget = Number(budgetArg || 10);
const tStart = Date.now();
const base = url.replace(/\/$/, '');
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', port = 9333;

const proc = spawn(chrome, ['--user-data-dir=' + profile, '--remote-debugging-port=' + port, '--no-first-run', '--no-default-browser-check', base + '/account/'], { stdio: 'ignore' });
let browser; for (let i = 0; i < 40 && !browser; i++) { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port).catch(() => null); if (!browser) await new Promise((r) => setTimeout(r, 500)); }
if (!browser) { console.log('Chrome did not start.'); proc.kill(); process.exit(1); }
const ctx = browser.contexts()[0];
browser.on('disconnected', () => { closed = true; });
await ctx.route(/google-analytics|googletagmanager|doubleclick|\/_vercel\/(insights|speed-insights)/, (r) => r.abort());
const pg = ctx.pages().find((t) => t.url().startsWith(base)) || ctx.pages()[0] || await ctx.newPage();
const calls = []; let spent = 0, stopped = false, conversation = null;
ctx.on('response', async (res) => {
  const q = res.request();
  if (!/\/api\/bm-v1\/ai\/?$/.test(new URL(res.url()).pathname) || q.method() !== 'POST') return;
  let body = {}, sent = {};
  try { sent = JSON.parse(q.postData() || '{}'); } catch {}
  try { body = await res.json(); } catch {}
  const usd = Number(body.usd) || 0; spent += usd;
  // --keep-readings: the validated interpretation results, written to a LOCAL file (openly licensed drawings only)
  if (keepFile && sent.role === 'interpreter' && body.ok) { readings.push({ task: sent.task, requestId: sent.requestId, crop: !!(sent.task === 'visual' && readings.some((x) => x.task === 'visual')), result: body.result }); fs.writeFileSync(keepFile, JSON.stringify(readings, null, 1)); }
  if (sent.role === 'investigator' && investigate) conversation = [...(sent.messages || []), { role: 'assistant', content: body.content || body.error }];
  // content-free record: no room names, texts or images
  calls.push({ at: new Date().toISOString(), status: res.status(), role: sent.role, task: sent.task && sent.role === 'interpreter' ? sent.task : undefined, skill: sent.skill ?? null, level: sent.level ?? null, items: Array.isArray(sent.items) ? sent.items.length : 0,
    images: Array.isArray(sent.images) ? sent.images.length : sent.image ? 1 : 0, decisions: Array.isArray(body.decisions) ? body.decisions.length : 0, usd, model: body.model, error: body.code || (body.error ? 'error' : undefined), trace: body.trace });
  if (sent.role === 'investigator') calls.at(-1).step = sent.step;
  if (!sheets && calls.at(-1).images) { console.log('An image was sent although --sheets was not given: stopping.'); stopped = true; for (const t of ctx.pages()) await t.close().catch(() => {}); }
  console.log(`AI call ${calls.length}: ${sent.role}/${calls.at(-1).task ?? sent.skill ?? '-'} level ${sent.level ?? '-'} items ${calls.at(-1).items} → ${res.status()} decisions ${calls.at(-1).decisions} US$${usd.toFixed(4)} (total ${spent.toFixed(4)})`);
  if (spent >= budget && !stopped) { stopped = true; console.log(`Pilot budget US$${budget} reached: closing the page.`); for (const t of ctx.pages()) await t.close().catch(() => {}); }
});

// 1. sign-in by the owner (the session stays in the profile for later runs). Any tab of the window counts (a sign-in
// provider may open its own); closing the window ends the pilot without spending anything

const signedIn = async () => { for (const t of ctx.pages()) { const ok = await t.evaluate(() => Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k) && (localStorage.getItem(k) || '').includes('access_token'))).catch(() => false); if (ok) return true; } return false; };
await pg.goto(base + '/account/');
if (!(await signedIn())) {
  console.log('Sign in with the test account in the browser window (waiting up to 15 minutes)…');
  const t0 = Date.now();
  while (!(await signedIn())) {
    if (closed || !ctx.pages().length) { console.log('The browser window was closed before sign-in; nothing was spent.'); process.exit(0); }
    if (Date.now() - t0 > 15 * 60000) { console.log('No sign-in; stopping.'); await browser.close().catch(() => {}); proc.kill(); process.exit(1); }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
console.log('Signed in.');

// 2. the app with an openly licensed drawing, AI consent ticked as an engineer would
const app = ctx.pages().find((t) => !t.isClosed()) || await ctx.newPage();
await app.goto(base + '/hvac/building-model/' + (v2 ? '?engine=v2' : ''));
// AI consent is asked per project when the model is generated (answered below); sheet images are sent by the app only
// where the structured reading is not enough (--sheets no longer applies)
void sheets;
const form = app.locator('form:has(button[type=submit])').first();
// the form takes the drawing only once the app has loaded the signed-in session: attach until it is accepted
const enabled = () => app.evaluate(() => !document.querySelector('button[type=submit]')?.disabled);
for (let i = 0; i < 30 && !(await enabled()); i++) { await form.locator('input[type=file]').first().setInputFiles(drawing.split('|')); await app.waitForTimeout(2000); }
if (!(await enabled())) { console.log('The app did not accept the drawing (is the session signed in on this page?). Nothing was spent.'); await browser.close().catch(() => {}); proc.kill(); process.exit(1); }
// the submit button of the form holding the drawing (a page may carry other, hidden submit buttons)
await app.evaluate(() => { const i = document.querySelector('form input[type=file]'); const b = i?.closest('form')?.querySelector('button[type=submit]:not([disabled])'); b?.click(); });
// the per-project consent question (the owner's own run: AI allowed for this project)
await app.waitForSelector('[role=dialog][aria-label="Use AI for this project?"]', { timeout: 15000 }).then(() => app.click('text=Allow AI for this project')).catch(() => console.log('No AI consent question (AI not usable for this account right now).'));
if (interpretOnly) {
  const t0 = Date.now(); let seen = false;
  while (!stopped && Date.now() - t0 < 10 * 60000) { seen = await app.evaluate(() => /AI interpretation: |AI interpretation failed/.test(document.body.textContent)).catch(() => false); if (seen) break; await new Promise((r) => setTimeout(r, 1000)); }
  // the rooms of the model built with the interpretation (names only, from the workspace tree)
  await app.waitForSelector('.bm-ws', { timeout: 120000 }).catch(() => {});
  const chatNow = () => app.evaluate(() => [...document.querySelectorAll('.bm-msg, .bm-chat li')].map((e) => e.textContent.trim())).catch(() => []);
  const waitText = async (re, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await chatNow()).some((x) => re.test(x))) return true; await new Promise((q) => setTimeout(q, 1000)); } return false; };
  await waitText(/Reconciliation/, 120000);
  let decision = null; const chatFirst = (await chatNow()).slice(-12);
  if (decide) {
    const label = decide === 'ai' ? 'Use AI-assisted' : 'Keep drawing-only';
    const save = async (file) => { const dl = app.waitForEvent('download', { timeout: 30000 }).catch(() => null);
      await app.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Save project' && !x.disabled)?.click()).catch(() => {});
      const d = await dl; if (d) { await d.saveAs(file); return file; } return null; };
    const summary = (file) => { const p = JSON.parse(fs.readFileSync(file, 'utf8')), c = p.coordinated, area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a / 2); };
      return { rooms: c.rooms.length, names: c.rooms.map((x) => x.name || '').sort(), area: +c.rooms.reduce((t, x) => t + area(x.ring), 0).toFixed(3), openings: c.openings.length,
        reconciliation: c.reconciliation ? { status: c.reconciliation.status, regions: c.reconciliation.regions.map((g) => ({ id: g.id, verdict: g.verdict, take: g.take, decidedBy: g.decidedBy, satisfied: g.satisfied })) } : null }; };
    const pre = out.replace(/\.json$/, '') + '-before.oelbm';
    if (!(await save(pre))) { decision = { label, error: 'no model to save (no workspace)', chat: (await chatNow()).slice(-8) }; console.log('Decision skipped: no model was built.'); }
    else {
    const clicked = await app.evaluate((lb) => { const b = [...document.querySelectorAll('.bm-geo button')].find((x) => x.textContent.trim() === lb && !x.disabled); b?.click(); return !!b; }, label).catch(() => false);
    const done = clicked && await waitText(/^.{0,40}(Your decision|decision was not applied)/, 300000);
    await app.waitForTimeout(3000);
    const after = out.replace(/\.json$/, '') + '-after.oelbm'; await save(after);
    const chatAfter = (await chatNow()).slice(-4);
    // reopen the saved project in a fresh page, as the engineer would, and save it again
    await app.goto(base + '/hvac/building-model/' + (v2 ? '?engine=v2' : ''));
    const f2 = app.locator('form:has(button[type=submit])').first();
    for (let i = 0; i < 30 && !(await enabled()); i++) { await f2.locator('input[type=file]').first().setInputFiles(after); await app.waitForTimeout(2000); }
    await app.evaluate(() => { const i = document.querySelector('form input[type=file]'); i?.closest('form')?.querySelector('button[type=submit]:not([disabled])')?.click(); });
    await app.waitForSelector('.bm-ws', { timeout: 120000 }).catch(() => {});
    await waitText(/Project opened/, 120000);
    const opened = (await chatNow()).filter((x) => /Project opened/.test(x)).slice(-1)[0] || null;
    const re = out.replace(/\.json$/, '') + '-reopened.oelbm'; await save(re);
    const S0 = summary(pre), S1 = summary(after), S2 = summary(re);
    decision = { label, clicked, done, chatAfter, opened, before: S0, after: S1, reopened: S2, reopenedEqual: JSON.stringify(S1) === JSON.stringify(S2) };
    console.log('Decision: ' + JSON.stringify({ label, clicked, done, before: S0.rooms, after: S1.rooms, reopened: S2.rooms, equal: decision.reopenedEqual }));
    }
  }
  const rooms = await app.evaluate(() => document.body.innerText.split('\n').filter((l) => /^\d{3} /.test(l))).catch(() => []);
  const chat = await app.evaluate(() => [...document.querySelectorAll('.bm-msg, .bm-chat li')].map((e) => e.textContent.trim()).slice(-30)).catch(() => []);
  stopped = true; for (const t of ctx.pages()) await t.close().catch(() => {});
  await new Promise((r) => setTimeout(r, 3000));
  fs.writeFileSync(out, JSON.stringify({ preview: base, drawing: drawing.split(/[\\/]/).pop(), budget, spent, seen, timing: { totalS: Math.round((Date.now() - tStart) / 1000) }, calls, chat, rooms, chatFirst, decision }, null, 1));
  console.log(`Done (interpretation only): ${calls.length} AI calls, US${spent.toFixed(4)}. Summary in ${out}`);
  await browser.close().catch(() => {}); proc.kill(); process.exit(0);
}
await app.waitForSelector('.bm-ws', { timeout: 180000 });
console.log('Model built; waiting for the AI verification and geometry check…');

// 3. wait until the page has been quiet (no AI call) for 90 s, or 20 minutes in all
const t1 = Date.now(); let last = Date.now(), n = 0;
while (!stopped && Date.now() - t1 < 20 * 60000) { if (calls.length !== n) { n = calls.length; last = Date.now(); } if (Date.now() - last > 90000) break; await new Promise((r) => setTimeout(r, 2000)); }
// 4. optionally the open-ended investigation, started as the engineer would, by its button
if (investigate && !stopped) {
  // the chat may be collapsed behind the workspace: the button is pressed through the page, as a click would
  const clicked = await app.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Let AI investigate' && !x.disabled); b?.click(); return !!b; }).catch(() => false);
  if (clicked) { console.log('Starting the AI investigation…');
    const t2 = Date.now(); while (!stopped && Date.now() - t2 < 15 * 60000) { const done = await app.evaluate(() => /AI investigation:|investigation could not run/.test(document.body.textContent)).catch(() => false); if (done) break; await new Promise((r) => setTimeout(r, 3000)); } }
  else console.log('No geometry issue offered for investigation.');
}
const saveAs = async (file) => {
  const dl = app.waitForEvent("download", { timeout: 30000 }).catch(() => null);
  await app.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Save project" && !x.disabled)?.click()).catch(() => {});
  const d = await dl; if (d) { await d.saveAs(file); console.log("Project saved: " + file); return file; } return null;
};
// 4b. optionally an engineer who accepts every pending AI suggestion as offered (all are pre-ticked): the project is saved
// before and after, so each suggestion can be scored
let accepted = 0; const dialogs = [];
if (acceptAll && !stopped) {
  // the engineer confirms the geometry change a merge makes (the app asks with a dialog)
  app.on('dialog', (d) => { dialogs.push(d.type() + ': ' + d.message().slice(0, 300)); d.accept().catch(() => {}); });
  await saveAs(out.replace(/\.json$/, "") + "-before-accept.oelbm");
  // pressed again while the app reports another change being calculated (as an engineer would), up to 5 times
  for (let k = 0; k < 5; k++) {
    const n = await app.evaluate(() => { let n = 0; for (const b of [...document.querySelectorAll(".bm-props button.bm-primary")]) if (!b.disabled) { n += Number((b.textContent.match(/\d+/) || [0])[0]); b.click(); break; } return n; }).catch(() => 0);
    if (!n) break; accepted = Math.max(accepted, n); await app.waitForTimeout(8000);
  }
  console.log("Engineer accepted " + accepted + " suggestions as offered.");
}
// 5. the project as the engineer would save it (geometry, AI-inferred values, AI and engineer edits; not the drawing)
let saved = null;
if (!stopped) saved = await saveAs(out.replace(/\.json$/, "") + ".oelbm");
const timing = { totalS: Math.round((Date.now() - tStart) / 1000) };
const chat = stopped ? [] : await app.evaluate(() => [...document.querySelectorAll('.bm-msg, .bm-chat li')].map((e) => e.textContent.trim()).slice(-30)).catch(() => []);
fs.writeFileSync(out, JSON.stringify({ preview: base, drawing: drawing.split(/[\\/]/).pop(), budget, spent, timing, saved, accepted, dialogs, calls, chat, conversation }, null, 1));
console.log(`Done: ${calls.length} AI calls, US$${spent.toFixed(4)}. Summary in ${out}`);
await browser.close().catch(() => {}); proc.kill();
