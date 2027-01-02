import React, { useEffect, useRef, useState } from 'react';
import './cooling-workflow.css';

export const coolingSteps = [
  ['model', 'Building model'],
  ['conditions', 'Design conditions'],
  ['envelope', 'Envelope'],
  ['gains', 'Internal gains'],
  ['airflow', 'Airflow'],
  ['results', 'Results'],
];
const descriptions = {current:'Current step',planned:'Planned',available:'Available',complete:'Complete',review:'Needs review'};

function StepList({current, enabled, statuses, onNavigate, close}) {
  return <ol>{coolingSteps.map(([id,label],i) => {
    const active = current === id;
    const available = enabled.includes(id) && !!onNavigate;
    const state = active ? 'current' : !available ? 'planned' : ['complete','review'].includes(statuses[id]) ? statuses[id] : 'available';
    const content = <><span className="cw-index" aria-hidden="true">{state==='complete'?'✓':state==='review'?'!':i+1}</span>
      <span>{label}</span><span className="cw-state">{descriptions[state]}</span></>;
    const props = {className:'cw-step', 'aria-label': 'Step '+(i+1)+', '+label+', '+descriptions[state]};
    return <li key={id} data-state={state}>
      {available && !active ? <button type="button" {...props} onClick={()=>{close?.();onNavigate(id)}}>{content}</button>
      : <span {...props} aria-current={active?'step':undefined} aria-disabled={!active||undefined}>{content}</span>}
    </li>;
  })}</ol>;
}

// Default render is Step 1 only. Future navigation belongs to the project
// controller. It must save, validate and change steps before updating current.
export default function CoolingWorkflow({current='model', enabled=['model'], statuses={}, onNavigate, saving=false}) {
  const [open,setOpen] = useState(false);
  const root = useRef(null), trigger = useRef(null);
  const pos = Math.max(0,coolingSteps.findIndex(([id])=>id===current));
  const next = coolingSteps[pos+1];
  const ready = Boolean(next && onNavigate && enabled.includes(next[0]));
  const close = () => {setOpen(false);trigger.current?.focus()};
  useEffect(()=>{
    if(!open) return;
    const outside=e=>{if(!root.current?.contains(e.target))setOpen(false)};
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[open]);
  const list={current,enabled,statuses,onNavigate:saving?undefined:onNavigate};
  return <nav className="oe-cw" aria-label="Cooling load calculation" ref={root}
    onKeyDown={e=>{if(open && e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}}}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
    <div className="cw-inner">
      <span className="cw-menu" />{/* the projects menu button is drawn here (ProductHeader), before step 1 */}
      <div className="cw-desktop"><StepList {...list}/></div>
      <div className="cw-mobile">
        <button type="button" className="cw-trigger" ref={trigger} aria-expanded={open} onClick={()=>setOpen(!open)}>
          <span>Step {pos+1} of {coolingSteps.length}</span><strong>{coolingSteps[pos][1]}</strong>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" fill="none" strokeWidth="1.6"/></svg>
        </button>
        {open && <div className="cw-pop" tabIndex={-1}><StepList {...list} close={close}/></div>}
      </div>
      {next && <div className="cw-actions">
        {!ready && <span className="cw-planned"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>
        {pos===0 && enabled.length===1?'Steps 2–6 planned':'Coming soon'}</span>}
        <button type="button" className="cw-next" disabled={!ready||saving} aria-label={'Next: '+next[1]+(!ready?', planned':'')}
          onClick={()=>{if(ready&&!saving)onNavigate(next[0])}}>
          {saving?'Saving…':'Next'}{ready&&!saving&&<span>: {next[1]}</span>}
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M2 8h12m-5-5 5 5-5 5"/></svg>
        </button>
      </div>}
    </div>
  </nav>;
}
