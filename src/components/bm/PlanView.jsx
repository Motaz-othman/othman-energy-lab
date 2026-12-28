// Plan view: original drawing linework against the extracted room geometry, one floor at a time.
// Click a room to select it; the selected surface is drawn heavier (walls as their plan edge, slabs as their polygon).
import { useMemo, useRef, useState, useEffect } from 'react';

const COND_FILL = { ac: '#dbe9f6', cooling: '#d5eef0', ventilated: '#eef1d9', unconditioned: '#eceef1', excluded: '#f3e4e4' };

// North arrow: always shown; drag to turn it (0.5° steps) or click to type the angle. The plan itself never rotates;
// orientations of walls and windows (schedules, Excel, gbXML) follow the arrow. Status: detected, assumed (plan up) or set.
function NorthArrow({ north, status, onNorth }) {
  const [deg, setDeg] = useState(north); const [typing, setTyping] = useState(false); const [val, setVal] = useState('');
  useEffect(() => setDeg(north), [north]);
  const ref = useRef(null), dr = useRef(null);
  const angle = (e) => { const r = ref.current.getBoundingClientRect(); const a = (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI; return Math.round(((a % 360) + 360) % 360 * 2) / 2; };
  const label = status === 'confirmed' ? 'set by you' : status === 'extracted' ? 'from the drawing' : 'assumed: plan up';
  return (
    <div className={'bm-north st-' + (status === 'assumed' ? 'assumed' : 'ok')} title={`True north ${deg}° clockwise from plan up (${label}). Drag to turn, or click to enter the angle.`}>
      <svg ref={ref} viewBox="-20 -20 40 40" width="40" height="40" role="slider" aria-label="True north, degrees clockwise from plan up" aria-valuenow={deg} aria-valuemin={0} aria-valuemax={360} tabIndex={0}
        onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); onNorth(((deg + d * (e.shiftKey ? 15 : 1)) % 360 + 360) % 360); } else if (e.key === 'Enter') { setVal(String(deg)); setTyping(true); } }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dr.current = { moved: false, start: deg }; }}
        onPointerMove={(e) => { if (!dr.current) return; const a = angle(e); if (a !== dr.current.start) dr.current.moved = true; if (dr.current.moved) setDeg(a); }}
        onPointerUp={() => { const d = dr.current; dr.current = null; if (!d) return; if (d.moved) onNorth(deg); else { setVal(String(deg)); setTyping(true); } }}>
        <circle r="18" fill="#fff" stroke="#9aa7b4" strokeWidth="1" />
        <g transform={`rotate(${deg})`}><path d="M0,-15 L5,4 L0,1 L-5,4 Z" fill={status === 'assumed' ? '#b26b00' : '#0f1b2d'} /><text y="14" fontSize="8" textAnchor="middle" fill="#0f1b2d">N</text></g>
      </svg>
      <span className="bm-north-v">{deg}°{status === 'assumed' ? ' assumed' : ''}</span>
      {typing && <form onSubmit={(e) => { e.preventDefault(); const v = parseFloat(val); if (Number.isFinite(v)) onNorth(((v % 360) + 360) % 360); setTyping(false); }}>
        <input autoFocus inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} onBlur={() => setTyping(false)} aria-label="True north angle, degrees" size={5} /> °</form>}
    </div>
  );
}

export default function PlanView({ project, floorId, selSpace, selSurface, onPick, onNorth }) {
  const [mode, setMode] = useState('both');
  const svg = useRef(null);
  const spaces = project.building.spaces.filter((s) => s.floorId === floorId);
  const layers = project.drawing.filter((d) => d.floorKey === floorId);
  const bb = useMemo(() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
    spaces.forEach((s) => s.rings[0].forEach(add));
    if (!Number.isFinite(x0)) layers.forEach((l) => l.segs.forEach((g) => { add(g.a); add(g.b); }));
    if (!Number.isFinite(x0)) return [0, 0, 10, 10];
    const m = Math.max(x1 - x0, y1 - y0) * 0.06 + 0.5;
    return [x0 - m, y0 - m, x1 + m, y1 + m];
  }, [project, floorId]);
  const [vb, setVb] = useState(null);
  useEffect(() => setVb(null), [floorId, project]);
  const view = vb || [bb[0], -bb[3], bb[2] - bb[0], bb[3] - bb[1]];
  const k = view[2] / 900;   // metres per screen px (approx.)
  const P = (p) => `${p[0]},${-p[1]}`;
  const ring = (r) => 'M' + r.map(P).join('L') + 'Z';
  const sel = selSurface && project.building.spaces.flatMap((s) => s.surfaces).find((x) => x.id === selSurface);
  const drag = useRef(null);
  const toLocal = (e) => { const r = svg.current.getBoundingClientRect(); return [view[0] + ((e.clientX - r.left) / r.width) * view[2], view[1] + ((e.clientY - r.top) / r.height) * view[3]]; };
  const wheel = (e) => { e.preventDefault(); const [mx, my] = toLocal(e); const f = e.deltaY > 0 ? 1.15 : 1 / 1.15; setVb([mx - (mx - view[0]) * f, my - (my - view[1]) * f, view[2] * f, view[3] * f]); };
  useEffect(() => { const el = svg.current; if (!el) return; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); });
  const segCount = layers.reduce((s, l) => s + l.segs.length, 0);
  return (
    <div className="bm-plan">
      <div className="bm-viewbar">
        <span className="bm-seg" role="group" aria-label="Show">
          {[['both', 'Both'], ['original', 'Original'], ['extracted', 'Extracted']].map(([v, l]) => <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}>{l}</button>)}
        </span>
        <span className="bm-legend">
          <i style={{ background: COND_FILL.ac }} />Conditioned <i style={{ background: COND_FILL.ventilated }} />Ventilated <i style={{ background: COND_FILL.unconditioned }} />Unconditioned <i style={{ background: COND_FILL.excluded }} />Excluded
        </span>
        <button type="button" className="bm-link" onClick={() => setVb(null)}>Fit</button>
      </div>
      <svg ref={svg} viewBox={view.join(' ')} preserveAspectRatio="xMidYMid meet"
        onMouseDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, v: view, moved: false }; }}
        onMouseMove={(e) => { const d = drag.current; if (!d) return; const r = svg.current.getBoundingClientRect(); const dx = ((e.clientX - d.x) / r.width) * d.v[2], dy = ((e.clientY - d.y) / r.height) * d.v[3]; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true; setVb([d.v[0] - dx, d.v[1] - dy, d.v[2], d.v[3]]); }}
        onMouseUp={() => { setTimeout(() => { drag.current = null; }, 0); }} onMouseLeave={() => { drag.current = null; }}>
        {mode !== 'original' && spaces.map((s) => (
          <path key={s.id} d={s.rings.map(ring).join(' ')} fillRule="evenodd" fill={COND_FILL[s.conditioning]} stroke={s.id === selSpace ? '#0b5cad' : '#7d8fa0'} strokeWidth={(s.id === selSpace ? 2.2 : 0.8) * k}
            onClick={() => { if (!drag.current?.moved) onPick(s.id); }} style={{ cursor: 'pointer' }}>
            <title>{[s.number, s.name].filter(Boolean).join(' ')} · {s.floorArea.toFixed(2)} m²</title>
          </path>
        ))}
        {mode !== 'extracted' && segCount < 60000 && layers.map((l, i) => (
          <path key={i} d={l.segs.map((g) => `M${P(g.a)}L${P(g.b)}`).join('')} stroke="#2b3a4a" strokeOpacity={mode === 'both' ? 0.55 : 0.9} strokeWidth={0.7 * k} fill="none" pointerEvents="none" />
        ))}
        {mode !== 'original' && spaces.map((s) => {
          const c = s.rings[0].reduce((a, p) => [a[0] + p[0] / s.rings[0].length, a[1] + p[1] / s.rings[0].length], [0, 0]);
          return <text key={'t' + s.id} x={c[0]} y={-c[1]} fontSize={11 * k} textAnchor="middle" fill="#0f1b2d" pointerEvents="none">{s.number}</text>;
        })}
        {sel && (sel.kind === 'wall'
          ? <line x1={sel.vertices[0][0]} y1={-sel.vertices[0][1]} x2={sel.vertices[1][0]} y2={-sel.vertices[1][1]} stroke="#d9480f" strokeWidth={5 * k} strokeLinecap="round" />
          : <path d={'M' + sel.vertices.map((v) => `${v[0]},${-v[1]}`).join('L') + 'Z'} fill="#d9480f" fillOpacity="0.25" stroke="#d9480f" strokeWidth={2 * k} />)}
        {sel && sel.kind === 'wall' && sel.openings.map((o) => {
          const v0 = sel.vertices[0], v1 = sel.vertices[1], L = Math.hypot(v1[0] - v0[0], v1[1] - v0[1]), u = [(v1[0] - v0[0]) / L, (v1[1] - v0[1]) / L];
          const a = o.t0 - sel.edge.t0, b = a + o.width;
          return <line key={o.id} x1={v0[0] + u[0] * a} y1={-(v0[1] + u[1] * a)} x2={v0[0] + u[0] * b} y2={-(v0[1] + u[1] * b)} stroke={o.type === 'window' ? '#1c7ed6' : o.type === 'door' ? '#5c940d' : '#868e96'} strokeWidth={7 * k} strokeDasharray={o.type === 'passage' ? `${14 * k} ${8 * k}` : undefined} />;
        })}
      </svg>
      {onNorth && <NorthArrow north={project.north.deg} status={project.basis.north} onNorth={onNorth} />}
      {!layers.length && <p className="bm-note">No original linework for this floor.</p>}
    </div>
  );
}
