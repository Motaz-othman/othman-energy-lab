// SEO build checks (scripts/seo): a small synthetic site is written to a temp folder, then single faults are
// injected to confirm each one is caught at the right level (error = blocks the build, warning = reported only).
// The redirect rules are simulated with @vercel/routing-utils, as in the build check.
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-ignore plain ES modules
import { runChecks } from '../scripts/seo/check.mjs';
// @ts-ignore
import { expectedVercelJson, compile, follow } from '../scripts/seo/redirects.mjs';
// @ts-ignore
import { readPages, isIndexable } from '../scripts/seo/pages.mjs';
// @ts-ignore
import { sitemapXml, llmsTxt } from '../scripts/seo/generate.mjs';

const O = 'https://www.oenergylab.com';
const PAGES: Record<string, { title: string; h1: string; extra?: string; ld?: object[] }> = {
  '/': { title: 'Home · Othman Energy Lab', h1: 'Energy tools' },
  '/about/': { title: 'About · Othman Energy Lab', h1: 'About' },
  '/data-centers/cooling-plant/': { title: 'Cooling Plant Selector · Othman Energy Lab', h1: 'Cooling Plant Selector' },
  '/data-centers/ride-through-tank/': { title: 'Ride-Through Tank · Othman Energy Lab', h1: 'Ride-Through Tank' },
  '/hvac/duct-sizing/': { title: 'Duct Sizing Calculator · Othman Energy Lab', h1: 'Duct Sizing Calculator' },
};

let dir = '', out = '', vercelPath = '';
const fileFor = (u: string) => path.join(out, u, 'index.html');
function page(u: string, o: { title: string; h1: string; extra?: string; ld?: object[] }, desc = `Description of ${o.h1}, long enough to be a useful search snippet for this page.`) {
  const ld = [{ '@type': 'WebPage', url: O + u }, ...(o.ld || [])];
  return `<!DOCTYPE html><html lang="en"><head><title>${o.title}</title><meta name="description" content="${desc}">
<link rel="canonical" href="${O}${u}"><meta property="og:title" content="${o.title}"><meta property="og:description" content="${desc}">
<meta property="og:url" content="${O}${u}"><meta property="og:image" content="${O}/shared/img/og-image.png">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld })}</script></head>
<body><h1>${o.h1}</h1><nav>${Object.keys(PAGES).map((x) => `<a href="${x}">${x}</a>`).join(' ')}</nav>${o.extra || ''}<p>${'Static engineering text. '.repeat(80)}</p></body></html>`;
}
function writeSite() {
  for (const [u, o] of Object.entries(PAGES)) { fs.mkdirSync(path.join(out, u), { recursive: true }); fs.writeFileSync(fileFor(u), page(u, o)); }
  fs.mkdirSync(path.join(out, 'data-centers/cooling-plant/js'), { recursive: true });
  fs.writeFileSync(path.join(out, 'data-centers/cooling-plant/js/app.js'), '//');
  fs.mkdirSync(path.join(out, '_assets'), { recursive: true });
  fs.writeFileSync(path.join(out, '_assets/index.AbCd1234.js'), '//');
  fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${O}/sitemap.xml\n`);
  regenerate();
  fs.writeFileSync(vercelPath, JSON.stringify(expectedVercelJson({ outputDirectory: 'out' }), null, 2));
}
function regenerate() {
  const idx = readPages(out).filter(isIndexable);
  fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemapXml(idx, Object.fromEntries(idx.map((p: any) => [p.url, '2026-12-01']))));
  fs.writeFileSync(path.join(out, 'llms.txt'), llmsTxt(idx));
}
const check = () => runChecks(out, { vercelPath, siteJs: path.join(dir, 'none.js') });
const codes = (r: any) => new Set(r.errors.map((e: any) => e.code));
const edit = (u: string, f: (h: string) => string) => fs.writeFileSync(fileFor(u), f(fs.readFileSync(fileFor(u), 'utf8')));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-')); out = path.join(dir, 'out'); vercelPath = path.join(dir, 'vercel.json');
  writeSite();
});

describe('SEO checks: levels', () => {
  it('a consistent site passes with no errors', () => {
    const r = check();
    expect(r.errors).toEqual([]);
    expect(r.stats.indexable).toBe(5);
    expect(r.stats.redirectCaseFailures).toBe(0);
  });

  it('title and description length, extra h1 and optional fields are warnings, never errors', () => {
    edit('/about/', (h) => h.replace('<title>About · Othman Energy Lab</title>', `<title>${'Very long title '.repeat(8)}</title>`)
      .replace(/content="Description of About[^"]*"/, `content="${'x'.repeat(300)}"`).replace('<h1>About</h1>', '<h1>About</h1><h1>Second</h1>'));
    regenerate();
    const r = check();
    expect(r.errors).toEqual([]);
    const w = new Set(r.warnings.map((x: any) => x.code));
    for (const c of ['title-long', 'desc-length', 'h1-multiple']) expect(w.has(c)).toBe(true);
  });
});

describe('SEO checks: build-blocking errors', () => {
  it('missing or wrong canonical', () => {
    edit('/about/', (h) => h.replace(`<link rel="canonical" href="${O}/about/">`, ''));
    expect(codes(check()).has('canonical-missing')).toBe(true);
    edit('/about/', (h) => h.replace('<title>', `<link rel="canonical" href="${O}/about/index.html"><title>`));
    expect(codes(check()).has('canonical-mismatch')).toBe(true);
  });

  it('duplicate titles and missing descriptions', () => {
    edit('/about/', (h) => h.replace('About · Othman Energy Lab', 'Home · Othman Energy Lab'));
    edit('/hvac/duct-sizing/', (h) => h.replace(/<meta name="description"[^>]*>/, ''));
    const c = codes(check());
    expect(c.has('title-duplicate')).toBe(true);
    expect(c.has('desc-missing')).toBe(true);
  });

  it('invalid JSON-LD, invisible FAQ, ratings, wrong breadcrumb', () => {
    edit('/about/', (h) => h.replace('</head>', '<script type="application/ld+json">{"@type": </script></head>'));
    edit('/hvac/duct-sizing/', (h) => h.replace('</head>', `<script type="application/ld+json">${JSON.stringify({ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'A question that is not on the page?' }] })}</script></head>`));
    edit('/data-centers/cooling-plant/', (h) => h.replace('</head>', `<script type="application/ld+json">${JSON.stringify([{ '@type': 'WebApplication', url: O + '/data-centers/cooling-plant/', aggregateRating: { ratingValue: 5 } }, { '@type': 'BreadcrumbList', itemListElement: [{ position: 1, item: O + '/' }] }])}</script></head>`));
    const c = codes(check());
    for (const k of ['jsonld-invalid', 'faq-not-visible', 'jsonld-rating', 'jsonld-breadcrumb']) expect(c.has(k)).toBe(true);
  });

  it('a visible FAQ question passes', () => {
    edit('/hvac/duct-sizing/', (h) => h.replace('</head>', `<script type="application/ld+json">${JSON.stringify({ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'What velocity should I use?' }] })}</script></head>`).replace('</body>', '<h3>What velocity should I use?</h3></body>'));
    expect(codes(check()).has('faq-not-visible')).toBe(false);
  });

  it('non-canonical and broken internal links', () => {
    edit('/about/', (h) => h.replace('</body>', '<a href="../hvac/duct-sizing/index.html">x</a><a href="/hvac/duct-sizing">y</a><a href="/nowhere/">z</a></body>'));
    const r = check(), c = codes(r);
    expect(c.has('link-noncanonical')).toBe(true);
    expect(c.has('link-broken')).toBe(true);
    expect(r.errors.filter((e: any) => e.code === 'link-noncanonical').length).toBe(2);
  });

  it('links inside scripts are not mistaken for page links', () => {
    edit('/about/', (h) => h.replace('</body>', `<script>el.innerHTML='<a href="'+mailto(x)+'">x</a>'</script></body>`));
    expect(check().errors).toEqual([]);
  });

  it('sitemap.xml and llms.txt are checked against the pages, not trusted', () => {
    const sm = path.join(out, 'sitemap.xml');
    fs.writeFileSync(sm, fs.readFileSync(sm, 'utf8').replace(/\s*<url><loc>[^<]*\/about\/<\/loc>.*?<\/url>/, '').replace('</urlset>', `  <url><loc>${O}/old-page/</loc><lastmod>2026-12-01</lastmod></url>\n</urlset>`));
    const ll = path.join(out, 'llms.txt');
    fs.writeFileSync(ll, fs.readFileSync(ll, 'utf8').replace(/^- \[Duct Sizing Calculator\].*$/m, ''));
    const c = codes(check());
    for (const k of ['sitemap-incomplete', 'sitemap-unknown', 'llms-incomplete']) expect(c.has(k)).toBe(true);
  });

  it('a noindex page must not be in the sitemap', () => {
    edit('/about/', (h) => h.replace('<title>', '<meta name="robots" content="noindex"><title>'));
    expect(codes(check()).has('sitemap-not-indexable')).toBe(true);
  });

  it('immutable caching only for content-hashed files', () => {
    fs.writeFileSync(path.join(out, '_assets/ffd.wasm'), '');
    expect(codes(check()).has('cache-unhashed')).toBe(true);
  });

  it('vercel.json out of step with the generator', () => {
    const v = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
    v.redirects.pop();
    fs.writeFileSync(vercelPath, JSON.stringify(v));
    expect(codes(check()).has('vercel-stale')).toBe(true);
  });

  it('robots.txt without the sitemap line', () => {
    fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');
    expect(codes(check()).has('robots-sitemap')).toBe(true);
  });
});

describe('URL policy (vercel.json simulated)', () => {
  const exists = (p: string) => fs.existsSync(path.join(out, p));
  const go = (u: string) => follow(compile(JSON.parse(fs.readFileSync(vercelPath, 'utf8'))), u, exists);

  it('index.html and missing trailing slash: one 308 to the canonical URL, query kept', () => {
    for (const from of [`${O}/hvac/duct-sizing`, `${O}/hvac/duct-sizing/index.html`]) {
      const r = go(from + '?utm_source=x&a=1');
      expect(r.hops.length).toBe(1);
      expect(r.hops[0].status).toBe(308);
      expect(r.final).toBe(`${O}/hvac/duct-sizing/?utm_source=x&a=1`);
      expect(r.status).toBe(200);
    }
    expect(go(`${O}/index.html`).final).toBe(`${O}/`);
    expect(go(`${O}/hvac/duct-sizing/`).hops.length).toBe(0);
  });

  it('legacy pages reach the new page in one hop from every form, including the old trailing-slash-less link', () => {
    for (const f of ['/data-centers/duct-sizing', '/data-centers/duct-sizing/', '/data-centers/duct-sizing/index.html']) {
      const r = go(O + f);
      expect([r.hops.length, r.final]).toEqual([1, `${O}/hvac/duct-sizing/`]);
    }
  });

  it('production alias goes to www in one hop; previews stay on the preview and are noindex', () => {
    for (const f of ['/', '/about/', '/about', '/about/index.html']) {
      const r = go(`https://othman-energy-lab1.vercel.app${f}`);
      expect([r.hops.length, r.final]).toEqual([1, `${O}/about/`.replace('/about/', f === '/' ? '/' : '/about/')]);
    }
    const p = go('https://othman-energy-lab1-git-seo-x.vercel.app/about');
    expect(p.final).toBe('https://othman-energy-lab1-git-seo-x.vercel.app/about/');
    expect(p.headers['x-robots-tag']).toBe('noindex');
    expect(go(`${O}/about/`).headers['x-robots-tag']).toBeUndefined();
  });

  it('platform paths, files and hashed assets are not redirected; only /_assets is immutable', () => {
    expect(go(`${O}/_vercel/insights/view`).hops.length).toBe(0);
    expect(go(`${O}/data-centers/cooling-plant/js/app.js`).headers['cache-control']).toBeUndefined();
    expect(go(`${O}/_assets/index.AbCd1234.js`).headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });
});

// The shared header and footer are written into every page at build time by scripts/site-chrome.mjs from
// public/shared/js/chrome.js (plain HTML, so crawlers see the menus without running JavaScript).
import vm from 'node:vm';
const chromeBox: { module: { exports: any } } = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/shared/js/chrome.js'), 'utf8'), chromeBox);
const CHROME = chromeBox.module.exports;
const DISC = [{ id: 'hvac', label: 'HVAC', href: '/hvac/', tools: [{ name: 'Duct sizing', href: '/hvac/duct-sizing/', type: 'Calculator' }] }];

describe('static menus and documentation (2026-12-19)', () => {
  it('the build-time header and footer carry crawlable links to every section', () => {
    const html = CHROME.header({ kind: 'content', path: '/about/', active: 'about', disciplines: DISC }) + CHROME.footer({ disciplines: DISC });
    for (const h of ['/', '/tools/', '/benchmarks/', '/hvac/', '/hvac/duct-sizing/', '/learn/', '/articles/', '/about/', '/contact/']) expect(html).toContain(`href="${h}"`);
    expect(html).not.toMatch(/href="[^"]*index\.html/);
  });
  it('menus do not count as page text, so they neither hide thin pages nor change content hashes', () => {
    const before = readPages(out).find((p: any) => p.url === '/about/');
    const head = CHROME.header({ kind: 'content', path: '/about/', active: 'about', disciplines: DISC }), foot = CHROME.footer({ disciplines: DISC });
    edit('/about/', (h) => h.replace('<body>', `<body>${head}`).replace('</body>', `${foot}</body>`));
    const after = readPages(out).find((p: any) => p.url === '/about/');
    expect(after.words).toBe(before.words); expect(after.hash).toBe(before.hash);
  });
  it('warns when a tool page has no documentation section; llms.txt points to it when it has one', () => {
    let r = check();
    expect(r.warnings.some((w: any) => w.code === 'tool-doc-missing' && w.url === '/data-centers/cooling-plant/')).toBe(true);
    edit('/data-centers/cooling-plant/', (h) => h.replace('</body>', '<section class="toolinfo" aria-labelledby="doc"><div class="card"><h2 id="doc">How it works</h2></div></section></body>'));
    regenerate(); r = check();
    expect(r.warnings.some((w: any) => w.code === 'tool-doc-missing' && w.url === '/data-centers/cooling-plant/')).toBe(false);
    expect(fs.readFileSync(path.join(out, 'llms.txt'), 'utf8')).toContain(`  - Engineering documentation (purpose, method, inputs, outputs, worked example, validation, limitations, references): ${O}/data-centers/cooling-plant/#doc`);
    expect(r.errors).toEqual([]);                        // the indented line is not read as an llms.txt entry
  });
});
