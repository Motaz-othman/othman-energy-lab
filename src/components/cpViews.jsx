// Cooling Plant Selector: the per-plant simulation views (moved unchanged from ResultsApp.jsx when the workspace was built):
// the BMS plant screen over the year / month / day / hour with its timeline, operation by mode and month, installed
// equipment and peak hour, energy and cost. They read the tool's state (P, RES, DES, WX) passed in `st`.
import { useEffect, useMemo, useRef, useState } from 'react';
import BmsPlant from './BmsPlant.jsx';

export const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
export const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const HR = { acc: 'Air-cooled condensers', accfc: 'Dry coolers (free cooling)', acad: 'Pad-cooled condensers', adia: 'Adiabatic coolers', wcc: 'Cooling towers', hyb: 'Dry coolers + towers', wcdc: 'Dry coolers' };
const DRV = { wcc: 'wb', hyb: 'wb' };
export const hourTxt = (wx, h) => { const sc = 8760 / wx.T.length, hr = Math.floor(h * sc), m = wx.mon[h]; let d0 = 0; for (let i = 0; i < m; i++) d0 += MD[i]; return `${Math.floor(hr / 24) - d0 + 1} ${MON[m]}, ${String(hr % 24).padStart(2, '0')}:00`; };
export const loopsOf = (P) => P.loops.map((L, i) => i).filter((i) => P.loops[i].Q > 0);

export function LoopSeg({ act, li, setLi }) {
  return act.length > 1 ? <span className="lv-seg">{act.map((i) => <button type="button" key={i} aria-pressed={li === i} onClick={() => setLi(i)}>{i ? 'Air' : 'Liquid'}<span className="rx-wide"> loop</span></button>)}</span> : null;
}

// ---------- live hour: the plant at one hour of the year, animated ----------
// ---------- simulation: the plant over the year, a month, a day or one hour (drill down from the bar chart) ----------
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// animations start only when the user presses Play (the year opens on the full year, January to December)
const RM = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const WSK = 'oel-cp-ws', wsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(WSK) || '{}')[k] ?? d; } catch (e) { return d; } };
const wsSet = (k, v) => { try { localStorage.setItem(WSK, JSON.stringify({ ...JSON.parse(localStorage.getItem(WSK) || '{}'), [k]: v })); } catch (e) { /* private mode */ } };
let keptFlowOn = null;   // fluid flow on / off while the page is open (first value: the user's automatic-start preference, never under reduced motion)
const LABS = [['ess', 'Essential'], ['eng', 'Engineering'], ['min', 'Minimal']], SPD = [0.5, 1, 2];
const RES_L = [['y', 'Year'], ['m', 'Month'], ['d', 'Day'], ['h', 'Hour']];

// timeline under the plant screen: transport buttons, segmented track with labelled ticks, the steps played filled in,
// a playhead that glides between steps while playing; click or drag to seek, arrow keys / Home / End on the track
export function Timeline({ N, i, seek, lab, pos, ms, what, play, toggle, stop, hidePlay = false, speed = 1 }) {
  const tr = useRef(null), go = (k) => { stop(); seek(Math.max(0, Math.min(N - 1, k))); };
  const at = (e) => { const r = tr.current.getBoundingClientRect(); return Math.floor(((e.clientX - r.left) / r.width) * N); };
  const x = ((i + 0.5) / N) * 100, ease = play ? `${ms / speed}ms linear` : '160ms ease-out';
  const key = (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (d) go(i + d); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(N - 1); else if (e.key === ' ') toggle(); else return; e.preventDefault(); };
  return (
    <div className="lv-tl2">
      <div className="lv-tx">
        <button type="button" className="lv-ib" aria-label="To the start" onClick={() => go(0)}><svg viewBox="0 0 16 16"><path d="M3 3h2v10H3zM13 3v10L6 8z" /></svg></button>
        <button type="button" className="lv-ib" aria-label={`Previous ${what}`} onClick={() => go(i - 1)}><svg viewBox="0 0 16 16"><path d="M11 3v10L4 8z" /></svg></button>
        {!hidePlay && <button type="button" className="lv-play" aria-label={play ? 'Pause' : `Play the ${what}s`} onClick={toggle}>{play ? <svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg> : <svg viewBox="0 0 16 16"><path d="M5 2.5v11L13.5 8z" /></svg>}</button>}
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

export function Live({ st, id }) {
  const { P, RES, WX } = st, o = G('OPTIONS').find((x) => x.id === id), r = RES[id], act = loopsOf(P);
  const n = WX.T.length, hs = 8760 / n, dayOf = (h) => Math.floor((h * hs) / 24), hpd = Math.round(24 / hs);
  const peakH = r.pk && r.pk.src === 'year' && r.pk.h != null ? r.pk.h : WX.T.indexOf(Math.max(...WX.T)), coldH = WX.T.indexOf(Math.min(...WX.T));
  const [li, setLi] = useState(act[0] ?? 0), [lvl, setLvl] = useState('y'), [fh, setFh] = useState(peakH), [play, setPlay] = useState(false), [ym, setYm] = useState(11), [mi, setMi] = useState(0);
  if (keptFlowOn == null) keptFlowOn = !!wsGet('flowAuto', true) && !RM();
  const [flow, setFlowS] = useState(keptFlowOn), [auto, setAutoS] = useState(() => !!wsGet('flowAuto', true)), [spd, setSpdS] = useState(() => wsGet('speed', 1)), [labels, setLabS] = useState(() => wsGet('labels', 'ess'));
  const setFlow = (x) => { keptFlowOn = x; setFlowS(x); }, setAuto = (x) => { wsSet('flowAuto', x); setAutoS(x); if (x && !RM()) setFlow(true); };
  const setSpd = (x) => { wsSet('speed', x); setSpdS(x); }, setLabels = (x) => { wsSet('labels', x); setLabS(x); };
  const ds = fh - (fh % hpd), hod = fh - ds;   // first hour of the focus day, hour of the day
  useEffect(() => { setFh(peakH); setMi(0); setLvl('y'); setYm(11); setPlay(false); if (!act.includes(li)) setLi(act[0] ?? 0); }, [id]);
  useEffect(() => { if (!act.includes(li)) setLi(act[0] ?? 0); }, [st.t]);
  useEffect(() => { if (!play) return;
    const tick = lvl === 'y' ? () => setYm((m) => { if (m >= 11) { setPlay(false); return 11; } return m + 1; }) : lvl === 'm' ? () => setFh((x) => { const m = WX.mon[x], ms = WX.mon.indexOf(m), d = Math.floor((x - ms) / hpd); if (d >= MD[m] - 1) { setPlay(false); return x; } return ms + (d + 1) * hpd; })
      // year: the 12 months, one month a step; month: the days of the month, one day a step; day: the 24 hours; hour: the 60 minutes; all stop at the end
      : lvl === 'd' ? () => setFh((x) => { if ((x % hpd) >= hpd - 1) { setPlay(false); return x; } return x + 1; })
      : () => setMi((m) => { if (m >= 59) { setPlay(false); return 59; } return m + 1; });
    const t = setInterval(tick, (lvl === 'y' ? 900 : lvl === 'm' ? 500 : lvl === 'd' ? 700 : 250) / spd); return () => clearInterval(t); }, [play, n, lvl, spd]);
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
  const togglePlay = () => { if (!play && lvl === 'y' && ym === 11) setYm(0); if (!play && lvl === 'm' && dm >= MD[fm] - 1) setFh(ms); if (!play && lvl === 'd' && hod >= hpd - 1) setFh(ds); if (!play && lvl === 'h' && mi >= 59) setMi(0); setPlay(!play); };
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
      <div className="lv-ctl">
        <button type="button" className={`lv-cb lv-flow${flow ? ' on' : ''}`} aria-pressed={flow} onClick={() => setFlow(!flow)} title="Animate the water flowing through the running pipes for the condition shown">
          {flow ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg> : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 2.5v11L13.5 8z" /></svg>}Fluid flow</button>
        <button type="button" role="switch" aria-checked={auto} className="lv-auto" onClick={() => setAuto(!auto)} title="Start the fluid flow automatically on this device (not with reduced motion)"><i aria-hidden="true" />Auto</button>
        <span className="lv-sep" aria-hidden="true" />
        <button type="button" className={`lv-cb lv-tp${play ? ' on' : ''}`} aria-pressed={play} onClick={togglePlay} title={`Step through the ${lvl === 'y' ? 'months of the year' : lvl === 'm' ? 'days of the month' : lvl === 'd' ? 'hours of the day' : 'minutes of the hour'}`}>
          {play ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" /></svg> : <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 2.5v11L13.5 8z" /></svg>}<span className="lv-lg">Time </span>playback</button>
        <span className="lv-seg lv-spd" role="group" aria-label="Time playback speed">{SPD.map((x) => <button type="button" key={x} aria-pressed={spd === x} onClick={() => setSpd(x)}>{x}×</button>)}</span>
        <span className="lv-sp2" />
        <span className="lv-seg lv-labs" role="group" aria-label="Labels on the drawing">{LABS.map(([k, t]) => <button type="button" key={k} aria-pressed={labels === k} onClick={() => setLabels(k)}>{t}</button>)}</span>
      </div>
      {lvl === 'h' || lvl === 'd' || !S
        ? <HourView st={st} o={o} id={id} L={L} li={li} h={fh} S={S} mi={lvl === 'h' ? mi : 0} sofar={lvl === 'd' && S ? { S, from: ds, to: fh, hs } : null} ws={{ flow, labels }} />
        : <PeriodView st={st} o={o} id={id} L={L} S={S} hrs={stepH} hs={hs} sofar={sofar} ambT={`Worst · ${lvl === 'y' ? MON[ym] : dayT}`} ws={{ flow, labels }} />}
      <Timeline {...(lvl === 'y' ? { N: 12, i: ym, seek: setYm, lab: (k) => MON[k], pos: MONL[ym], ms: 900, what: 'month' }
        : lvl === 'm' ? { N: MD[fm], i: dm, seek: (k) => setFh(ms + k * hpd), lab: (k) => (k === 0 || (k + 1) % 5 === 0 ? String(k + 1) : ''), pos: dayT, ms: 500, what: 'day' }
        : lvl === 'd' ? { N: hpd, i: hod, seek: (k) => setFh(ds + k), lab: (k) => (k % 3 === 0 ? `${String(Math.round(k * hs)).padStart(2, '0')}:00` : ''), pos: hourTxt(WX, fh), ms: 700, what: 'hour' }
        : { N: 60, i: mi, seek: setMi, lab: (k) => (k % 10 === 0 ? `:${String(k).padStart(2, '0')}` : ''), pos: clock, ms: 250, what: 'minute' })}
        speed={spd}
        play={play} stop={() => setPlay(false)} toggle={togglePlay} hidePlay />
    </div>);
}

// ---------- simulation views: build what the BMS plant screen shows, for one hour or for a period ----------
const OUT_T = { wcc: 'Cooling tower', hyb: 'Cooling towers', adia: 'Adiabatic coolers', wcdc: 'Dry coolers' };
const OUT_P = { wcc: 'CT · Cooling tower', hyb: 'CT · Dry coolers + towers', adia: 'AC · Adiabatic coolers', wcdc: 'DC · Dry coolers' };
const TOWERS = ['wcc', 'hyb'], PADS = ['adia', 'acad'];
const mhT = (v, u) => `${fmt(v, v < 10 ? 1 : 0)} ${u}`;

function HourView({ st, o, id, L, li, h, S = null, mi = 0, sofar = null, ws = null }) {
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
  let Qhx = hxOn ? a0.qL * Math.min(1, ff) : 0;   // heat taken by the free-cooling equipment (the model's free-cooling fraction ff of the loop heat)
  if (wc) {   // condenser water: P-2 flow as the model (design range at the reference heat, VFD speed); HX-1 balanced with the loop flow,
    // which is the model's approach rule (water leaves HX-1 at loop return − approach), the rest to the condensers; all of it through HX-1 in full free cooling
    const Fcw = a.Fcw, cwS = hm.ecw; Qhx = hxOn ? a0.qL * Math.min(1, ff) : 0;
    const Fhx = hxOn ? (chOn ? Math.min(Fl, Fcw * 0.95) : Fcw) : 0, Fc = chOn ? Fcw - Fhx : 0;
    Object.assign(F, { cw: Fcw, cwHX: Fhx, cwCond: Fc });
    Object.assign(T, { cwS, cwHX: Fhx > 0 ? cwS + Qhx / (4.18 * Fhx) : null, cwCond: Fc > 0 ? cwS + (a.Qr - Qhx) / (4.18 * Fc) : null, cwMix: cwS + a.Qr / (4.18 * Fcw) });
  }
  const mk = (fa * (G('waterKgH')?.(o, aw.Qw, db, wb, P, hw.wet) || 0)) / 1000, coc = P.coc || 4, tw = TOWERS.includes(id);
  const water = tw || PADS.includes(id) ? { make: mk, evap: tw ? (mk * (coc - 1)) / coc : mk, blow: tw ? mk / coc : 0 } : null;
  if (water) Object.assign(water, { mkT: mhT(water.make, 'm³/h'), evT: mhT(water.evap, 'm³/h'), blT: mhT(water.blow, 'm³/h') });
  const cwOn = wc && (hxOn || chOn), fanOn = a.Pf > 0, mode = ff >= 1 ? 'Free cooling' : ff > 0 ? 'Partial free cooling' : 'Chillers only';
  const panels = [
    { k: 'mode', t: 'System mode', rows: [['Mode', mode], fc && [ac ? 'Free cooling V-1' : 'Free cooling HX-1', hxOn ? 'ON' : 'OFF', hxOn], ['Chiller bypass V-2', chOn ? 'closed' : 'open', !chOn],
      wc && fc && ['Valve V-3 (HX-1)', hxOn ? 'open' : 'closed', hxOn], wc && ['Valve V-4 (chillers)', chOn ? 'open' : 'closed', chOn], wc && ['Valve V-6 (evaporator)', chOn ? 'open' : 'closed', chOn],
      id === 'hyb' && ['Bypass V-5 (towers)', hm.wet > 0 ? 'closed' : 'open', !(hm.wet > 0)], fa < 1 && ['Water (TSE)', `${fmt(fa * 100)} % of the hour`, fa > 0]] },
    { k: 'pts', t: 'Plant points', rows: [['Plant power', `${fmt(a.P / 1000, 2)} MW`], ['kW / kW', fmt(a.P / L.Q, 3)], ['pPUE', fmt(1 + a.P / L.Q, 3)], [L.name === 'Air' ? 'Fan walls' : 'CDU pumps', `${fmt(a.Pt)} kW`]] },
    sofar && (() => { const { S, from, to, hs } = sofar; let e = 0, w = 0; for (let i = from; i <= to; i++) { e += S.P[i]; w += S.W[i]; }
      return { k: 'sofar', t: `Day so far · to ${String(Math.floor(to * hs) % 24 + 1).padStart(2, '0')}:00`, rows: [['Electricity', `${fmt((e * hs) / 1000, 1)} MWh`], water && ['Water', `${fmt((w * hs) / 1000, 1)} m³`]] }; })(),
    { k: 'ch', t: 'CH · Chillers', rows: [['Status', chOn ? 'ON' : 'OFF', chOn], ['Running', `${chOn ? a.nOn : 0} / ${hm.N}`], ['Compressors', `${fmt(a.Pc / 1000, 2)} MW`], ac && chOn && ['Condensing', `${fmt(hm.Tc, 1)} °C`]] },
    wc ? { k: 'out', t: OUT_P[id], rows: [...(id === 'hyb' ? [['Dry coolers', hm.dShare > 0 ? 'ON' : 'OFF', hm.dShare > 0], ['Cooling towers', hm.wet > 0 ? 'ON' : 'OFF', hm.wet > 0]] : [['Status', fanOn ? 'ON' : 'OFF', fanOn]]), ['Fans', `${fmt(a.Pf / 1000, 2)} MW`], water && ['Evaporation', water.evT], water && tw && ['Blowdown', water.blT], water && ['Make-up', water.mkT]] }
      : fc && { k: 'dc', t: 'DC · Dry coolers', rows: [['Status', hxOn ? 'ON' : 'OFF', hxOn], ['Fans', `${fmt(a.Pf / 1000, 2)} MW`]] },
    ac && water && { k: 'pads', t: 'Chiller pads', rows: [['Pads', hm.wet ? 'wet' : 'dry', hm.wet > 0], ['Pad water', water.mkT]] },
    { k: 'p1', t: 'P-1 · Loop pump', rows: [['Status', 'ON', true], ['Speed', `${fmt(spd)} %`], ['Flow', `${fmt(Fl)} L/s`], ['Power', `${fmt(a.Pl)} kW`]] },
    wc && { k: 'p2', t: 'P-2 · Condenser pump', rows: [['Status', cwOn ? 'ON' : 'OFF', cwOn], ['Flow', `${fmt(F.cw)} L/s`], ['Power', `${fmt(a.Pcw)} kW`]] }].filter(Boolean);
  // values written on the drawing (workspace): the same hourly figures as the panels, nothing added
  const ls = (x) => `${fmt(x)} L/s`, lab = { mode, plant: `Plant ${fmt(a.P / 1000, 2)} MW · pPUE ${fmt(1 + a.P / L.Q, 3)}`,
    plant2: [`Fans ${fmt(a.Pf / 1000, 2)} MW`, fa < 1 ? `TSE water ${fmt(fa * 100)} % of the hour` : ''].filter(Boolean).join(' · '),
    ch: chOn ? `${a.nOn} / ${hm.N} on · ${fmt(a.Pc / 1000, 2)} MW` : `Off · 0 / ${hm.N}`, chE: chOn ? (ac ? `condensing ${fmt(hm.Tc, 1)} °C` : `load ${fmt((a0.qL - Qhx) / 1000, 1)} MW`) : '',
    out: wc ? (fanOn ? `Fans ${fmt(a.Pf / 1000, 2)} MW` : 'Fans off') : '', p1: `${fmt(a.Pl)} kW`, p1E: `${fmt(spd)} % speed · ${ls(Fl)}`,
    p2: wc ? (cwOn ? `${fmt(a.Pcw)} kW` : 'Off') : '', p2E: wc && cwOn ? ls(F.cw) : '', hall: `${L.name === 'Air' ? 'Fan walls' : 'CDU pumps'} ${fmt(a.Pt)} kW`,
    fLoop: ls(Fl), fCw: wc && cwOn ? ls(F.cw) : '', fHX: F.cwHX > 0 ? ls(F.cwHX) : '', fCond: F.cwCond > 0 ? ls(F.cwCond) : '' };
  const v = { kind: ac ? 'ac' : 'wc', id, fc, air: L.name === 'Air', hallT: `${L.name === 'Air' ? 'Fan walls' : 'CDUs'} · ${fmt(L.Q / 1000, 1)} MW`, outT: OUT_T[id] || '',
    ambT: 'Ambient', amb: { db, wb }, hxOn, chOn, cbOn: !chOn, byOn: fc && !hxOn, cwOn, fanOn, wet: hm.wet > 0, dcOn: hm.dShare > 0, twOn: hm.wet > 0, T, F, tc: ac ? hm.Tc : null, water, panels,
    lab, detT: 'hourly values of every item' };
  return ws ? <BmsPlant v={v} ws flow={ws.flow} labels={ws.labels} /> : <BmsPlant v={v} flowAuto={false} />;
}

function PeriodView({ st, o, id, L, S, hrs, hs, sofar, ambT, ws = null }) {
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
    { k: 'mode', t: 'System mode', rows: [['Mode', mode], ['Free cooling', hh(fr)], ['Partial', hh(pa)], ['Chillers only', hh(me)],
      fc && [ac ? 'Free cooling V-1' : 'Free cooling HX-1', on(hxOn, fr + pa), hxOn], ['Chiller bypass V-2', op(fr > 0, fr), fr > 0],
      wc && fc && ['Valve V-3 (HX-1)', op(hxOn, fr + pa), hxOn], wc && ['Valve V-4 (chillers)', op(chOn, pa + me), chOn], wc && ['Valve V-6 (evaporator)', op(chOn, pa + me), chOn],
      id === 'hyb' && ['Bypass V-5 (towers)', op(cwH - wetH > 0, Math.max(0, cwH - wetH)), cwH - wetH > 0]] },
    { k: 'pts', t: 'Plant points', rows: [['Electricity', mwh(E)], ['kW / kW (avg)', fmt(E / (Qh || 1), 3)], ['pPUE', fmt(1 + E / (Qh || 1), 3)], [L.name === 'Air' ? 'Fan walls' : 'CDU pumps', mwh((Pt * hs) / 1000)]] },
    { k: 'ch', t: 'CH · Chillers', rows: [['Status', on(chOn, pa + me), chOn], ['Running', chOn ? `avg ${fmt(z.nS / k, 1)}, max ${fmt(z.nMax)} / ${hm0.N}` : `0 / ${hm0.N}`], ['Compressors', mwh(Ec)]] },
    wc ? { k: 'out', t: OUT_P[id], rows: [...(id === 'hyb' ? [['Dry coolers', on(cwOn, cwH), cwOn], ['Cooling towers', on(wetH > 0, wetH), wetH > 0]] : [['Status', on(fanH > 0, fanH), fanH > 0]]),
        ['Fans', mwh(Ef)], water && ['Evaporation', water.evT], water && tw && ['Blowdown', water.blT], water && ['Make-up', water.mkT]] }
      : fc && { k: 'dc', t: 'DC · Dry coolers', rows: [['Status', on(hxOn, fr + pa), hxOn], ['Fans', mwh(Ef)]] },
    ac && water && { k: 'pads', t: 'Chiller pads', rows: [['Pads', wetH > 0 ? `wet · ${hh(wetH)}` : 'dry', wetH > 0], ['Pad water', water.mkT]] },
    { k: 'p1', t: 'P-1 · Loop pump', rows: [['Status', 'ON', true], ['Speed', `${fmt(spd)} %`], ['Flow', `${fmt(Fl)} L/s`], ['Energy', mwh((Pl * hs) / 1000)]] },
    wc && { k: 'p2', t: 'P-2 · Condenser pump', rows: [['Status', on(cwOn, cwH), cwOn], ['Flow (avg)', `${fmt(nF ? Fcw / nF : 0)} L/s`], ['Energy', mwh((Pcw * hs) / 1000)]] }].filter(Boolean);
  if (sofar) { let e = 0, w = 0; for (const h of sofar.hrs) { e += S.P[h]; w += S.W[h]; }
    panels.splice(2, 0, { k: 'sofar', t: sofar.t, rows: [['Electricity', mwh((e * hs) / 1000)], water && ['Water', `${fmt((w * hs) / 1000)} m³`]].filter(Boolean) }); }
  const T = { ret: L.Tr, sup: L.Ts, mid: fc && z.toN ? Math.min(L.Tr, z.to / z.toN) : null, cwS: wc && z.cwN ? z.cw / z.cwN : null };
  const v = { kind: ac ? 'ac' : 'wc', id, fc, air: L.name === 'Air', hallT: `${L.name === 'Air' ? 'Fan walls' : 'CDUs'} · ${fmt(L.Q / 1000, 1)} MW`, outT: OUT_T[id] || '',
    ambT, amb: { db: z.db, wb: z.wb }, hxOn, chOn, cbOn: fr > 0, byOn: fc && me > 0, cwOn, fanOn: Ef > 0, wet: Wm > 0.5,
    T, F: { loop: Fl }, tc: null, water, panels,
    // values written on the drawing (workspace): period totals, hours and averages, labelled as such (no instantaneous readings)
    lab: { mode: `${mode} · period`, plant: `${mwh(E)} · pPUE ${fmt(1 + E / (Qh || 1), 3)}`, plant2: `Free cooling ${hh(fr)} · partial ${hh(pa)} · chillers ${hh(me)}`,
      ch: chOn ? `avg ${fmt(z.nS / k, 1)} on · ${mwh(Ec)}` : 'Off', chE: chOn ? `max ${fmt(z.nMax)} / ${hm0.N} on · ${hh(pa + me)}` : '',
      out: wc ? (Ef > 0 ? `Fans ${mwh(Ef)}` : 'Fans off') : '', p1: mwh((Pl * hs) / 1000), p1E: `${fmt(spd)} % speed · ${fmt(Fl)} L/s`, p1E2: 'at usual load',
      p2: wc ? (cwOn ? mwh((Pcw * hs) / 1000) : 'Off') : '', p2E: wc && cwOn ? `avg ${fmt(nF ? Fcw / nF : 0)} L/s` : '', hall: `${L.name === 'Air' ? 'Fan walls' : 'CDU pumps'} ${mwh((Pt * hs) / 1000)}`,
      fLoop: `${fmt(Fl)} L/s at usual load`, fCw: wc && cwOn ? `avg ${fmt(nF ? Fcw / nF : 0)} L/s` : '' },
    detT: 'period totals, hours and averages' };
  return ws ? <BmsPlant v={v} ws flow={ws.flow} labels={ws.labels} /> : <BmsPlant v={v} flowAuto={false} />;
}

// ---------- operation: hours, months, every hour ----------
export function Operation({ st, id }) {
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

export function Equipment({ st, id }) {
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

export function Energy({ st, id }) {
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
