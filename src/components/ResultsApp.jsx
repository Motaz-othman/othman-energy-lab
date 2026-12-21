// Cooling Plant Selector workspace (React island): System comparison (the primary results screen) and System details
// (simulation, performance, equipment, technical data), opened by selecting a system.
// The calculation runs in app.js (inputs, model, PDF / Excel). On every run it fires "oel:run"; this island reads the
// tool's state (P, RES, DES, RANK, SCEN, WX) and draws it. Nothing here calculates the plants: tables and charts show
// the model's own results (annual figures, hourly series summed by month), formatted for the screen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './rx.css';
import './lv.css';
import { G, fmt, MON, Live, Operation, Equipment, Timeline } from './cpViews.jsx';

export { Timeline };   // used by the tank tools

const readState = () => ({ P: G('P'), RES: G('RES'), DES: G('DES'), RANK: G('RANK'), SCEN: G('SCEN'), WX: G('WX'), t: Date.now() });
const WLf = () => ({ plenty: G('tseOn')?.() ? 'Within TSE allocation' : 'If TSE is available', limited: 'If TSE is limited', none: 'If there is no water' });
// compact names for tables, lists and charts (the full name is shown in System details and on wide screens)
const SH = { acc: 'Air-cooled', accfc: 'AC + dry coolers', acad: 'AC + adiabatic', adia: 'WC + adiabatic', wcc: 'WC + towers', hyb: 'WC + hybrid', wcdc: 'WC + dry coolers' };
// plant ID (fixed, outlined chip) and rank on the weighted score (#n): drawn differently so one is never read as the other
const Pid = ({ M, id }) => <span className="cp-pid" title={`Plant ID ${M.pid[id]}`}>{M.pid[id]}</span>;
const Nm = ({ id, r }) => <span className="cp-nm"><span className="nm-l">{r.o.short}</span><span className="nm-s">{SH[id]}</span></span>;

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

// ---------- units: tables and charts with data-nounits convert their own numbers; the rest of the text is converted by units.js ----------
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
  useLayoutEffect(() => { const b = bub.current, a = ref.current; if (!o || !b || !a) return; const r = a.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
    b.style.left = `${Math.min(Math.max(12, r.left - 14), innerWidth - w - 12)}px`; b.style.top = `${r.bottom + 8 + h > innerHeight - 8 ? r.top - h - 8 : r.bottom + 8}px`; }, [o]);
  return <span className="cp-tip" ref={ref} onMouseEnter={() => setO(true)} onMouseLeave={() => setO(false)}>
    <button type="button" className="cp-i" aria-label={label} aria-expanded={o} onClick={() => setO(true)} onFocus={() => setO(true)} onBlur={() => setO(false)}>i</button>
    {o && <span className="cp-tipb" role="tooltip" ref={bub}>{t}</span>}</span>;
}

// ---------- ranking state shared by the workspaces ----------
function useModel(st) {
  return useMemo(() => {
    if (!st || !st.RES) return null;
    const { RES, RANK, SCEN } = st, WL = WLf();
    const order = [...RANK, ...G('OPTIONS').map((o) => o.id).filter((id) => !RANK.includes(id))];   // rank order, then the systems not applicable
    // plant ID: fixed for each plant (P1–P7, the model's plant order), never a position; rank: place on the weighted score (applicable plants only)
    const pid = Object.fromEntries(G('OPTIONS').map((o, i) => [o.id, `P${i + 1}`]));
    const rank = Object.fromEntries(RANK.map((id, i) => [id, i + 1]));
    const low = RANK.length ? RANK.reduce((m, id) => (RES[id].E < RES[m].E ? id : m), RANK[0]) : null;
    return { order, pid, rank, rec: SCEN.plenty || RANK[0] || null, low, WL };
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
const exportMenu = (e) => { e.stopPropagation(); const b = document.getElementById('rptBtn'); if (b && !b.disabled) { b.click(); b.scrollIntoView?.({ block: 'nearest' }); } };

// =====================================================================================================================
export default function ResultsApp() {
  const [st, setSt] = useState(() => (G('RES') ? readState() : null));
  const [pick, setPickS] = useState(null);
  const userPick = useRef(false);
  const narrow = useMq('(max-width: 1023.98px)'), phone = useMq('(max-width: 699.98px)');
  // workspaces: System comparison (default) and System details; on phones they follow the bottom navigation
  const mtab0 = () => document.getElementById('cpw')?.dataset.mtab;
  const [ws, setWsS] = useState(() => (narrow && mtab0() === 'system' ? 'sys' : 'cmp'));
  const [seenSys, setSeenSys] = useState(ws === 'sys');
  const setWs = (w) => { setWsS(w); if (w === 'sys') setSeenSys(true); };
  // comparison state (kept when going to System details and back): sub-view, sort, systems ticked, baseline
  const [cview, setCview] = useState('table');
  const [sort, setSort] = useState(null);
  const [sel0, setSel] = useKept('cmpSel', null), [base0, setBase] = useKept('cmpBase', null);
  const [atab, setAtab] = useKept('atab', 'energy');
  // system details state
  const [stab, setStab] = useState('sim'), [ttab, setTtab] = useState('op');
  const [smode, setSmode] = useKept('smode', 'op'), [ptab, setPtab] = useKept('ptab', 'energy');
  const [inp, setInp] = useState(false);
  useUnits();
  useEffect(() => { const on = () => setSt(readState()); window.addEventListener('oel:run', on); if (G('RES')) on(); return () => window.removeEventListener('oel:run', on); }, []);
  const M = useModel(st);
  // after a run: keep the system the user opened; otherwise the recommended system (top of the ranking)
  useEffect(() => { if (!M) return; const keep = userPick.current && pick && st.RES[pick];
    const id = keep ? pick : (M.rec && st.RES[M.rec] ? M.rec : M.order.find((i) => st.RES[i])); if (id) { setPickS(id); G('setPick')?.(id); } }, [st && st.t]);
  const setPick = (id) => { userPick.current = true; setPickS(id); G('setPick')?.(id); };
  const openSys = (id) => { if (id) setPick(id); setWs('sys'); if (narrow) window.CPW?.tab?.('system'); requestAnimationFrame(() => document.querySelector('.sw .sw-back')?.focus({ preventScroll: true })); };
  const back = () => { setWs('cmp'); if (narrow) window.CPW?.tab?.('compare'); };
  // phones: the bottom navigation chooses the workspace
  useEffect(() => { const el = document.getElementById('cpw'); if (!el) return undefined;
    const mo = new MutationObserver(() => { const t = el.dataset.mtab; if (t === 'system') setWs('sys'); else if (t === 'compare') setWsS('cmp'); });
    mo.observe(el, { attributes: true, attributeFilter: ['data-mtab'] }); return () => mo.disconnect(); }, []);
  // the shell reads the workspace (layout: project inputs hidden in System details unless opened)
  useEffect(() => { const el = document.getElementById('cpw'); if (!el) return; el.dataset.ws = ws; el.classList.toggle('inp-open', ws === 'sys' && inp); }, [ws, inp]);
  // the header menu opens Technical data (Assumptions, Diagnostics)
  useEffect(() => { const on = (e) => { setWs('sys'); setStab('tech'); setTtab(e.detail === 'diag' ? 'diag' : 'assume'); }; addEventListener('cpw:console', on); return () => removeEventListener('cpw:console', on); }, []);

  if (!st || !st.RES || !M) return <Skel />;
  const id = pick && st.RES[pick] ? pick : (M.rec || M.order[0]);
  const valid = (a) => (Array.isArray(a) ? a.filter((x) => st.RES[x]).slice(0, 3) : null);
  const sel = valid(sel0) ?? [...new Set([M.rec, st.RANK[1]].filter(Boolean))].slice(0, 2);
  const base = sel.includes(base0) ? base0 : sel.includes(M.rec) ? M.rec : sel[0];
  const cmp = { st, M, pick: id, setPick, openSys, cview, setCview, sort, setSort, sel, setSel, base, setBase, atab, setAtab, narrow, phone };
  return (
    <div className="cpw-main" data-ws={ws}>
      <CompareWS {...cmp} hidden={ws !== 'cmp'} />
      {seenSys && <SysWS st={st} M={M} pick={id} setPick={setPick} back={back} hidden={ws !== 'sys'} narrow={narrow} phone={phone}
        stab={stab} setStab={setStab} ttab={ttab} setTtab={setTtab} smode={smode} setSmode={setSmode} ptab={ptab} setPtab={setPtab} inp={inp} setInp={setInp} />}
    </div>);
}

// =====================================================================================================================
// System comparison: project summary, recommended system, the comparison table of all seven systems, essential actions;
// side by side, analysis charts and the full results table open on request (sub-views with a way back)
const CMP = [
  { k: 'E', l: 'Energy', ll: 'Electricity', u: 'GWh/yr', v: (r) => r.E / 1000, d: 1 },
  { k: 'ppue', l: 'pPUE', ll: 'pPUE', u: 'cooling', v: (r) => r.ppue, d: 3, fix: true, base: 1 },
  { k: 'W', l: 'Water', ll: 'Water', u: 'k m³/yr', v: (r) => r.W / 1000, wat: true },
  { k: 'run', l: 'OPEX', ll: 'Operating cost', u: 'M$/yr', v: (r) => r.run / 1e6, d: 2 },
  { k: 'cap', l: 'CAPEX', ll: 'Capital cost', u: 'M$', v: (r) => r.capMid / 1e6, d: 1, rng: (r) => `${fmt(r.capLo / 1e6, 1)}–${fmt(r.capHi / 1e6, 1)}` },
  { k: 'co2', l: 'CO₂', ll: 'Carbon emissions', u: 'kt/yr', v: (r) => r.co2 / 1000, d: 1 }];
const PEAK = { k: 'peak', l: 'Peak power', ll: 'Peak power', u: 'MW', v: (r) => r.peak / 1000, d: 2 };
const SBS = [CMP[0], PEAK, CMP[1], { k: 'mlc', l: 'MLC', u: 'annual · ASHRAE 90.4', v: (r) => r.mlc, d: 3, fix: true }, CMP[2],
  { k: 'Wday', l: 'Peak-day water', u: 'm³/day', v: (r) => r.Wday, d: 0, watd: true }, { k: 'wue', l: 'WUE', u: 'L/kWh', v: (r) => (r.W < 1 ? 0 : r.wue), d: 2, fix: true },
  { ...CMP[3], l: 'Operating cost' }, { ...CMP[4], l: 'Capital cost' }, { ...CMP[5], l: 'CO₂ emissions' }];
function useCmpUnits() { useUnits(); const wu = UF('k m³/yr'), wd = UF('m³/day'), wl = UF('L/kWh'); return (c) => (c.wat ? wu : c.watd ? wd : c.k === 'wue' ? wl : { f: 1, u: c.u }); }
const show = (c, x, f) => (c.wat && x < 0.001 ? '0' : c.fix ? (x * f).toFixed(c.d) : fmt(x * f, c.d ?? dec(x * f)));
const CVIEW = { sbs: 'Side-by-side comparison', ana: 'Analysis', full: 'Full results table' };

// before the first comparison: the same layout with the project and the seven systems, values pending
function Skel() {
  const U = useCmpUnits(), O = G('OPTIONS') || [], city = document.getElementById('city'), it = document.getElementById('it');
  const name = city && city.selectedOptions && city.selectedOptions[0] ? city.selectedOptions[0].textContent : '';
  if (!O.length) return <div className="cpw-main cp-loading"><div className="cp-load"><i aria-hidden="true" /><b>Loading the weather year</b><span>8,760 hours · 7 cooling systems</span></div></div>;
  return (
    <section className="cw cw-skel" aria-label="System comparison" aria-busy="true">
      <div className="cw-head"><h2>System comparison</h2>
        <p className="cw-proj">{name && <><b>{name}</b><span className="cw-dot"> · </span></>}{it && it.value && <><b>{it.value} MW</b> IT</>}<span className="cw-calc"><i aria-hidden="true" />Calculating 8,760 hours for {O.length} cooling systems</span></p></div>
      <div className="cw-tw" data-nounits><table className="cw-t">
        <thead><tr><th className="c-ck" /><th className="c-sys">System</th>{CMP.map((c) => <th key={c.k}><span className="cw-sh">{c.l}<small>{U(c).u}</small></span></th>)}<th className="c-rk"><span className="cw-sh">Rank<small>weighted</small></span></th><th className="c-go" /></tr></thead>
        <tbody>{O.map((o, i) => <tr key={o.id}><td className="c-ck" /><td className="c-sys"><span className="cw-sys"><span className="cp-pid">P{i + 1}</span><span className="nm-l">{o.name}</span><span className="nm-s">{SH[o.id] || o.short}</span></span></td>
          {CMP.map((c) => <td key={c.k}><i className="cw-sk" aria-hidden="true" /></td>)}<td className="c-rk"><i className="cw-sk" aria-hidden="true" /></td><td className="c-go" /></tr>)}</tbody></table></div>
    </section>);
}

function CompareWS(p) {
  const { st, M, cview, setCview, hidden, phone } = p, { P, WX, RANK } = st;
  const mw = fmt(P.Qd / 1000, P.Qd < 10000 ? 1 : 0), top = useRef(null);
  useEffect(() => { top.current?.scrollTo?.(0, 0); }, [cview]);
  const s = WX.station;
  return (
    <section className="cw" hidden={hidden} aria-label="System comparison" ref={top}>
      <div className="cw-head">
        <h2>System comparison</h2>
        <p className="cw-proj">
          <b>{WX.name}</b><span className="cw-dot"> · </span><b>{mw} MW</b> IT<span className="cw-dot"> · </span><span className="cw-xs">operating load {fmt(P.lf * 100)} %<span className="cw-dot"> · </span>liquid {fmt(P.lcp * 100)} % / air {fmt(P.acp * 100)} %<span className="cw-dot"> · </span>{s ? `TMYx ${s.period}` : WX.synthetic ? 'approximate weather' : 'weather file'}<span className="cw-dot"> · </span></span>{RANK.length} of {M.order.length} systems applicable
        </p>
        {phone && <button type="button" className="cw-edit" onClick={() => window.CPW?.tab?.('setup')}>Edit</button>}
      </div>
      {cview === 'table'
        ? <CompareMain {...p} />
        : <div className="cw-sub">
          <div className="cw-subh"><button type="button" className="cw-back" onClick={() => setCview('table')}><span aria-hidden="true">←</span> All systems</button><h3>{CVIEW[cview]}</h3></div>
          {cview === 'sbs' && <SideBySide {...p} />}
          {cview === 'ana' && <Analysis {...p} />}
          {cview === 'full' && <FullTable st={st} M={M} pick={p.pick} />}
        </div>}
    </section>);
}

function Alerts({ st }) {
  const { P, RANK, WX } = st, tot = P.lcp + P.acp, pc = (x) => fmt(x * 100);
  return (<>
    {P.warnIn && P.warnIn.length > 0 && <div className="cp-alert a-warn"><b>Input corrected</b>{P.warnIn.join(' ')}</div>}
    {WX.synthetic && <div className="cp-alert a-warn"><b>Approximate weather</b>Generated from monthly normals: station data could not load. Upload an EPW file for design-grade results.</div>}
    {!RANK.length && <div className="cp-alert a-bad"><b>No system meets every constraint</b>Allow water, raise the loop supply temperatures, or check the design conditions and chiller limits.</div>}
    {tot > 1.0001 && <div className="cp-alert"><b>Equipment sized for {pc(tot)} % of IT load</b>Liquid {pc(P.lcp)} %, air {pc(P.acp)} %. Results use the real heat, 100 %: peak at liquid {pc(1 - P.acp)} % / air {pc(P.acp)} %, annual at liquid {pc(P.lcp)} % / air {pc(1 - P.lcp)} %.</div>}
    {tot <= 1.0001 && P.acp > P.acpIn + 1e-6 && <div className="cp-alert">Air loop raised to {pc(P.acp)} % so the two loops cover 100 % of the IT load.</div>}
  </>);
}

function CompareMain(p) {
  const { st, M, openSys, setCview, sel, phone, setAtab } = p, { RES } = st, v = useVerdict(st), [info, setInfo] = useState(false);
  const rec = M.rec ? RES[M.rec] : null, rn = rec ? notesOf(st, M.rec) : [];
  return (<div className="cw-main">
    <Alerts st={st} />
    {rec && <div className="cw-rec">
      <span className="cw-rl">Recommended system</span>
      <button type="button" className="cw-rn" onClick={() => openSys(M.rec)} title="Open the system details"><span className="cp-vh">Recommended system: </span><Pid M={M} id={M.rec} /><Nm id={M.rec} r={rec} /></button>
      {v && v.lvl === 'close' && <span className={`cp-vst ${LVL.close[1]}`} title="Another system ranks first if one priority counts 25 % more or less">Close call</span>}
      <button type="button" className="cp-i cw-ib" aria-expanded={info} aria-controls="cwInfo" onClick={() => setInfo(!info)} aria-label="Recommendation and scoring explanation">i</button>
    </div>}
    {rec && info && <RecInfo st={st} M={M} v={v} openSys={openSys} close={() => setInfo(false)} />}
    {rn.length > 0 && <ul className="cw-rnotes">{rn.map((n) => <li key={n}>{n}</li>)}</ul>}
    {phone ? <MobileList {...p} /> : <CmpTable {...p} />}
    <div className="cw-act">
      <button type="button" className="cw-pri" disabled={sel.length < 2} onClick={() => setCview('sbs')} title={sel.length < 2 ? 'Tick two or three systems' : 'Detailed side-by-side comparison'}>Compare selected<span className="cw-n"> ({sel.length})</span></button>
      <span className="cw-ana" role="group" aria-label="Analysis"><span className="cw-al">Analysis</span>{[['energy', 'Energy'], ['water', 'Water'], ['cost', 'Cost'], ['carbon', 'Carbon']].map(([k, t]) => <button key={k} type="button" onClick={() => { setAtab(k); setCview('ana'); }}>{t}</button>)}</span>
      <button type="button" className="cw-lk" onClick={() => setCview('full')}>Full results table</button>
      <span className="cw-sp" />
      <button type="button" className="cw-exp" onClick={exportMenu}>Export report</button>
    </div>
    <Basis1 st={st} />
  </div>);
}
function Basis1({ st }) {
  const { WX } = st, s = WX.station;
  return <p className="cp-basis">Weather: {WX.name}{s ? `, ${s.station} (WMO ${s.wmo}), TMYx ${s.period}` : WX.synthetic ? ', approximate year from monthly normals' : ', uploaded weather file'} · {fmt(WX.T.length)} h · lower is better in every column · capital cost sorted at the middle of its range · peak values at 100 % IT load · model v2026.12</p>;
}

// recommendation and scoring explanation (opened with the ⓘ beside the recommended system)
function RecInfo({ st, M, v, openSys, close }) {
  const { RES, RANK, SCEN } = st, rec = RES[M.rec], W = G('WEIGHTS') || [], wtxt = W.map((w) => `${w.l.replace(/ \(.*\)/, '')} ${w.v}`).join(' · ');
  const nm = (id) => `${M.pid[id]} ${SH[id]}`;
  const why = v ? Object.entries(v.flips).map(([id, labs]) => `${nm(id)} ranks first if ${labs.slice(0, 2).join(', or ')}${labs.length > 2 ? ` (+${labs.length - 2} more)` : ''}.`) : [];
  const Lk = ({ id }) => <button type="button" className="cp-lnk" onClick={() => openSys(id)}>{nm(id)}</button>;
  return (
    <div className="cw-info" id="cwInfo" role="region" aria-label="Recommendation and scoring">
      <button type="button" className="cw-x" onClick={close} aria-label="Close the explanation">×</button>
      <section><h4>Why this system</h4>
        <p>{rec.o.name} ranks first of {RANK.length} applicable systems with a weighted score of <b>{fmt(rec.score, 1)} / 100</b>{v ? <>, {fmt(v.gap, 1)} points ahead of <Lk id={v.b} /></> : ''}.</p>
        {v && <p><span className={`cp-vst ${LVL[v.lvl][1]}`}>{LVL[v.lvl][0]}</span> {v.lvl === 'clear' ? `${M.pid[v.a]} stays first when any one priority counts 50 % more or less.` : v.lvl === 'lead' ? `${M.pid[v.a]} stays first within ±25 % on each priority. ${why.join(' ')}` : why.join(' ')}</p>}</section>
      <section><h4>Scoring method</h4><p>Weighted score out of 100 over the applicable systems. Weights: {wtxt}; water counts double when TSE is limited. Systems that fail the design day, need water when none is available or exceed the TSE allocation are not ranked.</p></section>
      {v && <section><h4>Trade-offs<span>{M.pid[v.a]} against #2 {M.pid[v.b]}</span></h4>
        <table className="ws-kv"><tbody>{v.diff.map(([l, d]) => <tr key={l}><th>{l}</th><td className={d == null ? 's-warn' : d < -0.5 ? 's-good' : undefined}>{pctTxt(d)}</td></tr>)}</tbody></table></section>}
      <section><h4>Alternatives</h4>
        <table className="ws-kv"><tbody>
          <tr><th>Lowest annual electricity</th><td><Lk id={M.low} /><small>{fmt(RES[M.low].E / 1000, 1)} GWh/yr{M.low === M.rec ? ' · also recommended' : ` · rank #${M.rank[M.low]}`}</small></td></tr>
          {['plenty', 'limited', 'none'].map((w) => <tr key={w}><th>{M.WL[w]}</th><td>{SCEN[w] ? <Lk id={SCEN[w]} /> : '–'}</td></tr>)}
        </tbody></table></section>
      <section className="cw-iw"><h4>Weighted ranking<span>score / 100</span></h4>
        <ol className="cp-rank">{M.order.map((id) => { const x = RES[id];
          return <li key={id}><button type="button" className={x.excluded ? 'x' : ''} onClick={() => openSys(id)} title={x.o.name}>
            <span className="cp-rk p">{M.rank[id] ? `#${M.rank[id]}` : '–'}</span><Pid M={M} id={id} /><span className="cp-rn">{SH[id]}</span>
            {x.excluded ? <span className="cp-rx">not applicable</span> : <><span className="cp-rb"><i style={{ width: `${Math.max(2, x.score)}%` }} /></span><span className="cp-rv">{fmt(x.score, 1)}</span></>}</button></li>; })}</ol></section>
    </div>);
}

// the comparison matrix: all seven systems, sortable, ranked by default; a row opens the system
function CmpTable({ st, M, pick, openSys, sort, setSort, sel, setSel }) {
  const { RES, RANK } = st, U = useCmpUnits();
  let rows = M.order;
  if (sort) { const c = CMP.find((x) => x.k === sort[0]); rows = [...rows].sort((a, b) => (sort[0] === 'rank' ? ((M.rank[a] || 99) - (M.rank[b] || 99)) : c.v(RES[a]) - c.v(RES[b])) * sort[1]); }
  const best = Object.fromEntries(CMP.map((c) => [c.k, RANK.length ? Math.min(...RANK.map((i) => c.v(RES[i]))) : null]));
  const isBest = (c, r) => !r.excluded && best[c.k] != null && c.v(r) <= best[c.k] * (1 + 1e-6) + 1e-9;
  const sortBy = (k) => setSort(sort && sort[0] === k ? (sort[1] === 1 ? [k, -1] : null) : [k, 1]);
  const ar = (k) => (sort && sort[0] === k ? (sort[1] === 1 ? '▲' : '▼') : '');
  const as = (k) => (sort && sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none');
  const toggle = (id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < 3 ? [...sel, id] : sel);
  return (
    <div className="cw-tw" tabIndex={0} role="region" aria-label="Comparison of all cooling systems" data-nounits>
      <table className="cw-t">
        <thead><tr>
          <th className="c-ck"><span className="cp-vh">Select for side by side</span></th>
          <th className="c-sys">System</th>
          {CMP.map((c) => { const uu = U(c); return <th key={c.k} aria-sort={as(c.k)}><button type="button" onClick={() => sortBy(c.k)}>{c.l}<small>{uu.u}</small><span className="c-ar" aria-hidden="true">{ar(c.k)}</span></button></th>; })}
          <th className="c-rk" aria-sort={as('rank')}><button type="button" onClick={() => sortBy('rank')} title="Weighted ranking">Rank<small>weighted</small><span className="c-ar" aria-hidden="true">{ar('rank')}</span></button></th>
          <th className="c-go"><span className="cp-vh">Details</span></th></tr></thead>
        <tbody>{rows.map((id) => { const r = RES[id], on = sel.includes(id), nn = notesOf(st, id).length;
          return <tr key={id} className={`${id === M.rec ? 'rec ' : ''}${pick === id ? 'on ' : ''}${r.excluded ? 'x' : ''}`} onClick={() => openSys(id)}>
            <td className="c-ck" onClick={(e) => e.stopPropagation()}><button type="button" className="cp-ck" aria-pressed={on} disabled={!on && sel.length >= 3} onClick={() => toggle(id)}
              aria-label={`${on ? 'Remove' : 'Select'} ${M.pid[id]} ${r.o.short} ${on ? 'from' : 'for'} the side-by-side comparison`} title={!on && sel.length >= 3 ? 'Three systems are selected' : on ? 'Remove from the side-by-side comparison' : 'Select for the side-by-side comparison'}>{on ? '✓' : ''}</button></td>
            <td className="c-sys"><button type="button" className="cw-sys" onClick={(e) => { e.stopPropagation(); openSys(id); }} title={`${r.o.name}: open the system details`}>
              <Pid M={M} id={id} /><Nm id={id} r={r} />{id === M.rec && <span className="ss-tag t-rec">Recommended</span>}{id === M.low && id !== M.rec && <span className="ss-tag t-low">Lowest energy</span>}</button>
              {r.excluded ? <small className="cw-why x">Not applicable: {r.excluded}</small> : nn ? <small className="cw-why">{nn} engineering note{nn > 1 ? 's' : ''}</small> : null}</td>
            {CMP.map((c) => { const uu = U(c), b = isBest(c, r); return <td key={c.k} className={b ? 'bst' : undefined}>{c.rng ? c.rng(r) : show(c, c.v(r), uu.f)}<span className="c-best" title={b ? 'Best among the applicable systems' : undefined} aria-label={b ? 'best' : undefined}>{b ? '✓' : ''}</span></td>; })}
            <td className="c-rk">{M.rank[id] ? <b>#{M.rank[id]}</b> : <span className="n" title="Not ranked: not applicable">–</span>}</td>
            <td className="c-go" aria-hidden="true">›</td></tr>; })}
        </tbody></table>
    </div>);
}

// phones: one metric at a time, rank order or value order, a bar per system; the full table on request
const MET = [...CMP.slice(0, 3), CMP[3], CMP[4], CMP[5], PEAK];
function MobileList({ st, M, pick, openSys, sel, setSel }) {
  const { RES } = st, U = useCmpUnits(), [mk, setMk] = useKept('mMetric', 'E'), [mo, setMo] = useKept('mOrder', 'rank'), [open, setOpen] = useState(false), ref = useRef(null);
  const c = MET.find((x) => x.k === mk) || MET[0], uu = U(c);
  useEffect(() => { if (!open) return undefined; const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; document.addEventListener('pointerdown', off); return () => document.removeEventListener('pointerdown', off); }, [open]);
  const rows = mo === 'rank' ? M.order : [...M.order].sort((a, b) => (RES[a].excluded ? 1 : 0) - (RES[b].excluded ? 1 : 0) || c.v(RES[a]) - c.v(RES[b]));
  const b0 = c.base || 0, top = Math.max(1e-9, ...M.order.map((id) => (c.k === 'cap' ? RES[id].capHi / 1e6 : c.v(RES[id])) - b0));
  const toggle = (id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : sel.length < 3 ? [...sel, id] : sel);
  return (<div className="ml" data-nounits>
    <div className="ml-ctl">
      <span className="ml-by" ref={ref}><span className="ml-l">Compare by</span>
        <button type="button" className="ml-mb" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>{c.ll}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg></button>
        {open && <span className="ml-pop" role="listbox" aria-label="Metric">{MET.map((x) => <button key={x.k} type="button" role="option" aria-selected={x.k === mk} onClick={() => { setMk(x.k); setOpen(false); }}>{x.ll}</button>)}</span>}</span>
      <span className="ws-seg ml-ord" role="group" aria-label="Order"><button type="button" aria-pressed={mo === 'rank'} onClick={() => setMo('rank')}>Rank</button><button type="button" aria-pressed={mo === 'val'} onClick={() => setMo('val')}>Value</button></span>
    </div>
    <p className="ml-cap">{mo === 'rank' ? 'Weighted ranking order' : `Ordered by ${c.ll.toLowerCase()}, lowest first`} · {c.ll} in {uu.u}</p>
    <ol className="ml-rows">{rows.map((id) => { const r = RES[id], on = sel.includes(id), x = c.v(r), w = ((c.k === 'cap' ? r.capHi / 1e6 : x) - b0) / top * 100, w0 = c.k === 'cap' ? (r.capLo / 1e6 - b0) / top * 100 : 0;
      return <li key={id} className={`${id === M.rec ? 'rec ' : ''}${pick === id ? 'on ' : ''}${r.excluded ? 'x' : ''}`}>
        <button type="button" className="cp-ck" aria-pressed={on} disabled={!on && sel.length >= 3} onClick={() => toggle(id)} aria-label={`${on ? 'Remove' : 'Select'} ${M.pid[id]} ${SH[id]} ${on ? 'from' : 'for'} the side-by-side comparison`}>{on ? '✓' : ''}</button>
        <button type="button" className="ml-main" onClick={() => openSys(id)}>
          <span className="ml-rk">{M.rank[id] ? `#${M.rank[id]}` : '–'}</span>
          <span className="ml-nm"><Pid M={M} id={id} />{SH[id]}{id === M.rec && <span className="ss-tag t-rec">Rec</span>}</span>
          <span className="ml-v">{c.rng ? c.rng(r) : show(c, x, uu.f)}</span><span className="ml-go" aria-hidden="true">›</span>
          <span className="ml-bar" aria-hidden="true"><i style={{ left: `${Math.max(0, w0)}%`, width: `${Math.max(1, w - Math.max(0, w0))}%` }} /></span>
          {r.excluded && <small className="ml-x">Not applicable: {r.excluded}</small>}
        </button></li>; })}</ol>
  </div>);
}

// side by side: two or three systems against a chosen baseline; charts on request
const SCH = [['E', 'Annual electricity'], ['brk', 'Energy breakdown'], ['W', 'Water'], ['cost', 'Cost'], ['co2', 'Carbon'], ['ew', 'Energy vs water']];
function SideBySide({ st, M, pick, setPick, openSys, sel, base, setBase }) {
  const { RES, P } = st, U = useCmpUnits(), [ch, setCh] = useState(null);
  if (sel.length < 2) return <p className="cw-none">Select two or three systems in the comparison table, then choose Compare selected.</p>;
  const p = { st, M, pick, setPick, ids: sel };
  return (<div className="sb">
    <div className="cp-sbsb"><span className="cp-sbl">Baseline</span><span className="ws-seg cp-base" role="group" aria-label="Baseline system">{sel.map((id) => <button key={id} type="button" aria-pressed={base === id} onClick={() => setBase(id)}>{M.pid[id]}<span className="cp-bn"> {SH[id]}</span></button>)}</span>
      <Tip label="About the side-by-side comparison" t="Absolute values and differences against the baseline system. ▼ lower and ▲ higher than the baseline (lower is better in every row); percentages are not shown where the baseline value is zero." /></div>
    <div className="cp-tscroll" tabIndex={0} role="region" aria-label="Side by side" data-nounits><table className="cp-sbs">
      <thead><tr><th className="c-m">Quantity</th>{sel.map((id) => <th key={id} className={id === base ? 'bl' : undefined}>
        <button type="button" className="cp-sbh" onClick={() => openSys(id)} title="Open the system details"><Pid M={M} id={id} /><span>{SH[id]}</span></button>
        <small>{M.rank[id] ? `rank #${M.rank[id]}` : 'not applicable'}{id === M.rec ? ' · recommended' : ''}{id === base ? ' · baseline' : ''}</small></th>)}</tr></thead>
      <tbody>{SBS.map((c) => { const uu = U(c), bv = c.v(RES[base]);
        return <tr key={c.k}><th className="c-m">{c.l}<small>{uu.u}</small></th>{sel.map((id) => { const r = RES[id], x = c.v(r), dx = x - bv, rel = Math.abs(bv) < 1e-9 ? null : (dx / bv) * 100, same = Math.abs(dx) <= Math.max(1e-9, Math.abs(bv) * 0.0005);
          return <td key={id} className={id === base ? 'bl' : undefined}><b>{c.rng ? c.rng(r) : show(c, x, uu.f)}</b>
            {id === base ? <small className="d">baseline</small> : same ? <small className="d">same</small>
              : <small className={`d ${dx < 0 ? 'lo' : 'hi'}`}>{dx < 0 ? '▼' : '▲'} {dx > 0 ? '+' : '−'}{show(c, Math.abs(dx), uu.f)}{rel != null ? ` (${dx > 0 ? '+' : '−'}${fmt(Math.abs(rel), Math.abs(rel) < 10 ? 1 : 0)} %)` : ' (baseline is zero)'}</small>}</td>; })}</tr>; })}
        <tr className="sb-con"><th className="c-m">Engineering constraints</th>{sel.map((id) => { const r = RES[id], nn = notesOf(st, id);
          return <td key={id} className={`${id === base ? 'bl ' : ''}${r.excluded ? 's-bad' : ''}`}>{r.excluded ? `Not applicable: ${r.excluded}` : nn.length ? <ul>{nn.map((n) => <li key={n}>{n}</li>)}</ul> : 'No restrictions'}</td>; })}</tr>
      </tbody></table></div>
    <div className="sb-ch"><span className="cw-al">Charts</span><span className="ws-seg sb-chs" role="group" aria-label="Chart">{SCH.map(([k, t]) => <button key={k} type="button" aria-pressed={ch === k} onClick={() => setCh(ch === k ? null : k)}>{t}</button>)}</span></div>
    {ch === 'E' && <Pane t="Annual cooling electricity" sub="GWh/yr"><HBars {...p} unit="GWh/yr" val={(x) => x.E / 1000} segs={[{ l: 'Electricity', c: C.ch, v: (x) => x.E / 1000 }]} txt={(x) => fmt(x.E / 1000, 1)} /></Pane>}
    {ch === 'brk' && <Pane t="Annual cooling electricity by component" sub={`GWh/yr · usual operating load ${fmt(P.lf * 100)} %`}><HBars {...p} unit="GWh/yr" val={(x) => x.E / 1000} segs={ESEG} txt={(x) => fmt(x.E / 1000, 1)} /></Pane>}
    {ch === 'W' && <Pane t="Annual water" sub="range: tower evaporation band"><WaterBars p={p} P={P} /></Pane>}
    {ch === 'cost' && <><Pane t="Annual running cost" sub="M$/yr"><HBars {...p} unit="M$/yr" val={(x) => x.run / 1e6} segs={RSEG} txt={(x) => fmt(x.run / 1e6, 2)} /></Pane>
      <Pane t="Initial cost (estimate)" sub="M$ · low – high"><CapBars p={p} /></Pane></>}
    {ch === 'co2' && <Pane t="Annual CO₂ emissions" sub="kt CO₂e/yr"><HBars {...p} unit="kt/yr" val={(x) => x.co2 / 1000} range={(x) => [x.co2Lo / 1000, x.co2Hi / 1000]} segs={CSEG} txt={(x) => fmt(x.co2 / 1000, 1)} /></Pane>}
    {ch === 'ew' && <Pane t="Electricity against water" sub="annual · lower left uses less of both"><Scatter st={st} M={M} pick={pick} setPick={setPick} ids={sel} /></Pane>}
  </div>);
}

// analysis of all systems (opened from the comparison): energy, water, cost, carbon
const ATABS = [['energy', 'Energy'], ['water', 'Water'], ['cost', 'Cost'], ['carbon', 'Carbon']];
function Analysis({ st, M, pick, setPick, atab, setAtab }) {
  const p = { st, M, pick, setPick };
  return (<div className="an">
    <div className="an-tb"><span className="ws-seg an-tabs" role="group" aria-label="Analysis">{ATABS.map(([k, t]) => <button key={k} type="button" aria-pressed={atab === k} onClick={() => setAtab(k)}>{t}</button>)}</span>
      <span className="an-cap">Select a row to show its monthly figures</span></div>
    {atab === 'energy' && <EnergyTab {...p} />}
    {atab === 'water' && <WaterTab {...p} />}
    {atab === 'cost' && <CostTab {...p} />}
    {atab === 'carbon' && <CarbonTab {...p} />}
  </div>);
}

// =====================================================================================================================
// System details: back to the comparison, the system selector, and four views (only the active one is drawn)
const STABS = [['sim', 'Simulation'], ['perf', 'Performance'], ['equip', 'Equipment'], ['tech', 'Technical data']];
const TTABS = [['op', 'Operating hours'], ['basis', 'Design basis'], ['assume', 'Assumptions'], ['diag', 'Diagnostics']];
function SysWS({ st, M, pick, setPick, back, hidden, narrow, stab, setStab, ttab, setTtab, smode, setSmode, ptab, setPtab, inp, setInp }) {
  const r = st.RES[pick], nd = diagCount(st);
  return (
    <section className={`sw sw-${stab}`} hidden={hidden} aria-label="System details">
      <div className="sw-bar">
        <button type="button" className="sw-back" onClick={back}><span aria-hidden="true">←</span> <span className="sw-bl">Back to comparison</span><span className="sw-bs">Compare</span></button>
        <SysSel st={st} M={M} pick={pick} setPick={setPick} />
        {!narrow && <button type="button" className="sw-inp" aria-pressed={inp} onClick={() => setInp(!inp)} title="Show or hide the project inputs beside the system">Project inputs</button>}
      </div>
      <div className="sw-tb">
        <div className="sw-tabs" role="tablist" aria-label="System details">{STABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={stab === k} onClick={() => setStab(k)}>{t}{k === 'tech' && nd ? <span className="sw-nd" title={`${nd} diagnostic items`}> ({nd})</span> : null}</button>)}</div>
        <span className="ws-sp" />
        {stab === 'sim' && <span className="ws-seg cp-smode" role="group" aria-label="Schematic type">
          <button type="button" aria-pressed={smode === 'op'} onClick={() => setSmode('op')}>Operating</button>
          <button type="button" aria-pressed={smode === 'concept'} onClick={() => setSmode('concept')}>Concept</button></span>}
        {stab === 'sim' && <button type="button" className="ws-ib cp-max" onClick={() => window.CPW?.toggle('max')} title="Maximise the simulation (Esc restores)" aria-label="Maximise the simulation">
          <svg viewBox="0 0 16 16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></svg></button>}
      </div>
      <div className={`sw-body${stab === 'sim' ? ` sw-dark cp-s-${smode}` : ''}`}>
        {r.excluded && (stab !== 'sim' || smode !== 'op') && <div className="cp-alert a-bad cp-vx"><b>Not applicable</b>{r.excluded}</div>}
        {stab === 'sim' && (smode === 'op'
          ? <><div className="cp-stamp s-calc"><b>Calculated</b> hourly simulation<span className="cp-stn"> of {r.o.name}</span> <Tip label="About the operating schematic" t="Operating conditions from the hourly simulation for the year, a month, a day or one hour. Year and month views show period totals, hours and averages; the day and hour views show hourly values. Select a piece of equipment for its details; Technical details under the drawing lists every value. Fluid flow animates the running pipes; Time playback steps through the period. Ctrl + wheel or pinch to zoom; double-click or Fit for the whole drawing." /></div>
            {r.excluded && <div className="cp-alert a-bad cp-vx"><b>Not applicable</b>{r.excluded}</div>}
            <Live st={st} id={pick} /></>
          : <Concept st={st} id={pick} />)}
        {stab === 'perf' && <Performance st={st} M={M} pick={pick} setPick={setPick} ptab={ptab} setPtab={setPtab} />}
        {stab === 'equip' && <div className="sw-card"><Equipment st={st} id={pick} /><p className="rx-cap">Operating values of each item over the year, a month, a day or an hour: select it on the Simulation drawing.</p></div>}
        {stab === 'tech' && <div className="sw-card">
          <span className="ws-seg sw-tt" role="group" aria-label="Technical data">{TTABS.map(([k, t]) => <button key={k} type="button" aria-pressed={ttab === k} onClick={() => setTtab(k)}>{t}{k === 'diag' && nd ? ` (${nd})` : ''}</button>)}</span>
          {ttab === 'op' && <div className="cp-cv"><Operation st={st} id={pick} /></div>}
          {ttab === 'basis' && <Basis st={st} />}
          {ttab === 'assume' && <Assumptions st={st} />}
          {ttab === 'diag' && <Diagnostics st={st} M={M} />}
        </div>}
      </div>
    </section>);
}

// one compact selector for the system shown: ‹ P4 name #1 Recommended ▾ ›; the list shows the seven systems in rank
// order with their annual electricity and water, rank, recommended / lowest-energy marks and restrictions.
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
  const tags = (id) => <>{id === M.rec && <span className="ss-tag t-rec">Recommended</span>}{id === M.low && id !== M.rec && <span className="ss-tag t-low">Lowest energy</span>}{st.RES[id].excluded && <span className="ss-tag t-x">Not applicable</span>}</>;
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

// performance of the selected system: annual figures against the recommendation, warnings, then one analysis at a time
const dPct = (x, b) => (Math.abs(b) < 1e-9 ? (Math.abs(x) < 1e-9 ? 0 : null) : ((x - b) / b) * 100);
const PTABS = [['energy', 'Energy'], ['water', 'Water'], ['cost', 'Cost'], ['carbon', 'Carbon']];
function Performance({ st, M, pick, ptab, setPtab }) {
  const { P, RES, RANK } = st, rec = M.rec ? RES[M.rec] : null, r = RES[pick], mlc = G('mlcLim')?.(), same = !rec || pick === M.rec, notes = notesOf(st, pick), pay = G('payback');
  useUnits(); const wu = UF('k m³/yr');
  const mo = useMemo(() => monthly(st, pick, [(S, h) => S.Pc[h], (S, h) => S.Pf[h], (S, h) => S.P[h] - S.Pc[h] - S.Pf[h]]), [pick, st.t]);
  const mw = useMemo(() => monthly(st, pick, [(S, h) => S.W[h]]), [pick, st.t]);
  // difference against the recommended system, as text: never colour alone
  const dv = (k, f, u, d) => { if (same || !rec) return null; const x = r[k], b = rec[k], q = dPct(x, b), dx = (x - b) * f;
    if (Math.abs(x - b) <= Math.max(1e-9, Math.abs(b) * 0.0005)) return <small className="rp-d">same as {M.pid[M.rec]}</small>;
    return <small className={`rp-d ${x < b ? 'lo' : 'hi'}`}>{x < b ? '▼' : '▲'} {q != null ? `${q > 0 ? '+' : '−'}${fmt(Math.abs(q), Math.abs(q) < 10 ? 1 : 0)} %` : `${dx > 0 ? '+' : '−'}${fmt(Math.abs(dx), d)} ${u}`} vs {M.pid[M.rec]}</small>; };
  const tot = r.Ec + r.Ef + r.Ep + r.Et;
  const share = (x) => (tot > 0 ? `${fmt((x / tot) * 100, 1)} %` : '–');
  return (<div className="pf">
    <div className="sw-card pf-k">
      <h3 className="pf-h">Annual performance<span>{same ? (rec ? `${M.pid[pick]} · recommended` : M.pid[pick]) : `differences against the recommended ${M.pid[M.rec]}`}</span></h3>
      {r.excluded && <div className="cp-alert a-bad"><b>Not applicable</b>{r.excluded}</div>}
      <table className="ws-kv cp-kpi"><tbody>
        <tr><th>Electricity</th><td>{fmt(r.E / 1000, 1)} GWh/yr{dv('E', 1 / 1000, 'GWh/yr', 1)}</td></tr>
        <tr><th>pPUE<small>cooling, annual</small></th><td>{r.ppue.toFixed(3)}</td></tr>
        <tr><th>Water</th><td data-nounits>{r.W < 1 ? '0' : `${fmt((r.W / 1000) * wu.f, dec((r.W / 1000) * wu.f))} ${wu.u}`}{dv('W', 1 / 1000, 'k m³/yr', 0)}</td></tr>
        <tr><th>Operating cost</th><td>{fmt(r.run / 1e6, 2)} M$/yr{dv('run', 1 / 1e6, 'M$/yr', 2)}</td></tr>
        <tr><th>Capital cost<small>estimate</small></th><td>{fmt(r.capLo / 1e6, 1)}–{fmt(r.capHi / 1e6, 1)} M$</td></tr>
        <tr><th>CO₂ emissions</th><td>{fmt(r.co2 / 1000, 1)} kt/yr{dv('co2', 1 / 1000, 'kt/yr', 1)}</td></tr>
        <tr><th>Peak power<small>100 % IT load</small></th><td>{fmt(r.peak / 1000, 2)} MW{dv('peak', 1 / 1000, 'MW', 2)}</td></tr>
        <tr><th>ASHRAE 90.4 MLC<small>{mlc != null ? `max ${mlc.toFixed(2)}` : 'no climate zone: not checked'}</small></th><td className={mlc != null && r.mlc > mlc ? 's-bad' : undefined}>{r.mlc.toFixed(3)}{mlc != null ? (r.mlc <= mlc ? ' ✓ meets' : ' ✕ exceeds') : ''}</td></tr>
        <tr><th>Weighted score</th><td>{r.excluded ? 'not ranked' : `${fmt(r.score, 1)} / 100 · rank #${M.rank[pick]} of ${RANK.length}`}</td></tr>
      </tbody></table>
      {notes.length > 0 && <><h4 className="pf-h4">Warnings and limits<span>{notes.length}</span></h4><ul className="cp-warns">{notes.map((n) => <li key={n}>{n}</li>)}</ul></>}
    </div>
    <div className="sw-card pf-c">
      <span className="ws-seg pf-tabs" role="group" aria-label="Analysis of the system">{PTABS.map(([k, t]) => <button key={k} type="button" aria-pressed={ptab === k} onClick={() => setPtab(k)}>{t}</button>)}</span>
      {ptab === 'energy' && <>
        <h4 className="pf-h4">Electricity by month<span>MWh · year {fmt(r.E / 1000, 1)} GWh</span></h4>
        <Columns unit="MWh" data={mo} segs={[{ l: 'Chiller compressors', c: C.ch }, { l: 'Heat-rejection fans', c: C.fan }, { l: 'Pumps, CDU pumps and fan walls', c: C.pump }]} />
        <h4 className="pf-h4">Electricity by component<span>usual operating load {fmt(P.lf * 100)} %</span></h4>
        <table className="ws-kv"><tbody>{[['Chiller compressors', r.Ec], ['Heat-rejection fans', r.Ef], ['Pumps', r.Ep], ['CDU pumps + fan walls', r.Et]].map(([l, x]) => <tr key={l}><th>{l}<small>{share(x)}</small></th><td>{fmt(x)} MWh/yr</td></tr>)}
          <tr className="rp-gap"><th>Total</th><td>{fmt(r.E)} MWh/yr</td></tr></tbody></table></>}
      {ptab === 'water' && <>
        <h4 className="pf-h4">Water by month<span>{r.W < 1 ? 'no water use' : 'm³ · from the hourly simulation'}</span></h4>
        {r.W >= 1 ? <Columns unit="m³" data={mw} segs={[{ l: 'Water', c: C.wat }]} /> : <p className="cp-none">{r.o.name} uses no water.</p>}
        <table className="ws-kv"><tbody>
          <tr><th>Annual water</th><td>{G('wTxt')?.(r) ?? `${fmt(r.W)} m³/yr`}</td></tr>
          <tr><th>Peak-day water<small>100 % IT load</small></th><td>{r.Wday < 1 ? '0' : `${fmt(r.Wday)} m³/day`}</td></tr>
          <tr><th>WUE<small>site water ÷ IT energy</small></th><td>{r.W < 1 ? '0' : r.wue.toFixed(2)} L/kWh</td></tr></tbody></table></>}
      {ptab === 'cost' && <>
        <h4 className="pf-h4">Running cost<span>electricity {P.tE} $/kWh · water {P.tW} $/m³ · demand {P.tD} $/kW-month</span></h4>
        <table className="ws-kv"><tbody>
          <tr><th>Electricity</th><td>{fmt(r.costE / 1e6, 2)} M$/yr</td></tr><tr><th>Water</th><td>{fmt(r.costW / 1e6, 2)} M$/yr</td></tr><tr><th>Demand charge</th><td>{fmt(r.costD / 1e6, 2)} M$/yr</td></tr>
          <tr className="rp-gap"><th>Total</th><td>{fmt(r.run / 1e6, 2)} M$/yr</td></tr></tbody></table>
        <h4 className="pf-h4">Initial cost and payback<Tip label="About the initial cost" t="Indicative equipment cost from the rates per kW (inputs); excludes building works, electrical and controls." /></h4>
        <table className="ws-kv"><tbody>
          <tr><th>Initial cost<small>low – high · redundancy {fmt(P.red * 100)} %</small></th><td>{fmt(r.capLo / 1e6, 1)}–{fmt(r.capHi / 1e6, 1)} M$</td></tr>
          <tr><th>Payback against air-cooled chillers<small>extra initial cost ÷ running cost saved</small></th><td>{pay ? pay(r).txt : '–'}</td></tr></tbody></table></>}
      {ptab === 'carbon' && <>
        <h4 className="pf-h4">CO₂ emissions<span>grid {(+P.ef).toFixed(3)} kg CO₂/kWh</span></h4>
        <table className="ws-kv"><tbody>
          <tr><th>Electricity</th><td>{fmt(r.co2E)} t/yr</td></tr><tr><th>Water supply</th><td>{fmt(r.co2W)} t/yr</td></tr><tr><th>Refrigerant leakage</th><td>{fmt(r.co2R)} t/yr</td></tr>
          <tr className="rp-gap"><th>Total{r.co2Hi > r.co2Lo * 1.001 ? <small>range {fmt(r.co2Lo / 1000, 1)}–{fmt(r.co2Hi / 1000, 1)} kt/yr</small> : null}</th><td>{fmt(r.co2 / 1000, 1)} kt/yr</td></tr>
          <tr><th>Carbon intensity<small>per MWh of IT energy</small></th><td>{fmt(r.co2IT, 1)} kg/MWh</td></tr></tbody></table></>}
    </div>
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
const C = { ch: '#4c7fe0', fan: '#d29b2e', pump: '#7d8a9b', term: '#2aa198', wat: '#3b9bd8', dem: '#b8902f', ref: '#b26fa6', band: '#9fb4c8' };
const ESEG = [{ l: 'Chiller compressors', c: C.ch, v: (x) => x.Ec / 1000 }, { l: 'Heat-rejection fans', c: C.fan, v: (x) => x.Ef / 1000 }, { l: 'Pumps', c: C.pump, v: (x) => x.Ep / 1000 }, { l: 'CDU pumps + fan walls', c: C.term, v: (x) => x.Et / 1000 }];
const RSEG = [{ l: 'Electricity', c: C.ch, v: (x) => x.costE / 1e6 }, { l: 'Water', c: C.wat, v: (x) => x.costW / 1e6 }, { l: 'Demand charge', c: C.dem, v: (x) => x.costD / 1e6 }];
const CSEG = [{ l: 'Electricity', c: C.ch, v: (x) => x.co2E / 1000 }, { l: 'Water supply', c: C.wat, v: (x) => x.co2W / 1000 }, { l: 'Refrigerant', c: C.ref, v: (x) => x.co2R / 1000 }];
function HBars({ st, M, pick, setPick, ids, segs, val, txt, unit, range, line, lineTxt, base = 0 }) {
  useUnits();
  const { f, u } = UF(unit);
  const rows = (ids || M.order).map((id) => { const r = st.RES[id], v = segs.map((s) => Math.max(0, s.v(r))); return { id, r, v, tot: val(r), rg: range ? range(r) : null }; });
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
const WaterBars = ({ p, P }) => <HBars {...p} unit="k m³/yr" val={(x) => x.W / 1000} range={(x) => [x.Wlo / 1000, x.Whi / 1000]} segs={[{ l: 'Water', c: C.wat, v: (x) => x.W / 1000 }]}
  line={P.tseYr > 0 ? P.tseYr / 1000 : 0} lineTxt="TSE per year" txt={(x, f) => (x.W < 1 ? '0' : fmt((x.W / 1000) * f, dec((x.W / 1000) * f)))} />;
const CapBars = ({ p }) => <HBars {...p} unit="M$" val={(x) => x.capHi / 1e6} segs={[{ l: 'Low', c: 'transparent', v: (x) => x.capLo / 1e6 }]} range={(x) => [x.capLo / 1e6, x.capHi / 1e6]} txt={(x) => `${fmt(x.capLo / 1e6, 1)}–${fmt(x.capHi / 1e6, 1)}`} />;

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
    <Pane wide t="Annual cooling electricity" sub={`GWh/yr by component · usual operating load ${fmt(P.lf * 100)} %`}>
      <HBars {...p} unit="GWh/yr" val={(x) => x.E / 1000} segs={ESEG} txt={(x) => `${fmt(x.E / 1000, 1)}`} /></Pane>
    <Pane t="Peak electrical power" sub="MW · 100 % IT load · design case"><HBars {...p} unit="MW" val={(x) => x.peak / 1000} segs={[{ l: 'Peak', c: C.ch, v: (x) => x.peak / 1000 }]} txt={(x) => fmt(x.peak / 1000, 2)} /></Pane>
    <Pane t="Annual pPUE (cooling)" sub="(IT + cooling) ÷ IT" tip="Cooling partial PUE over the year at the usual operating load. Cooling plant only: UPS and electrical losses are not included.">
      <HBars {...p} unit="pPUE" base={1} val={(x) => x.ppue} segs={[{ l: 'pPUE', c: C.term, v: (x) => x.ppue - 1 }]} txt={(x) => x.ppue.toFixed(3)} /></Pane>
    <Pane wide t={`${M.pid[pick]} ${SH[pick]}: electricity by month`} sub={`MWh · from the hourly simulation · year ${fmt(r.E / 1000, 1)} GWh`}>
      <Columns unit="MWh" data={mo} segs={[{ l: 'Chiller compressors', c: C.ch }, { l: 'Heat-rejection fans', c: C.fan }, { l: 'Pumps, CDU pumps and fan walls', c: C.pump }]} /></Pane>
  </div>);
}
function WaterTab({ st, M, pick, setPick }) {
  const { P } = st, r = st.RES[pick], p = { st, M, pick, setPick };
  const mo = useMemo(() => monthly(st, pick, [(S, h) => S.W[h]]), [pick, st.t]);
  const wet = M.order.some((i) => st.RES[i].W >= 1);
  return (<div className="cp-grid">
    <Pane wide t="Annual water" sub={`k m³/yr · usual operating load ${fmt(P.lf * 100)} %`} tip="Make-up water of the cooling towers (evaporation and blowdown) or the adiabatic pads. The range on tower plants is the evaporation factor band, 0.15–0.27 % per kelvin of range.">
      <WaterBars p={p} P={P} /></Pane>
    <Pane t="Peak-day water" sub="m³/day · 100 % IT load"><HBars {...p} unit="m³/day" val={(x) => x.Wday} segs={[{ l: 'Peak day', c: C.wat, v: (x) => x.Wday }]} line={P.tseDay > 0 ? P.tseDay : 0} lineTxt="TSE per day"
      txt={(x, f) => (x.Wday < 1 ? '0' : fmt(x.Wday * f))} /></Pane>
    <Pane t="Annual WUE" sub="site water ÷ IT energy"><HBars {...p} unit="L/kWh" val={(x) => x.wue} segs={[{ l: 'WUE', c: C.wat, v: (x) => x.wue }]} txt={(x, f) => (x.W < 1 ? '0' : (x.wue * f).toFixed(2))} /></Pane>
    <Pane wide t={`${M.pid[pick]} ${SH[pick]}: water by month`} sub={r.W < 1 ? 'no water use' : `m³ · from the hourly simulation`}>
      {wet && r.W >= 1 ? <Columns unit="m³" data={mo} segs={[{ l: 'Water', c: C.wat }]} /> : <p className="cp-none">{r.o.name} uses no water.</p>}</Pane>
  </div>);
}
function CostTab({ st, M, pick, setPick }) {
  const { P } = st, p = { st, M, pick, setPick }, pay = G('payback');
  return (<div className="cp-grid">
    <Pane wide t="Annual running cost of cooling" sub={`M$/yr · electricity ${P.tE} $/kWh · water ${P.tW} $/m³ · demand ${P.tD} $/kW-month`}>
      <HBars {...p} unit="M$/yr" val={(x) => x.run / 1e6} segs={RSEG} txt={(x) => fmt(x.run / 1e6, 2)} /></Pane>
    <Pane t="Initial cost (estimate)" sub={`M$ · low – high · redundancy ${fmt(P.red * 100)} %`} tip="Indicative equipment cost from the rates per kW (inputs); excludes building works, electrical and controls.">
      <CapBars p={p} /></Pane>
    <Pane t="Payback against air-cooled chillers" sub="extra initial cost ÷ running cost saved">
      <table className="cp-tt"><tbody>{M.order.map((id) => { const r = st.RES[id], pb = pay ? pay(r) : null;
        return <tr key={id} className={`${pick === id ? 'on' : ''}${r.excluded ? ' x' : ''}`} onClick={() => setPick(id)}><td className="cb-no"><Pid M={M} id={id} /></td><th>{SH[id]}</th><td>{pb ? pb.txt : '–'}</td></tr>; })}</tbody></table></Pane>
  </div>);
}
function CarbonTab({ st, M, pick, setPick }) {
  const { P } = st, p = { st, M, pick, setPick }, ref = (G('REFRIGERANTS') || {})[P.refr];
  return (<div className="cp-grid">
    <Pane wide t="Annual CO₂ emissions" sub={`kt CO₂e/yr · grid ${(+P.ef).toFixed(3)} kg CO₂/kWh${ref ? ` · ${ref.name}, leak ${fmt(P.leak * 100, 1)} %/yr` : ''}`} tip="Electricity × grid emission factor, plus water × the energy to supply it × the grid factor, plus refrigerant leakage × GWP. The range covers the water-supply carbon band where the utility publishes one.">
      <HBars {...p} unit="kt/yr" val={(x) => x.co2 / 1000} range={(x) => [x.co2Lo / 1000, x.co2Hi / 1000]} segs={CSEG} txt={(x) => fmt(x.co2 / 1000, 1)} /></Pane>
    <Pane t="Carbon intensity" sub="kg CO₂e per MWh of IT energy"><HBars {...p} unit="kg/MWh" val={(x) => x.co2IT} segs={[{ l: 'Intensity', c: C.ch, v: (x) => x.co2IT }]} txt={(x) => fmt(x.co2IT, 1)} /></Pane>
    <Pane t="Refrigerant leakage" sub="t CO₂e/yr · charge × leak rate × GWP"><HBars {...p} unit="t/yr" val={(x) => x.co2R} segs={[{ l: 'Refrigerant', c: C.ref, v: (x) => x.co2R }]} txt={(x) => fmt(x.co2R)} /></Pane>
  </div>);
}

function Scatter({ st, M, pick, setPick, ids }) {
  useUnits();
  const [ref, w] = useWidth(), { RES } = st, wu = UF('k m³/yr');
  const pts = (ids || M.order).map((id) => ({ id, r: RES[id], x: RES[id].E / 1000, y: (RES[id].W / 1000) * wu.f }));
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

// every result of every plant (the Results sheet of the Excel workbook)
function FullTable({ st, M, pick }) {
  const { RES } = st, pay = G('payback');
  const cols = [['Electricity', 'MWh/yr', (r) => fmt(r.E)], ['Peak power', 'MW', (r) => fmt(r.peak / 1000, 2)], ['pPUE', 'cooling', (r) => r.ppue.toFixed(3)], ['WUE', 'L/kWh', (r) => r.wue.toFixed(3)], ['MLC', 'annual', (r) => r.mlc.toFixed(3)],
    ['Water', 'm³/yr', (r) => fmt(r.W)], ['Peak day water', 'm³/day', (r) => fmt(r.Wday)], ['CO₂', 't/yr', (r) => fmt(r.co2)], ['Running cost', 'k$/yr', (r) => fmt(r.run / 1e3)], ['Initial cost', 'M$', (r) => `${fmt(r.capLo / 1e6, 1)}–${fmt(r.capHi / 1e6, 1)}`],
    ['Payback', 'vs air-cooled', (r) => (pay ? pay(r).txt : '–')], ['Chillers', 'MWh/yr', (r) => fmt(r.Ec)], ['Heat-rejection fans', 'MWh/yr', (r) => fmt(r.Ef)], ['Pumps', 'MWh/yr', (r) => fmt(r.Ep)], ['CDU pumps + fan walls', 'MWh/yr', (r) => fmt(r.Et)],
    ['CO₂ electricity', 't/yr', (r) => fmt(r.co2E)], ['CO₂ water', 't/yr', (r) => fmt(r.co2W)], ['CO₂ refrigerant', 't/yr', (r) => fmt(r.co2R)]];
  return (<div className="cp-tscroll" tabIndex={0} role="region" aria-label="Full results table"><table className="ws-tab cp-full"><thead><tr><th>Rank</th><th>ID</th><th>Plant</th>{cols.map((c) => <th key={c[0]}>{c[0]}<small>{c[1]}</small></th>)}<th>Status</th></tr></thead>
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
  return (<div className="cp-tscroll"><table className="ws-tab cp-diag"><thead><tr><th>Item</th><th>Status</th><th>Detail</th></tr></thead>
    <tbody>{rows.map(([a, b, c, k], i) => <tr key={i}><td>{a}</td><td className={`s-${k}`}>{b}</td><td>{c}</td></tr>)}</tbody></table></div>);
}
