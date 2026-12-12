// Cooling Plant Selector results (React island). The calculation runs in app.js (inputs panel, model, PDF / Excel);
// on every run it fires "oel:run" and this island draws the results from its state: P, RES, DES, RANK, SCEN, WX.
import { useEffect, useMemo, useRef, useState } from 'react';
import './rx.css';
import './lv.css';

const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const HR = { acc: 'Air-cooled condensers', accfc: 'Dry coolers (free cooling)', acad: 'Condensers with wetted pads', adia: 'Adiabatic coolers', wcc: 'Cooling towers', hyb: 'Dry coolers + cooling towers', wcdc: 'Dry coolers' };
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
      <p className="rx-cap rx-foot">The full comparison of all systems is in the PDF report and the Excel tables.</p>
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
const RES_L = [['y', 'Year'], ['m', 'Month'], ['d', 'Day'], ['h', 'Hour']];

function Live({ st, id }) {
  const { P, RES, WX } = st, o = G('OPTIONS').find((x) => x.id === id), r = RES[id], act = loopsOf(P);
  const n = WX.T.length, hs = 8760 / n, dayOf = (h) => Math.floor((h * hs) / 24), hpd = Math.round(24 / hs);
  const peakH = r.pk && r.pk.src === 'year' && r.pk.h != null ? r.pk.h : WX.T.indexOf(Math.max(...WX.T)), coldH = WX.T.indexOf(Math.min(...WX.T));
  const [li, setLi] = useState(act[0] ?? 0), [lvl, setLvl] = useState('y'), [fh, setFh] = useState(peakH), [play, setPlay] = useState(false);
  useEffect(() => { setFh(peakH); setPlay(false); if (!act.includes(li)) setLi(act[0] ?? 0); }, [id, st.t]);
  useEffect(() => { if (!play) return; const t = setInterval(() => setFh((x) => (x + 1) % n), 140); return () => clearInterval(t); }, [play, n]);
  const L = P.loops[li]; if (!L) return null;
  const S = r.ser && r.ser[li];
  // the hours of the selected period, around the focus hour fh
  const inP = (h, k = lvl) => k === 'y' || (k === 'm' ? WX.mon[h] === WX.mon[fh] : k === 'd' ? dayOf(h) === dayOf(fh) : h === fh);
  const step = (dir) => { setPlay(false);
    if (lvl === 'h') setFh((fh + dir + n) % n);
    else if (lvl === 'd') setFh((fh + dir * hpd + n) % n);
    else if (lvl === 'm') { const m = (WX.mon[fh] + dir + 12) % 12; setFh(WX.mon.indexOf(m)); } };
  const period = lvl === 'y' ? 'Typical year' : lvl === 'm' ? MONL[WX.mon[fh]] : lvl === 'd' ? hourTxt(WX, fh).split(',')[0] : hourTxt(WX, fh);
  const pick = (k) => { setPlay(false); setLvl(k); };
  return (
    <div className="lv">
      <div className="lv-head">
        <span className="lv-seg lv-res">{RES_L.map(([k, l]) => <button type="button" key={k} aria-pressed={lvl === k} onClick={() => pick(k)}>{l}</button>)}</span>
        <span className="lv-nav">{lvl !== 'y' && <button type="button" aria-label="Previous" onClick={() => step(-1)}>‹</button>}<b>{period}</b>{lvl !== 'y' && <button type="button" aria-label="Next" onClick={() => step(1)}>›</button>}</span>
        <span className="lv-sp"><LoopSeg act={act} li={li} setLi={setLi} />
          {lvl === 'h' && <span className="lv-seg"><button type="button" onClick={() => setFh(peakH)}>Peak<span className="rx-wide"> hour</span></button><button type="button" onClick={() => setFh(coldH)}>Coldest<span className="rx-wide"> hour</span></button></span>}</span>
      </div>
      {lvl === 'h' || !S
        ? <HourView st={st} o={o} id={id} L={L} li={li} h={fh} />
        : <PeriodView st={st} o={o} id={id} L={L} S={S} hrs={[...Array(n).keys()].filter((h) => inP(h))} lvl={lvl} hs={hs} dayOf={dayOf}
            drill={(h) => { setFh(h); setLvl(lvl === 'y' ? 'm' : lvl === 'm' ? 'd' : 'h'); }} />}
      {lvl === 'h' && <div className="lv-slider">
        <button type="button" className="lv-btn" onClick={() => setPlay(!play)}>{play ? 'Pause' : 'Play the year'}</button>
        <input type="range" min="0" max={n - 1} value={fh} onChange={(e) => { setPlay(false); setFh(+e.target.value); }} aria-label="Hour of the year" />
      </div>}
      <div className="lv-cap">{lvl === 'h' ? 'One hour at the usual operating load. Use the slider, or play the year to watch the plant switch between free cooling and chillers.'
        : 'Totals and averages for the period at the usual operating load, for the selected loop. Click a bar to open that ' + (lvl === 'y' ? 'month.' : lvl === 'm' ? 'day.' : 'hour.')}</div>
    </div>);
}

// the plant drawing, shared by the hour and the period views
function PlantSvg({ id, ac, fc, hxOn, chOn, still, t }) {
  const pipe = (on, col) => ({ className: `lv-pipe${on ? (still ? '' : ' lv-flow') : ' lv-off'}`, stroke: col });
  return (
    <div className="rx-scroll"><svg className="lv-svg" viewBox="0 0 960 330" role="img" aria-label="The cooling plant">
      <line x1="236" y1="16" x2="236" y2="314" className="lv-div" /><line x1="716" y1="16" x2="716" y2="314" className="lv-div" />
      <text className="lv-zone" x="20" y="32">DATA HALL</text><text className="lv-zone" x="252" y="32">PLANT</text><text className="lv-zone" x="732" y="32">OUTDOORS</text>
      <path d="M200 130 H310" {...pipe(true, 'var(--lv-warm)')} /><path d="M370 130 H450" {...pipe(true, 'var(--lv-warm)')} />
      <path d="M590 130 H630 V230 H200" {...pipe(true, 'var(--lv-cold)')} />
      {!ac && <><path d="M590 175 H660 V80 H760" {...pipe(chOn, 'var(--lv-cw)')} /><path d="M760 270 H660 V200 H590" {...pipe(chOn, 'var(--lv-cwc)')} /></>}
      {fc && <><path d="M340 190 V286 H760" {...pipe(hxOn, 'var(--lv-cwc)')} /><path d="M340 100 V46 H700 V80 H760" {...pipe(hxOn, 'var(--lv-cw)')} /></>}
      {ac && <path d="M590 160 H760" {...pipe(chOn, 'var(--lv-ref)')} />}
      <rect className="lv-box" x="30" y="100" width="170" height="160" /><text className="lv-lbl" x="44" y="124">{t.hall}</text>
      <text className="lv-sub" x="44" y="142">{t.load}</text>
      {fc && <><rect className={`lv-box${hxOn ? '' : ' lv-idle'}`} x="310" y="100" width="60" height="90" /><text className="lv-lbl" x="376" y="204">Plate HX</text><text className="lv-sub" x="376" y="220">{t.hx}</text></>}
      <rect className={`lv-box${chOn ? '' : ' lv-idle'}`} x="450" y="100" width="140" height="110" /><text className="lv-lbl" x="462" y="122">{ac ? 'Air-cooled chillers' : 'Water-cooled chillers'}</text>
      {t.ch.map((s, i) => <text key={i} className="lv-sub" x="462" y={142 + 18 * i}>{s}</text>)}
      <rect className="lv-box" x="760" y="60" width="170" height="236" /><text className="lv-lbl" x="772" y="84">{HR[id] || 'Heat rejection'}</text>
      {t.rj.map((s, i) => <text key={i} className="lv-sub" x="772" y={102 + 18 * i}>{s}</text>)}
      <text className="lv-tmp" x="210" y="122" fill="var(--lv-warm)">{t.ret}</text>
      {fc && t.mid && <text className="lv-tmp" x="378" y="122" fill="var(--lv-warm)">{t.mid}</text>}
      <text className="lv-tmp" x="210" y="252" fill="var(--lv-cold)">{t.sup}</text>
      {!ac && t.ecw && <text className="lv-tmp" x="772" y="262" fill="var(--lv-cwc)">{t.ecw}</text>}
      {fc && t.tout && <text className="lv-tmp" x="420" y="280" fill="var(--lv-cwc)">{t.tout}</text>}
      {ac && t.tc && <text className="lv-tmp" x="772" y="150" fill="var(--lv-ref)">{t.tc}</text>}
    </svg></div>);
}

function HourView({ st, o, id, L, li, h }) {
  const { P, WX } = st, db = WX.T[h], wb = WX.Twb[h], hm = G('hourModel')(o, L, db, wb, P), a = hm.calc(L.Q);
  const ff = hm.ff, md = ff >= 1 ? 'free' : ff > 0 ? 'part' : 'mech', fc = isFinite(hm.Tout), ac = hm.kind === 'ac', hxOn = fc && ff > 0, chOn = ff < 1;
  const tMid = ff >= 1 ? L.Ts : ff > 0 ? Math.min(L.Tr, hm.Tout) : L.Tr;
  const t = { hall: li ? 'Fan walls (air)' : 'CDUs (liquid)', load: `${fmt(L.Q / 1000, 1)} MW at usual load`, hx: hxOn ? 'free cooling' : 'bypassed',
    ch: [chOn ? `${a.nOn} of ${hm.N} running` : 'off', chOn && a.Pc > 0 ? `COP ${fmt(a.Qch / a.Pc, 1)} · lift ${fmt(hm.Tc - (L.Ts - 2), 0)} K` : '', chOn ? `${fmt(a.Pc / 1000, 2)} MW compressors` : ''],
    rj: [hm.wet > 0 ? 'wet (water in use)' : 'dry', `${fmt(a.Pf / 1000, 2)} MW fans`],
    ret: `${fmt(L.Tr, 1)} °C`, mid: `${fmt(tMid, 1)} °C`, sup: `${fmt(L.Ts, 1)} °C`, ecw: hm.ecw != null ? `${fmt(hm.ecw, 1)} °C to plant` : '', tout: `${fmt(hm.Tout, 1)} °C from outdoors`, tc: `condensing ${fmt(hm.Tc, 1)} °C` };
  return (<>
    <div className="lv-sum"><span className={`lv-mode lv-${md}`}>{md === 'free' ? 'Free cooling' : md === 'part' ? 'Partial free cooling' : 'Chillers only'}</span>
      <span>{fmt(db, 1)} °C db / {fmt(wb, 1)} °C wb</span><span>Plant <b>{fmt(a.P / 1000, 2)} MW</b></span></div>
    <PlantSvg id={id} ac={ac} fc={fc} hxOn={hxOn} chOn={chOn} t={t} />
  </>);
}

function PeriodView({ st, o, id, L, S, hrs, lvl, hs, dayOf, drill }) {
  const { P, WX } = st;
  const agg = (hh) => { const z = { E: 0, Ec: 0, Ef: 0, W: 0, fr: 0, pa: 0, me: 0, nS: 0, nMax: 0, db: 0, dbMax: -99, to: 0, toN: 0, cw: 0, cwN: 0 };
    for (const h of hh) { z.E += S.P[h]; z.Ec += S.Pc[h]; z.Ef += S.Pf[h]; z.W += S.W[h]; const m = S.md[h]; if (m === 0) z.fr++; else if (m === 1) z.pa++; else if (m === 2) z.me++;
      z.nS += S.nOn[h]; if (S.nOn[h] > z.nMax) z.nMax = S.nOn[h]; z.db += WX.T[h]; if (WX.T[h] > z.dbMax) z.dbMax = WX.T[h];
      if (m < 2 && isFinite(S.to[h])) { z.to += S.to[h]; z.toN++; } if (m >= 1 && m < 255 && isFinite(S.cw[h])) { z.cw += S.cw[h]; z.cwN++; } }
    const k = hh.length || 1; return { ...z, E: (z.E * hs) / 1000, Ec: (z.Ec * hs) / 1000, Ef: (z.Ef * hs) / 1000, W: (z.W * hs) / 1000, fr: z.fr * hs, pa: z.pa * hs, me: z.me * hs, H: hh.length * hs, nAvg: z.nS / k, db: z.db / k, to: z.toN ? z.to / z.toN : NaN, cw: z.cwN ? z.cw / z.cwN : NaN }; };
  const A = agg(hrs), hm0 = G('hourModel')(o, L, WX.T[hrs[0]], WX.Twb[hrs[0]], P), fc = isFinite(hm0.Tout), ac = hm0.kind === 'ac';
  const pc = (v) => `${fmt((v / (A.H || 1)) * 100)} %`, mwh = (v) => (v >= 100 ? `${fmt(v)} MWh` : `${fmt(v, 1)} MWh`);
  const t = { hall: L === P.loops[0] ? 'CDUs (liquid)' : 'Fan walls (air)', load: `${fmt(L.Q / 1000, 1)} MW at usual load`, hx: `free cooling ${fmt(A.fr + A.pa)} h`,
    ch: [A.pa + A.me > 0 ? `avg ${fmt(A.nAvg, 1)}, max ${fmt(A.nMax)} units` : 'off all period', `${mwh(A.Ec)} compressors`, `in use ${fmt(A.pa + A.me)} h`],
    rj: [A.W > 0.5 ? `${fmt(A.W)} m³ water` : 'dry (no water)', `${mwh(A.Ef)} fans`],
    ret: `${fmt(L.Tr, 1)} °C`, sup: `${fmt(L.Ts, 1)} °C`, ecw: isFinite(A.cw) ? `avg ${fmt(A.cw, 1)} °C to plant` : '', tout: isFinite(A.to) ? `avg ${fmt(A.to, 1)} °C from outdoors` : '', tc: '' };
  // sub-periods for the bar chart: months of the year, days of the month, hours of the day
  const groups = []; const key = (h) => (lvl === 'y' ? WX.mon[h] : lvl === 'm' ? dayOf(h) : h);
  hrs.forEach((h) => { const k = key(h); let g = groups[groups.length - 1]; if (!g || g.k !== k) groups.push((g = { k, h0: h, hh: [] })); g.hh.push(h); });
  const bars = groups.map((g) => ({ ...g, a: agg(g.hh) })), eMax = Math.max(...bars.map((b) => b.a.E), 1e-9);
  const lab = (b, i) => (lvl === 'y' ? MON[b.k] : lvl === 'm' ? String(i + 1) : String(i).padStart(2, '0'));
  const W = 960, H = 180, m = { l: 46, r: 10, t: 22, b: 26 }, bw = (W - m.l - m.r) / bars.length;
  const unit = lvl === 'd' ? 'kWh' : 'MWh', sc = lvl === 'd' ? 1000 : 1;
  const yTop = eMax * sc, yStep = (() => { const p = 10 ** Math.floor(Math.log10(yTop / 4)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => yTop / v <= 4.5); })();
  const Y = (v) => H - m.b - (v / (Math.ceil(yTop / yStep) * yStep)) * (H - m.t - m.b);
  return (<>
    <div className="lv-sum">
      <span><i className="lv-k-free" />Free cooling <b>{fmt(A.fr)} h</b> {pc(A.fr)}</span>
      <span><i className="lv-k-part" />Partial <b>{fmt(A.pa)} h</b> {pc(A.pa)}</span>
      <span><i className="lv-k-mech" />Chillers only <b>{fmt(A.me)} h</b> {pc(A.me)}</span>
      <span>Electricity <b>{mwh(A.E)}</b></span><span>Water <b>{fmt(A.W)} m³</b></span>
      <span>Ambient <b>avg {fmt(A.db, 1)} °C</b>, max {fmt(A.dbMax, 1)} °C</span>
    </div>
    <PlantSvg id={id} ac={ac} fc={fc} hxOn={A.fr + A.pa > 0} chOn={A.pa + A.me > 0} still t={t} />
    <div className="rx-scroll"><svg className="lv-svg lv-bars" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Electricity by ${lvl === 'y' ? 'month' : lvl === 'm' ? 'day' : 'hour'}, coloured by operating mode`}>
      {[...Array(Math.ceil(yTop / yStep) + 1).keys()].map((i) => <g key={i}><line className="rx-grid" x1={m.l} x2={W - m.r} y1={Y(i * yStep)} y2={Y(i * yStep)} /><text className="rx-ax" x={m.l - 6} y={Y(i * yStep) + 4} textAnchor="end">{fmt(i * yStep, yStep < 1 ? 1 : 0)}</text></g>)}
      <text className="rx-ax" x={m.l - 6} y={11} textAnchor="end">{unit}</text>
      {bars.map((b, i) => { const x = m.l + i * bw + bw * 0.15, w = bw * 0.7, tot = b.a.fr + b.a.pa + b.a.me || 1, y0 = Y(b.a.E * sc), hh = H - m.b - y0;
        const seg = [['free', b.a.fr], ['part', b.a.pa], ['mech', b.a.me]]; let yy = y0;
        return (<g key={b.k} className="lv-bar" onClick={() => drill(b.h0)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') drill(b.h0); }}>
          <title>{`${lvl === 'y' ? MONL[b.k] : lvl === 'm' ? hourTxt(WX, b.h0).split(',')[0] : hourTxt(WX, b.h0)}: ${fmt(b.a.E * sc, lvl === 'd' ? 0 : 1)} ${unit} · free ${fmt(b.a.fr)} h, partial ${fmt(b.a.pa)} h, chillers ${fmt(b.a.me)} h`}</title>
          <rect className="lv-hit" x={m.l + i * bw} y={m.t} width={bw} height={H - m.t - m.b} />
          {seg.map(([k, v]) => { const sh = (hh * v) / tot; const el = sh > 0 ? <rect key={k} x={x} y={yy} width={w} height={sh} fill={`var(--lv-${k})`} /> : null; yy += sh; return el; })}
          {(lvl !== 'm' || i % 2 === 0) && <text className="rx-ax" x={x + w / 2} y={H - m.b + 15} textAnchor="middle">{lab(b, i)}</text>}
        </g>); })}
    </svg></div>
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
