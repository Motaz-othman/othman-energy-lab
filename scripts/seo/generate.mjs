// sitemap.xml and llms.txt, written into out/ from the built pages (titles, descriptions, H1s, canonicals).
// lastmod comes from scripts/seo/lastmod.json: the date each page's visible content (title, description, text)
// last changed. A page whose content no longer matches its recorded hash gets today's date and a build warning
// asking for `npm run seo:lastmod`, which records the new hash and date (git history is not used because Vercel
// builds from a shallow clone).
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, SECTIONS, LLMS_HEADER, LLMS_FOOTER, LLMS_NAME, DOC_ELSEWHERE } from './config.mjs';

export const LASTMOD_FILE = 'scripts/seo/lastmod.json';
export const today = () => new Date().toISOString().slice(0, 10);
export const readLastmod = () => (fs.existsSync(LASTMOD_FILE) ? JSON.parse(fs.readFileSync(LASTMOD_FILE, 'utf8')) : {});

export function lastmodFor(pages, snapshot) {
  const stale = [];
  const dates = Object.fromEntries(pages.map((p) => {
    const s = snapshot[p.url];
    if (s && s.hash === p.hash) return [p.url, s.lastmod];
    stale.push(p.url);
    return [p.url, today()];
  }));
  return { dates, stale };
}

const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function sitemapXml(pages, dates) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    pages.map((p) => `  <url><loc>${xmlEsc(ORIGIN + p.url)}</loc><lastmod>${dates[p.url]}</lastmod></url>`).join('\n') +
    `\n</urlset>\n`;
}

export const pageName = (p) => LLMS_NAME[p.url] || p.h1[0] || p.title.replace(/\s*·\s*Othman Energy Lab$/, '');

// one entry per page: [H1](url): meta description; tool pages with an engineering documentation section get an
// indented line pointing to it (indented lines are not entries and are not checked as such)
const entry = (p) => `- [${pageName(p)}](${ORIGIN + p.url}): ${p.desc}` +
  (p.doc || DOC_ELSEWHERE[p.url]
    ? `\n  - Engineering documentation (purpose, method, inputs, outputs, worked example, validation, limitations, references): ${ORIGIN}${p.doc ? p.url + '#doc' : DOC_ELSEWHERE[p.url]}`
    : '');

export function llmsTxt(pages) {
  const used = new Set(), parts = [LLMS_HEADER];
  for (const s of SECTIONS) {
    const list = pages.filter((p) => !used.has(p.url) && s.test(p.url));
    if (!list.length) continue;
    list.forEach((p) => used.add(p.url));
    parts.push(`## ${s.title}\n\n` + list.map(entry).join('\n'));
  }
  const rest = pages.filter((p) => !used.has(p.url));
  if (rest.length) parts.push('## Other pages\n\n' + rest.map(entry).join('\n'));
  parts.push(LLMS_FOOTER);
  return parts.join('\n\n') + '\n';
}

export function writeOutputs(outDir, indexable, snapshot) {
  const { dates, stale } = lastmodFor(indexable, snapshot);
  fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemapXml(indexable, dates));
  fs.writeFileSync(path.join(outDir, 'llms.txt'), llmsTxt(indexable));
  return { dates, stale };
}
