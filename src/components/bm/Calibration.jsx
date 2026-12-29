import {useState} from 'react';
export default function Calibration({sheet,finish}){
  const [points,setPoints]=useState([]),[length,setLength]=useState('');
  const [x,y,X,Y]=sheet.bounds;
  const dist=points.length===2?Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y):0;
  const scale=points.length ? (dist && Number(length)>0 ? Number(length)/dist : null) : sheet.suggested;
  return <section className="bm-cal" aria-label="Calibrate sheet">
    <strong>{sheet.key}</strong>
    <p>{sheet.suggested?`Check the detected scale${sheet.basis?` (from ${sheet.basis})`:''} or `: 'No unique scale. '}Select two points and enter their distance. Skip mixed-scale plans and crop each viewport separately.</p>
    <svg viewBox={[x,-Y,X-x,Y-y].join(' ')} onClick={e=>{
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.getScreenCTM().inverse());
      setPoints(points.length===2?[p]:[...points,p]);
    }}>
      <path fill="none" stroke="currentColor" strokeWidth={(X-x)/1500} d={sheet.lines.map(([[a,b],[c,d]])=>'M'+a+','+(-b)+'L'+c+','+(-d)).join('')}/>
      {points.map((p,i)=><circle key={i} fill="tomato" r={(X-x)/180} cx={p.x} cy={p.y}/>)}
    </svg>
    <label>Distance (m) <input type="number" min="0" step="any" value={length} onChange={e=>setLength(e.target.value)}/></label>
    <button onClick={()=>setPoints([])}>Reset</button>
    <button onClick={()=>finish(null)}>Skip page</button>
    <button className="bm-primary" disabled={!scale} onClick={()=>finish(scale)}>Use scale {scale? (scale*1000).toFixed(3)+' mm / unit':''}</button>
  </section>
}
