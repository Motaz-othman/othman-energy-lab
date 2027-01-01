// Shared spreadsheet cells and controls of the Building Model workspace. Every value shows its status: missing is the
// word "missing" (never a number); assumed, conflict and confirmed values are marked by a subtle cell tint with a tooltip.
import { useEffect, useRef, useState } from 'react';
import { STATUS_LABEL, CONDITIONING_LABEL } from '../../lib/bm/types';

export const COND_OPTS = ['ac', 'cooling', 'special', 'ventilated', 'unconditioned', 'excluded'];
export const BELOW_OPTS = [['ground', 'Ground contact'], ['unconditioned', 'Unconditioned space'], ['exterior', 'Outdoor air (exposed floor)'], ['adiabatic', 'Conditioned, not modelled']];
export const ABOVE_OPTS = [['exterior', 'Roof (outdoor air)'], ['unconditioned', 'Unconditioned space'], ['adiabatic', 'Conditioned, not modelled']];
export const GAPS_OPTS = [['conditioned', 'Conditioned'], ['unconditioned', 'Unconditioned'], ['exterior', 'Open to outdoors']];
export const STATUS_TIP = {
  extracted: 'Read from the drawings or model file.',
  calculated: 'Computed from geometry and inputs.',
  assumed: 'Preliminary engineering default. Confirm or change it.',
  confirmed: 'Approved or stated by the engineer.',
  missing: 'Insufficient information. Quantities that depend on it have no value.',
  conflict: 'Contradictory information: the value is kept and flagged.',
  'ai-inferred': 'Suggested by the AI check. Not confirmed until you accept or change it.',
  unresolved: 'The drawing does not decide it. A provisional value is used and reported.',
};
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const num = (v) => { if (v === '' || v === undefined || v === null) return undefined; const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : undefined; };
// sum of quantities: missing if any is missing, otherwise the worst status of its parts
export const sumL = (l) => (l.some((x) => x.v === null) ? { ...l.find((x) => x.v === null) } : { v: l.reduce((t, x) => t + x.v, 0), st: l.some((x) => x.st === 'conflict') ? 'conflict' : l.some((x) => x.st === 'assumed') ? 'assumed' : 'calculated', why: l.find((x) => x.st === 'assumed' || x.st === 'conflict')?.why });
export const ratioQ = (a, b) => (a.v === null || b.v === null ? { v: null, st: 'missing', why: a.why || b.why } : { v: b.v ? (a.v / b.v) * 100 : 0, st: a.st === 'assumed' || b.st === 'assumed' ? 'assumed' : 'calculated' });

export function Tip({ text }) {
  return <span className="bm-tip" tabIndex={0} role="note" aria-label={text}>ⓘ<span role="tooltip">{text}</span></span>;
}
const tipOf = (q) => (q.st === 'assumed' ? `Assumed: ${q.why || 'preliminary default'}` : q.st === 'conflict' ? `Conflict: ${q.why || 'contradictory inputs'}` : STATUS_LABEL[q.st]);
export function V({ q, d = 2, unit }) {
  if (!q) return null;
  if (q.v === null) return q.st === 'missing' ? <span className="bm-v missing" title={q.why ? `Missing: ${q.why}` : 'Missing'}>missing</span> : <span>–</span>;
  return <span className={'bm-v ' + q.st} title={tipOf(q)}>{q.v.toFixed(d)}{unit && ' ' + unit}</span>;
}
export function St({ st }) { return st ? <span className={'bm-st ' + st} title={STATUS_TIP[st]}>{STATUS_LABEL[st]}</span> : null; }
export function Legend() {
  return <span className="bm-stlegend">{['extracted', 'calculated', 'assumed', 'confirmed', 'missing', 'conflict'].map((s) => <St key={s} st={s} />)}</span>;
}
export function Field({ label, children, tip, st }) { return <label className="bm-field"><span>{label}{tip && <> <Tip text={tip} /></>}{st && <> <St st={st} /></>}</span>{children}</label>; }
export function NumIn({ value, onCommit, className, title, onPasteMany, ...rest }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input inputMode="decimal" className={className} title={title} value={v} {...rest}
    onChange={(e) => setV(e.target.value)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    onPaste={(e) => { const t = e.clipboardData.getData('text'); if (onPasteMany && /[\r\n\t]/.test(t.trim())) { e.preventDefault(); onPasteMany(t.trim().split(/\r?\n/).map((l) => l.split('\t')[0])); } }}
    onBlur={() => { const x = num(v); if (x !== undefined && x !== value) onCommit(x); else if (x === undefined) setV(value ?? ''); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(value ?? ''); e.currentTarget.blur(); } }} />;
}
export function TextIn({ value, onCommit, className, onPasteMany }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input className={className} value={v} onChange={(e) => setV(e.target.value)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    onPaste={(e) => { const t = e.clipboardData.getData('text'); if (onPasteMany && /[\r\n]/.test(t.trim())) { e.preventDefault(); onPasteMany(t.trim().split(/\r?\n/).map((l) => l.split('\t')[0].trim())); } }}
    onBlur={() => { if (v !== value) onCommit(v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(value ?? ''); e.currentTarget.blur(); } }} />;
}
// status-tinted editable cells
export function CellNum({ q, onCommit, onPasteMany, d = 2 }) {
  return <NumIn className={'bm-cin n st-' + q.st} title={tipOf(q)} value={q.v === null ? undefined : +q.v.toFixed(d)} onCommit={onCommit} onPasteMany={onPasteMany} />;
}
export function CellSel({ value, st, options, onChange, title, label }) {
  return <select className={'bm-csel st-' + st} value={value} title={title || STATUS_LABEL[st]} aria-label={label} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onChange={(e) => onChange(e.target.value)}>
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>;
}
export const condOptions = COND_OPTS.map((c) => [c, CONDITIONING_LABEL[c]]);
export function useStored(key, init) {
  const [v, setV] = useState(() => { try { const x = JSON.parse(localStorage.getItem(key)); return x ?? init; } catch { return init; } });
  return [v, (n) => { setV(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ } }];
}
export function ColMenu({ cols, setCols, options }) {
  const [open, setOpen] = useState(false);
  const n = options.filter(([k]) => cols.includes(k)).length;
  return <span className="bm-colwrap">
    <button type="button" className={'bm-tool' + (open ? ' on' : '')} aria-expanded={open} onClick={() => setOpen(!open)}>Columns{n ? ` +${n}` : ''}</button>
    {open && <div className="bm-colmenu" onMouseLeave={() => setOpen(false)}>{options.map(([k, l]) => <label key={k}><input type="checkbox" checked={cols.includes(k)} onChange={(e) => setCols(e.target.checked ? [...cols, k] : cols.filter((x) => x !== k))} /> {l}</label>)}</div>}
  </span>;
}
// sortable header cell
export function Th({ k, sort, setSort, className, children, title }) {
  const on = sort?.k === k;
  return <th className={className} title={title} aria-sort={on ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
    {setSort ? <button type="button" className="bm-sort" onClick={() => setSort({ k, dir: on ? -sort.dir : 1 })}>{children}{on ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button> : children}</th>;
}

// floating window: drag by the title bar, resize from the corner; position and size are kept per window
const clampWin = (r) => {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.max(300, Math.min(r.w, W - 16)), h = Math.max(160, Math.min(r.h, H - 16));
  return { w, h, x: Math.max(8, Math.min(r.x, W - w - 8)), y: Math.max(8, Math.min(r.y, H - h - 8)) };
};
export function FloatWin({ id, title, sub, onClose, w = 440, h = 560, children }) {
  const key = 'bm-win-' + id;
  const [r, setR] = useState(() => {
    let s = null; try { s = JSON.parse(localStorage.getItem(key)); } catch { /* private mode */ }
    return (s && s.w ? clampWin(s) : clampWin({ w, h: Math.min(h, window.innerHeight - 140 - 12), x: window.innerWidth - w - 24, y: 140 }));
  });
  const box = useRef(null), cur = useRef(r);
  cur.current = r;
  const save = (n) => { try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ } };
  useEffect(() => { const f = () => setR((x) => clampWin(x)); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const track = (e, fn) => {
    if (e.button !== 0) return;
    e.preventDefault(); const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY, r0 = cur.current;
    el.setPointerCapture?.(e.pointerId);
    const mv = (ev) => setR(clampWin(fn(r0, ev.clientX - x0, ev.clientY - y0)));
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); save(cur.current); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  };
  const drag = (e) => { if (e.target.closest('button')) return; track(e, (r0, dx, dy) => ({ ...r0, x: r0.x + dx, y: r0.y + dy })); };
  const size = (e) => track(e, (r0, dx, dy) => ({ ...r0, w: r0.w + dx, h: r0.h + dy }));
  const reset = () => { const n = clampWin({ w, h: Math.min(h, window.innerHeight - 140 - 12), x: window.innerWidth - w - 24, y: 140 }); setR(n); save(n); };
  return (
    <div className="bm-fw" role="dialog" aria-label={title + (sub ? ' ' + sub : '')} ref={box} style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) onClose(); }}>
      <div className="bm-fw-bar" onPointerDown={drag} onDoubleClick={reset} title="Drag to move · double-click to reset">
        <b>{title}</b>{sub && <span>{sub}</span>}
        <button type="button" className="bm-fw-x" aria-label={'Close ' + title} onClick={onClose}>×</button>
      </div>
      <div className="bm-fw-body">{children}</div>
      <span className="bm-fw-grip" aria-hidden="true" onPointerDown={size} />
    </div>
  );
}
// fixed-column strip above the drawing: label over value, same place for every room / floor
export function Cell({ label, w, children, title, className = '' }) {
  return <div className={'bm-cell ' + className} style={w ? { flexBasis: w, width: w } : undefined} title={title}><span className="bm-cell-l">{label}</span><span className="bm-cell-v">{children}</span></div>;
}
