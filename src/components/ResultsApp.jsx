// Cooling Plant Selector results (React island). The calculation runs in app.js (inputs panel, model, PDF / Excel);
// on every run it fires "oel:run" and this island draws the results from its state: P, RES, DES, RANK, SCEN, WX.
import { useEffect, useMemo, useRef, useState } from 'react';
import './rx.css';
import './lv.css';
import BmsPlant from './BmsPlant.jsx';

const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const HR = { acc: 'Air-cooled condensers', accfc: 'Dry coolers (free cooling)', acad: 'Pad-cooled condensers', adia: 'Adiabatic coolers', wcc: 'Cooling towers', hyb: 'Dry coolers + towers', wcdc: 'Dry coolers' };
const DRV = { wcc: 'wb', hyb: 'wb' };
const hourTxt = (wx, h) => { const sc = 8760 / wx.T.length, hr = Math.floor(h * sc), m = wx.mon[h]; let d0 = 0; for (let i = 0; i < m; i++) d0 += MD[i]; return `${Math.floor(hr / 24) - d0 + 1} ${MON[m]}, ${String(hr % 24).padStart(2, '0')}:00`; };
const readState = () => ({ P: G('P'), RES: G('RES'), DES: G('DES'), RANK: G('RANK'), SCEN: G('SCEN'), WX: G('WX'), t: Date.now() });
const loopsOf = (P) => P.loops.map((L, i) => i).filter((i) => P.loops[i].Q > 0);

export default function ResultsApp() {
  const [st, setSt] = useState(() => (G('RES') ? readState() : null));
  const [pick, setPick] = useState(null);
  const [all, setAll] = useState(false);
  useEffect(() => { const on = () => setSt(readState()); window.addEventListener('oel:run', on); if (G('RES')) on(); return () => window.removeEventListener('oel:run', on); }, []);
  const go = (el) => setTimeout(() => document.getElementById(el)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  const open = (id) => { if (id === pick) return back(); setPick(id); G('setPick')?.(id); go('rx-det'); };
  const back = () => { setPick(null); G('setPick')?.(null); go('rx-sched'); };
  // after every run the top system (first row of the table) opens with its simulation, without moving the page
  useEffect(() => { if (!st || !st.RES) return; const sc = st.SCEN || {}, WL = WLf();
    const rec = [...new Set(Object.keys(WL).map((w) => sc[w]).filter(Boolean))], top = [...rec, ...G('order')().filter((i) => !rec.includes(i))].find((i) => st.RES[i]);
    if (top) { setPick(top); G('setPick')?.(top); } }, [st && st.t]);
  if (!st || !st.RES) return <div className="rx-panel rx-empty">Loading the weather year…</div>;
  return (<>
    <Overview st={st} all={all} setAll={setAll} open={open} pick={pick} />
    {pick && st.RES[pick] && <Details st={st} id={pick} back={back} />}
  </>);
}

const WLf = () => ({ plenty: G('tseOn')?.() ? 'Within TSE allocation' : 'If TSE is available', limited: 'If TSE is limited', none: 'If there is no water' });

// the compared values: label, unit, raw value, text
const COLS = [
  ['Electricity', 'GWh/yr', (r) => r.E, (r) => fmt(r.E / 1000, 1)],
  ['Peak power', 'MW', (r) => r.peak, (r) => fmt(r.peak / 1000, 1)],
  ['Water', 'k m³/yr', (r) => r.W, (r) => (r.W < 1 ? '0' : fmt(r.W / 1000))],
  ['Peak day water', 'm³/day', (r) => r.Wday, (r) => (r.Wday < 1 ? '0' : fmt(r.Wday))],
  ['CO₂', 'kt/yr', (r) => r.co2, (r) => fmt(r.co2 / 1000, 1)],
  ['Running cost', 'M$/yr', (r) => r.run, (r) => fmt(r.run / 1e6, 2)],
  ['pPUE', 'cooling', (r) => r.ppue, (r) => r.ppue.toFixed(3)],
  ['WUE', 'L/kWh', (r) => r.wue, (r) => (r.W < 1 ? '0' : r.wue.toFixed(2))]];

function Overview({ st, all, setAll, open, pick }) {
  const { P, RES, RANK, SCEN, WX } = st, WL = WLf();
  const [sort, setSort] = useState(null);
  const recIds = [...new Set(Object.keys(WL).map((w) => SCEN[w]).filter(Boolean))];
  const order = [...recIds, ...G('order')().filter((i) => !recIds.includes(i))];
  const num = Object.fromEntries(order.map((id, i) => [id, i + 1]));
  const nRec = recIds.length || order.length;
  let rows = order;
  if (sort) rows = [...rows].sort((a, b) => (COLS[sort[0]][2](RES[a]) - COLS[sort[0]][2](RES[b])) * sort[1]);
  const best = COLS.map((c) => (RANK.length ? Math.min(...RANK.map((i) => c[2](RES[i]))) : null));
  const eMax = Math.max(...order.map((id) => RES[id].E));
  const tot = P.lcp + P.acp, pc = (v) => fmt(v * 100), mlc = G('mlcLim')?.();
  const notesOf = (id) => { const r = RES[id], d = st.DES[id];
    return [r.warns.length ? `High-lift chillers: condenser water up to ${fmt(r.cwMax, 1)} °C` : d.warns.length ? `Condenser water above ${P.wcMax} °C at design` : mlc != null && r.mlc > mlc ? 'Exceeds ASHRAE 90.4 MLC' : '',
      r.dryH > 0 && !r.excluded ? `Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr` : '',
      r.shortH > 0 && !r.excluded ? `Chillers short when dry: ${fmt(r.shortH)} h/yr` : ''].filter(Boolean); };
  // notes under the table: general basis first, then numbered notes for single systems (referenced from the table)
  const s = WX.station, gen = [
    <>Weather: {WX.name}{s ? `, ${s.station} (WMO ${s.wmo}), TMYx ${s.period} typical year` : WX.synthetic ? ', approximate year from monthly normals' : ', uploaded weather file'}, {fmt(WX.T.length)} h.</>,
    <>Hourly simulation over the year at the usual operating load of {fmt(P.lf * 100)} %; peak power and peak day water at 100 % IT load.</>,
    <>Standards: ASHRAE 90.1-2025, ASHRAE 90.4, AHRI 551/591. pPUE = (IT + cooling plant energy) / IT energy; WUE = site water / IT energy.</>,
    <>Model v2026.12. Screening-level results; confirm with vendor selections and a detailed design. <a href="../../articles/how-to-use-cooling-plant-selector/">Method notes</a>.</>];
  const fns = [], fnOf = {};
  order.forEach((id) => { const r = RES[id]; [r.excluded ? `Not applicable: ${r.excluded}` : '', ...notesOf(id)].filter(Boolean).forEach((n) => { const k = gen.length + fns.length + 1; fns.push([id, n, k]); (fnOf[id] = fnOf[id] || []).push(k); }); });
  const sortBy = (j) => setSort(sort && sort[0] === j ? (sort[1] === 1 ? [j, -1] : null) : [j, 1]);
  return (<>
    {P.warnIn && P.warnIn.length > 0 && <div className="rx-note rx-warnin"><b>Input corrected.</b> {P.warnIn.join(' ')}</div>}
    {WX.synthetic && <div className="rx-note">Approximate weather generated from monthly normals (station data could not load). Upload an EPW file for design-grade results.</div>}
    {!RANK.length && <div className="rx-note"><b>No system meets every constraint.</b> Try allowing water, raising the loop supply temperatures, or checking the design conditions and chiller limits.</div>}
    {tot > 1.0001 && <p className="rx-line"><b>Equipment sized for {pc(tot)}% of IT load</b> (liquid {pc(P.lcp)}%, air {pc(P.acp)}%) for flexibility. Results use the real heat, 100%: peak at liquid {pc(1 - P.acp)}% / air {pc(P.acp)}%, annual at liquid {pc(P.lcp)}% / air {pc(1 - P.lcp)}%.</p>}
    {tot <= 1.0001 && P.acp > P.acpIn + 1e-6 && <p className="rx-line">Air loop raised to {pc(P.acp)}% so the two loops cover 100% of the IT load.</p>}
    <Basis st={st} />
    <Verdict st={st} />
    <div className="rx-res">
      <div className="rx-schedbox" id="rx-sched">
        <div className="rx-scroll">
          <table className="rx-sched">
            <colgroup><col className="rx-c-no" /><col className="rx-c-sys" />{COLS.map((c) => <col key={c[0]} className="rx-c-v" />)}<col className="rx-c-go" /></colgroup>
            <thead><tr>
              <th className="rx-no">No.</th><th>System</th>
              {COLS.map((c, j) => <th key={c[0]} className="rx-n" aria-sort={sort && sort[0] === j ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'}>
                <button type="button" onClick={() => sortBy(j)}><span className={/^[a-z]/.test(c[0]) ? 'rx-nc' : undefined}>{c[0]}</span><small>{c[1]}</small><span className="rx-ar">{sort && sort[0] === j ? (sort[1] === 1 ? '▲' : '▼') : ''}</span></button></th>)}
              <th className="rx-goth">Simulation details</th>
            </tr></thead>
            <tbody>{rows.map((id) => { const r = RES[id], rw = Object.keys(WL).filter((w) => SCEN[w] === id), notes = notesOf(id), on = pick === id;
              return (
                <tr key={id} className={`${rw.length ? 'rx-recr' : ''}${r.excluded ? ' rx-offr' : ''}${on ? ' rx-sel' : ''}`} tabIndex={0} onClick={() => open(id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(id); } }}>
                  <td className="rx-no">{String(num[id]).padStart(2, '0')}</td>
                  <td className="rx-sys" title={r.o.name}><b>{r.o.short}</b>{(fnOf[id] || []).map((k) => <sup key={k} className={`rx-fn${r.excluded ? ' rx-xn' : ''}`}>{k}</sup>)}</td>
                  {COLS.map((c, j) => { const hi = !r.excluded && best[j] != null && c[2](r) <= best[j] * (1 + 1e-6) + 1e-9;
                    return <td key={c[0]} className={`rx-n${hi ? ' rx-best' : ''}`}>{c[3](r)}</td>; })}
                  
                  <td className="rx-gocell"><span className="rx-go">{on ? 'Close' : 'Run'}</span></td>
                </tr>); })}
            </tbody>
          </table>
        </div>
        <div className="rx-notes">
          <b>Notes</b>
          <ol>{gen.map((g, i) => <li key={i}>{g}</li>)}{fns.map(([id, n, k]) => <li key={k} value={k} className={RES[id].excluded ? 'rx-xn' : 'rx-wnl'}><b>{String(num[id]).padStart(2, '0')} {RES[id].o.short}:</b> {n}.</li>)}</ol>
        </div>
      </div>
    </div>
  </>);
}

// how firm the ranking is: #1 against #2, and whether #1 stays first when one priority counts 25 % or 50 % more or less
const CRIT = [['Electricity', 'E'], ['Water', 'W'], ['Peak power', 'peak'], ['Initial cost', 'capMid'], ['CO₂', 'co2']];
const LVL = { clear: ['Clear winner', 'rx-firm'], lead: ['Leads', 'rx-lead'], close: ['Close call', 'rx-close'] };
function Verdict({ st }) {
  const { P, RES, DES, RANK } = st, score = G('score'), W = G('WEIGHTS');
  const v = useMemo(() => {
    if (!score || !W || !RANK || RANK.length < 2) return null;
    const a = RANK[0], b = RANK[1], clone = () => Object.fromEntries(Object.entries(RES).map(([k, r]) => [k, { ...r }]));
    const flipsAt = (f) => { const fl = {};
      W.forEach((w) => { if (!P[w.id]) return; const l = w.l.replace(/ \(.*\)/, '').toLowerCase();
        [[1 + f, 'more'], [1 - f, 'less']].forEach(([m, t]) => { const r = score(clone(), { ...P, [w.id]: P[w.id] * m }, DES); if (r[0] && r[0] !== a) (fl[r[0]] = fl[r[0]] || []).push(`${l} counts ${f * 100} % ${t}`); }); });
      return fl; };
    const f25 = flipsAt(0.25), f50 = Object.keys(f25).length ? f25 : flipsAt(0.5);
    const lvl = Object.keys(f25).length ? 'close' : Object.keys(f50).length ? 'lead' : 'clear';
    const diff = CRIT.map(([l, k]) => { const x = RES[a][k], y = RES[b][k]; return [l, Math.abs(y) < 1e-9 ? (Math.abs(x) < 1e-9 ? 0 : null) : (x - y) / y * 100]; });
    // the lowest-energy plant is a separate result: the ranking weighs energy with water, peak power, initial cost and CO₂
    const low = RANK.reduce((m, id) => (RES[id].E < RES[m].E ? id : m), RANK[0]);
    return { a, b, gap: RES[a].score - RES[b].score, flips: lvl === 'clear' ? {} : f50, lvl, diff, low, lowRank: RANK.indexOf(low) + 1 };
  }, [st.t]);
  if (!v) return null;
  const { a, b, gap, flips, lvl, diff, low, lowRank } = v, nm = (id) => RES[id].o.short;
  const why = Object.entries(flips).map(([id, labs], i) => <span key={id}>{i ? ' ' : ''}<b>{nm(id)}</b> ranks first if {labs.slice(0, 2).join(', or ')}{labs.length > 2 ? ` (+${labs.length - 2} more)` : ''}.</span>);
  return (
    <section className={`rx-verdict ${LVL[lvl][1]}`} aria-label="How firm the ranking is">
      <div className="rx-vh"><span className="rx-vtag">{LVL[lvl][0]}</span>
        <p><span className="rx-vw">Top ranked on the weighted score (energy, water, peak power, initial cost, CO₂).</span>{' '}
          {lvl === 'clear' && <><b>{nm(a)}</b> stays first when any one priority counts 50 % more or less.</>}
          {lvl === 'lead' && <><b>{nm(a)}</b> stays first within ±25 % on each priority. {why}</>}
          {lvl === 'close' && <><b>{nm(a)}</b> leads by {fmt(gap, 1)} of 100 points. {why}</>}
          <span className="rx-vlow">{low === a ? <>It also has the lowest annual electricity ({fmt(RES[low].E / 1000, 1)} GWh/yr).</> : <>Lowest annual electricity: <b>{nm(low)}</b> ({fmt(RES[low].E / 1000, 1)} GWh/yr), #{lowRank} on the weighted score.</>}</span></p></div>
      <div className="rx-vd"><span className="rx-vl">#1 against #2 ({nm(b)})</span>
        {diff.map(([l, d]) => <span key={l} className={d == null ? 'rx-dn' : d < -0.5 ? 'rx-up' : d > 0.5 ? 'rx-dn' : ''}>{l} <b>{d == null ? 'vs none' : Math.abs(d) < 0.5 ? 'same' : d > 200 ? `×${fmt(1 + d / 100, 0)}` : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d), Math.abs(d) < 10 ? 1 : 0)} %`}</b></span>)}</div>
    </section>);
}

// the case the simulation was run for, above the results table
function Basis({ st }) {
  const { P, WX } = st, C = P.cases, s = WX.station, [LC, AIR] = P.loops;
  const custom = !isNaN(P.dbIn) || !isNaN(P.wbIn), tse = [isFinite(P.tseDay) ? `${fmt(P.tseDay)} m³/day` : '', isFinite(P.tseYr) ? `${fmt(P.tseYr / 1000)} k m³/yr` : ''].filter(Boolean);
  const items = [
    ['Location', WX.name, s ? `${s.station} · climate zone ${s.zone}` : WX.synthetic ? 'approximate weather' : 'uploaded weather file'],
    ['IT load', `${fmt(P.Qd / 1000, P.Qd < 10000 ? 1 : 0)} MW`, 'cooling load = IT load'],
    ['Liquid loop', `${fmt(P.lcp * 100)} % · ${fmt(LC.Qs / 1000, 1)} MW`, `${fmt(LC.Ts)} / ${fmt(LC.Tr)} °C supply / return`],
    ['Air loop', `${fmt(P.acp * 100)} % · ${fmt(AIR.Qs / 1000, 1)} MW`, `${fmt(AIR.Ts)} / ${fmt(AIR.Tr)} °C supply / return`],
    ['Peak condition', `${fmt(C.A.db, 1)} °C db / ${fmt(C.B.wb, 1)} °C wb`, custom ? 'custom peak values' : 'ASHRAE extreme; hottest hours checked'],
    ['Weather year', `${fmt(WX.T.length)} h · ${fmt(Math.min(...WX.T), 1)} to ${fmt(Math.max(...WX.T), 1)} °C`, s ? `TMYx ${s.period}` : ''],
    ['Operating load', `${fmt(P.lf * 100)} % of design`, 'annual results, pPUE and WUE; peaks at 100 %'],
    ['TSE limit', tse.length ? tse.join(' · ') : 'No limit', tse.length ? 'water-using systems kept within it' : 'water available as needed']];
  return (
    <section className="rx-basis" aria-label="Simulation basis">
      <b className="rx-bt">Simulation basis</b>
      <dl>{items.map(([k, v, sub]) => <div key={k}><dt>{k}</dt><dd>{v}{sub && <small>{sub}</small>}</dd></div>)}</dl>
    </section>);
}

function Details({ st, id, back }) {
  const [tab, setTab] = useState('lv');
  useEffect(() => setTab('lv'), [id]);
  const { RES } = st, r = RES[id];
  const tabs = [['lv', 'Simulation'], ['op', 'Operation'], ['eq', 'Equipment'], ['ec', 'Energy & cost']];
  return (
    <div className="rx-panel rx-det" id="rx-det">
      <button type="button" className="rx-lnk" onClick={back}>Close details</button>
      <h2>{r.o.name}</h2>
      <div className="rx-cap">{r.excluded ? `Not applicable: ${r.excluded}` : ''}</div>
      <div className="rx-tabs" role="tablist">{tabs.map(([k, l]) => <button type="button" key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'lv' && <Live st={st} id={id} />}
      {tab === 'op' && <Operation st={st} id={id} />}
      {tab === 'eq' && <Equipment st={st} id={id} />}
      {tab === 'ec' && <Energy st={st} id={id} />}
    </div>);
}

function OverviewTab({ st, id }) {
  const r = st.RES[id], P = st.P;
  const notes = [...r.warns, r.dryH > 0 ? `Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr.` : '', r.shortH > 0 ? `Chillers short of capacity when dry: ${fmt(r.shortH)} h/yr (up to ${fmt((r.shortX - 1) * 100)}% over); size them for dry operation.` : ''].filter(Boolean);
  const svg = useMemo(() => G('schematic')?.(id) || '', [id, st.t]);
  return (<>
    {notes.map((n) => <div className="rx-warn" key={n}>{n}</div>)}
    <div className="rx-kpis">{[[`${fmt(r.E / 1000, 1)} GWh/yr`, 'Electricity'], [`${fmt(r.peak / 1000, 2)} MW`, 'Peak power'], [r.W < 1 ? '0' : `${fmt(r.W / 1000)} k m³/yr`, 'Water'], [r.Wday < 1 ? '0' : `${fmt(r.Wday)} m³/day`, 'Peak day water'], [`${fmt(r.co2 / 1000, 1)} kt/yr`, 'CO₂'], [r.ppue.toFixed(3), 'Annual pPUE (cooling)'], [r.W < 1 ? '0' : `${r.wue.toFixed(2)} L/kWh`, 'Annual WUE']].map(([v, l]) => <div className="rx-kpi" key={l}><div className="rx-kv">{v}</div><div className="rx-kl">{l}</div></div>)}</div>
    <div className="rx-scroll"><div className="rx-schem" dangerouslySetInnerHTML={{ __html: svg }} /></div>
    <p className="rx-cap">How each system works: <a href="../../articles/cooling-towers-vs-adiabatic-vs-dry-coolers/">Cooling towers vs adiabatic vs dry coolers</a>. At the usual operating load of {fmt(P.lf * 100)}%.</p>
  </>);
}

function LoopSeg({ act, li, setLi }) {
  return act.length > 1 ? <span className="lv-seg">{act.map((i) => <button type="button" key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air' : 'Liquid'}<span className="rx-wide"> loop</span></button>)}</span> : null;
}

// ---------- live hour: the plant at one hour of the year, animated ----------
// ---------- simulation: the plant over the year, a month, a day or one hour (drill down from the bar chart) ----------
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RM = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const RES_L = [['y', 'Year'], ['m', 'Month'], ['d', 'Day'], ['h', 'Hour']];

// timeline under the plant screen: transport buttons, segmented track with labelled ticks, the steps played filled in,
// a playhead that glides between steps while playing; click or drag to seek, arrow keys / Home / End on the track
export function Timeline({ N, i, seek, lab, pos, ms, what, play, toggle, stop }) {
  const tr = useRef(null), go = (k) => { stop(); seek(Math.max(0, Math.min(N - 1, k))); };
  const at = (e) => { const r = tr.current.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) / r.width) * N); };
  const x = ((i + 0.5) / N) * 100, ease = play ? `${ms}ms linear` : '160ms ease-out';
  const key = (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (d) go(i + d); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(N - 1); else if (e.key === ' ') toggle(); else return; e.preventDefault(); };
  return (
    <div className="lv-tl2">
      <div className="lv-tx">
        <button type="button" className="lv-ib" aria-label="To the start" onClick={() => go(0)}><svg viewBox="0 0 16 16"><path d="M3 3h2v10H3zM13 3v10L6 8z" /></svg></button>
        <button type="button" className="lv-ib" aria-label={`Previous ${what}`} onClick={() => go(i - 1)}><svg viewBox="0 0 16 16"><path d="M11 3v10L4 8z" /></svg></button>
        <button type="button" className="lv-play" aria-label={play ? 'Pause' : `Play the ${what}s`} onClick={toggle}>{play ? <svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg> : <svg viewBox="0 0 16 16"><path d="M5 2.5v11L13.5 8z" /></svg>}</button>
        <button type="button" className="lv-ib" aria-label={`Next ${what}`} onClick={() => go(i + 1)}><svg viewBox="0 0 16 16"><path d="M5 3v10l7-5z" /></svg></button>
      </div>
      <div className="lv-track" ref={tr} role="slider" tabIndex={0} aria-label={`Timeline, ${what}`} aria-valuemin={1} aria-valuemax={N} aria-valuenow={i + 1} aria-valuetext={pos}
        onKeyDown={key} onPointerDown={(e) => { tr.current.setPointerCapture(e.pointerId); go(at(e)); }} onPointerMove={(e) => { if (e.buttons & 1) go(at(e)); }}>
        <div className="lv-cells">{Array.from({ length: N }, (_, k) => <i key={k} className={k < i ? 'lv-done' : k === i ? 'lv-now' : ''} />)}</div>
        <div className="lv-fillb" style={{ width: `${x}%`, transition: `width ${ease}` }} />
        <div className="lv-head2" style={{ left: `${x}%`, transition: `left ${ease}` }}><span style={{ transform: `translateX(-${x}%)`, transition: `transform ${ease}` }}>{pos}</span></div>
        <div className="lv-ticks">{Array.from({ length: N }, (_, k) => { const t = lab(k); return t ? <span key={k} style={{ left: `${((k + 0.5) / N) * 100}%` }} className={k === i ? 'lv-on' : ''}>{t}</span> : null; })}</div>
      </div>
    </div>);
}

function Live({ st, id }) {
  const { P, RES, WX } = st, o = G('OPTIONS').find((x) => x.id === id), r = RES[id], act = loopsOf(P);
  const n = WX.T.length, hs = 8760 / n, dayOf = (h) => Math.floor((h * hs) / 24), hpd = Math.round(24 / hs);
  const peakH = r.pk && r.pk.src === 'year' && r.pk.h != null ? r.pk.h : WX.T.indexOf(Math.max(...WX.T)), coldH = WX.T.indexOf(Math.min(...WX.T));
  const [li, setLi] = useState(act[0] ?? 0), [lvl, setLvl] = useState('y'), [fh, setFh] = useState(peakH), [play, setPlay] = useState(!RM()), [ym, setYm] = useState(RM() ? 11 : 0), [mi, setMi] = useState(0);
  const ds = fh - (fh % hpd), hod = fh - ds;   // first hour of the focus day, hour of the day
  useEffect(() => { setFh(peakH); setMi(0); setLvl('y'); setYm(RM() ? 11 : 0); setPlay(!RM()); if (!act.includes(li)) setLi(act[0] ?? 0); }, [id]);
  useEffect(() => { if (!act.includes(li)) setLi(act[0] ?? 0); }, [st.t]);
  useEffect(() => { if (!play) return;
    const tick = lvl === 'y' ? () => setYm((m) => { if (m >= 11) { setPlay(false); return 11; } return m + 1; }) : lvl === 'm' ? () => setFh((x) => { const m = WX.mon[x], ms = WX.mon.indexOf(m), d = Math.floor((x - ms) / hpd); if (d >= MD[m] - 1) { setPlay(false); return x; } return ms + (d + 1) * hpd; })
      // year: the 12 months, one month a step; month: the days of the month, one day a step; day: the 24 hours; hour: the 60 minutes; all stop at the end
      : lvl === 'd' ? () => setFh((x) => { if ((x % hpd) >= hpd - 1) { setPlay(false); return x; } return x + 1; })
      : () => setMi((m) => { if (m >= 59) { setPlay(false); return 59; } return m + 1; });
    const t = setInterval(tick, lvl === 'y' ? 900 : lvl === 'm' ? 500 : lvl === 'd' ? 700 : 250); return () => clearInterval(t); }, [play, n, lvl]);
  const L = P.loops[li]; if (!L) return null;
  const S = r.ser && r.ser[li];
  // each step shows only itself: year view = month ym, month view = the day of fh; the "so far" panel adds up from the start of the year / month
  const fm = WX.mon[fh], ms = WX.mon.indexOf(fm), dm = Math.floor((fh - ms) / hpd), dayT = hourTxt(WX, ds).split(',')[0];
  const all = [...Array(n).keys()];
  const stepH = lvl === 'y' ? all.filter((h) => WX.mon[h] === ym) : all.filter((h) => dayOf(h) === dayOf(fh));
  const sofar = lvl === 'y' ? { t: `Year so far · ${ym ? 'Jan–' + MON[ym] : 'Jan'}`, hrs: all.filter((h) => WX.mon[h] <= ym) }
    : { t: `Month so far · to ${dayT}`, hrs: all.filter((h) => h >= ms && h < ds + hpd) };
  const step = (dir) => { setPlay(false);
    if (lvl === 'h') { setFh((fh + dir + n) % n); setMi(0); }
    else if (lvl === 'd') setFh((fh + dir * hpd + n) % n);
    else if (lvl === 'm') { const m = (WX.mon[fh] + dir + 12) % 12; setFh(WX.mon.indexOf(m)); } };
  const period = lvl === 'y' ? 'Typical year' : lvl === 'm' ? MONL[WX.mon[fh]] : lvl === 'd' ? hourTxt(WX, fh).split(',')[0] : `${hourTxt(WX, fh)}–${String((Math.floor(fh * hs) + 1) % 24).padStart(2, '0')}:00`;
  const clock = hourTxt(WX, fh).replace(/:00$/, `:${String(mi).padStart(2, '0')}`);
  // switching views opens the step on screen: year on July → month opens July; month on 14 Jul → day opens 14 Jul
  const pick = (k) => { setPlay(false); setLvl(k); if (k === 'y') { setYm(fm); return; }
    const b = lvl === 'y' && fm !== ym ? WX.mon.indexOf(ym) : fh; setFh(k === 'h' ? b : b - (b % hpd)); setMi(0); };
  return (
    <div className="lv">
      <div className="lv-head">
        <span className="lv-seg lv-res">{RES_L.map(([k, l]) => <button type="button" key={k} aria-pressed={lvl === k} onClick={() => pick(k)}>{l}</button>)}</span>
        <span className="lv-nav">{lvl !== 'y' && <button type="button" aria-label="Previous" onClick={() => step(-1)}>‹</button>}<b>{period}</b>{lvl !== 'y' && <button type="button" aria-label="Next" onClick={() => step(1)}>›</button>}</span>
        <span className="lv-sp"><LoopSeg act={act} li={li} setLi={setLi} />
          {(lvl === 'h' || lvl === 'd') && <span className="lv-seg"><button type="button" onClick={() => { setPlay(false); setFh(lvl === 'd' ? peakH - (peakH % hpd) : peakH); setMi(0); }}>Peak<span className="rx-wide"> {lvl === 'd' ? 'day' : 'hour'}</span></button><button type="button" onClick={() => { setPlay(false); setFh(lvl === 'd' ? coldH - (coldH % hpd) : coldH); setMi(0); }}>Coldest<span className="rx-wide"> {lvl === 'd' ? 'day' : 'hour'}</span></button></span>}</span>
      </div>
      {lvl === 'h' || lvl === 'd' || !S
        ? <HourView st={st} o={o} id={id} L={L} li={li} h={fh} S={S} mi={lvl === 'h' ? mi : 0} sofar={lvl === 'd' && S ? { S, from: ds, to: fh, hs } : null} />
        : <PeriodView st={st} o={o} id={id} L={L} S={S} hrs={stepH} hs={hs} sofar={sofar} ambT={`Worst · ${lvl === 'y' ? MON[ym] : dayT}`} />}
      <Timeline {...(lvl === 'y' ? { N: 12, i: ym, seek: setYm, lab: (k) => MON[k], pos: MONL[ym], ms: 900, what: 'month' }
        : lvl === 'm' ? { N: MD[fm], i: dm, seek: (k) => setFh(ms + k * hpd), lab: (k) => (k === 0 || (k + 1) % 5 === 0 ? String(k + 1) : ''), pos: dayT, ms: 500, what: 'day' }
        : lvl === 'd' ? { N: hpd, i: hod, seek: (k) => setFh(ds + k), lab: (k) => (k % 3 === 0 ? `${String(Math.round(k * hs)).padStart(2, '0')}:00` : ''), pos: hourTxt(WX, fh), ms: 700, what: 'hour' }
        : { N: 60, i: mi, seek: setMi, lab: (k) => (k % 10 === 0 ? `:${String(k).padStart(2, '0')}` : ''), pos: clock, ms: 250, what: 'minute' })}
        play={play} stop={() => setPlay(false)}
        toggle={() => { if (!play && lvl === 'y' && ym === 11) setYm(0); if (!play && lvl === 'm' && dm >= MD[fm] - 1) setFh(ms); if (!play && lvl === 'd' && hod >= hpd - 1) setFh(ds); if (!play && lvl === 'h' && mi >= 59) setMi(0); setPlay(!play); }} />
    </div>);
}

// ---------- simulation views: build what the BMS plant screen shows, for one hour or for a period ----------
const OUT_T = { wcc: 'Cooling tower', hyb: 'Cooling towers', adia: 'Adiabatic coolers', wcdc: 'Dry coolers' };
const OUT_P = { wcc: 'CT · Cooling tower', hyb: 'CT · Dry coolers + towers', adia: 'AC · Adiabatic coolers', wcdc: 'DC · Dry coolers' };
const TOWERS = ['wcc', 'hyb'], PADS = ['adia', 'acad'];
const mhT = (v, u) => `${fmt(v, v < 10 ? 1 : 0)} ${u}`;

function HourView({ st, o, id, L, li, h, S = null, mi = 0, sofar = null }) {
  const { P, WX } = st, h2 = (h + 1) % WX.T.length, fr = mi / 60, db = WX.T[h] + (WX.T[h2] - WX.T[h]) * fr, wb = WX.Twb[h] + (WX.Twb[h2] - WX.Twb[h]) * fr;
  // as the annual simulation: with a TSE allocation, the share of the hour without water runs dry; under half the hour wet, the dry state is shown
  const fa = S && S.fa ? S.fa[h] : 1, hw = G('hourModel')(o, L, db, wb, P), hd = fa < 1 ? G('hourModel')(o, L, db, wb, P, true) : null, hm = hd && fa < 0.5 ? hd : hw;
  const aw = hw.calc(L.Q), ad = hd ? hd.calc(L.Q) : null, a0 = hm === hd ? ad : aw;
  const a = ad ? { ...a0, ...Object.fromEntries(['P', 'Pc', 'Pf', 'Pl', 'Pcw', 'Pt', 'Qr', 'Fcw'].map((k) => [k, fa * aw[k] + (1 - fa) * ad[k]])) } : aw;
  const ff = hm.ff, fc = isFinite(hm.Tout), ac = hm.kind === 'ac', hxOn = fc && ff > 0, chOn = ff < 1, wc = !ac;
  const tMid = ff >= 1 ? L.Ts : ff > 0 ? Math.min(L.Tr, hm.Tout) : L.Tr;
  // loop: flow from the heat it carries (IT plus pump and CDU heat) at the design ΔT; speed as the model's VFD (minimum speed floor)
  const dT = L.Tr - L.Ts, Fl = a0.qL / (4.18 * dT), spd = 100 * Math.max(P.minPump || 0, Math.min(1, L.Q / (L.Qs || L.Qd)));
  const T = { ret: L.Tr, mid: fc ? tMid : null, sup: L.Ts }, F = { loop: Fl };
  if (wc) {   // condenser water: P-2 flow as the model (design range at the reference heat, VFD speed); HX-1 balanced with the loop flow,
    // which is the model's approach rule (water leaves HX-1 at loop return − approach), the rest to the condensers; all of it through HX-1 in full free cooling
    const Fcw = a.Fcw, cwS = hm.ecw, Qhx = hxOn ? a0.qL * Math.min(1, ff) : 0;
    const Fhx = hxOn ? (chOn ? Math.min(Fl, Fcw * 0.95) : Fcw) : 0, Fc = chOn ? Fcw - Fhx : 0;
    Object.assign(F, { cw: Fcw, cwHX: Fhx, cwCond: Fc });
    Object.assign(T, { cwS, cwHX: Fhx > 0 ? cwS + Qhx / (4.18 * Fhx) : null, cwCond: Fc > 0 ? cwS + (a.Qr - Qhx) / (4.18 * Fc) : null, cwMix: cwS + a.Qr / (4.18 * Fcw) });
  }
  const mk = (fa * (G('waterKgH')?.(o, aw.Qw, db, wb, P, hw.wet) || 0)) / 1000, coc = P.coc || 4, tw = TOWERS.includes(id);
  const water = tw || PADS.includes(id) ? { make: mk, evap: tw ? (mk * (coc - 1)) / coc : mk, blow: tw ? mk / coc : 0 } : null;
  if (water) Object.assign(water, { mkT: mhT(water.make, 'm³/h'), evT: mhT(water.evap, 'm³/h'), blT: mhT(water.blow, 'm³/h') });
  const cwOn = wc && (hxOn || chOn), fanOn = a.Pf > 0, mode = ff >= 1 ? 'Free cooling' : ff > 0 ? 'Partial free cooling' : 'Chillers only';
  const panels = [
    { t: 'System mode', rows: [['Mode', mode], fc && [ac ? 'Free cooling V-1' : 'Free cooling HX-1', hxOn ? 'ON' : 'OFF', hxOn], ['Chiller bypass V-2', chOn ? 'closed' : 'open', !chOn],
      wc && fc && ['Valve V-3 (HX-1)', hxOn ? 'open' : 'closed', hxOn], wc && ['Valve V-4 (chillers)', chOn ? 'open' : 'closed', chOn], wc && ['Valve V-6 (evaporator)', chOn ? 'open' : 'closed', chOn],
      id === 'hyb' && ['Bypass V-5 (towers)', hm.wet > 0 ? 'closed' : 'open', !(hm.wet > 0)], fa < 1 && ['Water (TSE)', `${fmt(fa * 100)} % of the hour`, fa > 0]] },
    { t: 'Plant points', rows: [['Plant power', `${fmt(a.P / 1000, 2)} MW`], ['kW / kW', fmt(a.P / L.Q, 3)], ['pPUE', fmt(1 + a.P / L.Q, 3)], [L.name === 'Air' ? 'Fan walls' : 'CDU pumps', `${fmt(a.Pt)} kW`]] },
    sofar && (() => { const { S, from, to, hs } = sofar; let e = 0, w = 0; for (let i = from; i <= to; i++) { e += S.P[i]; w += S.W[i]; }
      return { t: `Day so far · to ${String(Math.floor(to * hs) % 24 + 1).padStart(2, '0')}:00`, rows: [['Electricity', `${fmt((e * hs) / 1000, 1)} MWh`], water && ['Water', `${fmt((w * hs) / 1000, 1)} m³`]] }; })(),
    { t: 'CH · Chillers', rows: [['Status', chOn ? 'ON' : 'OFF', chOn], ['Running', `${chOn ? a.nOn : 0} / ${hm.N}`], ['Compressors', `${fmt(a.Pc / 1000, 2)} MW`], ac && chOn && ['Condensing', `${fmt(hm.Tc, 1)} °C`]] },
    wc ? { t: OUT_P[id], rows: [...(id === 'hyb' ? [['Dry coolers', hm.dShare > 0 ? 'ON' : 'OFF', hm.dShare > 0], ['Cooling towers', hm.wet > 0 ? 'ON' : 'OFF', hm.wet > 0]] : [['Status', fanOn ? 'ON' : 'OFF', fanOn]]), ['Fans', `${fmt(a.Pf / 1000, 2)} MW`], water && ['Evaporation', water.evT], water && tw && ['Blowdown', water.blT], water && ['Make-up', water.mkT]] }
      : fc && { t: 'DC · Dry coolers', rows: [['Status', hxOn ? 'ON' : 'OFF', hxOn], ['Fans', `${fmt(a.Pf / 1000, 2)} MW`]] },
    ac && water && { t: 'Chiller pads', rows: [['Pads', hm.wet ? 'wet' : 'dry', hm.wet > 0], ['Pad water', water.mkT]] },
    { t: 'P-1 · Loop pump', rows: [['Status', 'ON', true], ['Speed', `${fmt(spd)} %`], ['Flow', `${fmt(Fl)} L/s`], ['Power', `${fmt(a.Pl)} kW`]] },
    wc && { t: 'P-2 · Condenser pump', rows: [['Status', cwOn ? 'ON' : 'OFF', cwOn], ['Flow', `${fmt(F.cw)} L/s`], ['Power', `${fmt(a.Pcw)} kW`]] }].filter(Boolean);
  const v = { kind: ac ? 'ac' : 'wc', id, fc, air: L.name === 'Air', hallT: `${L.name === 'Air' ? 'Fan walls' : 'CDUs'} · ${fmt(L.Q / 1000, 1)} MW`, outT: OUT_T[id] || '',
    ambT: 'Ambient', amb: { db, wb }, hxOn, chOn, cbOn: !chOn, byOn: fc && !hxOn, cwOn, fanOn, wet: hm.wet > 0, dcOn: hm.dShare > 0, twOn: hm.wet > 0, T, F, tc: ac ? hm.Tc : null, water, panels };
  return <BmsPlant v={v} />;
}

function PeriodView({ st, o, id, L, S, hrs, hs, sofar, ambT }) {
  const { P, WX } = st;
  const z = { E: 0, Ec: 0, Ef: 0, W: 0, fr: 0, pa: 0, me: 0, nS: 0, nMax: 0, db: -99, wb: -99, to: 0, toN: 0, cw: 0, cwN: 0 };
  for (const h of hrs) { z.E += S.P[h]; z.Ec += S.Pc[h]; z.Ef += S.Pf[h]; z.W += S.W[h]; const m = S.md[h]; if (m === 0) z.fr++; else if (m === 1) z.pa++; else if (m === 2) z.me++;
    z.nS += S.nOn[h]; if (S.nOn[h] > z.nMax) z.nMax = S.nOn[h]; z.db = Math.max(z.db, WX.T[h]); z.wb = Math.max(z.wb, WX.Twb[h]);
    if (m < 2 && isFinite(S.to[h])) { z.to += S.to[h]; z.toN++; } if (m >= 1 && m < 255 && isFinite(S.cw[h])) { z.cw += S.cw[h]; z.cwN++; } }
  const k = hrs.length || 1, H = hrs.length * hs, E = (z.E * hs) / 1000, Ec = (z.Ec * hs) / 1000, Ef = (z.Ef * hs) / 1000, Wm = (z.W * hs) / 1000;
  const fr = z.fr * hs, pa = z.pa * hs, me = z.me * hs, hm0 = G('hourModel')(o, L, WX.T[hrs[0]], WX.Twb[hrs[0]], P), fc = isFinite(hm0.Tout), ac = hm0.kind === 'ac', wc = !ac;
  const hxOn = fc && fr + pa > 0, chOn = pa + me > 0, cwOn = wc && (hxOn || chOn), tw = TOWERS.includes(id), coc = P.coc || 4;
  const mwh = (v) => (v >= 100 ? `${fmt(v)} MWh` : `${fmt(v, 1)} MWh`), hh = (v) => `${fmt(v)} h`;
  // same panels and rows as the hour view, with the period's figures: equipment status (worst case: ON if it ran at all) with its hours
  const on = (x, h) => (x ? `ON · ${hh(h)}` : 'OFF'), op = (x, h) => (x ? `open · ${hh(h)}` : 'closed');
  let fanH = 0, wetH = 0, nF = 0, Fcw = 0, Pcw = 0, Pl = 0, Pt = 0;
  for (const h of hrs) { if (S.Pf[h] > 0) fanH++; if (S.W[h] > 0) wetH++; const m = S.md[h];
    const c = G('hourModel')(o, L, WX.T[h], WX.Twb[h], P).calc(L.Q); Pl += c.Pl; Pt += c.Pt;   // pump figures from the model (not kept in the hourly series)
    if (wc && m <= 2) { Fcw += c.Fcw; Pcw += c.Pcw; nF++; } }
  fanH *= hs; wetH *= hs; const cwH = nF * hs;
  const Fl = L.Q / (4.18 * (L.Tr - L.Ts)), Qh = (L.Q * H) / 1000, spd = 100 * Math.max(P.minPump || 0, Math.min(1, L.Q / (L.Qs || L.Qd)));
  const water = tw || PADS.includes(id) ? { make: Wm, evap: tw ? (Wm * (coc - 1)) / coc : Wm, blow: tw ? Wm / coc : 0 } : null;
  if (water) Object.assign(water, { mkT: `${fmt(water.make)} m³`, evT: `${fmt(water.evap)} m³`, blT: `${fmt(water.blow)} m³` });
  const mode = fr >= H ? 'Free cooling' : me >= H ? 'Chillers only' : pa >= H ? 'Partial free cooling' : 'Mixed';
  const panels = [
    { t: 'System mode', rows: [['Mode', mode], ['Free cooling', hh(fr)], ['Partial', hh(pa)], ['Chillers only', hh(me)],
      fc && [ac ? 'Free cooling V-1' : 'Free cooling HX-1', on(hxOn, fr + pa), hxOn], ['Chiller bypass V-2', op(fr > 0, fr), fr > 0],
      wc && fc && ['Valve V-3 (HX-1)', op(hxOn, fr + pa), hxOn], wc && ['Valve V-4 (chillers)', op(chOn, pa + me), chOn], wc && ['Valve V-6 (evaporator)', op(chOn, pa + me), chOn],
      id === 'hyb' && ['Bypass V-5 (towers)', op(cwH - wetH > 0, Math.max(0, cwH - wetH)), cwH - wetH > 0]] },
    { t: 'Plant points', rows: [['Electricity', mwh(E)], ['kW / kW (avg)', fmt(E / (Qh || 1), 3)], ['pPUE', fmt(1 + E / (Qh || 1), 3)], [L.name === 'Air' ? 'Fan walls' : 'CDU pumps', mwh((Pt * hs) / 1000)]] },
    { t: 'CH · Chillers', rows: [['Status', on(chOn, pa + me), chOn], ['Running', chOn ? `avg ${fmt(z.nS / k, 1)}, max ${fmt(z.nMax)} / ${hm0.N}` : `0 / ${hm0.N}`], ['Compressors', mwh(Ec)]] },
    wc ? { t: OUT_P[id], rows: [...(id === 'hyb' ? [['Dry coolers', on(cwOn, cwH), cwOn], ['Cooling towers', on(wetH > 0, wetH), wetH > 0]] : [['Status', on(fanH > 0, fanH), fanH > 0]]),
        ['Fans', mwh(Ef)], water && ['Evaporation', water.evT], water && tw && ['Blowdown', water.blT], water && ['Make-up', water.mkT]] }
      : fc && { t: 'DC · Dry coolers', rows: [['Status', on(hxOn, fr + pa), hxOn], ['Fans', mwh(Ef)]] },
    ac && water && { t: 'Chiller pads', rows: [['Pads', wetH > 0 ? `wet · ${hh(wetH)}` : 'dry', wetH > 0], ['Pad water', water.mkT]] },
    { t: 'P-1 · Loop pump', rows: [['Status', 'ON', true], ['Speed', `${fmt(spd)} %`], ['Flow', `${fmt(Fl)} L/s`], ['Energy', mwh((Pl * hs) / 1000)]] },
    wc && { t: 'P-2 · Condenser pump', rows: [['Status', on(cwOn, cwH), cwOn], ['Flow (avg)', `${fmt(nF ? Fcw / nF : 0)} L/s`], ['Energy', mwh((Pcw * hs) / 1000)]] }].filter(Boolean);
  if (sofar) { let e = 0, w = 0; for (const h of sofar.hrs) { e += S.P[h]; w += S.W[h]; }
    panels.splice(2, 0, { t: sofar.t, rows: [['Electricity', mwh((e * hs) / 1000)], water && ['Water', `${fmt((w * hs) / 1000)} m³`]].filter(Boolean) }); }
  const T = { ret: L.Tr, sup: L.Ts, mid: fc && z.toN ? Math.min(L.Tr, z.to / z.toN) : null, cwS: wc && z.cwN ? z.cw / z.cwN : null };
  const v = { kind: ac ? 'ac' : 'wc', id, fc, air: L.name === 'Air', hallT: `${L.name === 'Air' ? 'Fan walls' : 'CDUs'} · ${fmt(L.Q / 1000, 1)} MW`, outT: OUT_T[id] || '',
    ambT, amb: { db: z.db, wb: z.wb }, hxOn, chOn, cbOn: fr > 0, byOn: fc && me > 0, cwOn, fanOn: Ef > 0, wet: Wm > 0.5,
    T, F: { loop: Fl }, tc: null, water, panels };
  return <BmsPlant v={v} />;
}

// ---------- operation: hours, months, every hour ----------
function Operation({ st, id }) {
  const { P, RES, WX } = st, r = RES[id], o = G('OPTIONS').find((x) => x.id === id), act = loopsOf(P);
  const [li, setLi] = useState(act[0] ?? 0);
  useEffect(() => { if (!act.includes(li)) setLi(act[0] ?? 0); }, [id, st.t]);
  const sc = 8760 / WX.T.length, drv = DRV[id] === 'wb' ? 'wet-bulb' : 'dry-bulb', k = DRV[id] === 'wb' ? 'Wb' : 'Db';
  const months = MON.map((m, i) => [r.mFree[li][i] * sc, r.mPart[li][i] * sc, r.mMech[li][i] * sc]);
  const ffs = useMemo(() => { const L = P.loops[li]; return L ? WX.T.map((t, h) => G('hourModel')(o, L, t, WX.Twb[h], P).ff) : []; }, [id, st.t, li]);
  const cv = useRef(null);
  useEffect(() => {
    const c = cv.current; if (!c) return; const x = c.getContext('2d'), cs = getComputedStyle(c), col = [cs.getPropertyValue('--lv-mech'), cs.getPropertyValue('--lv-part'), cs.getPropertyValue('--lv-free')];
    x.clearRect(0, 0, c.width, c.height); ffs.forEach((f, h) => { const hr = Math.floor(h * sc); x.fillStyle = col[f >= 1 ? 2 : f > 0 ? 1 : 0]; x.fillRect(Math.floor(hr / 24) * 2, (hr % 24) * 6, 2, 6 * Math.max(1, sc)); });
  }, [ffs]);
  return (<>
    <table className="rx-t"><thead><tr><th>Loop</th><th className="rx-n">Free cooling</th><th className="rx-n">Partial</th><th className="rx-n">Chillers only</th><th className="rx-n">Chiller run</th></tr></thead>
      <tbody>{act.map((i) => { const t = r.thr[i], on = r.part[i] + r.mech[i]; return (
        <tr key={i}><td>{i ? 'Air' : 'Liquid'}<small>{P.loops[i].Ts}/{P.loops[i].Tr} °C</small></td>
          <td className="rx-n">{fmt(r.free[i])}{r.free[i] > 0 && t['f' + k] != null && <small>up to {fmt(t['f' + k], 1)} °C {drv}</small>}</td>
          <td className="rx-n">{fmt(r.part[i])}</td>
          <td className="rx-n">{fmt(r.mech[i])}{r.mech[i] > 0 && t['m' + k] != null && r.free[i] + r.part[i] > 0 && <small>from {fmt(t['m' + k], 1)} °C {drv}</small>}</td>
          <td className="rx-n">{fmt(r.chU[i])}{on > 0 && <small>average {fmt(r.chU[i] / on, 1)} units on</small>}</td></tr>); })}</tbody></table>
    <p className="rx-cap">Hours per year at the usual operating load ({fmt(P.lf * 100)}%); chiller run in unit-hours per year. Temperatures: outdoor {drv} at the hottest free-cooling hour and the coolest chillers-only hour.</p>
    <div className="rx-sub"><b>Operation by month</b><LoopSeg act={act} li={li} setLi={setLi} /><span className="lv-key"><i className="lv-k-free" />Free cooling<i className="lv-k-part" />Partial<i className="lv-k-mech" />Chillers only</span></div>
    <svg className="rx-month" viewBox="0 0 960 230" role="img" aria-label="Operating hours by month">
      {[0, 200, 400, 600].map((v) => <g key={v}><line x1="44" x2="956" y1={200 - v * 0.25} y2={200 - v * 0.25} className="lv-div" strokeWidth="1" /><text x="38" y={204 - v * 0.25} className="lv-sub" textAnchor="end">{v}</text></g>)}
      {months.map(([f, p, m], i) => { const x = 54 + i * 75.5, y0 = 200, hf = f * 0.25, hp = p * 0.25, hmh = m * 0.25; return (
        <g key={i}><rect x={x} width="58" y={y0 - hf} height={hf} fill="var(--lv-free)" /><rect x={x} width="58" y={y0 - hf - hp} height={hp} fill="var(--lv-part)" /><rect x={x} width="58" y={y0 - hf - hp - hmh} height={hmh} fill="var(--lv-mech)" />
          <text x={x + 29} y="222" className="lv-sub" textAnchor="middle">{MON[i]}</text></g>); })}
    </svg>
    <div className="rx-sub"><b>Every hour of the year</b></div>
    <div className="lv"><canvas ref={cv} className="lv-heat" width="730" height="144" aria-label="Operating mode for every hour of the year" /></div>
    <p className="rx-cap">Days left to right (January to December); hours of the day top (00:00) to bottom (23:00).</p>
  </>);
}

function Equipment({ st, id }) {
  const { P, RES, DES, WX } = st, r = RES[id], d = DES[id], pp = (r.pk && r.pk.parts) || [0, 0, 0, 0];
  const when = r.pk.src === 'year' ? `${hourTxt(WX, r.pk.h)} (hottest hour of the weather year)` : `Design case ${r.pk.src} (${r.pk.src === 'A' ? 'extreme dry-bulb' : 'extreme wet-bulb'})`;
  return (<>
    <table className="rx-t"><thead><tr><th>Loop</th><th>Equipment</th><th className="rx-n">Installed</th></tr></thead><tbody>
      {d.units.map((u) => { const i = u.loop === 'Air' ? 1 : 0; return <tr key={'c' + u.loop}><td>{i ? 'Air' : 'Liquid'}<small>{P.loops[i].Ts}/{P.loops[i].Tr} °C</small></td><td>{u.kind === 'ac' ? 'Air-cooled' : 'Water-cooled'} chillers</td><td className="rx-n">{u.N} duty + 1 standby × {fmt(u.unit)} kW<small>{fmt(r.chMax[i])} running at peak</small></td></tr>; })}
      {['acc', 'acad'].includes(id) ? <tr><td>Both</td><td>{HR[id]}</td><td className="rx-n">part of the chillers</td></tr>
        : P.loops.map((L, i) => { const q = P.des?.[id]?.[L.name]; return q && (L.Q > 0 || L.Qd > 0) ? <tr key={'h' + i}><td>{i ? 'Air' : 'Liquid'}</td><td>{HR[id]}</td><td className="rx-n">{fmt(q.Qr / 1000, 1)} MW<small>heat rejected at design</small></td></tr> : null; })}
    </tbody></table>
    <div className="rx-sub"><b>Peak hour</b></div>
    <p className="rx-cap">{when}: {fmt(r.pk.db, 1)} °C dry-bulb, {fmt(r.pk.wb, 1)} °C wet-bulb, 100% IT load</p>
    <table className="rx-t"><tbody>{[['Chiller compressors', pp[0]], ['Heat-rejection fans', pp[1]], ['Pumps', pp[2]], ['CDU pumps + fan walls', pp[3]]].map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{fmt(v / 1000, 2)} MW</td></tr>)}
      <tr className="rx-tot"><td>Total</td><td className="rx-n">{fmt(pp.reduce((a, b) => a + b, 0) / 1000, 2)} MW</td></tr></tbody></table>
  </>);
}

function Energy({ st, id }) {
  const r = st.RES[id], P = st.P, m = G('mlcLim')?.();
  const rows = [['Chiller compressors', `${fmt(r.Ec)} MWh/yr`], ['Heat-rejection fans', `${fmt(r.Ef)} MWh/yr`], ['Pumps', `${fmt(r.Ep)} MWh/yr`], ['CDU pumps + fan walls', `${fmt(r.Et)} MWh/yr`],
    ['Annual pPUE (cooling)', r.ppue.toFixed(3)], ['Annual MLC', `${r.mlc.toFixed(3)}${m != null ? (r.mlc <= m ? ' (meets 90.4)' : ` (exceeds 90.4 max ${m.toFixed(2)})`) : ' (no climate zone for this weather file: 90.4 limit not checked)'}`],
    ['Water', G('wTxt')?.(r) ?? `${fmt(r.W)} m³/yr`], ['CO₂: electricity / water / refrigerant', `${fmt(r.co2E)} / ${fmt(r.co2W)} / ${fmt(r.co2R)} t/yr`]];
  const cost = [['Initial cost (estimate)', G('costTxt')?.(r)], ['Running cost', G('runTxt')?.(r)], ['Payback vs air-cooled', G('payback')?.(r)?.txt]];
  return (
    <div className="rx-two">
      <div><div className="rx-sub"><b>Energy, water and carbon</b></div><table className="rx-t"><tbody>{rows.map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{v}</td></tr>)}</tbody></table></div>
      <div><div className="rx-sub"><b>Cost</b></div><table className="rx-t"><tbody>{cost.map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{v}</td></tr>)}</tbody></table>
        <p className="rx-cap">Electricity {P.tE} $/kWh · water {P.tW} $/m³ · demand {P.tD} $/kW-month. Initial cost excludes building works, electrical and controls.</p></div>
    </div>);
}

