// React islands inside the Cooling Plant Selector: the live hour schematic (mode="live") and the hourly heat map (mode="heat").
// They read the tool's current state (P, RES, WX from app.js) and the model (hourModel, OPTIONS), and redraw when the
// tool opens a system (event "oel:system"), so they always show the same run as the cards.
import { useEffect, useMemo, useRef, useState } from 'react';
import './lv.css';

const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const HR = { acc: 'Air-cooled condensers', accfc: 'Dry coolers', acad: 'Condensers + wetted pads', adia: 'Adiabatic coolers', wcc: 'Cooling towers', hyb: 'Dry coolers + towers', wcdc: 'Dry coolers' };
const hourTxt = (wx, h) => { const sc = 8760 / wx.T.length, hr = Math.floor(h * sc), m = wx.mon[h]; let d0 = 0; for (let i = 0; i < m; i++) d0 += MD[i]; return `${Math.floor(hr / 24) - d0 + 1} ${MON[m]}, ${String(hr % 24).padStart(2, '0')}:00`; };

export default function LiveIsland({ mode }) {
  const [st, setSt] = useState(null);   // {id, P, RES, WX}
  useEffect(() => {
    const on = (e) => setSt({ id: e.detail.id, P: G('P'), RES: G('RES'), WX: G('WX') });
    window.addEventListener('oel:system', on); return () => window.removeEventListener('oel:system', on);
  }, []);
  if (!st || !st.RES || !st.RES[st.id]) return null;
  return mode === 'heat' ? <Heat {...st} /> : <Live {...st} />;
}

function loopsOf(P) { return P.loops.map((L, i) => i).filter((i) => P.loops[i].Q > 0); }

function Live({ id, P, RES, WX }) {
  const o = G('OPTIONS').find((x) => x.id === id), r = RES[id], act = loopsOf(P);
  const peakH = r.pk && r.pk.src === 'year' && r.pk.h != null ? r.pk.h : WX.T.indexOf(Math.max(...WX.T));
  const [li, setLi] = useState(act[0] ?? 0);
  const [h, setH] = useState(peakH);
  const [play, setPlay] = useState(false);
  useEffect(() => { setH(peakH); setPlay(false); if (!act.includes(li)) setLi(act[0] ?? 0); }, [id, RES]);
  useEffect(() => { if (!play) return; const t = setInterval(() => setH((x) => (x + 1) % WX.T.length), 140); return () => clearInterval(t); }, [play, WX]);
  const L = P.loops[li], db = WX.T[h], wb = WX.Twb[h];
  const hm = G('hourModel')(o, L, db, wb, P), a = hm.calc(L.Q);
  const ff = hm.ff, md = ff >= 1 ? 'free' : ff > 0 ? 'part' : 'mech', fc = isFinite(hm.Tout), ac = hm.kind === 'ac';
  const hxOn = fc && ff > 0, chOn = ff < 1;
  const tMid = ff >= 1 ? L.Ts : ff > 0 ? Math.min(L.Tr, hm.Tout) : L.Tr;
  const pipe = (on, col) => ({ className: `lv-pipe${on ? ' lv-flow' : ' lv-off'}`, stroke: col });
  return (
    <div className="lv">
      <div className="lv-head">
        <span className={`lv-mode lv-${md}`}>{md === 'free' ? 'Free cooling' : md === 'part' ? 'Partial free cooling' : 'Chillers only'}</span>
        <span className="lv-t">{hourTxt(WX, h)} · {fmt(db, 1)} °C db / {fmt(wb, 1)} °C wb</span>
        <span className="lv-sp">
          {act.length > 1 && <span className="lv-seg">{act.map((i) => <button type="button" key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air loop' : 'Liquid loop'}</button>)}</span>}
          <span className="lv-seg"><button type="button" onClick={() => setH(peakH)}>Peak hour</button><button type="button" onClick={() => setH(WX.T.indexOf(Math.min(...WX.T)))}>Coldest hour</button></span>
        </span>
      </div>
      <svg viewBox="0 0 960 330" role="img" aria-label="The plant at the selected hour">
        <line x1="236" y1="16" x2="236" y2="314" className="lv-div" /><line x1="716" y1="16" x2="716" y2="314" className="lv-div" />
        <text className="lv-zone" x="20" y="32">DATA HALL</text><text className="lv-zone" x="252" y="32">PLANT</text><text className="lv-zone" x="732" y="32">OUTDOORS</text>
        <path d="M200 130 H310" {...pipe(true, 'var(--lv-warm)')} />
        <path d="M370 130 H450" {...pipe(true, 'var(--lv-warm)')} />
        <path d="M590 130 H630 V230 H200" {...pipe(true, 'var(--lv-cold)')} />
        {!ac && <><path d="M590 175 H660 V80 H760" {...pipe(chOn, 'var(--lv-cw)')} /><path d="M760 270 H660 V200 H590" {...pipe(chOn, 'var(--lv-cwc)')} /></>}
        {fc && <path d="M340 190 V286 H760" {...pipe(hxOn, 'var(--lv-cwc)')} />}
        {ac && <path d="M590 160 H760" {...pipe(chOn, 'var(--lv-ref)')} />}
        <rect className="lv-box" x="30" y="100" width="170" height="160" /><text className="lv-lbl" x="44" y="124">{li ? 'Fan walls (air)' : 'CDUs (liquid)'}</text>
        <text className="lv-sub" x="44" y="142">{fmt(L.Q / 1000, 1)} MW at usual load</text>
        {fc && <><rect className={`lv-box${hxOn ? '' : ' lv-idle'}`} x="310" y="100" width="60" height="90" /><text className="lv-lbl" x="312" y="94">Plate HX</text>
          <text className="lv-sub" x="300" y="210">{hxOn ? 'free cooling' : 'bypassed'}</text></>}
        <rect className={`lv-box${chOn ? '' : ' lv-idle'}`} x="450" y="100" width="140" height="110" /><text className="lv-lbl" x="462" y="122">{ac ? 'Air-cooled chillers' : 'Water-cooled chillers'}</text>
        <text className="lv-sub" x="462" y="142">{chOn ? `${a.nOn} of ${hm.N} running` : 'off'}</text>
        <text className="lv-sub" x="462" y="160">{chOn && a.Pc > 0 ? `COP ${fmt(a.Qch / a.Pc, 1)} · lift ${fmt(hm.Tc - (L.Ts - 2), 0)} K` : ''}</text>
        <text className="lv-sub" x="462" y="178">{chOn ? `${fmt(a.Pc / 1000, 2)} MW compressors` : ''}</text>
        <rect className="lv-box" x="760" y="60" width="170" height="236" /><text className="lv-lbl" x="772" y="84">{HR[id] || 'Heat rejection'}</text>
        <text className="lv-sub" x="772" y="102">{hm.wet > 0 ? 'wet (water in use)' : 'dry'}</text>
        <text className="lv-sub" x="772" y="120">{fmt(a.Pf / 1000, 2)} MW fans</text>
        <text className="lv-tmp" x="210" y="122" fill="var(--lv-warm)">{fmt(L.Tr, 1)} °C</text>
        {fc && <text className="lv-tmp" x="378" y="122" fill="var(--lv-warm)">{fmt(tMid, 1)} °C</text>}
        <text className="lv-tmp" x="210" y="252" fill="var(--lv-cold)">{fmt(L.Ts, 1)} °C</text>
        {!ac && hm.ecw != null && <text className="lv-tmp" x="772" y="262" fill="var(--lv-cwc)">{fmt(hm.ecw, 1)} °C to plant</text>}
        {fc && <text className="lv-tmp" x="420" y="280" fill="var(--lv-cwc)">{fmt(hm.Tout, 1)} °C from outdoors</text>}
        {ac && <text className="lv-tmp" x="772" y="150" fill="var(--lv-ref)">condensing {fmt(hm.Tc, 1)} °C</text>}
      </svg>
      <div className="lv-slider">
        <button type="button" className="lv-btn" onClick={() => setPlay(!play)}>{play ? 'Pause' : 'Play the year'}</button>
        <input type="range" min="0" max={WX.T.length - 1} value={h} onChange={(e) => { setPlay(false); setH(+e.target.value); }} aria-label="Hour of the year" />
      </div>
      <div className="lv-cap">One hour at a time, at the usual operating load. Use the slider, or play the year to watch the plant switch between free cooling and chillers.</div>
    </div>);
}

function Heat({ id, P, RES, WX }) {
  const o = G('OPTIONS').find((x) => x.id === id), act = loopsOf(P);
  const [li, setLi] = useState(act[0] ?? 0);
  useEffect(() => { if (!act.includes(li)) setLi(act[0] ?? 0); }, [id, RES]);
  const cv = useRef(null);
  const ffs = useMemo(() => { const L = P.loops[li]; return L ? WX.T.map((t, h) => G('hourModel')(o, L, t, WX.Twb[h], P).ff) : []; }, [id, RES, WX, li]);
  useEffect(() => {
    const c = cv.current; if (!c) return; const x = c.getContext('2d'), cs = getComputedStyle(c);
    const col = [cs.getPropertyValue('--lv-mech'), cs.getPropertyValue('--lv-part'), cs.getPropertyValue('--lv-free')];
    const sc = 8760 / WX.T.length; x.clearRect(0, 0, c.width, c.height);
    ffs.forEach((f, h) => { const hr = Math.floor(h * sc); x.fillStyle = col[f >= 1 ? 2 : f > 0 ? 1 : 0]; x.fillRect(Math.floor(hr / 24) * 2, (hr % 24) * 6, 2 * Math.max(1, sc / 24 > 1 ? Math.ceil(sc / 24) : 1), 6 * Math.max(1, Math.min(24, sc))); });
  }, [ffs]);
  return (
    <div className="lv lv-heatbox">
      <div className="lv-head">
        {act.length > 1 && <span className="lv-seg">{act.map((i) => <button type="button" key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air loop' : 'Liquid loop'}</button>)}</span>}
        <span className="lv-key"><i className="lv-k-free" />Free cooling<i className="lv-k-part" />Partial<i className="lv-k-mech" />Chillers only</span>
      </div>
      <canvas ref={cv} className="lv-heat" width="730" height="144" aria-label="Operating mode for every hour of the year" />
      <div className="lv-cap">Days left to right (January to December); hours of the day top (00:00) to bottom (23:00).</div>
    </div>);
}
