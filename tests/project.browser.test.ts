// Browser regression test for project file version 2 (2026-12-20): save with and without result fields, open on
// desktop and on a phone, results restored as current or kept as summaries (current / outdated), version 1 files,
// export history and the project kept on the phone across a reload. Real Chromium against the built site.
//   npm run build && npx vitest run tests/project.browser.test.ts
// Skipped without a Chromium or without out/. Analytics and every third-party request are answered locally.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page, type BrowserContext } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OUT = path.resolve('out');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.xml': 'application/xml' };

function findChrome(): string | null {
  const env = process.env.CHROME_PATH; if (env && fs.existsSync(env)) return env;
  try { const p = chromium.executablePath(); if (fs.existsSync(p)) return p; } catch { /* not downloaded */ }
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'), path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')].filter(Boolean) as string[];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    for (const d of fs.readdirSync(r).filter(d => /^chromium-\d+$/.test(d)).sort().reverse())
      for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'])
        if (fs.existsSync(path.join(r, d, exe))) return path.join(r, d, exe);
  }
  return null;
}
const CHROME = findChrome();
const READY = !!CHROME && fs.existsSync(path.join(OUT, 'data-centers', 'airflow-simulation', 'index.html'));

let server: http.Server, base = '', browser: Browser;

beforeAll(async () => {
  if (!READY) return;
  browser = await chromium.launch({ executablePath: CHROME! });
  if (process.env.NAV_BASE) { base = process.env.NAV_BASE.replace(/\/$/, ''); return; }
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
    let f = path.join(OUT, p); if (!f.startsWith(OUT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
}, 60_000);
afterAll(async () => { await browser?.close(); server?.close(); });


const URL_ = '/data-centers/airflow-simulation/';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'af-proj-'));
async function context(w: number, h: number, touch = false): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|\/_vercel\/(insights|speed-insights)\//, (r) => r.fulfill({ status: 204, body: '' }));
  return ctx;
}
async function ready(page: Page) { await page.goto(base + URL_, { waitUntil: 'load' }); await page.waitForSelector('button.ws-run:not([disabled])', { timeout: 60_000 }); }
const accept = (page: Page) => page.on('dialog', (d) => d.accept());
async function download(page: Page, click: () => Promise<unknown>): Promise<string> {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), click()]);
  return fs.readFileSync((await dl.path())!, 'utf8');
}
const file = (name: string, text: string) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
const menu = async (page: Page, label: string) => { await page.click(`.ws-mb:has-text("${label}")`); };
async function openFile(page: Page, f: string) { await menu(page, 'Project'); await page.setInputFiles('.ws-pop input[type=file]', f); await page.waitForTimeout(1500); }
const status = (page: Page) => page.textContent('.ws-status b');
async function scenarios(page: Page) { await menu(page, 'Scenario'); const rows = await page.$$eval('.af-scnt tr', (t) => t.map((r) => (r.textContent || '').trim())); await page.keyboard.press('Escape'); return rows; }
async function pick(page: Page, name: string) { await menu(page, 'Scenario'); await page.click(`.af-scnb:has-text("${name}")`); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }

describe.skipIf(!READY)('project file version 2 in the browser', () => {
  let full = '', slim = '';
  it('desktop: saves every scenario, the current result with fields, export history; a summary-only file is much smaller', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); accept(page);
    await ready(page);
    await page.click('button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    await menu(page, 'Export');
    await download(page, () => page.click('[data-export="csv"]'));
    await menu(page, 'Scenario'); await page.click('.af-scna button:has-text("+ Add")'); await page.keyboard.press('Escape');
    expect(await scenarios(page)).toHaveLength(2);
    await menu(page, 'Project'); full = await download(page, () => page.click('.ws-pop button:has-text("Save project")'));
    await menu(page, 'Project'); slim = await download(page, () => page.click('.ws-pop button:has-text("Save without result fields")'));
    const p = JSON.parse(full), q = JSON.parse(slim);
    expect(p).toMatchObject({ app: 'oenergylab-airflow-simulation', version: 2 });
    expect(p.scenarios).toHaveLength(2);
    expect(p.scenarios[1].type).toBe('failure');
    expect(p.results).toHaveLength(1);
    expect(p.results[0].fields).toBeDefined();
    expect(p.results[0].example).toBeDefined();
    expect(p.results[0].build.solver).toMatch(/^[0-9a-f]{64}$/);
    expect(p.results[0].build.model).toMatch(/^[0-9a-f]{64}$/);
    expect(p.exports.map((e: { kind: string }) => e.kind)).toEqual(['csv']);
    expect(p.settings.active).toBe(p.scenarios[1].id);
    expect(q.results[0].fields).toBeUndefined();
    expect(slim.length).toBeLessThan(full.length / 10);
    console.log(`default project: ${(full.length / 1024).toFixed(0)} kB with fields, ${(slim.length / 1024).toFixed(1)} kB without`);
    await ctx.close();
  }, 120_000);

  it('desktop: opening restores scenarios and the result; summary-only and changed-input results are labelled', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); accept(page);
    await ready(page);
    await openFile(page, file('full.json', full));
    expect(await scenarios(page)).toHaveLength(2);
    expect(await status(page)).not.toMatch(/outdated|Worked example|Converged/i);   // the active scenario (failure case) was not run: no result shown
    await pick(page, 'Base');
    expect(await status(page)).toBe('Worked example');           // full fields restored: the result itself
    await openFile(page, file('slim.json', slim));
    await pick(page, 'Base');
    expect(await status(page)).toBe('Saved result');
    expect(await page.textContent('.ws-res')).toMatch(/Current · summary only/);
    expect((await scenarios(page)).join(' ')).toMatch(/° saved/);
    const changed = JSON.parse(slim); changed.results[0].input.tSup += 1;
    await openFile(page, file('changed.json', JSON.stringify(changed)));
    await pick(page, 'Base');
    expect(await status(page)).toBe('Saved result outdated');
    expect(await page.textContent('.ws-res')).toMatch(/inputs changed/);
    // version 1 file: inputs of the active scenario, as before
    await openFile(page, file('v1.json', JSON.stringify({ app: 'oenergylab-airflow-simulation', version: 1, saved: '2026-01-01', mode: 'quick', input: { rows: 3, racksPerRow: 8 } })));
    expect(await scenarios(page)).toHaveLength(2);
    await ctx.close();
  }, 120_000);

  it('phone: the same file opens with the same scenarios and result, and the project survives a reload', async () => {
    const ctx = await context(390, 844, true), page = await ctx.newPage(); accept(page);
    await page.goto(base + URL_, { waitUntil: 'load' });
    const mb = page.locator('button[aria-label="Application menu"]:visible').first();
    await mb.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(3000);
    await mb.click();
    await page.setInputFiles('.m-li input[type=file]', file('full-m.json', full));
    await page.waitForTimeout(2000);
    await page.click('.m-tbs');
    const rows = await page.$$eval('.af-scnt tr', (t) => t.length);
    expect(rows).toBe(2);
    await page.click('.af-scnb:has-text("Base")');
    await page.waitForTimeout(500);
    expect(await page.textContent('.m-dst')).toBe('Worked example');
    await page.waitForTimeout(2500);   // kept on the device (debounced)
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(4000);
    await page.click('.m-tbs');
    expect(await page.$$eval('.af-scnt tr', (t) => t.length)).toBe(2);
    await ctx.close();
  }, 120_000);
it('desktop: unsaved changes cover project information, scenario names and calculation settings; saving clears them; the view does not count', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage();
    const asked: string[] = []; page.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
    await ready(page);
    await page.waitForTimeout(800);
    // Asks only when the project differs from what was opened or last saved: New project is answered "Cancel"
    const asksOnNew = async () => { const n = asked.length; await menu(page, 'Project'); await page.click('.ws-pop button:has-text("New project")'); await page.waitForTimeout(300); return asked.length > n && /unsaved changes/i.test(asked[asked.length - 1]); };
    const saveNow = async () => { await download(page, async () => { await menu(page, 'Project'); await page.click('.ws-pop button:has-text("Save project")'); }); await page.waitForTimeout(300); };
    expect(await asksOnNew(), 'fresh workspace').toBe(false);
    // view, field and slice are not project changes
    await page.click('.ws-vtabs:visible button[role=tab]:has-text("Section")');
    expect(await asksOnNew(), 'view change').toBe(false);
    // project information
    await menu(page, 'Project'); await page.click('.ws-pop button:has-text("Project information")');
    await page.fill('#rm-project', 'Synthetic hall B'); await page.click('.ws-dlg button[aria-label="Close"]');
    expect(await asksOnNew(), 'project name').toBe(true);
    await saveNow();
    expect(await asksOnNew(), 'after save').toBe(false);
    // scenario name
    await menu(page, 'Scenario'); await page.click('.ws-pop button.af-link:has-text("Rename")');
    await page.fill('input[aria-label="Scenario name"]', 'Base case'); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    expect(await asksOnNew(), 'scenario name').toBe(true);
    await saveNow();
    expect(await asksOnNew(), 'after second save').toBe(false);
    // calculation setting: grid
    await menu(page, 'Next run'); await page.click('.ws-pop button[role=menuitemradio]:has-text("Standard")');
    expect(await asksOnNew(), 'grid').toBe(true);
    // leaving the page warns as well
    const warned = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(warned).toBe(true);
    await ctx.close();
  }, 120_000);
});
