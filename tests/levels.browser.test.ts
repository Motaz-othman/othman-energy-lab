// Browser regression test for the analysis levels (2026-12-20): direct access to any level, inputs / scenarios /
// results kept when switching, grid recommendation that never replaces a chosen grid, the Level 2 assessment and its
// margins, OpenFOAM Handover (Export CFD Case, readiness, history), project save and reopen, scenario comparison and
// reports at Level 2, and the phone toolbar and sheets. Real Chromium against the built site; analytics blocked.
//   npm run build && npx vitest run tests/levels.browser.test.ts
// Skipped without a Chromium or without out/. Analytics and every third-party request are answered locally.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page, type BrowserContext } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import JSZip from 'jszip';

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'af-lv-'));
async function context(w: number, h: number, touch = false): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|\/_vercel\/(insights|speed-insights)\//, (r) => r.fulfill({ status: 204, body: '' }));
  return ctx;
}
async function ready(page: Page) { await page.goto(base + URL_, { waitUntil: 'load' }); await page.waitForSelector('button.ws-run:not([disabled])', { timeout: 60_000 }); }
async function dl(page: Page, click: () => Promise<unknown>) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), click()]); return { name: d.suggestedFilename(), path: (await d.path())! }; }
const menu = async (page: Page, label: string) => { await page.click(`.ws-tb .ws-mb:has-text("${label}")`); };
const pickLevel = async (page: Page, n: number) => { await menu(page, 'Level'); await page.click(`.ws-pop button[role=menuitemradio]:has-text("${n} ")`); await page.waitForTimeout(300); };
const tbText = (page: Page, label: string) => page.textContent(`.ws-tb .ws-mb:has-text("${label}") b`);
const status = (page: Page) => page.textContent('.ws-status b');
const file = (name: string, text: string) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
const zipText = async (p: string, re: RegExp) => { const z = await JSZip.loadAsync(fs.readFileSync(p)); const f = Object.keys(z.files).find((n) => re.test(n)); return f ? z.files[f].async('string') : null; };

describe.skipIf(!READY)('analysis levels in the browser', () => {
  let saved = '';
  it('desktop: any level opens directly; switching never runs, keeps inputs, scenarios and results; grid recommended, a chosen grid kept', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    const errs: string[] = []; page.on('pageerror', (e) => errs.push(e.message));
    await ready(page);
    await page.click('button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    expect(await tbText(page, 'Level')).toBe('1 Screening');
    expect(await page.textContent('.ws-lv button[aria-selected=true]')).toBe('Basic');   // input tab renamed; grid names unchanged
    const rackKW = await page.inputValue('#aP');
    // straight to Level 3, no sequence
    await pickLevel(page, 3);
    expect(await tbText(page, 'Level')).toBe('3 Handover');
    expect(await page.isVisible('.ws-tb button.ws-run:has-text("Run")')).toBe(false);
    expect(await page.isVisible('.ws-tb button.ws-xcfd:has-text("Export CFD Case")')).toBe(true);
    expect(await status(page)).toBe('Worked example');                       // no run started
    expect(await tbText(page, 'Next run')).toContain('Standard');                // initial default follows the level while no grid was chosen
    await pickLevel(page, 1);
    expect(await tbText(page, 'Next run')).toContain('Quick');
    expect(await page.isVisible('.ws-tb button.ws-run:has-text("Run")')).toBe(true);
    // the engineer chooses Quick: later level changes keep it
    await menu(page, 'Next run'); await page.click('.ws-pop button[role=menuitemradio]:has-text("Quick")');
    await pickLevel(page, 2);
    expect(await tbText(page, 'Next run')).toContain('Quick');
    expect(await page.textContent('.ws-tb .ws-mb:has-text("Next run")')).toContain('Standard rec.');
    await menu(page, 'Next run'); expect(await page.textContent('.ws-pop button:has-text("Standard")')).toContain('Recommended for Level 2'); await page.keyboard.press('Escape');
    // inputs, scenario and result unchanged by the level changes
    expect(await page.inputValue('#aP')).toBe(rackKW);
    expect(await status(page)).toBe('Worked example');
    // Level 2: the seven items from the production solver result
    const items = await page.$$eval('.ws-res .ws-eng2 tbody th', (t) => t.map((x) => x.childNodes[0].textContent));
    expect(items).toEqual(['Cooling capacity', 'Airflow sufficiency', 'Thermal compliance', 'Airflow distribution', 'Recirculation and bypass', 'Equipment failure', 'Convergence & conservation']);
    expect(await page.textContent('.ws-res .ws-eng2')).toContain('NOT ASSESSED');
    expect(await page.textContent('.ws-res .ws-eng2')).not.toContain('Numerical reliability');
    expect(await page.textContent('.ws-res')).toContain('time-step sensitivity not assessed');
    expect(await page.textContent('.ws-res')).toContain('Quick grid: below the Standard grid recommended');
    // limitations for the decision: missing capacity, convergence is not validation
    const lim = await page.textContent('.ws-res .ws-engl');
    expect(lim).toContain('Cooling capacity not assessed: unit capacity not entered. Overall cannot be PASS without it.');
    expect(lim).toContain('not physical validation, and not grid or time-step independence');
    // analysis record: collapsed one line, opens to three rows, a row opens that level
    // Level 1 shows the overall screening status (worked example: pressure CHECK), not the thermal verdict alone
    expect(await page.textContent('.ws-rech')).toMatch(/1CHECK.*2CHECK/);
    await page.click('.ws-rech'); expect(await page.$$eval('.ws-rect tr', (r) => r.length)).toBe(3);
    expect(await page.textContent('.ws-rect tr:first-child')).toContain('Thermal PASS · Pressure CHECK · Numerical PASS');
    await page.click('.ws-rect button:has-text("1 Preliminary screening")'); expect(await tbText(page, 'Level')).toBe('1 Screening');
    expect(await page.textContent('.ws-res')).toContain('Preliminary screening');
    expect(await page.textContent('.ws-res .ws-engv')).toMatch(/^CHECK\s*Overall/);
    await pickLevel(page, 2);
    // margins (Advanced): a stricter thermal margin turns thermal compliance to CHECK and is an unsaved change
    await page.click('.ws-lv button:has-text("Advanced")');
    await page.click('.ws-cfg details[data-sec="7"] > summary');
    await page.fill('#aMg-thermal', '3'); await page.waitForTimeout(300);
    expect(await page.textContent('.ws-res .ws-eng2 tr:has-text("Thermal compliance") td')).toBe('CHECK');
    expect(errs).toEqual([]);
    await ctx.close();
  }, 180_000);

  it('desktop: Level 3 exports the CFD case with the consistency check, records the history, and the project reopens at the same level', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    await page.click('button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    await menu(page, 'Next run'); await page.click('.ws-pop button[role=menuitemradio]:has-text("Quick")');
    await pickLevel(page, 2);
    await page.click('.ws-lv button:has-text("Advanced")'); await page.click('.ws-cfg details[data-sec="7"] > summary'); await page.fill('#aMg-thermal', '3');
    await pickLevel(page, 3);
    expect(await page.textContent('.ws-res')).toContain('Ready · check passes');
    await page.click('.ws-tb button.ws-xcfd');
    await page.waitForSelector('.ws-dlg[aria-label="OpenFOAM Handover"]');
    const dlgTxt = await page.textContent('.ws-dlg');
    expect(dlgTxt).toContain('model preparation for external detailed CFD');
    expect(dlgTxt).toContain('S1 Base');
    expect(dlgTxt).toContain('No OpenFOAM case exported');
    const z = await dl(page, () => page.click('.ws-dlg button.ws-hox'));
    expect(z.name).toMatch(/^airflow-simulation-openfoam-S1-Base-\d{4}-\d\d-\d\d\.zip$/);
    const chk = JSON.parse((await zipText(z.path, /exportCheck\.json$/))!);
    expect(chk.ok).toBe(true);
    await page.waitForTimeout(300);
    expect(await page.textContent('.ws-dlg')).toContain('matches');
    await page.click('.ws-dlg button.ws-hoc');
    expect(await page.textContent('.ws-rech')).toContain('exported');
    // an input change marks the export as no longer matching
    await page.click('.ws-lv button:has-text("Basic")');
    await page.fill('#aP', '11'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
    expect(await page.textContent('.ws-res')).toContain('inputs changed since');
    await page.fill('#aP', '10'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
    // save, then reopen in a fresh page: level, chosen grid, margins and export history come back
    const [d] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.click('.ws-pop button:has-text("Save project")'); })()]);
    saved = fs.readFileSync((await d.path())!, 'utf8');
    const P = JSON.parse(saved);
    expect(P.settings).toMatchObject({ level: 3, grid: 'quick', gridChosen: true });
    expect(P.analysis.margins.thermal).toBe(3);
    expect(P.exports.filter((e: any) => e.kind === 'openfoam')).toHaveLength(1);
    const p2 = await ctx.newPage(); p2.on('dialog', (x) => x.accept());
    await ready(p2);
    await p2.click('.ws-hnav .ws-mb:has-text("Project")'); await p2.setInputFiles('.ws-pop input[type=file]', file('levels.json', saved)); await p2.waitForTimeout(1500);
    expect(await tbText(p2, 'Level')).toBe('3 Handover');
    expect(await tbText(p2, 'Next run')).toContain('Quick');
    expect(await p2.textContent('.ws-rech')).toContain('exported');
    await pickLevel(p2, 2);
    expect(await p2.textContent('.ws-res .ws-eng2 tr:has-text("Thermal compliance") td')).toBe('CHECK');   // margins restored
    expect(await tbText(p2, 'Next run')).toContain('Quick');                                                     // reopened grid is a choice
    await ctx.close();
  }, 180_000);

  it('desktop: scenario comparison and reports at Level 2 carry the engineering assessment', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    const P = JSON.parse(saved);
    P.scenarios = [P.scenarios[0], { id: 2, name: 'Higher load', type: 'load', inp: { ...P.scenarios[0].inp, pRackKW: 11 } }];
    P.settings = { ...P.settings, level: 2, active: 1, compare: [1, 2] }; P.results = []; P.exports = [];
    await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.setInputFiles('.ws-pop input[type=file]', file('cmp.json', JSON.stringify(P))); await page.waitForTimeout(1500);
    await menu(page, 'Scenario'); await page.click('.af-scna button:has-text("not run")'); await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Converged', null, { timeout: 120_000 });
    expect(await page.textContent('.ws-res .ws-engv')).toMatch(/CHECK|PASS|FAIL|INCONCLUSIVE/);
    await menu(page, 'Export');
    expect(await page.isEnabled('.ws-pop button[data-export="pdf-compare"]')).toBe(true);
    const x = await dl(page, () => page.click('.ws-pop button#xport'));
    const z = await JSZip.loadAsync(fs.readFileSync(x.path)), all = (await Promise.all(Object.keys(z.files).filter((n) => n.endsWith('.xml')).map((n) => z.files[n].async('string')))).join('');
    expect(all).toContain('Engineering assessment (Level 2)');
    expect(all).toContain('Convergence &amp; conservation');
    await menu(page, 'Export');
    const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('.ws-pop button[data-export="pdf-compare"]')]);
    await pop.waitForFunction(() => document.body.innerText.includes('Scenario comparison'), null, { timeout: 60_000 });
    const html = await pop.content();
    expect(html).toContain('Engineering assessment (Level 2)');
    expect(html).toContain('time-step sensitivity not assessed');
    await ctx.close();
  }, 300_000);

  it('phone: scenario identifier and level stay visible; level sheet; Export CFD Case lists full scenario names before exporting', async () => {
    const ctx = await context(360, 760, true), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await page.goto(base + URL_, { waitUntil: 'load' });
    await page.waitForSelector('button.m-run:not([disabled])', { timeout: 60_000 });
    const P = JSON.parse(saved);
    P.scenarios = [{ ...P.scenarios[0], name: 'Base case with a long descriptive scenario name' }]; P.settings = { ...P.settings, level: 1 }; P.exports = [];
    await page.click('button[aria-label="Application menu"]:visible'); await page.setInputFiles('.m-sheet input[type=file]', file('phone.json', JSON.stringify(P))); await page.waitForTimeout(1500);
    expect(await page.textContent('.m-tbs .m-sn b')).toBe('S1');
    expect(await page.isVisible('.m-tbs .m-sn b')).toBe(true);
    expect(await page.textContent('.m-lvb .m-lvl')).toBe('Level 1');
    await page.click('button.m-lvb');
    expect(await page.textContent('.m-sheet')).toContain('Engineering assessment');
    await page.click('.m-sheet button:has-text("3 OpenFOAM Handover")');
    expect(await page.textContent('.m-lvb .m-lvl')).toBe('Level 3');
    expect(await page.textContent('button.m-run')).toBe('Export CFD Case');
    const box = await page.locator('.m-tb').boundingBox(), run = await page.locator('button.m-run').boundingBox(), sid = await page.locator('.m-tbs .m-sn b').boundingBox();
    expect(run!.x + run!.width).toBeLessThanOrEqual(box!.x + box!.width + 0.5);      // toolbar fits the 360 px screen
    expect(sid!.width).toBeGreaterThan(8);
    await page.click('button.m-run');
    await page.waitForSelector('.m-sheet[aria-label="OpenFOAM Handover"]');
    expect(await page.textContent('.m-hoi b')).toBe('S1 Base case with a long descriptive scenario name');   // full name before exporting
    const z = await dl(page, () => page.click('.m-sheet button.ws-hox'));
    expect(z.name).toMatch(/^airflow-simulation-openfoam-S1-/);
    expect(JSON.parse((await zipText(z.path, /exportCheck\.json$/))!).ok).toBe(true);
    await page.waitForTimeout(300);
    expect(await page.textContent('.m-sheet')).toContain('1 export');
    await ctx.close();
  }, 180_000);
});
