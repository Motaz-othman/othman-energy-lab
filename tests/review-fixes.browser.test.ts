// Browser regression tests for the pre-release review corrections (2026-12-21): unique input identifiers and correct
// label associations on every input level, the two airflow margin tooltips, the fan wall duty observation for a unit
// failure in Match demand control without a unit maximum (interface, Excel and PDF), and the displayed result grid
// against the grid selected for the next calculation. Real Chromium against the built site; analytics blocked.
//   npm run build && npx vitest run tests/review-fixes.browser.test.ts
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
  server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'af-rf-'));
async function context(w: number, h: number, touch = false): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|\/_vercel\/(insights|speed-insights)\//, (r) => r.fulfill({ status: 204, body: '' }));
  return ctx;
}
async function ready(page: Page) { await page.goto(base + URL_, { waitUntil: 'load' }); await page.waitForSelector('button.ws-run:not([disabled])', { timeout: 60_000 }); }
async function dl(page: Page, click: () => Promise<unknown>) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), click()]); return (await d.path())!; }
const menu = async (page: Page, label: string) => { await page.click(`.ws-tb .ws-mb:has-text("${label}")`); };
const pickLevel = async (page: Page, n: number) => { await menu(page, 'Level'); await page.click(`.ws-pop button[role=menuitemradio]:has-text("${n} ")`); await page.waitForTimeout(300); };
const tipOf = (page: Page, labelFor: string) => page.$eval(`label[for="${labelFor}"] .af-tipb`, (e) => e.textContent ?? '');
const file = (name: string, text: string) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
const DUTY = 'Required airflow assumes the remaining fan wall units can deliver the calculated duty. Confirm against the equipment selection and operating limits.';

/** Every id in the page unique; every label[for] bound to exactly one control, and that control is the label's own. */
const idAudit = (page: Page) => page.evaluate(() => {
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id), seen = new Map<string, number>();
  ids.forEach((i) => seen.set(i, (seen.get(i) ?? 0) + 1));
  const dup = [...seen].filter(([, n]) => n > 1).map(([i]) => i);
  const bad = [...document.querySelectorAll('label[for]')].map((l) => l as HTMLLabelElement)
    .filter((l) => !l.control || l.control.id !== l.htmlFor || document.querySelectorAll(`#${CSS.escape(l.htmlFor)}`).length !== 1).map((l) => l.htmlFor);
  return { dup, bad, labels: document.querySelectorAll('.ws-cfg label[for]').length };
});

describe.skipIf(!READY)('review corrections in the browser', () => {
  let saved = '';
  it('unique input identifiers and label associations on every input level; Relative humidity and Rack height have their own controls', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    await pickLevel(page, 2);                                    // Level 2 adds the assessment margins section
    for (const tab of ['Basic', 'Detailed', 'Advanced']) {
      await page.click(`.ws-lv button:has-text("${tab}")`);
      await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      await page.waitForTimeout(200);
      const a = await idAudit(page);
      expect(a.dup, `${tab}: duplicate ids`).toEqual([]);
      expect(a.bad, `${tab}: labels bound to the wrong control`).toEqual([]);
      expect(a.labels).toBeGreaterThan(5);
    }
    // clicking each label focuses its own input (Advanced shows every input)
    const fors = await page.$$eval('.ws-cfg label[for]', (l) => l.map((x) => (x as HTMLLabelElement).htmlFor).filter((f) => { const c = document.getElementById(f) as HTMLInputElement | null; return !!c && c.tagName === 'INPUT' && c.type !== 'checkbox'; }));
    for (const f of fors) {
      await page.locator(`label[for="${f}"]`).click({ position: { x: 2, y: 6 } });
      expect(await page.evaluate(() => document.activeElement?.id), `label ${f}`).toBe(f);
    }
    // the reported defect: Relative humidity → its own box; Rack height keeps aRh
    await page.locator('label[for="aHum"]').click({ position: { x: 2, y: 6 } });
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('aHum');
    expect(await page.getAttribute('#aRh', 'aria-label')).toMatch(/^Rack height/);
    await page.fill('#aHum', '60'); await page.waitForTimeout(200);
    expect(await page.inputValue('#aHum')).toBe('60');
    expect(await page.inputValue('#aRh')).not.toBe('60');
    const [d] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.click('.ws-pop button:has-text("Save project")'); })()]);
    saved = fs.readFileSync((await d.path())!, 'utf8');
    const P = JSON.parse(saved);
    expect(P.scenarios[0].inp.rh).toBe(60);
    expect(P.scenarios[0].inp.rackH).toBe(2.2);
    await ctx.close();
  }, 180_000);

  it('phone: unique identifiers and label associations', async () => {
    const ctx = await context(390, 844, true), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    for (const tab of ['Basic', 'Detailed', 'Advanced']) {
      const t = page.locator(`.ws-lv button:has-text("${tab}")`).filter({ visible: true });
      if (await t.count()) await t.first().click();
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      const a = await idAudit(page);
      expect(a.dup, `${tab}: duplicate ids`).toEqual([]);
      expect(a.bad, `${tab}: labels bound to the wrong control`).toEqual([]);
    }
    await ctx.close();
  }, 120_000);

  it('airflow margin tooltips: Match demand multiplier and Level 2 assessment percentage are separate', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    await pickLevel(page, 2);
    await page.click('.ws-lv button:has-text("Advanced")');
    await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
    await page.click('.af-segr:has-text("Airflow control") button:has-text("Match demand")');
    const demand = await tipOf(page, 'aMg'), assess = await tipOf(page, 'aMg-airflow');
    expect(demand).toContain('multiplier');
    expect(demand).toContain('1.05 = 105 % of the rack demand');
    expect(assess).toContain('Level 2 assessment');
    expect(assess).toContain('5 % = at least 105 %');
    expect(assess).toContain('Does not change the airflow delivered');
    expect(demand).not.toEqual(assess);
    expect(await page.textContent('label[for="aMg"] + input + .af-u')).toBe('×');
    expect(await page.textContent('label[for="aMg-airflow"] + input + .af-u')).toBe('%');
    expect(await page.getAttribute('label[for="aMg"] .af-tip button', 'aria-label')).toBe('About Airflow margin');
    // the tooltip is shown on screen, not clipped by the label (desktop panel): its centre is the tooltip itself
    for (const f of ['aMg', 'aMg-airflow', 'aHum']) {
      await page.locator(`#${f}`).scrollIntoViewIfNeeded(); await page.click(`label[for="${f}"] .af-tip button`);
      const seen = await page.$eval(`label[for="${f}"] .af-tipb`, (t) => { const r = t.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.width > 150 && r.height > 20 && !!e && t.contains(e); });
      expect(seen, `tooltip of ${f} visible`).toBe(true);
      await page.keyboard.press('Tab');
    }
    await ctx.close();
  }, 120_000);

  it('grid: the displayed result grid is distinguished from the grid selected for the next calculation', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    await page.click('button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    // Level 1: worked example on Quick, Quick selected: no note
    expect(await page.textContent('.ws-tb .ws-mb:has-text("Next run") b')).toContain('Quick');
    expect(await page.isVisible('.ws-res .ws-gridn')).toBe(false);
    // Level 2: Standard selected for the next run while the displayed result is Quick
    await pickLevel(page, 2);
    expect(await page.textContent('.ws-tb .ws-mb:has-text("Next run") b')).toContain('Standard');
    expect(await page.textContent('.ws-tb .ws-mb:has-text("Next run") .ws-resg')).toBe('result Quick');
    expect(await page.textContent('.ws-res .ws-gridn')).toBe('Displayed result: Quick grid · next calculation: Standard grid');
    expect(await page.textContent('.ws-res .ws-engv')).toContain('Quick grid');
    await menu(page, 'Next run');
    expect(await page.textContent('.ws-pop .ws-mh')).toBe('Grid for the next calculation' + 'displayed result: Quick');
    await page.click('.ws-pop button[role=menuitemradio]:has-text("Quick")');
    expect(await page.isVisible('.ws-res .ws-gridn')).toBe(false);
    expect(await page.$('.ws-tb .ws-resg')).toBeNull();
    await ctx.close();
  }, 120_000);

  it('phone: the displayed result grid is distinguished from the grid for the next calculation', async () => {
    const ctx = await context(390, 844, true), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    await ready(page);
    await page.click('button.m-lvb'); await page.click('.m-sheet button:has-text("2 Engineering")');
    expect(await page.getAttribute('button.m-lvb', 'aria-label')).toBe('Analysis level 2 Engineering assessment, Standard grid for the next run, displayed result on Quick');
    await page.click('button.m-lvb');
    expect(await page.textContent('.m-sheet .m-lh >> nth=1')).toBe('Grid for the next calculation · displayed result: Quick');
    await page.keyboard.press('Escape'); await page.mouse.click(195, 60);
    await page.click('.m-nav button:has-text("Results")');
    expect(await page.textContent('.ws-gridn')).toBe('Displayed result: Quick grid · next calculation: Standard grid');
    await ctx.close();
  }, 120_000);

  it('unit failure in Match demand without a unit maximum: duty observation in the interface, Excel and PDF; none with a maximum', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    const errs: string[] = []; page.on('pageerror', (e) => errs.push(e.message));
    await ready(page);
    const P = JSON.parse(saved), b = { ...P.scenarios[0].inp, rh: undefined };
    P.scenarios = [{ id: 1, name: 'Two FWU failed', type: 'failure', inp: { ...b, fanControl: 'demand', unitFail: 'none', unitsOff: [0, 1], qMax: null } },
      { id: 2, name: 'Two FWU failed, unit maximum', type: 'failure', inp: { ...b, fanControl: 'demand', unitFail: 'none', unitsOff: [0, 1], qMax: 20 } }];
    P.settings = { ...P.settings, level: 2, grid: 'quick', gridChosen: true, active: 1, compare: [] }; P.results = []; P.exports = [];
    await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.setInputFiles('.ws-pop input[type=file]', file('duty.json', JSON.stringify(P))); await page.waitForTimeout(1500);
    await page.click('.ws-tb button.ws-run');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Converged', null, { timeout: 180_000 });
    // interface: engineering observations list (every level) and the Equipment failure item at Level 2
    const obs = await page.textContent('.ws-res .ws-warns');
    expect(obs).toContain(DUTY);
    expect(obs).toMatch(/Calculated duty: [\d.]+ m³\/s per running unit\./);
    const fail = page.locator('.ws-res details.ws-engd:has(summary b:text-is("Equipment failure"))');
    await fail.locator('summary').click();
    expect(await fail.locator('dl').textContent()).toContain(`Observation${DUTY}`);
    await pickLevel(page, 1);
    expect(await page.textContent('.ws-res .ws-warns')).toContain(DUTY);
    await pickLevel(page, 2);
    // Excel and PDF
    await menu(page, 'Export');
    const x = await dl(page, () => page.click('.ws-pop button#xport'));
    const z = await JSZip.loadAsync(fs.readFileSync(x)), all = (await Promise.all(Object.keys(z.files).filter((n) => n.endsWith('.xml')).map((n) => z.files[n].async('string')))).join('');
    expect(all).toContain(DUTY);
    await menu(page, 'Export');
    const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('.ws-pop button[data-export="pdf-full"], .ws-pop button[data-export="pdf-summary"]')]);
    await pop.waitForFunction(() => document.body.innerText.includes('Summary of findings'), null, { timeout: 60_000 });
    expect(await pop.content()).toContain(DUTY);
    await pop.close();
    // with a unit maximum entered: no observation (calculations and thresholds unchanged)
    await menu(page, 'Scenario'); await page.click('.af-scnb:has-text("unit maximum")'); await page.keyboard.press('Escape');
    await page.click('.ws-tb button.ws-run');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Converged', null, { timeout: 180_000 });
    expect((await page.textContent('.ws-res')) ?? '').not.toContain(DUTY);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 600_000);
  it('every input and option changes the scenario: each one, changed on its own, marks the worked example result outdated', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept());
    const errs: string[] = []; page.on('pageerror', (e) => errs.push(e.message));
    await ready(page);
    await page.click('.ws-lv button:has-text("Advanced")');
    const SETUP: Record<string, Array<[string, string]>> = { default: [], demand: [['Airflow control', 'Match demand']], custom: [['Pass criterion', 'Custom']], two: [['Fan walls', 'Two sides']], perkw: [['Rack airflow from', 'Per kW']], manual: [['Hall sizing', 'Manual']], equip: [] };
    const reset = async (st: string) => {
      await page.click('.ws-cfgf button:has-text("Reset to the worked example")');
      await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
      await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      for (const [g, o] of [['Rack airflow from', 'ΔT'], ['Fine grid', 'Off']]) {   // settings kept by the reset: back to their defaults
        const b = page.locator(`.ws-cfg .af-tog[aria-label="${g}"] button:text-is("${o}")`);
        if (await b.count() && await b.getAttribute('aria-pressed') === 'false') await b.click();
      }
      for (const [g, o] of SETUP[st]) await page.click(`.ws-cfg .af-segr:has(.af-lt:text-is("${g}")) button:text-is("${o}")`);
      if (st === 'equip') await page.click('.af-eqadd button:has-text("+ PDU")');
      await page.waitForTimeout(150);
    };
    const list = () => page.evaluate(() => {
      const out: Array<{ kind: string; id: string; label: string; opt?: string }> = [];
      const lab = (el: Element) => (el.closest('.af-r')?.querySelector('label,.af-lbl')?.childNodes[0]?.textContent ?? '').trim();
      document.querySelectorAll('.ws-cfg input[type=number]:not([readonly]), .ws-cfg select').forEach((e) => { if ((e as HTMLElement).offsetParent && !e.id.startsWith('rk-')) out.push({ kind: e.tagName === 'SELECT' ? 'select' : 'number', id: e.id, label: (e as HTMLElement).getAttribute('aria-label')?.replace(/ \(.*\)$/, '') || lab(e) }); });
      document.querySelectorAll('.ws-cfg .af-segr .af-tog').forEach((g) => g.querySelectorAll('button[aria-pressed=false]').forEach((b) => out.push({ kind: 'option', id: g.getAttribute('aria-label')!, label: g.getAttribute('aria-label')!, opt: b.textContent! })));
      return out;
    });
    const rows: Array<{ state: string; kind: string; id: string; label: string; opt?: string; outdated: boolean; effect: string }> = [], seen = new Set<string>();
    for (const st of Object.keys(SETUP)) {
      await reset(st);
      for (const c of await list()) {
        const key = `${c.kind}|${c.id}|${c.opt ?? ''}`; if (seen.has(key) || SETUP[st].some(([g]) => g === c.id)) continue; seen.add(key);   // setup groups: the other option is the original value
        await reset(st);
        if (c.kind === 'number') {
          const v = await page.inputValue(`#${c.id}`), ph = await page.getAttribute(`#${c.id}`, 'placeholder');
          const base = v !== '' ? +v : ph && Number.isFinite(+ph) ? +ph : 0;
          await page.fill(`#${c.id}`, String(base > 0 && base < 1 ? +(base / 2).toFixed(3) : base + 1)); await page.locator(`#${c.id}`).blur();
        } else if (c.kind === 'select') {
          const other = await page.$eval(`#${c.id}`, (e) => [...(e as HTMLSelectElement).options].map((o) => o.value).find((o) => o !== (e as HTMLSelectElement).value));
          await page.selectOption(`#${c.id}`, other!);
        } else await page.click(`.ws-cfg .af-tog[aria-label="${c.id}"] button:text-is("${c.opt}")`);
        await page.waitForTimeout(120);
        // run and display settings are not scenario inputs: the result stays current and the setting takes its own effect
        const outdated = await page.isVisible('.ws-res .ws-outd');
        const effect = c.id === 'aGrid' ? (!outdated && await page.isVisible('.ws-res .ws-gridn') ? 'next-run grid changed; result current, grid note shown' : '')
          : c.id === 'Fine grid' ? (!outdated && (await page.$$eval('#aGrid option', (o) => o.map((x) => x.textContent))).some((t) => /Fine/.test(t ?? '')) ? 'Fine grid offered; result current' : '')
          : c.id === 'Rack airflow from' ? (!outdated && await page.isVisible('#aQkw') ? 'entry basis changed (equivalent airflow); result current' : '')
          : outdated ? 'scenario input changed; result outdated' : '';
        rows.push({ state: st, ...c, outdated: !!effect, effect });
      }
    }
    // Level 2 assessment margins: project settings, not scenario inputs: the result stays current and the assessment uses them
    await reset('default'); await pickLevel(page, 2); await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
    for (const k of ['thermal', 'airflow', 'capacity', 'recirc', 'bypass']) {
      await page.fill(`#aMg-${k}`, k === 'thermal' ? '3' : '25'); await page.locator(`#aMg-${k}`).blur(); await page.waitForTimeout(150);
      const ok = !(await page.isVisible('.ws-res .ws-outd')) && (await page.textContent('.ws-cfg details[data-sec="7"] .ws-secs')) === 'project values';
      rows.push({ state: 'level2', kind: 'number', id: `aMg-${k}`, label: await page.evaluate((i) => document.querySelector(`label[for="${i}"]`)?.childNodes[0]?.textContent ?? i, `aMg-${k}`), outdated: ok, effect: ok ? 'assessment margin set (project values); result current' : '' });
      await page.fill(`#aMg-${k}`, ''); await page.locator(`#aMg-${k}`).blur();
    }
    await pickLevel(page, 1);
    if (process.env.COVERAGE_OUT) fs.writeFileSync(process.env.COVERAGE_OUT, JSON.stringify(rows, null, 1));
    expect(rows.length).toBeGreaterThan(40);
    expect(rows.filter((r) => !r.outdated).map((r) => `${r.label} ${r.opt ?? ''}`)).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 600_000);
  it('every button: desktop menus, toolbar, configuration, viewport, results, console and dialogs, each with its effect', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(); page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? d.defaultValue() : undefined));
    const errs: string[] = []; page.on('pageerror', (e) => errs.push(e.message));
    page.setDefaultTimeout(10_000);
    await ready(page);
    await page.click('.ws-cfgf button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    const rows: Array<{ area: string; control: string; effect: string; ok: boolean; err?: string }> = [];
    const step = async (area: string, control: string, effect: string, fn: () => Promise<unknown>) => {
      try { await fn(); rows.push({ area, control, effect, ok: true }); } catch (e) { rows.push({ area, control, effect, ok: false, err: String((e as Error).message).split('\n')[0].slice(0, 240) }); await page.keyboard.press('Escape').catch(() => {}); }
    };
    const item = async (m: string, t: string, hnav = false) => { await page.click(`${hnav ? '.ws-hnav' : '.ws-tb'} .ws-mb:has-text("${m}")`); await page.click(`.ws-pop :is(button,a,label):has-text("${t}")`); };
    const down = async (fn: () => Promise<unknown>) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), fn()]); return d.suggestedFilename(); };
    const pop = async (fn: () => Promise<unknown>, txt: string) => { const [p] = await Promise.all([page.waitForEvent('popup'), fn()]); await p.waitForFunction((t) => document.body.innerText.includes(t), txt, { timeout: 60_000 }); const h = await p.content(); await p.close(); return h; };
    const busyThen = async (fn: () => Promise<unknown>, end: 'Stop' | 'Cancel') => { await fn(); await page.waitForSelector('.ws-tb .ws-stop', { timeout: 20_000 }); await page.click(`.ws-tb .ws-${end.toLowerCase()}`); await page.waitForSelector('.ws-tb button.ws-run', { timeout: 30_000 }); };
    const nScen = () => page.$$eval('.af-scnt tr', (r) => r.length);
    const status = () => page.textContent('.ws-status b');
    const resetEx = async () => { await page.click('.ws-cfgf button:has-text("Reset to the worked example")'); await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 15_000 }).catch(() => {}); };

    try {
    // ---- Project and Help menus
    await step('Project menu', 'Project information…', 'report details dialog opens; Close closes it', async () => {
      await item('Project', 'Project information', true); await page.waitForSelector('.ws-dlg #rm-project');
      await page.click('.ws-dlg button:has-text("+ Add revision")'); expect(await page.$$eval('.ws-dlg .af-revt tbody tr', (r) => r.length)).toBe(1);
      await page.click('.ws-dlg button[aria-label="Remove revision"]'); expect(await page.$('.ws-dlg .af-revt')).toBeNull();
      await page.click('.ws-dlg button[aria-label="Close"]'); expect(await page.$('.ws-dlg')).toBeNull(); });
    await step('Project menu', 'Save project', 'downloads the project .json', async () => { expect(await down(() => item('Project', 'Save project', true))).toMatch(/\.json$/); });
    await step('Project menu', 'Save without result fields', 'downloads a .json without the result fields', async () => { expect(await down(() => item('Project', 'Save without result fields', true))).toMatch(/\.json$/); });
    await step('Project menu', 'Save as…', 'asks for a file name, then downloads it', async () => { expect(await down(() => item('Project', 'Save as', true))).toMatch(/\.json$/); });
    await step('Configuration', 'Collapse the configuration panel / rail', 'panel collapses to a rail and reopens', async () => {
      await page.click('.ws-cfg button[aria-label="Collapse the configuration panel"]'); expect(await page.$('.ws-cfg')).toBeNull();
      await page.click('button.ws-rail:has-text("Configuration")'); await page.waitForSelector('.ws-cfg'); });
    await step('Results', 'Collapse the results panel / rail', 'panel collapses to a rail and reopens', async () => {
      await page.click('.ws-res button[aria-label="Collapse the results panel"]'); expect(await page.$('.ws-res')).toBeNull();
      await page.click('button.ws-rail:has-text("Results")'); await page.waitForSelector('.ws-res'); });
    await step('Project menu', 'Reset workspace layout', 'collapsed panels restored', async () => {
      await page.click('.ws-cfg button[aria-label="Collapse the configuration panel"]'); await page.click('.ws-res button[aria-label="Collapse the results panel"]');
      await item('Project', 'Reset workspace layout', true); await page.waitForSelector('.ws-cfg'); await page.waitForSelector('.ws-res'); });
    await step('Help menu', 'User guidance and questions', 'guidance dialog opens and closes', async () => {
      await item('Help', 'User guidance', true); await page.waitForSelector('.ws-dlg'); await page.click('.ws-dlg button[aria-label="Close"]'); expect(await page.$('.ws-dlg')).toBeNull(); });
    await step('Help menu', 'Simulation assumptions and limitations', 'console opens on Assumptions', async () => {
      await item('Help', 'Simulation assumptions', true); expect(await page.getAttribute('.ws-ctabs button:has-text("Assumptions")', 'aria-selected')).toBe('true'); expect(await page.textContent('.ws-cb')).toContain('Method'); });
    await step('Help menu', 'Numerical verification', 'console opens on Checks', async () => {
      await item('Help', 'Numerical verification', true); expect(await page.getAttribute('.ws-ctabs button:has-text("Checks")', 'aria-selected')).toBe('true'); });
    await step('Help menu', 'Engineering methodology / Engineering articles / Exit workspace (links)', 'link targets exist in the built site', async () => {
      for (const h of ['/articles/how-the-airflow-simulation-works/', '/articles/', '/data-centers/']) expect(fs.existsSync(path.join(OUT, h, 'index.html')), h).toBe(true);
      expect(await page.getAttribute('a.ws-exit', 'href')).toBe('/data-centers/'); });

    // ---- console
    for (const t of ['Convergence', 'Checks', 'Mesh', 'Boundaries', 'Log', 'Assumptions'])
      await step('Console', `${t} tab`, 'tab selected, content shown', async () => { await page.click(`.ws-ctabs button:has-text("${t}")`); expect(await page.getAttribute(`.ws-ctabs button:has-text("${t}")`, 'aria-selected')).toBe('true'); expect(((await page.textContent('.ws-cb')) ?? '').length).toBeGreaterThan(10); });
    for (const [l, c] of [['Collapse the console', 'st-collapsed'], ['Expand the console', 'st-expanded'], ['Compact console', 'st-compact']])
      await step('Console', l, `console ${c.slice(3)}`, async () => { await page.click(`.ws-cst button[aria-label="${l}"]`); expect(await page.getAttribute('section.ws-con', 'class')).toContain(c); });

    // ---- configuration
    await step('Configuration', 'Units SI / I-P', 'units switch to I-P and back', async () => {
      await page.click('.ws-units button:has-text("I-P")'); expect(await page.textContent('.ws-cfg')).toContain('ft'); await page.click('.ws-units button:has-text("SI")'); expect(await page.getAttribute('.ws-units button:has-text("SI")', 'aria-pressed')).toBe('true'); });
    await step('Configuration', 'Input error link', 'an invalid input lists the error; the link opens its section', async () => {
      await page.fill('#aRows', '0'); await page.waitForSelector('.ws-errs button'); expect(await page.isDisabled('.ws-tb button.ws-run')).toBe(true);
      await page.click('.ws-errs button'); await resetEx(); expect(await page.$('.ws-errs')).toBeNull(); });
    await page.click('.ws-lv button:has-text("Advanced")');
    await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
    await step('Configuration', 'Rack loads: Edit / Fill all / Fill row / Reset / Hide', 'per-rack loads edited and reset', async () => {
      await page.click('.af-rl button:has-text("Edit rack loads")'); await page.fill('.af-rlf input', '12');
      await page.click('.af-rlt tbody tr:first-child button:has-text("Fill row")'); expect(await page.textContent('.af-rl')).toContain('rack(s) with their own load');
      await page.click('.af-rl button:has-text("Reset")'); expect(await page.textContent('.af-rl')).not.toContain('own load');
      await page.click('.af-rlf button:has-text("Fill all")'); expect(await page.inputValue('#aP')).toBe('12');
      await page.click('.af-rl button:has-text("Hide rack loads")'); expect(await page.$('.af-rlt')).toBeNull(); await resetEx(); });
    await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
    for (const k of ['PDU', 'CDU', 'Other'])
      await step('Configuration', `Equipment + ${k} / Place on plan / Remove`, 'block added, placing mode toggles, block removed', async () => {
        await page.click(`.af-eqadd button:has-text("+ ${k}")`); expect(await page.$$eval('.af-eqb', (b) => b.length)).toBe(1);
        await page.click('.af-eqb button:has-text("Place on plan")'); expect(await page.getAttribute('.af-eqb button[aria-pressed]', 'aria-pressed')).toBe('true');
        await page.click('.af-eqb button:has-text("Click the plan")'); await page.click('.af-eqb button:has-text("Remove")'); expect(await page.$$eval('.af-eqb', (b) => b.length)).toBe(0); });
    await step('Configuration', 'Units off: Clear', 'units switched off on the plan are cleared', async () => {
      const P = JSON.parse(saved); P.scenarios = [{ ...P.scenarios[0], inp: { ...P.scenarios[0].inp, unitsOff: [0] } }]; P.results = [];
      await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.setInputFiles('.ws-pop input[type=file]', file('off.json', JSON.stringify(P))); await page.waitForTimeout(1200);
      await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      await page.click('.ws-cfg .af-check button:has-text("Clear")'); expect(await page.textContent('.ws-cfg')).not.toContain('Units off:'); await resetEx(); });

    // ---- toolbar: grid, scenario, analysis, run
    await step('Toolbar', 'Next run › Enable Fine grid', 'Fine grid offered', async () => { await item('Next run', 'Enable Fine grid'); await page.click('.ws-tb .ws-mb:has-text("Next run")'); expect(await page.isVisible('.ws-pop button[role=menuitemradio]:has-text("Fine")')).toBe(true); await page.keyboard.press('Escape'); });
    await step('Scenario menu', 'Duplicate / Delete / type / compare tick', 'scenario added, retyped, ticked and deleted', async () => {
      await page.click('.ws-tb .ws-mb:has-text("Scenario")'); const n = await nScen();
      await page.click('.af-scna button:has-text("Duplicate")'); expect(await nScen()).toBe(n + 1);
      await page.selectOption('#aScT', 'load'); expect(await page.inputValue('#aScT')).toBe('load');
      await page.click('.af-scnt tr.on input[type=checkbox]'); expect(await page.isChecked('.af-scnt tr.on input[type=checkbox]')).toBe(true);
      await page.click('.af-scna button:has-text("Delete")'); expect(await nScen()).toBe(n); await page.keyboard.press('Escape'); });
    await step('Analysis menu', 'Unit failure analysis… / Find worst case / Cancel', 'failure scenario added; worst-case runs start; Cancel stops them', async () => {
      const n = (await page.click('.ws-tb .ws-mb:has-text("Scenario")'), await nScen()); await page.keyboard.press('Escape');
      await item('Analysis', 'Unit failure analysis'); await page.waitForSelector('.af-scx'); expect(await nScen()).toBe(n + 1);
      await busyThen(() => page.click('.af-scx button:has-text("Find worst case")'), 'Cancel'); });
    await step('Analysis menu', 'Maximum rack density… / Search max density / Cancel', 'density scenario added; search starts; Cancel ends it', async () => {
      await page.keyboard.press('Escape'); await item('Analysis', 'Maximum rack density'); await page.waitForSelector('.af-scx #aDsR');
      await busyThen(() => page.click('.af-scx button:has-text("Search max density")'), 'Cancel'); });
    await step('Analysis menu', 'Scenario comparison…', 'scenario panel opens', async () => { await page.keyboard.press('Escape'); await item('Analysis', 'Scenario comparison'); await page.waitForSelector('.ws-scenp'); await page.keyboard.press('Escape'); });
    await step('Analysis menu', 'Compare containment / Cancel', 'three containment runs start; Cancel discards them', async () => { await page.keyboard.press('Escape'); await resetEx(); await busyThen(() => item('Analysis', 'Compare containment'), 'Cancel'); });
    await step('Analysis menu', 'Grid sensitivity / Cancel', 'Quick vs Fine runs start; Cancel discards them', async () => { await busyThen(() => item('Analysis', 'Grid sensitivity'), 'Cancel'); });
    await step('Toolbar', 'Run / Stop', 'run starts; Stop keeps the result so far (not converged)', async () => { await resetEx(); await busyThen(() => page.click('.ws-tb button.ws-run'), 'Stop'); expect(await status()).not.toBe('Worked example'); });
    await step('Toolbar', 'Run / Cancel', 'run starts; Cancel discards it', async () => { await busyThen(() => page.click('.ws-tb button.ws-run'), 'Cancel'); });
    await resetEx();

    // ---- export menu
    await step('Export menu', 'Executive summary (PDF)', 'report opens', async () => { expect(await pop(() => item('Export', 'Executive summary'), 'Summary of findings')).toContain('Summary of findings'); });
    await step('Export menu', 'Full technical report (PDF)', 'report opens with the appendices', async () => { expect(await pop(() => item('Export', 'Full technical report'), 'Appendix')).toContain('Appendix A'); });
    await step('Export menu', 'Inputs and boundary conditions (CSV)', 'downloads .csv', async () => { expect(await down(() => page.click('.ws-tb .ws-mb:has-text("Export")').then(() => page.click('.ws-pop button[data-export="csv"]')))).toMatch(/\.csv$/); });
    await step('Export menu', 'Results workbook (Excel)', 'downloads .xlsx', async () => { expect(await down(() => page.click('.ws-tb .ws-mb:has-text("Export")').then(() => page.click('.ws-pop button#xport')))).toMatch(/\.xlsx$/); });
    await step('Export menu', 'Geometry (STL)', 'downloads .stl', async () => { expect(await down(() => item('Export', 'Geometry'))).toMatch(/\.stl$/); });
    await step('Export menu', 'Project (JSON)', 'downloads .json', async () => { expect(await down(() => page.click('.ws-tb .ws-mb:has-text("Export")').then(() => page.click('.ws-pop button[data-export="json"]')))).toMatch(/\.json$/); });
    await step('Export menu', 'OpenFOAM case', 'downloads the case .zip after the consistency check', async () => { expect(await down(() => page.click('.ws-tb .ws-mb:has-text("Export")').then(() => page.click('.ws-pop button[data-export="openfoam"]')))).toMatch(/\.zip$/); });
    await step('Results', 'Export report', 'opens the export menu', async () => { await page.click('.ws-res .ws-expb'); await page.waitForSelector('.ws-pop button#xport'); await page.keyboard.press('Escape'); });

    // ---- viewport (fresh page on the worked example result)
    await ready(page); await resetEx(); expect(await status()).toBe('Worked example');
    for (const v of ['Section', 'Elevation', '3D', 'Plan'])
      await step('Viewport', `${v} view tab`, 'view selected', async () => { await page.click(`.ws-vtabs button:has-text("${v}")`); expect(await page.getAttribute(`.ws-vtabs button:has-text("${v}")`, 'aria-selected')).toBe('true'); });
    await step('Viewport', 'Quantity shown', 'field changes', async () => { const o = await page.$$eval('select.ws-sel option', (x) => x.map((y) => (y as HTMLOptionElement).value)); await page.selectOption('select.ws-sel', o[1]); expect(await page.inputValue('select.ws-sel')).toBe(o[1]); await page.selectOption('select.ws-sel', o[0]); });
    await step('Viewport', 'Slice position', 'cut height changes', async () => { await page.click('.ws-vtb .ws-vm .ws-mb >> nth=0'); await page.fill('.ws-slice input[type=range]', '2'); expect(await page.textContent('.ws-slice span')).toContain('2.0'); await page.keyboard.press('Escape'); });
    await step('Viewport', 'Display: checkboxes and selects', 'each display option toggles', async () => {
      await page.click('.ws-vtb .ws-mb:has-text("Display")');
      for (const l of ['Dimensions', 'Show rack IDs', 'Contour lines', 'Mesh', 'Streamlines']) { const c = page.locator(`.ws-disp label:has-text("${l}") input`); const b = await c.isChecked(); await c.click(); expect(await c.isChecked(), l).toBe(!b); await c.click(); }
      for (const s of await page.$$('.ws-disp select')) { const o = await s.$$eval('option', (x) => x.map((y) => (y as HTMLOptionElement).value)); await s.selectOption(o[1]); expect(await s.inputValue()).toBe(o[1]); await s.selectOption(o[0]); }
      await page.keyboard.press('Escape'); });
    await step('Viewport', 'Maximize / Restore', 'panels hidden and restored', async () => {
      await page.click('.ws-vtb button[aria-label="Maximize the visualization"]'); expect(await page.getAttribute('.ws-vtb button[aria-pressed]', 'aria-pressed')).toBe('true');
      await page.click('.ws-vtb button[aria-label="Restore the panels"]'); await page.waitForSelector('.ws-cfg'); });
    await step('Viewport', 'Zoom in / Zoom out / Fit / Pan', 'zoom level and pan mode change', async () => {
      await page.click('.ws-nav button[aria-label="Zoom in"]'); expect(await page.textContent('.ws-navt')).toBe('140 %');
      await page.click('.ws-nav button[aria-label="Zoom out"]'); expect(await page.textContent('.ws-navt')).toBe('100 %');
      await page.click('.ws-nav button[aria-label="Zoom in"]'); await page.click('.ws-nav button[aria-label="Fit to view"]'); expect(await page.textContent('.ws-navt')).toBe('100 %');
      await page.click('.ws-nav button[aria-label="Pan"]'); expect(await page.getAttribute('.ws-nav button[aria-label="Pan"]', 'aria-pressed')).toBe('true'); await page.click('.ws-nav button[aria-label="Pan"]'); });
    await step('Viewport', 'Colour scale Manual / Lock / Reset / Auto', 'range boxes appear, lock holds the range, Reset and Auto return to the result range', async () => {
      await page.click('.ws-lgc button:has-text("Manual")'); await page.waitForSelector('.ws-lgin input[aria-label="Range minimum"]');
      await page.click('.ws-lgc label:has-text("Lock") input'); expect(await page.isChecked('.ws-lgc label:has-text("Lock") input')).toBe(true);
      await page.click('.ws-lgc button:has-text("Reset")'); expect(await page.isChecked('.ws-lgc label:has-text("Lock") input')).toBe(false);
      await page.click('.ws-lgc button:has-text("Manual")'); await page.click('.ws-lgc button:has-text("Auto")'); expect(await page.$('.ws-lgin')).toBeNull(); expect(await page.getAttribute('.ws-lgc button:has-text("Auto")', 'aria-pressed')).toBe('true'); });

    // ---- results panel and the rack note
    await step('Results', 'Show on plan (pressure) / Previous view', 'plan shows the pressure field; Previous view restores', async () => {
      await page.click('.ws-res .ws-adet.f-pres button:has-text("Show on plan")'); expect(await page.inputValue('select.ws-sel')).toBe('p');
      await page.click('.ws-nav .ws-navb:has-text("Previous view")'); expect(await page.inputValue('select.ws-sel')).toBe('T'); });
    await step('Results', 'Locate rack / note: View details / Less / Edit rack load / Close', 'rack note opens and its buttons work', async () => {
      await page.click('.ws-res .ws-adet.f-pres button:has-text("Locate")'); await page.waitForSelector('.ws-anno');
      await page.click('.ws-anno .ws-andet'); await page.click('.ws-anno .ws-ana button:has-text("Less")'); await page.waitForSelector('.ws-anno .ws-andet');
      await page.click('.ws-anno .ws-andet'); await page.click('.ws-anno .ws-ana button:has-text("Edit rack load")'); await page.waitForSelector('.af-rlt');
      await page.click('.ws-anno button[aria-label="Close the note"]'); expect(await page.$('.ws-anno')).toBeNull(); });
    await step('Results', 'Affected racks list (pressure guidance)', 'a rack button locates that rack', async () => {
      await page.click('.ws-res .ws-guide2 > summary'); await page.click('.ws-res .ws-dprk button >> nth=0'); await page.waitForSelector('.ws-anno'); await page.click('.ws-anno button[aria-label="Close the note"]'); });

    // ---- New project last
    await step('Project menu', 'New project', 'starts a one-scenario project (Base, default inputs) with empty project information', async () => { await item('Project', 'New project', true); await page.waitForTimeout(500); await page.click('.ws-tb .ws-mb:has-text("Scenario")'); expect(await nScen()).toBe(1); expect(await page.textContent('.af-scnb')).toBe('Base'); await page.keyboard.press('Escape'); await page.click('.ws-hnav .ws-mb:has-text("Project")'); expect(await page.textContent('.ws-pop button:has-text("Project information") em')).toMatch(/^doc no\./); await page.keyboard.press('Escape'); });

    } finally { if (process.env.COVERAGE_BTN_OUT) fs.writeFileSync(process.env.COVERAGE_BTN_OUT, JSON.stringify(rows, null, 1)); }
    expect(rows.filter((r) => !r.ok).map((r) => `${r.area} · ${r.control}: ${r.err}`)).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 600_000);
});
