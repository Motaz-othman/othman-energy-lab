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
  ['PUE', 'annual', (r) => r.pue, (r) => r.pue.toFixed(3)]];

function Overview({ st, all, setAll, open, pick }) {
  const { P, RES, RANK, SCEN, WX } = st, WL = WLf();
  const [sort, setSort] = useState(null);
  const recIds = [...new Set(Object.keys(WL).map((w) => SCEN[w]).filter(Boolean))];
  const order = [...recIds, ...G('order')().filter((i) => !recIds.includes(i))];
  const num = Object.fromEntries(order.map((id, i) => [id, i + 1]));
  const nRec = recIds.length || order.length;
  let rows = all ? order : order.slice(0, nRec);
  if (sort) rows = [...rows].sort((a, b) => (COLS[sort[0]][2](RES[a]) - COLS[sort[0]][2](RES[b])) * sort[1]);
  const best = COLS.map((c) => (RANK.length ? Math.min(...RANK.map((i) => c[2](RES[i]))) : null));
  const eMax = Math.max(...order.map((id) => RES[id].E));
  const tot = P.lcp + P.acp, pc = (v) => fmt(v * 100), mlc = G('mlcLim')?.();
  const notesOf = (id) => { const r = RES[id], d = st.DES[id];
    return [r.warns.length ? `High-lift chillers: condenser water up to ${fmt(r.cwMax, 1)} °C` : d.warns.length ? `Condenser water above ${P.wcMax} °C at design` : mlc != null && r.mlc > mlc ? 'Exceeds ASHRAE 90.4 MLC' : '',
      r.dryH > 0 && !r.excluded ? `Held to the TSE allocation: less water for ${fmt(r.dryH)} h/yr` : '',
      r.shortH > 0 && !r.excluded ? `Chillers short when dry: ${fmt(r.shortH)} h/yr` : ''].filter(Boolean); };
  const sortBy = (j) => setSort(sort && sort[0] === j ? (sort[1] === 1 ? [j, -1] : null) : [j, 1]);
  return (<>
    {WX.synthetic && <div className="rx-note">Approximate weather generated from monthly normals (station data could not load). Upload an EPW file for design-grade results.</div>}
    {!RANK.length && <div className="rx-note"><b>No system meets every constraint.</b> Try allowing water, raising the loop supply temperatures, or checking the design conditions and chiller limits.</div>}
    {tot > 1.0001 && <p className="rx-line"><b>Equipment sized for {pc(tot)}% of IT load</b> (liquid {pc(P.lcp)}%, air {pc(P.acp)}%) for flexibility. Results use the real heat, 100%: peak at liquid {pc(1 - P.acp)}% / air {pc(P.acp)}%, annual at liquid {pc(P.lcp)}% / air {pc(1 - P.lcp)}%.</p>}
    {tot <= 1.0001 && P.acp > P.acpIn + 1e-6 && <p className="rx-line">Air loop raised to {pc(P.acp)}% so the two loops cover 100% of the IT load.</p>}
    <div className="rx-res">
      <div className="rx-schedbox" id="rx-sched">
        <div className="rx-scroll">
          <table className="rx-sched">
            <thead><tr>
              <th className="rx-no">#</th><th>System</th>
              {COLS.map((c, j) => <th key={c[0]} className="rx-n" aria-sort={sort && sort[0] === j ? (sort[1] === 1 ? 'ascending' : 'descending') : 'none'}>
                <button type="button" onClick={() => sortBy(j)}>{c[0]}<small>{c[1]}</small><span className="rx-ar">{sort && sort[0] === j ? (sort[1] === 1 ? '▲' : '▼') : ''}</span></button></th>)}
              <th aria-label="Details"></th>
            </tr></thead>
            <tbody>{rows.map((id) => { const r = RES[id], rw = Object.keys(WL).filter((w) => SCEN[w] === id), notes = notesOf(id), on = pick === id;
              return (
                <tr key={id} className={`${rw.length ? 'rx-recr' : ''}${r.excluded ? ' rx-offr' : ''}${on ? ' rx-sel' : ''}`} tabIndex={0} onClick={() => open(id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(id); } }}>
                  <td className="rx-no">{num[id]}</td>
                  <td className="rx-sys"><b>{r.o.short}</b>
                    <div className="rx-tags">{r.excluded ? <span className="rx-tag rx-tx">Not applicable: {r.excluded}</span>
                      : rw.length ? rw.map((w) => <span key={w} className="rx-tag">Recommended · {WL[w].replace(/^If /, 'if ').replace(/^Within/, 'within')}</span>)
                      : r.o.water ? <span className="rx-tag rx-tq">Needs TSE supply</span> : null}
                      {notes.map((n) => <span key={n} className="rx-tag rx-tw">{n}</span>)}</div></td>
                  {COLS.map((c, j) => { const hi = !r.excluded && best[j] != null && c[2](r) <= best[j] * (1 + 1e-6) + 1e-9;
                    return <td key={c[0]} className={`rx-n${hi ? ' rx-best' : ''}`}>{j === 0 && <span className="rx-barw"><i style={{ width: `${(r.E / eMax) * 100}%` }} /></span>}{c[3](r)}</td>; })}
                  <td className="rx-gocell"><span className="rx-go">{on ? 'Close' : 'Details'}</span></td>
                </tr>); })}
            </tbody>
          </table>
        </div>
        <div className="rx-schedfoot">
          {order.length > nRec && <button type="button" className="rx-lnk" onClick={() => setAll(!all)}>{all ? 'Show the recommended systems only' : `Show all ${order.length} systems`}</button>}
          <span>Best value in each column in <b className="rx-bestk">blue</b>. Click a column to sort, a row for its details.</span>
        </div>
      </div>
      <TradeOff st={st} ids={order} num={num} rec={recIds} pick={pick} open={open} />
    </div>
  </>);
}

// electricity against water for every applicable system; the line joins the systems no other beats on both
function TradeOff({ st, ids, num, rec, pick, open }) {
  const { RES } = st;
  const pts = ids.filter((id) => !RES[id].excluded).map((id) => ({ id, x: RES[id].E / 1000, y: RES[id].W / 1000 }));
  if (pts.length < 2) return null;
  const W = 380, H = 300, m = { l: 50, r: 16, t: 16, b: 44 };
  const step = (span) => { const p = 10 ** Math.floor(Math.log10((span || 1) / 5)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => span / v <= 5); };
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const sx = step(Math.max(...xs) - Math.min(...xs) || 1), x0 = Math.floor(Math.min(...xs) / sx) * sx, x1 = Math.ceil(Math.max(...xs) / sx) * sx || x0 + sx;
  const sy = step(Math.max(...ys) || 1), y1 = Math.ceil(Math.max(...ys) / sy) * sy || sy;
  const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r), Y = (v) => H - m.b - (v / y1) * (H - m.t - m.b);
  const tick = (a, b, s) => { const t = []; for (let v = a; v <= b + s / 1e6; v += s) t.push(+v.toFixed(6)); return t; };
  const pos = {}; pts.forEach((p) => { let px = X(p.x); const py = Y(p.y); while (Object.values(pos).some((q) => Math.abs(q[0] - px) < 21 && Math.abs(q[1] - py) < 21)) px += 22; pos[p.id] = [px, py]; });
  const front = []; let minY = Infinity; [...pts].sort((a, b) => a.x - b.x || a.y - b.y).forEach((p) => { if (p.y < minY - 1e-9) { front.push(p); minY = p.y; } });
  return (
    <figure className="rx-trade">
      <figcaption><b>Trade-off: electricity against water</b><span>Lower left is better. The line joins the systems that no other beats on both.</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Annual electricity against annual water for each system">
        {tick(x0, x1, sx).map((v) => <g key={'x' + v}><line className="rx-grid" x1={X(v)} x2={X(v)} y1={m.t} y2={H - m.b} /><text className="rx-ax" x={X(v)} y={H - m.b + 16} textAnchor="middle">{fmt(v, sx < 1 ? 1 : 0)}</text></g>)}
        {tick(0, y1, sy).map((v) => <g key={'y' + v}><line className="rx-grid" x1={m.l} x2={W - m.r} y1={Y(v)} y2={Y(v)} /><text className="rx-ax" x={m.l - 6} y={Y(v) + 4} textAnchor="end">{fmt(v, sy < 1 ? 1 : 0)}</text></g>)}
        <text className="rx-axt" x={(m.l + W - m.r) / 2} y={H - 6} textAnchor="middle">Electricity, GWh/yr</text>
        <text className="rx-axt" transform={`translate(13 ${(m.t + H - m.b) / 2}) rotate(-90)`} textAnchor="middle">Water, k m³/yr</text>
        {front.length > 1 && <polyline className="rx-front" points={front.map((p) => pos[p.id].join(',')).join(' ')} />}
        {pts.map((p) => <g key={p.id} className={`rx-pt${rec.includes(p.id) ? ' rx-ptr' : ''}${pick === p.id ? ' rx-pts' : ''}`} onClick={() => open(p.id)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') open(p.id); }}>
          <title>{`${num[p.id]}. ${RES[p.id].o.short}: ${fmt(p.x, 1)} GWh/yr, ${fmt(p.y)} k m³/yr`}</title>
          <rect x={pos[p.id][0] - 10} y={pos[p.id][1] - 10} width="20" height="20" /><text x={pos[p.id][0]} y={pos[p.id][1] + 4} textAnchor="middle">{num[p.id]}</text></g>)}
      </svg>
    </figure>);
}

function Details({ st, id, back }) {
  const [tab, setTab] = useState('ov');
  useEffect(() => setTab('ov'), [id]);
  const { RES, SCEN } = st, r = RES[id], WL = WLf(), rw = Object.keys(WL).filter((w) => SCEN[w] === id);
  const tabs = [['ov', 'Overview'], ['lv', 'Live hour'], ['op', 'Operation'], ['eq', 'Equipment'], ['ec', 'Energy & cost']];
  return (
    <div className="rx-panel rx-det" id="rx-det">
      <button type="button" className="rx-lnk" onClick={back}>Close details</button>
      <h2>{r.o.name}</h2>
      <div className="rx-cap">{r.excluded ? `Not applicable: ${r.excluded}` : rw.length ? `Recommended ${rw.map((w) => WL[w].replace(/^If/, 'if').replace(/^Within/, 'within')).join(' and ')}` : ''}</div>
      <div className="rx-tabs" role="tablist">{tabs.map(([k, l]) => <button type="button" key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'ov' && <OverviewTab st={st} id={id} />}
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
    <div className="rx-kpis">{[[`${fmt(r.E / 1000, 1)} GWh/yr`, 'Electricity'], [`${fmt(r.peak / 1000, 2)} MW`, 'Peak power'], [r.W < 1 ? '0' : `${fmt(r.W / 1000)} k m³/yr`, 'Water'], [r.Wday < 1 ? '0' : `${fmt(r.Wday)} m³/day`, 'Peak day water'], [`${fmt(r.co2 / 1000, 1)} kt/yr`, 'CO₂'], [r.pue.toFixed(3), 'Annual PUE']].map(([v, l]) => <div className="rx-kpi" key={l}><div className="rx-kv">{v}</div><div className="rx-kl">{l}</div></div>)}</div>
    <div className="rx-scroll"><div className="rx-schem" dangerouslySetInnerHTML={{ __html: svg }} /></div>
    <p className="rx-cap">How each system works: <a href="../../articles/cooling-towers-vs-adiabatic-vs-dry-coolers/index.html">Cooling towers vs adiabatic vs dry coolers</a>. At the usual operating load of {fmt(P.lf * 100)}%.</p>
  </>);
}

function LoopSeg({ act, li, setLi }) {
  return act.length > 1 ? <span className="lv-seg">{act.map((i) => <button type="button" key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air' : 'Liquid'}<span className="rx-wide"> loop</span></button>)}</span> : null;
}

// ---------- live hour: the plant at one hour of the year, animated ----------
function Live({ st, id }) {
  const { P, RES, WX } = st, o = G('OPTIONS').find((x) => x.id === id), r = RES[id], act = loopsOf(P);
  const peakH = r.pk && r.pk.src === 'year' && r.pk.h != null ? r.pk.h : WX.T.indexOf(Math.max(...WX.T)), coldH = WX.T.indexOf(Math.min(...WX.T));
  const [li, setLi] = useState(act[0] ?? 0), [h, setH] = useState(peakH), [play, setPlay] = useState(false);
  useEffect(() => { setH(peakH); setPlay(false); if (!act.includes(li)) setLi(act[0] ?? 0); }, [id, st.t]);
  useEffect(() => { if (!play) return; const t = setInterval(() => setH((x) => (x + 1) % WX.T.length), 140); return () => clearInterval(t); }, [play, WX]);
  const L = P.loops[li]; if (!L) return null;
  const db = WX.T[h], wb = WX.Twb[h], hm = G('hourModel')(o, L, db, wb, P), a = hm.calc(L.Q);
  const ff = hm.ff, md = ff >= 1 ? 'free' : ff > 0 ? 'part' : 'mech', fc = isFinite(hm.Tout), ac = hm.kind === 'ac', hxOn = fc && ff > 0, chOn = ff < 1;
  const tMid = ff >= 1 ? L.Ts : ff > 0 ? Math.min(L.Tr, hm.Tout) : L.Tr;
  const pipe = (on, col) => ({ className: `lv-pipe${on ? ' lv-flow' : ' lv-off'}`, stroke: col });
  return (
    <div className="lv">
      <div className="lv-head">
        <span className={`lv-mode lv-${md}`}>{md === 'free' ? 'Free cooling' : md === 'part' ? 'Partial free cooling' : 'Chillers only'}</span>
        <span className="lv-t">{hourTxt(WX, h)} · {fmt(db, 1)} °C db / {fmt(wb, 1)} °C wb</span>
        <span className="lv-sp"><LoopSeg act={act} li={li} setLi={setLi} />
          <span className="lv-seg"><button type="button" onClick={() => setH(peakH)}>Peak<span className="rx-wide"> hour</span></button><button type="button" onClick={() => setH(coldH)}>Coldest<span className="rx-wide"> hour</span></button></span></span>
      </div>
      <div className="rx-scroll"><svg className="lv-svg" viewBox="0 0 960 330" role="img" aria-label="The plant at the selected hour">
        <line x1="236" y1="16" x2="236" y2="314" className="lv-div" /><line x1="716" y1="16" x2="716" y2="314" className="lv-div" />
        <text className="lv-zone" x="20" y="32">DATA HALL</text><text className="lv-zone" x="252" y="32">PLANT</text><text className="lv-zone" x="732" y="32">OUTDOORS</text>
        <path d="M200 130 H310" {...pipe(true, 'var(--lv-warm)')} /><path d="M370 130 H450" {...pipe(true, 'var(--lv-warm)')} />
        <path d="M590 130 H630 V230 H200" {...pipe(true, 'var(--lv-cold)')} />
        {!ac && <><path d="M590 175 H660 V80 H760" {...pipe(chOn, 'var(--lv-cw)')} /><path d="M760 270 H660 V200 H590" {...pipe(chOn, 'var(--lv-cwc)')} /></>}
        {fc && <path d="M340 190 V286 H760" {...pipe(hxOn, 'var(--lv-cwc)')} />}
        {ac && <path d="M590 160 H760" {...pipe(chOn, 'var(--lv-ref)')} />}
        <rect className="lv-box" x="30" y="100" width="170" height="160" /><text className="lv-lbl" x="44" y="124">{li ? 'Fan walls (air)' : 'CDUs (liquid)'}</text>
        <text className="lv-sub" x="44" y="142">{fmt(L.Q / 1000, 1)} MW at usual load</text>
        {fc && <><rect className={`lv-box${hxOn ? '' : ' lv-idle'}`} x="310" y="100" width="60" height="90" /><text className="lv-lbl" x="312" y="94">Plate HX</text><text className="lv-sub" x="300" y="210">{hxOn ? 'free cooling' : 'bypassed'}</text></>}
        <rect className={`lv-box${chOn ? '' : ' lv-idle'}`} x="450" y="100" width="140" height="110" /><text className="lv-lbl" x="462" y="122">{ac ? 'Air-cooled chillers' : 'Water-cooled chillers'}</text>
        <text className="lv-sub" x="462" y="142">{chOn ? `${a.nOn} of ${hm.N} running` : 'off'}</text>
        <text className="lv-sub" x="462" y="160">{chOn && a.Pc > 0 ? `COP ${fmt(a.Qch / a.Pc, 1)} · lift ${fmt(hm.Tc - (L.Ts - 2), 0)} K` : ''}</text>
        <text className="lv-sub" x="462" y="178">{chOn ? `${fmt(a.Pc / 1000, 2)} MW compressors` : ''}</text>
        <rect className="lv-box" x="760" y="60" width="170" height="236" /><text className="lv-lbl" x="772" y="84">{HR[id] || 'Heat rejection'}</text>
        <text className="lv-sub" x="772" y="102">{hm.wet > 0 ? 'wet (water in use)' : 'dry'}</text><text className="lv-sub" x="772" y="120">{fmt(a.Pf / 1000, 2)} MW fans</text>
        <text className="lv-tmp" x="210" y="122" fill="var(--lv-warm)">{fmt(L.Tr, 1)} °C</text>
        {fc && <text className="lv-tmp" x="378" y="122" fill="var(--lv-warm)">{fmt(tMid, 1)} °C</text>}
        <text className="lv-tmp" x="210" y="252" fill="var(--lv-cold)">{fmt(L.Ts, 1)} °C</text>
        {!ac && hm.ecw != null && <text className="lv-tmp" x="772" y="262" fill="var(--lv-cwc)">{fmt(hm.ecw, 1)} °C to plant</text>}
        {fc && <text className="lv-tmp" x="420" y="280" fill="var(--lv-cwc)">{fmt(hm.Tout, 1)} °C from outdoors</text>}
        {ac && <text className="lv-tmp" x="772" y="150" fill="var(--lv-ref)">condensing {fmt(hm.Tc, 1)} °C</text>}
      </svg></div>
      <div className="lv-slider">
        <button type="button" className="lv-btn" onClick={() => setPlay(!play)}>{play ? 'Pause' : 'Play the year'}</button>
        <input type="range" min="0" max={WX.T.length - 1} value={h} onChange={(e) => { setPlay(false); setH(+e.target.value); }} aria-label="Hour of the year" />
      </div>
      <div className="lv-cap">One hour at a time, at the usual operating load. Use the slider, or play the year to watch the plant switch between free cooling and chillers.</div>
    </div>);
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
    ['Annual PUE', r.pue.toFixed(3)], ['Annual MLC', `${r.mlc.toFixed(3)}${m != null ? (r.mlc <= m ? ' (meets 90.4)' : ` (exceeds 90.4 max ${m.toFixed(2)})`) : ''}`],
    ['Water', G('wTxt')?.(r) ?? `${fmt(r.W)} m³/yr`], ['CO₂: electricity / water / refrigerant', `${fmt(r.co2E)} / ${fmt(r.co2W)} / ${fmt(r.co2R)} t/yr`]];
  const cost = [['Initial cost (estimate)', G('costTxt')?.(r)], ['Running cost', G('runTxt')?.(r)], ['Payback vs air-cooled', G('payback')?.(r)?.txt], ['Facility peak (grid)', `${fmt(r.facPeak / 1000, 1)} MW`]];
  return (
    <div className="rx-two">
      <div><div className="rx-sub"><b>Energy, water and carbon</b></div><table className="rx-t"><tbody>{rows.map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{v}</td></tr>)}</tbody></table></div>
      <div><div className="rx-sub"><b>Cost</b></div><table className="rx-t"><tbody>{cost.map(([l, v]) => <tr key={l}><td>{l}</td><td className="rx-n">{v}</td></tr>)}</tbody></table>
        <p className="rx-cap">Electricity {P.tE} $/kWh · water {P.tW} $/m³ · demand {P.tD} $/kW-month. Initial cost excludes building works, electrical and controls.</p></div>
    </div>);
}
