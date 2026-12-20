// Plant screen of the Simulation tab, in the style of a building management system (BMS) graphic:
// fixed point panels on the left, a 2D plant drawing with realistic equipment, temperatures on the lines,
// one status light per item, moving flow on the running lines, and hover / tap details for each line.
// Everything it shows comes in the `v` object built by the hour and period views in ResultsApp.
import { useState, useRef, useEffect, useLayoutEffect, createContext, useContext } from 'react';
import './bms.css';

const COL = { warm: '#e53935', cold: '#2f7bd8', cw: '#f0a020', cwc: '#e046b0', mk: '#7cd3ff', idle: '#6b737c' };
const TXT = { warm: '#ffb3aa', cold: '#b9d6ff', cw: '#ffd88a', cwc: '#ffc0ea' };
// workspace mode (Cooling Plant Selector): k = drawing units per screen pixel, so lines, flow and arrows keep a readable
// size when the drawing is fitted to a small screen; mode = label level (ess: essential, eng: engineering, min: minimal);
// sel(key, event) opens the details of one piece of equipment. Outside the workspace (tank tools) ws is false: unchanged.
const BmCtx = createContext({ ws: false, k: 1, mode: 'ess', sel: null });
const useBm = () => useContext(BmCtx);
// value written on the drawing (workspace only): lvl 'ess' shows in Essential and Engineering, 'eng' in Engineering only
const Val = ({ x, y, dy, t, lvl = 'ess', a, c = '#e8edf2' }) => { const { ws, mode } = useBm();
  if (!ws || !t || mode === 'min' || (lvl === 'eng' && mode !== 'eng')) return null;
  return <text className={`bm-val${lvl === 'eng' ? ' e' : ''}`} x={x} y={y} dy={dy} textAnchor={a} fill={c}>{t}</text>; };
// clickable area over a piece of equipment (workspace only): opens its operating details
const Hot = ({ k, x, y, w, h, label }) => { const { ws, sel } = useBm(); if (!ws || !sel) return null;
  const open = (e) => { e.stopPropagation(); sel(k, e); };
  return <rect className="bm-hot" x={x} y={y} width={w} height={h} tabIndex={0} role="button" aria-label={`${label}: operating details`} onClick={open}
    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } }} />; };

function Defs() {
  return (
    <defs>
      <linearGradient id="bm-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f1f3f5" /><stop offset=".45" stopColor="#c4cad1" /><stop offset=".55" stopColor="#b3bac2" /><stop offset="1" stopColor="#e6e9ec" /></linearGradient>
      <linearGradient id="bm-metalH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#e6e9ec" /><stop offset=".5" stopColor="#b8bfc7" /><stop offset="1" stopColor="#eef0f2" /></linearGradient>
      <linearGradient id="bm-green" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b9e35a" /><stop offset="1" stopColor="#5c9a1e" /></linearGradient>
      <linearGradient id="bm-motor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d6dbe0" /><stop offset=".5" stopColor="#7f8891" /><stop offset="1" stopColor="#c3c9cf" /></linearGradient>
      <linearGradient id="bm-brass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#f3dc7a" /><stop offset="1" stopColor="#b08a2a" /></linearGradient>
      <linearGradient id="bm-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9fd3ee" /><stop offset="1" stopColor="#4f9fcf" /></linearGradient>
      <path id="bm-chev" d="M-5 -5 L4 0 L-5 5" fill="none" strokeWidth="2.4" />
    </defs>);
}

// end-suction pump (80 %): suction into the eye from the right, discharge up, motor on the left, on a base
const Pump = ({ x, y }) => (
  <g transform={`translate(${x} ${y}) scale(.8)`}>
    <rect x="-62" y="14" width="80" height="6" fill="#3d444b" stroke="#111" />
    <rect x="-58" y="-10" width="38" height="22" rx="4" fill="url(#bm-motor)" stroke="#222" />
    <g stroke="#59616a">{[-52, -46, -40, -34, -28].map((k) => <line key={k} x1={k} y1="-8" x2={k} y2="10" />)}</g>
    <rect x="-20" y="-5" width="8" height="12" fill="#8e979f" stroke="#222" />
    <circle r="13" fill="url(#bm-green)" stroke="#2e4d0f" strokeWidth="1.4" />
    <rect x="-6" y="-24" width="12" height="12" fill="url(#bm-green)" stroke="#2e4d0f" />
    <rect x="12" y="-6" width="8" height="12" fill="url(#bm-green)" stroke="#2e4d0f" />
    <g className="bm-imp" stroke="#2e4d0f" strokeWidth="2" strokeLinecap="round"><line x1="0" y1="0" x2="0" y2="-8" /><line x1="0" y1="0" x2="6.9" y2="4" /><line x1="0" y1="0" x2="-6.9" y2="4" /></g>
    <circle r="2.5" fill="#3f6b14" />
  </g>);
const Fan = ({ x, y, s = 1, on }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <circle r="13" fill="#2a2f35" stroke="#8d969f" strokeWidth="1.2" />
    <g className={on ? 'bm-blades' : ''} stroke="#e6e9ec" strokeWidth="3.4" strokeLinecap="round"><line x1="0" y1="0" x2="0" y2="-10" /><line x1="0" y1="0" x2="8.7" y2="5" /><line x1="0" y1="0" x2="-8.7" y2="5" /></g>
    <circle r="2.6" fill="#e6e9ec" />
  </g>);
// 2-way control valve: globe body in line, stem and dome actuator (up for a horizontal line, to the side for a vertical one)
const Valve = ({ x, y, vert }) => (vert
  ? <g><path d={`M${x - 8} ${y - 10} L${x + 8} ${y - 10} L${x} ${y} Z M${x - 8} ${y + 10} L${x + 8} ${y + 10} L${x} ${y} Z`} fill="url(#bm-brass)" stroke="#5a4510" strokeWidth="1.1" />
      <line x1={x} y1={y} x2={x + 14} y2={y} stroke="#cfd6de" strokeWidth="2" /><path d={`M${x + 14} ${y - 10} A8 10 0 0 1 ${x + 14} ${y + 10} Z`} fill="url(#bm-motor)" stroke="#222" /></g>
  : <g><path d={`M${x - 10} ${y - 8} L${x - 10} ${y + 8} L${x} ${y} Z M${x + 10} ${y - 8} L${x + 10} ${y + 8} L${x} ${y} Z`} fill="url(#bm-brass)" stroke="#5a4510" strokeWidth="1.1" />
      <line x1={x} y1={y} x2={x} y2={y - 14} stroke="#cfd6de" strokeWidth="2" /><path d={`M${x - 10} ${y - 14} A10 8 0 0 1 ${x + 10} ${y - 14} Z`} fill="url(#bm-motor)" stroke="#222" /></g>);
// 3-way valve: two ports on the line, one port up to the bypass, actuator below
const Valve3 = ({ x, y }) => (
  <g><path d={`M${x - 10} ${y - 8} L${x - 10} ${y + 8} L${x} ${y} Z M${x + 10} ${y - 8} L${x + 10} ${y + 8} L${x} ${y} Z M${x - 8} ${y - 10} L${x + 8} ${y - 10} L${x} ${y} Z`} fill="url(#bm-brass)" stroke="#5a4510" strokeWidth="1.1" />
    <line x1={x} y1={y} x2={x} y2={y + 14} stroke="#cfd6de" strokeWidth="2" /><path d={`M${x - 10} ${y + 14} A10 8 0 0 0 ${x + 10} ${y + 14} Z`} fill="url(#bm-motor)" stroke="#222" /></g>);
// valve name; in the workspace Engineering labels it adds the calculated position (open / closed)
const useVt = () => { const { ws, mode } = useBm(); return (n, on) => (ws && mode === 'eng' ? `${n} ${on ? 'open' : 'closed'}` : n); };
const Dot = ({ x, y, on }) => <circle cx={x} cy={y} r="4" fill={on ? '#2ecc57' : '#9aa3ad'} stroke="#d0d5db" strokeWidth="1.5" />;
// equipment label with its status light on the left of the text
const Lbl = ({ x, y, t, on }) => (<g>{on != null && <Dot x={x + 4} y={y - 4.5} on={on} />}<text className="bm-lbl" x={on != null ? x + 13 : x} y={y}>{t}</text></g>);
const Tmp = ({ x, y, v, c, a }) => { const { ws, mode } = useBm(); return (v == null || !isFinite(v) || (ws && mode === 'min') ? null : <text className="bm-tmp" x={x} y={y} fill={TXT[c]} textAnchor={a}>{v.toFixed(1)} °C</text>); };

// finned V-coil unit with its fans in the fan deck at the top of the casing (dry cooler, adiabatic cooler, packaged air-cooled chiller); pads on the sides when wetted
const Coil = ({ x, y, w, h, on, pads, wet }) => {
  const n = Math.floor((h - 12) / 6);
  return (
    <g>
      <rect x={x} y={y - 26} width={w} height={h + 26} fill="url(#bm-metalH)" stroke="#222" strokeWidth="1.3" />
      <rect x={x + 3} y={y - 23} width={w - 6} height="21" fill="#3a4047" stroke="#222" />
      <path d={`M${x + 6} ${y + 6} L${x + w / 2} ${y + h - 6} L${x + w - 6} ${y + 6}`} fill="none" stroke="#3b4148" strokeWidth="1.6" />
      {[...Array(n)].map((_, i) => <line key={i} x1={x + 6 + ((w / 2 - 6) * i * 6) / (h - 12)} y1={y + 6 + i * 6} x2={x + w - 6 - ((w / 2 - 6) * i * 6) / (h - 12)} y2={y + 6 + i * 6} stroke="#9aa2ab" />)}
      {[0, 1, 2].map((i) => <Fan key={i} x={x + (w / 3) * (i + 0.5)} y={y - 12.5} s={0.72} on={on} />)}
      {pads && <><rect x={x - 7} y={y + 4} width="6" height={h - 8} fill={wet ? '#9fd3ee' : '#4a5a66'} stroke="#7f93a5" /><rect x={x + w + 1} y={y + 4} width="6" height={h - 8} fill={wet ? '#9fd3ee' : '#4a5a66'} stroke="#7f93a5" /></>}
      <line x1={x + 4} y1={y + h} x2={x + 4} y2={y + h + 6} stroke="#222" strokeWidth="1.4" /><line x1={x + w - 4} y1={y + h} x2={x + w - 4} y2={y + h + 6} stroke="#222" strokeWidth="1.4" />
    </g>);
};
// counterflow cooling tower: fan inside the casing, spray header and spray, fill (a coil for the hybrid unit), louvres, basin
const Tower = ({ on, wet, coil }) => (
  <g>
    <path d="M972 276 H1040 L1048 470 H964 Z" fill="url(#bm-metalH)" stroke="#222" strokeWidth="1.3" />
    <rect x="986" y="281" width="40" height="30" fill="#3a4047" stroke="#222" /><Fan x={1006} y={296} s={0.85} on={on} />
    <line x1="970" y1="330" x2="1042" y2="330" stroke={COL.cw} strokeWidth="3" />
    <g fill={COL.cw}>{[978, 994, 1010, 1026].map((k) => <rect key={k} x={k} y="332" width="3.5" height="4" />)}</g>
    {wet && <g className="bm-spray" stroke="#3aa7dc" strokeWidth="1.3" strokeDasharray="2 3" fill="none">{[980, 996, 1012, 1028].map((k) => <path key={k} d={`M${k} 337 L${k - 6} 356 M${k} 337 L${k} 356 M${k} 337 L${k + 6} 356`} />)}</g>}
    {coil ? <g stroke="#3b4148" strokeWidth="1.6" fill="none"><path d="M974 362 h64 M974 370 h64 M974 378 h64 M974 386 h64" /></g>
      : <><rect x="972" y="360" width="70" height="32" fill="#d3d9df" stroke="#777" /><g stroke="#9aa2ab"><line x1="972" y1="370" x2="1042" y2="370" /><line x1="972" y1="380" x2="1042" y2="380" /></g></>}
    <g stroke="#59616a" strokeWidth="2.4">{[412, 424, 436, 448, 460].map((k) => <line key={k} x1="968" y1={k} x2="1044" y2={k} />)}</g>
    <rect x="956" y="470" width="100" height="22" fill={wet ? 'url(#bm-water)' : '#5d6670'} stroke="#222" />
  </g>);

// one line: outline, colour, moving flow when running, and a hit area for hover / tap details
function Line({ d, c, on, info, setTip, still, hl, w = 5 }) {
  const { ws, k } = useBm(), col = on ? COL[c] : COL.idle;
  const enter = (e) => info && setTip({ x: e.clientX, y: e.clientY, t: info, c, d });
  // workspace: pipes keep at least 2.4 px (main) / 1.8 px (branch) on screen; inactive pipes thinner and dimmed;
  // running pipes carry flow segments 3.4 px wide on a dark casing, a fixed size on screen whatever the zoom
  const pw = ws ? Math.max(w, (w >= 5 ? 2.4 : 1.8) * k) * (on ? 1 : 0.72) : w;
  return (<g className={`${hl ? 'bm-hl' : ''}${ws && !on ? ' bm-idle' : ''}`.trim() || undefined}>
    {w >= 5 && <path d={d} fill="none" stroke="#111" strokeWidth={pw + (ws ? 1.6 * k : 3)} />}
    <path d={d} fill="none" stroke={col} strokeWidth={pw} className={`bm-p bm-c-${c}`} />
    {on && !still && !ws && <path d={d} className="bm-mv" />}
    {on && !still && ws && <><path d={d} className="bm-mvc" strokeWidth={5.6 * k} /><path d={d} className="bm-mv2" strokeWidth={3.4 * k} /></>}
    {info && <path d={d} className="bm-hit" tabIndex={0} role="img" aria-label={info.join(' ')} onMouseMove={enter} onClick={enter} onMouseLeave={() => setTip(null)}
      onFocus={(e) => { const b = e.target.getBoundingClientRect(); setTip({ x: b.left + b.width / 2, y: b.top + b.height / 2, t: info, c, d }); }} onBlur={() => setTip(null)} />}
  </g>);
}
// direction arrow: stays when the flow is paused; in the workspace at least about 11 px long on screen, light so it reads on the pipe
const Chev = ({ x, y, r = 0, c }) => { const { ws, k } = useBm(), sc = ws ? Math.max(1, (11 * k) / 9) : 1;
  return <use href="#bm-chev" className={ws ? 'bm-chv' : undefined} transform={`translate(${x} ${y}) rotate(${r}) scale(${sc})`} stroke={ws ? TXT[c] || '#fff' : COL[c]} />; };
const fmtT = (v) => (v == null || !isFinite(v) ? '' : `${v.toFixed(1)} °C`);
const fmtF = (v) => (v == null || !isFinite(v) || v <= 0 ? '' : `${Math.round(v).toLocaleString('en-US')} L/s`);

// zoom and pan: the view box of the drawing; kept across hours and plants while the page is open
const W0 = 1150, H0 = 590, ZMAX = 4, FIT = { x: 0, y: 0, w: W0, h: H0 };
let keptVB = FIT;
let keptFlow = null;   // flowAuto={false}: the flow animation runs only after the user presses Play flow (kept while the page is open)
const clampVB = ({ x, y, w }) => {
  const nw = Math.min(W0, Math.max(W0 / ZMAX, w)), nh = (nw * H0) / W0;
  return { x: Math.min(W0 - nw, Math.max(0, x)), y: Math.min(H0 - nh, Math.max(0, y)), w: nw, h: nh };
};

// ws: workspace mode (no side panels: values on the drawing, equipment details on demand, technical details drawer);
// flow: fluid animation on/off (controlled by the workspace); labels: 'ess' | 'eng' | 'min'
export default function BmsPlant({ v, flowAuto = true, ws = false, flow = false, labels = 'ess' }) {
  const [vb, setVbRaw] = useState(keptVB), vbRef = useRef(vb), svgRef = useRef(null), ptr = useRef({ pts: new Map(), moved: false, pinch: null });
  const setVb = (n) => { const c = clampVB(n); vbRef.current = c; keptVB = c; setVbRaw(c); };
  const toSvg = (cx, cy) => { const r = svgRef.current.getBoundingClientRect(), b = vbRef.current; return [b.x + ((cx - r.left) / r.width) * b.w, b.y + ((cy - r.top) / r.height) * b.h]; };
  const zoomAt = (k, px, py) => { const b = vbRef.current, nw = Math.min(W0, Math.max(W0 / ZMAX, b.w / k)), s = nw / b.w; setVb({ x: px - (px - b.x) * s, y: py - (py - b.y) * s, w: nw }); };
  const zoomMid = (k) => { const b = vbRef.current; zoomAt(k, b.x + b.w / 2, b.y + b.h / 2); };
  const zoomed = vb.w < W0 - 0.5;
  useEffect(() => {   // Ctrl + wheel (and trackpad pinch, which arrives as Ctrl + wheel) zooms at the cursor; a plain wheel still scrolls the page
    const el = svgRef.current; if (!el) return undefined;
    const wheel = (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const [px, py] = toSvg(e.clientX, e.clientY); zoomAt(Math.exp(-e.deltaY * 0.0025), px, py); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const pDown = (e) => { const P = ptr.current; P.pts.set(e.pointerId, [e.clientX, e.clientY]); P.moved = false;
    if (P.pts.size === 2) { const [a, b] = [...P.pts.values()]; P.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
  const pMove = (e) => { const P = ptr.current, last = P.pts.get(e.pointerId); if (!last) return;
    const now = [e.clientX, e.clientY]; P.pts.set(e.pointerId, now);
    if (P.pts.size === 2 && P.pinch) {   // two fingers: pinch zoom about their midpoint
      const [a, b] = [...P.pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), [px, py] = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      zoomAt(d / P.pinch, px, py); P.pinch = d; P.moved = true; setTip(null); return; }
    if (P.pts.size !== 1 || vbRef.current.w >= W0 - 0.5) return;   // drag pans only when zoomed in
    const dx = now[0] - last[0], dy = now[1] - last[1];
    if (!P.moved && Math.abs(dx) + Math.abs(dy) < 3) { P.pts.set(e.pointerId, last); return; }
    if (!P.moved) { P.moved = true; setTip(null); try { svgRef.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
    const r = svgRef.current.getBoundingClientRect(), b = vbRef.current;
    setVb({ x: b.x - (dx / r.width) * b.w, y: b.y - (dy / r.height) * b.h, w: b.w }); };
  const pUp = (e) => { const P = ptr.current; P.pts.delete(e.pointerId); if (P.pts.size < 2) P.pinch = null; };
  const [tip, setTip] = useState(null), [paused, setPausedRaw] = useState(() => (!flowAuto ? keptFlow !== true : typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches));
  const setPaused = (p) => { if (!flowAuto) keptFlow = !p; setPausedRaw(p); };
  const [k, setK] = useState(2), [pop, setPop] = useState(null), gRef = useRef(null);
  useLayoutEffect(() => { const el = svgRef.current; if (!ws || !el) return undefined; const up = () => { const w = el.getBoundingClientRect().width; if (w > 0) setK(vbRef.current.w / w); };
    up(); const ro = new ResizeObserver(up); ro.observe(el); return () => ro.disconnect(); }, [ws]);
  useEffect(() => { if (ws) { const w = svgRef.current?.getBoundingClientRect().width; if (w > 0) setK(vb.w / w); } }, [vb.w, ws]);
  useEffect(() => { if (!pop) return undefined; const off = (e) => { if (!e.target.closest?.('.bm-pop,.bm-hot')) setPop(null); }, esc = (e) => { if (e.key === 'Escape') setPop(null); };
    document.addEventListener('pointerdown', off); addEventListener('keydown', esc); return () => { document.removeEventListener('pointerdown', off); removeEventListener('keydown', esc); }; }, [pop]);
  const sel = (key, e) => { const g = gRef.current?.getBoundingClientRect(), t = e.currentTarget.getBoundingClientRect(); if (!g) return;
    setTip(null); setPop((p) => (p && p.key === key ? null : { key, x: t.left - g.left + t.width / 2, y: t.top - g.top + t.height / 2, gw: g.width, gh: g.height })); };
  const still = (ws ? !flow : paused) || v.still, T = v.T, F = v.F, L = (d, c, on, info, w) => <Line d={d} c={c} on={on} info={info} setTip={setTip} still={still} w={w} hl={!!tip && tip.d === d} />;
  const pre = v.hxOn && !v.chOn ? 'cold' : 'warm';   // water after the free-cooling equipment is chilled water when the chillers are off
  const tipBox = tip && (() => { const r = document.getElementById('bm-graphic')?.getBoundingClientRect(); return r ? { left: Math.min(tip.x - r.left + 12, r.width - 270), top: tip.y - r.top + 14 } : null; })();
  if (ws) {
    const panel = pop && v.panels.find((p) => p.k === pop.key);
    const pw = Math.min(260, (pop?.gw || 300) - 16), pl = pop ? Math.max(8, Math.min(pop.x - pw / 2, pop.gw - pw - 8)) : 0, below = pop && pop.y < pop.gh * 0.55;
    return (
      <BmCtx.Provider value={{ ws: true, k, mode: labels, sel }}>
      <div className={`bm bm-ws bm-l-${labels}${still ? ' bm-still' : ''}`} style={{ '--k': k, '--fo': `${-18 * k}px`, '--fd': `${7 * k}px ${11 * k}px` }}>
        <div className="bm-graphic" id="bm-graphic" ref={gRef}>
          {tip && tipBox && <div className="bm-tip" style={tipBox}><b>{tip.t[0]}</b>{tip.t.slice(1).filter(Boolean).join(' · ')}</div>}
          {panel && <div className="bm-pop" role="dialog" aria-label={panel.t} style={{ left: pl, width: pw, ...(below ? { top: pop.y + 14 } : { bottom: pop.gh - pop.y + 14 }) }}>
            <div className="bm-poph"><b>{panel.t}</b><button type="button" onClick={() => setPop(null)} aria-label="Close">×</button></div>
            <table><tbody>{panel.rows.filter(Boolean).map(([kk, val, dot]) => <tr key={kk}><td>{kk}</td><td>{val}{dot != null && <span className={`bm-dot ${dot ? 'on' : 'off'}`} />}</td></tr>)}</tbody></table></div>}
          <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} style={{ touchAction: zoomed ? 'none' : 'pan-y', cursor: zoomed ? 'grab' : undefined }}
            onPointerDown={pDown} onPointerMove={pMove} onPointerUp={pUp} onPointerCancel={pUp} onDoubleClick={() => setVb(FIT)}
            onClickCapture={(e) => { if (ptr.current.moved) { e.stopPropagation(); ptr.current.moved = false; } }} role="group" aria-label="Cooling plant: equipment, lines, temperatures and status; select equipment for its operating details" className={tip ? 'bm-dim' : ''}>
            <Defs />
            {v.kind === 'wc' ? <WcPlant v={v} L={L} pre={pre} T={T} F={F} /> : <AcPlant v={v} L={L} pre={pre} T={T} F={F} />}
            <WsNotes v={v} />
            {v.amb && labels !== 'min' && <g>
              <rect x="960" y="40" width="176" height="62" fill="#24282d" stroke="#5d656e" />
              <rect x="972" y="50" width="8" height="34" rx="4" fill="#e8ebef" stroke="#111" /><rect x="974" y="62" width="4" height="20" fill="#e53935" /><circle cx="976" cy="88" r="7" fill="#e53935" stroke="#111" />
              <text className="bm-lbl" x="992" y="56">{v.ambT}</text>
              <text className="bm-sm" x="992" y="74">Dry-bulb</text><text className="bm-tmp" x="1128" y="74" textAnchor="end" fill="#fff">{fmtT(v.amb.db)}</text>
              {v.amb.wb != null && <><text className="bm-sm" x="992" y="92">Wet-bulb</text><text className="bm-tmp" x="1128" y="92" textAnchor="end" fill="#fff">{fmtT(v.amb.wb)}</text></>}
            </g>}
          </svg>
        </div>
        <div className="bm-bar">
  <div className="bm-key" aria-hidden="true"><span><i className="k-on" />running</span><span><i className="k-off" />off</span><span><i className="k-flow" />active flow</span><span><i className="k-idle" />no flow</span></div>
          <span className="bm-zoom bm-zbr" role="group" aria-label="Zoom the plant drawing">
            <button type="button" onClick={() => zoomMid(1 / 1.4)} disabled={!zoomed} aria-label="Zoom out">−</button>
            <output aria-live="polite">{Math.round((W0 / vb.w) * 100)} %</output>
            <button type="button" onClick={() => zoomMid(1.4)} disabled={vb.w <= W0 / ZMAX + 0.5} aria-label="Zoom in">+</button>
            <button type="button" onClick={() => setVb(FIT)} disabled={!zoomed} aria-label="Fit the whole drawing">Fit</button>
          </span>
        </div>
        <details className="bm-det">
          <summary>Technical details<small>{v.detT || 'operating values of every item'}</small></summary>
          <div className="bm-side">{v.panels.map((p) => (
            <div className="bm-box" key={p.t}><h3>{p.t}</h3><table><tbody>{p.rows.filter(Boolean).map(([kk, val, dot]) => (
              <tr key={kk}><td>{kk}</td><td>{val}{dot != null && <span className={`bm-dot ${dot ? 'on' : 'off'}`} />}</td></tr>))}</tbody></table></div>))}</div>
        </details>
      </div>
      </BmCtx.Provider>);
  }
  return (
    <div className={`bm${still ? ' bm-still' : ''}`}>
      <div className="bm-side">
        {v.panels.map((p) => (
          <div className="bm-box" key={p.t}><h3>{p.t}</h3><table><tbody>{p.rows.filter(Boolean).map(([k, val, dot]) => (
            <tr key={k}><td>{k}</td><td>{val}{dot != null && <span className={`bm-dot ${dot ? 'on' : 'off'}`} />}</td></tr>))}</tbody></table></div>))}
        <div className="bm-box bm-legend"><span><span className="bm-dot on" />ON</span><span><span className="bm-dot off" />OFF</span></div>
      </div>
      <div className="bm-graphic" id="bm-graphic">
        <div className="bm-ctl"><button type="button" onClick={() => setPaused(!paused)} aria-pressed={!paused}>{paused ? 'Play flow' : 'Pause flow'}</button><span className="bm-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => zoomMid(1 / 1.4)} disabled={!zoomed} aria-label="Zoom out">−</button>
            <output aria-live="polite">{Math.round((W0 / vb.w) * 100)} %</output>
            <button type="button" onClick={() => zoomMid(1.4)} disabled={vb.w <= W0 / ZMAX + 0.5} aria-label="Zoom in">+</button>
            <button type="button" onClick={() => setVb(FIT)} disabled={!zoomed}>Fit</button>
          </span>
          <span>Hover or tap a line for details · Ctrl + wheel or pinch to zoom{zoomed ? ', drag to move' : ''} · double-click to fit</span></div>
        {tip && tipBox && <div className="bm-tip" style={tipBox}><b>{tip.t[0]}</b>{tip.t.slice(1).filter(Boolean).join(' · ')}</div>}
        <svg ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} style={{ touchAction: zoomed ? 'none' : 'pan-y', cursor: zoomed ? 'grab' : undefined }}
          onPointerDown={pDown} onPointerMove={pMove} onPointerUp={pUp} onPointerCancel={pUp} onDoubleClick={() => setVb(FIT)}
          onClickCapture={(e) => { if (ptr.current.moved) { e.stopPropagation(); ptr.current.moved = false; } }} role="img" aria-label="Cooling plant: equipment, lines, temperatures and status" className={tip ? 'bm-dim' : ''}>
          <Defs />
          {v.kind === 'tank' ? <TankPlant v={v} L={L} T={T} F={F} /> : v.kind === 'wc' ? <WcPlant v={v} L={L} pre={pre} T={T} F={F} /> : <AcPlant v={v} L={L} pre={pre} T={T} F={F} />}
          {v.power && <g>
            <rect x="930" y="40" width="206" height="62" fill="#24282d" stroke="#5d656e" />
            <path d="M950 52 l-8 18 h8 l-4 16 l12 -22 h-8 l4 -12 z" fill={v.power.ok ? '#f0c419' : '#e2672f'} stroke="#111" />
            <text className="bm-lbl" x="966" y="56">Power supply</text>
            <text className="bm-tmp" x="966" y="76" fill="#fff">{v.power.src}</text>
            <text className="bm-sm" x="966" y="93">{v.power.note}</text>
          </g>}
          {v.amb && <g>
            <rect x="960" y="40" width="176" height="62" fill="#24282d" stroke="#5d656e" />
            <rect x="972" y="50" width="8" height="34" rx="4" fill="#e8ebef" stroke="#111" /><rect x="974" y="62" width="4" height="20" fill="#e53935" /><circle cx="976" cy="88" r="7" fill="#e53935" stroke="#111" />
            <text className="bm-lbl" x="992" y="56">{v.ambT}</text>
            <text className="bm-sm" x="992" y="74">Dry-bulb</text><text className="bm-tmp" x="1128" y="74" textAnchor="end" fill="#fff">{fmtT(v.amb.db)}</text>
            {v.amb.wb != null && <><text className="bm-sm" x="992" y="92">Wet-bulb</text><text className="bm-tmp" x="1128" y="92" textAnchor="end" fill="#fff">{fmtT(v.amb.wb)}</text></>}
          </g>}
        </svg>
      </div>
    </div>);
}

// workspace: operating mode (upper left) and, in Engineering, the plant figures under it
function WsNotes({ v }) {
  const { mode } = useBm(), lb = v.lab || {}; if (mode === 'min' || !lb.mode) return null;
  const w = 14 + lb.mode.length * 7.4;
  return (<g>
    <rect x="22" y="38" width={w} height="22" fill="#14303f" stroke="#3f88b5" />
    <text className="bm-mode" x="29" y="54">{lb.mode.toUpperCase()}</text>
    <Val x={22} y={78} t={lb.plant} lvl="eng" />
    <Val x={22} y={94} t={lb.plant2} lvl="eng" />
  </g>);
}

// CDU cabinet (liquid loop) or fan wall (air loop), shared by both layouts
function Hall({ v }) {
  return (<g>
    {v.air ? <><rect x="66" y="214" width="44" height="200" fill="url(#bm-metalH)" stroke="#222" strokeWidth="1.3" />{[260, 330].map((y) => <Fan key={y} x={88} y={y} s={1.3} on />)}</>
      : <><rect x="66" y="214" width="44" height="200" fill="url(#bm-metalH)" stroke="#222" strokeWidth="1.3" /><line x1="88" y1="219" x2="88" y2="409" stroke="#8a929b" />
        <rect x="70" y="220" width="15" height="10" fill="#163126" stroke="#111" /><rect x="91" y="238" width="15" height="80" fill="#d8dde2" stroke="#666" />
        <g stroke="#9aa2ab"><line x1="95" y1="242" x2="95" y2="314" /><line x1="99" y1="242" x2="99" y2="314" /><line x1="103" y1="242" x2="103" y2="314" /></g>
        <g stroke="#6d757e" strokeWidth="2"><line x1="70" y1="350" x2="85" y2="350" /><line x1="70" y1="360" x2="85" y2="360" /><line x1="70" y1="370" x2="85" y2="370" /></g></>}
    <Lbl x={60} y={200} t={v.hallT} on />
    <Hot k="pts" x={56} y={186} w={64} h={234} label={v.air ? 'Fan walls' : 'CDUs'} />
    <Val x={60} y={436} t={v.lab?.hall} lvl="eng" />
  </g>);
}
const Zones = ({ split }) => (<g>
  <text className="bm-zone" x="22" y="26">DATA HALL</text><text className="bm-zone" x="252" y="26">PLANT ROOM</text><text className="bm-zone" x={split + 16} y="26">OUTDOORS</text>
  <line x1="230" y1="12" x2="230" y2="578" stroke="#454c54" strokeWidth="2" /><line x1={split} y1="12" x2={split} y2="578" stroke="#454c54" strokeWidth="2" />
</g>);
// P-1 on the chilled-water supply with its discharge loop over the motor, back into the CDUs
const SupplyP1 = ({ v, L, T, F }) => (<g>
  {L('M330 451 V436 H262 V470 H150 V400 H110', 'cold', true, ['Chilled-water supply to the ' + (v.air ? 'fan walls' : 'CDUs') + ' (P-1)', fmtT(T.sup), fmtF(F.loop)])}
  <Pump x={330} y={470} /><Lbl x={294} y={506} t="P-1" on />
  <Chev x={206} y={470} r={180} c="cold" /><Tmp x={160} y={462} v={T.sup} c="cold" />
  <Val x={160} y={490} t={v.lab?.fSup} lvl="eng" c={TXT.cold} />
  <Val x={264} y={524} t={v.lab?.p1} /><Val x={264} y={540} t={v.lab?.p1E} lvl="eng" /><Val x={264} y={540} dy="1.25em" t={v.lab?.p1E2} lvl="eng" />
  <Hot k="p1" x={276} y={440} w={72} h={72} label="Loop pump P-1" />
</g>);

// water-cooled plants: plate HX-1 for free cooling, chillers with condenser and evaporator shells, condenser water to the outdoor unit
function WcPlant({ v, L, pre, T, F }) {
  const vt = useVt(), { ws } = useBm(), lb = v.lab || {};
  const tower = v.id === 'wcc' || v.id === 'hyb', hyb = v.id === 'hyb', inY = tower ? 330 : 320, outD = tower ? 'M956 486 H930 V520 H900' : 'M962 374 H930 V520 H900';
  // hybrid: dry coolers in series ahead of the towers; tower bypass V-5 when the dry section alone does the duty
  const dcOn = hyb && v.cwOn && (v.dcOn ?? v.fanOn), twOn = v.cwOn && (hyb ? (v.twOn ?? v.wet) : v.fanOn);
  return (<g>
    <Zones split={896} />
    {L('M110 232 H320', 'warm', true, ['Loop return to HX-1', fmtT(T.ret), fmtF(F.loop)])}
    {L('M320 316 H296 V400 H520', pre, true, ['Loop after HX-1', fmtT(T.mid), fmtF(F.loop)])}
    {L('M520 400 H610 V314', pre, v.chOn, ['Loop to the evaporator', fmtT(T.mid), v.chOn ? fmtF(F.loop) : ''])}
    {L('M700 314 V470 H640', 'cold', v.chOn, ['Chilled water leaving the evaporator', fmtT(T.sup), v.chOn ? fmtF(F.loop) : ''])}
    {L('M520 400 V440 H640 V470', pre, v.cbOn, ['Chiller bypass (V-2)', v.cbOn ? 'open' : 'closed'], 4)}
    {L('M640 470 H344', 'cold', true, ['Chilled water to P-1', fmtT(T.sup), fmtF(F.loop)])}
    <circle cx="520" cy="400" r="4.5" fill={COL[pre]} stroke="#111" /><circle cx="640" cy="470" r="4.5" fill={COL.cold} stroke="#111" />
    <Valve x={580} y={440} /><Lbl x={598} y={428} t={vt('V-2', v.cbOn)} on={v.cbOn} />
    {/* evaporator isolation V-6: closed with the chillers off, so the loop goes through the bypass V-2 only */}
    <Valve x={562} y={400} /><Lbl x={496} y={390} t={vt('V-6', v.chOn)} on={v.chOn} />
    <SupplyP1 v={v} L={L} T={T} F={F} />
    {/* condenser water: return header from HX-1 and the condenser, supply header through P-2 */}
    {L('M364 228 H384 V80 H820', 'cw', v.hxOn, ['Condenser water leaving HX-1', fmtT(T.cwHX), fmtF(F.cwHX)])}
    {L('M720 258 H820 V80', 'cw', v.chOn, ['Condenser water leaving the condenser', fmtT(T.cwCond), fmtF(F.cwCond)])}
    {hyb ? <>
      {L('M820 80 H870 V165 H905', 'cw', v.cwOn, ['Condenser water to the dry coolers (mixed)', fmtT(T.cwMix), fmtF(F.cw)])}
      {L('M905 195 H885 V250', 'cw', v.cwOn, ['Condenser water leaving the dry coolers', '', fmtF(F.cw)])}
      {L('M885 250 V330 H970', 'cw', twOn, ['Condenser water to the cooling towers', '', twOn ? fmtF(F.cw) : ''])}
      {L('M885 250 H918 V486', 'cwc', v.cwOn && !twOn, ['Tower bypass (V-5)', v.cwOn && !twOn ? 'open' : 'closed'], 4)}
      {L('M956 486 H918', 'cwc', twOn, ['Condenser water from the cooling towers', fmtT(T.cwS), twOn ? fmtF(F.cw) : ''])}
      {L('M918 486 V520 H900', 'cwc', v.cwOn, ['Condenser water to P-2', fmtT(T.cwS), fmtF(F.cw)])}
      <circle cx="885" cy="250" r="4.5" fill={COL.cw} stroke="#111" /><circle cx="918" cy="486" r="4.5" fill={COL.cwc} stroke="#111" />
      <Valve x={918} y={380} vert /><Lbl x={926} y={410} t={vt('V-5', v.cwOn && !twOn)} on={v.cwOn && !twOn} />
      <Coil x={905} y={150} w={90} h={60} on={dcOn} /><Lbl x={905} y={116} t="Dry coolers" on={dcOn} /><Hot k="out" x={898} y={104} w={104} h={116} label="Dry coolers" />
    </> : <>
      {L(`M820 80 H870 V${inY} H${tower ? 970 : 962}`, 'cw', v.cwOn, ['Condenser water to the ' + v.outT.toLowerCase() + ' (mixed)', fmtT(T.cwMix), fmtF(F.cw)])}
      {L(outD, 'cwc', v.cwOn, ['Condenser water from the ' + v.outT.toLowerCase(), fmtT(T.cwS), fmtF(F.cw)])}
    </>}
    {L('M886 501 V500 H812 V520 H790', 'cwc', v.cwOn, ['Condenser-water supply (P-2)', fmtT(T.cwS), fmtF(F.cw)])}
    {L('M790 520 V276 H720', 'cwc', v.chOn, ['Condenser water to the condenser', fmtT(T.cwS), fmtF(F.cwCond)])}
    <rect x="383" y="391" width="18" height="18" fill="#2f343a" /><rect x="383" y="461" width="18" height="18" fill="#2f343a" />
    {L('M790 520 H392 V316 H364', 'cwc', v.hxOn, ['Condenser water to HX-1', fmtT(T.cwS), fmtF(F.cwHX)])}
    <circle cx="820" cy="80" r="5" fill={COL.cw} stroke="#111" /><circle cx="790" cy="520" r="5" fill={COL.cwc} stroke="#111" />
    {/* condenser-water control valves: V-3 to HX-1 (free cooling, sets its share of the flow), V-4 to the chiller condensers */}
    <Valve x={480} y={520} /><Lbl x={466} y={548} t={vt('V-3', v.hxOn)} on={v.hxOn} />
    <Valve x={790} y={440} vert /><Lbl x={800} y={468} t={vt('V-4', v.chOn)} on={v.chOn} />
    <Pump x={886} y={520} /><Lbl x={834} y={552} t="P-2" on={v.cwOn} />
    <Val x={834} y={568} t={lb.p2} /><Val x={834} y={584} t={lb.p2E} lvl="eng" />
    <Hot k="p2" x={830} y={494} w={76} h={64} label="Condenser pump P-2" />
    <Hot k="mode" x={300} y={186} w={80} h={156} label="Free-cooling heat exchanger HX-1" />
    <Hall v={v} />
    {/* plate heat exchanger HX-1 */}
    <g className={v.hxOn ? '' : 'bm-off'}>
      <rect x="315" y="204" width="54" height="5" fill="#2d3339" stroke="#111" />
      <rect x="320" y="209" width="8" height="122" fill="#3f6d9e" stroke="#11263d" /><rect x="356" y="209" width="8" height="122" fill="#3f6d9e" stroke="#11263d" />
      <rect x="328" y="214" width="28" height="112" fill="url(#bm-metalH)" stroke="#444" />
      <g stroke="#7f8790">{[332, 336, 340, 344, 348, 352].map((k) => <line key={k} x1={k} y1="216" x2={k} y2="324" />)}</g>
      <rect x="317" y="331" width="50" height="6" fill="#2d3339" />
    </g>
    <Lbl x={315} y={194} t="HX-1" on={v.hxOn} />
    {/* water-cooled chiller: condenser and evaporator shells attached, compressor on top */}
    <g className={v.chOn ? '' : 'bm-off'}>
      <rect x="590" y="250" width="130" height="32" rx="15" fill="url(#bm-metal)" stroke="#222" strokeWidth="1.3" />
      <rect x="590" y="282" width="130" height="32" rx="15" fill="url(#bm-metal)" stroke="#222" strokeWidth="1.3" />
      <rect x="598" y="250" width="6" height="64" fill="#9aa2ab" /><rect x="706" y="250" width="6" height="64" fill="#9aa2ab" />
      <text x="655" y="270" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#3b4148" letterSpacing="1">CONDENSER</text>
      <text x="655" y="302" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#3b4148" letterSpacing="1">EVAPORATOR</text>
      <circle cx="626" cy="235" r="11" fill="url(#bm-metal)" stroke="#222" /><rect x="636" y="226" width="46" height="18" rx="4" fill="url(#bm-motor)" stroke="#222" />
      <g stroke="#59616a">{[644, 651, 658, 665, 672].map((k) => <line key={k} x1={k} y1="228" x2={k} y2="242" />)}</g>
      <rect x="612" y="244" width="76" height="6" fill="#3d444b" />
    </g>
    <Lbl x={590} y={208} t="Chillers" on={v.chOn} />
    <Val x={590} y={190} t={lb.ch} /><Val x={590} y={174} t={lb.chE} lvl="eng" />
    <Hot k="ch" x={584} y={196} w={142} h={124} label="Chillers" />
    {/* outdoor unit */}
    {tower ? <Tower on={twOn} wet={v.wet} /> : <Coil x={962} y={300} w={96} h={90} on={v.fanOn} pads={v.id === 'adia'} wet={v.wet} />}
    <Lbl x={956} y={tower ? (ws ? 212 : 226) : 230} t={v.outT} on={hyb ? twOn : v.fanOn} />
    <Val x={956} y={tower ? 230 : 248} t={lb.out} />
    <Hot k="out" x={950} y={tower ? 198 : 216} w={110} h={tower ? 284 : 190} label={v.outT} />
    {v.water && <>
      {L(tower ? 'M1140 440 H1096 V481 H1056' : 'M1140 345 H1066', 'mk', v.water.make > 0, ['Make-up water', '', v.water.mkT], 3.5)}
      {tower && <Valve x={1076} y={481} />}
      {ws ? <WsWater v={v} tower={tower} /> : <>{tower ? <><text className="bm-sm" x="1138" textAnchor="end" y="416">Make-up</text><text className="bm-sm" x="1138" textAnchor="end" y="430">{v.water.mkT}</text></>
        : <text className="bm-sm" x="1138" textAnchor="end" y="337">Make-up {v.water.mkT}</text>}</>}
      {tower && <>{L('M1044 492 V540 H1140', 'mk', v.water.blow > 0, ['Blowdown to drain', '', v.water.blT], 3)}{!ws && <text className="bm-sm" x="1138" textAnchor="end" y="558">Blowdown {v.water.blT}</text>}</>}
      {v.water.evap > 0 && <g className="bm-vap" stroke="#cfe9f7" strokeWidth="2" fill="none" strokeLinecap="round">{[994, 1006, 1018].map((k) => <path key={k} d={`M${k} ${tower ? 268 : 270} q4 -6 0 -12 q-4 -6 0 -12`} />)}</g>}
      {!ws && <><text className="bm-sm" x="1030" y={tower ? 252 : 252}>Evaporation</text><text className="bm-sm" x="1030" y={tower ? 265 : 265}>{v.water.evT}</text></>}
    </>}
    {/* flow arrows and temperatures */}
    <Chev x={200} y={232} c="warm" /><Chev x={460} y={400} c={pre} />{v.chOn && <Chev x={610} y={360} r={-90} c={pre} />}{v.chOn && <Chev x={700} y={380} r={90} c="cold" />}<Chev x={560} y={470} r={180} c="cold" />
    {v.hxOn && <Chev x={384} y={150} r={-90} c="cw" />}{v.cwOn && <><Chev x={600} y={80} c="cw" /><Chev x={870} y={hyb ? 122 : 190} r={90} c="cw" /><Chev x={600} y={520} r={180} c="cwc" /></>}{v.chOn && <><Chev x={760} y={258} c="cw" /><Chev x={790} y={380} r={-90} c="cwc" /></>}{v.hxOn && <Chev x={392} y={360} r={-90} c="cwc" />}
    <Tmp x={130} y={224} v={T.ret} c="warm" /><Tmp x={414} y={392} v={T.mid} c={pre} /><Tmp x={708} y={370} v={v.chOn ? T.sup : null} c="cold" />
    <Val x={130} y={252} t={lb.fLoop} lvl="eng" c={TXT.warm} />{v.cwOn && <Val x={560} y={540} t={lb.fCw} lvl="eng" c={TXT.cwc} />}
    {v.hxOn && <Val x={392} y={140} dy="1.4em" t={lb.fHX} lvl="eng" c={TXT.cw} />}{v.chOn && <Val x={730} y={250} dy="-1.35em" t={lb.fCond} lvl="eng" c={TXT.cw} />}
    {v.hxOn && <Tmp x={392} y={140} v={T.cwHX} c="cw" />}{v.chOn && <Tmp x={730} y={250} v={T.cwCond} c="cw" />}
    {v.cwOn && <text className="bm-tmp" x={hyb ? 724 : 876} y={hyb ? 72 : inY - 10} fill={TXT.cw}>{fmtT(T.cwMix)}{T.cwMix != null && isFinite(T.cwMix) ? ' mixed' : ''}</text>}
    {v.cwOn && <Tmp x={560} y={512} v={T.cwS} c="cwc" />}
  </g>);
}

// air-cooled plants: packaged chillers outdoors; free-cooling dry coolers on the loop through the 3-way valve V-1
function AcPlant({ v, L, pre, T, F }) {
  const fc = v.fc, vt = useVt(), lb = v.lab || {};
  return (<g>
    <Zones split={520} />
    {fc ? <>
      {L('M110 232 H370', 'warm', true, ['Loop return to V-1', fmtT(T.ret), fmtF(F.loop)])}
      {L('M390 232 H600 V270 H640', 'warm', v.hxOn, ['Loop to the dry coolers', fmtT(T.ret), v.hxOn ? fmtF(F.loop) : ''])}
      {L('M380 222 V150 H800 V380', 'warm', v.byOn, ['V-1 bypass to the chillers', fmtT(T.ret), v.byOn ? fmtF(F.loop) : ''])}
      {L('M640 312 H610 V380 H800', pre, v.hxOn, ['Loop leaving the dry coolers', fmtT(T.mid), v.hxOn ? fmtF(F.loop) : ''])}
      <Valve3 x={380} y={232} /><Lbl x={338} y={276} t={vt('V-1', v.hxOn)} on={v.hxOn} /><Hot k="mode" x={360} y={212} w={40} h={46} label="Free-cooling valve V-1" />
      <Coil x={640} y={250} w={120} h={80} on={v.hxOn} />
      <Lbl x={640} y={214} t="Dry coolers" on={v.hxOn} />
      <Val x={640} y={198} t={lb.dc} />
      <Hot k="dc" x={634} y={200} w={132} h={142} label="Free-cooling dry coolers" />
      <circle cx="800" cy="380" r="4.5" fill={COL[pre]} stroke="#111" />
    </> : L('M110 232 H800 V380', 'warm', true, ['Loop return to the chillers', fmtT(T.ret), fmtF(F.loop)])}
    {L('M800 380 H830', pre, true, null)}
    {L('M830 380 H860', pre, v.chOn, ['Loop to the chillers', fmtT(fc ? T.mid : T.ret), v.chOn ? fmtF(F.loop) : ''])}
    {L('M830 380 V424', pre, v.cbOn, ['Chiller bypass (V-2)', v.cbOn ? 'open' : 'closed'], 4)}
    {L('M860 424 H830', 'cold', v.chOn, ['Chilled water leaving the chillers', fmtT(T.sup), v.chOn ? fmtF(F.loop) : ''])}
    {L('M830 424 H780 V470 H344', 'cold', true, ['Chilled water to P-1', fmtT(T.sup), fmtF(F.loop)])}
    <circle cx="830" cy="380" r="4" fill={COL[pre]} stroke="#111" /><circle cx="830" cy="424" r="4" fill={COL.cold} stroke="#111" />
    <Valve x={830} y={402} vert /><Lbl x={790} y={407} t="V-2" on={v.cbOn} /><Val x={803} y={407} dy="1.2em" t={v.cbOn ? 'open' : 'closed'} lvl="eng" />
    <SupplyP1 v={v} L={L} T={T} F={F} />
    <Hall v={v} />
    <g className={v.chOn ? '' : 'bm-off'}><Coil x={860} y={360} w={150} h={80} on={v.chOn} pads={v.id === 'acad'} wet={v.wet} /></g>
    <Lbl x={860} y={326} t={v.id === 'acad' ? 'Air-cooled chillers + pads' : 'Air-cooled chillers'} on={v.chOn} />
    <Val x={860} y={308} t={lb.ch} /><Val x={860} y={292} t={lb.chE} lvl="eng" /><Val x={860} y={276} t={lb.out} lvl="eng" />
    <Hot k="ch" x={852} y={314} w={166} h={140} label="Air-cooled chillers" />{v.water && <Hot k="pads" x={1012} y={340} w={40} h={80} label="Chiller pads" />}
    {v.tc != null && v.chOn && <text className="bm-tmp" x="870" y="470" fill="#7fe0a8">condensing {v.tc.toFixed(1)} °C</text>}
    {v.water && <>
      {L('M1140 400 H1018', 'mk', v.water.make > 0, ['Pad water', '', v.water.mkT], 3)}
      <text className="bm-sm" x="1020" y="392">Pad water {v.water.mkT}</text>
      {v.water.evap > 0 && <g className="bm-vap" stroke="#cfe9f7" strokeWidth="2" fill="none" strokeLinecap="round">{[1030, 1042].map((k) => <path key={k} d={`M${k} 372 q4 -6 0 -12 q-4 -6 0 -12`} />)}</g>}
    </>}
    <Chev x={200} y={232} c="warm" />{fc && v.hxOn && <><Chev x={500} y={232} c="warm" /><Chev x={610} y={350} r={90} c={pre} /></>}{fc && v.byOn && <Chev x={600} y={150} c="warm" />}<Chev x={600} y={470} r={180} c="cold" />
    <Tmp x={130} y={224} v={T.ret} c="warm" />{fc && v.hxOn && <Tmp x={616} y={356} v={T.mid} c={pre} />}
    <Val x={130} y={252} t={lb.fLoop} lvl="eng" c={TXT.warm} />
  </g>);
}

// workspace: water use of the towers / pads beside the unit (period totals or hourly rates, as calculated); hidden in Minimal
function WsWater({ v, tower }) {
  const { mode } = useBm(); if (mode === 'min') return null; const w = v.water;
  return (<g>
    <Val x={1060} y={tower ? 300 : 410} t="Evaporation" /><Val x={1060} y={tower ? 316 : 426} t={w.evT} c="#cfe9f7" />
    <Val x={1138} y={tower ? 416 : 337} a="end" t={`Make-up ${w.mkT}`} lvl="eng" c="#9fdcff" />
    {tower && <Val x={1138} y={558} a="end" t={`Blowdown ${w.blT}`} lvl="eng" c="#9fdcff" />}
  </g>);
}

// chilled-water storage plant (Peak Shaving Tank, Ride-Through Tank): air-cooled chillers outdoors, a stratified tank between the
// return and supply headers. Discharging: warm return water enters the top, cold water leaves the bottom to the supply.
// Charging: the chillers make more cold water than the load takes; it enters the bottom and pushes warm water out of the top.
function TankPlant({ v, L, T, F }) {
  const k = v.tank, lv = Math.max(0, Math.min(1, k.level)), x = 516, y = 266, w = 88, h = 170, ch = (h - 8) * lv, dis = k.dis > 0, chg = !dis && k.chg > 0;
  const tInfo = (a) => [a, k.flowT || '', ''];
  return (<g>
    <Zones split={820} />
    {L('M110 232 H560', 'warm', true, ['Loop return from the ' + (v.air ? 'fan walls' : 'CDUs'), fmtT(T.ret), fmtF(F.loop)])}
    {L('M560 232 H760 V380 H860', 'warm', v.chOn, ['Return to the chillers', fmtT(T.ret), v.chOn ? fmtF(F.ch) : ''])}
    {L('M860 424 H780 V470 H560', 'cold', v.chOn, ['Chilled water leaving the chillers', fmtT(T.sup), v.chOn ? fmtF(F.ch) : ''])}
    {L('M560 470 H344', 'cold', true, ['Chilled water to P-1', fmtT(T.sup), fmtF(F.loop)])}
    {chg ? <>{L('M560 266 V232', 'warm', true, tInfo('Warm water pushed out of the tank top (charging)'))}{L('M560 470 V436', 'cold', true, tInfo('Cold water into the tank bottom (charging)'))}</>
      : <>{L('M560 232 V266', 'warm', dis, tInfo(dis ? 'Warm return water into the tank top (discharging)' : 'Tank top connection (idle)'))}{L('M560 436 V470', 'cold', dis, tInfo(dis ? 'Cold water from the tank bottom to the supply (discharging)' : 'Tank bottom connection (idle)'))}</>}
    <circle cx="560" cy="232" r="4.5" fill={COL.warm} stroke="#111" /><circle cx="560" cy="470" r="4.5" fill={COL.cold} stroke="#111" />
    <g>
      <rect x={x} y={y} width={w} height={h} rx="8" fill="url(#bm-metalH)" stroke="#222" strokeWidth="1.4" />
      <rect x={x + 4} y={y + 4} width={w - 8} height={h - 8 - ch} rx="4" fill="#b8483f" />
      <rect x={x + 4} y={y + h - 4 - ch} width={w - 8} height={ch} rx="4" fill="#2f6fbf" />
      {lv > 0.01 && lv < 0.99 && <rect x={x + 4} y={y + h - 4 - ch - 3} width={w - 8} height="6" fill="#8a6fa0" opacity=".8" />}
      <text className="bm-tmp" x={x + w / 2} y={y + h / 2 + 5} textAnchor="middle" fill="#fff">{Math.round(lv * 100)} %</text>
      <line x1={x + w + 8} y1={y + 6} x2={x + w + 8} y2={y + h - 6} stroke="#9aa3ad" strokeDasharray="3 3" />
    </g>
    <Lbl x={x + w + 16} y={y + 14} t="TES tank" on={dis || chg} />
    <text className="bm-sm" x={x + w + 16} y={y + 32}>{k.volT}</text>
    <text className="bm-sm" x={x + w + 16} y={y + 48}>{dis ? 'Discharging' : chg ? 'Charging' : 'Holding'}</text>
    {k.rateT && (dis || chg) && <text className="bm-tmp" x={x + w + 16} y={y + 66} fill={dis ? TXT.warm : TXT.cold}>{k.rateT}</text>}
    <Valve x={560} y={453} vert /><Lbl x={578} y={466} t="V-7" on={dis || chg} />
    <SupplyP1 v={v} L={L} T={T} F={F} />
    <Hall v={v} />
    <g className={v.chOn ? '' : 'bm-off'}><Coil x={860} y={360} w={150} h={80} on={v.chOn} /></g>
    <Lbl x={860} y={326} t="Air-cooled chillers" on={v.chOn} />
    {v.chT && <text className="bm-tmp" x="870" y="470" fill={v.chOn ? '#7fe0a8' : '#ffb3aa'}>{v.chT}</text>}
    <Chev x={200} y={232} c="warm" /><Chev x={450} y={470} r={180} c="cold" />
    {dis && <Chev x={560} y={250} r={90} c="warm" />}
    {chg && <Chev x={560} y={250} r={-90} c="warm" />}
    <Tmp x={130} y={224} v={T.ret} c="warm" />
  </g>);
}
