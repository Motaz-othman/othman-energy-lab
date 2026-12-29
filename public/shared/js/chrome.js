// Site header, footer and breadcrumbs: one template for every page.
// Used at build time by scripts/site-chrome.mjs, which writes the markup into each published page, and in the browser
// only as a fallback when a page was not stamped (astro dev). Plain script: no imports, works in Node and the browser.
//   kind    'home' | 'content' | 'tool'   (tool pages get the compact header with the breadcrumb inside it)
//   active  'tools' | 'benchmarks' | 'learn' | 'articles' | 'about' | ''
//   disciplines [{ label, href, tools: [{ name, href, type }] }]   (the Tools menu, grouped by discipline)
//   crumbs  [{ name, href }]  the last one is the current page (no href)
(function (root) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const NAME = 'OEnergy Lab';
  // 512 px source (logo.png) resized to the displayed size (39 CSS px at most): 1x, 2x and 3x WebP
  const LOGO = (s, lazy) => `<img src="/shared/img/logo-80.webp" srcset="/shared/img/logo-40.webp 1x, /shared/img/logo-80.webp 2x, /shared/img/logo-120.webp 3x" width="${s}" height="${s}" alt=""${lazy ? ' loading="lazy"' : ''} decoding="async">`;
  const SEARCH_ICON = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 7 7"/></svg>';
  const CHEVRON = '<svg class="oel-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const LINKS = [['benchmarks', 'Benchmarks', '/benchmarks/'], ['learn', 'Learn', '/learn/'], ['articles', 'Articles', '/articles/'], ['about', 'About', '/about/']];

  function crumbs(list, cls) {
    if (!list || !list.length) return '';
    const items = list.map((c, i) => i === list.length - 1 || !c.href
      ? `<li aria-current="page">${esc(c.name)}</li>`
      : `<li><a href="${esc(c.href)}">${esc(c.name)}</a></li>`).join('');
    return `<nav class="${cls}" aria-label="Breadcrumb"><ol>${items}</ol></nav>`;
  }

  function header(o) {
    const kind = o.kind || 'content', cur = id => (o.active === id ? ' aria-current="page"' : '');
    const groups = (o.disciplines || []).map(d => `<section><a class="oel-disc" href="${esc(d.href)}">${esc(d.label)}</a><ul>${
      d.tools.map(t => `<li><a href="${esc(t.href)}"${o.path === t.href ? ' aria-current="page"' : ''}>${esc(t.name)}<small>${esc(t.type)}</small></a></li>`).join('')}</ul></section>`).join('');
    const tools = `<div class="oel-dd"><button type="button" class="oel-ddb" aria-expanded="false" aria-controls="oel-tools"${o.active === 'tools' ? ' data-current' : ''}>Tools${CHEVRON}</button>
      <div class="oel-panel" id="oel-tools">${groups}<a class="oel-all" href="/tools/"${o.path === '/tools/' ? ' aria-current="page"' : ''}>View all tools <span aria-hidden="true">→</span></a></div></div>`;
    const nav = `<nav class="oel-nav" id="oel-nav" aria-label="Main">${tools}${LINKS.map(([id, l, h]) => `<a href="${h}"${cur(id)}>${l}</a>`).join('')}</nav>`;
    return `<header class="oel-head oel-${kind}"><div class="oel-row">
  <a class="oel-brand" href="/" aria-label="${NAME} home">${LOGO(39)}<span>${NAME}</span></a>
  ${kind === 'tool' ? crumbs(o.crumbs, 'oel-crumbs') : ''}
  ${nav}
  <button class="oel-search" type="button" aria-label="Search all resources" aria-keyshortcuts="/">${SEARCH_ICON}</button>
  <a class="oel-acct" href="/account/" data-acct${o.path === '/account/' ? ' aria-current="page"' : ''}>Sign in</a>
  <button class="oel-menu" type="button" aria-expanded="false" aria-controls="oel-nav" aria-label="Open menu"><span aria-hidden="true"></span></button>
</div></header>`;
  }

  function footer(o) {
    const disc = (o.disciplines || []).map(d => `<a href="${esc(d.href)}">${esc(d.label)}</a>`).join('');
    return `<footer class="oel-foot"><div class="oel-wrap">
  <div class="oel-cols">
    <div><a class="oel-brand" href="/">${LOGO(39, true)}<span>${NAME}</span></a>
    <p>Engineering simulation and design resources for HVAC, energy and data centers.</p></div>
    <section aria-label="Engineering"><b>Engineering</b><a href="/tools/">All tools</a>${disc}<a href="/benchmarks/">Benchmarks</a></section>
    <section aria-label="${NAME}"><b>${NAME}</b><a href="/about/">About</a><a href="/learn/">Learning paths</a><a href="/articles/">Articles</a><a href="/contact/">Contact</a></section>
  </div>
  <div class="oel-end">© ${o.year || new Date().getFullYear()} ${NAME}<a href="#top">Back to top ↑</a></div>
</div></footer>`;
  }

  // Tools menu model from the tool list (src/lib/home/content.mjs or /search-index.json): grouped by discipline
  // (the URL's first folder, e.g. /data-centers/), in the tool list's order. labels: { 'data-centers': 'Data Centers' }
  function disciplines(tools, labels) {
    const map = new Map();
    for (const t of tools) {
      const area = t.href.split('/')[1]; if (!area) continue;
      if (!map.has(area)) map.set(area, { label: labels[area] || area.replace(/-/g, ' ').replace(/\b./g, s => s.toUpperCase()), href: `/${area}/`, tools: [] });
      map.get(area).tools.push({ name: t.name, href: t.href, type: t.type });
    }
    return [...map.values()];
  }

  const api = { header, footer, crumbs, disciplines, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OELChrome = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
