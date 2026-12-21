// Cooling Plant Selector: the views opened on request, loaded after the comparison (System details, analysis charts, the
// full results table, the matrix charts). Moved unchanged from ResultsApp.jsx so the comparison loads less code first.
import { useEffect, useMemo, useRef, useState } from 'react';
import { G, fmt, MON, Live, Operation, Equipment } from './cpViews.jsx';
import { SH, Pid, useUnits, UF, niceStep, dec, useWidth, Tip, notesOf } from './cpShared.jsx';

// charts of the systems in the decision matrix (opened on request)
export function MatrixCharts({ st, M, pick, setPick, ids, ch }) {
  const { P } = st, p = { st, M, pick, setPick, ids };
  return (<>
    {ch === 'E' && <Pane t="Annual cooling electricity" sub="GWh/yr"><HBars {...p} unit="GWh/yr" val={(x) => x.E / 1000} segs={[{ l: 'Electricity', c: C.ch, v: (x) => x.E / 1000 }]} txt={(x) => fmt(x.E / 1000, 1)} /></Pane>}
    {ch === 'brk' && <Pane t="Annual cooling electricity by component" sub={`GWh/yr · usual operating load ${fmt(P.lf * 100)} %`}><HBars {...p} unit="GWh/yr" val={(x) => x.E / 1000} segs={ESEG} txt={(x) => fmt(x.E / 1000, 1)} /></Pane>}
    {ch === 'W' && <Pane t="Annual water" sub="range: tower evaporation band"><WaterBars p={p} P={P} /></Pane>}
    {ch === 'cost' && <><Pane t="Annual running cost" sub="M$/yr"><HBars {...p} unit="M$/yr" val={(x) => x.run / 1e6} segs={RSEG} txt={(x) => fmt(x.run / 1e6, 2)} /></Pane>
      <Pane t="Initial cost (estimate)" sub="M$ · low – high"><CapBars p={p} /></Pane></>}
    {ch === 'co2' && <Pane t="Annual CO₂ emissions" sub="kt CO₂e/yr"><HBars {...p} unit="kt/yr" val={(x) => x.co2 / 1000} range={(x) => [x.co2Lo / 1000, x.co2Hi / 1000]} segs={CSEG} txt={(x) => fmt(x.co2 / 1000, 1)} /></Pane>}
    {ch === 'ew' && <Pane t="Electricity against water" sub="annual · lower left uses less of both"><Scatter st={st} M={M} pick={pick} setPick={setPick} ids={ids} /></Pane>}
  </>);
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

export { Analysis, SysWS, FullTable };
