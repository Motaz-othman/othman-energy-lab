// Home page content, read at build time from the published site, so a new tool, article, lesson or benchmark city
// appears on the home page at the next build without editing the page:
//   tools      public/<area>/<tool>/index.html and src/pages/<area>/<tool>/index.astro
//   articles   public/articles/<slug>/index.html   (written by tools/articles.js)
//   learning   public/learn/<path>/index.html and public/learn/<path>/step-N-*/index.html   (tools/learn.js)
//   benchmarks public/shared/data/home-cities.json
// src/data/home-curation.json only shortens names, sets groups and orders the known items.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd(), PUB = path.join(ROOT, 'public'), PAGES = path.join(ROOT, 'src', 'pages');
// read with fs (not a JSON import) so plain Node can use this module too (scripts/site-chrome.mjs, after the build)
const CUR = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'home-curation.json'), 'utf8'));
const NOT_AREAS = new Set(['shared', 'articles', 'learn', 'about', 'contact', 'airflow', '_assets', 'tools', 'benchmarks']);   // tools/, benchmarks/: directory pages, not focus areas
const SUFFIX = /\s*·\s*Othman Energy Lab\s*$/;
const WPM = 200;

const read = f => fs.readFileSync(f, 'utf8');
const exists = f => fs.existsSync(f);
const dirs = d => exists(d) ? fs.readdirSync(d).filter(n => !n.startsWith('.') && fs.statSync(path.join(d, n)).isDirectory()) : [];
const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const strip = s => decode(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
// page navigation inside the article (lesson contents, previous / next, Enlarge links, the article's tool box) is not reading text
const NAV_IN_ARTICLE = /<details class="lmtoc"[\s\S]*?<\/details>|<nav class="lnav lpn"[\s\S]*?<\/nav>|<aside class="atool"[\s\S]*?<\/aside>|<div class="lprog"[\s\S]*?<\/div>|<div class="lnav">[\s\S]*?<\/main>|<a class="zbtn"[^>]*>[^<]*<\/a>/g;
const minutes = html => Math.max(1, Math.round(strip(html.replace(NAV_IN_ARTICLE, ' ')).split(' ').length / WPM));
const meta = (h, name) => decode((h.match(new RegExp(`<meta name="${name}" content="([^"]*)"`)) || [])[1] || '');
const titleOf = h => decode((h.match(/<title>([^<{]*)<\/title>/) || [])[1] || '').replace(SUFFIX, '');
const constOf = (h, name) => decode((h.match(new RegExp(`const ${name}\\s*=\\s*(['"\`])([\\s\\S]*?)\\1`)) || [])[2] || '');
const firstSentence = s => (s.match(/^.*?[.!?](\s|$)/) || [s])[0].trim();
const tidyTitle = t => t.replace(/:.*$/, '').trim();

// ---------- tools ----------
function readToolPage(area, tool) {
  const astro = path.join(PAGES, area, tool, 'index.astro'), html = path.join(PUB, area, tool, 'index.html');
  if (exists(astro)) { const h = read(astro); return { title: titleOf(h) || constOf(h, 'title').replace(SUFFIX, ''), desc: meta(h, 'description') || constOf(h, 'desc') }; }
  if (exists(html)) { const h = read(html); if (/<meta name="robots" content="[^"]*noindex/.test(h)) return null; return { title: titleOf(h), desc: meta(h, 'description') }; }
  return null;
}
function guessType(t) { return /simulat/i.test(t) ? 'Simulation' : /benchmark/i.test(t) ? 'Benchmark' : 'Calculator'; }

export function loadBenchmarks() {
  const d = JSON.parse(read(path.join(PUB, 'shared', 'data', 'home-cities.json')));
  return {
    basis: d.basis,
    plants: d.plants.map(p => ({ id: p.id, name: p.name })),
    cities: d.cities.map(c => ({ id: c.id, name: c.name, E: d.plants.map(p => c.r[p.id]?.E ?? null) })),
  };
}

export function loadTools() {
  const areas = new Set([...dirs(PUB), ...dirs(PAGES)].filter(a => !NOT_AREAS.has(a)));
  const order = Object.keys(CUR.tools), cities = loadBenchmarks().cities.length, out = [];
  for (const area of areas) {
    const tools = new Set([...dirs(path.join(PUB, area)), ...dirs(path.join(PAGES, area))]);
    for (const tool of tools) {
      const href = `/${area}/${tool}/`, page = readToolPage(area, tool);
      if (!page || !page.title) continue;
      const c = CUR.tools[href] || {}, long = tidyTitle(page.title);
      out.push({
        href, area, longName: long,
        name: c.name || long,
        type: c.type || guessType(page.title),
        group: c.group || CUR.areaGroups[area] || area.replace(/-/g, ' ').replace(/^./, s => s.toUpperCase()),
        blurb: (c.blurb || firstSentence(page.desc)).replace('{cities}', cities),
        desc: page.desc,
        tags: c.tags || '',
      });
    }
  }
  const rank = t => { const i = order.indexOf(t.href); return i < 0 ? 1e3 : i; };
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

// pixel size of a .webp or .jpg in public/, for width/height attributes (no layout shift); null when unknown
export function imageSize(href) {
  try {
    const b = fs.readFileSync(path.join(PUB, href));
    if (b.toString('ascii', 0, 4) === 'RIFF') {
      const kind = b.toString('ascii', 12, 16);
      if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
      if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
      if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    }
    for (let i = 2; i < b.length;) {                       // JPEG: walk the markers to the frame header
      if (b[i] !== 0xff) return null;
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + len;
    }
  } catch { /* missing */ }
  return null;
}

// ---------- articles ----------
export function loadArticles(tools = loadTools()) {
  const dir = path.join(PUB, 'articles'), order = CUR.articleOrder || [], out = [];
  for (const slug of dirs(dir)) {
    const f = path.join(dir, slug, 'index.html'); if (!exists(f)) continue;
    const h = read(f), c = (CUR.articles || {})[slug] || {};
    const body = (h.match(/<article[\s\S]*?<\/article>/) || h.match(/<main[\s\S]*?<\/main>/) || [h])[0];
    const toolHref = ((h.match(/<p class="cta"><a [^>]*href="(?:\.\.\/)+([^"]+?)(?:index\.html)?"/) || [])[1]);
    const tool = toolHref && tools.find(t => t.href === '/' + toolHref);
    const thumb = `/shared/img/articles/thumb/${slug}.webp`, jpg = `/shared/img/articles/${slug}.jpg`;
    const img = exists(path.join(PUB, thumb)) ? thumb : exists(path.join(PUB, jpg)) ? jpg : null, size = img && imageSize(img);
    out.push({
      slug, href: `/articles/${slug}/`,
      title: c.title || titleOf(h), longTitle: titleOf(h), desc: meta(h, 'description'),
      date: (h.match(/"datePublished":"([^"]+)"/) || [])[1] || '',
      minutes: minutes(body),
      group: c.group || tool?.group || 'Data centers',
      tool: tool?.name || '', tags: c.tags || '',
      img, w: size?.[0] || null, h: size?.[1] || null,
      // very wide figures (screenshots of a tool) are shown whole instead of cropped
      wide: !!size && size[0] / size[1] > 2.4,
    });
  }
  // curated order first; new articles (not in the order list) lead, newest first, so fresh content is visible
  const rank = a => { const i = order.indexOf(a.slug); return i < 0 ? -1 : i; };
  return out.sort((a, b) => rank(a) - rank(b) || b.date.localeCompare(a.date));
}

// ---------- learning paths ----------
export function loadLearning() {
  const dir = path.join(PUB, 'learn'), out = [];
  for (const id of dirs(dir)) {
    const f = path.join(dir, id, 'index.html'); if (!exists(f)) continue;
    const h = read(f), c = (CUR.learn || {})[id] || {};
    const steps = [...h.matchAll(/class="rn rspine[^"]*"[^>]*><span class="rnum">(\d+)<\/span><span class="rt">([^<]+)<\/span>/g)].map(m => ({ n: +m[1], title: decode(m[2]) }));
    const lessons = dirs(path.join(dir, id)).filter(d => exists(path.join(dir, id, d, 'index.html'))).map(d => {
      const lh = read(path.join(dir, id, d, 'index.html')), lc = (c.lessons || {})[d] || {};
      const n = +((d.match(/^step-(\d+)/) || [])[1] || 0);
      const sections = [...lh.matchAll(/<h2 id="([^"]+)">(?:<span class="sn">[\d.]+<\/span>\s*)?([^<]+)/g)].map(m => ({ id: m[1], title: decode(m[2]).replace(/^\d+\.\s*/, '') }));
      const topics = lc.topics ? Object.entries(lc.topics).filter(([k]) => sections.some(s => s.id === k)).map(([id, label]) => ({ id, label }))
        : sections.slice(0, 5).map(s => ({ id: s.id, label: s.title }));
      const body = (lh.match(/<article[\s\S]*?<\/article>/) || lh.match(/<main[\s\S]*?<\/main>/) || [lh])[0];
      return { slug: d, n, href: `/learn/${id}/${d}/`, title: lc.title || titleOf(lh).replace(/^Step \d+:\s*/, ''), longTitle: titleOf(lh), desc: meta(lh, 'description'), minutes: minutes(body), sections, topics };
    }).sort((a, b) => a.n - b.n);
    // every roadmap step, marked with its lesson when the lesson is published
    const roadmap = steps.map(s => ({ ...s, lesson: lessons.find(l => l.n === s.n) || null }));
    out.push({ id, href: `/learn/${id}/`, title: c.title || titleOf(h), longTitle: titleOf(h), group: c.group || 'Data centers', lead: c.lead || firstSentence(meta(h, 'description')), desc: meta(h, 'description'), lessons, roadmap });
  }
  // the path with the most published lessons leads the home page
  return out.sort((a, b) => b.lessons.length - a.lessons.length);
}

// ---------- everything the search dialog can find ----------
export function searchIndex({ tools, articles, learning }) {
  const idx = [];
  for (const t of tools) idx.push({ n: t.name, t: t.type, g: t.group, h: t.href, k: [t.longName, t.desc, t.tags].join(' ') });
  // directory pages (the main navigation's destinations)
  idx.push({ n: 'All tools', t: 'Directory', g: 'Tools', h: '/tools/', k: 'calculators simulations benchmarks ' + tools.map(t => t.name).join(' ') });
  idx.push({ n: 'Benchmarks', t: 'Directory', g: 'Benchmarks', h: '/benchmarks/', k: 'climate cities cooling plant energy pPUE water CO2' });
  for (const p of learning) {
    idx.push({ n: p.title, t: 'Learning path', g: p.group, h: p.href, k: [p.longTitle, p.desc, ...p.roadmap.map(s => s.title)].join(' ') });
    for (const l of p.lessons) {
      idx.push({ n: `Step ${l.n} · ${l.title}`, t: 'Chapter', g: p.group, h: l.href, k: [l.longTitle, l.desc].join(' ') });
      for (const s of l.sections) idx.push({ n: s.title, t: `Step ${l.n} section`, g: p.group, h: `${l.href}#${s.id}`, k: l.title });
    }
  }
  for (const a of articles) idx.push({ n: a.title, t: 'Article', g: a.group, h: a.href, k: [a.longTitle, a.desc, a.tool, a.tags].join(' ') });
  return idx;
}

export const curation = CUR;
