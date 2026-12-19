// Home page behaviour: menu, directory and article filters, site search, recently opened, continue reading,
// hero switch (airflow 3D / cooling plant video), climate benchmark chart, and the on-demand 3D airflow preview.
const $ = id => document.getElementById(id);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const gtagEvent = (name, params) => { if (typeof window.gtag === 'function') window.gtag('event', name, params); };

// ---------- menu (phones) ----------
const menu = $('menu'), nav = $('nav');
function closeMenu() { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', 'Open menu'); }
menu.addEventListener('click', () => {
  const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open); menu.setAttribute('aria-expanded', String(open)); menu.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
});
nav.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menu.focus(); } });

// ---------- filters: directory and articles ----------
const ARTICLES_SHOWN = 6;
let expanded = false;
function applyFilter(catalog, choice) {
  $$('.filters button', catalog).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === choice)));
  const isArticles = catalog.id === 'articles';
  $$('.entry', catalog).forEach((a, i) => {
    a.hidden = choice === 'All' ? (isArticles && !expanded && i >= ARTICLES_SHOWN) : !(a.dataset.group === choice || a.dataset.type + 's' === choice);
  });
  if (isArticles) {
    catalog.classList.toggle('expanded', expanded || choice !== 'All');   // phones show four until expanded
    const more = $('more'); if (!more) return;
    more.hidden = choice !== 'All';
    more.textContent = expanded ? 'Show fewer articles ↑' : `Show all ${more.dataset.total} articles ↓`;
    more.setAttribute('aria-expanded', String(expanded));
  }
}
$$('.catalog').forEach(c => $$('.filters button', c).forEach(b => b.addEventListener('click', () => applyFilter(c, b.dataset.filter))));
const articles = $('articles');
$('more')?.addEventListener('click', () => { expanded = !expanded; applyFilter(articles, 'All'); if (!expanded) articles.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' }); });
applyFilter(articles, 'All');
$$('a[data-filter]').forEach(a => a.addEventListener('click', () => applyFilter($('directory'), a.dataset.filter)));

// ---------- local history: recently opened tools, last chapter topic ----------
const load = k => { try { return JSON.parse(localStorage.getItem('oel-' + k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem('oel-' + k, JSON.stringify(v)); } catch { /* private mode */ } };
const chapter = document.querySelector('.chapter'), chapterHref = chapter?.href;
function updateHistory() {
  const recent = $('recent'), hist = load('history') || [];
  const list = hist.map(h => $$('.directory a').find(a => a.href === h)).filter(Boolean);
  recent.replaceChildren(); recent.hidden = !list.length;
  if (list.length) {
    const label = document.createElement('span'); label.textContent = 'Recently opened'; recent.append(label);
    for (const el of list) { const a = document.createElement('a'); a.href = el.href; a.textContent = el.dataset.name; recent.append(a); }
  }
  const last = load('chapter');
  if (chapter && last && last.startsWith(chapterHref)) {
    const topic = $$('.topics a').find(a => a.href === last);
    chapter.href = last;
    $('continue').textContent = `Continue · ${topic?.dataset.topic || chapter.dataset.title}`;
  }
}
document.addEventListener('click', e => {
  const a = e.target.closest('a'); if (!a) return;
  if ($$('.directory a').some(el => el.href === a.href)) save('history', [a.href, ...(load('history') || []).filter(h => h !== a.href)].slice(0, 3));
  if (chapterHref && a.href.startsWith(chapterHref)) save('chapter', a.href);
});
updateHistory();

// ---------- site search ----------
const dialog = $('search'), input = $('query'), out = $('matches'), count = $('count');
let index = null, loading = null;
const getIndex = () => loading ||= fetch('/search-index.json').then(r => r.json()).then(d => (index = d)).catch(() => (index = []));
function runSearch() {
  if (!index) { count.textContent = 'Loading…'; getIndex().then(runSearch); return; }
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
let searchTimer;
input.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 80); });
input.addEventListener('keydown', e => {
  if (e.key === 'Enter') { const a = out.querySelector('a'); if (a) { gtagEvent('search', { search_term: input.value }); a.click(); } }
  if (e.key === 'ArrowDown') { e.preventDefault(); out.querySelector('a')?.focus(); }
});
out.addEventListener('keydown', e => {
  const links = $$('a', out), i = links.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); links[Math.min(i + 1, links.length - 1)]?.focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? links[i - 1] : input).focus(); }
});
out.addEventListener('click', e => { if (e.target.closest('a')) { gtagEvent('search', { search_term: input.value }); dialog.close(); } });
function openSearch() { closeMenu(); input.value = ''; dialog.showModal(); input.focus(); runSearch(); }
$$('.search').forEach(b => { b.addEventListener('click', openSearch); b.addEventListener('pointerenter', getIndex, { once: true }); b.addEventListener('focus', getIndex, { once: true }); });
$('closeSearch').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // click on the backdrop
document.addEventListener('keydown', e => {
  if (e.key === '/' && !dialog.open && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) { e.preventDefault(); openSearch(); }
});

// ---------- climate benchmarks ----------
const B = JSON.parse($('bench-data').textContent), city = $('city');
const fmt = v => (v / 1000).toFixed(2);
city.addEventListener('change', () => {
  const c = B.cities.find(x => x.id === city.value); if (!c) return;
  const rows = B.plants.map((p, i) => [p.name, c.E[i]]).filter(r => r[1] != null).sort((a, b) => a[1] - b[1]), max = rows[rows.length - 1][1];
  $('bars').innerHTML = rows.map(([n, e]) => `<div class="bar"><span>${n}</span><i style="width:${(100 * e / max).toFixed(1)}%"></i><b>${fmt(e)}</b></div>`).join('');
  $('compare').href = `/data-centers/cooling-plant/?city=${encodeURIComponent(c.id)}`;
  $('benchCity').textContent = c.name;
});

// ---------- hero: airflow 3D preview / cooling plant video ----------
const iso = $('iso'), plant = document.querySelector('.plant'), video = plant.querySelector('video'), simlink = document.querySelector('.simlink');
const caption = $('caption'), motion = $('motion'), layer = $('layer'), reset = $('reset'), actions = document.querySelector('.actions'), key = document.querySelector('.key');
const AIR = { href: simlink.getAttribute('href'), text: simlink.textContent };
let flow = null, starting = null;
// cheap capability test only: the WebGL context itself is created when the 3D view starts
const canWebGL = 'WebGL2RenderingContext' in window;
const saveData = navigator.connection?.saveData;

function startFlow() {
  if (starting) return starting;
  // WebGL can be present but disabled (settings, blocklisted GPU): check for a real context before any download
  let gl = null; try { gl = document.createElement('canvas').getContext('webgl2'); } catch { /* none */ }
  if (!gl) { actions.hidden = true; return (starting = Promise.resolve()); }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  starting = Promise.all([import('./flow3d.js'), fetch('/shared/data/home-flow.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })])
    .then(([m, data]) => { flow = m.mountFlow(iso, data); iso.classList.add('live'); actions.hidden = false; })
    .catch(() => { starting = null; actions.hidden = true; });
  return starting;
}
if (canWebGL && !saveData) {
  // The still image is the same view as the 3D model. The interactive model (three.js + 81 KB of flow data)
  // loads only on intent: pointer over or touching the model, focus on its controls, or Play / Show contours.
  // Nothing heavy runs on page load, and nothing at all for visitors who only scroll past.
  actions.hidden = false;
  const intent = () => { startFlow(); ['pointerenter', 'pointerdown', 'touchstart'].forEach(ev => iso.removeEventListener(ev, intent)); actions.removeEventListener('focusin', intent); };
  ['pointerenter', 'pointerdown'].forEach(ev => iso.addEventListener(ev, intent));
  iso.addEventListener('touchstart', intent, { passive: true });
  actions.addEventListener('focusin', intent);
} else actions.hidden = true;   // no WebGL 2 or data saver: the still image stays, no 3D download

motion.addEventListener('click', async () => {
  await startFlow(); if (!flow) return;
  const on = motion.getAttribute('aria-pressed') !== 'true';
  motion.setAttribute('aria-pressed', String(on)); motion.textContent = on ? 'Pause flow' : 'Play flow'; flow.setPlaying(on);
});
layer.addEventListener('click', async () => {
  await startFlow(); if (!flow) return;
  const on = layer.getAttribute('aria-pressed') !== 'true';
  layer.setAttribute('aria-pressed', String(on)); layer.textContent = on ? 'Hide contours' : 'Show contours'; flow.setContours(on);
  caption.textContent = on ? 'Temperature slice · 1.2 m' : caption.dataset.air;
});
reset.addEventListener('click', () => flow?.reset());

// the cooling plant video plays only while it is on screen and the tab is visible
let plantOn = false, videoSeen = false;
const syncVideo = () => { if (plantOn && videoSeen && !document.hidden && !RM) video.play().catch(() => {}); else video.pause(); };
new IntersectionObserver(es => { videoSeen = es[es.length - 1].isIntersecting; syncVideo(); }).observe(plant);
document.addEventListener('visibilitychange', syncVideo);

$$('.switch button').forEach((btn, n) => btn.addEventListener('click', () => {
  $$('.switch button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  const isPlant = n === 1;
  if (isPlant && motion.getAttribute('aria-pressed') === 'true') motion.click();
  plant.hidden = !isPlant; iso.hidden = isPlant; key.hidden = isPlant; actions.hidden = isPlant || !canWebGL || !!saveData;
  simlink.textContent = isPlant ? 'Open cooling selector ↗' : AIR.text;
  simlink.href = isPlant ? '/data-centers/cooling-plant/' : AIR.href;
  caption.textContent = isPlant ? caption.dataset.plant : layer.getAttribute('aria-pressed') === 'true' ? 'Temperature slice · 1.2 m' : caption.dataset.air;
  plantOn = isPlant; syncVideo();
}));
