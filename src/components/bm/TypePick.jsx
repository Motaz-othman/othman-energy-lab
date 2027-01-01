// Space type picker. It lists the types already used in the project (and the nearest ones for an unclear name); other
// ASHRAE types appear only when the engineer types a word, so the full table is never on screen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { typeById, standardLabel, searchTypes, matchType } from '../../lib/bm/spacetypes';
import { STATUS_LABEL } from '../../lib/bm/types';

export const projectTypes = (p) => [...new Set(p.building.spaces.map((s) => s.spaceType))].filter((id) => id !== 'tbc').map(typeById).sort((a, b) => a.label.localeCompare(b.label));
export const typePatch = (id) => ({ type: id, category: typeById(id).cats[0] });

export function TypePick({ p, value, st = 'assumed', name = '', label, title, onChange, empty = 'Space type…', bulk }) {
  const [at, setAt] = useState(null), [q, setQ] = useState(''), [cur, setCur] = useState(0);
  const btn = useRef(null), box = useRef(null);
  const use = p.building.use, t = value ? typeById(value) : null;
  const near = useMemo(() => { if (!at || !name || (value && value !== 'tbc')) return []; const m = matchType(name, use); return [m.type, ...m.alternatives].filter((x) => x.id !== 'tbc').slice(0, 4); }, [at, name, value, use]);
  const mine = useMemo(() => (at ? projectTypes(p).filter((x) => !near.includes(x)) : []), [at, p, near]);
  const found = useMemo(() => (at && q.trim().length > 1 ? searchTypes(q, use) : null), [at, q, use]);
  const list = found ?? [...near, ...mine];
  const open = () => { const r = btn.current.getBoundingClientRect(), h = 320; setQ(''); setCur(0); setAt({ left: Math.max(8, Math.min(r.left, innerWidth - 308)), top: r.bottom + h > innerHeight - 8 ? Math.max(8, r.top - h - 2) : r.bottom + 2 }); };
  const close = (focus) => { setAt(null); if (focus) btn.current?.focus(); };
  const pick = (x) => { close(true); if (x.id !== value) onChange(x.id); };
  useLayoutEffect(() => { if (at) box.current?.querySelector('input')?.focus(); }, [!!at]);
  useEffect(() => { if (!at) return; const off = (e) => { if (!box.current?.contains(e.target) && !btn.current?.contains(e.target)) close(); }; document.addEventListener('pointerdown', off, true); return () => document.removeEventListener('pointerdown', off, true); }, [!!at]);
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  const key = (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(true); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setCur((i) => Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))); } else if (e.key === 'Enter') { e.preventDefault(); if (list[cur]) pick(list[cur]); } };
  const row = (x, i) => <button key={x.id} type="button" role="option" aria-selected={i === cur} className={'bm-tp-row' + (i === cur ? ' cur' : '') + (x.id === value ? ' on' : '')} onMouseEnter={() => setCur(i)} onClick={() => pick(x)}><span>{x.label}</span><small>{standardLabel(x)}</small></button>;
  const head = found ? null : near.length ? 'Nearest to the name' : 'In this project';
  return <>
    <button ref={btn} type="button" className={bulk ? 'bm-fsel bm-tp-bulk' : 'bm-csel bm-tp st-' + st} aria-label={label} aria-haspopup="listbox" aria-expanded={!!at} title={title || (t ? [t.label, standardLabel(t), STATUS_LABEL[st]].filter(Boolean).join(' · ') : undefined)}
      onClick={(e) => { e.stopPropagation(); at ? close() : open(); }} onDoubleClick={(e) => e.stopPropagation()}>{t ? t.label : empty}</button>
    {at && createPortal(<div ref={box} className="bm-tp-pop" style={at} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onKeyDown={key}>
      <input type="search" value={q} placeholder="Type to search" aria-label="Search space types" onChange={(e) => { setQ(e.target.value); setCur(0); }} />
      <div className="bm-tp-list" role="listbox" aria-label="Space types">
        {head && list.length > 0 && <b>{head}</b>}
        {list.map((x, i) => <div key={x.id}>{!found && near.length > 0 && i === near.length && <b>In this project</b>}{row(x, i)}</div>)}
        {!list.length && <span className="bm-tp-none">{found ? 'No matching space type.' : 'Type a word to search.'}</span>}
      </div>
    </div>, btn.current?.closest('.bm-app') || document.body)}
  </>;
}
