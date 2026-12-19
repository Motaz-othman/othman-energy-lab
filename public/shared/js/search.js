// Site search, on every page. Loaded by site.js the first time the visitor opens search (header button, "/" key,
// or any element with data-search). Index: /search-index.json, built from the published pages (src/pages/search-index.json.js).
// GA4: a 'search' event with the search term when a result is chosen (live site only, through gtag).
(function () {
  if (window.OELSearch) return;
  const gtagEvent = (name, params) => { if (typeof window.gtag === 'function') window.gtag('event', name, params); };
  // the dialog is created and opened by site.js at the moment of the click, so text typed while this file loads is kept
  const dialog = document.getElementById('oel-search');
  if (!dialog) return;
  const input = dialog.querySelector('#oel-q'), out = dialog.querySelector('#oel-matches'), count = dialog.querySelector('#oel-count');
  let index = null, loading = null, timer, opener = null;
  const getIndex = () => loading || (loading = fetch('/search-index.json').then(r => r.json()).then(d => (index = d)).catch(() => (index = [])));

  function run() {
    if (!index) { count.textContent = 'Loading…'; getIndex().then(run); return; }
    const terms = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const hits = terms.length ? index.filter(r => { const s = `${r.n} ${r.t} ${r.g} ${r.k}`.toLowerCase(); return terms.every(t => s.includes(t)); })
      // names first, then the rest in index order (tools, learning, articles)
      .map((r, i) => [r, terms.every(t => r.n.toLowerCase().includes(t)) ? 0 : 1, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0])
      : index.filter(r => !/section$/.test(r.t));
    out.replaceChildren(); out.scrollTop = 0;
    count.textContent = hits.length ? `${hits.length} ${terms.length ? 'matching' : ''} resources`.replace('  ', ' ') : 'No match. Try a broader term such as cooling.';
    for (const r of hits.slice(0, 60)) {
      const li = document.createElement('li'), a = document.createElement('a'), small = document.createElement('small');
      a.href = r.h; small.textContent = `${r.t} · ${r.g}`; a.append(small, r.n); li.append(a); out.append(li);
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 80); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      clearTimeout(timer); if (index) run();                 // Enter right after typing: use the current text, not the last results
      const a = out.querySelector('a'); if (a) { gtagEvent('search', { search_term: input.value }); a.click(); }
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); out.querySelector('a')?.focus(); }
    if (e.key === 'Escape') { e.preventDefault(); dialog.close(); }   // one press closes (a search field would first clear its text)
  });
  out.addEventListener('keydown', e => {
    const links = [...out.querySelectorAll('a')], i = links.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); links[Math.min(i + 1, links.length - 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? links[i - 1] : input).focus(); }
  });
  out.addEventListener('click', e => { if (e.target.closest('a')) { gtagEvent('search', { search_term: input.value }); dialog.close(); } });
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // click on the backdrop
  dialog.addEventListener('close', () => { if (opener && document.contains(opener)) opener.focus(); opener = null; });
  // a page restored by Back shows the page as it was left, without the dialog
  addEventListener('pagehide', () => { if (dialog.open) dialog.close(); });

  window.OELSearch = {
    prefetch: getIndex,
    // site.js has already shown the dialog and cleared the field; keep whatever the visitor typed meanwhile
    open(from) { opener = from || opener; if (!dialog.open) dialog.showModal(); if (document.activeElement !== input && !out.contains(document.activeElement)) input.focus(); run(); },
  };
})();
