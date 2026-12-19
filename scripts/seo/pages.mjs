// Read every built HTML page in out/ and return what search engines and AI crawlers see without JavaScript:
// metadata, headings, structured data, visible text and links. No dependencies: the pages are our own output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ORIGIN } from './config.mjs';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—', rarr: '→', larr: '←', times: '×', deg: '°', hellip: '…', copy: '©' };
export const decode = (s) => (s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e.toLowerCase()] ?? m));
export const norm = (s) => decode(s).replace(/\s+/g, ' ').trim();

const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')); return m ? decode(m[2] ?? m[3]) : null; };
const metaTags = (h) => [...h.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
const meta = (h, key, val) => { const t = metaTags(h).find((t) => (attr(t, key) || '').toLowerCase() === val); return t ? attr(t, 'content') : null; };
const linkRel = (h, rel) => { const t = [...h.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => (attr(t, 'rel') || '').toLowerCase() === rel); return t.map((x) => attr(x, 'href')); };

// Page content only: the shared site header and footer (menus), skip link and breadcrumbs are left out, so they neither count towards a
// page's own text nor change every page's content hash (and sitemap lastmod) when a menu changes.
export function visibleText(h) {
  const body = (h.split(/<body\b[^>]*>/i)[1] ?? h)
    .replace(/<header class="(?:sitebar|oel-head)[^"]*"[\s\S]*?<\/header>/i, ' ').replace(/<footer class="(?:sitefoot|oel-foot)[^"]*"[\s\S]*?<\/footer>/i, ' ')
    // navigation inside the page: skip link and breadcrumb trail
    .replace(/<a class="oel-skip"[\s\S]*?<\/a>/i, ' ').replace(/<nav class="(?:oel-)?crumbs"[\s\S]*?<\/nav>/i, ' ');
  return norm(body.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' '));
}

export const urlForFile = (rel) => '/' + rel.replace(/\\/g, '/').replace(/(^|\/)index\.html$/, '$1');

export function parsePage(html, rel) {
  const url = urlForFile(rel);
  const head = html.split(/<\/head>/i)[0];
  const ld = [], ldErrors = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1]); for (const n of j['@graph'] ?? (Array.isArray(j) ? j : [j])) ld.push(n); }
    catch (e) { ldErrors.push(e.message); }
  }
  const text = visibleText(html);
  const robots = (meta(head, 'name', 'robots') || '').toLowerCase();
  const canon = linkRel(head, 'canonical');
  return {
    url, file: rel.replace(/\\/g, '/'),
    lang: attr(html.match(/<html\b[^>]*>/i)?.[0] ?? '', 'lang'),
    title: norm(head.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '') || null,
    titleCount: (head.match(/<title>/gi) || []).length,
    desc: meta(head, 'name', 'description'),
    descCount: metaTags(head).filter((t) => (attr(t, 'name') || '').toLowerCase() === 'description').length,
    canonical: canon[0] ?? null, canonicalCount: canon.length,
    robots, noindex: /noindex/.test(robots),
    og: { title: meta(head, 'property', 'og:title'), desc: meta(head, 'property', 'og:description'), url: meta(head, 'property', 'og:url'), image: meta(head, 'property', 'og:image'), type: meta(head, 'property', 'og:type') },
    h1: [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => norm(m[1].replace(/<[^>]+>/g, ' '))),
    ld, ldErrors,
    text, words: text ? text.split(' ').length : 0,
    doc: /<section class="toolinfo"[^>]*aria-labelledby="doc"/.test(html),   // engineering documentation section on a tool page
    links: [...html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' ').matchAll(/<a\b[^>]*>/gi)].map((m) => attr(m[0], 'href')).filter((x) => x != null),
    hash: crypto.createHash('sha256').update([norm(head.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? ''), meta(head, 'name', 'description') ?? '', text].join('\n')).digest('hex').slice(0, 16),
  };
}

export function readPages(outDir) {
  const pages = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.html')) pages.push(parsePage(fs.readFileSync(p, 'utf8'), path.relative(outDir, p)));
    }
  })(outDir);
  return pages.sort((a, b) => a.url.localeCompare(b.url));
}

// A page is indexable when it names itself as canonical and is not noindex.
export const isIndexable = (p) => !p.noindex && p.canonical === ORIGIN + p.url;

// Every file served from out/, as URL paths.
export function listFiles(outDir) {
  const files = [];
  (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push('/' + path.relative(outDir, p).replace(/\\/g, '/')); } })(outDir);
  return files;
}

// Resolve an href found on a page to a site path (no query or hash), or null when it points elsewhere.
export function resolveHref(href, pageUrl) {
  if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) return null;
  let u;
  try { u = new URL(href, ORIGIN + pageUrl); } catch { return null; }
  if (u.origin !== ORIGIN && !/^https?:\/\/(oenergylab\.com)$/.test(u.origin)) return null;
  return { path: decodeURI(u.pathname), query: u.search, hash: u.hash, raw: href };
}
