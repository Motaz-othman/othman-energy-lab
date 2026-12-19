// Static header and footer menus.
// site.js builds the header and footer in the browser from empty placeholders
// (<header class="sitebar" data-root=".." data-page=".."></header>, <footer class="sitefoot" data-root=".."></footer>).
// Crawlers that do not run JavaScript then see no navigation. This step runs site.js itself in a sandbox with a
// minimal fake document, takes the markup it would write, and puts it into the placeholders of the built pages.
// In the browser site.js writes the same markup again, so what visitors see does not change; the menus are simply
// already there before the script runs. Because the markup comes from site.js, it cannot drift from it.
import fs from 'node:fs';
import vm from 'node:vm';

const HEADER_RE = /(<header class="sitebar"([^>]*)>)([\s\S]*?)(<\/header>)/;
const FOOTER_RE = /(<footer class="sitefoot"([^>]*)>)([\s\S]*?)(<\/footer>)/;
const attr = (attrs, name) => (attrs.match(new RegExp(`data-${name}="([^"]*)"`)) || [])[1];

/** Runs site.js for one page and returns the inner HTML it writes into the header and the footer. */
export function renderMenus(siteJs, { root = '', page } = {}) {
  const out = {};
  const el = (kind, dataset) => ({
    dataset, classList: { toggle() {}, add() {}, remove() {} },
    set innerHTML(v) { out[kind] = v; }, get innerHTML() { return out[kind] || ''; },
  });
  const header = el('header', { root, ...(page ? { page } : {}) });
  const footer = el('footer', { root });
  const noop = () => {};
  const document = {
    documentElement: { dataset: { style: 'own' }, classList: { add: noop, remove: noop } },   // skip the style loader
    querySelector: (s) => (s === 'header.sitebar' ? header : s === 'footer.sitefoot' ? footer : null),
    querySelectorAll: () => [],
    createElement: () => ({ dataset: {}, style: {} }),
    head: { appendChild: noop }, body: { appendChild: noop }, addEventListener: noop,
  };
  const ctx = {
    document, location: { search: '', hostname: 'build.local', pathname: '/' },
    URLSearchParams, addEventListener: noop, innerHeight: 800, scrollY: 0, console,
  };
  ctx.window = ctx;
  vm.runInNewContext(siteJs, ctx, { filename: 'site.js' });
  return out;
}

/** Fills the empty header and footer placeholders of one HTML document. Returns the new HTML (unchanged if none). */
export function fillMenus(html, siteJs) {
  let changed = html;
  const h = html.match(HEADER_RE);
  if (h && !h[3].trim()) {
    const m = renderMenus(siteJs, { root: attr(h[2], 'root') || '', page: attr(h[2], 'page') });
    changed = changed.replace(HEADER_RE, (_, open, _a, _in, close) => open + m.header + close);
  }
  const f = changed.match(FOOTER_RE);
  if (f && !f[3].trim()) {
    const m = renderMenus(siteJs, { root: attr(f[2], 'root') || '' });
    changed = changed.replace(FOOTER_RE, (_, open, _a, _in, close) => open + m.footer + close);
  }
  return changed;
}

/** Fills the menus in every built page. Returns the number of files changed. */
export function fillMenusInDir(files, siteJsPath) {
  const siteJs = fs.readFileSync(siteJsPath, 'utf8');
  let n = 0;
  for (const file of files) {
    const html = fs.readFileSync(file, 'utf8');
    const next = fillMenus(html, siteJs);
    if (next !== html) { fs.writeFileSync(file, next); n++; }
  }
  return n;
}
