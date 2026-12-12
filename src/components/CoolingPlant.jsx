// Cooling Plant Selector as a React island (Astro proof). The calculation is the existing model
// (shared/js/cooling-model.js, loaded as a plain script), called unchanged; this file is only the interface.
import { useEffect, useMemo, useRef, useState } from 'react';

// globals from the plain model scripts (const declarations are not on window, so read them by name)
const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const clamp = (v, a, b) => Math.min(b, Math.max(a, Number(v) || 0));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const WL = { plenty: 'If TSE is available', limited: 'If TSE is limited', none: 'If there is no water' };
const HR = { acc: 'Air-cooled condensers', accfc: 'Dry coolers', acad: 'Condensers + wetted pads', adia: 'Adiabatic coolers', wcc: 'Cooling towers', hyb: 'Dry coolers + towers', wcdc: 'Dry coolers' };
const DRV = { wcc: 'wb', hyb: 'wb' };   // outdoor temperature that drives free cooling (others: dry-bulb)
const hourTxt = (wx, h) => { const m = wx.mon[h]; let d0 = 0; for (let i = 0; i < m; i++) d0 += MD[i]; return `${Math.floor(h / 24) - d0 + 1} ${MON[m]}, ${String(h % 24).padStart(2, '0')}:00`; };

function runModel(wx, inp) {
  const BASIS = G('BASIS'), RATES = G('RATES'), WEIGHTS = G('WEIGHTS'), GRID_EF = G('GRID_EF') || {};
  const Qd = clamp(inp.it, 0.1, 1000) * 1000, lf = clamp(inp.lf, 10, 100) / 100, lcp = clamp(inp.lcp, 0, 100) / 100, acp = Math.max(1 - lcp, clamp(inp.acp, 0, 100) / 100);
  const lcs = Number(inp.lcs), acs = Number(inp.acs);
  const loops = [
    { name: 'LC', Ts: lcs, Tr: Math.max(Number(inp.lcr), lcs + 1), Qs: Qd * lcp, Qd: Qd * (1 - acp), Q: Qd * lcp * lf },
    { name: 'Air', Ts: acs, Tr: Math.max(Number(inp.acr), acs + 1), Qs: Qd * acp, Qd: Qd * acp, Q: Qd * (1 - lcp) * lf }];
  const rates = {}; RATES.forEach((r) => (rates[r.id] = { lo: r.lo, hi: r.hi }));
  const id = inp.city;
  const p = { ...BASIS, Qd, lf, lcp, acp, loops, water: 'plenty', ef: GRID_EF[id] ?? 0.45, wkwh: G('waterKwh')(id), wco2: G('waterCo2')?.(id) ?? null,
    ups: 0.96, dloss: 0.02, tE: 0.1, tW: 2.5, tD: 0, red: 0.25, rates, dbIn: NaN, wbIn: NaN, ...Object.fromEntries(WEIGHTS.map((w) => [w.id, w.v])) };
  p.cases = G('designCases')(wx, wx.station && wx.station.ashrae, NaN, NaN); p.dbA = p.cases.A.db; p.dbD = p.cases.A.db; p.wbD = p.cases.B.wb;
  const des = G('designCheck')(p), res = G('simulate')(wx, p, des), rank = G('score')(res, p, des);
  const scen = {};
  ['plenty', 'limited', 'none'].forEach((w) => { const c = Object.fromEntries(Object.entries(res).map(([k, v]) => [k, { ...v }])); scen[w] = G('score')(c, { ...p, water: w }, des)[0] || null; });
  return { p, des, res, rank, scen };
}

function Num({ label, unit, value, onChange, step = 1, min, max }) {
  return (
    <div className="fld"><label>{label}</label>
      <span className="ubox"><input type="number" value={value} step={step} min={min} max={max} onChange={(e) => onChange(e.target.value)} />{unit && <span className="u">{unit}</span>}</span>
    </div>);
}

export default function CoolingPlant() {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(!!G('simulate')); }, []);
  const [inp, setInp] = useState({ city: 'dubai', it: 20, lcp: 80, acp: 20, lcs: 30, lcr: 40, acs: 20, acr: 30, lf: 80 });
  const set = (k) => (v) => setInp((s) => ({ ...s, [k]: v }));
  const [wx, setWx] = useState(null);
  useEffect(() => {
    if (!ready) return; let live = true; setWx(null);
    const c = G('CITIES').find((x) => x.id === inp.city);
    G('stationYear')(c).catch(() => G('synthYear')(c)).then((w) => { if (live) setWx(w); });
    return () => { live = false; };
  }, [ready, inp.city]);
  const m = useMemo(() => (wx ? runModel(wx, inp) : null), [wx, inp.it, inp.lcp, inp.acp, inp.lcs, inp.lcr, inp.acs, inp.acr, inp.lf]);
  // a link can open one system: #system=hyb&tab=op
  const hp = typeof location !== 'undefined' ? new URLSearchParams(location.hash.slice(1)) : new URLSearchParams();
  const [pick, setPick] = useState(hp.get('system'));
  const [showAll, setShowAll] = useState(false);
  const top = useRef(null);
  const open = (id) => { setPick(id); top.current?.scrollIntoView({ block: 'start' }); };

  return (
    <div className="tool">
      <aside>
        <div className="colhead"><b>Inputs</b></div>
        <div className="panel">
          <div className="sec">Site</div>
          <div className="fld"><label>City</label>
            <select value={inp.city} onChange={(e) => set('city')(e.target.value)}>{(ready ? G('CITIES') : []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="sec">Data hall</div>
          <Num label="Cooling (IT) load" unit="MW" value={inp.it} step={0.5} min={0.1} onChange={set('it')} />
          <div className="row"><Num label="Liquid loop" unit="% of IT" value={inp.lcp} step={5} onChange={set('lcp')} /><Num label="Air loop" unit="% of IT" value={inp.acp} step={5} onChange={set('acp')} /></div>
          <div className="sec">Liquid cooling loop</div>
          <div className="row"><Num label="Supply" unit="°C" value={inp.lcs} onChange={set('lcs')} /><Num label="Return" unit="°C" value={inp.lcr} onChange={set('lcr')} /></div>
          <div className="sec">Air cooling loop</div>
          <div className="row"><Num label="Supply" unit="°C" value={inp.acs} onChange={set('acs')} /><Num label="Return" unit="°C" value={inp.acr} onChange={set('acr')} /></div>
          <div className="sec">Operation</div>
          <Num label="Usual operating load" unit="%" value={inp.lf} step={5} onChange={set('lf')} />
          <div className="hint">Annual results at this load; peaks always at 100%.</div>
        </div>
      </aside>
      <section ref={top}>
        <div className="colhead"><b>Results</b></div>
        {!m ? <div className="panel empty">Loading the weather year…</div>
          : pick && m.res[pick] ? <Details m={m} wx={wx} id={pick} tab0={hp.get('tab')} back={() => { setPick(null); history.replaceState(null, '', location.pathname); }} />
          : <Overview m={m} wx={wx} showAll={showAll} setShowAll={setShowAll} open={open} />}
      </section>
    </div>);
}

function Overview({ m, wx, showAll, setShowAll, open }) {
  const { p, res, rank, scen } = m, C = p.cases, yMax = Math.max(...wx.T), yMin = Math.min(...wx.T);
  const recIds = [...new Set(Object.keys(WL).map((w) => scen[w]).filter(Boolean))];
  const order = [...recIds, ...rank.filter((i) => !recIds.includes(i)), ...G('OPTIONS').map((o) => o.id).filter((i) => !rank.includes(i) && !recIds.includes(i))];
  const shown = showAll ? order : order.slice(0, recIds.length || order.length);
  const key = [['Electricity', (r) => r.E, (r) => fmt(r.E / 1000, 1), 'GWh/yr'], ['Peak power', (r) => r.peak, (r) => fmt(r.peak / 1000, 1), 'MW'],
    ['Water', (r) => r.W, (r) => (r.W < 1 ? '0' : fmt(r.W / 1000)), 'k m³/yr'], ['Peak day water', (r) => r.Wday, (r) => (r.Wday < 1 ? '0' : fmt(r.Wday)), 'm³/day'], ['CO₂', (r) => r.co2, (r) => fmt(r.co2 / 1000, 1), 'kt/yr']];
  const best = key.map(([, v]) => Math.min(...rank.map((i) => v(res[i]))));
  const download = () => {
    const out = ['Month,Day,Hour,DryBulb_C,WetBulb_C']; wx.T.forEach((t, h) => { const mo = wx.mon[h]; let d0 = 0; for (let i = 0; i < mo; i++) d0 += MD[i]; out.push(`${mo + 1},${Math.floor(h / 24) - d0 + 1},${h % 24},${t.toFixed(1)},${wx.Twb[h].toFixed(1)}`); });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out.join('\r\n')], { type: 'text/csv' })); a.download = `weather-year-${String(wx.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`; a.click();
  };
  return (<>
    <div className="spec">
      <div><b>Peak</b><span className="v">{fmt(C.A.db, 1)} °C db / {fmt(C.B.wb, 1)} °C wb</span><small>ASHRAE extreme, or a hotter hour up to {fmt(yMax, 1)} °C</small></div>
      <div><b>Annual</b><span className="v">8,760 h, {fmt(yMin, 1)} to {fmt(yMax, 1)} °C</span><small>at {fmt(p.lf * 100)}% usual load</small></div>
      <div className="act"><button className="btn ghost" onClick={download}>Download weather (CSV)</button></div>
    </div>
    <div className="cards">
      {shown.map((id) => { const r = res[id], rw = Object.keys(WL).filter((w) => scen[w] === id), warn = r.warns.length ? `High-lift chillers required: condenser water up to ${fmt(r.cwMax, 1)} °C` : '';
        return (
          <article key={id} className={`card${rw.length ? ' rec' : ''}${r.excluded ? ' off' : ''}`}>
            <div className={`band${r.excluded ? ' x' : ''}`}>{r.excluded ? r.excluded : rw.length ? rw.map((w) => <span key={w}><i>Recommended ·</i> {WL[w]}</span>) : r.o.water ? <span>Uses water · needs TSE supply</span> : null}</div>
            <div className="body">
              <h3>{r.o.short}</h3>
              <dl className="kn">{key.map(([l, v, t, u], j) => <div key={l} className={!r.excluded && v(r) <= best[j] * (1 + 1e-6) + 1e-9 ? 'hi' : ''}><dt>{l}</dt><dd>{t(r)}<small>{u}</small></dd></div>)}</dl>
              {warn && <div className="note">{warn}</div>}
              <button className="btn" onClick={() => open(id)}>Details</button>
            </div>
          </article>); })}
    </div>
    {order.length > recIds.length && <button className="btn ghost more" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide the other systems' : `Show the other ${order.length - recIds.length} systems`}</button>}
  </>);
}

function Details({ m, wx, id, back, tab0 }) {
  const [tab, setTab] = useState(['ov', 'op', 'eq', 'ec'].includes(tab0) ? tab0 : 'ov');
  useEffect(() => { history.replaceState(null, '', `#system=${id}&tab=${tab}`); }, [id, tab]);
  const r = m.res[id], rw = Object.keys(WL).filter((w) => m.scen[w] === id);
  const tabs = [['ov', 'Overview'], ['op', 'Operation'], ['eq', 'Equipment'], ['ec', 'Energy & cost']];
  return (
    <div className="det">
      <button className="lnk" onClick={back}>Back to all systems</button>
      <h2>{r.o.name}</h2>
      <div className="cap">{rw.length ? `Recommended ${rw.map((w) => WL[w].replace(/^If/, 'if')).join(' and ')}` : r.excluded || ''}</div>
      <div className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'ov' && <>
        <div className="kpis">{[[`${fmt(r.E / 1000, 1)} GWh/yr`, 'Electricity'], [`${fmt(r.peak / 1000, 2)} MW`, 'Peak power'], [r.W < 1 ? '0' : `${fmt(r.W / 1000)} k m³/yr`, 'Water'], [r.Wday < 1 ? '0' : `${fmt(r.Wday)} m³/day`, 'Peak day water'], [r.pue.toFixed(3), 'Annual PUE']].map(([v, l]) => <div className="kpi" key={l}><div className="v">{v}</div><div className="l">{l}</div></div>)}</div>
        <Live m={m} wx={wx} id={id} />
      </>}
      {tab === 'op' && <Operation m={m} wx={wx} id={id} />}
      {tab === 'eq' && <Equipment m={m} wx={wx} id={id} />}
      {tab === 'ec' && <Energy r={r} />}
    </div>);
}

// ---------- live schematic: one hour of the year, animated ----------
function Live({ m, wx, id }) {
  const o = G('OPTIONS').find((x) => x.id === id), r = m.res[id];
  const act = m.p.loops.map((L, i) => i).filter((i) => m.p.loops[i].Q > 0);
  const [li, setLi] = useState(act[0] ?? 0);
  const peakH = r.pk && r.pk.src === 'year' ? r.pk.h : wx.T.indexOf(Math.max(...wx.T));
  const [h, setH] = useState(peakH);
  const [play, setPlay] = useState(false);
  useEffect(() => { if (!play) return; const t = setInterval(() => setH((x) => (x + 1) % wx.T.length), 140); return () => clearInterval(t); }, [play, wx]);
  const L = m.p.loops[li], db = wx.T[h], wb = wx.Twb[h];
  const hm = G('hourModel')(o, L, db, wb, m.p), a = hm.calc(L.Q);
  const ff = hm.ff, mode = ff >= 1 ? 'free' : ff > 0 ? 'part' : 'mech', fc = isFinite(hm.Tout);
  const hxOn = fc && ff > 0, chOn = ff < 1, ac = hm.kind === 'ac';
  const tMid = ff >= 1 ? L.Ts : ff > 0 ? Math.min(L.Tr, hm.Tout) : L.Tr;   // water leaving the free-cooling exchanger
  const cls = (on, col) => ({ className: `pipe${on ? ' flow' : ' off-pipe'}`, stroke: col });
  const wetNow = hm.wet > 0;
  return (
    <div className="live">
      <div className="live-head">
        <span className={`mode ${mode}`}>{mode === 'free' ? 'Free cooling' : mode === 'part' ? 'Partial free cooling' : 'Chillers only'}</span>
        <span className="t">{hourTxt(wx, h)} · {fmt(db, 1)} °C db / {fmt(wb, 1)} °C wb</span>
        <span className="sp">
          {act.length > 1 && <span className="seg">{act.map((i) => <button key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air loop' : 'Liquid loop'}</button>)}</span>}
          <span className="seg"><button aria-pressed={false} onClick={() => setH(peakH)}>Peak hour</button><button aria-pressed={false} onClick={() => setH(wx.T.indexOf(Math.min(...wx.T)))}>Coldest hour</button></span>
        </span>
      </div>
      <svg viewBox="0 0 960 330" role="img" aria-label="Live schematic of the plant at the selected hour">
        <line x1="236" y1="16" x2="236" y2="314" stroke="var(--line)" strokeWidth="2" /><line x1="716" y1="16" x2="716" y2="314" stroke="var(--line)" strokeWidth="2" />
        <text className="zone" x="20" y="32">DATA HALL</text><text className="zone" x="252" y="32">PLANT</text><text className="zone" x="732" y="32">OUTDOORS</text>
        {/* loop: return (warm) from the hall through the free-cooling exchanger and the chiller, supply (cold) back */}
        <path d="M200 130 H310" {...cls(true, 'var(--warm)')} />
        <path d="M370 130 H450" {...cls(true, hxOn ? 'var(--warm)' : 'var(--warm)')} />
        <path d="M590 130 H630 V230 H200" {...cls(true, 'var(--cold)')} />
        {/* heat rejection side */}
        {!ac && <><path d="M590 175 H660 V80 H760" {...cls(chOn, 'var(--cw)')} /><path d="M760 270 H660 V200 H590" {...cls(chOn, 'var(--cwc)')} /></>}
        {fc && <path d="M340 190 V286 H760" {...cls(hxOn, 'var(--cwc)')} />}
        {ac && <path d="M590 160 H760" {...cls(chOn, 'var(--free)')} />}
        {/* equipment */}
        <rect className="eqbox" x="30" y="100" width="170" height="160" /><text className="lbl" x="44" y="124">{li ? 'Fan walls (air)' : 'CDUs (liquid)'}</text>
        <text className="sub" x="44" y="142">{fmt(L.Q / 1000, 1)} MW at usual load</text>
        {fc && <><rect className={`eqbox${hxOn ? '' : ' idle'}`} x="310" y="100" width="60" height="90" /><text className="lbl" x="314" y="94">Plate HX</text>
          <text className="sub" x="300" y="210">{hxOn ? 'free cooling' : 'bypassed'}</text></>}
        <rect className={`eqbox${chOn ? '' : ' idle'}`} x="450" y="100" width="140" height="110" /><text className="lbl" x="462" y="122">{ac ? 'Air-cooled chillers' : 'Water-cooled chillers'}</text>
        <text className="sub" x="462" y="142">{chOn ? `${a.nOn} of ${hm.N} running` : 'off'}</text>
        <text className="sub" x="462" y="160">{chOn && a.cop ? `COP ${fmt(a.Qch / a.Pc, 1)} · lift ${fmt(hm.Tc - (L.Ts - 2), 0)} K` : ''}</text>
        <text className="sub" x="462" y="178">{chOn ? `${fmt(a.Pc / 1000, 2)} MW compressors` : ''}</text>
        <rect className="eqbox" x="760" y="60" width="170" height="236" /><text className="lbl" x="772" y="84">{HR[id] || 'Heat rejection'}</text>
        <text className="sub" x="772" y="102">{wetNow ? 'wet (water in use)' : 'dry'}</text>
        <text className="sub" x="772" y="120">{fmt(a.Pf / 1000, 2)} MW fans</text>
        {/* temperatures on the pipes */}
        <text className="tmp" x="214" y="122" fill="var(--warm)">{fmt(L.Tr, 1)} °C</text>
        {fc && <text className="tmp" x="380" y="122" fill="var(--warm)">{fmt(tMid, 1)} °C</text>}
        <text className="tmp" x="214" y="252" fill="var(--cold)">{fmt(L.Ts, 1)} °C</text>
        {!ac && hm.ecw != null && <text className="tmp" x="772" y="262" fill="var(--cwc)">{fmt(hm.ecw, 1)} °C to plant</text>}
        {fc && <text className="tmp" x="420" y="280" fill="var(--cwc)">{fmt(hm.Tout, 1)} °C from outdoors</text>}
        {ac && <text className="tmp" x="772" y="150" fill="var(--free)">condensing {fmt(hm.Tc, 1)} °C</text>}
      </svg>
      <div className="slider">
        <button className="btn" onClick={() => setPlay(!play)}>{play ? 'Pause' : 'Play the year'}</button>
        <input type="range" min="0" max={wx.T.length - 1} value={h} onChange={(e) => { setPlay(false); setH(+e.target.value); }} aria-label="Hour of the year" />
      </div>
    </div>);
}

// ---------- operation: hourly heat map and hours ----------
function Operation({ m, wx, id }) {
  const o = G('OPTIONS').find((x) => x.id === id), r = m.res[id];
  const act = m.p.loops.map((L, i) => i).filter((i) => m.p.loops[i].Q > 0);
  const [li, setLi] = useState(act[0] ?? 0);
  const cv = useRef(null);
  const ffs = useMemo(() => { const L = m.p.loops[li]; return wx.T.map((t, h) => G('hourModel')(o, L, t, wx.Twb[h], m.p).ff); }, [m, wx, li, id]);
  useEffect(() => {
    const c = cv.current; if (!c) return; const x = c.getContext('2d'), cs = getComputedStyle(document.documentElement);
    const col = { free: cs.getPropertyValue('--free'), part: cs.getPropertyValue('--part'), mech: cs.getPropertyValue('--mech') };
    ffs.forEach((f, h) => { x.fillStyle = f >= 1 ? col.free : f > 0 ? col.part : col.mech; x.fillRect(Math.floor(h / 24) * 2, (h % 24) * 6, 2, 6); });
  }, [ffs]);
  const drv = DRV[id] === 'wb' ? 'wet-bulb' : 'dry-bulb', k = DRV[id] === 'wb' ? 'Wb' : 'Db';
  return (<>
    {act.length > 1 && <span className="seg">{act.map((i) => <button key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air loop' : 'Liquid loop'}</button>)}</span>}
    <div className="legend"><span><i style={{ background: 'var(--free)' }} />Free cooling</span><span><i style={{ background: 'var(--part)' }} />Partial</span><span><i style={{ background: 'var(--mech)' }} />Chillers only</span></div>
    <canvas ref={cv} className="heat" width="730" height="144" aria-label="Operating mode for every hour of the year" />
    <div className="cap">Every hour of the year: days left to right (January to December), hours of the day top (00:00) to bottom (23:00).</div>
    <table style={{ marginTop: 14 }}><thead><tr><th>Loop</th><th className="n">Free cooling</th><th className="n">Partial</th><th className="n">Chillers only</th><th className="n">Chiller run</th></tr></thead>
      <tbody>{act.map((i) => { const t = r.thr[i], on = r.part[i] + r.mech[i]; return (
        <tr key={i}><td>{i ? 'Air' : 'Liquid'}<small>{m.p.loops[i].Ts}/{m.p.loops[i].Tr} °C</small></td>
          <td className="n">{fmt(r.free[i])}{r.free[i] > 0 && t['f' + k] != null && <small>up to {fmt(t['f' + k], 1)} °C {drv}</small>}</td>
          <td className="n">{fmt(r.part[i])}</td>
          <td className="n">{fmt(r.mech[i])}{r.mech[i] > 0 && t['m' + k] != null && r.free[i] + r.part[i] > 0 && <small>from {fmt(t['m' + k], 1)} °C {drv}</small>}</td>
          <td className="n">{fmt(r.chU[i])}{on > 0 && <small>average {fmt(r.chU[i] / on, 1)} units on</small>}</td></tr>); })}</tbody></table>
    <div className="cap">Hours per year at the usual operating load; chiller run in unit-hours per year.</div>
  </>);
}

function Equipment({ m, wx, id }) {
  const r = m.res[id], d = m.des[id], pp = (r.pk && r.pk.parts) || [0, 0, 0, 0];
  const when = r.pk.src === 'year' ? `${hourTxt(wx, r.pk.h)}, hottest hour of the weather year` : `Design case ${r.pk.src}`;
  return (<>
    <table><thead><tr><th>Loop</th><th>Equipment</th><th className="n">Installed</th></tr></thead><tbody>
      {d.units.map((u) => { const i = u.loop === 'Air' ? 1 : 0; return <tr key={u.loop}><td>{i ? 'Air' : 'Liquid'}</td><td>{u.kind === 'ac' ? 'Air-cooled' : 'Water-cooled'} chillers</td><td className="n">{u.N} duty + 1 standby × {fmt(u.unit)} kW<small>{fmt(r.chMax[i])} running at peak</small></td></tr>; })}
      {!['acc', 'acad'].includes(id) && m.p.loops.map((L, i) => { const q = m.p.des?.[id]?.[L.name]; return q ? <tr key={'h' + i}><td>{i ? 'Air' : 'Liquid'}</td><td>{HR[id]}</td><td className="n">{fmt(q.Qr / 1000, 1)} MW<small>heat rejected at design</small></td></tr> : null; })}
    </tbody></table>
    <h3 style={{ fontSize: 14, margin: '18px 0 4px' }}>Peak hour</h3>
    <div className="cap" style={{ marginBottom: 6 }}>{when}: {fmt(r.pk.db, 1)} °C dry-bulb, {fmt(r.pk.wb, 1)} °C wet-bulb, 100% IT load</div>
    <table><tbody>{[['Chiller compressors', pp[0]], ['Heat-rejection fans', pp[1]], ['Pumps', pp[2]], ['CDU pumps + fan walls', pp[3]]].map(([l, v]) => <tr key={l}><td>{l}</td><td className="n">{fmt(v / 1000, 2)} MW</td></tr>)}
      <tr><td><b>Total</b></td><td className="n"><b>{fmt(pp.reduce((a, b) => a + b, 0) / 1000, 2)} MW</b></td></tr></tbody></table>
  </>);
}

function Energy({ r }) {
  const rows = [['Chiller compressors', `${fmt(r.Ec)} MWh/yr`], ['Heat-rejection fans', `${fmt(r.Ef)} MWh/yr`], ['Pumps', `${fmt(r.Ep)} MWh/yr`], ['CDU pumps + fan walls', `${fmt(r.Et)} MWh/yr`],
    ['Annual PUE / MLC', `${r.pue.toFixed(3)} / ${r.mlc.toFixed(3)}`], ['Water', `${fmt(r.W)} m³/yr`], ['CO₂: electricity / water / refrigerant', `${fmt(r.co2E)} / ${fmt(r.co2W)} / ${fmt(r.co2R)} t/yr`],
    ['Initial cost (estimate)', `${fmt(r.capLo / 1e6, 1)}–${fmt(r.capHi / 1e6, 1)} M$`], ['Running cost', `${fmt(r.run / 1e6, 2)} M$/yr`], ['Facility peak (grid)', `${fmt(r.facPeak / 1000, 1)} MW`]];
  return <table><tbody>{rows.map(([l, v]) => <tr key={l}><td>{l}</td><td className="n">{v}</td></tr>)}</tbody></table>;
}
