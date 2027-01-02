import { pointInRings } from '../../lib/bm/geom';
// Plan view: original drawing linework against the extracted room geometry, one floor at a time.
// Click a room to select it; the selected surface is drawn heavier (walls as their plan edge, slabs as their polygon).
import { useMemo, useRef, useState, useEffect } from 'react';

import {measurement,closest,nearestEdge} from '../../lib/bm/measure';
import { anchorsFor, placeLabels } from '../../lib/bm/labels';
import { VIEWER_RESIZE } from './ModelNavigation.jsx';
import { FILL, NEEDS_ROOM, ToolRail, ZoomBox, toolHint } from './WorkspaceUi.jsx';
const sourceKey=s=>s.source.file+'|'+s.source.entity;
const COND_FILL = { ac: '#dbe9f6', cooling: '#d5eef0', ventilated: '#eef1d9', heating: '#fbe3cf', special: '#e6dff3', unconditioned: '#eceef1', excluded: '#f3e4e4' };
const COND_SHOW = [['ac', 'Conditioned'], ['cooling', 'Cooling only'], ['heating', 'Heating only'], ['special', 'Special'], ['ventilated', 'Ventilated'], ['unconditioned', 'Unconditioned'], ['excluded', 'Excluded']];

// North arrow: always shown; drag to turn it (0.5° steps) or click to type the angle. The plan itself never rotates;
// orientations of walls and windows (schedules, Excel, gbXML) follow the arrow. Status: detected, assumed (plan up) or set.
function NorthArrow({ north, status, onNorth, v2 }) {
  const [deg, setDeg] = useState(north); const [typing, setTyping] = useState(false); const [val, setVal] = useState('');
  useEffect(() => setDeg(north), [north]);
  const ref = useRef(null), dr = useRef(null);
  const angle = (e) => { const r = ref.current.getBoundingClientRect(); const a = (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI; return Math.round(((a % 360) + 360) % 360 * 2) / 2; };
  const label = status === 'confirmed' ? 'set by you' : status === 'extracted' ? 'from the drawing' : 'assumed: plan up';
  return (
    <div className={'bm-north st-' + (status === 'assumed' ? 'assumed' : 'ok') + (v2 ? ' v2' : '')} title={`True north ${deg}° clockwise from plan up (${label}). Drag to turn, or click to enter the angle.`}>
      <svg ref={ref} viewBox="-20 -20 40 40" width="40" height="40" role="slider" aria-label="True north, degrees clockwise from plan up" aria-valuenow={deg} aria-valuemin={0} aria-valuemax={360} tabIndex={0}
        onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); onNorth(((deg + d * (e.shiftKey ? 15 : 1)) % 360 + 360) % 360); } else if (e.key === 'Enter') { setVal(String(deg)); setTyping(true); } }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dr.current = { moved: false, start: deg }; }}
        onPointerMove={(e) => { if (!dr.current) return; const a = angle(e); if (a !== dr.current.start) dr.current.moved = true; if (dr.current.moved) setDeg(a); }}
        onPointerUp={() => { const d = dr.current; dr.current = null; if (!d) return; if (d.moved) onNorth(deg); else { setVal(String(deg)); setTyping(true); } }}>
        <circle r="18" fill="#fff" stroke="#9aa7b4" strokeWidth="1" />
        {v2 ? <g transform={`rotate(${deg})`}><path d="M0,-11 L6.5,9 L0,5 Z" fill="#0b1a30" /><path d="M0,-11 L-6.5,9 L0,5 Z" fill="#7d8ea6" /></g> : <g transform={`rotate(${deg})`}><path d="M0,-15 L5,4 L0,1 L-5,4 Z" fill={status === 'assumed' ? '#b26b00' : '#0f1b2d'} /><text y="14" fontSize="8" textAnchor="middle" fill="#0f1b2d">N</text></g>}
      </svg>
      <span className="bm-north-v">{v2 ? <>{status === 'assumed' && <i className="bw-dot" />}{deg}°</> : <>{deg}°{status === 'assumed' ? ' assumed' : ''}</>}</span>
      {typing && <form onSubmit={(e) => { e.preventDefault(); const v = parseFloat(val); if (Number.isFinite(v)) onNorth(((v % 360) + 360) % 360); setTyping(false); }}>
        <input autoFocus inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} onBlur={() => setTyping(false)} aria-label="True north angle, degrees" size={5} /> °</form>}
    </div>
  );
}

export default function PlanView({ project, floorId, selSpace, selSurface, onPick, onNorth, views, onCorrection, mark: geoMark, v2, show, banner }) {
  const [mode0, setMode] = useState('both'), mode = v2 ? show.mode : mode0;
  const fillOf = (c) => (v2 ? (show.fills ? FILL[c] || FILL.unconditioned : '#ffffff00') : COND_FILL[c] || COND_FILL.unconditioned);
  const svg = useRef(null);
  const spaces = useMemo(()=>project.building.spaces.filter((s) => s.floorId === floorId),[project,floorId]);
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
  const [vb, update] = useState(()=>views?.current.get(floorId));
  const setVb=v=>{views?.current.set(floorId,v);update(v);};
  const [tool,choose]=useState(''),[marks,mark]=useState([]),[overlay0,setOverlay]=useState(false),[hover,setHover]=useState(null),[box,setBox]=useState([900,600]);
  const overlay=v2?show.walls:overlay0;
  const selected=spaces.find(s=>s.id===selSpace);
  const geometry=project.architecture?.find(a=>a.floorKey===floorId);
  useEffect(()=>{update(views?.current.get(floorId));mark([]);choose('');},[floorId]);
  useEffect(()=>{mark([]);},[selSpace,project]);
  // a geometry finding shown from Model Check: frame it with room around it
  useEffect(()=>{if(geoMark?.floorId!==floorId)return;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const[x,y]of geoMark.rings?[...geoMark.rings,...geoMark.gone||[]].flat():geoMark.ring){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}const m=Math.max(x1-x0,y1-y0,4)*1.5;
    if(v2&&before.current===undefined)before.current=vb||null;
    setVb(v2&&Math.max((x1-x0+2*m)/box[0],(y1-y0+2*m)/box[1])>=Math.max((bb[2]-bb[0])/box[0],(bb[3]-bb[1])/box[1])?null:[x0-m,-(y1+m),x1-x0+2*m,y1-y0+2*m]);},[geoMark,floorId]);
  // V2: closing a preview returns to the view before it
  const before=useRef(undefined);
  useEffect(()=>{if(geoMark||before.current===undefined)return;const v=before.current;before.current=undefined;if(v2)setVb(v||undefined);},[geoMark]);
  useEffect(()=>{if(!geoMark)before.current=undefined;},[floorId]);
  const snaps=useMemo(()=>[...spaces.flatMap(s=>s.rings[0]),...layers.flatMap(l=>l.segs.flatMap(g=>[g.a,g.b]))],[project,floorId]);
  const view = vb || [bb[0], -bb[3], bb[2] - bb[0], bb[3] - bb[1]];
  // plan metres per screen pixel, from the drawing area's real size (the viewBox is fitted inside it)
  useEffect(()=>{const el=svg.current;if(!el||typeof ResizeObserver==='undefined')return;const on=()=>setBox([el.clientWidth||900,el.clientHeight||600]);const ro=new ResizeObserver(on);ro.observe(el);window.addEventListener(VIEWER_RESIZE,on);return()=>{ro.disconnect();window.removeEventListener(VIEWER_RESIZE,on);};},[]);
  const k = Math.max(view[2] / box[0], view[3] / box[1]);
  const P = (p) => `${p[0]},${-p[1]}`;
  const ring = (r) => 'M' + r.map(P).join('L') + 'Z';
  const sels = selSurface ? (selected?.surfaces || []).filter(x=>Array.isArray(selSurface)?selSurface.includes(x.id):x.id===selSurface) : [];
  // At building scale several thousand labels and paths are illegible. Batch by
  // fill until zoomed in and hit-test with the original rings.
  const dense=spaces.length>750 && view[2]>(bb[2]-bb[0])/3 && (!tool||tool==='pan');
  const groups=useMemo(()=>{
    if(!dense)return [];
    const buckets=new Map();
    for(const s of spaces){
      if(!buckets.has(s.conditioning))buckets.set(s.conditioning,[]);
      buckets.get(s.conditioning).push(s.rings.map(ring).join(' '));
    }
    return [...buckets].map(([cond,items])=>[cond,items.join(' ')]);
  },[spaces,dense]);
  // room numbers placed without overlap (selected and hovered rooms first, then larger rooms); more appear on zoom-in
  const anchors=useMemo(()=>anchorsFor(spaces),[spaces]);
  const placed=useMemo(()=>mode==='original'||(v2&&!show.labels)?[]:placeLabels(anchors,(()=>{const cx=view[0]+view[2]/2,cy=-(view[1]+view[3]/2),hw=box[0]*k/2,hh=box[1]*k/2;return [cx-hw,cy-hh,cx+hw,cy+hh];})(),k,{pinned:[selSpace,hover],fontPx:v2?13:11}),[show?.labels,anchors,view[0],view[1],view[2],view[3],k,box[0],box[1],selSpace,hover,mode]);
  const byId=useMemo(()=>new Map(spaces.map(s=>[s.id,s])),[spaces]);
  const drag = useRef(null);
  const toLocal=e=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.current.getScreenCTM().inverse());
    return [p.x,p.y];
  };
  const act=e=>{
    if(!tool||tool==='pan'||drag.current?.moved)return;
    const [x,y]=toLocal(e),p=[x,-y],tol=8/svg.current.getScreenCTM().a;
    const near=closest(p,snaps),at=near.distance<tol?snaps[near.index]:p;
    if(['distance','area','angle'].includes(tool)){
      const limit=tool==='distance'?2:tool==='angle'?3:Infinity;
      mark(marks.length>=limit?[at]:[...marks,at]);return;
    }
    if(!selected){const id=v2&&e.target.dataset.space;if(id)onPick(id);return;}
    const r=selected.rings[0],room=sourceKey(selected);
    const apply=op=>{choose('');mark([]);onCorrection(op,tool+' · '+selected.number+' '+selected.name);};
    if(tool==='merge'){
      const other=spaces.find(s=>s.id===e.target.dataset.space);
      if(other && other!==selected) apply({op:'merge',rooms:[room,sourceKey(other)]});
      return;
    }
    if(tool==='split'){
      // Background symbols can be closer than the intended boundary at Fit zoom.
      const corner=closest(p,r);
      const point=corner.distance<Math.min(tol,.15)?r[corner.index]:p;
      if(!marks.length) mark([point]);else apply({op:'split',room,a:marks[0],b:point});
      return;
    }
    const nearCorner=closest(p,r);
    if(tool==='move'&&!marks.length){if(nearCorner.distance<tol)mark([r[nearCorner.index]]);return;}
    if(tool==='remove'&&nearCorner.distance>=tol)return;
    const i=tool==='insert'?nearestEdge(p,r):tool==='move'?closest(marks[0],r).index:nearCorner.index;
    apply({op:tool,room,ring:0,i,anchor:r[i],next:r[(i+1)%r.length],...(tool==='move'?{to:at}:tool==='insert'?{at}:{})});
  };
  const wheel = (e) => { e.preventDefault(); const [mx, my] = toLocal(e); const f = e.deltaY > 0 ? 1.15 : 1 / 1.15; setVb([mx - (mx - view[0]) * f, my - (my - view[1]) * f, view[2] * f, view[3] * f]); };
  useEffect(() => { const el = svg.current; if (!el) return; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); });
  // Escape leaves the tool (before it restores a maximised viewer)
  useEffect(()=>{if(!v2||!tool)return;const d=svg.current.ownerDocument;const esc=e=>{if(e.key==='Escape'&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){e.stopPropagation();mark([]);choose('');}};d.addEventListener('keydown',esc);return()=>d.removeEventListener('keydown',esc);},[v2,tool]);
  const fitK=Math.max((bb[2]-bb[0])/box[0],(bb[3]-bb[1])/box[1]);
  const zoomBy=f=>setVb([view[0]+view[2]*(1-f)/2,view[1]+view[3]*(1-f)/2,view[2]*f,view[3]*f]);
  const fs=v2?13:11, segCount = layers.reduce((s, l) => s + l.segs.length, 0);
  return (
    <div className={'bm-plan'+(v2?' v2 t-'+(tool||'select'):'')}>
      {!v2&&<><div className="bm-viewbar">
        <span className="bm-seg" role="group" aria-label="Show">
          {[['both', 'Both'], ['original', 'Original'], ['extracted', 'Extracted']].map(([v, l]) => <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}>{l}</button>)}
        </span>
        <span className="bm-legend">
          {COND_SHOW.filter(([c]) => c === 'ac' || c === 'unconditioned' || spaces.some((s) => s.conditioning === c)).map(([c, l]) => <span key={c}><i style={{ background: COND_FILL[c] }} />{l} </span>)}
        </span>
        <button type="button" className="bm-link" onClick={() => setVb(null)}>Fit</button>
      </div>
      <div className="bm-measure">
        <select aria-label="Drawing tools" value={tool} onChange={e=>{mark([]);choose(e.target.value);}}>
          <option value="">Select / pan</option>
          <option value="distance">Distance</option><option value="area">Area</option><option value="angle">Angle</option>
          <optgroup label="Select a room first" disabled={!selected}>
            <option value="split">Split · two points</option><option value="merge">Merge · select neighbour</option>
            <option value="move">Move · corner then target</option><option value="insert">Add corner</option>
            <option value="remove">Remove corner</option><option value="delete">Delete room</option>
          </optgroup>
        </select>
        {tool==='delete'&&selected&&<button onClick={()=>{choose('');onCorrection({op:'delete',room:sourceKey(selected)},'Delete '+selected.number+' '+selected.name);}}>Delete room</button>}
        {geometry&&<label><input type="checkbox" checked={overlay} onChange={()=>setOverlay(!overlay)}/> Walls and openings</label>}
        {!!tool&&<><output>{measurement(tool,marks)}</output><button className="bm-link" onClick={()=>{mark([]);choose('');}}>Done</button></>}
      </div></>}
      {v2&&<>
        <ToolRail tool={tool} choose={t=>{mark([]);choose(t);}} canDelete={!!selected} onDelete={()=>{choose('');onCorrection({op:'delete',room:sourceKey(selected)},'Delete '+selected.number+' '+selected.name);}}/>
        {banner||(!!tool&&tool!=='pan'&&<div className="bw-banner" role="status"><span>{toolHint(tool,selected&&NEEDS_ROOM.includes(tool)?selected.number||selected.name||'this room':'',marks.length)}</span>{measurement(tool,marks)&&<output>{measurement(tool,marks)}</output>}<button type="button" onClick={()=>{mark([]);choose('');}}>Done</button></div>)}
        <ZoomBox pct={Math.round(fitK/k*100)} onZoom={zoomBy} onFit={()=>setVb(null)}/>
      </>}
      <svg onClick={act} ref={svg} viewBox={view.join(' ')} preserveAspectRatio="xMidYMid meet"
        onPointerDown={(e) => { if (e.pointerType === 'touch' && tool !== 'pan') return; drag.current = { x: e.clientX, y: e.clientY, v: view, moved: false }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d) return; const r = svg.current.getBoundingClientRect(); const dx = ((e.clientX - d.x) / r.width) * d.v[2], dy = ((e.clientY - d.y) / r.height) * d.v[3]; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true; setVb([d.v[0] - dx, d.v[1] - dy, d.v[2], d.v[3]]); }}
        onPointerCancel={() => { drag.current = null; }} onPointerUp={() => { setTimeout(() => { drag.current = null; }, 0); }} onPointerLeave={(e) => { if (e.pointerType !== 'touch') drag.current = null; }}>
        {dense&&mode!=='original'&&groups.map(([cond,d])=><path key={cond} d={d} fill={fillOf(cond)} fillRule="evenodd" stroke="#7d8fa0" strokeWidth={0.8*k}
          onClick={e=>{
            if(tool||drag.current?.moved)return;
            const [x,y]=toLocal(e);
            const room=spaces.find(s=>s.conditioning===cond&&pointInRings([x,-y],s.rings));
            if(room)onPick(room.id);
          }}/>)}
        {mode !== 'original' && (dense?(selected?[selected]:[]):spaces).map((s) => (
          <path key={s.id} d={s.rings.map(ring).join(' ')} fillRule="evenodd" fill={fillOf(s.conditioning)} stroke={s.id === selSpace && !v2 ? '#0b5cad' : '#7d8fa0'} strokeWidth={(s.id === selSpace && !v2 ? 2.2 : 0.8) * k}
            data-space={s.id} onClick={() => { if (!tool&&!drag.current?.moved) onPick(s.id); }} onMouseEnter={()=>setHover(s.id)} onMouseLeave={()=>setHover(h=>h===s.id?null:h)} style={v2 && tool ? undefined : { cursor: 'pointer' }}>
            <title>{[s.number, s.name].filter(Boolean).join(' ')} · {s.floorArea.toFixed(2)} m²</title>
          </path>
        ))}
        {mode !== 'extracted' && segCount < 60000 && layers.map((l, i) => (
          <path key={i} d={l.segs.map((g) => `M${P(g.a)}L${P(g.b)}`).join('')} stroke="#2b3a4a" strokeOpacity={mode === 'both' ? 0.55 : 0.9} strokeWidth={0.7 * k} fill="none" pointerEvents="none" />
        ))}
        {v2&&selected&&<path d={selected.rings.map(ring).join(' ')} fillRule="evenodd" fill="#c43210" fillOpacity=".16" stroke="#c43210" strokeWidth={3*k} strokeLinejoin="round" pointerEvents="none"/>}
        <g pointerEvents="none" className="bm-labels">
          {placed.map((a) => {
            const s = byId.get(a.id), on = a.id === selSpace || a.id === hover;
            return <g key={'t' + a.id}>
              <text x={a.at[0]} y={-a.at[1] + 4 * k} fontSize={fs * k} fontWeight={a.id === selSpace ? 700 : 400} textAnchor="middle" fill={a.id === selSpace ? '#0b5cad' : '#0f1b2d'} stroke="#fff" strokeWidth={on ? 3 * k : 0} paintOrder="stroke">{a.text}</text>
              {on && s && <text x={a.at[0]} y={-a.at[1] + (fs + 6) * k} fontSize={(fs - 1) * k} textAnchor="middle" fill="#0f1b2d" stroke="#fff" strokeWidth={3 * k} paintOrder="stroke">{[s.name, s.floorArea.toFixed(1) + ' m²'].filter(Boolean).join(' · ')}</text>}
            </g>;
          })}
        </g>
        {geoMark?.floorId===floorId&&geoMark.rings&&<g pointerEvents="none" className="bw-preview">{geoMark.gone?.length>0&&<path d={geoMark.gone.map(ring).join(' ')} fill={geoMark.rings.length?'none':'#c43210'} fillOpacity=".18" stroke="#c43210" strokeWidth={1.5*k} strokeDasharray={`${4*k} ${4*k}`}/>}<path d={geoMark.rings.map(ring).join(' ')} fill="#6d3fd6" fillOpacity=".22" stroke="#6d3fd6" strokeWidth={2.5*k} strokeDasharray={`${8*k} ${5*k}`}><title>{geoMark.label}</title></path></g>}
        {geoMark?.floorId===floorId&&geoMark.ring&&<path d={ring(geoMark.ring)} fill="#d9480f" fillOpacity="0.18" stroke="#d9480f" strokeWidth={2.5*k} strokeDasharray={`${8*k} ${5*k}`} pointerEvents="none"><title>{geoMark.label}</title></path>}
        {sels.map((sel) => <g key={sel.id}>{sel.kind === 'wall'
          ? <line x1={sel.vertices[0][0]} y1={-sel.vertices[0][1]} x2={sel.vertices[1][0]} y2={-sel.vertices[1][1]} stroke="#d9480f" strokeWidth={5 * k} strokeLinecap="round" />
          : <path d={'M' + sel.vertices.map((v) => `${v[0]},${-v[1]}`).join('L') + 'Z'} fill="#d9480f" fillOpacity="0.25" stroke="#d9480f" strokeWidth={2 * k} />}
        {sel.kind === 'wall' && sel.openings.map((o) => {
          const v0 = sel.vertices[0], v1 = sel.vertices[1], L = Math.hypot(v1[0] - v0[0], v1[1] - v0[1]), u = [(v1[0] - v0[0]) / L, (v1[1] - v0[1]) / L];
          const a = o.t0 - sel.edge.t0, b = a + o.width;
          return <line key={o.id} x1={v0[0] + u[0] * a} y1={-(v0[1] + u[1] * a)} x2={v0[0] + u[0] * b} y2={-(v0[1] + u[1] * b)} stroke={o.type === 'window' ? '#1c7ed6' : o.type === 'door' ? '#5c940d' : '#868e96'} strokeWidth={7 * k} strokeDasharray={o.type === 'passage' ? `${14 * k} ${8 * k}` : undefined} />;
        })}</g>)}
        <g pointerEvents="none">
          {overlay&&geometry&&<>
            <path d={geometry.bodies.map(b=>ring(b.ring)).join(' ')} fill="#64748b" fillOpacity=".35"/>
            {geometry.openings.map(o=><line key={o.id} x1={o.a[0]} y1={-o.a[1]} x2={o.b[0]} y2={-o.b[1]} stroke={o.type==='window'?'#0074cc':o.type==='door'?'#488242':'#cd6200'} strokeWidth={5*k}/>)}
          </>}
          {selected&&['move','remove','insert','split'].includes(tool)&&selected.rings[0].map(([x,y],i)=><circle key={i} cx={x} cy={-y} r={5*k} fill="#0b5cad"/>)}
          {marks.length>1&&<path d={'M'+marks.map(P).join('L')+(tool==='area'?'Z':'')} fill={tool==='area'?'#cf612533':'none'} stroke="#be4b18" strokeWidth={3*k}/>}
          {marks.map(([x,y],i)=><circle key={i} cx={x} cy={-y} r={6*k} fill="#be4b18"/>)}
        </g>
      </svg>
      {onNorth && <NorthArrow north={project.north.deg} status={project.basis.north} onNorth={onNorth} v2={v2} />}
      {!v2 && !layers.length && <p className="bm-note">No original linework for this floor.</p>}
    </div>
  );
}
