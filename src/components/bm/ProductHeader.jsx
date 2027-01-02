// Application header of the cooling load calculator (V2 engine). It is drawn inside the site header that the page already
// has: the logo stays, and the breadcrumb and site menu give way to the product, the project and its actions, so there is
// one dark header only. Site pages and search stay reachable from the ••• menu. Everything here calls existing handlers.
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as cloud from '../../lib/bm/cloud';

export const PRODUCT = 'Cooling Load Calculator';
const P = { stroke: 'currentColor', fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' };
const ICON = {
  down: <path d="m6 9 6 6 6-6" />, undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />, redo: <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
  save: <path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8V3M7 21v-7h10v7" />, out: <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />,
  menu: <path d="M4 6.5h16M4 12h16M4 17.5h16" strokeWidth="2" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.6" />, cloud: <path d="M7 19a5 5 0 0 1-.6-9.96A6 6 0 0 1 18 10.5a4.3 4.3 0 0 1-.5 8.5z" />,
};
export const Icon = ({ n, s = 18 }) => <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" {...P}>{ICON[n]}</svg>;

// a button with a list under it: closes on Escape (focus returns), on an outside press and after a choice
export function Menu({ label, text, icon, chevron, className = '', title, children }) {
  const [open, setOpen] = useState(false), root = useRef(null), btn = useRef(null);
  useEffect(() => { if (!open) return; const off = (e) => { if (!root.current?.contains(e.target)) setOpen(false); }; document.addEventListener('pointerdown', off); return () => document.removeEventListener('pointerdown', off); }, [open]);
  return <span className="bm-ph-menu" ref={root} onKeyDown={(e) => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); } }}
    onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <button ref={btn} type="button" className={className} aria-label={label} title={title} aria-expanded={open} onClick={() => setOpen(!open)}>{icon && <Icon n={icon} />}{text && <span>{text}</span>}{chevron && <Icon n="down" s={14} />}</button>
    {open && <div className="bm-ph-pop" onClick={(e) => { if (e.target.closest('button:not([aria-disabled]),a')) { setOpen(false); btn.current?.focus(); } }}>{children}</div>}
  </span>;
}

// the page's own menu links, so the site navigation is kept in one place
const siteLinks = () => [...document.querySelectorAll('.oel-nav .oel-all, .oel-nav > a')].map((a) => [a.getAttribute('href'), a.classList.contains('oel-all') ? 'All tools' : a.textContent.trim()]);

export function useNarrow(px = 860) {
  const [n, setN] = useState(false);
  useEffect(() => { const m = matchMedia(`(max-width:${px}px)`), f = () => setN(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [px]);
  return n;
}

// actions: what the open project offers { undo, redo, canUndo, canRedo, busy, excel, xml, xmlTitle, replace: [[name, run]] }; absent before a model exists
export default function ProductHeader({ project, saved, onProjects, projectsOpen = false, user, signIn, save, actions }) {
  const [row, setRow] = useState(null), [slot, setSlot] = useState(null), narrow = useNarrow();
  useEffect(() => { const find = () => { const r = document.querySelector('.oel-head .oel-row'); if (r) { setRow(r); setSlot(document.querySelector('.oe-cw .cw-menu')); } return !!r; }; if (find()) return; const t = setInterval(() => { if (find()) clearInterval(t); }, 100); return () => clearInterval(t); }, []);
  if (!row) return null;
  const A = actions, item = (k, label, run, disabled, title) => <button key={k} type="button" disabled={disabled} title={title} onClick={run}>{label}</button>;
  const exports = A && [item('x', 'Building Excel', A.excel, A.busy), item('g', 'gbXML', A.xml, A.busy, A.xmlTitle)];
  const initials = (user?.email || '').split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'A';
  // the menu button belongs to the whole tool, not to the open project: it stands before step 1 of the workflow bar
  return <>{onProjects && slot && createPortal(<button type="button" className="bm-ph-burger" aria-label="Projects, recent work and account" title="Projects, recent work and account" aria-haspopup="dialog" aria-expanded={projectsOpen} onClick={onProjects}><Icon n="menu" s={18} /></button>, slot)}{createPortal(<div className="bm-ph">
    <div className="bm-ph-id">
      <span className="bm-ph-prod">{PRODUCT}</span>
      {(project || onProjects) && <span className="bm-ph-sep" aria-hidden="true">›</span>}
      {onProjects ? <button type="button" className="bm-ph-name" onClick={onProjects} aria-haspopup="dialog" title="Projects, recent work and usage"><b>{project || 'Projects'}</b><Icon n="down" s={14} /></button> : project && <b className="bm-ph-name">{project}</b>}
      {saved && <span className="bm-ph-saved" role="status"><Icon n="cloud" s={16} /><span>{saved}</span></span>}
    </div>
    <div className="bm-ph-acts">
      {A && !narrow && <>
        <button type="button" className="bm-ph-ic" aria-label="Undo" title="Undo" disabled={!A.canUndo || A.busy} onClick={A.undo}><Icon n="undo" /></button>
        <button type="button" className="bm-ph-ic" aria-label="Redo" title="Redo" disabled={!A.canRedo || A.busy} onClick={A.redo}><Icon n="redo" /></button>
        <span className="bm-ph-rule" aria-hidden="true" /></>}
      {A && save}
      {A && !narrow && <Menu label="Export" text="Export" icon="out" chevron className="bm-ph-btn">{exports}</Menu>}
      <Menu label="More" icon="more" className="bm-ph-ic" title="More">
        {A && narrow && <>{item('u', 'Undo', A.undo, !A.canUndo || A.busy)}{item('r', 'Redo', A.redo, !A.canRedo || A.busy)}<hr /><small>Export</small>{exports}<hr /></>}
        {A?.replace.length > 0 && <><small>Replace drawing</small>{A.replace.map(([n, run]) => <Fragment key={n}>{item(n, n, run, A.busy)}</Fragment>)}<hr /></>}
        <button type="button" onClick={() => document.querySelector('.oel-head .oel-search')?.click()}>Search the site</button>
        {siteLinks().map(([h, l]) => <a key={h} href={h}>{l}</a>)}
      </Menu>
      {user ? <Menu label="Account" text={initials} className="bm-ph-av" title={user.email}><small className="who">{user.email}</small><a href="/account/">Account</a><button type="button" onClick={() => cloud.signOut()}>Sign out</button></Menu>
        : signIn || <a className="bm-ph-btn" href="/account/">Account</a>}
    </div>
  </div>, row)}</>;
}
