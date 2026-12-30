// Real-AI pilot of the Building Model on a branch preview, through the real app and the real server route.
// A visible browser opens with its own profile (kept outside the repository). The owner signs in there with the test
// account; no password, token or key passes through this script, its output or any file it writes. The script then
// loads an openly licensed drawing, ticks AI consent, lets the app run its AI verification and geometry check, and
// records every AI call the page makes (role, skill, cost, decisions), stopping the page once the pilot budget is used.
// Analytics are blocked. Usage:
//   node tools/bm-validate/ai-pilot.mjs <preview-url> <drawing.dxf|ifc> <profile-dir> <out.json> [budgetUsd=10]
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const [url, drawing, profile, out, budgetArg] = process.argv.slice(2);
if (!url || !drawing || !profile || !out) { console.error('usage: ai-pilot.mjs <preview-url> <drawing> <profile-dir> <out.json> [budgetUsd]'); process.exit(2); }
const budget = Number(budgetArg || 10);
const base = url.replace(/\/$/, '');
const chrome = 'C:/Users/Mutaz Othman/AppData/Local/ms-playwright/chromium-1228/chrome-win64/chrome.exe';

const ctx = await chromium.launchPersistentContext(profile, { headless: false, executablePath: chrome, viewport: { width: 1400, height: 860 } });
await ctx.route(/google-analytics|googletagmanager|doubleclick|\/_vercel\/(insights|speed-insights)/, (r) => r.abort());
const pg = ctx.pages()[0] || await ctx.newPage();
const calls = []; let spent = 0, stopped = false;
pg.on('response', async (res) => {
  const q = res.request();
  if (!/\/api\/bm-v1\/ai\/?$/.test(new URL(res.url()).pathname) || q.method() !== 'POST') return;
  let body = {}, sent = {};
  try { sent = JSON.parse(q.postData() || '{}'); } catch {}
  try { body = await res.json(); } catch {}
  const usd = Number(body.usd) || 0; spent += usd;
  // content-free record: no room names, texts or images
  calls.push({ at: new Date().toISOString(), status: res.status(), role: sent.role, skill: sent.skill ?? null, level: sent.level ?? null, items: Array.isArray(sent.items) ? sent.items.length : 0,
    images: Array.isArray(sent.images) ? sent.images.length : 0, decisions: Array.isArray(body.decisions) ? body.decisions.length : 0, usd, model: body.model, error: body.code || (body.error ? 'error' : undefined), trace: body.trace });
  console.log(`AI call ${calls.length}: ${sent.role}/${sent.skill ?? '-'} level ${sent.level ?? '-'} items ${calls.at(-1).items} → ${res.status()} decisions ${calls.at(-1).decisions} US$${usd.toFixed(4)} (total ${spent.toFixed(4)})`);
  if (spent >= budget && !stopped) { stopped = true; console.log(`Pilot budget US$${budget} reached: closing the page.`); await pg.close().catch(() => {}); }
});

// 1. sign-in by the owner (the session stays in the profile for later runs)
const signedIn = () => pg.evaluate(() => Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k) && (localStorage.getItem(k) || '').includes('access_token')));
await pg.goto(base + '/account/');
if (!(await signedIn().catch(() => false))) {
  console.log('Sign in with the test account in the browser window (waiting up to 15 minutes)…');
  const t0 = Date.now();
  while (!(await signedIn().catch(() => false))) { if (Date.now() - t0 > 15 * 60000) { console.log('No sign-in; stopping.'); await ctx.close(); process.exit(1); } await pg.waitForTimeout(3000); }
}
console.log('Signed in.');

// 2. the app with an openly licensed drawing, AI consent ticked as an engineer would
await pg.goto(base + '/hvac/building-model/');
await pg.evaluate(() => localStorage.setItem('bm-ai-consent-v2', '1'));
await pg.reload();
await pg.setInputFiles('input[type=file]', drawing);
await pg.click('button[type=submit]');
await pg.waitForSelector('.bm-ws', { timeout: 180000 });
console.log('Model built; waiting for the AI verification and geometry check…');

// 3. wait until the page has been quiet (no AI call) for 90 s, or 20 minutes in all
const t1 = Date.now(); let last = Date.now(), n = 0;
while (!stopped && Date.now() - t1 < 20 * 60000) { if (calls.length !== n) { n = calls.length; last = Date.now(); } if (Date.now() - last > 90000) break; await new Promise((r) => setTimeout(r, 2000)); }
const chat = stopped ? [] : await pg.evaluate(() => [...document.querySelectorAll('.bm-msg, .bm-chat li')].map((e) => e.textContent.trim()).filter((t) => /AI|US\$|Geometry check|verified|decided|applied/i.test(t)).slice(-20)).catch(() => []);
fs.writeFileSync(out, JSON.stringify({ preview: base, drawing: drawing.split(/[\\/]/).pop(), budget, spent, calls, chat }, null, 1));
console.log(`Done: ${calls.length} AI calls, US$${spent.toFixed(4)}. Summary in ${out}`);
await ctx.close();
