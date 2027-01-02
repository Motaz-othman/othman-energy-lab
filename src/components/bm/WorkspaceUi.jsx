// Controls of the V2 workspace: one icon set, list buttons and the colours shared by the plan, the 3D view and the legend.
// Everything closes itself through its own document, so it also works when the viewer is in a separate window.
import { useEffect, useRef, useState } from 'react';

const ICON = {
  chat: <path d="M4 5h16v11H9l-5 4zM8 9h8M8 12.5h5" />, tree: <path d="M4 4v13a2 2 0 0 0 2 2h3M4 9h5M12 5h8M12 12h8M12 19h8" />, panel: <path d="M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3" />,
  check: <path d="M9 4h6v3H9zM9 5H5v16h14V5h-4M8.5 13.5l2.5 2.5 4.5-5" />, ask: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1.9-1.1 1.8M12 17h.01" /></>,
  right: <path d="m9 6 6 6-6 6" />, left: <path d="m15 6-6 6 6 6" />, down: <path d="m6 9 6 6 6-6" />, close: <path d="m6 6 12 12M18 6 6 18" />, tick: <path d="m5 12.5 4.5 4.5L19 7" />, send: <path d="M12 20V5M6 11l6-6 6 6" />,
  warn: <path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.2h.01" />, aim: <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" />, props: <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3M15 4v4M9 10v4M15 16v4" />, pen: <path d="m4 20 1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5 17.5 10" />,
  plan: <path d="m12 4-7 16M12 4l7 16M7.5 14h9M12 4V2.5" />, cube: <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />, floors: <path d="m12 3 9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5" />,
  overlay: <><circle cx="9" cy="9" r="5.5" /><circle cx="15" cy="15" r="5.5" /></>, layers: <path d="M4 7h16M7 12h10M10 17h4" />, popout: <path d="M13 4h7v7M20 4l-9 9M10 5H4v15h15v-6" />, dock: <path d="M20 13v7H4V4h7M20 4l-8 8M12 6v6h6" />, max: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />, min: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />,
  select: <path d="m5 4 14 6-6 2.2L10.5 19z" />, pan: <path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11V5a1.5 1.5 0 0 1 3 0v6V6.5a1.5 1.5 0 0 1 3 0V13v-2.500a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.500a6 6 0 0 1-4.800-2.400L5 14.500a1.500 1.500 0 0 1 2.300-1.900z" />,
  bounds: <><path d="M6.500 5h11M5 6.500v11M6.500 19H11M19 6.500V11" strokeDasharray="2.600 2.400" /><path d="M3.500 3.500h3v3h-3zM17.500 3.500h3v3h-3zM3.500 17.500h3v3h-3zM12.500 12.500l8 3-3.500 1.500-1.500 3.500z" /></>,
  ruler: <path d="M3 16.500 16.500 3 21 7.500 7.500 21zM7 12.500l2 2M10 9.500l2.500 2.500M13 6.500l2 2" />, merge: <path d="M4 5h6v14H4zM14 5h6v14h-6zM7 12h10M9.500 9.500 7 12l2.500 2.500M14.500 9.500 17 12l-2.500 2.500" />, split: <path d="M4 5h16v14H4zM12 2.500v3M12 8v3M12 13.500v3M12 19v2.500" />, bin: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  move: <path d="M5 19V9h10M12 6l3 3-3 3M3.500 17.500h3v3h-3z" />, addpt: <path d="M4 18h16M12 4v8M8 8h8M10.500 16.500h3v3h-3z" />, rempt: <path d="M4 18h16M8 8h8M10.500 16.500h3v3h-3z" />, area: <path d="M5 6 19 4l1 13-9 3-7-5z" />, angle: <path d="M20 19H4L16 5M12 19a8 8 0 0 0-2.500-6.300" />,
  plus: <path d="M5 12h14M12 5v14" />, minus: <path d="M5 12h14" />, aioff: <path d="M4 5h16v11H9l-5 4zM4 3l17 18" />, redo: <path d="M20 5v5h-5M19.500 10A8 8 0 1 0 20 14" />, dots: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.600" />,
};
export const Ico = ({ n, s = 18 }) => <svg className="bw-ico" viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON[n]}</svg>;

// closes on an outside press and on Escape (focus returns to the button)
export function useClose(open, setOpen, root, btn) {
  useEffect(() => {
    if (!open) return; const d = root.current?.ownerDocument || document;
    const off = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn?.current?.focus(); } };
    d.addEventListener('pointerdown', off, true); d.addEventListener('keydown', esc, true);
    return () => { d.removeEventListener('pointerdown', off, true); d.removeEventListener('keydown', esc, true); };
  }, [open]);
}
// a list button. items: [id, label, { kind: 'radio' | 'check', on, run, sep, disabled }]
export function Drop({ icon, text, label, title, items, right, keep }) {
  const [open, setOpen] = useState(false), root = useRef(null), btn = useRef(null);
  useClose(open, setOpen, root, btn);
  const move = (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); const l = [...root.current.querySelectorAll('[role^=menuitem]:not(:disabled)')]; const i = l.indexOf(root.current.ownerDocument.activeElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1) + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % l.length]?.focus(); };
  return <span className="bw-drop" ref={root} onKeyDown={open ? move : undefined}>
    <button ref={btn} type="button" className="bw-dbtn" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={title} onClick={() => setOpen(!open)}><Ico n={icon} /><span>{text}</span><Ico n="down" s={15} /></button>
    {open && <div className={'bw-pop' + (right ? ' right' : '')} role="menu" aria-label={label}>{items.map(([id, l, o]) => <span key={id} role="none">
      {o.sep && <hr />}
      <button type="button" role={o.kind === 'check' ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={!!o.on} disabled={o.disabled} title={o.title} onClick={() => { o.run(); if (o.kind !== 'check' && !keep) { setOpen(false); btn.current?.focus(); } }}><span className="bw-mark">{o.on && <Ico n="tick" s={15} />}</span>{l}{o.note && <small>{o.note}</small>}</button>
    </span>)}</div>}
  </span>;
}

export const FILL = { ac: '#d3e1f8', cooling: '#c8e8ee', ventilated: '#e3efbd', heating: '#fad9ba', special: '#dccff3', unconditioned: '#e3e8ee', excluded: '#f8dada' };
export const COND_NAME = [['ac', 'Conditioned'], ['cooling', 'Cooling only'], ['heating', 'Heating only'], ['special', 'Special'], ['ventilated', 'Ventilated'], ['unconditioned', 'Unconditioned'], ['excluded', 'Excluded']];
const FACES = [['#8aa4bd', 'Exterior'], ['#8d7b68', 'Ground'], ['#d9dee4', 'Interior'], ['#c9b98f', 'To unconditioned'], ['#4dabf7', 'Window'], ['#82c91e', 'Door']];   // as drawn by ModelView

// bottom bar of the viewer: what the colours on screen mean
export function StatusBar({ view, spaces, fills, hasLines }) {
  const here = new Set(spaces.map((s) => s.conditioning));
  const list = view === 'model' ? FACES : fills ? COND_NAME.filter(([c]) => c === 'ac' || c === 'unconditioned' || here.has(c)).map(([c, l]) => [FILL[c], l]) : [];
  return <div className="bw-status"><span className="bw-legend" aria-label="Colours">{list.map(([c, l]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</span>
    {view !== 'model' && !hasLines && <span>No original linework for this floor</span>}
    <span className="bw-asm"><i className="bw-dot" />Assumed value</span></div>;
}
export function ZoomBox({ pct, onZoom, onFit }) {
  return <div className="bw-zoom" role="group" aria-label="Zoom">
    <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => onZoom(1.25)}><Ico n="minus" /></button>
    {pct !== undefined && <output aria-label="Zoom level">{pct}%</output>}
    <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => onZoom(1 / 1.25)}><Ico n="plus" /></button>
    <span className="bw-vr" /><button type="button" aria-label="Fit to screen" title="Fit to screen" onClick={onFit}><Ico n="aim" /></button></div>;
}

// drawing tools. A group (Edit boundaries, Measure) keeps the kind last used and offers the others beside the button.
const TOOLS = [
  ['', 'select', 'Select room'], ['pan', 'pan', 'Pan'], null,
  ['edit', 'bounds', 'Edit boundaries', [['move', 'move', 'Move corner'], ['insert', 'addpt', 'Add corner'], ['remove', 'rempt', 'Remove corner']]],
  ['measure', 'ruler', 'Measure', [['distance', 'ruler', 'Distance'], ['area', 'area', 'Area'], ['angle', 'angle', 'Angle']]], null,
  ['merge', 'merge', 'Merge rooms'], ['split', 'split', 'Split room'],
];
export function ToolRail({ tool, choose, canDelete, onDelete }) {
  const [last, setLast] = useState({ edit: 'move', measure: 'distance' }), [open, setOpen] = useState(''), root = useRef(null);
  useClose(!!open, () => setOpen(''), root);
  return <div className="bw-tools" role="toolbar" aria-orientation="vertical" aria-label="Drawing tools" ref={root}>
    {TOOLS.map((t, i) => { if (!t) return <hr key={i} />; const [id, icon, label, sub] = t, on = sub ? sub.some(([k]) => k === tool) : tool === id;
      return <span key={id} className="bw-tool">
        <button type="button" aria-label={label} aria-pressed={on} aria-expanded={sub ? open === id : undefined} data-tip={label} onClick={() => { choose(sub ? last[id] : id); setOpen(sub && open !== id ? id : ''); }}><Ico n={icon} s={20} />{sub && <i className="bw-more" />}</button>
        {sub && open === id && <span className="bw-sub" role="group" aria-label={label}>{sub.map(([k, ic, l]) => <button key={k} type="button" aria-pressed={tool === k} onClick={() => { choose(k); setLast({ ...last, [id]: k }); setOpen(''); }}><Ico n={ic} />{l}</button>)}</span>}
      </span>; })}
    <span className="bw-tool"><button type="button" aria-label="Delete room" data-tip={canDelete ? 'Delete room' : 'Delete room: select one first'} disabled={!canDelete} onClick={onDelete}><Ico n="bin" s={20} /></button></span>
  </div>;
}
export const NEEDS_ROOM = ['merge', 'split', 'move', 'insert', 'remove'];
export function toolHint(tool, room, n) {
  if (NEEDS_ROOM.includes(tool) && !room) return 'Click the room to change';
  return { distance: n ? 'Click the second point' : 'Click the first point', area: 'Click the corners in order', angle: 'Click three points, the corner second', split: n ? 'Click the second point on the boundary' : 'Click the first point on the boundary', merge: `Click the room to join with ${room}`, move: n ? 'Click the new position' : 'Click a corner', insert: 'Click an edge', remove: 'Click a corner' }[tool] || '';
}
