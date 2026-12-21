// Pre-merge functional review (2026-12-21), real Chromium against the built site, analytics blocked:
//   - every number input: valid low and high, zero, negative, blank, invalid text, decimal (whole-number boxes) and a
//     very large value; the stored value, the input error list, Run enabled/disabled, responsiveness, page errors.
//     Each value has an expected category (accepted, warning, error, computational limit, not stored) from the validation
//     matrix; the error list must equal the input checks of the stored inputs, the message must show next to the input, < 2 s.
//   - SI / I-P: every converted box shows the converted value, switching back restores the same inputs exactly,
//     a value entered in I-P is stored in SI, the result is not marked outdated by a unit switch.
//   - findings: Level 1 status and the analysis record agree; Level 1 and Level 2 statuses agree across the interface,
//     the PDF and the Excel workbook (worked example and a failure case).
//   - visualization: each view draws its own picture, contour lines, quantity, zoom, fit, 3D.
//   - complete runs: compare containment, unit failure worst case, maximum rack density, Stop.
//   - phone: tabs, application menu items, units, level sheet, tooltips, run / stop, export sheet.
// Console errors and page errors are collected in every test. Tables go to REVIEW_OUT (JSON) when set.
//   npm run build && npx vitest run tests/full-review.browser.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page, type BrowserContext } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import JSZip from 'jszip';
import crypto from 'node:crypto';
import { checkInput, inputIssues, buildModel, type HallInput } from '../src/lib/airflowsim/ffdmodel';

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'af-fr-'));
const report: Record<string, unknown> = {};
const writeReport = () => { if (process.env.REVIEW_OUT) fs.writeFileSync(process.env.REVIEW_OUT, JSON.stringify(report, null, 1)); };
async function context(w: number, h: number, touch = false): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|\/_vercel\/(insights|speed-insights)\//, (r) => r.fulfill({ status: 204, body: '' }));
  return ctx;
}
/** console errors and page errors of a page (blocked third-party requests excluded: they answer 204, not an error). */
function watch(page: Page) {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? d.defaultValue() : undefined));
  return errs;
}
async function ready(page: Page) { await page.goto(base + URL_, { waitUntil: 'load' }); await page.waitForSelector('button.ws-run:not([disabled])', { timeout: 60_000 }); }
const openAll = (page: Page) => page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
const menu = async (page: Page, label: string) => { await page.click(`.ws-tb .ws-mb:has-text("${label}")`); };
const pickLevel = async (page: Page, n: number) => { await menu(page, 'Level'); await page.click(`.ws-pop button[role=menuitemradio]:has-text("${n} ")`); await page.waitForTimeout(300); };
const seg = (page: Page, g: string, o: string) => page.click(`.ws-cfg .af-segr:has(.af-lt:text-is("${g}")) button:text-is("${o}")`);
async function dl(page: Page, click: () => Promise<unknown>) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), click()]); return (await d.path())!; }
async function saveProject(page: Page) {
  const f = await dl(page, async () => { await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.click('.ws-pop button:has-text("Save project")'); });
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}
const file = (name: string, text: string) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
async function openProject(page: Page, P: unknown, name = 'p.json') {
  await page.click('.ws-hnav .ws-mb:has-text("Project")'); await page.setInputFiles('.ws-pop input[type=file]', file(name, JSON.stringify(P))); await page.waitForTimeout(1500);
}
const uiErrors = (page: Page) => page.$$eval('.ws-errs li', (l) => [...new Set(l.map((x) => x.textContent ?? ''))]);
const xlsxText = async (f: string) => { const z = await JSZip.loadAsync(fs.readFileSync(f)); return (await Promise.all(Object.keys(z.files).filter((n) => n.endsWith('.xml')).map((n) => z.files[n].async('string')))).join(''); };
async function report_(page: Page, sel: string, wait: string) {
  const [pop] = await Promise.all([page.waitForEvent('popup'), (async () => { await menu(page, 'Export'); await page.click(sel); })()]);
  await pop.waitForFunction((t) => document.body.innerText.includes(t), wait, { timeout: 60_000 });
  const t = await pop.evaluate(() => document.body.innerText); await pop.close(); return t;
}
async function runTo(page: Page, end = 'Converged', ms = 240_000) {
  await page.click('.ws-tb button.ws-run');
  await page.waitForFunction((e) => document.querySelector('.ws-status b')?.textContent === e, end, { timeout: ms });
}

/** Expected category of each value, from the approved validation matrix (2026-12-21), in the order of VALUES:
 *  low valid, high valid, zero, negative, blank, invalid text, [decimal for whole-number boxes], very large (10000).
 *  o = accepted, w = accepted with a warning, e = error (run blocked), g = computational limit (run blocked),
 *  k = not stored (required box: the last valid value is kept). */
type Spec = { cfg: string; low: number; high: number; int?: boolean; optional?: boolean; key: string; exp: string };
const S: Record<string, Spec> = {
  aL: { cfg: 'manual', low: 12, high: 60, key: 'L', exp: 'o o e e k k g' }, aW: { cfg: 'manual', low: 14, high: 60, key: 'W', exp: 'o o e e k k g' },
  aH: { cfg: 'base', low: 3.7, high: 8, key: 'H', exp: 'o o e e k k g' },
  aCa: { cfg: 'base', low: 0.9, high: 3, key: 'coldAisle', exp: 'o o e e k k g' }, aHa: { cfg: 'base', low: 0.9, high: 3, key: 'hotAisle', exp: 'o o e e k k g' },
  aFc: { cfg: 'base', low: 0.6, high: 6, key: 'fwClear', exp: 'o o e e k k g' }, aEc: { cfg: 'base', low: 0.6, high: 3, key: 'endClear', exp: 'o o e e k k g' },
  aCol: { cfg: 'base', low: 3, high: 12, optional: true, key: 'columns', exp: 'w w o e o o w' },
  aRows: { cfg: 'base', low: 1, high: 30, int: true, key: 'rows', exp: 'o o e e k k e g' }, aRpr: { cfg: 'base', low: 1, high: 40, int: true, key: 'racksPerRow', exp: 'o o e e k k e g' },
  aP: { cfg: 'base', low: 0, high: 50, key: 'pRackKW', exp: 'o o o e k k w' },
  aRw: { cfg: 'base', low: 0.7, high: 0.8, key: 'rackW', exp: 'o o e e k k g' }, aRd: { cfg: 'base', low: 1, high: 1.4, key: 'rackD', exp: 'o o e e k k g' },
  aRh: { cfg: 'base', low: 1.8, high: 3.7, key: 'rackH', exp: 'o o e e k k e' }, aDT: { cfg: 'base', low: 5, high: 25, key: 'dT', exp: 'o o e e k k w' },
  aSrv: { cfg: 'base', low: 1, high: 60, int: true, key: 'servers', exp: 'o o e e k k e g' }, aRu: { cfg: 'base', low: 1, high: 42, int: true, optional: true, key: 'ruPerServer', exp: 'o o e e o o e e' },
  aAir: { cfg: 'base', low: 0, high: 100, optional: true, key: 'airPct', exp: 'o o o e o o e' },
  aUr: { cfg: 'base', low: 1, high: 5, int: true, key: 'unitsRun', exp: 'o o e e k k e g' }, aUs: { cfg: 'base', low: 0, high: 2, int: true, key: 'unitsStandby', exp: 'o o o e k k e g' },
  aQu: { cfg: 'base', low: 1, high: 30, key: 'qUnit', exp: 'o o e e k k o' }, aQm: { cfg: 'base', low: 5, high: 30, optional: true, key: 'qMax', exp: 'o o e e o o o' },
  aCk: { cfg: 'base', low: 50, high: 1000, optional: true, key: 'capKW', exp: 'o o e e o o o' }, aUw: { cfg: 'base', low: 0.5, high: 3, optional: true, key: 'unitW', exp: 'o o e e o o g' },
  aFb: { cfg: 'base', low: 0, high: 1, key: 'fwBottom', exp: 'o o o e k k e' }, aFt: { cfg: 'base', low: 2.5, high: 4, key: 'fwTop', exp: 'o o e e k k e' },
  aTs: { cfg: 'base', low: 15, high: 27, key: 'tSup', exp: 'o o w w k k w' }, aAlt: { cfg: 'base', low: 100, high: 3000, key: 'altitude', exp: 'o o o o k k w' },
  aHum: { cfg: 'base', low: 0, high: 100, optional: true, key: 'rh', exp: 'o o o e o o e' }, aTrho: { cfg: 'base', low: 15, high: 40, optional: true, key: 'tRho', exp: 'o o o w o o w' },
  aCmax: { cfg: 'base', low: 20, high: 59, key: 'customMax', exp: 'o o e e k k e' }, aCrl: { cfg: 'base', low: 15, high: 20, optional: true, key: 'customRecMin', exp: 'o o o o o o e' },
  aCrh: { cfg: 'base', low: 25, high: 26, optional: true, key: 'customRecMax', exp: 'o o e e o o e' },
  aMg: { cfg: 'demand', low: 0.8, high: 2, optional: true, key: 'margin', exp: 'o o e e o o w' },
  eX0: { cfg: 'base', low: 2, high: 8, key: 'equip', exp: 'o o e e k k e' }, eY0: { cfg: 'base', low: 2, high: 10, key: 'equip', exp: 'o o o e k k e' },
  eL0: { cfg: 'base', low: 1, high: 1.2, key: 'equip', exp: 'o o e e k k e' }, eW0: { cfg: 'base', low: 0.4, high: 1.2, key: 'equip', exp: 'o o e e k k e' },
  eH0: { cfg: 'base', low: 1, high: 2.4, key: 'equip', exp: 'o o e e k k e' }, eK0: { cfg: 'base', low: 0, high: 30, optional: true, key: 'equip', exp: 'o o o e o o o' },
  eT0: { cfg: 'base', low: 5, high: 20, key: 'equip', exp: 'o o e e k k w' },
  'rk-R1-01': { cfg: 'base', low: 0, high: 300, optional: true, key: 'rackKW', exp: 'o o o e o o w' },
};
const VALUES = (s: Spec): Array<[string, string]> => [['low valid', String(s.low)], ['high valid', String(s.high)], ['zero', '0'], ['negative', '-1'], ['blank', ''], ['invalid text', '-e'],
  ...(s.int ? [['decimal', '2.5'] as [string, string]] : []), ['very large', '10000']];
const CAT: Record<string, string> = { o: 'accepted', w: 'warning', e: 'error', g: 'computational limit', k: 'not stored' };
/** Errors the interface lists for stored inputs: input checks of the Quick grid, then the model build. */
/** The interface's SI number format (2 decimals for lengths, 1 for temperatures). */
const n_ = (v: number, d: number) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const UI_SI = { L: (m: number) => `${n_(m, 2)} m`, T: (c: number) => `${n_(c, 1)} °C`, dT: (k: number) => `${n_(k, 1)} K` };
const oracle = (inp: HallInput): string[] => { const e = inputIssues(inp, { mode: 'quick', f: UI_SI }).filter((x) => x.kind !== 'warning').map((x) => `${x.msg} ${x.fix}`); if (e.length) return e; try { buildModel(inp, 'quick'); return []; } catch (x) { return [(x as Error).message]; } };
/** Input box where an issue of this box is shown (rack loads: the summary line above the table). */
const anchor = (id: string) => (id.startsWith('rk-') ? 'aRl' : id);

describe.skipIf(!READY)('pre-merge functional review', () => {
  it('every number input: boundaries, blank and invalid values; category, message next to the input, Run state, responsiveness', async () => {
    const ctx = await context(1440, 900);
    let page = await ctx.newPage(), errs = watch(page);
    const rows: any[] = [];
    const setup = async (cfg: string) => {
      await page.close().catch(() => {}); page = await ctx.newPage(); errs = watch(page);
      await ready(page);
      await page.click('.ws-lv button:has-text("Advanced")'); await openAll(page);
      if (cfg === 'manual') await seg(page, 'Hall sizing', 'Manual');
      if (cfg === 'demand') await seg(page, 'Airflow control', 'Match demand');
      await seg(page, 'Pass criterion', 'Custom');
      await page.click('.af-eqadd button:has-text("+ PDU")');
      await page.click('.af-rl button:has-text("Edit rack loads")');
      await openAll(page); await page.waitForTimeout(150);
    };
    for (const [id, s] of Object.entries(S)) {
      await setup(s.cfg);
      const base0 = (await saveProject(page)).scenarios[0].inp;
      const sel = `[id="${id}"]`, exp = s.exp.split(' ');
      for (const [n, [cls, v]] of VALUES(s).entries()) {
        const row: any = { id, label: await page.evaluate((i) => { const e = document.getElementById(i)!; return e.getAttribute('aria-label')?.replace(/ \(.*\)$/, '') || document.querySelector(`label[for="${i}"] .af-lt, label[for="${i}"]`)?.textContent?.trim() || i; }, id), cls, entered: v, expected: CAT[exp[n]] };
        const guard = <T,>(p: Promise<T>, ms = 20_000) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`page unresponsive for more than ${ms / 1000} s`)), ms))]);
        try {
          await page.locator(sel).scrollIntoViewIfNeeded();
          const t0 = Date.now();
          const prev = (await saveProject(page)).scenarios[0].inp;
          if (cls === 'invalid text') { await page.focus(sel); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace'); await page.keyboard.type(v); }
          else await guard(page.fill(sel, v));
          await guard(page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(1)))));
          row.ms = Date.now() - t0;
          // the message next to the input, while the box still holds the entry (before blur)
          row.adjacent = await page.$$eval(`.af-iss[data-for~="${anchor(id)}"]`, (l) => l.map((x) => `${x.getAttribute('data-issue')}: ${x.textContent}`));
          row.invalidMark = await page.$eval(sel, (e) => e.getAttribute('aria-invalid') === 'true');
          row.shownWhileTyping = await page.inputValue(sel);
          await guard(page.locator(sel).blur());
          const inp = (await saveProject(page)).scenarios[0].inp;
          row.stored = s.key === 'equip' ? inp.equip?.[0] && { x: inp.equip[0].x, y: inp.equip[0].y, lx: inp.equip[0].lx, ly: inp.equip[0].ly, h: inp.equip[0].h, kW: inp.equip[0].kW, dT: inp.equip[0].dT }
            : s.key === 'rackKW' ? inp.rackKW?.['R1-01'] ?? null : inp[s.key] ?? null;
          row.changedKeys = Object.keys({ ...prev, ...inp }).filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(inp[k]));
          row.ui = await uiErrors(page);
          row.oracle = oracle(inp);
          row.runDisabled = await page.isDisabled('.ws-tb button.ws-run');
          const iss = inputIssues(inp, { mode: 'quick' });
          row.category = iss.some((x) => x.kind === 'guard') ? 'computational limit' : row.oracle.length ? 'error' : iss.some((x) => x.kind === 'warning') ? 'warning' : row.changedKeys.length ? 'accepted' : 'not stored';
          if (exp[n] === 'o' && row.category === 'not stored' && s.optional) row.category = 'accepted';   // optional box cleared to its default (no stored change from the default)
          if (exp[n] === 'o' && row.category === 'not stored') row.category = 'accepted';   // valid value equal to the value before (e.g. the default)
          row.messages = iss.map((x) => `${x.kind}: ${x.msg} ${x.fix}`).concat(row.oracle.filter((o: string) => !iss.some((x) => o === `${x.msg} ${x.fix}`)).map((o: string) => `error: ${o}`));
          row.consistent = JSON.stringify(row.ui.slice().sort()) === JSON.stringify(row.oracle.slice().sort()) && row.runDisabled === row.oracle.length > 0;
          row.fast = row.ms < 2000;
          row.matches = row.category === row.expected;
          // an issue of this box is shown next to it (warnings included); entered value kept in the box
          row.nextTo = !['error', 'computational limit', 'warning'].includes(row.category) || row.adjacent.length > 0;
          row.kept = cls === 'blank' || cls === 'invalid text' ? true : +row.shownWhileTyping === +v;
          // never silently reduced: a number entered is stored as entered (SI here), whatever its category
          const EQF: Record<string, string> = { eX0: 'x', eY0: 'y', eL0: 'lx', eW0: 'ly', eH0: 'h', eK0: 'kW', eT0: 'dT' };
          const got = s.key === 'equip' ? row.stored?.[EQF[id]] : row.stored;
          row.asEntered = cls === 'blank' || cls === 'invalid text' ? true : got === +v;
          row.kept = row.kept && row.asEntered;
          row.pass = row.consistent && row.fast && row.matches && row.nextTo && row.kept;
          row.errs = errs.splice(0);
        } catch (e) {
          row.pass = false; row.category = `page failed: ${String((e as Error).message).split('\n')[0].slice(0, 200)}`; row.errs = errs.splice(0);
          await page.close().catch(() => {});
          rows.push(row); report.boundaries = rows; writeReport(); break;
        }
        rows.push(row); report.boundaries = rows; writeReport();
        // back to the state before this value (an error or a stored value would change the next case)
        if (s.key === 'equip' || s.key === 'rackKW') { await setup(s.cfg); continue; }
        await page.fill(sel, '').catch(() => {});
        if (!s.optional) { const b0 = base0[s.key] ?? ({ servers: 10, customMax: 27 } as Record<string, number>)[s.key]; if (b0 != null) await page.fill(sel, String(b0)).catch(() => {}); }
        await page.locator(sel).blur().catch(() => {});
      }
    }
    report.boundaries = rows; writeReport();
    const bad = (k: string) => rows.filter((r) => !r[k]).map((r) => `${r.id} ${r.cls} (${r.entered}): expected ${r.expected}, got ${r.category}${r.ms != null ? `, ${r.ms} ms` : ''}${r.adjacent ? ` · next to input: ${r.adjacent.length}` : ''}`);
    expect(bad('consistent')).toEqual([]);
    expect(bad('fast')).toEqual([]);
    expect(bad('matches')).toEqual([]);
    expect(bad('nextTo')).toEqual([]);
    expect(bad('kept')).toEqual([]);
    expect(rows.filter((r) => r.errs?.length).map((r) => `${r.id} ${r.cls}: ${r.errs.join(' | ')}`)).toEqual([]);
    await ctx.close();
  }, 1_800_000);

  it('validation in the interface: extreme project import, run not started over the limit, Level 2 margins, plenum information, I-P boundaries', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(), errs = watch(page), out: any = {};
    await ready(page);
    await page.click('.ws-lv button:has-text("Advanced")'); await openAll(page);
    const P = await saveProject(page);
    // 1. a project with extreme inputs opens without freezing: errors listed, Run disabled, values kept as saved
    const X = JSON.parse(JSON.stringify(P));
    X.scenarios[0].inp = { ...X.scenarios[0].inp, H: 10000, rows: 10000, servers: 1e9, unitsRun: 1e6, equip: Array.from({ length: 100000 }, (_, n) => ({ kind: 'PDU', x: 1, y: 0.4 + n * 1e-4, lx: 0.8, ly: 0.6, h: 2, kW: 5 })) };
    X.scenarios.push({ ...X.scenarios[0], id: 2, name: 'Tall', inp: { ...P.scenarios[0].inp, H: 10000 } });
    const t0 = Date.now(); await openProject(page, X, 'extreme.json');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(1))));
    out.importMs = Date.now() - t0;   // includes the 1.5 s wait of openProject
    await openAll(page);
    out.importErrors = await uiErrors(page);
    out.importRunDisabled = await page.isDisabled('.ws-tb button.ws-run');
    out.importBoxes = { H: await page.inputValue('#aH'), rows: await page.inputValue('#aRows'), equipList: await page.textContent('#aEq') };
    const t1 = Date.now(); await page.click('.ws-lv button:has-text("Basic")'); await page.click('.ws-lv button:has-text("Advanced")'); out.clickMs = Date.now() - t1;
    expect(out.importMs).toBeLessThan(4000); expect(out.clickMs).toBeLessThan(2000);
    expect(out.importRunDisabled).toBe(true);
    expect(out.importErrors.join(' ')).toMatch(/10,000 rows exceed/); expect(out.importErrors.join(' ')).toMatch(/100,000 heat sources exceed/);
    expect(out.importBoxes.H).toBe('10000'); expect(out.importBoxes.rows).toBe('10000');
    // 2. a run over the limit on one grid: not started, with the reason (Fine grid check of a large hall)
    await openProject(page, P, 'base.json'); await openAll(page);
    for (const [id, v] of [['aRows', '30'], ['aRpr', '40'], ['aUr', '12'], ['aCa', '3'], ['aHa', '3']]) { await page.fill(`#${id}`, v); await page.locator(`#${id}`).blur(); }
    expect(await page.isDisabled('.ws-tb button.ws-run')).toBe(false);
    out.gridMenu = await page.$$eval('#aGrid option', (l) => l.map((o) => o.textContent));
    await menu(page, 'Analysis'); await page.click('.ws-pop button:has-text("Grid sensitivity")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Not started', null, { timeout: 10_000 });
    out.notStarted = await page.textContent('.ws-status');
    expect(out.notStarted).toMatch(/Fine: The Fine grid would need 1\.9\d million cells/);
    out.gridMenuFine = await page.$$eval('#aGrid option', (l) => l.map((o) => o.textContent));
    expect(out.gridMenuFine.join(' ')).toMatch(/Fine · 0\.2 m · over the browser limit/);
    // 3. Level 2 margin out of range: message next to it, Run blocked (no silent default)
    await openProject(page, P, 'base.json');
    await pickLevel(page, 2); await openAll(page);
    await page.fill('#aMg-thermal', '50'); await page.locator('#aMg-thermal').blur();
    out.margin = await page.$$eval('.af-iss[data-for~="aMg-thermal"]', (l) => l.map((x) => x.textContent));
    out.marginRun = await page.isDisabled('.ws-tb button.ws-run');
    expect(out.margin.join(' ')).toMatch(/Thermal margin must be 0–10 K/); expect(out.marginRun).toBe(true);
    await page.fill('#aMg-thermal', ''); await page.locator('#aMg-thermal').blur();
    expect(await page.isDisabled('.ws-tb button.ws-run')).toBe(false);
    await pickLevel(page, 1);
    // 4. return plenum marked as information only
    await openAll(page);
    out.plenum = await page.$eval('.af-segr:has(.af-lt:text-is("Return plenum")) .af-auto', (e) => `${e.textContent} · ${e.getAttribute('title')}`).catch(() => null);
    expect(out.plenum).toMatch(/^info · Information only/);
    expect(await page.$eval('.af-segr:has(.af-lt:text-is("Return plenum")) .af-info', (e) => getComputedStyle(e).display)).not.toBe('none');
    // 5. I-P: the same boundaries, messages in I-P, entered value kept for correction
    await page.click('.ws-units button:has-text("I-P")'); await openAll(page);
    await page.fill('#aTs', '41'); out.ts41 = await page.$$eval('.af-iss[data-for~="aTs"]', (l) => l.length);
    await page.fill('#aTs', '40'); out.ts40 = await page.$$eval('.af-iss[data-for~="aTs"]', (l) => l.map((x) => x.textContent)); out.ts40box = await page.inputValue('#aTs');
    await page.fill('#aFc', '1.96'); out.fc = await page.$$eval('.af-iss[data-for~="aFc"]', (l) => l.map((x) => x.textContent)); out.fcInvalid = await page.$eval('#aFc', (e) => e.getAttribute('aria-invalid'));
    await page.fill('#aFc', '1.97'); out.fcOk = await page.$$eval('.af-iss[data-for~="aFc"]', (l) => l.length);
    expect(out.ts41).toBe(0); expect(out.ts40.join(' ')).toMatch(/41\.0 °F–113\.0 °F/); expect(out.ts40box).toBe('40');
    expect(out.fc.join(' ')).toMatch(/at least 2\.0 ft/); expect(out.fcInvalid).toBe('true'); expect(out.fcOk).toBe(0);
    out.errs = errs;
    report.validationUi = out; writeReport();
    expect(errs).toEqual([]);
    await ctx.close();
  }, 600_000);

  it('SI / I-P: converted values, exact round trip, I-P entry stored in SI, result not outdated by a unit switch', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(), errs = watch(page);
    await ready(page);
    await page.click('.ws-lv button:has-text("Advanced")'); await openAll(page);
    await seg(page, 'Pass criterion', 'Custom'); await page.click('.af-eqadd button:has-text("+ PDU")'); await openAll(page);
    for (const [id, v] of [['aH', '4.5'], ['aCa', '1.5'], ['aP', '12'], ['aDT', '14'], ['aQu', '11'], ['aTs', '22'], ['aAlt', '500'], ['aFb', '0.2'], ['aFt', '3.5'], ['aCmax', '30'], ['aTrho', '25'], ['aQm', '15'], ['eX0', '3'], ['eT0', '8']]) { await page.fill(`#${id}`, v); await page.locator(`#${id}`).blur(); }
    const before = (await saveProject(page)).scenarios[0].inp;
    const grab = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ws-cfg input[type=number]')].filter((e) => (e as HTMLElement).offsetParent && e.id && !e.id.startsWith('rk-'))
      .map((e) => [e.id, { v: (e as HTMLInputElement).value, u: (e.closest('.af-r')?.querySelector('.af-u')?.textContent ?? '').trim() }])));
    const si = await grab();
    await page.click('.ws-units button:has-text("I-P")'); await page.waitForTimeout(200);
    const ip = await grab();
    const KEY: Record<string, (i: any) => number | null | undefined> = Object.fromEntries(Object.entries(S).filter(([, s]) => s.key !== 'equip' && s.key !== 'rackKW').map(([id, s]) => [id, (i: any) => i[s.key]]));
    KEY.eX0 = (i) => i.equip[0].x; KEY.eY0 = (i) => i.equip[0].y; KEY.eL0 = (i) => i.equip[0].lx; KEY.eW0 = (i) => i.equip[0].ly; KEY.eH0 = (i) => i.equip[0].h; KEY.eT0 = (i) => i.equip[0].dT ?? 10; KEY.eK0 = (i) => i.equip[0].kW;
    const CONV: Record<string, [string, (x: number) => number]> = { m: ['ft', (x) => x / 0.3048], 'm³/s': ['cfm', (x) => x * 2118.88], '°C': ['°F', (x) => x * 1.8 + 32], K: ['°F', (x) => x * 1.8], kW: ['kW', (x) => x], '%': ['%', (x) => x], '×': ['×', (x) => x] };
    const conv: any[] = [];
    for (const [id, a] of Object.entries(si)) {
      const b = ip[id], c = CONV[a.u], get = KEY[id]; if (!b || !c || !get) continue;
      const ro = await page.$eval('#' + id, (e) => (e as HTMLInputElement).readOnly); const x = ro ? (a.u === 'm' ? +a.v : NaN) : get(before); if (!ro && (x == null || a.v === '')) { conv.push({ id, si: a.v, ip: b.v, expected: '(blank)', ok: b.v === '' }); continue; }
      const dec = (b.v.split('.')[1] ?? '').length, want = c[1](+x), ok = b.u === c[0] && Math.abs(+b.v - want) <= 0.51 * 10 ** -dec + 1e-9;
      conv.push({ id, si: `${a.v} ${a.u}`, ip: `${b.v} ${b.u}`, expected: `${want.toFixed(dec)} ${c[0]}`, ok });
    }
    await page.click('.ws-units button:has-text("SI")'); await page.waitForTimeout(200);
    const si2 = await grab(), after = (await saveProject(page)).scenarios[0].inp;
    const roundBoxes = Object.keys(si).filter((k) => si[k].v !== si2[k]?.v);
    await page.click('.ws-units button:has-text("I-P")');
    await page.fill('#aH', '15'); await page.locator('#aH').blur(); await page.fill('#aTs', '72'); await page.locator('#aTs').blur(); await page.fill('#aQu', '20000'); await page.locator('#aQu').blur();
    const ipIn = (await saveProject(page)).scenarios[0].inp;
    await page.click('.ws-units button:has-text("SI")');
    await page.click('.ws-cfgf button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    const resSI = await page.textContent('.ws-res'); await page.click('.ws-units button:has-text("I-P")'); const resIP = await page.textContent('.ws-res');
    const outdIP = await page.isVisible('.ws-res .ws-outd'); await page.click('.ws-units button:has-text("SI")');
    const resSI2 = await page.textContent('.ws-res');
    report.units = { conv, roundBoxes, sameInputs: JSON.stringify(before) === JSON.stringify(after), ipIn: { H: ipIn.H, tSup: ipIn.tSup, qUnit: ipIn.qUnit }, outdIP }; writeReport();
    expect(conv.length).toBeGreaterThan(12);
    expect(conv.filter((c) => !c.ok)).toEqual([]);
    expect(roundBoxes).toEqual([]);
    expect(after).toEqual(before);
    expect(ipIn.H).toBeCloseTo(4.572, 6); expect(ipIn.tSup).toBeCloseTo(22.2222, 3); expect(ipIn.qUnit).toBeCloseTo(20000 / 2118.88, 4);
    expect(resSI).toMatch(/°C/); expect(resIP).toMatch(/°F/); expect(resIP).not.toMatch(/\d °C/); expect(outdIP).toBe(false); expect(resSI2).toBe(resSI);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 300_000);

  it('findings agree: Level 1 status and analysis record; Level 1 and Level 2 statuses in the interface, PDF and Excel', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(), errs = watch(page);
    await ready(page);
    await page.click('.ws-cfgf button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    const rowsOf = async (f: string) => {
      const z = await JSZip.loadAsync(fs.readFileSync(f)); const out: string[][] = [];
      for (const n of Object.keys(z.files).filter((n) => /worksheets\/sheet\d+\.xml$/.test(n)).sort()) {
        const x = await z.files[n].async('string');
        for (const r of x.match(/<row[\s\S]*?<\/row>/g) ?? []) out.push((r.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []).map((c) => (c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? c.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')));
      }
      return out;
    };
    const ui1 = async () => ({ overall: (await page.textContent('.ws-res .ws-engv .ws-st'))!.trim(),
      rows: await page.$$eval('.ws-res table.ws-asmt tbody tr', (r) => r.map((x) => [x.querySelector('th')!.textContent!.trim(), x.querySelector('td.ws-st')!.textContent!.trim()])) });
    const ui2 = async () => ({ overall: (await page.textContent('.ws-res .ws-engv .ws-st'))!.trim(),
      items: await page.$$eval('.ws-res table.ws-eng2 tbody tr', (r) => r.map((x) => [x.querySelector('th')!.childNodes[0].textContent!.trim(), x.querySelector('td')!.textContent!.trim()])) });
    const record = async () => { if (!(await page.isVisible('.ws-rect'))) await page.click('.ws-rech'); const r = await page.$$eval('.ws-rect tr', (t) => t.map((x) => x.querySelector('td')!.textContent!.trim())); await page.click('.ws-rech'); return r; };
    const cases: any[] = [];
    const check = async (name: string) => {
      const c: any = { name };
      await pickLevel(page, 1);
      c.l1 = await ui1(); c.rec = await record();
      const x1 = await rowsOf(await dl(page, async () => { await menu(page, 'Export'); await page.click('.ws-pop button#xport'); }));
      c.xl1 = x1.find((r) => r[0] === 'Screening status (Level 1)')?.[1];
      const p1 = await report_(page, '.ws-pop button#xpdf', 'Summary of findings');
      c.pdf1 = p1.match(/screening (PASS|CHECK|FAIL|INCONCLUSIVE|NOT ASSESSED)/)?.[1];
      await pickLevel(page, 2);
      c.l2 = await ui2();
      const x2 = await rowsOf(await dl(page, async () => { await menu(page, 'Export'); await page.click('.ws-pop button#xport'); }));
      const h = x2.findIndex((r) => /^Engineering assessment \(Level 2\): /.test(r[0] ?? ''));
      c.xl2 = { overall: x2[h]?.[0].replace(/^.*: /, ''), items: x2.slice(h + 2, h + 2 + c.l2.items.length).map((r) => [r[0], r[1]]) };
      const p2 = await report_(page, '.ws-pop button#xpdf', 'Engineering assessment (Level 2)');
      c.pdf2 = { overall: p2.match(/Engineering assessment \(Level 2\): ([A-Z ]+?)\s*\n/)?.[1].trim(), items: c.l2.items.map(([l]: string[]) => [l, p2.split('\n').find((ln) => ln.startsWith(l + '\t'))?.split('\t')[1]?.trim()]) };
      c.ok = c.rec[0] === c.l1.overall && c.xl1 === c.l1.overall && c.pdf1 === c.l1.overall
        && c.xl2.overall === c.l2.overall && c.pdf2.overall === c.l2.overall
        && JSON.stringify(c.xl2.items) === JSON.stringify(c.l2.items) && JSON.stringify(c.pdf2.items) === JSON.stringify(c.l2.items)
        && c.rec[1] === c.l2.overall;
      cases.push(c);
    };
    await check('Worked example');
    const P = await saveProject(page);
    P.scenarios = [{ id: 1, name: 'Two FWU failed, 13 kW', type: 'failure', inp: { ...P.scenarios[0].inp, unitsOff: [0, 1], pRackKW: 13 } }];
    P.settings = { ...P.settings, level: 1, grid: 'quick', gridChosen: true, active: 1, compare: [] }; P.results = []; P.exports = [];
    await openProject(page, P, 'fail.json');
    await runTo(page);
    await check('Two FWU failed, 13 kW');
    report.findings = cases; writeReport();
    for (const c of cases) expect(c, c.name).toMatchObject({ ok: true });
    expect(cases[1].l2.items.some(([, s]: string[]) => s !== 'PASS')).toBe(true);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 600_000);

  it('visualization: each view draws its own picture; quantity, contour lines, zoom, fit, pan, slice, 3D', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(), errs = watch(page);
    await ready(page);
    await page.click('.ws-cfgf button:has-text("Reset to the worked example")');
    await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    const pic = async () => { await page.mouse.move(2, 2); await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); await page.waitForTimeout(300); const b = await page.locator('.ws-vp .ws-canvas canvas').first().screenshot(); return crypto.createHash('sha1').update(b).digest('hex').slice(0, 12); };
    const colours = () => page.evaluate(() => { const c = [...document.querySelectorAll('.ws-vp canvas')].find((x) => (x as HTMLCanvasElement).width > 100) as HTMLCanvasElement | undefined; const g = c?.getContext('2d'); if (!c || !g) return -1;
      const d = g.getImageData(0, 0, c.width, c.height).data, s = new Set<number>(); for (let i = 0; i < d.length; i += 4 * 13) s.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); return s.size; });
    const rows: any[] = [];
    const views: Record<string, any> = {};
    for (const v of ['Plan', 'Section', 'Elevation', '3D']) { await page.click(`.ws-vtabs button:has-text("${v}")`); views[v] = { h: await pic(), colours: await colours() }; }
    rows.push({ control: 'View tabs Plan / Section / Elevation / 3D', expected: 'four different pictures, each with a colour field', ok: new Set(Object.values(views).map((x) => x.h)).size === 4 && Object.values(views).every((x) => x.colours === -1 || x.colours > 20), detail: views });
    await page.click('.ws-vtabs button:has-text("Plan")'); const p0 = await pic();
    const o = await page.$$eval('select.ws-sel option', (x) => x.map((y) => (y as HTMLOptionElement).value));
    const q: Record<string, string> = {}; for (const v of o) { await page.selectOption('select.ws-sel', v); q[v] = await pic(); }
    await page.selectOption('select.ws-sel', o[0]);
    rows.push({ control: 'Quantity shown (each option)', expected: 'a different picture for each quantity', ok: new Set(Object.values(q)).size === o.length, detail: q });
    await page.click('.ws-vtb .ws-mb:has-text("Display")');
    const cl = page.locator('.ws-disp label:has-text("Contour lines") input');
    await cl.click(); await page.keyboard.press('Escape'); const p1 = await pic();
    await page.click('.ws-vtb .ws-mb:has-text("Display")'); await cl.click(); await page.keyboard.press('Escape'); const p2 = await pic();
    rows.push({ control: 'Contour lines on / off', expected: 'picture changes, and returns when switched back', ok: p1 !== p0 && p2 === p0, detail: { p0, p1, p2 } });
    await page.click('.ws-nav button[aria-label="Zoom in"]'); const z1 = await pic();
    await page.click('.ws-nav button[aria-label="Zoom out"]'); const z0 = await pic();
    await page.click('.ws-nav button[aria-label="Zoom in"]'); await page.click('.ws-nav button[aria-label="Zoom in"]'); await page.click('.ws-nav button[aria-label="Fit to view"]'); const zf = await pic();
    rows.push({ control: 'Zoom in / Zoom out / Fit to view (reset)', expected: 'zoomed picture; zoom out and Fit return to the original', ok: z1 !== p0 && z0 === p0 && zf === p0, detail: { z1, z0, zf } });
    await page.click('.ws-nav button[aria-label="Zoom in"]');
    await page.click('.ws-nav button[aria-label="Pan"]'); const box = (await page.locator('.ws-vp .ws-canvas canvas').first().boundingBox())!;
    const zp = await pic(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, { steps: 6 }); await page.mouse.up();
    const pp = await pic(); await page.click('.ws-nav button[aria-label="Pan"]'); await page.click('.ws-nav button[aria-label="Fit to view"]'); const pf = await pic();
    rows.push({ control: 'Pan (drag) and Fit to view', expected: 'drag moves the picture; Fit returns to the original', ok: pp !== zp && pf === p0, detail: { zp, pp, pf } });
    await page.click('.ws-vtb .ws-vm .ws-mb >> nth=0'); await page.fill('.ws-slice input[type=range]', '0.5'); await page.keyboard.press('Escape'); const s1 = await pic();
    await page.click('.ws-vtb .ws-vm .ws-mb >> nth=0'); await page.fill('.ws-slice input[type=range]', '2'); await page.keyboard.press('Escape'); const s2 = await pic();
    rows.push({ control: 'Slice position', expected: 'a different cut height gives a different picture', ok: s1 !== s2, detail: { s1, s2 } });
    await page.click('.ws-vtabs button:has-text("3D")'); await page.waitForTimeout(500);
    const has3d = !!(await page.$('.ws-vp canvas[aria-label^="3D view"]'));
    const a3 = await pic(); const b3 = (await page.locator('.ws-vp canvas[aria-label^="3D view"]').first().boundingBox())!;
    await page.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2); await page.mouse.down(); await page.mouse.move(b3.x + b3.width / 2 + 120, b3.y + b3.height / 2, { steps: 8 }); await page.mouse.up(); const r3 = await pic();
    rows.push({ control: '3D view draws; drag rotates', expected: '3D picture; dragging rotates it', ok: has3d && a3 !== r3, detail: { has3d, a3, r3 } });
    report.visual = rows; writeReport();
    expect(rows.filter((r) => !r.ok).map((r) => `${r.control}: ${JSON.stringify(r.detail)}`)).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 300_000);

  it('complete runs: Stop keeps a partial result; compare containment, unit failure worst case and maximum rack density run to the end', async () => {
    const ctx = await context(1440, 900), page = await ctx.newPage(), errs = watch(page);
    await ready(page);
    const idle = (ms: number) => page.waitForSelector('.ws-tb button.ws-run:not([disabled])', { timeout: ms });
    const rows: any[] = [];
    // regression: Reset after a cancelled analysis on the worked example inputs shows the worked example, not "Cancelled"
    await page.click('.ws-cfgf button:has-text("Reset to the worked example")'); await page.waitForFunction(() => document.querySelector('.ws-status b')?.textContent === 'Worked example', null, { timeout: 30_000 });
    await menu(page, 'Analysis'); await page.click('.ws-pop button:has-text("Compare containment")'); await page.waitForSelector('.ws-tb .ws-stop', { timeout: 20_000 }); await page.click('.ws-tb .ws-cancel'); await idle(30_000);
    const sc = await page.textContent('.ws-status b'); await page.click('.ws-cfgf button:has-text("Reset to the worked example")'); await page.waitForTimeout(800); const sr = await page.textContent('.ws-status b');
    rows.push({ control: 'Cancel an analysis, then Reset to the worked example', expected: 'status Worked example (not Cancelled)', ok: sc === 'Cancelled' && sr === 'Worked example', detail: `${sc} → ${sr}` });
    await page.click('.ws-tb button.ws-run'); await page.waitForSelector('.ws-tb .ws-stop', { timeout: 20_000 }); await page.waitForTimeout(2500); await page.click('.ws-tb .ws-stop'); await idle(30_000);
    const st = await page.textContent('.ws-status b'); rows.push({ control: 'Run then Stop', expected: 'result so far kept, not labelled converged', ok: st !== 'Worked example' && st !== 'Converged', detail: st });
    await page.click('.ws-cfgf button:has-text("Reset to the worked example")');
    let t = Date.now(); await menu(page, 'Analysis'); await page.click('.ws-pop button:has-text("Compare containment")'); await page.waitForSelector('.ws-tb .ws-stop', { timeout: 20_000 }); await idle(900_000);
    if (!(await page.isVisible('.ws-an'))) { await menu(page, 'Analysis'); await page.click('.ws-pop button:has-text("Show analysis results")'); }
    const an = (await page.textContent('.ws-an')) ?? ''; rows.push({ control: 'Compare containment (to the end)', expected: 'none / cold / hot compared with temperatures', ok: /none|no containment/i.test(an) && /cold/i.test(an) && /hot/i.test(an) && /°C/.test(an), s: Math.round((Date.now() - t) / 1000), detail: an.slice(0, 300) });
    t = Date.now(); await menu(page, 'Analysis'); await page.click('.ws-pop button:has-text("Unit failure analysis")'); await page.waitForSelector('.af-scx');
    await page.click('.af-scx button:has-text("Find worst case")'); await page.waitForSelector('.ws-tb .ws-stop', { timeout: 20_000 }); await idle(900_000);
    if (!(await page.isVisible('.af-scx'))) await menu(page, 'Scenario');
    const wc = await page.$$eval('.af-scx table tbody tr', (r) => r.map((x) => x.textContent)); const hl = await page.$$eval('.af-scx table tbody tr.hl', (r) => r.length);
    rows.push({ control: 'Unit failure analysis › Find worst case (to the end)', expected: 'one run per running unit; worst one highlighted', ok: wc.length >= 3 && hl === 1, s: Math.round((Date.now() - t) / 1000), detail: wc }); await page.keyboard.press('Escape');
    t = Date.now(); await menu(page, 'Analysis'); await page.click('.ws-pop button:has-text("Maximum rack density")'); await page.waitForSelector('.af-scx #aDsR');
    await page.click('.af-scx button:has-text("Search max density")'); await page.waitForSelector('.ws-tb .ws-stop', { timeout: 20_000 }); await idle(1_200_000);
    if (!(await page.isVisible('.af-scx'))) await menu(page, 'Scenario');
    const ds = (await page.textContent('.af-scx .af-check')) ?? ''; const hist = await page.$$eval('.af-scx table tbody tr', (r) => r.length);
    rows.push({ control: 'Maximum rack density › Search (to the end)', expected: 'search ends with a maximum load and its run history', ok: /max [\d.]+ kW|passes up to|fails even/.test(ds) && hist >= 2, s: Math.round((Date.now() - t) / 1000), detail: `${ds} · ${hist} runs` }); await page.keyboard.press('Escape');
    report.runs = rows; writeReport();
    expect(rows.filter((r) => !r.ok).map((r) => `${r.control}: ${JSON.stringify(r.detail)}`)).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 3_000_000);

  it('phone: tabs, application menu items, units, tooltips, inputs, run and stop, export sheet, viewport controls', async () => {
    const ctx = await context(390, 844, true), page = await ctx.newPage(), errs = watch(page);
    page.setDefaultTimeout(15_000);
    await page.goto(base + URL_, { waitUntil: 'load' }); await page.waitForSelector('button.m-run:not([disabled])', { timeout: 60_000 });
    const rows: any[] = [];
    const closeSheet = async () => { const c = page.locator('.m-sheet button[aria-label="Close"]'); if (await c.count()) await c.first().click().catch(() => {}); };
    const step = async (control: string, effect: string, fn: () => Promise<unknown>) => {
      try { await fn(); rows.push({ control, effect, ok: true }); } catch (e) { rows.push({ control, effect, ok: false, err: String((e as Error).message).split('\n').filter((l, i) => i === 0 || /intercepts|not visible|outside of the viewport/.test(l)).slice(0, 3).join(' // ').slice(0, 400) }); if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, control.replace(/[^a-z]+/gi, '-') + '.png') }).catch(() => {}); await closeSheet(); }
    };
    const tab = (t: string) => page.click(`.m-nav button:has-text("${t}")`);
    const app = async (t: string) => { await page.click('button[aria-label="Application menu"]:visible'); await page.click(`.m-sheet :is(button,a,label):has-text("${t}")`); };
    const down = async (fn: () => Promise<unknown>) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), fn()]); return d.suggestedFilename(); };
    const runIdle = () => page.waitForFunction(() => document.querySelector('button.m-run')?.textContent === 'Run', null, { timeout: 30_000 });
    const runBusy = () => page.waitForFunction(() => /Stop|Cancel/.test(document.querySelector('button.m-run')?.textContent ?? '') || !!document.querySelector('button.ws-stop, button.ws-cancel'), null, { timeout: 20_000 });
    const worked = () => page.waitForFunction(() => document.querySelector('.m-stb')?.textContent?.includes('Worked example'), null, { timeout: 30_000 });
    await step('Tab Setup', 'inputs shown', async () => { await tab('Setup'); await page.waitForSelector('#aRows', { state: 'visible' }); });
    await step('Tab View', 'visualization shown', async () => { await tab('View'); await page.waitForSelector('.m-canvas canvas', { state: 'visible' }); });
    await step('Tab Results', 'results shown', async () => { await tab('Results'); await page.waitForSelector('.ws-res .ws-engv', { state: 'visible' }); });
    await tab('Setup');
    await step('Units SI / I-P', 'ft in I-P; SI restores the same value', async () => { const a = await page.inputValue('#aH'); await page.click('button:text-is("I-P")'); const ip = await page.inputValue('#aH'); await page.click('button:text-is("SI")'); expect(Math.abs(+ip - 4 / 0.3048)).toBeLessThan(0.06); expect(await page.inputValue('#aH')).toBe(a); });
    await step('Tooltip ⓘ (Height)', 'tap shows the text on screen', async () => {
      await page.locator('label[for="aH"] .af-tip button').tap(); const ok = await page.$eval('label[for="aH"] .af-tipb', (t) => { const r = t.getBoundingClientRect(); return r.width > 100 && r.height > 15 && r.left >= 0 && r.right <= innerWidth + 1; }); expect(ok).toBe(true); await page.mouse.click(5, 300); });
    await step('Input Height: zero / blank / valid', 'zero → error, Run disabled; blank → not stored, box restored; valid → stored', async () => {
      await page.fill('#aH', '0'); await page.locator('#aH').blur(); await page.waitForSelector('.ws-errs li'); expect(await page.isDisabled('button.m-run')).toBe(true);
      await page.fill('#aH', ''); await page.locator('#aH').blur(); expect(await page.inputValue('#aH')).toBe('0');
      await page.fill('#aH', '4.2'); await page.locator('#aH').blur(); expect(await page.$('.ws-errs li')).toBeNull(); expect(await page.isDisabled('button.m-run')).toBe(false); });
    await step('Input Rows: 31 / 2.5 / 4', '31 → limit; 2.5 kept with an error (whole number); 4 → no error', async () => {
      await page.fill('#aRows', '31'); await page.locator('#aRows').blur(); await page.waitForSelector('.ws-errs li:has-text("Rows")');
      await page.fill('#aRows', '2.5'); await page.locator('#aRows').blur(); expect(await page.inputValue('#aRows')).toBe('2.5'); await page.waitForSelector('.ws-errs li:has-text("whole number")'); expect(await page.isDisabled('button.m-run')).toBe(true);
      await page.fill('#aRows', '4'); await page.locator('#aRows').blur(); expect(await page.$('.ws-errs li')).toBeNull(); });
    await step('Segmented options (Containment None / Cold / Hot)', 'each option pressed in turn', async () => { await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { (d as HTMLDetailsElement).open = true; })); for (const o of ['None', 'Cold', 'Hot']) { const b = `.af-segr:has(.af-lt:text-is("Containment")) button:text-is("${o}"):visible`; await page.click(b); expect(await page.getAttribute(b, 'aria-pressed')).toBe('true'); } });
    await step('Input level Basic / Detailed / Advanced', 'more inputs at each level', async () => { const n: number[] = []; for (const l of ['Basic', 'Detailed', 'Advanced']) { await page.click(`.ws-lv button:text-is("${l}")`); n.push(await page.$$eval('input[type=number]', (x) => x.filter((e) => (e as HTMLElement).offsetParent).length)); } expect(n[0]).toBeLessThan(n[1]); expect(n[1]).toBeLessThanOrEqual(n[2]); await page.click('.ws-lv button:text-is("Basic")'); });
    await step('Reset to the worked example', 'inputs back to the worked example', async () => { await page.click('button:has-text("Reset to the worked example")'); await worked(); expect(await page.inputValue('#aH')).toBe('4'); });
    await step('Run / Stop', 'run starts; Stop ends it', async () => { await page.click('button.m-run'); await runBusy(); await page.waitForTimeout(1500); await page.click('button.m-run'); await runIdle(); });
    await step('Application menu › Load the worked example', 'worked example shown', async () => { await app('Load the worked example'); await worked(); });
    await step('Application menu › Keep the header in View', 'setting toggles', async () => { await page.click('button[aria-label="Application menu"]:visible'); const b = page.locator('.m-sheet button:has-text("Keep the header")'); const a = await b.getAttribute('aria-pressed'); await b.click(); await page.click('button[aria-label="Application menu"]:visible'); expect(await b.getAttribute('aria-pressed')).not.toBe(a); await b.click(); });
    await step('Application menu › Save project .json', 'downloads .json', async () => { expect(await down(() => app('Save project'))).toMatch(/\.json$/); });
    await step('Application menu › Save without result fields', 'downloads .json', async () => { expect(await down(() => app('Save without result fields'))).toMatch(/\.json$/); });
    await step('Application menu › Project information', 'details open and close', async () => { await app('Project information'); await page.waitForSelector('#rm-project'); await closeSheet(); await page.click('.ws-dlg button[aria-label="Close"]').catch(() => {}); expect(await page.isVisible('#rm-project')).toBe(false); });
    await step('Application menu › User guidance and questions', 'guidance opens and closes', async () => { await app('User guidance'); await page.waitForSelector('.m-sheet, .ws-dlg'); await closeSheet(); await page.click('.ws-dlg button[aria-label="Close"]').catch(() => {}); });
    await step('Application menu › Assumptions and limitations', 'assumptions shown', async () => { await app('Assumptions and limitations'); await page.waitForFunction(() => /Method/.test(document.body.innerText)); await closeSheet(); });
    await step('Application menu › Unit failure analysis', 'failure scenario panel', async () => { await app('Unit failure analysis'); await page.waitForSelector('.af-scx button:has-text("Find worst case")'); await closeSheet(); });
    await step('Application menu › Maximum rack density', 'density panel', async () => { await app('Maximum rack density'); await page.waitForSelector('.af-scx #aDsR'); await closeSheet(); });
    await step('Application menu › Compare containment / Cancel', 'runs start; Cancel ends them', async () => { await app('Load the worked example'); await worked(); await app('Compare containment'); await runBusy();
      const c = page.locator('button:has-text("Cancel"):visible'); if (await c.count()) await c.first().click(); else await page.click('button.m-run'); await runIdle(); });
    await step('Application menu › Grid sensitivity / Cancel', 'runs start; Cancel ends them', async () => { await app('Grid sensitivity'); await runBusy();
      const c = page.locator('button:has-text("Cancel"):visible'); if (await c.count()) await c.first().click(); else await page.click('button.m-run'); await runIdle(); });
    await step('Application menu › links (methodology, tools, home)', 'link targets exist in the built site', async () => { await page.click('button[aria-label="Application menu"]:visible'); const h = await page.$$eval('.m-sheet a[href]', (a) => a.map((x) => x.getAttribute('href')!)); expect(h.length).toBeGreaterThanOrEqual(3); for (const x of h.filter((y) => y.startsWith('/'))) expect(fs.existsSync(path.join(OUT, x, 'index.html')), x).toBe(true); await closeSheet(); });
    await step('Application menu › New project', 'one Base scenario', async () => { await app('New project'); await page.waitForTimeout(500); expect(await page.textContent('.m-tbs')).toContain('Base'); });
    await step('Application menu › Load the worked example (after New project)', 'worked example shown', async () => { await app('Load the worked example'); await worked(); });
    await step('Results › Export report sheet', 'lists PDF, Excel, STL, JSON, OpenFOAM; JSON, PDF and Excel work', async () => { await tab('Results'); await page.click('.ws-res .ws-expb'); await page.waitForSelector('.m-sheet');
      const t = (await page.textContent('.m-sheet')) ?? ''; for (const k of ['PDF', 'Excel', 'STL', 'JSON', 'OpenFOAM']) expect(t, k).toContain(k);
      expect(await down(() => page.click('.m-sheet button:has-text("Project"):has-text("JSON")'))).toMatch(/\.json$/);
      await page.click('.ws-res .ws-expb'); const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('.m-sheet button:has-text("Executive summary")')]); await pop.waitForFunction(() => document.body.innerText.includes('Summary of findings'), null, { timeout: 60_000 }); await pop.close();
      await page.click('.ws-res .ws-expb'); expect(await down(() => page.click('.m-sheet button:has-text("Excel")'))).toMatch(/\.xlsx$/); });
    await tab('View');
    const pic = async () => { await page.mouse.click(195, 70).catch(() => {}); await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); await page.waitForTimeout(300); return crypto.createHash('sha1').update(await page.locator('.m-canvas').screenshot()).digest('hex').slice(0, 12); };
    const seen = new Set<string>();
    for (const v of ['Section', 'Elevation', '3D', 'Plan']) await step(`View ${v}`, 'view selected and drawn (different picture)', async () => { await page.click(`button:text-is("${v}"):visible`); const h = await pic(); expect(seen.has(h)).toBe(false); seen.add(h); });
    await step('View: Zoom in / Fit to view', 'zoom changes the picture; Fit returns', async () => { const a = await pic(); await page.click('button[aria-label="Zoom in"]:visible'); const b = await pic(); await page.click('button[aria-label="Fit to view"]:visible'); const c = await pic(); expect(b).not.toBe(a); expect(c).toBe(a); });
    await step('View: Display settings', 'sheet opens; a setting toggles', async () => { await page.click('button[aria-label="Display settings"]'); const c = page.locator('.m-sheet input[type=checkbox]').first(); const a = await c.isChecked(); await c.click(); expect(await c.isChecked()).toBe(!a); await c.click(); await closeSheet(); });
    await step('View: Full-screen visualization', 'full screen with an Exit button; Exit returns to the tabs', async () => { const p2 = await ctx.newPage(); watch(p2); await p2.goto(base + URL_, { waitUntil: 'load' }); await p2.waitForSelector('button.m-run:not([disabled])', { timeout: 60_000 }); await p2.click('.m-nav button:has-text("View")'); await p2.click('button[aria-label="Full-screen visualization"]'); await p2.waitForSelector(`button[aria-label="Exit full screen"]:visible`); const top = await p2.evaluate(() => { const b = [...document.querySelectorAll('button[aria-label="Exit full screen"]')].find((e) => (e as HTMLElement).offsetParent) as HTMLElement; const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); const ok = r.right <= innerWidth && r.bottom <= innerHeight && r.width >= 44 && !!hit && b.contains(hit); b.click(); return ok; }); expect(top, 'Exit button on screen, topmost, 44 px').toBe(true); await p2.waitForSelector(`button[aria-label="Full-screen visualization"]:visible`); expect(await p2.evaluate(() => !!document.fullscreenElement)).toBe(false); await p2.close(); });
    report.phone = rows; writeReport();
    expect(rows.filter((r) => !r.ok).map((r) => `${r.control}: ${r.err}`)).toEqual([]);
    expect(errs).toEqual([]);
    await ctx.close();
  }, 900_000);

  it('no ⓘ button or label covers an input: the centre of every input is the input itself (desktop 1366 / 1440 / 1920, phone 360 / 390)', async () => {
    const bad: string[] = [];
    for (const [w, h, touch] of [[1366, 768, false], [1440, 900, false], [1920, 1080, false], [360, 760, true], [390, 844, true]] as Array<[number, number, boolean]>) {
      const ctx = await context(w, h, touch), page = await ctx.newPage(), errs = watch(page);
      await page.goto(base + URL_, { waitUntil: 'load' }); await page.waitForSelector('button.ws-run:not([disabled]), button.m-run:not([disabled])', { timeout: 60_000 });
      const lv = page.locator(".ws-lv button:has-text(\"Advanced\")").filter({ visible: true }); if (touch) await page.click(".m-nav button:has-text(\"Setup\")"); await lv.first().click();
      await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      for (const [g, o] of [['Airflow control', 'Match demand'], ['Pass criterion', 'Custom']]) await page.locator(`.ws-cfg .af-segr:has(.af-lt:text-is("${g}")) button:text-is("${o}")`).filter({ visible: true }).first().click();
      await page.locator('.af-eqadd button:has-text("+ PDU")').filter({ visible: true }).first().click();
      await page.evaluate(() => document.querySelectorAll('.ws-cfg details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      const ids = await page.$$eval('.ws-cfg input[type=number], .ws-cfg select', (l) => l.filter((e) => (e as HTMLElement).offsetParent && e.id && !e.id.startsWith('rk-')).map((e) => e.id));
      for (const id of ids) {
        await page.locator(`[id="${id}"]`).scrollIntoViewIfNeeded();
        const r = await page.evaluate((i) => { const e = document.getElementById(i)!, b = e.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          const tips = [...(e.closest('.af-r')?.querySelectorAll('.af-tip button') ?? [])].map((t) => t.getBoundingClientRect()).filter((t) => t.right > b.left + 0.5 && t.left < b.right - 0.5 && t.bottom > b.top + 0.5 && t.top < b.bottom - 0.5);
          return { centre: hit === e, tips: tips.length, hit: hit ? `${hit.tagName}.${hit.className}` : 'none' }; }, id);
        if (!r.centre || r.tips) bad.push(`${w}px ${id}: centre ${r.centre ? 'ok' : 'covered by ' + r.hit}${r.tips ? ', ⓘ overlaps' : ''}`);
      }
      expect(errs, `${w}px`).toEqual([]);
      await ctx.close();
    }
    report.overlap = bad; writeReport();
    expect(bad).toEqual([]);
  }, 300_000);
});
