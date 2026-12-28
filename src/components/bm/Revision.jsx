import { useState } from 'react';
const colors={added:'#15803d',deleted:'#b91c1c',modified:'#a16207'};
function path(s){return s.rings.map(r=>'M'+r.map(([x,y])=>x+','+(-y)).join('L')+'Z').join(' ');}
export default function Revision({proposal,finish}){
  const {before,after,delta}=proposal;
  const levels=[...new Set(delta.map(x=>(x.before||x.after).floorId))];
  const [floor,setFloor]=useState(levels[0]);
  const [reviewed,confirm]=useState(false);
  const list=delta.filter(x=>(x.before||x.after).floorId===floor);
  const rooms=[before,after].flatMap(p=>p.building.spaces.filter(x=>x.floorId===floor));
  let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;
  for(const s of rooms)for(const [x,y] of s.rings[0]){a=Math.min(a,x);b=Math.min(b,-y);c=Math.max(c,x);d=Math.max(d,-y);}
  const flagged=delta.filter(x=>x.review).length;
  return <section className="bm-revision" role="dialog" aria-label="Review replacement">
    <h2>Review replacement · {delta.length} changed rooms</h2>
    <select value={floor} onChange={e=>setFloor(e.target.value)}>{levels.map(x=><option key={x}>{x}</option>)}</select>
    <p>{Object.keys(colors).map(k=><span key={k} style={{color:colors[k]}}>{delta.filter(x=>x.kind===k).length} {k}　</span>)}Dashed outlines show previous geometry.</p>
    <svg viewBox={[a-1,b-1,c-a+2,d-b+2].join(' ')} style={{width:'100%',height:'32vh'}}>
      <path d={rooms.map(path).join(' ')} fill="none" stroke="#cbd5e1" vectorEffect="non-scaling-stroke"/>
      {list.map(({kind,before:x,after:y},i)=><g key={i} stroke={colors[kind]} fill={colors[kind]} fillOpacity=".12">
        {x&&<path d={path(x)} strokeDasharray="4 3" vectorEffect="non-scaling-stroke"/>}
        {y&&<path d={path(y)} vectorEffect="non-scaling-stroke"/>}
      </g>)}
    </svg>
    <div style={{maxHeight:'20vh',overflow:'auto'}}>{list.map(({before:x,after:y,fields,kind,review},i)=><div key={i}>
      <b style={{color:colors[kind]}}>{kind}</b> {(x||y).number} {(x||y).name} · {fields.join(', ')} · {(x?.floorArea||0).toFixed(2)} → {(y?.floorArea||0).toFixed(2)} m² {review?'· Check match and overrides':''}</div>)}</div>
    {flagged>0&&<p><label><input type="checkbox" checked={reviewed} onChange={e=>confirm(e.target.checked)}/> I checked all {flagged} flagged matches. Overrides follow matching source IDs only.</label></p>}
    <button onClick={()=>finish(false)}>Discard</button> <button className="bm-primary" disabled={!!flagged&&!reviewed} onClick={()=>finish(true)}>Apply revision</button>
  </section>;
}
