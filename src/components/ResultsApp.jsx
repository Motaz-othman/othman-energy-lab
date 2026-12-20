// Cooling Plant Selector workspace (React island): viewport, results panel and console.
// The calculation runs in app.js (inputs, model, PDF / Excel). On every run it fires "oel:run"; this island reads the
// tool's state (P, RES, DES, RANK, SCEN, WX) and draws it. Nothing here calculates the plants: charts and tables show
// the model's own results (annual figures, hourly series summed by month), formatted for the screen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './rx.css';
import './lv.css';
import { G, fmt, MON, loopsOf, Live, Operation, Equipment, Energy, Timeline } from './cpViews.jsx';

export { Timeline };   // used by the tank tools

const readState = () => ({ P: G('P'), RES: G('RES'), DES: G('DES'), RANK: G('RANK'), SCEN: G('SCEN'), WX: G('WX'), t: Date.now() });
const WLf = () => ({ plenty: G('tseOn')?.() ? 'Within TSE allocation' : 'If TSE is available', limited: 'If TSE is limited', none: 'If there is no water' });
// compact names for the plant strip and charts (full name in the tooltip and the results panel)
const SH = { acc: 'Air-cooled', accfc: 'AC + dry coolers', acad: 'AC + adiabatic', adia: 'WC + adiabatic', wcc: 'WC + towers', hyb: 'WC + hybrid', wcdc: 'WC + dry coolers' };
// plant ID (fixed, outlined chip) and rank on the weighted score (#n): drawn differently so one is never read as the other
const Pid = ({ M, id }) => <span className="cp-pid" title={`Plant ID ${M.pid[id]}`}>{M.pid[id]}</span>;
const Rk = ({ M, id, plain }) => (M.rank[id] ? <span className={`cp-rk${plain ? ' p' : ''}`} title={`Rank ${M.rank[id]} on the weighted score`}><small>#</small>{M.rank[id]}</span> : plain ? <span className="cp-rk p n" title="Not ranked: not applicable">–</span> : null);

// ---------- workspace settings kept per browser ----------
const KEY = 'oel-cp-ws';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
function useKept(k, d) {
  const [v, setV] = useState(() => { const s = load()[k]; return s ?? d; });
  const set = (x) => { setV(x); try { localStorage.setItem(KEY, JSON.stringify({ ...load(), [k]: x })); } catch (e) { /* private mode */ } };
  return [v, set];
}
const useMq = (q) => { const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q), on = () => setM(mq.matches); mq.addEventListener?.('change', on); return () => mq.removeEventListener?.('change', on); }, [q]); return m; };

// ---------- units: charts convert their own numbers (data-nounits); the rest of the text is converted by units.js ----------
function useUnits() { const [, set] = useState(0); useEffect(() => { const on = () => set((x) => x + 1); addEventListener('oel:units', on); return () => removeEventListener('oel:units', on); }, []); }
const UF = (u) => {   // display factor and unit for an SI unit (no offsets: no temperatures in the charts)
  const U = typeof window !== 'undefined' && window.UNITS; if (!U || U.sys === 'si') return { f: 1, u };
  const m = String(U.text(`1000 ${u}`)).match(/^([\d,.]+)\s*(.*)$/); return m ? { f: parseFloat(m[1].replace(/,/g, '')) / 1000, u: m[2] } : { f: 1, u };
};
const niceStep = (x) => { const p = Math.pow(10, Math.floor(Math.log10(x || 1))), m = x / p; return p * (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10); };
const dec = (v) => (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
function useWidth() {
  const ref = useRef(null), [w, setW] = useState(0);
  useLayoutEffect(() => { const el = ref.current; if (!el) return undefined; const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  return [ref, w];
}

// ---------- ⓘ tooltip (hover, focus, tap) ----------
function Tip({ t, label = 'About this' }) {
  const [o, setO] = useState(false), ref = useRef(null), bub = useRef(null);
  useEffect(() => { if (!o) return undefined; const off = (e) => { if (!ref.current?.contains(e.target)) setO(false); }; const k = (e) => { if (e.key === 'Escape') setO(false); }, sc = () => setO(false);
    document.addEventListener('pointerdown', off); addEventListener('keydown', k); addEventListener('scroll', sc, true);
    return () => { document.removeEventListener('pointerdown', off); removeEventListener('keydown', k); removeEventListener('scroll', sc, true); }; }, [o]);
  // fixed bubble placed beside the ⓘ, kept inside the window (the panels scroll and would clip it)
  useLayoutEffect(() => { const b = bub.current, a = ref.current; if (!o || !b || !a) return; const r = a.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
    b.style.left = `${Math.min(Math.max(12, r.left - 14), innerWidth - w - 12)}px`; b.style.top = `${r.bottom + 8 + h > innerHeight - 8 ? r.top - h - 8 : r.bottom + 8}px`; }, [o]);
  return <span className="cp-tip" ref={ref} onMouseEnter={() => setO(true)} onMouseLeave={() => setO(false)}>
    <button type="button" className="cp-i" aria-label={label} aria-expanded={o} onClick={() => setO(true)} onFocus={() => setO(true)} onBlur={() => setO(false)}>i</button>
    {o && <span className="cp-tipb" role="tooltip" ref={bub}>{t}</span>}</span>;
}

// ---------- ranking state shared by the panels ----------
function useModel(st) {
  return useMemo(() => {
    if (!st || !st.RES) return null;
    const { RES, RANK, SCEN } = st, WL = WLf();
    const recIds = [...new Set(Object.keys(WL).map((w) => SCEN[w]).filter(Boolean))];
    const base = [...RANK, ...G('OPTIONS').map((o) => o.id).filter((id) => !RANK.includes(id))];
    const order = base;   // rank order on the weighted score, then the plants that are not applicable
    // plant ID: fixed for each plant (P1–P7, the model's plant order), never a position; rank: place on the weighted score (applicable plants only)
    const pid = Object.fromEntries(G('OPTIONS').map((o, i) => [o.id, `P${i + 1}`]));
    const rank = Object.fromEntries(RANK.map((id, i) => [id, i + 1]));
    const low = RANK.length ? RANK.reduce((m, id) => (RES[id].E < RES[m].E ? id : m), RANK[0]) : null;
    return { order, pid, rank, recIds, rec: SCEN.plenty || RANK[0] || null, low, WL };
  }, [st && st.t]);
}

// how firm the ranking is: #1 against #2, and whether #1 stays first when one priority counts 25 % or 50 % more or less
const CRIT = [['Electricity', 'E'], ['Water', 'W'], ['Peak power', 'peak'], ['Initial cost', 'capMid'], ['CO₂', 'co2']];
const LVL = { clear: ['Clear winner', 'v-clear'], lead: ['Leads', 'v-lead'], close: ['Close call', 'v-close'] };
function useVerdict(st) {
  return useMemo(() => {
    if (!st || !st.RES) return null;
    const { P, RES, DES, RANK } = st, score = G('score'), W = G('WEIGHTS');
    if (!score || !W || !RANK || RANK.length < 2) return null;
    const a = RANK[0], b = RANK[1], clone = () => Object.fromEntries(Object.entries(RES).map(([k, r]) => [k, { ...r }]));
    const flipsAt = (f) => { const fl = {};
      W.forEach((w) => { if (!P[w.id]) return; const l = w.l.replace(/ \(.*\)/, '').toLowerCase();
        [[1 + f, 'more'], [1 - f, 'less']].forEach(([m, t]) => { const r = score(clone(), { ...P, [w.id]: P[w.id] * m }, DES); if (r[0] && r[0] !== a) (fl[r[0]] = fl[r[0]] || []).push(`${l} counts ${f * 100} % ${t}`); }); });
      return fl; };
    const f25 = flipsAt(0.25), f50 = Object.keys(f25).length ? f25 : flipsAt(0.5);
    const lvl = Object.keys(f25).length ? 'close' : Object.keys(f50).length ? 'lead' : 'clear';
    const diff = CRIT.map(([l, k]) => { const x = RES[a][k], y = RES[b][k]; return [l, Math.abs(y) < 1e-9 ? (Math.abs(x) < 1e-9 ? 0 : null) : (x - y) / y * 100]; });
    return { a, b, gap: RES[a].score - RES[b].score, flips: lvl === 'clear' ? {} : f50, lvl, diff };
  }, [st && st.t]);
}
const pctTxt = (d) => (d == null ? 'vs none' : Math.abs(d) < 0.5 ? 'same' : d > 200 ? `×${fmt(1 + d / 100, 0)}` : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d), Math.abs(d) < 10 ? 1 : 0)} %`);

// notes of one plant (warnings and limits that the engineer must see)
function notesOf(st, id) {
  const { P, RES, DES } = st, r = RES[id], d = DES[id], mlc = G('mlcLim')?.();
  return [...r.warns, ...(d.warns || []).map((w) => (typeof w === 'string' ? w : '')).filter(Boolean),
    mlc != null && r.mlc > mlc ? `Exceeds the ASHRAE 90.4 maximum MLC (${r.mlc.toFixed(3)} > ${mlc.toFixed(2)}).` : '',
    r.dryH > 0 && !r.excluded ? `Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr.` : '',
    r.shortH > 0 && !r.excluded ? `Chillers short of capacity when dry: ${fmt(r.shortH)} h/yr (up to ${fmt((r.shortX - 1) * 100)} % over); size them for dry operation.` : ''].filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i).map((x) => (P && x.endsWith('.') ? x : `${x}.`));
}

// phones and tablets: a workspace (Compare, Results) is drawn the first time it is opened, then kept (state preserved)
function useSeenTabs() {
  const [seen, setSeen] = useState(() => ({ [document.getElementById('cpw')?.dataset.mtab || 'compare']: true }));
  useEffect(() => { const el = document.getElementById('cpw'); if (!el) return undefined;
    const mo = new MutationObserver(() => { const t = el.dataset.mtab; setSeen((x) => (x[t] ? x : { ...x, [t]: true })); }); mo.observe(el, { attributes: true, attributeFilter: ['data-mtab'] }); return () => mo.disconnect(); }, []);
  return seen;
}

// =====================================================================================================================
export default function ResultsApp() {
  const [st, setSt] = useState(() => (G('RES') ? readState() : null));
  const [pick, setPickS] = useState(null);
  const userPick = useRef(false);
  // views: Simulation | Comparison | Analysis (Energy, Water, Cost, Carbon); earlier saved view names open the matching view
  const [vt0, setVtab] = useKept('vtab', 'sim'), OLD = { sch: 'sim', energy: 'ana', water: 'ana', cost: 'ana', carbon: 'ana' };
  const vtab = OLD[vt0] || (VTABS.some(([k]) => k === vt0) ? vt0 : 'sim');
  const [atab, setAtab] = useKept('atab', ATABS.some(([k]) => k === vt0) ? vt0 : 'energy');
  const [smode, setSmode] = useKept('smode', 'op');
  const [ctab, setCtab] = useKept('ctab', 'table');
  const [con, setCon] = useKept('con', 'collapsed');
  const narrow = useMq('(max-width: 1023.98px)');
  const seen = useSeenTabs();
  useUnits();
  useEffect(() => { const on = () => setSt(readState()); window.addEventListener('oel:run', on); if (G('RES')) on(); return () => window.removeEventListener('oel:run', on); }, []);
  const M = useModel(st);
  // after a run: keep the plant the user opened; otherwise open the recommended plant (top of the ranking)
  useEffect(() => { if (!M) return; const keep = userPick.current && pick && st.RES[pick];
    const id = keep ? pick : (M.rec && st.RES[M.rec] ? M.rec : M.order.find((i) => st.RES[i])); if (id) { setPickS(id); G('setPick')?.(id); } }, [st && st.t]);
  const setPick = (id) => { userPick.current = true; setPickS(id); G('setPick')?.(id); };
  // the header menu opens console tabs (Assumptions, Diagnostics)
  useEffect(() => { const on = (e) => { setCtab(e.detail); if (con === 'collapsed') setCon('compact'); }; addEventListener('cpw:console', on); return () => removeEventListener('cpw:console', on); }, [con]);

  if (!st || !st.RES || !M) return <div className="cpw-main cp-loading"><div className="cp-load"><i aria-hidden="true" /><b>Loading the weather year</b><span>8,760 hours · 7 cooling plants</span></div></div>;
  const id = pick && st.RES[pick] ? pick : (M.rec || M.order[0]);
  const props = { st, M, pick: id, setPick };
  return (
    <div className={`cpw-main con-${narrow ? 'mobile' : con}`}>
      {(!narrow || seen.compare) && <Viewport {...props} vtab={vtab} setVtab={setVtab} atab={atab} setAtab={setAtab} smode={smode} setSmode={setSmode} narrow={narrow} />}
      {(!narrow || seen.results) && <ResultsPanel {...props} narrow={narrow} goCmp={() => { setVtab('cmp'); if (narrow) window.CPW?.tab?.('compare'); }} />}
      {(!narrow || seen.results) && <Console {...props} tab={ctab} setTab={(t) => { setCtab(t); if (con === 'collapsed') setCon('compact'); }} state={narrow ? 'mobile' : con} setState={setCon} />}
    </div>);
}

// =====================================================================================================================
// 4 · viewport: three views (Simulation | Comparison | Analysis) under one system selector
const VTABS = [['sim', 'Simulation'], ['cmp', 'Comparison'], ['ana', 'Analysis']];
const ATABS = [['energy', 'Energy'], ['water', 'Water'], ['cost', 'Cost'], ['carbon', 'Carbon']];
function Viewport({ st, M, pick, setPick, vtab, setVtab, atab, setAtab, smode, setSmode, narrow }) {
  const r = st.RES[pick];
  return (
    <section className="ws-vp" aria-label="Simulation, comparison and analysis">
      <div className="ws-vtb">
        <div className="ws-vtabs" role="tablist" aria-label="View">{VTABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={vtab === k} onClick={() => setVtab(k)}>{t}</button>)}</div>
        <span className="ws-sp" />
        {vtab === 'sim' && <span className="ws-seg cp-smode" role="group" aria-label="Schematic type">
          <button type="button" aria-pressed={smode === 'op'} onClick={() => setSmode('op')}>Operating</button>
          <button type="button" aria-pressed={smode === 'concept'} onClick={() => setSmode('concept')}>Concept</button></span>}
        {vtab === 'ana' && <span className="ws-seg cp-smode cp-atabs" role="group" aria-label="Analysis">
          {ATABS.map(([k, t]) => <button key={k} type="button" aria-pressed={atab === k} onClick={() => setAtab(k)}>{t}</button>)}</span>}
        <button type="button" className="ws-ib cp-max" onClick={() => window.CPW?.toggle('max')} title="Maximize the viewport (Esc restores)" aria-label="Maximize the viewport">
          <svg viewBox="0 0 16 16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></svg></button>
      </div>
      <div className="cp-ssbar"><SysSel st={st} M={M} pick={pick} setPick={setPick} /></div>
      <div className={`cp-vbody cp-v-${vtab}${vtab === 'sim' ? ` cp-s-${smode}` : ''}`}>
        {vtab === 'sim' && (smode === 'op'
          ? <><div className="cp-stamp s-calc"><b>Calculated</b> hourly simulation<span className="cp-stn"> of {r.o.name}</span> <Tip label="About the operating schematic" t="Operating conditions from the hourly simulation for the year, a month, a day or one hour. Year and month views show period totals, hours and averages; the day and hour views show hourly values. Select a piece of equipment for its details; Technical details lists every value. Fluid flow animates the running pipes; Time playback steps through the period. Ctrl + wheel or pinch to zoom; double-click or Fit for the whole drawing." /></div>
            {r.excluded && <div className="cp-alert a-bad cp-vx"><b>Not applicable</b>{r.excluded}</div>}
            <Live st={st} id={pick} /></>
          : <Concept st={st} id={pick} />)}
        {vtab === 'cmp' && <CompareView st={st} M={M} pick={pick} setPick={setPick} narrow={narrow} />}
        {vtab === 'ana' && atab === 'energy' && <EnergyTab st={st} M={M} pick={pick} setPick={setPick} />}
        {vtab === 'ana' && atab === 'water' && <WaterTab st={st} M={M} pick={pick} setPick={setPick} />}
        {vtab === 'ana' && atab === 'cost' && <CostTab st={st} M={M} pick={pick} setPick={setPick} />}
        {vtab === 'ana' && atab === 'carbon' && <CarbonTab st={st} M={M} pick={pick} setPick={setPick} />}
      </div>
    </section>);
}

// one compact selector for the cooling system shown in every view: ‹ P4 name #1 Recommended ▾ ›; the list shows the seven
// systems in rank order with their annual electricity and water, rank, recommended / lowest-energy marks and restrictions.
// Selecting only changes which calculated result is shown: nothing is recalculated.
function SysSel({ st, M, pick, setPick }) {
  useUnits();
  const [open, setOpen] = useState(false), ref = useRef(null), list = useRef(null), wu = UF('k m³/yr');
  const r = st.RES[pick], i = M.order.indexOf(pick), n = M.order.length, nR = st.RANK.length;
  const step = (d) => setPick(M.order[(i + d + n) % n]);
  const main = () => ref.current?.querySelector('.ss-main');
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') { setOpen(false); main()?.focus(); } };
    document.addEventListener('pointerdown', off); addEventListener('keydown', k);
    requestAnimationFrame(() => list.current?.querySelector('[aria-selected=true]')?.focus({ preventScroll: true }));
    return () => { document.removeEventListener('pointerdown', off); removeEventListener('keydown', k); };
  }, [open]);
  const choose = (id) => { setPick(id); setOpen(false); main()?.focus(); };
  const lkey = (e) => {
    const o = [...list.current.querySelectorAll('[role=option]')], j = o.indexOf(document.activeElement);
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) { e.preventDefault(); o[(j + d + o.length) % o.length].focus(); } else if (e.key === 'Home') { e.preventDefault(); o[0].focus(); } else if (e.key === 'End') { e.preventDefault(); o[o.length - 1].focus(); } else if (e.key === 'Tab') setOpen(false);
  };
  const tags = (id, short) => <>{id === M.rec && <span className="ss-tag t-rec">{short ? 'Rec' : 'Recommended'}</span>}{id === M.low && id !== M.rec && <span className="ss-tag t-low">{short ? 'Min E' : 'Lowest energy'}</span>}{st.RES[id].excluded && <span className="ss-tag t-x">Not applicable</span>}</>;
  return (
    <div className="ss" ref={ref}>
      <button type="button" className="ss-nav" aria-label="Previous system" title="Previous system" onClick={() => step(-1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg></button>
      <button type="button" className="ss-main" aria-haspopup="listbox" aria-expanded={open} title={`${r.o.name}: change system`}
        onClick={() => setOpen(!open)} onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); } }}>
        <span className="cp-vh">Cooling system: </span><Pid M={M} id={pick} /><span className="ss-name"><span className="ss-lg">{r.o.short}</span><span className="ss-sh">{SH[pick]}</span></span>
        <span className="ss-sp" />
        {M.rank[pick] ? <span className="ss-rk">#{M.rank[pick]}<small> of {nR}</small></span> : <span className="ss-rk n">not ranked</span>}
        <span className="ss-tags">{tags(pick)}</span>
        <svg className="ss-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
      </button>
      <button type="button" className="ss-nav" aria-label="Next system" title="Next system" onClick={() => step(1)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg></button>
      {open && <div className="ss-pop" role="listbox" aria-label="Cooling system" ref={list} onKeyDown={lkey} data-nounits>
        <div className="ss-hd" aria-hidden="true"><span>System</span><span>Electricity<small>GWh/yr</small></span><span>Water<small>{wu.u}</small></span><span>Rank</span></div>
        {M.order.map((id) => { const x = st.RES[id], w = (x.W / 1000) * wu.f;
          return <div key={id} role="option" tabIndex={-1} aria-selected={id === pick} className={`ss-opt${x.excluded ? ' x' : ''}`} onClick={() => choose(id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(id); } }}>
            <span className="ss-sys"><Pid M={M} id={id} /><span className="ss-on" title={x.o.name}>{x.o.short}</span></span>
            <span className="ss-n">{fmt(x.E / 1000, 1)}</span>
            <span className="ss-n">{x.W < 1 ? '0' : fmt(w, dec(w))}</span>
            <span className="ss-r">{M.rank[id] ? `#${M.rank[id]}` : '–'}</span>
            {(id === M.rec || id === M.low || x.excluded) && <span className="ss-ot">{tags(id)}{x.excluded && <span className="ss-why">{x.excluded}</span>}</span>}
          </div>; })}
      </div>}
    </div>);
}

// conceptual schematic: the arrangement of the selected plant (systems.js drawing), on a drawing sheet; the whole sheet
// fits the view by default, zoom in with the buttons or Ctrl + wheel / pinch, Fit (or double-click) returns to the whole sheet
const ZK = 1.4, ZMAX = 4;
function Concept({ st, id }) {
  const svg = useMemo(() => G('schematic')?.(id) || '', [id, st.t]);
  const r = st.RES[id], box = useRef(null), [z, setZ] = useState(1), zr = useRef(1), pin = useRef({ pts: new Map(), d: 0 });
  const zoomTo = (n, cx, cy) => { const el = box.current, z0 = zr.current, z1 = Math.min(ZMAX, Math.max(1, n)); if (!el || Math.abs(z1 - z0) < 1e-3) return;
    const b = el.getBoundingClientRect(), px = cx == null ? b.width / 2 : cx - b.left, py = cy == null ? b.height / 2 : cy - b.top, k = z1 / z0;
    const sx = (el.scrollLeft + px) * k - px, sy = (el.scrollTop + py) * k - py; zr.current = z1; setZ(z1);
    requestAnimationFrame(() => { el.scrollLeft = sx; el.scrollTop = sy; }); };
  useEffect(() => { const el = box.current; if (!el) return undefined;
    const wheel = (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomTo(zr.current * Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);
  const pd = (e) => { if (e.pointerType !== 'touch') return; const P = pin.current; P.pts.set(e.pointerId, [e.clientX, e.clientY]); if (P.pts.size === 2) { const [p, q] = [...P.pts.values()]; P.d = Math.hypot(p[0] - q[0], p[1] - q[1]); } };
  const pm = (e) => { const P = pin.current; if (!P.pts.has(e.pointerId)) return; P.pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (P.pts.size === 2 && P.d) { const [p, q] = [...P.pts.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]); zoomTo(zr.current * (d / P.d), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); P.d = d; } };
  const pu = (e) => { const P = pin.current; P.pts.delete(e.pointerId); if (P.pts.size < 2) P.d = 0; };
  return (<>
    <div className="cp-stamp s-concept"><b>Conceptual</b> arrangement<span className="cp-stn"> of {r.o.name}</span>: not to scale; values shown are the loop design temperatures entered <Tip label="About the concept schematic" t="Arrangement of the equipment and the supply / return paths for this plant, one row per cooling loop. It is not a calculated operating state: switch to Operating for the simulated temperatures, flows and power. Zoom with + and −, Ctrl + wheel or pinch; Fit or double-click shows the whole sheet." /></div>
    <div className="cp-zbar"><span className="bm-zoom" role="group" aria-label="Zoom the concept schematic">
      <button type="button" onClick={() => zoomTo(z / ZK)} disabled={z <= 1} aria-label="Zoom out">−</button>
      <output aria-live="polite">{Math.round(z * 100)} %</output>
      <button type="button" onClick={() => zoomTo(z * ZK)} disabled={z >= ZMAX} aria-label="Zoom in">+</button>
      <button type="button" onClick={() => zoomTo(1)} disabled={z <= 1}>Fit</button></span></div>
    <div className={`cp-sheet${z > 1 ? ' zoomed' : ''}`} ref={box} onDoubleClick={() => zoomTo(1)} onPointerDown={pd} onPointerMove={pm} onPointerUp={pu} onPointerCancel={pu}
      style={{ touchAction: z > 1 ? 'pan-x pan-y' : 'pan-y' }}>
      <div className="cp-sheetin" style={{ '--z': z }} dangerouslySetInnerHTML={{ __html: svg }} /></div>
  </>);
}

// ---------- charts: horizontal bars, one row per plant (values labelled, row selects the plant) ----------
const C = { ch: '#5b8def', fan: '#d9a441', pump: '#8592a3', term: '#4fb3a9', wat: '#4aa3df', dem: '#c9a03a', ref: '#c27bb4', band: '#9fb4c8' };
function HBars({ st, M, pick, setPick, segs, val, txt, unit, range, line, lineTxt, base = 0 }) {
  useUnits();
  const { f, u } = UF(unit);
  const rows = M.order.map((id) => { const r = st.RES[id], v = segs.map((s) => Math.max(0, s.v(r))); return { id, r, v, tot: val(r), rg: range ? range(r) : null }; });
  const top = Math.max(1e-9, ...rows.map((x) => Math.max(x.tot, x.rg ? x.rg[1] : 0)), line || 0) - base;
  const st0 = niceStep(top / 4), max = Math.ceil(top / st0 - 1e-9) * st0, ticks = []; for (let t = st0; t < max - 1e-9; t += st0) ticks.push(t);
  const px = (v) => `${Math.max(0, Math.min(100, ((v - base) / max) * 100))}%`;
  return (
    <div className="cb" data-nounits>
      {segs.length > 1 && <div className="cb-leg">{segs.map((s) => <span key={s.l}><i style={{ background: s.c }} />{s.l}</span>)}{range && <span><i className="cb-lband" />Range</span>}</div>}
      <ol className="cb-rows">{rows.map(({ id, r, v, tot, rg }) => {
        let acc = base;
        return (<li key={id}><button type="button" className={`cb-row${pick === id ? ' on' : ''}${r.excluded ? ' x' : ''}`} aria-pressed={pick === id} onClick={() => setPick(id)} title={r.o.name}>
          <span className="cb-no cp-pid">{M.pid[id]}</span><span className="cb-lab">{SH[id]}</span>
          <span className="cb-tr">{ticks.map((t) => <i key={t} className="cb-g" style={{ left: px(t + base) }} />)}
            {segs.map((s, k) => { const x0 = acc; acc += v[k]; return v[k] > 0 ? <span key={s.l} className="cb-b" style={{ left: px(x0), width: `calc(${px(acc)} - ${px(x0)})`, background: s.c }} /> : null; })}
            {rg && rg[1] > rg[0] * 1.001 && <span className="cb-rg" style={{ left: px(rg[0]), width: `calc(${px(rg[1])} - ${px(rg[0])})` }} />}
            {line > 0 && <i className="cb-lim" style={{ left: px(line) }} />}</span>
          <span className="cb-v">{txt ? txt(r, f, u) : `${fmt(tot * f, dec(tot * f))}`}</span></button></li>); })}
      </ol>
      <div className="cb-ax"><span>{base ? fmt(base, 1) : '0'}</span><span className="cb-u">{u}</span><span>{fmt((max + base) * f, dec((max + base) * f))}</span></div>
      {line > 0 && <div className="cb-limk"><i />{lineTxt}</div>}
    </div>);
}

// monthly columns of the selected plant, from its hourly series (sum of both loops)
function monthly(st, id, keys) {
  const { RES, WX } = st, r = RES[id], hs = 8760 / WX.T.length, out = keys.map(() => new Array(12).fill(0));
  (r.ser || []).forEach((S) => { for (let h = 0; h < WX.T.length; h++) { const m = WX.mon[h]; keys.forEach((k, j) => { out[j][m] += k(S, h); }); } });
  return out.map((a) => a.map((x) => (x * hs) / 1000));
}
function Columns({ data, segs, unit, d = 0 }) {
  useUnits();
  const [ref, w] = useWidth(), { f, u } = UF(unit);
  const tot = MON.map((_, m) => data.reduce((s, a) => s + a[m], 0) * f), top = Math.max(1e-9, ...tot), s0 = niceStep(top / 3), max = Math.ceil(top / s0 - 1e-9) * s0;
  const H = 164, L = 54, B = 18, cw = Math.max(0, (w - L - 4) / 12), y = (v) => 20 + (H - B - 20) * (1 - v / max), ticks = []; for (let t = 0; t <= max + 1e-9; t += s0) ticks.push(t);
  return (
    <div className="cc" ref={ref} data-nounits>
      {segs.length > 1 && <div className="cb-leg">{segs.map((s) => <span key={s.l}><i style={{ background: s.c }} />{s.l}</span>)}</div>}
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`Monthly values, ${u}`}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={w} y1={y(t)} y2={y(t)} className="cc-g" /><text x={L - 6} y={y(t) + 4} textAnchor="end" className="cc-t">{fmt(t, s0 < 1 ? 1 : 0)}</text></g>)}
        {MON.map((mn, m) => { let acc = 0; const x = L + m * cw + cw * 0.18, bw = cw * 0.64;
          return <g key={mn}>{data.map((a, j) => { const v = a[m] * f, y0 = y(acc), y1 = y(acc + v); acc += v; return v > 0 ? <rect key={j} x={x} width={bw} y={y1} height={Math.max(0, y0 - y1)} fill={segs[j].c} /> : null; })}
            <title>{`${mn}: ${fmt(tot[m], d)} ${u}`}</title><text x={x + bw / 2} y={H - 4} textAnchor="middle" className="cc-t">{mn}</text></g>; })}
        <text x={4} y={12} className="cc-t cc-u">{u}</text>
      </svg>}
    </div>);
}
const Pane = ({ t, sub, tip, children, wide }) => <section className={`cp-pane${wide ? ' w' : ''}`}><h3>{t}{sub && <small>{sub}</small>}{tip && <Tip t={tip} />}</h3>{children}</section>;

function EnergyTab({ st, M, pick, setPick }) {
  const { P } = st, r = st.RES[pick], p = { st, M, pick, setPick };
  const mo = useMemo(() => monthly(st, pick, [(S, h) => S.Pc[h], (S, h) => S.Pf[h], (S, h) => S.P[h] - S.Pc[h] - S.Pf[h]]), [pick, st.t]);
  return (<div className="cp-grid">
    <Pane wide t="Annual cooling electricity" sub={`by component · usual operating load ${fmt(P.lf * 100)} %`}>
      <HBars {...p} unit="GWh/yr" val={(x) => x.E / 1000} segs={[{ l: 'Chiller compressors', c: C.ch, v: (x) => x.Ec / 1000 }, { l: 'Heat-rejection fans', c: C.fan, v: (x) => x.Ef / 1000 }, { l: 'Pumps', c: C.pump, v: (x) => x.Ep / 1000 }, { l: 'CDU pumps + fan walls', c: C.term, v: (x) => x.Et / 1000 }]}
        txt={(x) => `${fmt(x.E / 1000, 1)}`} /></Pane>
    <Pane t="Peak electrical power" sub="100 % IT load · design case"><HBars {...p} unit="MW" val={(x) => x.peak / 1000} segs={[{ l: 'Peak', c: C.ch, v: (x) => x.peak / 1000 }]} txt={(x) => fmt(x.peak / 1000, 2)} /></Pane>
    <Pane t="Annual pPUE (cooling)" sub="(IT + cooling) ÷ IT" tip="Cooling partial PUE over the year at the usual operating load. Cooling plant only: UPS and electrical losses are not included.">
      <HBars {...p} unit="pPUE" base={1} val={(x) => x.ppue} segs={[{ l: 'pPUE', c: C.term, v: (x) => x.ppue - 1 }]} txt={(x) => x.ppue.toFixed(3)} /></Pane>
    <Pane wide t={`${SH[pick]}: electricity by month`} sub={`MWh · from the hourly simulation · year ${fmt(r.E / 1000, 1)} GWh`}>
      <Columns unit="MWh" data={mo} segs={[{ l: 'Chiller compressors', c: C.ch }, { l: 'Heat-rejection fans', c: C.fan }, { l: 'Pumps, CDU pumps and fan walls', c: C.pump }]} /></Pane>
  </div>);
}
function WaterTab({ st, M, pick, setPick }) {
  const { P } = st, r = st.RES[pick], p = { st, M, pick, setPick };
  const mo = useMemo(() => monthly(st, pick, [(S, h) => S.W[h]]), [pick, st.t]);
  const wet = M.order.some((i) => st.RES[i].W >= 1);
  return (<div className="cp-grid">
    <Pane wide t="Annual water" sub={`k m³/yr · usual operating load ${fmt(P.lf * 100)} %`} tip="Make-up water of the cooling towers (evaporation and blowdown) or the adiabatic pads. The range on tower plants is the evaporation factor band, 0.15–0.27 % per kelvin of range.">
      <HBars {...p} unit="k m³/yr" val={(x) => x.W / 1000} range={(x) => [x.Wlo / 1000, x.Whi / 1000]} segs={[{ l: 'Water', c: C.wat, v: (x) => x.W / 1000 }]}
        line={P.tseYr > 0 ? P.tseYr / 1000 : 0} lineTxt="TSE per year" txt={(x, f) => (x.W < 1 ? '0' : fmt((x.W / 1000) * f, dec((x.W / 1000) * f)))} /></Pane>
    <Pane t="Peak-day water" sub="m³/day · 100 % IT load"><HBars {...p} unit="m³/day" val={(x) => x.Wday} segs={[{ l: 'Peak day', c: C.wat, v: (x) => x.Wday }]} line={P.tseDay > 0 ? P.tseDay : 0} lineTxt="TSE per day"
      txt={(x, f) => (x.Wday < 1 ? '0' : fmt(x.Wday * f))} /></Pane>
    <Pane t="Annual WUE" sub="site water ÷ IT energy"><HBars {...p} unit="L/kWh" val={(x) => x.wue} segs={[{ l: 'WUE', c: C.wat, v: (x) => x.wue }]} txt={(x, f) => (x.W < 1 ? '0' : (x.wue * f).toFixed(2))} /></Pane>
    <Pane wide t={`${SH[pick]}: water by month`} sub={r.W < 1 ? 'no water use' : `m³ · from the hourly simulation`}>
      {wet && r.W >= 1 ? <Columns unit="m³" data={mo} segs={[{ l: 'Water', c: C.wat }]} /> : <p className="cp-none">{r.o.name} uses no water.</p>}</Pane>
  </div>);
}
function CostTab({ st, M, pick, setPick }) {
  const { P } = st, p = { st, M, pick, setPick }, pay = G('payback');
  return (<div className="cp-grid">
    <Pane wide t="Annual running cost of cooling" sub={`M$/yr · electricity ${P.tE} $/kWh · water ${P.tW} $/m³ · demand ${P.tD} $/kW-month`}>
      <HBars {...p} unit="M$/yr" val={(x) => x.run / 1e6} segs={[{ l: 'Electricity', c: C.ch, v: (x) => x.costE / 1e6 }, { l: 'Water', c: C.wat, v: (x) => x.costW / 1e6 }, { l: 'Demand charge', c: C.dem, v: (x) => x.costD / 1e6 }]} txt={(x) => fmt(x.run / 1e6, 2)} /></Pane>
    <Pane t="Initial cost (estimate)" sub={`M$ · low – high · redundancy ${fmt(P.red * 100)} %`} tip="Indicative equipment cost from the rates per kW (inputs); excludes building works, electrical and controls.">
      <HBars {...p} unit="M$" val={(x) => x.capHi / 1e6} segs={[{ l: 'Low', c: 'transparent', v: (x) => x.capLo / 1e6 }]} range={(x) => [x.capLo / 1e6, x.capHi / 1e6]} txt={(x) => `${fmt(x.capLo / 1e6, 1)}–${fmt(x.capHi / 1e6, 1)}`} /></Pane>
    <Pane t="Payback against air-cooled chillers" sub="extra initial cost ÷ running cost saved">
      <table className="cp-tt"><tbody>{M.order.map((id) => { const r = st.RES[id], pb = pay ? pay(r) : null;
        return <tr key={id} className={`${pick === id ? 'on' : ''}${r.excluded ? ' x' : ''}`} onClick={() => setPick(id)}><td className="cb-no"><Pid M={M} id={id} /></td><th>{SH[id]}</th><td>{pb ? pb.txt : '–'}</td></tr>; })}</tbody></table></Pane>
  </div>);
}
function CarbonTab({ st, M, pick, setPick }) {
  const { P } = st, p = { st, M, pick, setPick }, ref = (G('REFRIGERANTS') || {})[P.refr];
  return (<div className="cp-grid">
    <Pane wide t="Annual CO₂ emissions" sub={`kt CO₂e/yr · grid ${(+P.ef).toFixed(3)} kg CO₂/kWh${ref ? ` · ${ref.name}, leak ${fmt(P.leak * 100, 1)} %/yr` : ''}`} tip="Electricity × grid emission factor, plus water × the energy to supply it × the grid factor, plus refrigerant leakage × GWP. The range covers the water-supply carbon band where the utility publishes one.">
      <HBars {...p} unit="kt/yr" val={(x) => x.co2 / 1000} range={(x) => [x.co2Lo / 1000, x.co2Hi / 1000]} segs={[{ l: 'Electricity', c: C.ch, v: (x) => x.co2E / 1000 }, { l: 'Water supply', c: C.wat, v: (x) => x.co2W / 1000 }, { l: 'Refrigerant', c: C.ref, v: (x) => x.co2R / 1000 }]} txt={(x) => fmt(x.co2 / 1000, 1)} /></Pane>
    <Pane t="Carbon intensity" sub="kg CO₂e per MWh of IT energy"><HBars {...p} unit="kg/MWh" val={(x) => x.co2IT} segs={[{ l: 'Intensity', c: C.ch, v: (x) => x.co2IT }]} txt={(x) => fmt(x.co2IT, 1)} /></Pane>
    <Pane t="Refrigerant leakage" sub="t CO₂e/yr · charge × leak rate × GWP"><HBars {...p} unit="t/yr" val={(x) => x.co2R} segs={[{ l: 'Refrigerant', c: C.ref, v: (x) => x.co2R }]} txt={(x) => fmt(x.co2R)} /></Pane>
  </div>);
}

// comparison: one sortable engineering table of all systems, two or three of them side by side against a chosen baseline,
// and the electricity / water trade-off. Lower is better for every quantity compared; the best applicable value in each
// column is marked with ✓ (not by colour alone). Percentages are left out where the baseline is zero.
const CMP = [
  { k: 'E', l: 'Electricity', u: 'GWh/yr', v: (r) => r.E / 1000, d: 1 },
  { k: 'ppue', l: 'pPUE', u: 'cooling', v: (r) => r.ppue, d: 3, fix: true },
  { k: 'W', l: 'Water', u: 'k m³/yr', v: (r) => r.W / 1000, wat: true },
  { k: 'run', l: 'Operating cost', u: 'M$/yr', v: (r) => r.run / 1e6, d: 2 },
  { k: 'cap', l: 'Initial cost', u: 'M$', v: (r) => r.capMid / 1e6, d: 1, rng: (r) => `${fmt(r.capLo / 1e6, 1)}–${fmt(r.capHi / 1e6, 1)}` },
  { k: 'co2', l: 'CO₂', u: 'kt/yr', v: (r) => r.co2 / 1000, d: 1 }];
const SBS = [...CMP.slice(0, 1), { k: 'peak', l: 'Peak power', u: 'MW', v: (r) => r.peak / 1000, d: 2 }, ...CMP.slice(1, 3),
  { k: 'Wday', l: 'Peak-day water', u: 'm³/day', v: (r) => r.Wday, d: 0, watd: true }, { k: 'wue', l: 'WUE', u: 'L/kWh', v: (r) => (r.W < 1 ? 0 : r.wue), d: 2, fix: true }, ...CMP.slice(3)];
function useCmpUnits() { useUnits(); const wu = UF('k m³/yr'), wd = UF('m³/day'), wl = UF('L/kWh'); return (c) => (c.wat ? wu : c.watd ? wd : c.k === 'wue' ? wl : { f: 1, u: c.u }); }
const show = (c, x, f) => (c.wat && x < 0.001 ? '0' : c.fix ? (x * f).toFixed(c.d) : fmt(x * f, c.d ?? dec(x * f)));
function CompareView({ st, M, pick, setPick, narrow }) {
  const { RES, RANK, WX, P } = st, U = useCmpUnits();
  const [sort, setSort] = useState(null);
  const [sel0, setSel] = useKept('cmpSel', null), [base0, setBase] = useKept('cmpBase', null);
  const valid = (a) => (Array.isArray(a) ? a.filter((id) => RES[id]).slice(0, 3) : []);
  const sel = valid(sel0).length >= 2 ? valid(sel0) : [...new Set([M.rec, RANK[1], M.low].filter(Boolean))].slice(0, 2);
  const base = sel.includes(base0) ? base0 : sel.includes(M.rec) ? M.rec : sel[0];
  const toggle = (id) => { const on = sel.includes(id); if (on && sel.length <= 2) return; setSel(on ? sel.filter((x) => x !== id) : [...sel.slice(-2), id]); };
  let rows = M.order;
  if (sort) { const c = CMP.find((x) => x.k === sort[0]); rows = [...rows].sort((a, b) => (sort[0] === 'rank' ? ((M.rank[a] || 99) - (M.rank[b] || 99)) : c.v(RES[a]) - c.v(RES[b])) * sort[1]); }
  const best = Object.fromEntries(CMP.map((c) => [c.k, RANK.length ? Math.min(...RANK.map((i) => c.v(RES[i]))) : null]));
  const isBest = (c, r) => !r.excluded && best[c.k] != null && c.v(r) <= best[c.k] * (1 + 1e-6) + 1e-9;
  const sortBy = (k) => setSort(sort && sort[0] === k ? (sort[1] === 1 ? [k, -1] : null) : [k, 1]);
  const ar = (k) => (sort && sort[0] === k ? (sort[1] === 1 ? '▲' : '▼') : '');
  const fns = [], fnOf = {};
  M.order.forEach((id) => { const r = RES[id]; [r.excluded ? `Not applicable: ${r.excluded}.` : '', ...notesOf(st, id)].filter(Boolean).forEach((n) => { const k = fns.length + 1; fns.push([id, n, k]); (fnOf[id] = fnOf[id] || []).push(k); }); });
  const s = WX.station;
  return (<div className="cp-grid" data-nounits>
    <Pane wide t="All cooling systems" sub={`${WX.name} · usual operating load ${fmt(P.lf * 100)} % · lower is better in every column`} tip="Sort by any column. ✓ marks the best value among the applicable systems. Tick two or three systems for the side-by-side comparison; select a row to show that system in every view.">
      <div className="cp-tscroll" tabIndex={0} role="region" aria-label="All cooling systems"><table className="cp-sched cp-cmpt">
        <thead><tr><th className="c-ck"><span className="cp-vh">Side by side</span></th>
          <th className="c-rk" aria-sort={sort && sort[0] === 'rank' ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'}><button type="button" onClick={() => sortBy('rank')}>Rank<span className="c-ar">{ar('rank')}</span></button></th>
          <th className="c-sys">System</th>
          {CMP.map((c) => { const uu = U(c); return <th key={c.k} aria-sort={sort && sort[0] === c.k ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'}>
            <button type="button" onClick={() => sortBy(c.k)}>{c.l}<small>{uu.u}</small><span className="c-ar">{ar(c.k)}</span></button></th>; })}
          <th className="c-lim">Design limitations</th></tr></thead>
        <tbody>{rows.map((id) => { const r = RES[id], on = sel.includes(id);
          return <tr key={id} className={`${pick === id ? 'on' : ''}${r.excluded ? ' x' : ''}`} onClick={() => setPick(id)}>
            <td className="c-ck"><button type="button" className="cp-ck" aria-pressed={on} disabled={on && sel.length <= 2} onClick={(e) => { e.stopPropagation(); toggle(id); }} aria-label={`${on ? 'Remove' : 'Add'} ${M.pid[id]} ${r.o.short} ${on ? 'from' : 'to'} the side-by-side comparison`} title={on && sel.length <= 2 ? 'At least two systems are compared' : on ? 'Remove from side by side' : sel.length >= 3 ? 'Add (replaces the oldest of three)' : 'Add to side by side'}>{on ? '✓' : ''}</button></td>
            <td className="c-rk"><Rk M={M} id={id} plain /></td>
            <td className="c-sys" title={r.o.name}><Pid M={M} id={id} /><span className="c-snm">{SH[id]}</span>{id === M.rec && <span className="ss-tag t-rec">Rec</span>}{id === M.low && <span className="ss-tag t-low">Min E</span>}</td>
            {CMP.map((c) => { const uu = U(c), b = isBest(c, r); return <td key={c.k} className={b ? 'best' : undefined}>{c.rng ? c.rng(r) : show(c, c.v(r), uu.f)}{b && <span className="c-best" title="Best among the applicable systems">✓</span>}</td>; })}
            <td className={`c-lim${r.excluded ? ' bad' : ''}`}>{r.excluded ? r.excluded : fnOf[id] ? <>see note{fnOf[id].length > 1 ? 's' : ''} {fnOf[id].join(', ')}</> : '–'}</td></tr>; })}
        </tbody></table></div>
      {fns.length > 0 && <ol className="cp-fn">{fns.map(([id, n, k]) => <li key={k} value={k} className={RES[id].excluded ? 'x' : ''}><b><Pid M={M} id={id} />{SH[id]}:</b> {n}</li>)}</ol>}
      <p className="cp-basis">Weather: {WX.name}{s ? `, ${s.station} (WMO ${s.wmo}), TMYx ${s.period}` : WX.synthetic ? ', approximate year from monthly normals' : ', uploaded weather file'} · {fmt(WX.T.length)} h · initial cost sorted and compared at the middle of its range · peak power and peak-day water at 100 % IT load · model v2026.12</p>
    </Pane>
    <Pane wide t="Side by side" sub={`${sel.length} systems · differences against the baseline`} tip="Absolute and percentage differences against the baseline system. ▼ lower (better) and ▲ higher than the baseline; percentages are not shown where the baseline value is zero.">
      <div className="cp-sbsb"><span className="cp-sbl">Baseline</span><span className="ws-seg cp-base" role="group" aria-label="Baseline system">{sel.map((id) => <button key={id} type="button" aria-pressed={base === id} onClick={() => setBase(id)}>{M.pid[id]}<span className="cp-bn"> {SH[id]}</span></button>)}</span></div>
      <div className="cp-tscroll" tabIndex={0} role="region" aria-label="Side by side"><table className="cp-sbs">
        <thead><tr><th className="c-m">Quantity</th>{sel.map((id) => <th key={id} className={id === base ? 'bl' : undefined}><span className="cp-sbh"><Pid M={M} id={id} /><span>{SH[id]}</span></span>
          <small>{M.rank[id] ? `rank #${M.rank[id]}` : 'not applicable'}{id === M.rec ? ' · recommended' : ''}{id === M.low ? ' · lowest energy' : ''}{id === base ? ' · baseline' : ''}</small></th>)}</tr></thead>
        <tbody>{SBS.map((c) => { const uu = U(c), bv = c.v(RES[base]);
          return <tr key={c.k}><th className="c-m">{c.l}<small>{uu.u}</small></th>{sel.map((id) => { const r = RES[id], x = c.v(r), dx = x - bv, rel = Math.abs(bv) < 1e-9 ? null : (dx / bv) * 100, same = Math.abs(dx) <= Math.max(1e-9, Math.abs(bv) * 0.0005);
            return <td key={id} className={id === base ? 'bl' : undefined}><b>{c.rng ? c.rng(r) : show(c, x, uu.f)}</b>
              {id === base ? <small className="d">baseline</small> : same ? <small className="d">same</small>
                : <small className={`d ${dx < 0 ? 'lo' : 'hi'}`}>{dx < 0 ? '▼' : '▲'} {dx > 0 ? '+' : '−'}{show(c, Math.abs(dx), uu.f)}{rel != null ? ` (${dx > 0 ? '+' : '−'}${fmt(Math.abs(rel), Math.abs(rel) < 10 ? 1 : 0)} %)` : ''}</small>}</td>; })}</tr>; })}
          <tr><th className="c-m">Applicability</th>{sel.map((id) => { const r = RES[id], nn2 = notesOf(st, id).length; return <td key={id} className={`${id === base ? 'bl ' : ''}${r.excluded ? 's-bad' : ''}`}>{r.excluded ? r.excluded : nn2 ? `${nn2} engineering note${nn2 > 1 ? 's' : ''}` : 'no restrictions'}</td>; })}</tr>
        </tbody></table></div>
    </Pane>
    <Pane wide t="Electricity against water" sub="annual · lower left uses less of both" tip="Each point is one system, labelled with its plant ID (P1–P7). Systems that are not applicable are drawn hollow.">
      <Scatter st={st} M={M} pick={pick} setPick={setPick} /></Pane>
  </div>);
}
function Scatter({ st, M, pick, setPick }) {
  useUnits();
  const [ref, w] = useWidth(), { RES } = st, wu = UF('k m³/yr');
  const pts = M.order.map((id) => ({ id, r: RES[id], x: RES[id].E / 1000, y: (RES[id].W / 1000) * wu.f }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(1e-9, ...ys);
  const sx0 = niceStep((x1 - x0) / 4 || 1), xa = Math.floor(x0 / sx0) * sx0, xb = Math.ceil(x1 / sx0) * sx0 + (x1 === x0 ? sx0 : 0), sy = niceStep(y1 / 3), yb = Math.ceil(y1 / sy) * sy;
  const H = 240, L = 58, R = 16, T = 24, B = 34, X = (v) => L + ((v - xa) / (xb - xa || 1)) * (w - L - R), Y = (v) => T + (1 - v / yb) * (H - T - B);
  const xt = []; for (let t = xa; t <= xb + 1e-9; t += sx0) xt.push(t); const yt = []; for (let t = 0; t <= yb + 1e-9; t += sy) yt.push(t);
  return (<div className="cc" ref={ref} data-nounits>{w > 0 && <svg width={w} height={H} role="group" aria-label="Annual electricity against annual water, one point per plant">
    {xt.map((t) => <g key={'x' + t}><line x1={X(t)} x2={X(t)} y1={T} y2={H - B} className="cc-g" /><text x={X(t)} y={H - B + 15} textAnchor="middle" className="cc-t">{fmt(t, sx0 < 1 ? 1 : 0)}</text></g>)}
    {yt.map((t) => <g key={'y' + t}><line x1={L} x2={w - R} y1={Y(t)} y2={Y(t)} className="cc-g" /><text x={L - 6} y={Y(t) + 4} textAnchor="end" className="cc-t">{fmt(t, sy < 1 ? 1 : 0)}</text></g>)}
    <text x={(L + w - R) / 2} y={H - 4} textAnchor="middle" className="cc-t cc-u">Electricity, GWh/yr</text>
    <text x={4} y={11} className="cc-t cc-u">Water, {wu.u}</text>
    {pts.map((p) => <g key={p.id} className={`sc-p${pick === p.id ? ' on' : ''}${p.r.excluded ? ' x' : ''}`} onClick={() => setPick(p.id)} role="button" tabIndex={0} aria-label={`${p.r.o.name}: ${fmt(p.x, 1)} GWh/yr, ${fmt(p.y)} ${wu.u}`}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPick(p.id); } }}>
      <circle cx={X(p.x)} cy={Y(p.y)} r={pick === p.id ? 8 : 6} /><text x={X(p.x) + 10} y={Y(p.y) - 8} className="sc-l">{M.pid[p.id]}</text></g>)}
  </svg>}</div>);
}

// =====================================================================================================================
// 5 · results panel: recommended system, the selected system's annual performance (against the recommendation when it is
// another system), warnings and limits; scoring, sensitivity, alternatives, ranking and secondary figures in Technical details
const dPct = (x, b) => (Math.abs(b) < 1e-9 ? (Math.abs(x) < 1e-9 ? 0 : null) : ((x - b) / b) * 100);
function ResultsPanel({ st, M, pick, setPick, narrow, goCmp }) {
  const { P, RES, RANK, SCEN, WX } = st, v = useVerdict(st), rec = M.rec ? RES[M.rec] : null, r = RES[pick], mlc = G('mlcLim')?.(), det = useRef(null);
  useUnits(); const wu = UF('k m³/yr');
  const W = G('WEIGHTS') || [], wtxt = W.map((w) => `${w.l.replace(/ \(.*\)/, '')} ${w.v}`).join(' · ');
  const tot = P.lcp + P.acp, pc = (x) => fmt(x * 100), notes = notesOf(st, pick), nm = (id) => SH[id], same = !rec || pick === M.rec;
  const why = v ? Object.entries(v.flips).map(([id, labs]) => `${M.pid[id]} ${nm(id)} ranks first if ${labs.slice(0, 2).join(', or ')}${labs.length > 2 ? ` (+${labs.length - 2} more)` : ''}.`) : [];
  const exp = (bid) => { const b = document.getElementById(bid); if (b && !b.disabled) b.click(); };
  const openDet = () => { const d = det.current; if (!d) return; d.open = true; const sc = d.closest('.ws-resb'), m = narrow ? d.closest('.cpw-main') : sc;
    requestAnimationFrame(() => { if (m) m.scrollTop += d.getBoundingClientRect().top - m.getBoundingClientRect().top - 8; d.querySelector('summary')?.focus({ preventScroll: true }); }); };
  // difference against the recommended system (energy, water, cost, carbon), as text: never colour alone
  const dv = (k, f, u, d) => { if (same || !rec) return null; const x = r[k], b = rec[k], p = dPct(x, b), dx = (x - b) * f;
    if (Math.abs(x - b) <= Math.max(1e-9, Math.abs(b) * 0.0005)) return <small className="rp-d">same as {M.pid[M.rec]}</small>;
    return <small className={`rp-d ${x < b ? 'lo' : 'hi'}`}>{x < b ? '▼' : '▲'} {p != null ? `${p > 0 ? '+' : '−'}${fmt(Math.abs(p), Math.abs(p) < 10 ? 1 : 0)} %` : `${dx > 0 ? '+' : '−'}${fmt(Math.abs(dx), d)} ${u}`} vs {M.pid[M.rec]}</small>; };
  return (
    <aside className="ws-res" aria-label="Engineering results">
      <div className="ws-ph"><h2>Results</h2><span className="ws-phs">{WX.name} · {fmt(P.Qd / 1000, P.Qd < 10000 ? 1 : 0)} MW</span>
        {!narrow && <button type="button" className="ws-ib" onClick={() => window.CPW?.toggle('res')} title="Collapse the results panel" aria-label="Collapse the results panel"><svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" /></svg></button>}</div>
      <div className="ws-resb">
        {P.warnIn && P.warnIn.length > 0 && <div className="cp-alert a-warn"><b>Input corrected</b>{P.warnIn.join(' ')}</div>}
        {WX.synthetic && <div className="cp-alert a-warn"><b>Approximate weather</b>Generated from monthly normals: station data could not load. Upload an EPW file for design-grade results.</div>}
        {!RANK.length && <div className="cp-alert a-bad"><b>No plant meets every constraint</b>Allow water, raise the loop supply temperatures, or check the design conditions and chiller limits.</div>}
        {tot > 1.0001 && <div className="cp-alert"><b>Equipment sized for {pc(tot)} % of IT load</b>Liquid {pc(P.lcp)} %, air {pc(P.acp)} %. Results use the real heat, 100 %: peak at liquid {pc(1 - P.acp)} % / air {pc(P.acp)} %, annual at liquid {pc(P.lcp)} % / air {pc(1 - P.lcp)} %.</div>}
        {tot <= 1.0001 && P.acp > P.acpIn + 1e-6 && <div className="cp-alert">Air loop raised to {pc(P.acp)} % so the two loops cover 100 % of the IT load.</div>}

        {rec && <>
          <h3 className="ws-rh ws-rh0">Recommended system<Tip label="About the recommendation" t={`Weighted score out of 100 over the applicable systems: ${wtxt}. Water counts double when TSE is limited. The lowest-energy system is reported separately. Scoring, sensitivity and alternatives: Technical details.`} /></h3>
          <button type="button" className={`cp-rec${same ? ' on' : ''}`} onClick={() => setPick(M.rec)} >
            <span className="rp-l1"><span className="cp-vh">Recommended system: </span><Pid M={M} id={M.rec} /><b>{nm(M.rec)}</b>{v && <span className={`cp-vst ${LVL[v.lvl][1]}`}>{LVL[v.lvl][0]}</span>}</span>
            <span className="rp-l2">Rank #1 of {RANK.length} · score {fmt(rec.score, 1)} / 100{v ? ` · ${fmt(v.gap, 1)} points ahead of ${M.pid[v.b]}` : ''}</span></button>
          {v && v.lvl === 'close' && <p className="cp-vtxt"><b>Close ranking.</b> {why.join(' ')}</p>}
          {M.low && M.low !== M.rec && <p className="rp-low">Lowest energy: <button type="button" className="cp-lnk" onClick={() => setPick(M.low)}>{M.pid[M.low]} {nm(M.low)}</button> · {fmt(RES[M.low].E / 1000, 1)} GWh/yr · rank #{M.rank[M.low]}</p>}
        </>}

        <h3 className="ws-rh">{same ? 'Annual performance' : 'Selected system'}{same && rec ? <span>{M.pid[M.rec]} · recommended</span> : null}</h3>
        {!same && <p className="cp-selnm"><Pid M={M} id={pick} /><b>{r.o.short}</b><span>{r.excluded ? 'not applicable' : `rank #${M.rank[pick]} of ${RANK.length}`}{pick === M.low ? ' · lowest energy' : ''}</span></p>}
        {r.excluded && <div className="cp-alert a-bad"><b>Not applicable</b>{r.excluded}</div>}
        <table className="ws-kv cp-kpi"><tbody>
          <tr><th>Electricity</th><td>{fmt(r.E / 1000, 1)} GWh/yr{dv('E', 1 / 1000, 'GWh/yr', 1)}</td></tr>
          <tr><th>pPUE<small>cooling, annual</small></th><td>{r.ppue.toFixed(3)}</td></tr>
          <tr><th>Water</th><td data-nounits>{r.W < 1 ? '0' : `${fmt((r.W / 1000) * wu.f, dec((r.W / 1000) * wu.f))} ${wu.u}`}{dv('W', 1 / 1000, 'k m³/yr', 0)}</td></tr>
          <tr><th>Operating cost</th><td>{fmt(r.run / 1e6, 2)} M$/yr{dv('run', 1 / 1e6, 'M$/yr', 2)}</td></tr>
          <tr><th>CO₂ emissions</th><td>{fmt(r.co2 / 1000, 1)} kt/yr{dv('co2', 1 / 1000, 'kt/yr', 1)}</td></tr>
          <tr className="rp-gap"><th>Peak power<small>100 % IT load</small></th><td>{fmt(r.peak / 1000, 2)} MW</td></tr>
          <tr><th>Estimated CAPEX</th><td>{fmt(r.capLo / 1e6, 1)}–{fmt(r.capHi / 1e6, 1)} M$</td></tr>
        </tbody></table>
        {notes.length > 0 && <><h3 className="ws-rh">Warnings and limits<span>{notes.length}</span></h3><ul className="cp-warns">{notes.map((n) => <li key={n}>{n}</li>)}</ul></>}

        <div className="rp-links">
          <button type="button" onClick={goCmp}>Compare all systems<span aria-hidden="true">→</span></button>
          <button type="button" onClick={openDet}>Technical details<span aria-hidden="true">→</span></button>
        </div>

        <details className="rp-det" ref={det}>
          <summary>Technical details<small>scoring, sensitivity, alternatives, ranking</small></summary>
          <h4>Scoring</h4>
          <p className="rp-p">Weighted score out of 100 over the applicable systems. Weights: {wtxt}; water counts double when TSE is limited.</p>
          {v && <><h4>Recommendation sensitivity</h4>
            <p className="rp-p"><span className={`cp-vst ${LVL[v.lvl][1]}`}>{LVL[v.lvl][0]}</span> {v.lvl === 'clear' ? `${M.pid[v.a]} stays first when any one priority counts 50 % more or less.` : v.lvl === 'lead' ? `${M.pid[v.a]} stays first within ±25 % on each priority. ${why.join(' ')}` : why.join(' ')}</p></>}
          {rec && <><h4>Alternative recommendations</h4>
            <table className="ws-kv"><tbody>
              <tr><th>{M.WL.plenty}</th><td>{SCEN.plenty ? <button type="button" className="cp-lnk" onClick={() => setPick(SCEN.plenty)}>{M.pid[SCEN.plenty]} {nm(SCEN.plenty)}</button> : '–'}</td></tr>
              {['limited', 'none'].map((w) => <tr key={w}><th>{M.WL[w]}</th><td>{SCEN[w] ? <button type="button" className="cp-lnk" onClick={() => setPick(SCEN[w])}>{M.pid[SCEN[w]]} {nm(SCEN[w])}</button> : '–'}</td></tr>)}
              <tr><th>Lowest annual electricity</th><td><button type="button" className="cp-lnk" onClick={() => setPick(M.low)}>{M.pid[M.low]} {nm(M.low)}</button><small>{fmt(RES[M.low].E / 1000, 1)} GWh/yr{M.low === M.rec ? ' · also recommended' : ` · rank #${M.rank[M.low]}`}</small></td></tr>
            </tbody></table></>}
          <h4>Weighted ranking<span>rank · plant ID · score / 100</span></h4>
          <ol className="cp-rank">{M.order.map((id) => { const x = RES[id];
            return <li key={id}><button type="button" aria-pressed={pick === id} className={x.excluded ? 'x' : ''} onClick={() => setPick(id)} title={x.o.name}>
              <Rk M={M} id={id} plain /><Pid M={M} id={id} /><span className="cp-rn">{SH[id]}</span>
              {x.excluded ? <span className="cp-rx">{x.excluded}</span> : <><span className="cp-rb"><i style={{ width: `${Math.max(2, x.score)}%` }} /></span><span className="cp-rv">{fmt(x.score, 1)}</span></>}</button></li>; })}</ol>
          {v && <><h4>Trade-offs<span>rank #1 {M.pid[v.a]} against rank #2 {M.pid[v.b]}</span></h4>
            <table className="ws-kv cp-trade"><tbody>{v.diff.map(([l, d]) => <tr key={l}><th>{l}</th><td className={d == null ? 's-warn' : d < -0.5 ? 's-good' : d > 0.5 ? 's-warn' : undefined}>{pctTxt(d)}</td></tr>)}</tbody></table></>}
          <h4>Selected system: secondary figures<span>{M.pid[pick]}</span></h4>
          <table className="ws-kv"><tbody>
            <tr><th>Peak-day water<small>100 % IT load</small></th><td>{r.Wday < 1 ? '0' : `${fmt(r.Wday)} m³/day`}</td></tr>
            <tr><th>WUE</th><td>{r.W < 1 ? '0' : r.wue.toFixed(2)} L/kWh</td></tr>
            <tr><th>ASHRAE 90.4 MLC<small>{mlc != null ? `max ${mlc.toFixed(2)}` : 'no climate zone: not checked'}</small></th><td className={mlc != null && r.mlc > mlc ? 's-bad' : undefined}>{r.mlc.toFixed(3)}{mlc != null ? (r.mlc <= mlc ? ' ✓ meets' : ' ✕ exceeds') : ''}</td></tr>
            <tr><th>Score</th><td>{r.excluded ? 'not ranked' : `${fmt(r.score, 1)} / 100`}</td></tr>
          </tbody></table>
          <p className="rp-p">Monthly and hourly figures, equipment, the design basis and diagnostics: the console below the viewport and the detailed engineering report.</p>
        </details>
      </div>
      <div className="ws-resf">
        <button type="button" className="ws-expb" onClick={() => exp('xexec')} title="Executive summary PDF, 2 pages">Summary PDF</button>
        <button type="button" className="ws-expb s" onClick={() => exp('xpdf')} title="Detailed engineering report PDF">Report PDF</button>
        <button type="button" className="ws-expb s" onClick={() => exp('xport')} title="Excel workbook .xlsx">Excel</button>
      </div>
    </aside>);
}

// =====================================================================================================================
// 6 · console: detailed numerical analysis
const CTABS = [['table', 'Results table'], ['op', 'Operation'], ['eq', 'Equipment'], ['ec', 'Energy & cost'], ['basis', 'Basis'], ['assume', 'Assumptions'], ['diag', 'Diagnostics']];
function Console({ st, M, pick, tab, setTab, state, setState }) {
  const r = st.RES[pick], nd = diagCount(st);
  const ic = { collapsed: <path d="M3 10l5-5 5 5" />, compact: <path d="M3 6h10M3 10h10" />, expanded: <path d="M3 3h10v10H3z" /> };
  return (
    <section className={`ws-con st-${state}`} aria-label="Detailed analysis">
      <div className="ws-cth">
        <div className="ws-ctabs" role="tablist" aria-label="Detailed analysis">{CTABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k && state !== 'collapsed'} className={k === 'diag' && nd ? 'has' : undefined} onClick={() => setTab(k)}>{t}{k === 'diag' && nd ? ` (${nd})` : ''}</button>)}</div>
        <span className="ws-sp" />
        {['op', 'eq', 'ec'].includes(tab) && state !== 'collapsed' && <span className="ws-ctst">{M.pid[pick]} {r.o.short}</span>}
        {state !== 'mobile' && <span className="ws-cst" role="group" aria-label="Console size">{['collapsed', 'compact', 'expanded'].map((k) => <button key={k} type="button" aria-pressed={state === k} onClick={() => setState(k)} title={{ collapsed: 'Collapse', compact: 'Compact', expanded: 'Expand' }[k]} aria-label={`${k} console`}><svg viewBox="0 0 16 16">{ic[k]}</svg></button>)}</span>}
      </div>
      {state !== 'collapsed' && <div className="ws-cb">
        {tab === 'table' && <FullTable st={st} M={M} pick={pick} />}
        {tab === 'op' && <div className="cp-cv"><Operation st={st} id={pick} /></div>}
        {tab === 'eq' && <div className="cp-cv"><Equipment st={st} id={pick} /></div>}
        {tab === 'ec' && <div className="cp-cv"><Energy st={st} id={pick} /></div>}
        {tab === 'basis' && <Basis st={st} />}
        {tab === 'assume' && <Assumptions st={st} />}
        {tab === 'diag' && <Diagnostics st={st} M={M} />}
      </div>}
    </section>);
}

// every result of every plant (the Results sheet of the Excel workbook)
function FullTable({ st, M, pick }) {
  const { RES } = st, pay = G('payback');
  const cols = [['Electricity', 'MWh/yr', (r) => fmt(r.E)], ['Peak power', 'MW', (r) => fmt(r.peak / 1000, 2)], ['pPUE', 'cooling', (r) => r.ppue.toFixed(3)], ['WUE', 'L/kWh', (r) => r.wue.toFixed(3)], ['MLC', 'annual', (r) => r.mlc.toFixed(3)],
    ['Water', 'm³/yr', (r) => fmt(r.W)], ['Peak day water', 'm³/day', (r) => fmt(r.Wday)], ['CO₂', 't/yr', (r) => fmt(r.co2)], ['Running cost', 'k$/yr', (r) => fmt(r.run / 1e3)], ['Initial cost', 'M$', (r) => `${fmt(r.capLo / 1e6, 1)}–${fmt(r.capHi / 1e6, 1)}`],
    ['Payback', 'vs air-cooled', (r) => (pay ? pay(r).txt : '–')], ['Chillers', 'MWh/yr', (r) => fmt(r.Ec)], ['Heat-rejection fans', 'MWh/yr', (r) => fmt(r.Ef)], ['Pumps', 'MWh/yr', (r) => fmt(r.Ep)], ['CDU pumps + fan walls', 'MWh/yr', (r) => fmt(r.Et)],
    ['CO₂ electricity', 't/yr', (r) => fmt(r.co2E)], ['CO₂ water', 't/yr', (r) => fmt(r.co2W)], ['CO₂ refrigerant', 't/yr', (r) => fmt(r.co2R)]];
  return (<div className="cp-tscroll" tabIndex={0} role="region" aria-label="Results table"><table className="ws-tab cp-full"><thead><tr><th>Rank</th><th>ID</th><th>Plant</th>{cols.map((c) => <th key={c[0]}>{c[0]}<small>{c[1]}</small></th>)}<th>Status</th></tr></thead>
    <tbody>{M.order.map((id) => { const r = RES[id]; return <tr key={id} className={pick === id ? 'on' : undefined}><td>{M.rank[id] ? `#${M.rank[id]}` : '–'}</td><td>{M.pid[id]}</td><td className="c-sys">{r.o.name}</td>{cols.map((c) => <td key={c[0]}>{c[2](r)}</td>)}<td>{r.excluded || 'applicable'}</td></tr>; })}</tbody></table></div>);
}

// the case the simulation was run for
function Basis({ st }) {
  const { P, WX } = st, C2 = P.cases, s = WX.station, [LC, AIR] = P.loops, zone = G('mlcZone')?.(), lim = G('mlcLimTxt')?.();
  const custom = !isNaN(P.dbIn) || !isNaN(P.wbIn), tse = [isFinite(P.tseDay) ? `${fmt(P.tseDay)} m³/day` : '', isFinite(P.tseYr) ? `${fmt(P.tseYr / 1000)} k m³/yr` : ''].filter(Boolean);
  const items = [
    ['Location', WX.name, s ? `${s.station} · WMO ${s.wmo} · elevation ${fmt(s.elev)} m` : WX.synthetic ? 'approximate weather' : 'uploaded weather file'],
    ['Weather year', `${fmt(WX.T.length)} h · ${fmt(Math.min(...WX.T), 1)} to ${fmt(Math.max(...WX.T), 1)} °C`, s ? `TMYx ${s.period}` : ''],
    ['Climate zone', zone || '–', lim ? `ASHRAE 90.4 maximum MLC ${lim}` : ''],
    ['Case A', `${fmt(C2.A.db, 1)} °C db / ${fmt(C2.A.wb, 1)} °C wb`, custom ? 'custom peak values' : 'extreme dry-bulb, coincident wet-bulb'],
    ['Case B', `${fmt(C2.B.wb, 1)} °C wb / ${fmt(C2.B.db, 1)} °C db`, custom ? 'custom peak values' : 'extreme wet-bulb, coincident dry-bulb'],
    ['IT load', `${fmt(P.Qd / 1000, P.Qd < 10000 ? 1 : 0)} MW`, 'cooling load = IT load'],
    ['Liquid loop', `${fmt(P.lcp * 100)} % · ${fmt(LC.Qs / 1000, 1)} MW`, `${fmt(LC.Ts)} / ${fmt(LC.Tr)} °C supply / return`],
    ['Air loop', `${fmt(P.acp * 100)} % · ${fmt(AIR.Qs / 1000, 1)} MW`, `${fmt(AIR.Ts)} / ${fmt(AIR.Tr)} °C supply / return`],
    ['Operating load', `${fmt(P.lf * 100)} % of design`, 'annual results, pPUE and WUE; peaks at 100 %'],
    ['TSE limit', tse.length ? tse.join(' · ') : 'No limit', tse.length ? 'water-using plants kept within it' : 'water available as needed']];
  return <dl className="cp-dl">{items.map(([k, v, sub]) => <div key={k}><dt>{k}</dt><dd>{v}{sub && <small>{sub}</small>}</dd></div>)}</dl>;
}
// the engineering values the run used (inputs and model basis), the standards and the model limits
function Assumptions({ st }) {
  const { P } = st, W = G('WEIGHTS') || [], ref = (G('REFRIGERANTS') || {})[P.refr];
  const items = [
    ['Chillers', `rated COP ${P.copW} water-cooled / ${P.copA} air-cooled (ASHRAE 90.1-2025 Path B, AHRI 551/591); low-lift limit COP ${P.copMax}; variable-speed part-load curve`],
    ['Heat rejection', `approaches: tower ${P.aCT} K, dry cooler ${P.aDC} K, adiabatic ${P.aAD} K, plate HX ${P.aHX} K; tower cycles ${P.coc}`],
    ['Fans and pumps', `tower fans ${fmt(P.kCT * 100, 1)} %, dry-cooler fans ${fmt(P.kDC * 100, 1)} %, adiabatic fans ${fmt(P.kAD * 100, 1)} % of heat; pump × motor × VFD ${fmt(P.etaP * 100)} %; fan walls ${fmt(P.dpFWU * 1000)} Pa at ${fmt(P.etaF * 100)} %`],
    ['Water', 'tower evaporation 0.2 % per K of range (EnergyPlus default; band 0.15–0.27 %) plus blowdown at the cycles of concentration'],
    ['Carbon', `grid ${(+P.ef).toFixed(3)} kg CO₂/kWh; water supply ${(+P.wkwh).toFixed(2)} kWh/m³; ${ref ? ref.name : P.refr} leak ${fmt(P.leak * 100, 1)} %/yr`],
    ['Costs', `electricity ${P.tE} $/kWh; water ${P.tW} $/m³; demand ${P.tD} $/kW-month; redundancy ${fmt(P.red * 100)} %; indicative cost rates`],
    ['Ranking weights', `${W.map((w) => `${w.l} ${w.v}`).join(', ')}; water counts double when TSE is limited`],
    ['Standards', 'ASHRAE 90.1-2025, ASHRAE 90.4-2025 Table 6.5, AHRI 551/591, ASHRAE 2025 climatic design conditions, ASHRAE 169'],
    ['Scope', 'cooling plant only: pPUE and WUE exclude UPS and electrical distribution losses; screening-level comparison under the same assumptions, not validated against metered plant data']];
  return (<div className="cp-assume"><dl className="cp-dl w">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p><a href="#doc" onClick={(e) => { e.preventDefault(); document.getElementById('doc')?.scrollIntoView({ behavior: 'smooth' }); }}>Method and documentation</a> · <a href="../../articles/how-to-use-cooling-plant-selector/">How to use the Cooling Plant Selector</a></p></div>);
}
function diagCount(st) { const { P, RES, WX } = st; return (P.warnIn?.length || 0) + (WX.synthetic ? 1 : 0) + Object.values(RES).filter((r) => r.excluded).length + Object.values(RES).reduce((s, r) => s + r.warns.length, 0); }
function Diagnostics({ st, M }) {
  const { P, RES, DES, WX, RANK } = st, rows = [];
  (P.warnIn || []).forEach((w) => rows.push(['Input', 'corrected', w, 'warn']));
  rows.push(['Weather', WX.synthetic ? 'approximate' : 'loaded', `${WX.name}: ${fmt(WX.T.length)} h${WX.station ? `, TMYx ${WX.station.period}` : WX.synthetic ? ', generated from monthly normals' : ', uploaded file'}${WX.note ? ` (read as ${WX.note})` : ''}`, WX.synthetic ? 'warn' : 'ok']);
  M.order.forEach((id) => { const r = RES[id], d = DES[id];
    rows.push([`${M.pid[id]} ${SH[id]}`, r.excluded ? 'not applicable' : d.ok ? 'design day met' : 'design day failed', r.excluded || `peak ${fmt(r.peak / 1000, 2)} MW (${r.peakCase === 'year' ? 'hottest hour of the weather year' : `case ${r.peakCase}`})`, r.excluded ? 'bad' : 'ok']);
    r.warns.forEach((w) => rows.push([`${M.pid[id]} ${SH[id]}`, 'warning', w, 'warn'])); });
  rows.push(['Ranking', RANK.length ? `${RANK.length} applicable` : 'none applicable', RANK.length ? `top: ${RES[RANK[0]].o.name}` : 'no plant meets every constraint', RANK.length ? 'ok' : 'bad']);
  rows.push(['Model', 'v2026.12', 'hourly simulation, 7 plants, ASHRAE 90.1-2025 / 90.4 / AHRI 551/591; results computed in this browser', 'ok']);
  return (<table className="ws-tab cp-diag"><thead><tr><th>Item</th><th>Status</th><th>Detail</th></tr></thead>
    <tbody>{rows.map(([a, b, c, k], i) => <tr key={i}><td>{a}</td><td className={`s-${k}`}>{b}</td><td>{c}</td></tr>)}</tbody></table>);
}
