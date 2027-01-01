// End-to-end browser performance of the Building Model app on a large project: import, edit (incremental recalculation),
// undo, save, reopen, Excel and gbXML export, with the time of each step, the longest main-thread stall (frame gap and
// long tasks) and the memory of the whole browser (all its processes, worker included). AI is not used (consent off).
// Analytics are blocked. Usage: node tools/bm-validate/browser-app.mjs <app-url> <profile-dir> <out.json> <drawing> [drawing...]
import fs from 'node:fs'; import { spawn, execFileSync } from 'node:child_process'; import { chromium } from 'playwright-core';
const [url, profile, out, ...drawings] = process.argv.slice(2);
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', port = 9334;
const proc = spawn(chrome, ['--user-data-dir=' + profile, '--remote-debugging-port=' + port, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let browser; for (let i = 0; i < 40 && !browser; i++) { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port).catch(() => null); if (!browser) await new Promise((r) => setTimeout(r, 500)); }
const ctx = browser.contexts()[0];
await ctx.route(/google-analytics|googletagmanager|doubleclick|\/_vercel\/(insights|speed-insights)/, (r) => r.abort());
let aiCalls = 0; ctx.on('request', (q) => { if (/\/api\/bm-v1\/ai/.test(q.url()) && q.method() === 'POST') aiCalls++; });
const app = ctx.pages()[0] || await ctx.newPage();
// main-thread responsiveness: frame gaps and long tasks, reset per step
await app.addInitScript(() => {
  const w = window; w.__perf = { gap: 0, long: 0, longMax: 0 }; let last = performance.now();
  const tick = (t) => { w.__perf.gap = Math.max(w.__perf.gap, t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { w.__perf.long += e.duration; w.__perf.longMax = Math.max(w.__perf.longMax, e.duration); } }).observe({ type: 'longtask', buffered: true }); } catch {}
});
const mem = () => { try { const o = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "name='chrome.exe'" | Where-Object { $_.CommandLine -like '*${profile.replace(/'/g, "''").split(/[\\/]/).pop()}*' } | Measure-Object -Property WorkingSetSize -Sum).Sum`], { encoding: 'utf8' }); return Math.round(Number(o.trim()) / 2 ** 20); } catch { return null; } };
let peak = 0; const sampler = setInterval(() => { const m = mem(); if (m) peak = Math.max(peak, m); }, 3000);
const steps = [];
const idle = async (ms = 600000) => { const t = Date.now(); await app.waitForTimeout(300); while (Date.now() - t < ms) { const b = await app.evaluate(() => !!document.querySelector('.bm-busy')).catch(() => true); if (!b) return; await app.waitForTimeout(200); } };
const step = async (name, f) => {
  await app.evaluate(() => { window.__perf.gap = 0; window.__perf.long = 0; window.__perf.longMax = 0; }).catch(() => {});
  peak = 0; const t = Date.now(); let extra = {};
  try { extra = (await f()) || {}; } catch (e) { extra = { error: String(e.message || e).slice(0, 200) }; }
  const s = Date.now() - t, p = await app.evaluate(() => window.__perf).catch(() => ({})), heap = await app.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 2 ** 20) : null).catch(() => null);
  const m = mem(); const r = { step: name, s: +(s / 1000).toFixed(2), maxFrameGapMs: Math.round(p.gap || 0), longTaskMs: Math.round(p.long || 0), longestTaskMs: Math.round(p.longMax || 0), pageHeapMB: heap, browserMB: m, browserPeakMB: Math.max(peak, m || 0), ...extra };
  steps.push(r); console.log(JSON.stringify(r));
};
const download = async (click) => { const dl = app.waitForEvent('download', { timeout: 600000 }); await click(); const d = await dl; const f = out.replace(/\.json$/, '') + '-' + d.suggestedFilename(); await d.saveAs(f); return { path: f, file: f.split(/[\\/]/).pop(), MB: +(fs.statSync(f).size / 2 ** 20).toFixed(2) }; };
const press = (label) => app.evaluate((l) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === l && !x.disabled); b?.click(); return !!b; }, label);

await app.goto(url.replace(/\/$/, '') + '/hvac/building-model/');
// AI consent is per project now (asked when the model is generated); this run answers it with standard modelling

const base = mem(); console.log('browser before import', base, 'MB');
const form = app.locator('form:has(button[type=submit])').first();
const ready = () => app.evaluate(() => !document.querySelector('button[type=submit]')?.disabled);
for (let i = 0; i < 30 && !(await ready()); i++) { await form.locator('input[type=file]').first().setInputFiles(drawings); await app.waitForTimeout(2000); }
await step('import ' + drawings.length + ' drawings', async () => { await app.click('button[type=submit]'); await app.click('text=Use standard modelling', { timeout: 8000 }).catch(() => {}); await app.waitForSelector('.bm-ws', { timeout: 900000 }); await idle();
  return { rooms: await app.evaluate(() => (document.body.textContent.match(/(\d[\d,]*) rooms?/) || [])[1] || null) }; });
await step('idle 5 s (responsiveness at rest)', async () => { await app.waitForTimeout(5000); });
const selects = await app.evaluate(() => [...document.querySelectorAll('select[aria-label]')].map((s) => s.getAttribute('aria-label')));
console.log('selects', selects.slice(0, 20).join(' | '));
// the assumptions register lists each room's category; one room is changed (a category change rebuilds the storey
// height hints, so this edit takes the full recalculation path)
await app.evaluate(() => document.querySelector('button.bm-outst')?.click()); await app.waitForTimeout(1500);
await step('edit: one room category (assumptions register)', async () => {
  const done = await app.evaluate(() => { const s = [...document.querySelectorAll('select[aria-label="Category"]')].find((x) => !x.disabled); if (!s) return null;
    const cur = s.value, o = [...s.options].find((x) => x.value && x.value !== cur); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return cur + ' → ' + o.value; });
  await idle(); return { edit: done };
});
await step('undo', async () => { const ok = await press('Undo'); await idle(); return { ok }; });
await step('redo', async () => { const ok = await press('Redo'); await idle(); return { ok }; });
let saved = null;
await step('save project', async () => { const r = await download(() => press('Save project')); saved = r.path; return { file: r.file, MB: r.MB }; });
await step('export Excel', async () => { const r = await download(() => press('Export Building Excel')); return { file: r.file, MB: r.MB }; });
await step('export gbXML (read-back, geometry and schema checks)', async () => {
  try { const r = await download(() => press('Export gbXML')); return { file: r.file, MB: r.MB }; } catch (e) { const msg = await app.evaluate(() => [...document.querySelectorAll('.bm-msg')].slice(-1)[0]?.textContent.slice(0, 300)); return { error: 'no download', message: msg }; }
});
if (saved) {
  await app.reload(); await app.waitForTimeout(2000);
  for (let i = 0; i < 30 && !(await ready()); i++) { await form.locator('input[type=file]').first().setInputFiles(saved); await app.waitForTimeout(2000); }
  await step('reopen saved project', async () => { await app.click('button[type=submit]'); await app.waitForSelector('.bm-ws', { timeout: 900000 }); await idle(); });
}
clearInterval(sampler);
fs.writeFileSync(out, JSON.stringify({ url, drawings: drawings.map((d) => d.split(/[\\/]/).pop()), baseMB: base, aiCalls, steps }, null, 1));
console.log('AI calls', aiCalls, '| results in', out);
await browser.close().catch(() => {}); proc.kill();
