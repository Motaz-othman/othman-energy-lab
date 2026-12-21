// After the Astro build: write the shared site header, footer and breadcrumbs into every published page in out/.
// One template (public/shared/js/chrome.js) for the plain pages in public/ and the Astro pages alike, so the navigation
// is in the HTML (search engines, no script needed, no layout shift) and identical everywhere.
//   - <header class="sitebar"></header> and <footer class="sitefoot"></footer> placeholders are replaced
//   - page kind on <html data-kind>: home, tool (the tools found by src/lib/home/content.mjs) or content
//     content pages are light only (data-theme="light"); tools keep their dark mode
//   - tool pages: the page's breadcrumb moves into the compact header; other pages keep it in place, same markup
//   - the breadcrumb always ends with the current page
//   - head: Manrope (and Barlow for tools), chrome.css, platform-tokens.css on content pages and platform.css on all but roadmap lessons (shared content styling), speculation rules (prefetch of internal links on hover/press)
//   - a "Skip to content" link where the page has none
// Lives outside tools/ because tools/ is not uploaded to Vercel (.vercelignore).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadTools } from '../src/lib/home/content.mjs';

const OUT = path.resolve('out'), PUB = path.resolve('public');
const box = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(PUB, 'shared/js/chrome.js'), 'utf8'), box);
const C = box.module.exports;

const tools = loadTools();
const strip = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// discipline names: the h1 of each focus area's page (public/<area>/index.html), e.g. "Data Centers", "HVAC"
const labels = {};
for (const t of tools) {
  const f = path.join(PUB, t.area, 'index.html');
  if (!(t.area in labels) && fs.existsSync(f)) labels[t.area] = strip((fs.readFileSync(f, 'utf8').match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');
}
const disciplines = C.disciplines(tools, labels);
const areas = new Set(disciplines.map(d => d.href));
const toolPaths = new Set(tools.map(t => t.href)), benchPaths = new Set(tools.filter(t => t.type === 'Benchmark').map(t => t.href));
const year = new Date().getFullYear();

function activeFor(p) {
  if (p === '/benchmarks/' || benchPaths.has(p)) return 'benchmarks';
  if (p === '/tools/' || [...areas].some(a => p.startsWith(a))) return 'tools';
  const top = p.split('/')[1];
  return ['learn', 'articles', 'about'].includes(top) ? top : '';
}

// breadcrumb in the page: "<a href>Home</a> / <a href>Section</a> / Current" -> [{name, href}]
function readCrumbs(inner, pagePath, h1) {
  const list = inner.split(/\s\/\s/).map(part => {
    const a = part.match(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) return { name: strip(part) };
    let href = new URL(a[1], 'https://x' + pagePath).pathname.replace(/index\.html$/, '');
    return { name: strip(a[2]), href };
  }).filter(c => c.name);
  const last = list[list.length - 1];
  if (last && last.href) list.push({ name: h1 });                      // the current page was missing (articles)
  else if (last) delete last.href;
  return list;
}

const FONT_TOOL = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400..800&family=Barlow:wght@400;500;600;700&family=Barlow+Semi+Condensed:wght@500;600;700&display=swap';
// self-hosted fonts (tools/fonts.mjs): same files as Google Fonts, same origin, with metric-matched fallback faces so the
// font swap does not reflow the page. The latin files a page needs first are preloaded. The airflow page keeps the
// Google Fonts links it had (its work is managed separately).
const FONT_FILES = fs.readdirSync(path.join(PUB, 'shared/fonts'));
const fontFile = re => { const f = FONT_FILES.find(n => re.test(n)); if (!f) throw new Error('site-chrome: font file missing ' + re); return f; };
const preload = f => `<link rel="preload" href="/shared/fonts/${f}" as="font" type="font/woff2" crossorigin>`;
const SELF_FONTS = {
  content: preload(fontFile(/^manrope-.*-latin-v/)) + '<link rel="stylesheet" href="/shared/css/fonts.css">',
  tool: preload(fontFile(/^barlow-400-latin-v/)) + preload(fontFile(/^barlow-semi-condensed-600-latin-v/)) + '<link rel="stylesheet" href="/shared/css/fonts.css">',
};
// page-transition opt-in, inline: Chrome skips a cross-document view transition when the opt-in is only in an external
// stylesheet (tested: 0 of 5 navigations with the rule only in chrome.css, 5 of 5 with it inline). Animation rules stay in chrome.css.
const VT_OPTIN = '<style>@view-transition{navigation:auto}@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}}</style>';
const SPECULATION ='<script type="speculationrules">{"prefetch":[{"source":"document","where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":["/*.json","/*.xlsx","/*.pdf","/*.zip","/*.gz","/*.csv","/*.bin"]}}]},"eagerness":"moderate"}]}</script>';

// roadmap lessons keep their approved layout (lesson.css): platform colours only
const LESSON = /<body class="lv2"/;
// the Data Hall Airflow Simulation keeps its own styling (its work is managed separately): no tool-platform.css
const AIRFLOW = /^\/data-centers\/airflow-simulation\//;
// the Cooling Plant Selector has its own engineering workspace (workspace.css, same suite as the airflow tool): no tool-platform.css,
// and no font preloads (the workspace uses IBM Plex Sans; the site fonts are only needed below it, in the documentation and footer)
const OWN_WS = /^\/data-centers\/cooling-plant\//;
// simple calculators and the duct sizer (shared/css/calc.css): the home page look, light only, Manrope; no engineering workspace styling (tool-platform.css)
const SIMPLE = /^\/(data-centers\/(peak-shaving-tank|ride-through-tank|rack-cooling)|hvac\/duct-sizing)\//;
// roadmap on phones: the line of seven lesson links becomes a compact "Choose a lesson" list (details/summary, no script),
// on the roadmap page and at the top of each lesson, with the current lesson marked and the previous / next lesson beside it.
// Built from the roadmap page's own lesson line, so a new lesson appears at the next build; desktop is unchanged.
const ROADMAP = '/learn/data-center-cooling-roadmap/';
const LESSONS = (() => {
  const f = path.join(OUT, 'learn/data-center-cooling-roadmap/index.html');
  if (!fs.existsSync(f)) return [];
  const line = (fs.readFileSync(f, 'utf8').match(/<p class="rlessons">([\s\S]*?)<\/p>/) || [])[1] || '';
  return [...line.matchAll(/<a href="([^"]+)">([\s\S]*?)<\/a>/g)].map(m => ({ href: ROADMAP + m[1].replace(/^\.?\//, ''), name: strip(m[2]).replace(/\s*→$/, '') }));
})();
const PICK_CSS = '<style>.lpick{display:none}@media (max-width:760px){.rlessons{display:none}.lpick{display:block;margin:12px 0 18px;border:1px solid var(--border,#d5dfe4);background:var(--surface,#fff);font-size:15px}'
  + '.lpick summary{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:48px;padding:8px 14px;font-weight:700;color:var(--text,#0b2539);cursor:pointer;list-style:none}.lpick summary::-webkit-details-marker{display:none}.lpick summary::before{content:none}'
  + '.lpick summary span{font-weight:600;color:var(--text2,#445e71);font-size:14px;text-align:right}.lpick summary::after{content:"▾";color:var(--brand,#007171)}.lpick[open] summary::after{transform:rotate(180deg)}'
  + '.lpick ol{margin:0;padding:0 0 6px;list-style:none;border-top:1px solid var(--border,#d5dfe4)}.lpick li a{display:block;padding:11px 14px;color:var(--text,#0b2539);text-decoration:none;line-height:1.35}'
  + '.lpick li a[aria-current]{background:var(--tint,#eaf7f6);border-left:3px solid var(--brand,#007171);font-weight:700}.lpick .lpn{display:flex;gap:8px;padding:8px 14px 12px}.lpick .lpn a{flex:1;display:flex;align-items:center;justify-content:center;min-height:44px;padding:0 10px;border:1px solid var(--border,#d5dfe4);color:var(--brand-ink,#006262);font-weight:700;text-decoration:none;font-size:14px;text-align:center}}</style>';
function lessonPicker(p) {
  if (!LESSONS.length) return '';
  const k = LESSONS.findIndex(l => l.href === p), cur = LESSONS[k];
  const prev = LESSONS[k - 1], next = LESSONS[k + 1];
  const short = (l) => l.name.replace(/:.*/, '');
  return `<details class="lpick"><summary>Choose a lesson${cur ? `<span>${cur.name.replace(/^Step (\d+): /, 'Step $1 of ' + LESSONS.length + ': ')}</span>` : ''}</summary>`
    + `<ol>${LESSONS.map(l => `<li><a href="${l.href}"${l === cur ? ' aria-current="page"' : ''}>${l.name}</a></li>`).join('')}</ol>`
    + (cur ? `<div class="lpn">${prev ? `<a href="${prev.href}">← ${short(prev)}</a>` : `<a href="${ROADMAP}">← Roadmap</a>`}${next ? `<a href="${next.href}">${short(next)} →</a>` : ''}</div>` : '')
    + '</details>';
}

let n = 0;
function stamp(file) {
  let h = fs.readFileSync(file, 'utf8');
  if (!/<header class="sitebar"[^>]*>\s*<\/header>/.test(h) || h.includes('class="oel-head')) return;
  const rel = path.relative(OUT, file).split(path.sep).join('/');
  const p = '/' + rel.replace(/(^|\/)index\.html$/, '$1');
  const kind = p === '/' ? 'home' : toolPaths.has(p) ? 'tool' : 'content';
  const h1 = strip((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '');

  // breadcrumb
  let crumbs = null;
  h = h.replace(/<nav class="crumbs"[^>]*>([\s\S]*?)<\/nav>/, (m, inner) => {
    crumbs = readCrumbs(inner, p, h1);
    return kind === 'tool' ? '' : C.crumbs(crumbs, 'crumbs');
  });

  const o = { kind, path: p, active: activeFor(p), disciplines, crumbs, year };
  h = h.replace(/<header class="sitebar"[^>]*>\s*<\/header>/, C.header(o))
       .replace(/<footer class="sitefoot"[^>]*>\s*<\/footer>/, C.footer(o));

  // <html>: page kind; content pages light only
  h = h.replace(/<html([^>]*)>/, (m, a) => `<html${a.replace(/\sdata-(kind|theme)="[^"]*"/g, '')} data-kind="${kind}"${kind === 'content' || SIMPLE.test(p) ? ' data-theme="light"' : ''}>`);
  h = h.replace(/<meta name="theme-color" content="[^"]*">/, '<meta name="theme-color" content="#071624">');

  // head additions (the home page inlines chrome.css and loads Manrope itself)
  const head = kind === 'home' ? SPECULATION
    : (AIRFLOW.test(p) ? `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${FONT_TOOL}">` : OWN_WS.test(p) ? '<link rel="stylesheet" href="/shared/css/fonts.css">' : SIMPLE.test(p) ? SELF_FONTS.content : SELF_FONTS[kind]) +
      `<link rel="stylesheet" href="/shared/css/chrome.css">${kind === 'content' ? '<link rel="stylesheet" href="/shared/css/platform-tokens.css">' + (LESSON.test(h) ? '' : '<link rel="stylesheet" href="/shared/css/platform.css">') : kind === 'tool' && !AIRFLOW.test(p) && !OWN_WS.test(p) && !SIMPLE.test(p) ? '<link rel="stylesheet" href="/shared/css/tool-platform.css">' : ''}${VT_OPTIN}${SPECULATION}`;
  h = h.replace('</head>', head + '\n</head>');

  // roadmap lesson picker (phones)
  if (p.startsWith(ROADMAP) && LESSONS.length && !h.includes('class="lpick"')) {
    let done = false;
    if (p === ROADMAP) h = h.replace(/(<p class="rlessons">[\s\S]*?<\/p>)/, (m) => { done = true; return m + lessonPicker(p); });
    else if (LESSONS.some(l => l.href === p)) h = h.replace(/(<nav class="[^"]*crumbs[^"]*"[\s\S]*?<\/nav>)/, (m) => { done = true; return m + lessonPicker(p); });
    if (done) h = h.replace('</head>', PICK_CSS + '\n</head>');
  }

  // skip link and its target
  if (!/class="(oel-)?skip"/.test(h)) {
    let target = (h.match(/<main\b[^>]*\bid="([^"]+)"/) || [])[1];
    if (!target && /<main\b/.test(h)) { target = 'main'; h = h.replace(/<main\b/, '<main id="main"'); }
    if (target) h = h.replace(/<body([^>]*)>/, `<body$1>\n<a class="oel-skip" href="#${target}">Skip to content</a>`);
  }
  fs.writeFileSync(file, h); n++;
}
(function walk(d) { for (const f of fs.readdirSync(d)) { const q = path.join(d, f); if (fs.statSync(q).isDirectory()) walk(q); else if (f.endsWith('.html')) stamp(q); } })(OUT);
console.log(`site-chrome: header, footer and breadcrumb written into ${n} page(s)`);
