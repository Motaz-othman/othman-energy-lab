// Cooling Plant Selector results (React island). The calculation runs in app.js (inputs panel, model, PDF / Excel);
// on every run it fires "oel:run" and this island draws the results from its state: P, RES, DES, RANK, SCEN, WX.
import { useEffect, useMemo, useRef, useState } from 'react';
import './rx.css';
import './lv.css';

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
    <>Model v2026.12. Screening-level results; confirm with vendor selections and a detailed design. <a href="../../articles/how-to-use-cooling-plant-selector/index.html">Method notes</a>.</>];
  const fns = [], fnOf = {};
  order.forEach((id) => { const r = RES[id]; [r.excluded ? `Not applicable: ${r.excluded}` : '', ...notesOf(id)].filter(Boolean).forEach((n) => { const k = gen.length + fns.length + 1; fns.push([id, n, k]); (fnOf[id] = fnOf[id] || []).push(k); }); });
  const sortBy = (j) => setSort(sort && sort[0] === j ? (sort[1] === 1 ? [j, -1] : null) : [j, 1]);
  return (<>
    {WX.synthetic && <div className="rx-note">Approximate weather generated from monthly normals (station data could not load). Upload an EPW file for design-grade results.</div>}
    {!RANK.length && <div className="rx-note"><b>No system meets every constraint.</b> Try allowing water, raising the loop supply temperatures, or checking the design conditions and chiller limits.</div>}
    {tot > 1.0001 && <p className="rx-line"><b>Equipment sized for {pc(tot)}% of IT load</b> (liquid {pc(P.lcp)}%, air {pc(P.acp)}%) for flexibility. Results use the real heat, 100%: peak at liquid {pc(1 - P.acp)}% / air {pc(P.acp)}%, annual at liquid {pc(P.lcp)}% / air {pc(1 - P.lcp)}%.</p>}
    {tot <= 1.0001 && P.acp > P.acpIn + 1e-6 && <p className="rx-line">Air loop raised to {pc(P.acp)}% so the two loops cover 100% of the IT load.</p>}
    <Basis st={st} />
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
                  
                  <td className="rx-gocell"><span className="rx-go">{on ? 'Close' : 'Open'}</span></td>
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
  const { RES, SCEN } = st, r = RES[id], WL = WLf(), rw = Object.keys(WL).filter((w) => SCEN[w] === id);
  const tabs = [['lv', 'Simulation'], ['op', 'Operation'], ['eq', 'Equipment'], ['ec', 'Energy & cost']];
  return (
    <div className="rx-panel rx-det" id="rx-det">
      <button type="button" className="rx-lnk" onClick={back}>Close details</button>
      <h2>{r.o.name}</h2>
      <div className="rx-cap">{r.excluded ? `Not applicable: ${r.excluded}` : rw.length ? `Recommended ${rw.map((w) => WL[w].replace(/^If/, 'if').replace(/^Within/, 'within')).join(' and ')}` : ''}</div>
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
    <p className="rx-cap">How each system works: <a href="../../articles/cooling-towers-vs-adiabatic-vs-dry-coolers/index.html">Cooling towers vs adiabatic vs dry coolers</a>. At the usual operating load of {fmt(P.lf * 100)}%.</p>
  </>);
}

function LoopSeg({ act, li, setLi }) {
  return act.length > 1 ? <span className="lv-seg">{act.map((i) => <button type="button" key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air' : 'Liquid'}<span className="rx-wide"> loop</span></button>)}</span> : null;
}

// ---------- live hour: the plant at one hour of the year, animated ----------
// ---------- simulation: the plant over the year, a month, a day or one hour (drill down from the bar chart) ----------
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RM = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// View options of the simulation: what is shown; nothing is recalculated (remembered per browser)
const VIEW_OPTS = [['table', 'Status table', true], ['temps', 'Temperatures on pipes', true], ['rule', 'Rule (why this mode)', false], ['eff', 'Plant efficiency (kW/kW, pPUE)', false],
  ['readings', 'Pump and valve readings', false], ['streams', 'Stream numbers and table', false], ['trend', '24 h trend', false]];
const optsLoad = () => { const d = Object.fromEntries(VIEW_OPTS.map(([k, , v]) => [k, v])); try { return { ...d, ...JSON.parse(localStorage.getItem('oel-sim-view') || '{}') }; } catch (e) { return d; } };
function ViewMenu({ opts, setOpts }) {
  const [open, setOpen] = useState(false), ref = useRef(null);
  useEffect(() => { if (!open) return; const c = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }; document.addEventListener('click', c); return () => document.removeEventListener('click', c); }, [open]);
  const set = (k, v) => { const o = { ...opts, [k]: v }; setOpts(o); try { localStorage.setItem('oel-sim-view', JSON.stringify(o)); } catch (e) {} };
  return (<span className="lv-view" ref={ref}><button type="button" className="lv-vbtn" aria-expanded={open} onClick={() => setOpen(!open)}>View<span className="caret" aria-hidden="true" /></button>
    {open && <span className="lv-vmenu" role="menu">{VIEW_OPTS.map(([k, l]) => <label key={k}><input type="checkbox" checked={!!opts[k]} onChange={(e) => set(k, e.target.checked)} />{l}</label>)}
      <button type="button" className="rx-lnk" onClick={() => { const all = Object.fromEntries(VIEW_OPTS.map(([k]) => [k, true])); setOpts(all); try { localStorage.setItem('oel-sim-view', JSON.stringify(all)); } catch (e) {} }}>Show all</button></span>}</span>);
}
const RES_L = [['y', 'Year'], ['m', 'Month'], ['d', 'Day'], ['h', 'Hour']];

function Live({ st, id }) {
  const { P, RES, WX } = st, o = G('OPTIONS').find((x) => x.id === id), r = RES[id], act = loopsOf(P);
  const n = WX.T.length, hs = 8760 / n, dayOf = (h) => Math.floor((h * hs) / 24), hpd = Math.round(24 / hs);
  const peakH = r.pk && r.pk.src === 'year' && r.pk.h != null ? r.pk.h : WX.T.indexOf(Math.max(...WX.T)), coldH = WX.T.indexOf(Math.min(...WX.T));
  const [li, setLi] = useState(act[0] ?? 0), [lvl, setLvl] = useState('y'), [fh, setFh] = useState(peakH), [play, setPlay] = useState(!RM()), [ym, setYm] = useState(RM() ? 11 : 0), [opts, setOpts] = useState(optsLoad);
  useEffect(() => { setFh(peakH); setLvl('y'); setYm(RM() ? 11 : 0); setPlay(!RM()); if (!act.includes(li)) setLi(act[0] ?? 0); }, [id]);
  useEffect(() => { if (!act.includes(li)) setLi(act[0] ?? 0); }, [st.t]);
  useEffect(() => { if (!play) return;
    const tick = lvl === 'y' ? () => setYm((m) => { if (m >= 11) { setPlay(false); return 11; } return m + 1; }) : lvl === 'm' ? () => setFh((x) => WX.mon.indexOf((WX.mon[x] + 1) % 12)) : lvl === 'd' ? () => setFh((x) => (x + hpd) % n) : () => setFh((x) => (x + 1) % n);
    const t = setInterval(tick, lvl === 'y' || lvl === 'm' ? 900 : lvl === 'd' ? 350 : 140); return () => clearInterval(t); }, [play, n, lvl]);
  const L = P.loops[li]; if (!L) return null;
  const S = r.ser && r.ser[li];
  // the hours of the selected period, around the focus hour fh
  const inP = (h, k = lvl) => (k === 'y' ? WX.mon[h] <= ym : k === 'm' ? WX.mon[h] === WX.mon[fh] : k === 'd' ? dayOf(h) === dayOf(fh) : h === fh);
  const step = (dir) => { setPlay(false);
    if (lvl === 'h') setFh((fh + dir + n) % n);
    else if (lvl === 'd') setFh((fh + dir * hpd + n) % n);
    else if (lvl === 'm') { const m = (WX.mon[fh] + dir + 12) % 12; setFh(WX.mon.indexOf(m)); } };
  const period = lvl === 'y' ? (ym === 11 ? 'Typical year' : ym === 0 ? 'Jan (to date)' : `Jan–${MON[ym]} (to date)`) : lvl === 'm' ? MONL[WX.mon[fh]] : lvl === 'd' ? hourTxt(WX, fh).split(',')[0] : hourTxt(WX, fh);
  const pick = (k) => { setPlay(false); setLvl(k); };
  return (
    <div className="lv">
      <div className="lv-head">
        <span className="lv-seg lv-res">{RES_L.map(([k, l]) => <button type="button" key={k} aria-pressed={lvl === k} onClick={() => pick(k)}>{l}</button>)}</span>
        <span className="lv-nav">{lvl !== 'y' && <button type="button" aria-label="Previous" onClick={() => step(-1)}>‹</button>}<b>{period}</b>{lvl !== 'y' && <button type="button" aria-label="Next" onClick={() => step(1)}>›</button>}</span>
        <span className="lv-sp"><ViewMenu opts={opts} setOpts={setOpts} /><LoopSeg act={act} li={li} setLi={setLi} />
          {lvl === 'h' && <span className="lv-seg"><button type="button" onClick={() => setFh(peakH)}>Peak<span className="rx-wide"> hour</span></button><button type="button" onClick={() => setFh(coldH)}>Coldest<span className="rx-wide"> hour</span></button></span>}</span>
      </div>
      {lvl === 'h' || !S
        ? <HourView st={st} o={o} id={id} L={L} li={li} h={fh} opts={opts} />
        : <PeriodView st={st} o={o} id={id} L={L} S={S} hrs={[...Array(n).keys()].filter((h) => inP(h))} hs={hs} play={play} opts={opts} />}
      <div className="lv-slider">
        <button type="button" className="lv-btn" onClick={() => { if (!play && lvl === 'y' && ym === 11) setYm(0); setPlay(!play); }}>{play ? 'Pause' : lvl === 'y' ? 'Play the build-up' : lvl === 'm' ? 'Play the months' : lvl === 'd' ? 'Play the days' : 'Play the hours'}</button>
        {lvl === 'y' && <input type="range" min="0" max="11" value={ym} onChange={(e) => { setPlay(false); setYm(+e.target.value); }} aria-label="Year to date, up to month" />}
        {lvl === 'm' && <input type="range" min="0" max="11" value={WX.mon[fh]} onChange={(e) => { setPlay(false); setFh(WX.mon.indexOf(+e.target.value)); }} aria-label="Month" />}
        {lvl === 'd' && <input type="range" min="0" max={dayOf(n - 1)} value={dayOf(fh)} onChange={(e) => { setPlay(false); setFh(Math.min(n - 1, +e.target.value * hpd)); }} aria-label="Day of the year" />}
        {lvl === 'h' && <input type="range" min="0" max={n - 1} value={fh} onChange={(e) => { setPlay(false); setFh(+e.target.value); }} aria-label="Hour of the year" />}
        <span className="lv-pos">{lvl === 'y' ? `to ${MON[ym]}` : lvl === 'm' ? MON[WX.mon[fh]] : lvl === 'd' ? hourTxt(WX, fh).split(',')[0] : hourTxt(WX, fh)}</span>
      </div>
    </div>);
}

// the plant drawing, shared by the hour and the period views
// ---------- plant drawing: equipment symbols (CDU, plate HX, chiller shells, pumps, outdoor units), shared by the hour and period views ----------
const Fan = ({ x, y, r = 11, on }) => (
  <g className="lv-fan"><circle cx={x} cy={y} r={r} /><g className={on ? 'lv-spin' : ''} style={{ transformOrigin: `${x}px ${y}px` }}>
    {[0, 120, 240].map((a) => <path key={a} d={`M${x} ${y} L${x + r * 0.85 * Math.cos((a * Math.PI) / 180)} ${y + r * 0.85 * Math.sin((a * Math.PI) / 180)}`} />)}</g>
    <circle className="lv-hub" cx={x} cy={y} r="2" /></g>);
const Pump = ({ x, y, dir = -1 }) => (
  <g className="lv-pump"><circle cx={x} cy={y} r="8" /><path d={`M${x - 4.5 * dir} ${y - 6.6} L${x + 8 * dir} ${y} L${x - 4.5 * dir} ${y + 6.6}`} /></g>);
// equipment tag: code box only (the names and values are in the status table above the drawing)
const Tag = ({ x, y = 50, code }) => { const w = code.length * 6.4 + 8;
  return (<g><rect className="lv-tbox" x={x} y={y} width={w} height="14" /><text className="lv-tcode" x={x + w / 2} y={y + 10.5} textAnchor="middle">{code}</text></g>); };const Coil = ({ x, y, w, h, fans = 2, on, pads, wet }) => (
  <g>
    <rect className="lv-eq" x={x} y={y} width={w} height={h} />
    <path className="lv-coil" d={`M${x + 6} ${y + 6} L${x + w / 2} ${y + h - 6} L${x + w - 6} ${y + 6}`} />
    {[...Array(Math.floor((h - 12) / 6))].map((_, i) => <line key={i} className="lv-fin" x1={x + 6 + ((w / 2 - 6) * (i * 6)) / (h - 12)} y1={y + 6 + i * 6} x2={x + w - 6 - ((w / 2 - 6) * (i * 6)) / (h - 12)} y2={y + 6 + i * 6} />)}
    {[...Array(fans)].map((_, i) => <Fan key={i} x={x + (w / fans) * (i + 0.5)} y={y - 12} r={10} on={on} />)}
    {pads && <><rect className={`lv-pad${wet ? ' lv-wet' : ''}`} x={x - 6} y={y + 4} width="5" height={h - 8} /><rect className={`lv-pad${wet ? ' lv-wet' : ''}`} x={x + w + 1} y={y + 4} width="5" height={h - 8} /></>}
    <line className="lv-leg" x1={x + 4} y1={y + h} x2={x + 4} y2={y + h + 6} /><line className="lv-leg" x1={x + w - 4} y1={y + h} x2={x + w - 4} y2={y + h + 6} />
  </g>);
// counterflow cooling tower: fan stack, spray, fill, louvres, basin; a coil inside for the hybrid unit
const Tower = ({ x, y, w, h, on, wet, coil }) => (
  <g>
    <path className="lv-eq" d={`M${x + 8} ${y + h - 14} L${x + 16} ${y + 22} H${x + w - 16} L${x + w - 8} ${y + h - 14} z`} />
    <rect className="lv-eq" x={x + w / 2 - 18} y={y + 6} width="36" height="16" /><Fan x={x + w / 2} y={y + 2} r={13} on={on} />
    {coil ? <path className="lv-coil" d={`M${x + 22} ${y + 40} h${w - 44} M${x + 22} ${y + 48} h${w - 44} M${x + 22} ${y + 56} h${w - 44}`} /> : null}
    {wet && [...Array(5)].map((_, i) => <line key={i} className="lv-spray" x1={x + 26 + i * ((w - 52) / 4)} y1={y + (coil ? 62 : 36)} x2={x + 26 + i * ((w - 52) / 4)} y2={y + (coil ? 72 : 48)} />)}
    <rect className="lv-fill" x={x + 20} y={y + (coil ? 78 : 54)} width={w - 40} height="26" />
    {[0, 1, 2, 3].map((i) => <line key={i} className="lv-louvre" x1={x + 12} y1={y + h - 48 + i * 8} x2={x + 22} y2={y + h - 42 + i * 8} />)}
    <rect className={`lv-basin${wet ? '' : ' lv-dry'}`} x={x + 2} y={y + h - 14} width={w - 4} height="14" />
  </g>);

// 2-way control valve: valve body with a motorised actuator (stem and head), as V-1
const V2 = ({ x, y, vert }) => <g className="lv-v3">{vert
  ? <><path d={`M${x - 6} ${y - 7} L${x + 6} ${y - 7} L${x - 6} ${y + 7} L${x + 6} ${y + 7} z`} /><line x1={x} y1={y} x2={x + 11} y2={y} /><path d={`M${x + 11} ${y - 6} A6 6 0 0 1 ${x + 11} ${y + 6} z`} /></>
  : <><path d={`M${x - 7} ${y - 6} L${x - 7} ${y + 6} L${x + 7} ${y - 6} L${x + 7} ${y + 6} z`} /><line x1={x} y1={y} x2={x} y2={y - 11} /><path d={`M${x - 6} ${y - 11} A6 6 0 0 1 ${x + 6} ${y - 11} z`} /></>}</g>;
function PlantSvg({ id, ac, fc, hxOn, chOn, still, t, byOn = !hxOn, cbOn = !chOn, x = {} }) {
  const KEY = { 'var(--lv-warm)': 'warm', 'var(--lv-cold)': 'cold', 'var(--lv-cw)': 'cw', 'var(--lv-cwc)': 'cwc', 'var(--lv-ref)': 'ref' };
  const pipe = (on, col, arrow = true) => ({ className: `lv-pipe${on ? (still ? '' : ' lv-flow') : ' lv-off'}`, stroke: col, markerEnd: arrow ? `url(#lva-${on ? KEY[col] : 'off'})` : undefined });
  const cwOn = hxOn || (chOn && !ac), spin = !still;
  // water after the free-cooling equipment: already at the supply temperature when the chillers are off (blue), otherwise still warm (red)
  const pre = hxOn && !chOn ? 'var(--lv-cold)' : 'var(--lv-warm)';
  const wet = /wet/.test(t.rj[0] || '') || /m³ water/.test(t.rj[0] || '');
  // outdoor unit for the water circuit: inlet / outlet points on its left side
  const W = ac ? { in: [785, 214], out: [785, 258] } : id === 'wcc' || id === 'hyb' ? { in: [799, 150], out: [786, 272] } : { in: [785, 168], out: [785, 250] };
  const cdu = /CDU/.test(t.hall) ? 'CDU' : 'FWU', hrCode = id === 'wcc' || id === 'hyb' ? 'CT' : 'DC';
  const rows = [[cdu, t.hall, t.load],
    fc && !ac && ['HX-1', 'Plate heat exchanger', t.hx], fc && ac && ['V-1', '3-way valve, free cooling', t.hx],
    ['CH', ac ? (id === 'acad' ? 'Air-cooled chillers with pads' : 'Air-cooled chillers') : 'Water-cooled chillers', [...t.ch, ac && !fc ? t.rj[1] : ''].filter(Boolean).join(' · ')],
    ['V-2', 'Chiller bypass valve', cbOn ? 'open' : 'closed'],
    ac ? (fc && ['DC', 'Dry coolers, free cooling', t.rj[1]]) : [hrCode, HR[id] || 'Heat rejection', t.rj.filter(Boolean).join(' · ')],
    ac && id === 'acad' && ['', 'Chiller pads', t.rj[0]], ...(x.rows || [])].filter(Boolean);
  return (<>
    {!x.noTable && <table className="lv-stat"><thead><tr><th>Tag</th><th>Equipment</th><th>Status</th></tr></thead>
      <tbody>{rows.map(([c, n, v], i) => <tr key={i}><td>{c && <span className="lv-tc">{c}</span>}</td><td>{n}</td><td>{v}</td></tr>)}</tbody></table>}
    <div className="rx-scroll"><svg className={`lv-svg${x.noTemps ? ' lv-notemps' : ''}`} viewBox="0 0 960 330" role="img" aria-label="The cooling plant">
      <defs>{[['warm', 'var(--lv-warm)'], ['cold', 'var(--lv-cold)'], ['cw', 'var(--lv-cw)'], ['cwc', 'var(--lv-cwc)'], ['ref', 'var(--lv-ref)'], ['off', 'var(--lv-line)']].map(([k, c]) =>
        <marker key={k} id={`lva-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill={c} /></marker>)}</defs>
      {ac ? <>
        {/* air-cooled: the chillers are packaged outdoor units (condensers built in); only the plate HX and the pump are in the plant */}
        <line x1="236" y1="16" x2="236" y2="314" className="lv-div" /><line x1="440" y1="16" x2="440" y2="314" className="lv-div" />
        <text className="lv-zone" x="20" y="32">DATA HALL</text><text className="lv-zone" x="252" y="32">PLANT</text><text className="lv-zone" x="456" y="32">OUTDOORS</text>
        {fc ? <>
          {/* free cooling: loop return -> 3-way valve V-1 -> dry coolers (in series, ahead of the chillers) -> tee -> chillers; bypass when the dry coolers cannot help */}
          <path d="M760 214 H722" {...pipe(chOn, 'var(--lv-cold)', false)} /><path d="M722 214 V244 H150" {...pipe(true, 'var(--lv-cold)')} />
          <path d="M150 115 H322" {...pipe(true, 'var(--lv-warm)')} />
          <path d="M338 115 H620 V166 H600" {...pipe(hxOn, 'var(--lv-warm)')} />
          <path d="M600 214 H700 V166" {...pipe(hxOn, pre, false)} />
          <path d="M330 107 V40 H700 V166" {...pipe(byOn, 'var(--lv-warm)', false)} />
          <path d="M700 166 H722" {...pipe(true, pre, false)} /><path d="M722 166 H760" {...pipe(chOn, pre)} />
          <path d="M722 166 V214" {...pipe(cbOn, pre, false)} /><V2 x={722} y={190} vert /><text className="lv-tag" x="700" y="222">V-2</text>
          <circle className="lv-tee" cx="722" cy="166" r="4" fill={pre} /><circle className="lv-tee" cx="722" cy="214" r="4" fill="var(--lv-cold)" />
          <circle className="lv-tee" cx="700" cy="166" r="4.5" fill={pre} />
          <g className="lv-v3"><path d="M322 108 L330 115 L322 122 z M338 108 L330 115 L338 122 z M323 107 L330 115 L337 107 z" /><line x1="330" y1="115" x2="330" y2="128" /><path d="M324 128 A6 6 0 0 0 336 128 z" /></g>
          <Tag x={292} y={140} code="V-1" title="3-way valve" lines={[t.hx]} />
          <Pump x={300} y={244} /><text className="lv-tag" x="292" y="270">P-1</text>
          <g className={hxOn ? '' : 'lv-dim'}>
            <Tag x={480} code="DC" title="Dry coolers" lines={[t.rj[1]]} />
            <Coil x={480} y={150} w={120} h={80} fans={3} on={hxOn && spin} />
          </g>
          <g className={chOn ? '' : 'lv-dim'}>
            <Tag x={760} code="CH" title={id === 'acad' ? 'Air-cooled chillers + pads' : 'Air-cooled chillers'} lines={t.ch} />
            <Coil x={760} y={150} w={140} h={80} fans={3} on={chOn && spin} pads={id === 'acad'} wet={wet} />
          </g>
          {hxOn && t.mid && <text className="lv-tmp" x="610" y="208" fill={pre}>{t.mid}</text>}
          {chOn && t.tc && <text className="lv-tmp" x="760" y="256" fill="var(--lv-ref)">{t.tc}</text>}
        </> : <>
          <path d="M520 214 H480 V244 H150" {...pipe(true, 'var(--lv-cold)')} />
          <path d="M150 115 H500 V166 H520" {...pipe(true, 'var(--lv-warm)')} />
          <Pump x={300} y={244} /><text className="lv-tag" x="292" y="270">P-1</text>
          <g className={chOn ? '' : 'lv-dim'}>
            <Tag x={520} code="CH" title="Air-cooled chillers" lines={[t.ch[0], [t.ch[1], t.rj[1]].filter(Boolean).join(' · ')]} />
            <Coil x={520} y={150} w={140} h={80} fans={3} on={chOn && spin} />
          </g>
          {chOn && t.tc && <text className="lv-tmp" x="520" y="256" fill="var(--lv-ref)">{t.tc}</text>}
        </>}
        <Tag x={60} code={/CDU/.test(t.hall) ? 'CDU' : 'FWU'} title={t.hall} lines={[t.load]} />
        <rect className="lv-eq" x="60" y="104" width="90" height="146" />
        {/CDU/.test(t.hall) ? <><rect className="lv-eqf" x="72" y="120" width="30" height="60" />{[...Array(6)].map((_, i) => <line key={i} className="lv-plate" x1={76 + i * 4} y1="124" x2={76 + i * 4} y2="176" />)}
          <Pump x={124} y={150} dir={1} />{[...Array(5)].map((_, i) => <line key={i} className="lv-grille" x1="70" y1={196 + i * 9} x2="140" y2={196 + i * 9} />)}</>
          : <>{[132, 196].map((y) => <Fan key={y} x={105} y={y} r={22} on={spin} />)}</>}
        <text className="lv-tmp" x="158" y="107" fill="var(--lv-warm)">{t.ret}</text>
        <text className="lv-tmp" x="158" y="262" fill="var(--lv-cold)">{t.sup}</text>
      </> : <>      <line x1="236" y1="16" x2="236" y2="314" className="lv-div" /><line x1="716" y1="16" x2="716" y2="314" className="lv-div" />
      <text className="lv-zone" x="20" y="32">DATA HALL</text><text className="lv-zone" x="252" y="32">PLANT</text><text className="lv-zone" x="732" y="32">OUTDOORS</text>

      {/* loop water: CDU -> plate HX (left face: in top, out bottom) -> evaporator (bottom face: in left, out right) -> pump -> CDU */}
      {fc ? <><path d="M150 115 H290" {...pipe(true, 'var(--lv-warm)')} /><path d="M290 175 H265 V222 H470" {...pipe(true, pre, false)} /></>
        : <path d="M150 115 H250 V222 H470" {...pipe(true, 'var(--lv-warm)', false)} />}
      <path d="M470 222 H490 V202" {...pipe(chOn, pre)} /><path d="M550 202 V232" {...pipe(chOn, 'var(--lv-cold)', false)} />
      <path d="M470 222 V232 H550" {...pipe(cbOn, pre, false)} /><V2 x={512} y={232} /><text className="lv-tag" x="556" y="226">V-2</text>
      <path d="M550 232 V244 H150" {...pipe(true, 'var(--lv-cold)')} />
      <circle className="lv-tee" cx="470" cy="222" r="4" fill={pre} /><circle className="lv-tee" cx="550" cy="232" r="4" fill="var(--lv-cold)" />

      {/* condenser water: return header to outdoors (top), supply header from outdoors (bottom) with a pump and tees */}
      {!ac && <><path d={`M640 40 H760 V${W.in[1]} H${W.in[0]}`} {...pipe(cwOn, 'var(--lv-cw)')} />
        <path d={`M${W.out[0]} ${W.out[1]} H772 V272 H660`} {...pipe(cwOn, 'var(--lv-cwc)', false)} />
        <path d="M660 272 V132 H570" {...pipe(chOn, 'var(--lv-cwc)')} /><path d="M570 116 H640 V40" {...pipe(chOn, 'var(--lv-cw)', false)} />
        {fc && <><circle className="lv-tee" cx="660" cy="272" r="4.5" fill="var(--lv-cwc)" /><circle className="lv-tee" cx="640" cy="40" r="4.5" fill="var(--lv-cw)" /></>}</>}
      {fc && <><line className="lv-halo" x1="400" y1="213" x2="400" y2="231" /><line className="lv-halo" x1="400" y1="235" x2="400" y2="253" />
        {ac ? <><path d="M905 168 H920 V292 H400 V175 H330" {...pipe(hxOn, 'var(--lv-cwc)')} /><path d="M330 115 H375 V40 H760 V134 H785" {...pipe(hxOn, 'var(--lv-cw)')} /></>
          : <><path d="M660 272 H400 V175 H330" {...pipe(hxOn, 'var(--lv-cwc)')} /><path d="M330 115 H375 V40 H640" {...pipe(hxOn, 'var(--lv-cw)', false)} /></>}</>}
      {/* refrigerant to the air-cooled condensers and back */}
      {ac && <><path d={`M570 130 H740 V${fc ? 222 : 168} H785`} {...pipe(chOn, 'var(--lv-ref)')} /><path d={`M785 ${fc ? 258 : 240} H700 V150 H570`} {...pipe(chOn, 'var(--lv-ref)')} /></>}
      <Pump x={300} y={244} /><text className="lv-tag" x="292" y="270">P-1</text>
      {!ac && <><Pump x={712} y={272} /><text className="lv-tag" x="704" y="306">P-2</text></>}{ac && fc && <><Pump x={712} y={292} /><text className="lv-tag" x="704" y="318">P-2</text></>}

      {/* data hall: CDU cabinet with its plate exchanger, or a fan wall */}
      <Tag x={60} code={/CDU/.test(t.hall) ? 'CDU' : 'FWU'} title={t.hall} lines={[t.load]} />
      <rect className="lv-eq" x="60" y="104" width="90" height="146" />
      {/CDU/.test(t.hall) ? <><rect className="lv-eqf" x="72" y="120" width="30" height="60" />{[...Array(6)].map((_, i) => <line key={i} className="lv-plate" x1={76 + i * 4} y1="124" x2={76 + i * 4} y2="176" />)}
        <Pump x={124} y={150} dir={1} />{[...Array(5)].map((_, i) => <line key={i} className="lv-grille" x1="70" y1={196 + i * 9} x2="140" y2={196 + i * 9} />)}</>
        : <>{[132, 196].map((y) => <Fan key={y} x={105} y={y} r={22} on={spin} />)}</>}

      {/* plate heat exchanger: frame, plate pack, carrying bar */}
      {fc && <g className={hxOn ? '' : 'lv-dim'}>
        <Tag x={268} code="HX-1" title="Plate HX" lines={[t.hx]} />
        <line className="lv-bar" x1="284" y1="99" x2="338" y2="99" />
        <rect className="lv-eq" x="290" y="100" width="6" height="90" /><rect className="lv-eq" x="324" y="100" width="6" height="90" />
        {[...Array(7)].map((_, i) => <line key={i} className="lv-plate" x1={299 + i * 3.6} y1="104" x2={299 + i * 3.6} y2="186" />)}
        <line className="lv-leg" x1="293" y1="190" x2="293" y2="196" /><line className="lv-leg" x1="327" y1="190" x2="327" y2="196" />
      </g>}

      {/* chiller: condenser shell (top), evaporator shell (bottom), compressor and expansion valve */}
      <g className={chOn ? '' : 'lv-dim'}>
        <Tag x={470} code="CH" title={ac ? 'Air-cooled chillers' : 'Water-cooled chillers'} lines={t.ch} />
        {!ac && <><rect className="lv-eq" x="470" y="108" width="100" height="30" rx="14" /><line className="lv-plate" x1="482" y1="108" x2="482" y2="138" /><line className="lv-plate" x1="558" y1="108" x2="558" y2="138" /><text className="lv-vtxt" x="520" y="126" textAnchor="middle">CONDENSER</text></>}
        <rect className="lv-eq" x="470" y="172" width="100" height="30" rx="14" /><line className="lv-plate" x1="482" y1="172" x2="482" y2="202" /><line className="lv-plate" x1="558" y1="172" x2="558" y2="202" /><text className="lv-vtxt" x="520" y="190" textAnchor="middle">EVAPORATOR</text>
        <line className="lv-rl" x1="496" y1="172" x2="496" y2="164" /><line className="lv-rl" x1="496" y1="146" x2="496" y2={ac ? 130 : 138} />{ac && <line className="lv-rl" x1="496" y1="130" x2="570" y2="130" />}
        <circle className="lv-comp" cx="496" cy="155" r="9" /><path className="lv-compt" d="M490 160 L496 148 L502 160 z" />
        <line className="lv-rl" x1="546" y1={ac ? 150 : 138} x2="546" y2="172" />{ac && <line className="lv-rl" x1="546" y1="150" x2="570" y2="150" />}
        <path className="lv-valve" d="M540 149 L552 161 L552 149 L540 161 z" />
      </g>

      {/* outdoors */}
      <Tag x={790} code={id === 'wcc' || id === 'hyb' ? 'CT' : 'DC'} title={HR[id] || 'Heat rejection'} lines={t.rj} />
      {ac ? (fc ? <><Coil x={785} y={126} w={120} h={54} fans={3} on={hxOn && spin} /><Coil x={785} y={212} w={120} h={56} fans={3} on={chOn && spin} pads={id === 'acad'} wet={wet} /></>
          : <Coil x={785} y={150} w={120} h={100} fans={3} on={chOn && spin} pads={id === 'acad'} wet={wet} />)
        : id === 'wcc' || id === 'hyb' ? <Tower x={784} y={120} w={124} h={160} on={cwOn && spin} wet={wet} coil={id === 'hyb'} />
        : <Coil x={785} y={150} w={120} h={108} fans={3} on={cwOn && spin} pads={id === 'adia'} wet={wet} />}

      <text className="lv-tmp" x="158" y="107" fill="var(--lv-warm)">{t.ret}</text>
      {fc && t.mid && <text className="lv-tmp" x="410" y="216" fill={pre}>{t.mid}</text>}
      <text className="lv-tmp" x="158" y="262" fill="var(--lv-cold)">{t.sup}</text>
      {!ac && t.ecw && <text className="lv-tmp" x="790" y="306" fill="var(--lv-cwc)">{t.ecw}</text>}
      {fc && hxOn && t.tout && <text className="lv-tmp" x="420" y="266" fill="var(--lv-cwc)">{t.tout}</text>}
      {ac && chOn && t.tc && <text className="lv-tmp" x="790" y="314" fill="var(--lv-ref)">{t.tc}</text>}
      </>}
      {(x.marks || []).map(([n, mx, my]) => <g key={n} className="lv-strm"><circle cx={mx} cy={my} r="7.5" /><text x={mx} y={my + 3.5} textAnchor="middle">{n}</text></g>)}
    </svg></div></>);
}

// hour view; the parts shown follow the View options (status table, pipe temperatures, rule, efficiency, readings, streams, trend)

function HourView({ st, o, id, L, li, h, opts = {} }) {
  const { P, WX, RES } = st, db = WX.T[h], wb = WX.Twb[h], hm = G('hourModel')(o, L, db, wb, P), a = hm.calc(L.Q);
  const ff = hm.ff, md = ff >= 1 ? 'free' : ff > 0 ? 'part' : 'mech', fc = isFinite(hm.Tout), ac = hm.kind === 'ac', hxOn = fc && ff > 0, chOn = ff < 1;
  const tMid = ff >= 1 ? L.Ts : ff > 0 ? Math.min(L.Tr, hm.Tout) : L.Tr;
  let t = { hall: li ? 'Fan walls (air)' : 'CDUs (liquid)', load: `${fmt(L.Q / 1000, 1)} MW at usual load`, hx: hxOn ? 'free cooling' : 'bypassed',
    ch: [chOn ? `${a.nOn} of ${hm.N} running` : 'off', chOn ? `${fmt(a.Pc / 1000, 2)} MW` : ''],
    rj: [hm.wet > 0 ? 'wet (water in use)' : 'dry', `${fmt(a.Pf / 1000, 2)} MW fans`],
    ret: `${fmt(L.Tr, 1)} °C`, mid: `${fmt(tMid, 1)} °C`, sup: `${fmt(L.Ts, 1)} °C`, ecw: hm.ecw != null ? `${fmt(hm.ecw, 1)} °C to plant` : '', tout: `${fmt(hm.Tout, 1)} °C from outdoors`, tc: `condensing ${fmt(hm.Tc, 1)} °C` };
  const badge = <span className={`lv-mode lv-${md}`}>{md === 'free' ? 'Free cooling' : md === 'part' ? 'Partial free cooling' : 'Chillers only'}</span>;
  // --- engineering preview ---
  const dT = L.Tr - L.Ts, flow = L.Q / (4.18 * dT), flowD = L.Qs / (4.18 * dT), spd = Math.min(100, (100 * flow) / flowD);
  const cwR = P.rangeCW || 5.56, cwFlow = !ac && a.Qr > 0 ? a.Qr / (4.18 * cwR) : 0;
  const rule = !fc ? 'No free cooling on this plant: chillers carry the full load'
    : md === 'free' ? `Free cooling: water from outdoors ${fmt(hm.Tout, 1)} °C ≤ supply ${fmt(L.Ts, 1)} °C`
    : md === 'part' ? `Partial: supply ${fmt(L.Ts, 1)} °C < water from outdoors ${fmt(hm.Tout, 1)} °C < return ${fmt(L.Tr, 1)} °C`
    : `Chillers only: water from outdoors ${fmt(hm.Tout, 1)} °C ≥ return ${fmt(L.Tr, 1)} °C`;
  if (opts.readings && fc && ac) t.hx = hxOn ? 'free cooling · 100 % to dry coolers' : 'bypassed · 100 % to bypass';
  const rows = [['P-1', 'Loop pump', `${fmt(flow)} L/s · ${fmt(spd)} % speed`],
    !ac && cwFlow > 0 && ['P-2', 'Condenser-water pump', `${fmt(cwFlow)} L/s`]];
  const S = [['1', 'Loop return', L.Tr, flow], fc && ['2', ac ? 'After dry coolers' : 'After plate HX', tMid, flow], ['3', 'Chilled-water supply', L.Ts, flow],
    !ac && hm.ecw != null && ['4', 'Condenser water from outdoors', hm.ecw, cwFlow], !ac && hm.ecw != null && ['5', 'Condenser water to outdoors', hm.ecw + cwR, cwFlow]].filter(Boolean);
  const marks = [['1', 205, 115], fc && ['2', ac ? 650 : 440, ac ? 214 : 222], ['3', 255, 244], !ac && ['4', 686, 272], !ac && ['5', 700, 40]].filter(Boolean);
  // 24 h trend of the day: ambient db / wb and plant power, cursor at this hour
  const n = WX.T.length, hpd = Math.round((24 * n) / 8760), h0 = Math.floor(h / hpd) * hpd, hh = [...Array(hpd).keys()].map((k) => Math.min(n - 1, h0 + k));
  const ser = RES[id].ser && RES[id].ser[li], kw = hh.map((k) => (ser ? ser.P[k] : 0)), kMax = Math.max(...kw, 1);
  const tv = hh.flatMap((k) => [WX.T[k], WX.Twb[k]]), tMin = Math.floor(Math.min(...tv, L.Ts) / 5) * 5, tMax = Math.ceil(Math.max(...tv, L.Tr) / 5) * 5;
  const W = 960, H = 150, m = { l: 40, r: 46, t: 12, b: 22 }, X = (k) => m.l + (k / (hpd - 1)) * (W - m.l - m.r), Y = (v) => H - m.b - ((v - tMin) / (tMax - tMin || 1)) * (H - m.t - m.b), YP = (v) => H - m.b - (v / kMax) * (H - m.t - m.b) * 0.9;
  const line = (arr) => arr.map((v, k) => `${k ? 'L' : 'M'}${X(k)} ${Y(v)}`).join(' ');
  return (<>
    <div className="lv-sum">{badge}<span>{fmt(db, 1)} °C db / {fmt(wb, 1)} °C wb</span><span>Plant <b>{fmt(a.P / 1000, 2)} MW</b>{opts.eff && <> · <b>{fmt(a.P / L.Q, 3)}</b> kW/kW · pPUE <b>{fmt(1 + a.P / L.Q, 3)}</b></>}</span></div>
    {opts.rule && <div className="lv-rule">{rule}</div>}
    <PlantSvg id={id} ac={ac} fc={fc} hxOn={hxOn} chOn={chOn} t={t} x={{ rows: opts.readings ? rows : [], marks: opts.streams ? marks : [], noTable: !opts.table, noTemps: !opts.temps }} />
    {(opts.streams || opts.trend) && <div className={`lv-pro${opts.streams && opts.trend ? '' : ' lv-one'}`}>
      {opts.streams && <table className="lv-stat lv-strt"><thead><tr><th>No.</th><th>Stream</th><th>T °C</th><th>Flow L/s</th></tr></thead>
        <tbody>{S.map(([nn, name, T, F]) => <tr key={nn}><td><span className="lv-sn">{nn}</span></td><td>{name}</td><td>{fmt(T, 1)}</td><td>{fmt(F)}</td></tr>)}</tbody></table>}
      {opts.trend && <div className="lv-trend"><div className="lv-tt">24 h · {hourTxt(WX, h0).split(',')[0]}</div>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ambient temperatures and plant power over the day">
          {hh.map((k, i) => <rect key={k} className="lv-tbar" x={X(i) - 6} y={YP(kw[i])} width="12" height={H - m.b - YP(kw[i])} />)}
          {[tMin, (tMin + tMax) / 2, tMax].map((v) => <g key={v}><line className="rx-grid" x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} /><text className="rx-ax" x={m.l - 6} y={Y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
          <path className="lv-tl lv-tdb" d={line(hh.map((k) => WX.T[k]))} /><path className="lv-tl lv-twb" d={line(hh.map((k) => WX.Twb[k]))} />
          <line className="lv-tsp" x1={m.l} x2={W - m.r} y1={Y(L.Ts)} y2={Y(L.Ts)} />
          {hh.map((k, i) => (i % 3 === 0 ? <text key={k} className="rx-ax" x={X(i)} y={H - 6} textAnchor="middle">{String(i).padStart(2, '0')}</text> : null))}
          <line className="lv-cur" x1={X(h - h0)} x2={X(h - h0)} y1={m.t - 4} y2={H - m.b} />
          <text className="rx-ax" x={W - m.r + 6} y={m.t + 8}>kW</text><text className="rx-ax" x={m.l - 6} y={m.t - 2} textAnchor="end">°C</text>
        </svg>
        <div className="lv-key"><i className="lv-k-db" />dry-bulb<i className="lv-k-wb" />wet-bulb<i className="lv-k-sp" />loop supply<i className="lv-k-pw" />plant power</div>
      </div>}
    </div>}
  </>);
}

function PeriodView({ st, o, id, L, S, hrs, hs, play, opts = {} }) {
  const { P, WX } = st;
  const agg = (hh) => { const z = { E: 0, Ec: 0, Ef: 0, W: 0, fr: 0, pa: 0, me: 0, nS: 0, nMax: 0, db: 0, dbMax: -99, to: 0, toN: 0, cw: 0, cwN: 0 };
    for (const h of hh) { z.E += S.P[h]; z.Ec += S.Pc[h]; z.Ef += S.Pf[h]; z.W += S.W[h]; const m = S.md[h]; if (m === 0) z.fr++; else if (m === 1) z.pa++; else if (m === 2) z.me++;
      z.nS += S.nOn[h]; if (S.nOn[h] > z.nMax) z.nMax = S.nOn[h]; z.db += WX.T[h]; if (WX.T[h] > z.dbMax) z.dbMax = WX.T[h];
      if (m < 2 && isFinite(S.to[h])) { z.to += S.to[h]; z.toN++; } if (m >= 1 && m < 255 && isFinite(S.cw[h])) { z.cw += S.cw[h]; z.cwN++; } }
    const k = hh.length || 1; return { ...z, E: (z.E * hs) / 1000, Ec: (z.Ec * hs) / 1000, Ef: (z.Ef * hs) / 1000, W: (z.W * hs) / 1000, fr: z.fr * hs, pa: z.pa * hs, me: z.me * hs, H: hh.length * hs, nAvg: z.nS / k, db: z.db / k, to: z.toN ? z.to / z.toN : NaN, cw: z.cwN ? z.cw / z.cwN : NaN }; };
  const A = agg(hrs), hm0 = G('hourModel')(o, L, WX.T[hrs[0]], WX.Twb[hrs[0]], P), fc = isFinite(hm0.Tout), ac = hm0.kind === 'ac';
  const pc = (v) => `${fmt((v / (A.H || 1)) * 100)} %`, mwh = (v) => (v >= 100 ? `${fmt(v)} MWh` : `${fmt(v, 1)} MWh`);
  const t = { hall: L === P.loops[0] ? 'CDUs (liquid)' : 'Fan walls (air)', load: `${fmt(L.Q / 1000, 1)} MW at usual load`, hx: `free cooling ${fmt(A.fr + A.pa)} h`,
    ch: [A.pa + A.me > 0 ? `avg ${fmt(A.nAvg, 1)}, max ${fmt(A.nMax)} running` : 'off', A.pa + A.me > 0 ? mwh(A.Ec) : ''],
    rj: [A.W > 0.5 ? `${fmt(A.W)} m³ water` : 'dry (no water)', `${mwh(A.Ef)} fans`],
    ret: `${fmt(L.Tr, 1)} °C`, sup: `${fmt(L.Ts, 1)} °C`, ecw: isFinite(A.cw) ? `avg ${fmt(A.cw, 1)} °C to plant` : '', tout: isFinite(A.to) ? `avg ${fmt(A.to, 1)} °C from outdoors` : '', tc: '' };
  return (<>
    <div className="lv-sum">
      <span><i className="lv-k-free" />Free cooling <b>{fmt(A.fr)} h</b> {pc(A.fr)}</span>
      <span><i className="lv-k-part" />Partial <b>{fmt(A.pa)} h</b> {pc(A.pa)}</span>
      <span><i className="lv-k-mech" />Chillers only <b>{fmt(A.me)} h</b> {pc(A.me)}</span>
    </div>
    <PlantSvg id={id} ac={ac} fc={fc} hxOn={A.fr + A.pa > 0} chOn={A.pa + A.me > 0} byOn={A.me > 0} cbOn={A.fr > 0} still={!play} t={{ ...t, by: `bypass · ${fmt(A.me)} h` }} x={{ noTable: !opts.table, noTemps: !opts.temps }} />
  </>);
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
    ['Annual pPUE (cooling)', r.ppue.toFixed(3)], ['Annual MLC', `${r.mlc.toFixed(3)}${m != null ? (r.mlc <= m ? ' (meets 90.4)' : ` (exceeds 90.4 max ${m.toFixed(2)})`) : ''}`],
    ['Water', G('wTxt')?.(r) ?? `${fmt(r.W)} m³/yr`], ['CO₂: electricity / water / refrigerant', `${fmt(r.co2E)} / ${fmt(r.co2W)} / ${fmt(r.co2R)} t/yr`]];
  const cost = [['Initial cost (estimate)', G('costTxt')?.(r)], ['Running cost', G('runTxt')?.(r)], ['Payback vs air-cooled', G('payback')?.(r)?.txt]];
  return (
    <div className="rx-two">
      <div><div className="rx-sub"><b>Energy, water and carbon</b></div><table className="rx-t"><tbody>{rows.map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{v}</td></tr>)}</tbody></table></div>
      <div><div className="rx-sub"><b>Cost</b></div><table className="rx-t"><tbody>{cost.map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{v}</td></tr>)}</tbody></table>
        <p className="rx-cap">Electricity {P.tE} $/kWh · water {P.tW} $/m³ · demand {P.tD} $/kW-month. Initial cost excludes building works, electrical and controls.</p></div>
    </div>);
}
