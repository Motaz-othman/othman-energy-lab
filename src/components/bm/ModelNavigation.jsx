import {useState,useMemo,useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import {Ico} from './WorkspaceUi.jsx';

export function ModelNavigation({p,space,open,toggle,pickSpace,openFloor,sel,home}){
  const [q,search]=useState('');
  const tree=useRef(null);
  const [offset,scroll]=useState(0);
  const [height,resize]=useState(720);
  const b=p.building;
  useEffect(()=>{
    const observer=new ResizeObserver(([e])=>resize(e.contentRect.height));
    observer.observe(tree.current);
    return ()=>observer.disconnect();
  },[]);
  const index=useMemo(()=>{
    const map=new Map(b.floors.map(f=>[f.id,[]]));
    const errors=new Set(p.findings.filter(f=>f.severity==='error').map(f=>f.id));
    const compare=new Intl.Collator(undefined,{numeric:true});
    for(const s of b.spaces) map.get(s.floorId)?.push({s,bad:s.findings.some(id=>errors.has(id)),label:s.number+' '+(s.name||'Unidentified space')});
    for(const rows of map.values()) rows.sort((x,y)=>compare.compare(x.s.number,y.s.number));
    return map;
  },[p]);
  const rows=useMemo(()=>{
    const terms=q.trim().toLowerCase().split(/\s+/);
    const result=[{id:'B',label:b.name}];
    if(q || open.has('B')) for(const f of b.floors){
      const items=index.get(f.id);
      const list=q?items.filter(r=>terms.every(t=>(b.name+' '+f.name+' '+r.label).toLowerCase().includes(t))):items;
      if(q&&!list.length)continue;
      result.push({id:f.id,label:f.name});
      if(q||open.has(f.id)) result.push(...list);
    }
    return result;
  },[index,open,q]);
  useEffect(()=>{
    if(!space)return;
    const i=rows.findIndex(x=>x.s===space),el=tree.current;
    if(i>=0 && (i*28<el.scrollTop || i*28>el.scrollTop+height-28)) el.scrollTop=Math.max(0,i*28-height/2);
  },[space,rows,height]);
  const start=Math.max(0,Math.min(rows.length-1,Math.floor(offset/28)-6));
  return <nav className="bm-tree" aria-label="Building">
    <input type="search" placeholder="Find floor or room" aria-label="Find floor or room" value={q} onChange={e=>{search(e.target.value);tree.current.scrollTop=0;}}/>
    <select value={space?.floorId || (sel.type==='floor'?sel.id:'')} aria-label="Go to floor" onChange={e=>e.target.value?openFloor(e.target.value):home()}>
      <option value="">{b.name}</option>{b.floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
    <div ref={tree} onScroll={e=>scroll(e.currentTarget.scrollTop)} style={{overflow:'auto',flex:1}}>
      <div style={{height:rows.length*28,paddingTop:start*28}}>
        {rows.slice(start,start+Math.ceil(height/28)+12).map(({id,label,s,bad})=>s?
          <button key={s.id} className={'t2'+(space?.id===s.id?' on':'')+(bad?' bad':'')} onClick={()=>pickSpace(s.id)} title={label}>{label}</button>:
          <div key={'group'+id} className="bm-branch">
            <button disabled={!!q} aria-label={'Expand or collapse '+label} aria-expanded={!!q||open.has(id)} onClick={()=>toggle(id)}>{q||open.has(id)?'▾':'▸'}</button>
            <button className={(id==='B'?'t0':'t1')+((id==='B'?sel.type==='building':sel.type==='floor'&&sel.id===id)?' on':'')} onClick={()=>id==='B'?home():openFloor(id)}>{label}</button>
          </div>)}
      </div>
    </div>
  </nav>;
}

// Keep a single React tree, worker and project. Move the viewer host, never serialize project data into a URL.
// The viewer can be maximised over the workspace (Esc restores) or moved to a separate window (Dock brings it back);
// zoom, camera and selection are kept because the same components move, they are never rebuilt.
export const VIEWER_RESIZE='bm-viewer-resize';
export function Viewer({children,v2}){
  const dock=useRef(null), popup=useRef(null);
  const [host]=useState(()=>document.createElement('div'));
  const [out,setOut]=useState(false),[max,setMax]=useState(false);
  const resized=()=>requestAnimationFrame(()=>window.dispatchEvent(new Event(VIEWER_RESIZE)));
  useEffect(()=>{
    host.className='bm-view';dock.current.append(host);
    return ()=>{popup.current?.close();host.remove();};
  },[]);
  useEffect(()=>{
    host.classList.toggle('bm-view-max',max&&!out); resized();
    if(!max||out)return;
    const esc=e=>{if(e.key==='Escape')setMax(false);};
    window.addEventListener('keydown',esc); return ()=>window.removeEventListener('keydown',esc);
  },[max,out]);
  function move(){
    if(popup.current){popup.current.close();return;}
    const w=window.open('','_blank','popup,width=1120,height=780');
    if(!w)return window.alert('Allow pop-ups for this site to open the viewer in its own window.');
    popup.current=w;
    if(v2){w.document.open();w.document.write('<!doctype html><html lang="en"><head></head><body></body></html>');w.document.close();}   // standards mode, as the page
    w.document.title='Drawing and model · OEnergy Lab';
    for(const el of document.querySelectorAll('link[rel=stylesheet],style'))w.document.head.append(el.cloneNode(true));
    if(v2)w.document.documentElement.className=document.documentElement.className;
    w.document.body.className='bm-app bm-viewer-window';
    w.document.body.style.cssText='margin:0;height:100vh;min-height:0;display:flex;flex-direction:column';
    w.document.body.append(host);
    setOut(true); setMax(false); resized();
    w.addEventListener('resize',resized);
    w.addEventListener('pagehide',()=>{dock.current?.append(host);popup.current=null;setOut(false);resized();},{once:true});
  }
  const controls=v2?<span className="bw-ctl">
    <button type="button" aria-label={out?'Dock':'Pop out'} title={out?'Bring the viewer back into the workspace':'Open in a separate window'} onClick={move}><Ico n={out?'dock':'popout'}/></button>
    {!out&&<button type="button" aria-label={max?'Restore':'Maximise'} title={max?'Restore (Esc)':'Maximise'} aria-pressed={max} onClick={()=>setMax(!max)}><Ico n={max?'min':'max'}/></button>}
  </span>:<span className="bm-viewctl">
    {!out&&<button type="button" onClick={()=>setMax(!max)} aria-pressed={max} title={max?'Restore the viewer to its place (Esc)':'Enlarge the viewer over the workspace'}>{max?'Restore':'Maximise'}</button>}
    <button type="button" onClick={move} title={out?'Bring the viewer back into the workspace':'Open the viewer in a separate window (for a second screen); selection stays linked'}>{out?'Dock':'Pop out ↗'}</button>
  </span>;
  return <>
    <div ref={dock} className="bm-dock" style={{display:out?'none':'contents'}}/>
    {out&&<p className="bm-note bm-viewer-away">The drawing and 3D model are open in a separate window. <button className="bm-link" onClick={move}>Return viewer here</button></p>}
    {createPortal(typeof children==='function'?children(controls):<>{controls}{children}</>,host)}
  </>;
}
