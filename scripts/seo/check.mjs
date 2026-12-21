// SEO regression checks on the built site (out/). Two levels:
//   error    blocks the build: broken or contradictory signals (missing title/description/canonical, wrong canonical,
//            duplicates, invalid JSON-LD, structured data that does not match the page, broken or non-canonical
//            internal links, incomplete or inaccurate sitemap.xml / llms.txt / robots.txt, redirects that chain or
//            miss, immutable caching on anything that is not content-hashed).
//   warning  reported only: lengths, optional metadata, optional structured data fields, thin static text, orphans.
// sitemap.xml and llms.txt are validated from the files actually written, against an independent discovery of the
// pages (every HTML file in out/, plus a crawl of static links), not against the list used to generate them.
//
//   node scripts/seo/check.mjs            check out/ as it is (after npm run build)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ORIGIN, LIMITS, IMMUTABLE_DIR, HASHED_NAME, IMMUTABLE_VALUE, ENGINE_SAMPLES, isToolPage, DOC_ELSEWHERE } from './config.mjs';
import { readPages, isIndexable, listFiles, resolveHref, norm } from './pages.mjs';
import { compile, follow, expectedVercelJson } from './redirects.mjs';
import { buildCases } from './urlmap.mjs';

const types = (n) => [].concat(n['@type'] ?? []);

export function runChecks(outDir = 'out', { vercelPath = 'vercel.json', siteJs = 'public/shared/js/site.js' } = {}) {
  const errors = [], warnings = [];
  const E = (code, url, msg) => errors.push({ code, url, msg });
  const W = (code, url, msg) => warnings.push({ code, url, msg });

  const pages = readPages(outDir);
  const files = new Set(listFiles(outDir));
  const exists = (p) => files.has(p);
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const indexable = pages.filter(isIndexable);
  const idxSet = new Set(indexable.map((p) => p.url));
  const vercel = JSON.parse(fs.readFileSync(vercelPath, 'utf8'));
  let routes = [];
  try { routes = compile(vercel); } catch (e) { E('vercel-invalid', null, `vercel.json rules do not compile: ${e.message}`); }

  // ---------- per page ----------
  for (const p of pages) {
    const u = p.url, expected = ORIGIN + u;
    if (p.noindex) { if (p.canonical && p.canonical !== expected) E('canonical-mismatch', u, `noindex page has canonical ${p.canonical}`); continue; }
    if (!p.title) E('title-missing', u, 'no <title>');
    if (p.titleCount > 1) E('title-multiple', u, `${p.titleCount} <title> elements`);
    if (!p.desc) E('desc-missing', u, 'no meta description');
    if (p.descCount > 1) E('desc-multiple', u, `${p.descCount} meta descriptions`);
    if (!p.canonical) E('canonical-missing', u, 'no rel=canonical');
    else if (p.canonical !== expected) E('canonical-mismatch', u, `canonical ${p.canonical}, expected ${expected}`);
    if (p.canonicalCount > 1) E('canonical-multiple', u, `${p.canonicalCount} canonical links`);
    if (p.og.url && p.og.url !== p.canonical) E('og-url-mismatch', u, `og:url ${p.og.url} differs from canonical`);
    if (p.h1.length === 0) E('h1-missing', u, 'no <h1> in the static HTML');
    if (p.h1.length > 1) W('h1-multiple', u, `${p.h1.length} <h1>: ${p.h1.join(' | ')}`);
    if (!p.lang) W('lang-missing', u, 'no lang attribute on <html>');
    if (p.title && p.title.length > LIMITS.titleMax) W('title-long', u, `title ${p.title.length} characters (guideline ${LIMITS.titleMax})`);
    if (p.desc && (p.desc.length > LIMITS.descMax || p.desc.length < LIMITS.descMin)) W('desc-length', u, `description ${p.desc.length} characters (guideline ${LIMITS.descMin}–${LIMITS.descMax})`);
    for (const k of ['title', 'desc', 'url', 'image']) if (!p.og[k]) W('og-missing', u, `og:${k === 'desc' ? 'description' : k} missing`);
    if (isToolPage(u) && !DOC_ELSEWHERE[u] && p.words < LIMITS.toolMinWords) W('thin-static-text', u, `${p.words} words of static text on a tool page (guideline ${LIMITS.toolMinWords})`);
    // tool pages document purpose, method, inputs, outputs, validation and limits in a visible section (id="doc");
    // the airflow tool is full-screen, so its documentation is the linked methodology article instead
    if (isToolPage(u) && !p.doc && !DOC_ELSEWHERE[u]) W('tool-doc-missing', u, 'no engineering documentation section (section.toolinfo, h2#doc)');

    // structured data
    for (const msg of p.ldErrors) E('jsonld-invalid', u, `JSON-LD does not parse: ${msg}`);
    if (!p.ld.length) W('jsonld-none', u, 'no structured data');
    const text = norm(p.text).toLowerCase();
    for (const n of p.ld) {
      const t = types(n);
      for (const k of ['url', 'mainEntityOfPage']) if (typeof n[k] === 'string' && t.some((x) => /Article|WebApplication|WebPage|AboutPage|ContactPage|CollectionPage|LearningResource|Dataset/.test(x)) && n[k] !== expected)
        E('jsonld-url', u, `${t.join('/')}.${k} is ${n[k]}, expected ${expected}`);
      if (t.includes('BreadcrumbList')) {
        const items = n.itemListElement || [], last = items[items.length - 1];
        if (!last || last.item !== expected) E('jsonld-breadcrumb', u, `last breadcrumb item is ${last?.item}, expected ${expected}`);
        for (const it of items) { const r = resolveHref(it.item, u); if (r && !idxSet.has(r.path)) E('jsonld-breadcrumb', u, `breadcrumb item ${it.item} is not an indexable page`); }
      }
      if (t.includes('FAQPage')) for (const q of n.mainEntity || []) if (!text.includes(norm(q.name).toLowerCase())) E('faq-not-visible', u, `FAQ question not visible on the page: "${q.name}"`);
      if (t.some((x) => /Article$/.test(x))) {
        if (!n.headline) W('jsonld-field', u, `${t} has no headline`);
        if (n.author && !n.author.name) W('jsonld-field', u, `${t} author has no name`);
        if (n.image) { const r = resolveHref(n.image, u); if (r && !exists(r.path)) E('jsonld-image', u, `${t}.image ${n.image} does not exist`); }
      }
      if (t.includes('WebApplication')) { for (const k of ['applicationCategory', 'operatingSystem']) if (!n[k]) W('jsonld-field', u, `WebApplication has no ${k}`); }
      if (n.aggregateRating || n.review) E('jsonld-rating', u, 'ratings or reviews in structured data: the site has no visible ratings or reviews');
    }

    // internal links in the static HTML
    for (const href of p.links) {
      const r = resolveHref(href, u);
      if (!r) continue;
      if (/\/index\.html$/.test(r.path)) { E('link-noncanonical', u, `link to ${href}: use the directory URL`); continue; }
      if (exists(r.path)) continue;
      if (byUrl.has(r.path) || exists(r.path + (r.path.endsWith('/') ? 'index.html' : ''))) continue;
      if (exists(r.path + '/index.html')) { E('link-noncanonical', u, `link to ${href}: add the trailing slash`); continue; }
      const sim = routes.length ? follow(routes, ORIGIN + r.path, exists) : null;
      if (sim && sim.status === 200) W('link-redirects', u, `link to ${href} redirects to ${sim.final}`);
      else E('link-broken', u, `broken link ${href}`);
    }
  }

  // duplicates among indexable pages
  for (const k of ['title', 'desc', 'canonical']) {
    const seen = new Map();
    for (const p of indexable) { const v = p[k]; if (!v) continue; if (seen.has(v)) E(`${k}-duplicate`, p.url, `same ${k} as ${seen.get(v)}`); else seen.set(v, p.url); }
  }

  // links that site.js adds to every page's header and footer
  if (fs.existsSync(siteJs)) {
    const js = fs.readFileSync(siteJs, 'utf8');
    for (const m of js.matchAll(/(?:href:'|\['[\w-]+','[^']+',')([^']*)'/g)) {
      const pth = '/' + m[1];
      if (/index\.html/.test(pth)) E('link-noncanonical', '/shared/js/site.js', `menu link ${m[1]}: use the directory URL`);
      else if (!idxSet.has(pth)) E('link-broken', '/shared/js/site.js', `menu link ${m[1]} is not an indexable page`);
    }
  }

  // links in the home page search index
  if (exists('/search-index.json')) for (const e of JSON.parse(fs.readFileSync(path.join(outDir, 'search-index.json'), 'utf8'))) {
    const r = resolveHref(e.h, '/');
    if (r && !idxSet.has(r.path)) E('link-broken', '/search-index.json', `search entry ${e.h} is not an indexable page`);
  }

  // ---------- independent discovery: crawl static links from the home page and the site menu ----------
  const reach = new Set(['/']), queue = ['/'];
  if (fs.existsSync(siteJs)) for (const m of fs.readFileSync(siteJs, 'utf8').matchAll(/href:'([^']+)'/g)) queue.push('/' + m[1]);
  while (queue.length) {
    const p = byUrl.get(queue.shift()); if (!p) continue; reach.add(p.url);
    for (const href of p.links) { const r = resolveHref(href, p.url); if (r && byUrl.has(r.path) && !reach.has(r.path)) { reach.add(r.path); queue.push(r.path); } }
  }
  for (const p of indexable) if (!reach.has(p.url)) W('orphan', p.url, 'not reachable through static links from the home page or the site menu');

  // ---------- sitemap.xml (read back from out/) ----------
  const smPath = path.join(outDir, 'sitemap.xml');
  if (!fs.existsSync(smPath)) E('sitemap-missing', null, 'out/sitemap.xml was not written');
  else {
    const xml = fs.readFileSync(smPath, 'utf8');
    if (!/^<\?xml[^>]*\?>\s*<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">[\s\S]*<\/urlset>\s*$/.test(xml)) E('sitemap-format', null, 'sitemap.xml is not a urlset document');
    const entries = [...xml.matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?\s*<\/url>/g)].map((m) => ({ loc: m[1].replace(/&amp;/g, '&'), lastmod: m[2] }));
    if (entries.length !== (xml.match(/<url>/g) || []).length) E('sitemap-format', null, 'a <url> entry could not be read');
    const locs = new Set();
    for (const { loc, lastmod } of entries) {
      if (locs.has(loc)) E('sitemap-duplicate', loc, 'listed twice'); locs.add(loc);
      if (!loc.startsWith(ORIGIN + '/')) { E('sitemap-host', loc, `not on ${ORIGIN}`); continue; }
      const u = loc.slice(ORIGIN.length), p = byUrl.get(u);
      if (!p) E('sitemap-unknown', loc, 'no built page at this URL');
      else if (!isIndexable(p)) E('sitemap-not-indexable', loc, p.noindex ? 'page is noindex' : `page canonical is ${p.canonical}`);
      else if (routes.length) { const s = follow(routes, loc, exists); if (s.hops.length || s.status !== 200) E('sitemap-redirects', loc, `responds ${s.status} after ${s.hops.length} redirect(s)`); }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(lastmod || '')) E('sitemap-lastmod', loc, `lastmod "${lastmod}" is not a date`);
      else if (lastmod > new Date().toISOString().slice(0, 10)) W('sitemap-lastmod', loc, `lastmod ${lastmod} is in the future`);
    }
    for (const p of indexable) if (!locs.has(ORIGIN + p.url)) E('sitemap-incomplete', p.url, 'indexable page missing from sitemap.xml');
  }

  // ---------- llms.txt (read back from out/) ----------
  const llPath = path.join(outDir, 'llms.txt');
  if (!fs.existsSync(llPath)) E('llms-missing', null, 'out/llms.txt was not written');
  else {
    const ll = fs.readFileSync(llPath, 'utf8');
    if (!/^# \S/.test(ll)) E('llms-format', null, 'llms.txt must start with an H1');
    if (!/^> \S/m.test(ll)) W('llms-format', null, 'llms.txt has no summary blockquote');
    const listed = new Map();
    for (const m of ll.matchAll(/^- \[([^\]]+)\]\(([^)]+)\)(?::\s*(.*))?$/gm)) {
      const [, name, href, desc] = m;
      if (listed.has(href)) E('llms-duplicate', href, 'listed twice'); listed.set(href, name);
      if (!desc) W('llms-format', href, 'entry has no description');
      const u = href.startsWith(ORIGIN + '/') ? href.slice(ORIGIN.length) : null, p = u && byUrl.get(u);
      if (!p || !isIndexable(p)) E('llms-unknown', href, 'not an indexable page');
      else if (desc && desc !== p.desc) E('llms-stale', href, 'description differs from the page meta description');
    }
    for (const p of indexable) if (!listed.has(ORIGIN + p.url)) E('llms-incomplete', p.url, 'indexable page missing from llms.txt');
  }

  // ---------- robots.txt ----------
  const rb = path.join(outDir, 'robots.txt');
  if (!fs.existsSync(rb)) E('robots-missing', null, 'out/robots.txt missing');
  else {
    const t = fs.readFileSync(rb, 'utf8');
    if (!t.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) E('robots-sitemap', null, `robots.txt does not point to ${ORIGIN}/sitemap.xml`);
    if (/^\s*Disallow:\s*\/\s*$/im.test(t)) E('robots-blocked', null, 'robots.txt contains "Disallow: /"');
  }

  // ---------- vercel.json: in sync, single-hop redirects, caching ----------
  const want = expectedVercelJson(vercel);
  if (JSON.stringify(want.redirects) !== JSON.stringify(vercel.redirects) || JSON.stringify(want.headers) !== JSON.stringify(vercel.headers))
    E('vercel-stale', null, 'vercel.json redirects/headers differ from scripts/seo/redirects.mjs: run npm run seo:redirects');
  if ('trailingSlash' in vercel || 'cleanUrls' in vercel) E('vercel-conflict', null, 'trailingSlash/cleanUrls in vercel.json would compete with the generated redirects');
  const cases = routes.length ? buildCases(indexable.map((p) => p.url)) : [];
  let caseFail = 0;
  for (const c of cases) {
    const s = follow(routes, c.from, exists);
    const hopsWanted = c.from === c.to ? 0 : 1;
    const ok = s.final === c.to && s.status === 200 && s.hops.length === hopsWanted && s.hops.every((h) => h.status === 308)
      && (c.noindex ? s.headers['x-robots-tag'] === 'noindex' : true)
      && (c.kind === 'canonical' ? !s.headers['x-robots-tag'] : true);
    if (!ok) { caseFail++; E('redirect-case', c.from, `expected ${c.to} in ${hopsWanted} hop(s); got ${s.final} (${s.status}) via ${s.hops.length} hop(s)${c.noindex ? `, x-robots-tag ${s.headers['x-robots-tag']}` : ''}`); }
  }
  // immutable caching: only content-hashed files
  for (const f of files) {
    if (!routes.length) break;
    const cc = follow(routes, ORIGIN + f, exists).headers['cache-control'];
    if (cc === IMMUTABLE_VALUE && !(f.startsWith(`/${IMMUTABLE_DIR}/`) && HASHED_NAME.test(f))) E('cache-unhashed', f, 'would be cached as immutable without a content hash in its name');
  }
  for (const f of files) if (f.startsWith(`/${IMMUTABLE_DIR}/`) && !HASHED_NAME.test(f)) E('cache-unhashed', f, `file in /${IMMUTABLE_DIR}/ has no content hash in its name`);
  for (const f of ENGINE_SAMPLES) {
    if (!exists(f)) { W('engine-sample-missing', f, 'engine sample listed in config.mjs is not in the build'); continue; }
    const s = routes.length ? follow(routes, ORIGIN + f, exists) : null;
    if (s && (s.hops.length || s.status !== 200)) E('engine-redirected', f, `engine file is redirected or missing (${s.status}, ${s.hops.length} hop(s))`);
    if (s && s.headers['cache-control']) E('engine-cached', f, `engine file gets Cache-Control ${s.headers['cache-control']}`);
  }
  // an extensionless file would be captured by the trailing-slash redirect
  for (const f of files) if (!/\.[^/]+$/.test(f) && !f.startsWith('/_')) E('file-no-extension', f, 'files without an extension are redirected to a folder URL');

  return {
    errors, warnings,
    stats: { pages: pages.length, indexable: indexable.length, redirectCases: cases.length, redirectCaseFailures: caseFail, files: files.size },
    pages: indexable.map(({ url, title, desc, h1, words, hash }) => ({ url, title, titleLength: title?.length, desc, descLength: desc?.length, h1, words, hash })),
  };
}

export function printReport(r) {
  const by = (list) => list.reduce((m, x) => ((m[x.code] ??= []).push(x), m), {});
  for (const [code, list] of Object.entries(by(r.warnings))) { console.log(`  warning ${code} (${list.length})`); for (const x of list.slice(0, 8)) console.log(`      ${x.url ?? ''} ${x.msg}`); if (list.length > 8) console.log(`      … ${list.length - 8} more`); }
  for (const [code, list] of Object.entries(by(r.errors))) { console.log(`  ERROR ${code} (${list.length})`); for (const x of list.slice(0, 20)) console.log(`      ${x.url ?? ''} ${x.msg}`); if (list.length > 20) console.log(`      … ${list.length - 20} more`); }
  console.log(`seo: ${r.stats.pages} pages (${r.stats.indexable} indexable), ${r.stats.redirectCases} redirect cases, ${r.errors.length} error(s), ${r.warnings.length} warning(s)`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = runChecks('out');
  printReport(r);
  process.exit(r.errors.length ? 1 : 0);
}
