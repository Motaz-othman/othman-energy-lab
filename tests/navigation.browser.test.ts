// Browser regression tests for the shared navigation: Tools directory tabs and type list, phone filter layout, the Tools menu
// (hover, click, keyboard, Escape) and search typed straight after opening. They drive real Chromium against the built
// site and test what is visible on screen, not only attributes.
//   npm run build && npx vitest run tests/navigation.browser.test.ts
// Needs a Chromium: CHROME_PATH, or any Playwright download (npx playwright-core install chromium). Skipped without
// one, or when out/ has not been built. NAV_BASE=https://www.oenergylab.com runs the same tests against a deployed site
// (analytics requests are answered locally, so no visits are recorded).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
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
const READY = !!CHROME && fs.existsSync(path.join(OUT, 'tools', 'index.html'));

let server: http.Server, base = '', browser: Browser;
const errors: string[] = [];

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

async function open(url: string, w = 1366, h = 900, opts: { touch?: boolean; slow?: number } = {}): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!opts.touch, isMobile: !!opts.touch });
  // no third-party traffic: fonts, analytics and tag manager answer empty; Vercel Analytics too (same origin on a deployed site)
  await ctx.route(url => !url.href.startsWith(base), r => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/\/_vercel\/(insights|speed-insights)\//, r => r.fulfill({ status: 204, body: '' }));
  if (opts.slow) await ctx.route(/\/shared\/js\/search\.js|\/search-index\.json/, async r => { await new Promise(s => setTimeout(s, opts.slow)); await r.continue(); });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${url}: ${e.message}`));
  await page.goto(base + url, { waitUntil: 'load' });
  return page;
}
const close = (p: Page) => p.context().close();

// ---------- 1. Tools directory filters ----------
describe.skipIf(!READY)('Tools directory filters', () => {
  // expected counts come from the published tools in the search index (today: All 8, Calculator 5, Simulation 2, Benchmark 1)
  const index = READY ? JSON.parse(fs.readFileSync(path.join(OUT, 'search-index.json'), 'utf8')) as { t: string; n: string; h: string }[] : [];
  const tools = index.filter(r => ['Calculator', 'Simulation', 'Benchmark'].includes(r.t));
  const expected: Record<string, number> = { All: tools.length };
  for (const t of ['Calculator', 'Simulation', 'Benchmark']) expected[t] = tools.filter(r => r.t === t).length;
  const inArea = (a: string, ty = '') => tools.filter(r => r.h.startsWith('/' + a + '/') && (!ty || r.t === ty)).length;

  // rows actually on screen, with their type and discipline
  const visibleRows = (p: Page) => p.$$eval('.res', els => els.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })
    .map(e => ({ type: (e as HTMLElement).dataset.type!, area: (e.closest('.disc') as HTMLElement).dataset.area! })));
  const visibleSections = (p: Page) => p.$$eval('.disc', els => els.filter(e => e.getBoundingClientRect().height > 0).map(e => (e as HTMLElement).dataset.area));
  const total = (p: Page) => p.locator('#total').textContent();

  it('expected counts match the published tools', () => {
    expect(expected).toEqual({ All: 8, Calculator: 5, Simulation: 2, Benchmark: 1 });
    expect(inArea('hvac') + inArea('data-centers')).toBe(8);
  });

  it('HVAC and Data Centers are both on the first screen at 1366 and 390 px', async () => {
    for (const [w, h] of [[1366, 900], [390, 844]]) {
      const p = await open('/tools/', w, h, { touch: w < 700 });
      const tops = await p.$$eval('.disc h2', hs => hs.map(x => ({ t: x.textContent!.trim(), y: x.getBoundingClientRect().top })));
      expect(tops.map(x => x.t)).toEqual(['HVAC', 'Data Centers']);
      for (const x of tops) expect(x.y, `${x.t} heading at ${w}`).toBeLessThan(h);
      await close(p);
    }
  }, 30_000);

  for (const [w, h] of [[1366, 900], [390, 844]]) {
    it(`each type shows only matching rows on screen (${w} px)`, async () => {
      const p = await open('/tools/', w, h, { touch: w < 700 });
      for (const ty of ['Calculator', 'Simulation', 'Benchmark', '']) {
        await p.selectOption('#kind', ty);
        const shown = await visibleRows(p), key = ty || 'All';
        expect(shown.length, `${key} visible rows`).toBe(expected[key]);
        if (ty) expect(shown.every(r => r.type === ty), `${ty}: only ${ty} rows`).toBe(true);
        expect(await total(p)).toBe(`${expected[key]} tool${expected[key] === 1 ? '' : 's'}`);
        expect(new URL(p.url()).searchParams.get('type')).toBe(ty || null);
        // a discipline with no matching tool disappears with its heading
        const sections = await visibleSections(p);
        for (const a of ['hvac', 'data-centers']) expect(sections.includes(a), `${key}: section ${a}`).toBe(inArea(a, ty) > 0);
      }
      await close(p);
    }, 60_000);

    it(`discipline tabs show only that discipline, combined with the type (${w} px)`, async () => {
      const p = await open('/tools/', w, h, { touch: w < 700 });
      const tab = (a: string) => p.locator(`.dtabs button[data-area="${a}"]`);
      for (const a of ['hvac', 'data-centers', '']) {
        if (w < 700) await tab(a).tap(); else await tab(a).click();
        const shown = await visibleRows(p);
        expect(shown.length, `${a || 'all'} rows`).toBe(a ? inArea(a) : expected.All);
        if (a) expect(shown.every(r => r.area === a)).toBe(true);
        expect(await tab(a).getAttribute('aria-pressed')).toBe('true');
        expect(await p.locator('.dtabs button[aria-pressed="true"]').count()).toBe(1);
        expect(new URL(p.url()).searchParams.get('area')).toBe(a || null);
      }
      // Data Centers + Calculators; then HVAC + Simulations has none: a message with a way back
      await tab('data-centers').click(); await p.selectOption('#kind', 'Calculator');
      expect((await visibleRows(p)).length).toBe(inArea('data-centers', 'Calculator'));
      await tab('hvac').click(); await p.selectOption('#kind', 'Simulation');
      expect((await visibleRows(p)).length).toBe(inArea('hvac', 'Simulation'));
      if (!inArea('hvac', 'Simulation')) {
        await expect.poll(() => p.locator('.none').isVisible()).toBe(true);
        expect(await p.locator('.none span').textContent()).toBe('No simulations in HVAC yet.');
        await p.locator('.none button').click();
        expect((await visibleRows(p)).length).toBe(inArea('hvac'));
        expect(await p.inputValue('#kind')).toBe('');
        expect(await p.evaluate(() => document.activeElement!.id)).toBe('kind');
      }
      await close(p);
    }, 60_000);
  }

  it('direct filtered links and page refresh show the filtered set', async () => {
    const cases: [string, number, string, string][] = [
      ['?type=Calculator', expected.Calculator, '', 'Calculator'], ['?type=Simulation', expected.Simulation, '', 'Simulation'], ['?type=Benchmark', expected.Benchmark, '', 'Benchmark'],
      ['?area=hvac', inArea('hvac'), 'hvac', ''], ['?area=data-centers&type=Calculator', inArea('data-centers', 'Calculator'), 'data-centers', 'Calculator'],
      ['?type=Nonsense&area=nowhere', expected.All, '', ''],
    ];
    for (const [w, h] of [[1366, 900], [390, 844]]) {
      for (const [q, n, a, ty] of cases) {
        const p = await open(`/tools/${q}`, w, h);
        expect((await visibleRows(p)).length, `${q} direct at ${w}`).toBe(n);
        await p.reload({ waitUntil: 'load' });
        expect((await visibleRows(p)).length, `${q} after reload at ${w}`).toBe(n);
        expect(await p.locator(`.dtabs button[data-area="${a}"]`).getAttribute('aria-pressed')).toBe('true');
        expect(await p.inputValue('#kind')).toBe(ty);
        await close(p);
      }
    }
  }, 120_000);

  it('tabs and the type list work from the keyboard', async () => {
    const p = await open('/tools/');
    await p.locator('.dtabs button[data-area=""]').focus();
    await p.keyboard.press('Tab');                                     // All disciplines → HVAC
    expect(await p.evaluate(() => (document.activeElement as HTMLElement).dataset.area)).toBe('hvac');
    await p.keyboard.press('Enter');
    expect((await visibleRows(p)).length).toBe(inArea('hvac'));
    await p.keyboard.press('Tab'); await p.keyboard.press('Space');    // Data Centers
    expect((await visibleRows(p)).length).toBe(inArea('data-centers'));
    await p.keyboard.press('Tab');                                     // the type list
    expect(await p.evaluate(() => document.activeElement!.id)).toBe('kind');
    await p.keyboard.press('ArrowDown');                               // Calculators
    await expect.poll(() => p.inputValue('#kind')).toBe('Calculator');
    expect((await visibleRows(p)).length).toBe(inArea('data-centers', 'Calculator'));
    await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Enter');   // All disciplines
    expect((await visibleRows(p)).length).toBe(expected.Calculator);
    await close(p);
  }, 30_000);

  it('every row links to its tool; the Guide link is separate and opens an article', async () => {
    const p = await open('/tools/');
    await p.waitForFunction(() => [...document.querySelectorAll('.res .thumb')].every(i => (i as HTMLImageElement).complete), null, { timeout: 10_000 });
    const rows = await p.$$eval('.res', els => els.map(e => ({ tool: e.querySelector('.resl')!.getAttribute('href'), guide: e.querySelector('.guide')?.getAttribute('href') || null, img: (e.querySelector('.thumb') as HTMLImageElement).complete && (e.querySelector('.thumb') as HTMLImageElement).naturalWidth > 0 })));
    expect(rows.map(r => r.tool).sort()).toEqual(tools.map(t => t.h).sort());
    for (const r of rows) { expect(r.img, `${r.tool} illustration loaded`).toBe(true); if (r.guide) expect(r.guide).toMatch(/^\/articles\/[^/]+\/$/); }
    await p.locator('.res .guide').first().click();
    await p.waitForURL(/\/articles\//);
    await close(p);
  }, 30_000);
});

// ---------- 2. Phone filter layout ----------
describe.skipIf(!READY)('Tools filters on phones', () => {
  for (const w of [360, 390, 430]) {
    it(`discipline tabs and type list fully visible without sideways scrolling at ${w} px`, async () => {
      const p = await open('/tools/', w, 800, { touch: true });
      const m = await p.evaluate(() => {
        const bs = [...document.querySelectorAll('.dtabs button, #kind')] as HTMLElement[];
        return { vw: document.documentElement.clientWidth, docScroll: document.documentElement.scrollWidth,
          controls: bs.map(b => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, h: r.height, fits: b.tagName === 'SELECT' || b.scrollWidth <= b.clientWidth, text: b.textContent!.trim().slice(0, 20) }; }) };
      });
      expect(m.controls).toHaveLength(4);
      for (const b of m.controls) {
        expect(b.l, `${b.text} left`).toBeGreaterThanOrEqual(0);
        expect(b.r, `${b.text} right`).toBeLessThanOrEqual(m.vw);
        expect(b.h, `${b.text} tap height`).toBeGreaterThanOrEqual(44);
        expect(b.fits, `${b.text} label not cut`).toBe(true);
      }
      expect(m.docScroll, 'page scrolls sideways').toBeLessThanOrEqual(m.vw);
      await close(p);
    }, 30_000);
  }
});

// ---------- 3. Tools menu ----------
describe.skipIf(!READY)('Tools menu', () => {
  // the panel is on screen exactly when aria-expanded says so
  const state = (p: Page) => p.evaluate(() => {
    const b = document.querySelector('.oel-ddb')!, panel = document.getElementById('oel-tools')!;
    return { visible: panel.getBoundingClientRect().height > 0 && getComputedStyle(panel).display !== 'none', expanded: b.getAttribute('aria-expanded') === 'true' };
  });
  const expectState = async (p: Page, open: boolean, step: string) => { expect(await state(p), step).toEqual({ visible: open, expanded: open }); };

  // a tool page with the site header (the Cooling Plant Selector and the Airflow Simulation have their own workspace header)
  for (const url of ['/articles/', '/data-centers/peak-shaving-tank/']) {
    it(`hover opens it, Escape closes it while still hovering, leaving closes it (${url})`, async () => {
      const p = await open(url);
      await expectState(p, false, 'start');
      await p.hover('.oel-ddb'); await p.waitForTimeout(50);
      await expectState(p, true, 'hover');
      await p.hover('#oel-tools a >> nth=0'); await p.waitForTimeout(250);  // move down into the panel: stays open
      await expectState(p, true, 'pointer in panel');
      await p.keyboard.press('Escape');
      await expectState(p, false, 'Escape while hovering');
      await p.mouse.move(700, 500); await p.waitForTimeout(250);
      await p.hover('.oel-ddb'); await p.waitForTimeout(50);
      await expectState(p, true, 'hover again after leaving');
      await p.mouse.move(700, 500); await p.waitForTimeout(300);
      await expectState(p, false, 'pointer left');
      await close(p);
    }, 30_000);
  }

  it('click opens and pins it; Escape closes and returns focus; outside click closes', async () => {
    const p = await open('/articles/');
    await p.click('.oel-ddb');                                   // hover + click: stays open
    await expectState(p, true, 'click');
    await p.mouse.move(700, 600); await p.waitForTimeout(300);
    await expectState(p, true, 'pinned after pointer leaves');
    await p.keyboard.press('Escape');
    await expectState(p, false, 'Escape');
    expect(await p.evaluate(() => document.activeElement!.classList.contains('oel-ddb'))).toBe(true);
    await p.click('.oel-ddb'); await expectState(p, true, 'reopen');
    await p.click('.oel-ddb'); await expectState(p, false, 'second click closes');
    await p.click('.oel-ddb'); await p.mouse.click(12, 520); await p.waitForTimeout(50);   // empty page margin, not a link
    expect(new URL(p.url()).pathname).toBe('/articles/');
    await expectState(p, false, 'outside click');
    await close(p);
  }, 30_000);

  it('keyboard: Enter opens, Tab reaches the tool links, Escape closes and returns focus', async () => {
    const p = await open('/learn/');
    await p.mouse.move(5, 880);
    await p.locator('.oel-head .oel-brand').focus();
    for (let i = 0; i < 8 && !(await p.evaluate(() => document.activeElement!.classList.contains('oel-ddb'))); i++) await p.keyboard.press('Tab');
    expect(await p.evaluate(() => document.activeElement!.classList.contains('oel-ddb'))).toBe(true);
    await p.keyboard.press('Enter'); await expectState(p, true, 'Enter');
    await p.keyboard.press('Tab');
    expect(await p.evaluate(() => !!document.activeElement!.closest('#oel-tools'))).toBe(true);
    await p.keyboard.press('Escape'); await expectState(p, false, 'Escape from a link');
    expect(await p.evaluate(() => document.activeElement!.classList.contains('oel-ddb'))).toBe(true);
    await p.keyboard.press('Space'); await expectState(p, true, 'Space');
    await p.keyboard.press('Space'); await expectState(p, false, 'Space again');
    await close(p);
  }, 30_000);

  it('phone menu: Tools expands by tap with matching aria-expanded; Escape closes everything', async () => {
    const p = await open('/articles/', 390, 844, { touch: true });
    await p.tap('.oel-menu');
    await p.tap('.oel-ddb'); await expectState(p, true, 'tap Tools');
    await p.tap('.oel-ddb'); await expectState(p, false, 'tap Tools again');
    await p.tap('.oel-ddb'); await p.keyboard.press('Escape');
    await expectState(p, false, 'Escape');
    expect(await p.locator('.oel-nav').isVisible()).toBe(false);
    await close(p);
  }, 30_000);
});

// ---------- 4. Search typed straight after opening ----------
describe.skipIf(!READY)('Search captures typing immediately', () => {
  const results = (p: Page) => p.$$eval('#oel-matches a', as => as.map(a => a.lastChild!.textContent));

  it('first use on a slow connection: text typed at once is kept and searched', async () => {
    const p = await open('/data-centers/peak-shaving-tank/', 1366, 900, { slow: 1500 });
    await p.click('.oel-search');
    await p.keyboard.type('duct', { delay: 20 });                // no waiting: the script and index are still loading
    expect(await p.inputValue('#oel-q')).toBe('duct');
    await expect.poll(() => results(p), { timeout: 8000 }).toContain('Duct sizing');
    expect(await p.inputValue('#oel-q')).toBe('duct');
    await p.keyboard.press('Escape');
    expect(await p.locator('#oel-search').isVisible()).toBe(false);
    expect(await p.evaluate(() => document.activeElement!.classList.contains('oel-search'))).toBe(true);
    await close(p);
  }, 30_000);

  it('closed before the search script has loaded: stays closed, focus back on the button', async () => {
    const p = await open('/data-centers/peak-shaving-tank/', 1366, 900, { slow: 1500 });
    await p.click('.oel-search');
    await p.keyboard.press('Escape');                            // straight away, while search.js is still loading
    await p.waitForTimeout(2500);                                // the script has arrived by now
    expect(await p.locator('#oel-search').isVisible()).toBe(false);
    expect(await p.evaluate(() => document.activeElement!.classList.contains('oel-search'))).toBe(true);
    await p.click('.oel-search');                                // opens normally afterwards
    await p.keyboard.type('duct');
    await expect.poll(() => results(p), { timeout: 8000 }).toContain('Duct sizing');
    await p.locator('#oel-close').click();
    expect(await p.locator('#oel-search').isVisible()).toBe(false);
    expect(await p.evaluate(() => document.activeElement!.classList.contains('oel-search'))).toBe(true);
    await close(p);
  }, 30_000);

  it('"/" key on a slow connection keeps every character', async () => {
    const p = await open('/articles/', 1366, 900, { slow: 1500 });
    await p.mouse.click(5, 880);
    await p.keyboard.press('/');
    await p.keyboard.type('tank');
    expect(await p.inputValue('#oel-q')).toBe('tank');
    await expect.poll(() => results(p), { timeout: 8000 }).toContain('Peak shaving tank');
    await close(p);
  }, 30_000);

  it('phone tap: the field has focus inside the tap, so the keyboard opens and typing lands', async () => {
    const p = await open('/learn/', 390, 844, { touch: true, slow: 1500 });
    await p.tap('.oel-search');
    expect(await p.evaluate(() => document.activeElement!.id)).toBe('oel-q');
    await p.keyboard.type('airflow');
    await expect.poll(() => results(p), { timeout: 8000 }).toContain('Data hall airflow');
    await close(p);
  }, 30_000);

  it('home page search button: same behaviour; reopening starts empty; Enter opens the first result', async () => {
    const p = await open('/', 1366, 900, { slow: 800 });
    await p.click('.oel-head .oel-search');
    await p.keyboard.type('duct');
    await expect.poll(() => results(p), { timeout: 8000 }).toContain('Duct sizing');
    await p.keyboard.press('Escape');
    await p.click('.oel-head .oel-search');
    expect(await p.inputValue('#oel-q')).toBe('');
    await p.keyboard.type('duct sizing'); await p.keyboard.press('Enter');
    await p.waitForURL(/\/hvac\/duct-sizing\//, { timeout: 10_000 });
    await close(p);
  }, 30_000);
});

describe.skipIf(!READY)('no script errors', () => {
  it('none of the pages above threw', () => { expect(errors).toEqual([]); });
});
