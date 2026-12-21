// Cooling Plant Selector workspace (React island): System comparison (the primary results screen) and System details
// (simulation, performance, equipment, technical data), opened by selecting a system.
// The calculation runs in app.js (inputs, model, PDF / Excel). On every run it fires "oel:run"; this island reads the
// tool's state (P, RES, DES, RANK, SCEN, WX) and draws it. Nothing here calculates the plants: tables and charts show
// the model's own results (annual figures, hourly series summed by month), formatted for the screen.
// The comparison is drawn from this module; System details, the analysis charts, the full results table and the matrix
// charts are loaded on request (cpMore.jsx), so the comparison needs less code before it appears.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import './rx.css';
import './lv.css';
import { G, fmt } from './cpUtil.js';
import { SH, Pid, Nm, useKept, useMq, Tip, notesOf, CMP, PEAK, useCmpUnits, show } from './cpShared.jsx';

export { Timeline } from './cpTimeline.jsx';   // used by the tank tools

const loadMore = () => import('./cpMore.jsx');
const SysWS = lazy(() => loadMore().then((m) => ({ default: m.SysWS })));
const Analysis = lazy(() => loadMore().then((m) => ({ default: m.Analysis })));
const FullTable = lazy(() => loadMore().then((m) => ({ default: m.FullTable })));
const MatrixCharts = lazy(() => loadMore().then((m) => ({ default: m.MatrixCharts })));
const Wait = ({ t = 'Loading' }) => <div className="cp-wait" role="status"><i aria-hidden="true" />{t}</div>;

const readState = () => ({ P: G('P'), RES: G('RES'), DES: G('DES'), RANK: G('RANK'), SCEN: G('SCEN'), WX: G('WX'), t: Date.now() });
const WLf = () => ({ plenty: G('tseOn')?.() ? 'Within TSE allocation' : 'If TSE is available', limited: 'If TSE is limited', none: 'If there is no water' });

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
const exportMenu = (e) => { e.stopPropagation(); const b = document.getElementById('rptBtn'); if (b && !b.disabled) { b.click(); b.scrollIntoView?.({ block: 'nearest' }); } };
const stop = (e) => e.stopPropagation();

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
  // comparison state (kept when going to System details and back): sub-view, sort, systems ticked, baseline,
  // and which comparison is open (the systems selected, or all applicable systems; the selection is kept either way)
  const [cview, setCview] = useState('table');
  const [cmode, setCmode] = useState('sel');
  const [sort, setSort] = useState(null);
  const [sel0, setSel] = useKept('cmpSel', null), [base0, setBase] = useKept('cmpBase', null);
  const [atab, setAtab] = useKept('atab', 'energy');
  // system details state
  const [stab, setStab] = useState('sim'), [ttab, setTtab] = useState('op');
  const [smode, setSmode] = useKept('smode', 'op'), [ptab, setPtab] = useKept('ptab', 'energy');
  const [inp, setInp] = useState(false);
  useEffect(() => { const on = () => setSt(readState()); window.addEventListener('oel:run', on); if (G('RES')) on(); return () => window.removeEventListener('oel:run', on); }, []);
  const M = useModel(st);
  // after a run: keep the system the user opened; otherwise the recommended system (top of the ranking)
  useEffect(() => { if (!M) return; const keep = userPick.current && pick && st.RES[pick];
    const id = keep ? pick : (M.rec && st.RES[M.rec] ? M.rec : M.order.find((i) => st.RES[i])); if (id) { setPickS(id); G('setPick')?.(id); } }, [st && st.t]);
  // once the comparison is shown, the views opened on request are fetched in the background (nothing is drawn)
  useEffect(() => { if (!M) return undefined; const t = setTimeout(() => { const ric = window.requestIdleCallback || ((f) => setTimeout(f, 1)); ric(() => { loadMore().catch(() => {}); }); }, 3000); return () => clearTimeout(t); }, [!!M]);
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
  // systems ticked for Compare selected: any applicable systems (two or more to compare); first visit: the top two of the ranking
  const ok = (x) => st.RES[x] && !st.RES[x].excluded;
  let sel = Array.isArray(sel0) ? sel0.filter(ok) : null;
  if (!sel || (sel0.length && !sel.length)) sel = st.RANK.slice(0, 2);
  const cmp = { st, M, pick: id, setPick, openSys, cview, setCview, cmode, setCmode, sort, setSort, sel, setSel, base0, setBase, atab, setAtab, narrow, phone };
  return (
    <div className="cpw-main" data-ws={ws}>
      <CompareWS {...cmp} hidden={ws !== 'cmp'} />
      {seenSys && <Suspense fallback={<section className="sw" hidden={ws !== 'sys'} aria-label="System details"><Wait t="Loading the system details" /></section>}>
        <SysWS st={st} M={M} pick={id} setPick={setPick} back={back} hidden={ws !== 'sys'} narrow={narrow} phone={phone}
          stab={stab} setStab={setStab} ttab={ttab} setTtab={setTtab} smode={smode} setSmode={setSmode} ptab={ptab} setPtab={setPtab} inp={inp} setInp={setInp} /></Suspense>}
    </div>);
}

// =====================================================================================================================
// System comparison: project summary, recommended system, the comparison table of all seven systems, the two comparison
// options (Compare selected, Compare all); the decision matrix, analysis charts and the full results table open on request
// (sub-views with a way back)

// before the first comparison: the same layout with the project and the seven systems, values pending (the page itself
// carries the same placeholder until this module has loaded)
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

// the calculation basis (weather, loads, model): behind the ⓘ beside the project line
function basisTxt(st) {
  const { P, WX } = st, s = WX.station;
  return `Weather: ${WX.name}${s ? `, ${s.station} (WMO ${s.wmo}), TMYx ${s.period}` : WX.synthetic ? ', approximate year from monthly normals' : ', uploaded weather file'}, ${fmt(WX.T.length)} h. `
    + `Annual results at the usual operating load, ${fmt(P.lf * 100)} %; peak values at 100 % IT load. Liquid loop ${fmt(P.lcp * 100)} %, air loop ${fmt(P.acp * 100)} % of the IT load. `
    + 'Lower is better in every column; capital cost is compared at the middle of its range. Hourly simulation, model v2026.12.';
}

function CompareWS(p) {
  const { st, M, cview, setCview, cmode, sel, hidden, phone } = p, { P, WX, RANK } = st;
  const mw = fmt(P.Qd / 1000, P.Qd < 10000 ? 1 : 0), top = useRef(null);
  useEffect(() => { top.current?.scrollTo?.(0, 0); }, [cview, cmode]);
  const n = cmode === 'all' ? RANK.length : sel.length;
  const title = cview === 'mx' ? (cmode === 'all' ? `All applicable systems (${n})` : `Selected systems (${n})`) : cview === 'ana' ? 'Analysis' : 'Full results table';
  return (
    <section className="cw" hidden={hidden} aria-label="System comparison" ref={top}>
      <div className="cw-head">
        <h2>System comparison</h2>
        <p className="cw-proj">
          <b>{WX.name}</b><span className="cw-dot"> · </span><b>{mw} MW</b> IT<span className="cw-dot"> · </span>{RANK.length} of {M.order.length} systems applicable
          <Tip label="Calculation basis" t={basisTxt(st)} />
        </p>
        {phone && <button type="button" className="cw-edit" onClick={() => window.CPW?.tab?.('setup')}>Edit</button>}
      </div>
      {cview === 'table'
        ? <CompareMain {...p} />
        : <div className="cw-sub">
          <div className="cw-subh"><button type="button" className="cw-back" onClick={() => setCview('table')}><span aria-hidden="true">←</span> All systems</button><h3>{title}</h3></div>
          {cview === 'mx' && <Matrix {...p} ids={cmode === 'all' ? RANK : RANK.filter((x) => sel.includes(x))} all={cmode === 'all'} />}
          {cview === 'ana' && <Suspense fallback={<Wait />}><Analysis {...p} /></Suspense>}
          {cview === 'full' && <Suspense fallback={<Wait />}><FullTable st={st} M={M} pick={p.pick} /></Suspense>}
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
  const { st, M, openSys, setCview, setCmode, sel, phone, setAtab } = p, { RES, RANK } = st, v = useVerdict(st), [info, setInfo] = useState(false);
  const rec = M.rec ? RES[M.rec] : null, rn = rec ? notesOf(st, M.rec) : [];
  const open = (m) => { setCmode(m); setCview('mx'); };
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
      <span className="cw-cmp" role="group" aria-label="Compare systems">
        <button type="button" className="cw-pri" disabled={sel.length < 2} onClick={() => open('sel')} title={sel.length < 2 ? 'Select at least two applicable systems' : 'Decision matrix of the systems selected'}>Compare selected<span className="cw-n"> ({sel.length})</span></button>
        <button type="button" className="cw-all" disabled={RANK.length < 2} onClick={() => open('all')} title="Decision matrix of every applicable system">Compare all<span className="cw-n"> ({RANK.length})</span></button>
      </span>
      <span className="cw-ana" role="group" aria-label="Analysis"><span className="cw-al">Analysis</span>{[['energy', 'Energy'], ['water', 'Water'], ['cost', 'Cost'], ['carbon', 'Carbon']].map(([k, t]) => <button key={k} type="button" onClick={() => { setAtab(k); setCview('ana'); }}>{t}</button>)}</span>
      <button type="button" className="cw-lk" onClick={() => setCview('full')}>Full results table</button>
      <span className="cw-sp" />
      <button type="button" className="cw-exp" onClick={exportMenu}>Export report</button>
    </div>
  </div>);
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

// selection for Compare selected: any applicable system, no upper limit
const tick = (sel, setSel, id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
const ckLabel = (M, id, nm, on) => `${on ? 'Remove' : 'Select'} ${M.pid[id]} ${nm} ${on ? 'from' : 'for'} Compare selected`;
// not applicable: marked in the row, the reason on request
const NotApp = ({ M, id, r }) => <span className="cw-na" onClick={stop}>Not applicable<Tip label={`Why ${M.pid[id]} ${SH[id]} is not applicable`} t={r.excluded} /></span>;

// the comparison table: all seven systems, sortable, ranked by default; a row opens the system
function CmpTable({ st, M, pick, openSys, sort, setSort, sel, setSel }) {
  const { RES, RANK } = st, U = useCmpUnits();
  let rows = M.order;
  if (sort) { const c = CMP.find((x) => x.k === sort[0]); rows = [...rows].sort((a, b) => (sort[0] === 'rank' ? ((M.rank[a] || 99) - (M.rank[b] || 99)) : c.v(RES[a]) - c.v(RES[b])) * sort[1]); }
  const best = Object.fromEntries(CMP.map((c) => [c.k, RANK.length ? Math.min(...RANK.map((i) => c.v(RES[i]))) : null]));
  const isBest = (c, r) => !r.excluded && best[c.k] != null && c.v(r) <= best[c.k] * (1 + 1e-6) + 1e-9;
  const sortBy = (k) => setSort(sort && sort[0] === k ? (sort[1] === 1 ? [k, -1] : null) : [k, 1]);
  const ar = (k) => (sort && sort[0] === k ? (sort[1] === 1 ? '▲' : '▼') : '');
  const as = (k) => (sort && sort[0] === k ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none');
  return (
    <div className="cw-tw" tabIndex={0} role="region" aria-label="Comparison of all cooling systems" data-nounits>
      <table className="cw-t">
        <thead><tr>
          <th className="c-ck"><span className="cp-vh">Select for Compare selected</span></th>
          <th className="c-sys">System</th>
          {CMP.map((c) => { const uu = U(c); return <th key={c.k} aria-sort={as(c.k)}><button type="button" onClick={() => sortBy(c.k)}>{c.l}<small>{uu.u}</small><span className="c-ar" aria-hidden="true">{ar(c.k)}</span></button></th>; })}
          <th className="c-rk" aria-sort={as('rank')}><button type="button" onClick={() => sortBy('rank')} title="Weighted ranking">Rank<small>weighted</small><span className="c-ar" aria-hidden="true">{ar('rank')}</span></button></th>
          <th className="c-go"><span className="cp-vh">Details</span></th></tr></thead>
        <tbody>{rows.map((id) => { const r = RES[id], on = sel.includes(id), nn = notesOf(st, id).length;
          return <tr key={id} className={`${id === M.rec ? 'rec ' : ''}${pick === id ? 'on ' : ''}${r.excluded ? 'x' : ''}`} onClick={() => openSys(id)}>
            <td className="c-ck" onClick={stop}><button type="button" className="cp-ck" aria-pressed={on} disabled={!!r.excluded} onClick={() => tick(sel, setSel, id)}
              aria-label={ckLabel(M, id, r.o.short, on)} title={r.excluded ? 'Not applicable: not compared' : on ? 'Remove from Compare selected' : 'Select for Compare selected'}>{on ? '✓' : ''}</button></td>
            <td className="c-sys"><button type="button" className="cw-sys" onClick={(e) => { e.stopPropagation(); openSys(id); }} title={`${r.o.name}: open the system details`}>
              <Pid M={M} id={id} /><Nm id={id} r={r} />{id === M.rec && <span className="ss-tag t-rec">Recommended</span>}{id === M.low && id !== M.rec && <span className="ss-tag t-low">Lowest energy</span>}</button>
              {r.excluded ? <small className="cw-why x"><NotApp M={M} id={id} r={r} /></small> : nn ? <small className="cw-why">{nn} engineering note{nn > 1 ? 's' : ''}</small> : null}</td>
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
        <button type="button" className="cp-ck" aria-pressed={on} disabled={!!r.excluded} onClick={() => tick(sel, setSel, id)} aria-label={ckLabel(M, id, SH[id], on)}>{on ? '✓' : ''}</button>
        <button type="button" className="ml-main" onClick={() => openSys(id)}>
          <span className="ml-rk">{M.rank[id] ? `#${M.rank[id]}` : '–'}</span>
          <span className="ml-nm"><Pid M={M} id={id} />{SH[id]}{id === M.rec && <span className="ss-tag t-rec">Rec</span>}</span>
          <span className="ml-v">{c.rng ? c.rng(r) : show(c, x, uu.f)}</span><span className="ml-go" aria-hidden="true">›</span>
          <span className="ml-bar" aria-hidden="true"><i style={{ left: `${Math.max(0, w0)}%`, width: `${Math.max(1, w - Math.max(0, w0))}%` }} /></span>
        </button>
        {r.excluded && <span className="ml-x"><NotApp M={M} id={id} r={r} /></span>}</li>; })}</ol>
  </div>);
}

// =====================================================================================================================
// decision matrix: the systems compared as columns, the quantities as rows. Essential rows first; differences against a
// chosen baseline, further metrics and charts only when asked for. Best value of each row marked; the recommended system
// and the weighted ranking shown as the model gives them. Engineering notes of the systems compared always shown.
const MXE = [{ ...CMP[0], l: 'Annual cooling electricity' }, { ...CMP[1], l: 'Cooling pPUE', u: 'annual' }, { ...CMP[2], l: 'Annual water' },
  { ...CMP[3], l: 'Annual operating cost' }, { ...CMP[4], l: 'Initial capital cost', u: 'M$ · low–high' }, { ...CMP[5], l: 'Annual carbon emissions' }];
const MXD = [{ ...PEAK, l: 'Peak electrical power', u: 'MW · 100 % IT load' }, { k: 'mlc', l: 'ASHRAE 90.4 MLC', u: 'annual', v: (r) => r.mlc, d: 3, fix: true },
  { k: 'Wday', l: 'Peak-day water', u: 'm³/day', v: (r) => r.Wday, d: 0, watd: true }, { k: 'wue', l: 'WUE', u: 'L/kWh', v: (r) => (r.W < 1 ? 0 : r.wue), d: 2, fix: true },
  { k: 'Ec', l: 'Chiller compressors', u: 'MWh/yr', v: (r) => r.Ec, d: 0 }, { k: 'Ef', l: 'Heat-rejection fans', u: 'MWh/yr', v: (r) => r.Ef, d: 0 },
  { k: 'Ep', l: 'Pumps', u: 'MWh/yr', v: (r) => r.Ep, d: 0 }, { k: 'Et', l: 'CDU pumps + fan walls', u: 'MWh/yr', v: (r) => r.Et, d: 0 },
  { k: 'pay', l: 'Payback', u: 'against air-cooled chillers', txt: (r) => { const pay = G('payback'); return pay ? pay(r).txt : '–'; } }];
const SCH = [['E', 'Annual electricity'], ['brk', 'Energy breakdown'], ['W', 'Water'], ['cost', 'Cost'], ['co2', 'Carbon'], ['ew', 'Energy vs water']];
function Matrix({ st, M, pick, setPick, openSys, ids, all, base0, setBase }) {
  const { RES } = st, U = useCmpUnits(), [dif, setDif] = useState(false), [more, setMore] = useState(false), [ch, setCh] = useState(null);
  if (ids.length < 2) return <p className="cw-none">Select two or more applicable systems in the comparison table, then choose Compare selected.</p>;
  const base = ids.includes(base0) ? base0 : ids.includes(M.rec) ? M.rec : ids[0];
  const out = all ? M.order.filter((x) => RES[x].excluded) : [];
  const notes = Object.fromEntries(ids.map((x) => [x, notesOf(st, x)])), anyNote = ids.some((x) => notes[x].length);
  const lo = Math.min(...ids.map((x) => M.rank[x] || 99));
  const row = (c) => { const uu = U(c), vals = c.v ? ids.map((x) => c.v(RES[x])) : null, mn = vals && Math.min(...vals), mx = vals && Math.max(...vals);
    const spread = vals && mx - mn > Math.max(1e-9, Math.abs(mx) * 1e-6), bv = c.v ? c.v(RES[base]) : 0;
    return <tr key={c.k}><th scope="row" className="c-m">{c.l}<small>{uu.u}</small></th>{ids.map((id, j) => { const r = RES[id];
      if (!c.v) return <td key={id} className={dif && id === base ? 'bl' : undefined}>{c.txt(r)}</td>;
      const x = vals[j], b = spread && x - mn <= Math.max(1e-9, Math.abs(mn) * 0.0005),   // equal to the best as shown (within 0.05 %)
        dx = x - bv, rel = Math.abs(bv) < 1e-9 ? null : (dx / bv) * 100, same = Math.abs(dx) <= Math.max(1e-9, Math.abs(bv) * 0.0005);
      return <td key={id} className={`${b ? 'bst ' : ''}${dif && id === base ? 'bl' : ''}`}>
        <span className="mx-v">{c.rng ? c.rng(r) : show(c, x, uu.f)}{b && <span className="mx-b" title="Best of the systems compared"><span aria-hidden="true">✓</span><span className="cp-vh"> best</span></span>}</span>
        {dif && (id === base ? <small className="d">baseline</small> : same ? <small className="d">same</small>
          : <small className={`d ${dx < 0 ? 'lo' : 'hi'}`}>{dx < 0 ? '▼' : '▲'} {dx > 0 ? '+' : '−'}{show(c, Math.abs(dx), uu.f)}{rel != null ? ` (${dx > 0 ? '+' : '−'}${fmt(Math.abs(rel), Math.abs(rel) < 10 ? 1 : 0)} %)` : ' (baseline is zero)'}</small>)}</td>; })}</tr>; };
  return (<div className="mx">
    <div className="mx-tb">
      <span className="ws-seg mx-opt" role="group" aria-label="Show more">
        <button type="button" aria-pressed={dif} onClick={() => setDif(!dif)}>Differences</button>
        <button type="button" aria-pressed={more} onClick={() => setMore(!more)}>More metrics</button>
        <button type="button" aria-pressed={!!ch} onClick={() => setCh(ch ? null : 'E')}>Charts</button></span>
      {dif && <span className="mx-bln">against <b>{M.pid[base]} {SH[base]}</b></span>}
      <Tip label="About the decision matrix" t="The systems compared as columns, lower is better in every row; ✓ marks the best value of each row among them. Differences shows each system against the baseline, ▼ lower and ▲ higher; no percentage where the baseline value is zero. Set any column as the baseline with its Set baseline button. Capital cost is compared at the middle of its range. Select a system heading for its details." />
    </div>
    <div className="mx-w" tabIndex={0} role="region" aria-label="Decision matrix" data-nounits style={{ '--n': ids.length }}>
      <table className="mx-t">
        <thead><tr><th scope="col" className="c-m">Metric</th>{ids.map((id) => <th key={id} scope="col" className={`${id === M.rec ? 'rec ' : ''}${dif && id === base ? 'bl' : ''}`}>
          <button type="button" className="mx-h" onClick={() => openSys(id)} title={`${RES[id].o.name}: open the system details`}><Pid M={M} id={id} /><span className="mx-n">{SH[id]}</span></button>
          {id === M.rec && <span className="ss-tag t-rec">Recommended</span>}
          {dif && <button type="button" className="mx-bb" aria-pressed={id === base} onClick={() => setBase(id)} aria-label={`${id === base ? 'Baseline' : 'Set baseline'} ${M.pid[id]} ${SH[id]}`}>{id === base ? 'Baseline' : 'Set baseline'}</button>}</th>)}</tr></thead>
        <tbody>
          {MXE.map(row)}
          <tr className="mx-rk"><th scope="row" className="c-m">Weighted ranking<small>score / 100</small></th>{ids.map((id) => { const r = RES[id], b = M.rank[id] === lo;
            return <td key={id} className={`${b ? 'bst ' : ''}${dif && id === base ? 'bl' : ''}`}><span className="mx-v">#{M.rank[id]}{b && <span className="mx-b" title="Highest ranked of the systems compared"><span aria-hidden="true">✓</span><span className="cp-vh"> best</span></span>}</span><small>{fmt(r.score, 1)}</small></td>; })}</tr>
          {more && <tr className="mx-gap"><th scope="rowgroup" colSpan={ids.length + 1}><span>Detailed performance</span></th></tr>}
          {more && MXD.map(row)}
          {anyNote && <tr className="mx-con"><th scope="row" className="c-m">Engineering notes</th>{ids.map((id) => <td key={id} className={dif && id === base ? 'bl' : undefined}>{notes[id].length ? <ul>{notes[id].map((n) => <li key={n}>{n}</li>)}</ul> : 'None'}</td>)}</tr>}
        </tbody></table>
    </div>
    {out.length > 0 && <p className="mx-out">Not applicable, not compared:{out.map((x) => <span key={x} className="mx-oi"><Pid M={M} id={x} />{SH[x]}<Tip label={`Why ${M.pid[x]} ${SH[x]} is not applicable`} t={RES[x].excluded} /></span>)}</p>}
    {ch && <>
      <div className="sb-ch"><span className="cw-al">Charts</span><span className="ws-seg sb-chs" role="group" aria-label="Chart">{SCH.map(([k, t]) => <button key={k} type="button" aria-pressed={ch === k} onClick={() => setCh(k)}>{t}</button>)}</span></div>
      <Suspense fallback={<Wait />}><MatrixCharts st={st} M={M} pick={pick} setPick={setPick} ids={ids} ch={ch} /></Suspense></>}
  </div>);
}
