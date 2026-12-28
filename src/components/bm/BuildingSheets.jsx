// The three schedule levels of the workspace, one spreadsheet design throughout:
//   Building → floor-by-floor schedule, space categories (defaults), assumptions register, model basis, findings
//   Floor    → editable room schedule (selection, bulk edit, sort, filter, subtotals, copy and paste)
//   Room     → surface schedule (expandable openings, envelope totals)
// All quantities come from the schedule layer (src/lib/bm/schedule.ts), the single source also used by Excel and gbXML.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CONDITIONING_LABEL, STATUS_LABEL, OPENING_LABEL } from '../../lib/bm/types';
import { roomHeader, surfaceRow, notApplicable, openingArea, floorSummary, categorySummary, register, confirmItem } from '../../lib/bm/schedule';
import { exportedSurfaces } from '../../lib/bm/gbxml';
import { heightRange } from '../../lib/bm/range';
import { categoryById, ALL_CATEGORIES } from '../../lib/bm/classify';
import { V, St, Tip, Field, NumIn, TextIn, CellNum, CellSel, ColMenu, Th, useStored, sumL, ratioQ, plural, condOptions, BELOW_OPTS, ABOVE_OPTS, GAPS_OPTS } from './bm-ui.jsx';

const catOptions = ALL_CATEGORIES.map((c) => [c.id, c.label]);
const issuesOf = (p, ids) => p.findings.filter((f) => f.severity !== 'info' && (f.spaceIds?.some((i) => ids.includes(i))));

// ======================= building =======================
export function BuildingPanel({ p, answers, settings, edit, tab, setTab, openFloor, pickFloor, openSpace }) {
  const reg = useMemo(() => register(p), [p]);
  const nOut = reg.filter((r) => r.st !== 'assumed').length, nAsm = reg.length - nOut;
  const tabs = [['floors', 'Floors'], ['categories', 'Space categories'], ['assumptions', `Assumptions${reg.length ? ` (${reg.length})` : ''}`], ['basis', 'Model basis'], ['findings', 'Findings']];
  void nAsm;
  return (
    <div className="bm-room">
      <div className="bm-rhead bm-tabbar">
        <b className="bm-rname">{p.building.name}</b>
        <span className="bm-tabs2" role="tablist">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</span>
      </div>
      {tab === 'floors' && <FloorsSheet p={p} edit={edit} openFloor={openFloor} pickFloor={pickFloor} />}
      {tab === 'categories' && <CategoriesSheet p={p} answers={answers} edit={edit} />}
      {tab === 'assumptions' && <RegisterSheet p={p} reg={reg} edit={edit} openSpace={openSpace} openFloor={openFloor} />}
      {tab === 'basis' && <BasisPanel p={p} answers={answers} settings={settings} edit={edit} />}
      {tab === 'findings' && <FindingsPanel p={p} />}
    </div>
  );
}

function FloorsSheet({ p, edit, openFloor, pickFloor }) {
  const [openRows, setOpenRows] = useState(() => new Set());
  const exp = useMemo(() => exportedSurfaces(p), [p]);
  const rows = useMemo(() => p.building.floors.map((f) => floorSummary(p, f, exp)), [p, exp]);
  const T = (k) => sumL(rows.map((r) => r[k]));
  const tot = { gross: T('gross'), roomArea: T('roomArea'), conditionedArea: T('conditionedArea'), volume: T('volume'), extWall: T('extWall'), glazing: T('glazing') };
  const set = (f, k, label) => (v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), [k]: v }; }, `${f.name}: ${label} ${v} m.`);
  const toggle = (id) => setOpenRows((o) => { const x = new Set(o); x.has(id) ? x.delete(id) : x.add(id); return x; });
  return (
    <div className="bm-sbody">
      <table className="bm-sheet">
        <thead><tr><th>Floor</th><th className="n">Spaces</th><th className="n" title="Floor-to-floor height">Floor height m</th><th className="n" title="Floor outline: rooms, partitions and walls">Gross area m²</th><th className="n">Conditioned m²</th><th className="n" title="Conditioned air volume (clear height)">Volume m³</th><th className="n">External walls m²</th><th className="n">Glazing m²</th><th className="n" title="Glazing ÷ gross external wall">WWR %</th><th className="n">Findings</th></tr></thead>
        <tbody>{rows.map((r, i) => { const f = p.building.floors[i], isOpen = openRows.has(f.id);
          return [
            <tr key={f.id} className="srow" onClick={() => pickFloor(f.id)} onDoubleClick={() => openFloor(f.id)} title="Double-click to open the room schedule">
              <td><button type="button" className="bm-exp" aria-expanded={isOpen} aria-label={`Details of ${f.name}`} onClick={(e) => { e.stopPropagation(); toggle(f.id); }}>{isOpen ? '▾' : '▸'}</button>{f.name}</td>
              <td className="n">{r.spaces}</td>
              <td className="n"><CellNum q={r.floorToFloor} onCommit={set(f, 'floorToFloor', 'floor-to-floor')} /></td>
              <td className="n"><V q={r.gross} /></td><td className="n"><V q={r.conditionedArea} /></td><td className="n"><V q={r.volume} /></td>
              <td className="n"><V q={r.extWall} /></td><td className="n"><V q={r.glazing} /></td><td className="n"><V q={ratioQ(r.glazing, r.extWall)} d={1} /></td>
              <td className="n">{r.findings || ''}</td>
            </tr>,
            isOpen && <tr key={f.id + 'd'} className="drow"><td colSpan={10}>
              <span>Level <CellNum q={r.level} d={3} onCommit={set(f, 'elevation', 'level')} /> m</span>
              <span>Clear ceiling <CellNum q={r.ceiling} onCommit={set(f, 'ceilingHeight', 'clear ceiling')} /> m <Tip text="Floor default for rooms. A space category height or a room value takes precedence." /></span>
              <span>Room area <V q={r.roomArea} unit="m²" /></span><span>Analytical volume <V q={r.shellVolume} unit="m³" /></span>
              <span>Net wall <V q={r.extWallNet} unit="m²" /></span><span>Ext. doors <V q={r.doors} unit="m²" /></span><span>Ext. open passages <V q={r.passages} unit="m²" /></span>
              <span>Roof <V q={r.roof} unit="m²" /></span><span>Ground floor <V q={r.ground} unit="m²" /></span>
            </td></tr>,
          ]; })}</tbody>
        <tfoot><tr className="tot"><td>Building</td><td className="n">{rows.reduce((t, r) => t + r.spaces, 0)}</td><td />
          <td className="n"><V q={tot.gross} /></td><td className="n"><V q={tot.conditionedArea} /></td><td className="n"><V q={tot.volume} /></td><td className="n"><V q={tot.extWall} /></td><td className="n"><V q={tot.glazing} /></td>
          <td className="n"><V q={ratioQ(tot.glazing, tot.extWall)} d={1} /></td><td className="n">{rows.reduce((t, r) => t + r.findings, 0) || ''}</td></tr>
          <tr className="tot sub2"><td colSpan={3}>Summed room areas <Tip text="Net internal room areas; the gross area also includes walls, partitions and undrawn areas." /></td><td className="n"><V q={tot.roomArea} /></td><td colSpan={6} /></tr></tfoot>
      </table>
    </div>
  );
}

function CategoriesSheet({ p, answers, edit }) {
  const rows = categorySummary(p, answers);
  const floors=p.building.floors;
  const [range,setRange]=useState(null);
  const plan=range && heightRange(floors,p.building.spaces,answers.spaces,range.category,range.first,range.last);
  const applyRange=()=>{
    const h=Number(range.height.trim().replace(',','.'));
    if(!Number.isFinite(h)||h<=0)return window.alert('Enter a positive clear height in metres.');
    if(!plan?.targets.length)return;
    const name=id=>floors.find(f=>f.id===id).name;
    const summary=categoryById(range.category).label+' · '+name(range.first)+' to '+name(range.last);
    if(!window.confirm(summary+'\nSet '+plan.targets.length+' rooms to '+h+' m? '+plan.kept+' protected.'))return;
    edit(a=>{for(const id of plan.targets)a.spaces[id]={...a.spaces[id],clearHeight:h};},summary+' · '+plan.targets.length+' heights updated.');
    setRange(null);
  };
  const resetOv = (c) => edit((a) => { for (const s of p.building.spaces.filter((x) => x.category === c.id)) if (a.spaces[s.id]) { const o = { ...a.spaces[s.id] }; delete o.conditioning; delete o.clearHeight; a.spaces[s.id] = o; } }, `${c.label}: room overrides removed; rooms follow the category defaults.`);
  return (
    <div className="bm-sbody">
      {range && <div className="bm-bar bulk">
        <b>{categoryById(range.category).label}</b>
        {['first','last'].map(k=><label key={k}>{k==='first'?'From ':'To '}
          <select className="bm-fsel" value={range[k]} onChange={e=>setRange({...range,[k]:e.target.value})}>
            {floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}
          </select></label>)}
        <label>Clear height (m) <input className="bm-cin n" inputMode="decimal" value={range.height} onChange={e=>setRange({...range,height:e.target.value})}/></label>
        <span>{plan?plan.targets.length+' editable · '+plan.kept+' protected':'Check floor order'}</span>
        <button className="bm-tool on" disabled={!plan?.targets.length||!range.height.trim()} onClick={applyRange}>Apply heights</button>
        <button className="bm-link" onClick={()=>setRange(null)}>Cancel</button>
      </div>}
      <table className="bm-sheet">
        <thead><tr><th>Category</th><th className="n">Spaces</th><th className="n">Total area m²</th><th>Conditioning</th><th className="n">Default clear height m</th><th className="n" title="Rooms with their own conditioning or clear height: kept when the category changes">Room overrides</th><th className="n">To review</th></tr></thead>
        <tbody>{rows.map((c) => (
          <tr key={c.id}>
            <td>{c.label} {floors.length>1 && <button className="bm-link" aria-label={c.label+' height by floor range'} onClick={()=>setRange({category:c.id,first:floors[0].id,last:floors.at(-1).id,height:''})}>By floor</button>}{c.reviewText && <> <Tip text={`Review: ${c.reviewText}`} /></>}</td><td className="n">{c.spaces}</td><td className="n">{c.area.toFixed(2)}</td>
            <td><CellSel value={c.conditioning} st={c.condSt} options={condOptions} label={`${c.label} conditioning`} title={(c.mixed ? 'Rooms differ (individual overrides). ' : '') + STATUS_LABEL[c.condSt]} onChange={(v) => edit((a) => { a.categories[c.id] = v; }, `${c.label}: ${CONDITIONING_LABEL[v].toLowerCase()} (rooms with their own value keep it).`)} />{c.mixed && <span className="bm-mixed" title="Some rooms have their own conditioning">mixed</span>}</td>
            <td className="n">{c.fullHeight && <span className="bm-full" title="No suspended ceiling: clear height = floor-to-floor">full height</span>}<CellNum q={{ v: c.height, st: c.height === null ? 'calculated' : c.heightSt, why: 'category default' }} onCommit={(v) => edit((a) => { a.catHeight = { ...(a.catHeight || {}), [c.id]: v }; }, `${c.label}: default clear height ${v} m (rooms with their own value keep it).`)} /></td>
            <td className="n">{c.overrides ? <>{c.overrides} <button type="button" className="bm-link" onClick={() => resetOv(c)} title="Remove the rooms' own conditioning and clear height">reset</button></> : ''}</td>
            <td className="n">{c.review || ''}</td>
          </tr>))}</tbody>
        <tfoot><tr className="tot"><td>All categories</td><td className="n">{rows.reduce((t, c) => t + c.spaces, 0)}</td><td className="n">{rows.reduce((t, c) => t + c.area, 0).toFixed(2)}</td><td colSpan={4} /></tr></tfoot>
      </table>
    </div>
  );
}

function RegisterSheet({ p, reg, edit, openSpace, openFloor }) {
  const [filt, setFilt] = useState('all');
  const [sel, setSel] = useState(() => new Set());
  const list = reg.filter((r) => filt === 'all' || r.st === filt);
  const confirmable = list.filter((r) => r.confirmable);
  const allSel = confirmable.length > 0 && confirmable.every((r) => sel.has(r.key));
  useEffect(() => { setSel((s) => new Set([...s].filter((k) => reg.some((r) => r.key === k && r.confirmable)))); }, [reg]);
  const confirm = (keys) => edit((a) => { for (const k of keys) confirmItem(p, a, k); }, `Confirmed ${plural(keys.length, 'assumption')} as stated.`);
  const counts = ['missing', 'conflict', 'assumed'].map((s) => [s, reg.filter((r) => r.st === s).length]);
  return (
    <>
      <div className="bm-bar">
        <span className="bm-seg">{[['all', `All ${reg.length}`], ...counts.map(([s, n]) => [s, `${STATUS_LABEL[s]} ${n}`])].map(([k, l]) => <button key={k} type="button" className={filt === k ? 'on' : ''} onClick={() => setFilt(k)}>{l}</button>)}</span>
        <span className="bm-sp" />
        <button type="button" className="bm-tool" disabled={!sel.size} onClick={() => { confirm([...sel]); setSel(new Set()); }}>Confirm selected{sel.size ? ` (${sel.size})` : ''}</button>
        <button type="button" className="bm-tool" disabled={!confirmable.length} onClick={() => confirm(confirmable.map((r) => r.key))}>Confirm all shown</button>
      </div>
      <div className="bm-sbody">
        {!reg.length ? <p className="bm-ok">Nothing outstanding: every input is extracted or confirmed.</p> :
          <table className="bm-sheet">
            <thead><tr><th className="ck"><input type="checkbox" aria-label="Select all" checked={allSel} onChange={(e) => setSel(e.target.checked ? new Set(confirmable.map((r) => r.key)) : new Set())} /></th><th>Scope</th><th>Applies to</th><th>Item</th><th>Value used</th><th>Status</th><th>Change</th></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.key} className={sel.has(r.key) ? 'sel' : ''}>
                <td className="ck">{r.confirmable && <input type="checkbox" aria-label={`Select ${r.item}`} checked={sel.has(r.key)} onChange={(e) => setSel((s) => { const x = new Set(s); e.target.checked ? x.add(r.key) : x.delete(r.key); return x; })} />}</td>
                <td>{r.scope}</td><td>{r.target}</td><td>{r.item} <Tip text={`Affects: ${r.affects}${r.review ? `. Review: ${r.review}` : ''}`} /></td>
                <td className={'st-' + r.st}>{r.value}</td><td><St st={r.st} /></td>
                <td className="chg"><RegEditor p={p} r={r} edit={edit} openSpace={openSpace} openFloor={openFloor} />{r.confirmable && <button type="button" className="bm-link" onClick={() => confirm([r.key])}>Confirm</button>}</td>
              </tr>))}</tbody>
          </table>}
      </div>
    </>
  );
}
function RegEditor({ p, r, edit, openSpace, openFloor }) {
  const [k, id] = r.key.split(':');
  const f = p.building.floors.find((x) => x.id === id), s = p.building.spaces.find((x) => x.id === id);
  if (k === 'ftf' && f) return <NumIn className="bm-cin n" value={+f.floorToFloor.toFixed(3)} onCommit={(v) => edit((a) => { a.floors[id] = { ...(a.floors[id] || {}), floorToFloor: v }; }, `${f.name}: floor-to-floor ${v} m.`)} />;
  if (k === 'el' && f) return <NumIn className="bm-cin n" value={+f.elevation.toFixed(3)} onCommit={(v) => edit((a) => { a.floors[id] = { ...(a.floors[id] || {}), elevation: v }; }, `${f.name}: level ${v} m.`)} />;
  if (k === 'north') return <><NumIn className="bm-cin n st-assumed" aria-label="True north, degrees clockwise from plan up" value={p.north.deg} onCommit={(v) => edit((a) => { a.north = ((v % 360) + 360) % 360; }, `True north ${v}° clockwise from plan up.`)} /> °</>;
  const sel = (opts, key, label, cur) => <CellSel value={cur} st="assumed" options={opts} label={label} onChange={(v) => edit((a) => { a[key] = v; }, `${label}: ${opts.find((o) => o[0] === v)[1].toLowerCase()}.`)} />;
  if (k === 'below') return sel(BELOW_OPTS, 'below', 'Below the lowest floor', 'ground');
  if (k === 'above') return sel(ABOVE_OPTS, 'above', 'Above the top floor', 'exterior');
  if (k === 'gaps') return sel(GAPS_OPTS, 'gaps', 'Undrawn enclosed areas', 'unconditioned');
  if (k === 'win') return <><NumIn className="bm-cin n" value={p.settings.windowHeight} title="Window height" onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowHeight: v }; }, `Window height ${v} m.`)} /><NumIn className="bm-cin n" value={p.settings.windowSill} title="Sill" onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowSill: v }; }, `Window sill ${v} m.`)} /></>;
  if (k === 'door') return <NumIn className="bm-cin n" value={p.settings.doorHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), doorHeight: v }; }, `Door and passage height ${v} m.`)} />;
  if (k === 'catc') { const l = p.building.spaces.filter((x) => x.category === id); return <CellSel value={l[0]?.conditioning || 'ac'} st="assumed" options={condOptions} label="Conditioning" onChange={(v) => edit((a) => { a.categories[id] = v; }, `${categoryById(id).label}: ${CONDITIONING_LABEL[v].toLowerCase()}.`)} />; }
  if (k === 'cath') { const c = categoryById(id); return c.clearHeight === 'floor' ? null : <NumIn className="bm-cin n" value={c.clearHeight} onCommit={(v) => edit((a) => { a.catHeight = { ...(a.catHeight || {}), [id]: v }; }, `${c.label}: default clear height ${v} m.`)} />; }
  if (k === 'rcat' && s) return <CellSel value={s.category} st="assumed" options={catOptions} label="Category" onChange={(v) => edit((a) => { a.spaces[id] = { ...(a.spaces[id] || {}), category: v }; }, `${s.number}: category ${categoryById(v).label.toLowerCase()}.`)} />;
  if ((k === 'rch' || k === 'rop') && s) return <button type="button" className="bm-link" onClick={() => openSpace(id)}>Open room</button>;
  if (k === 'ch' && f) return <button type="button" className="bm-link" onClick={() => openFloor(id)}>Open floor</button>;
  return null;
}

function BasisPanel({ p, answers, settings, edit }) {
  const b = p.basis, D = answers.defaults || {};
  return (
    <div className="bm-sbody bm-pad">
      <div className="bm-fields">
        <Field label="True north (°)" st={b.north} tip="Clockwise from plan up. Needed for compass orientation and gbXML; areas do not depend on it."><NumIn value={b.north === 'missing' ? undefined : p.north.deg} onCommit={(v) => edit((a) => { a.north = ((v % 360) + 360) % 360; }, `True north ${v}°.`)} /></Field>
        <Field label="Below lowest floor" st={b.below}><select value={answers.below || 'ground'} onChange={(e) => edit((a) => { a.below = e.target.value; }, `Below the lowest floor: ${BELOW_OPTS.find((o) => o[0] === e.target.value)?.[1].toLowerCase()}.`)}>{BELOW_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Above top floor" st={b.above}><select value={answers.above || 'exterior'} onChange={(e) => edit((a) => { a.above = e.target.value; }, `Above the top floor: ${ABOVE_OPTS.find((o) => o[0] === e.target.value)?.[1].toLowerCase()}.`)}>{ABOVE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {b.gaps && <Field label="Undrawn enclosed areas" st={b.gaps}><select value={answers.gaps || 'unconditioned'} onChange={(e) => edit((a) => { a.gaps = e.target.value; }, `Undrawn enclosed areas: ${e.target.value}.`)}>{GAPS_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>}
        <Field label="Project floor-to-floor (m)" st={D.floorToFloor !== undefined ? 'confirmed' : 'assumed'} tip="Applies to floors without their own or an extracted height. Fallback 3.6 m."><NumIn value={D.floorToFloor ?? 3.6} onCommit={(v) => edit((a) => { a.defaults = { ...(a.defaults || {}), floorToFloor: v }; }, `Project floor-to-floor ${v} m (floors with their own height keep it).`)} /></Field>
        <Field label="Project clear height (m)" st={D.ceilingHeight !== undefined ? 'confirmed' : 'assumed'} tip="Applies to rooms without a room, category or floor value. Without it, rooms use their category height (fallback 3.0 m)."><NumIn value={D.ceilingHeight ?? 3.0} onCommit={(v) => edit((a) => { a.defaults = { ...(a.defaults || {}), ceilingHeight: v }; }, `Project clear height ${v} m (rooms, categories and floors with their own value keep it).`)} /></Field>
        <Field label="Window height (m)" st={b.windowHeight}><NumIn value={answers.openings?.windowHeight ?? settings.windowHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowHeight: v }; }, `Window height ${v} m.`)} /></Field>
        <Field label="Window sill (m)" st={b.windowHeight}><NumIn value={answers.openings?.windowSill ?? settings.windowSill} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowSill: v }; }, `Window sill ${v} m.`)} /></Field>
        <Field label="Door height (m)" st={b.doorHeight}><NumIn value={answers.openings?.doorHeight ?? settings.doorHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), doorHeight: v }; }, `Door and passage height ${v} m.`)} /></Field>
        <Field label="Max partition thickness (m)" tip="Room faces closer than this, facing each other, are one partition."><NumIn value={settings.maxWall} onCommit={(v) => edit((a, s) => { s.maxWall = Math.min(Math.max(v, 0.05), 2); })} /></Field>
        <Field label="Vertex join (mm)" tip="Room corners closer than this are joined (drafting gaps)."><NumIn value={settings.snapTol * 1000} onCommit={(v) => edit((a, s) => { s.snapTol = Math.min(Math.max(v, 0), 100) / 1000; })} /></Field>
      </div>
      <table className="bm-sheet bm-narrow"><thead><tr><th>Conventions and assumptions</th><th>Source</th></tr></thead>
        <tbody>{p.assumptions.map((a) => <tr key={a.id}><td className="wrap">{a.text}</td><td>{a.source === 'user' ? 'stated' : a.source === 'drawing' ? 'drawing' : 'default'}</td></tr>)}</tbody></table>
    </div>
  );
}
function FindingsPanel({ p }) {
  const order = ['error', 'warning', 'info'];
  return (
    <div className="bm-sbody">
      <table className="bm-sheet"><thead><tr><th>Level</th><th>Finding</th><th>Status</th></tr></thead>
        <tbody>{[...p.findings].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity)).map((f) => <tr key={f.id} className={'f-' + f.severity}><td>{f.severity === 'error' ? 'Error' : f.severity === 'warning' ? 'Warning' : 'Info'}</td><td className="wrap">{f.message}</td><td>{f.resolved === 'auto' ? 'Resolved automatically' : f.resolved === 'user' ? 'Stated' : 'Open'}</td></tr>)}</tbody></table>
    </div>
  );
}

// ======================= floor =======================
const FLOOR_OPT = [['perimeter', 'Perimeter m'], ['shell', 'Analytical volume m³'], ['envNet', 'Envelope net m²'], ['drawn', 'Drawn name'], ['basis', 'Clear height basis'], ['status', 'Category status']];
export function FloorPanel({ p, answers, floorId, edit, onPick, onOpen, hi }) {
  const f = p.building.floors.find((x) => x.id === floorId);
  const [sort, setSort] = useState({ k: 'number', dir: 1 });
  const [flt, setFlt] = useState({ q: '', cat: '', cond: '', st: '' });
  const [group, setGroup] = useStored('bm-floor-group', false);
  const [cols, setCols] = useStored('bm-floor-cols', []);
  const [sel, setSel] = useState(() => new Set());
  const [bulk, setBulk] = useState({ cat: '', cond: '', h: '' });
  const [offset,setOffset]=useState(0), [replace,setReplace]=useState(false);
  const anchor = useRef(null), wrap = useRef(null);
  useEffect(() => { setSel(new Set()); setReplace(false); anchor.current=null; }, [floorId,flt]);
  useEffect(()=>{setOffset(0);const el=wrap.current?.querySelector('.bm-sbody'); if(el) el.scrollTop=0;},[floorId,flt,sort,group]);
  useEffect(() => { if (hi) wrap.current?.querySelector(`tr[data-id="${hi}"]`)?.scrollIntoView({ block: "nearest" }); }, [hi]);
  const rooms = useMemo(() => p.building.spaces.filter((s) => s.floorId === floorId).map((s) => {
    const h = roomHeader(p, s);
    return { s, h, cat: categoryById(s.category).label, issues: issuesOf(p, [s.id]).length, flagged: [s.st.category, s.st.conditioning, s.st.clearHeight].some((x) => x === 'assumed') };
  }), [p, floorId]);

  const match = (r) => (!flt.q || (r.s.number + ' ' + r.s.name + ' ' + r.s.rawName).toLowerCase().includes(flt.q.toLowerCase())) && (!flt.cat || r.s.category === flt.cat) && (!flt.cond || r.s.conditioning === flt.cond)
    && (!flt.st || (flt.st === 'assumed' ? r.flagged : flt.st === 'review' ? !!r.s.review?.length : flt.st === 'conflict' ? [r.s.st.clearHeight].includes('conflict') || r.s.surfaces.some((x) => x.openings.some((o) => o.conflict)) : flt.st === 'missing' ? r.h.airVolume.v === null || r.h.extWall.v === null : flt.st === 'findings' ? r.issues > 0 : true));
  const key = { number: (r) => r.s.number, name: (r) => r.s.name, cat: (r) => r.cat, cond: (r) => CONDITIONING_LABEL[r.s.conditioning], area: (r) => r.h.area.v, clear: (r) => r.h.clearHeight.v, vol: (r) => r.h.airVolume.v, ext: (r) => r.h.extWall.v, glz: (r) => r.h.windows.v, fnd: (r) => r.issues };
  const cmp = (a, b) => { const x = key[sort.k](a), y = key[sort.k](b); return (typeof x === 'number' || typeof y === 'number' ? (x ?? -1) - (y ?? -1) : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir; };
  let list = rooms.filter(match).sort(cmp);
  if (group) list = [...list].sort((a, b) => a.cat.localeCompare(b.cat) || cmp(a, b));
  const virtual=!group && list.length>120;
  const start=virtual?Math.min(Math.max(0,list.length-60),Math.max(0,Math.floor(offset/34)-12)):0;
  const end=virtual?Math.min(list.length,start+60):list.length;
  useEffect(()=>{
    if(!virtual||!hi)return;
    const pos=list.findIndex(r=>r.s.id===hi), el=wrap.current?.querySelector('.bm-sbody');
    if(el&&pos>=0&&(pos<start||pos>=end)) el.scrollTop=pos*34;
  },[hi]);
  if(!f)return null;
  const show = (k) => cols.includes(k);
  const setRoom = (id, k, v, label) => edit((a) => { a.spaces[id] = { ...(a.spaces[id] || {}), [k]: v }; }, label);
  const pasteDown = (startId, k, vals, parse) => {
    const i0 = list.findIndex((r) => r.s.id === startId), targets = list.slice(i0, i0 + vals.length);
    if(targets.length!==vals.length || vals.some(v=>!String(v).trim() || (k==='clearHeight' && (!Number.isFinite(Number(v)) || Number(v)<=0))))return window.alert('Check pasted values and the available rows. No changes made.');
    if(targets.some(({s})=>answers.spaces[s.id]?.[k]!=null || ['confirmed','extracted'].includes(s.st[k])) && !window.confirm('Replace existing values in '+targets.length+' rows?'))return;
    edit((a) => { targets.forEach((r, i) => { const v = parse(vals[i]); if (v !== undefined && v !== '') a.spaces[r.s.id] = { ...(a.spaces[r.s.id] || {}), [k]: v }; }); }, `Pasted ${plural(targets.length, 'value')} into ${k === 'clearHeight' ? 'clear height' : 'room name'}.`);
  };
  const click = (e, r, i) => {
    onPick(r.s.id);
    if (e.shiftKey && anchor.current !== null) { const [a0, a1] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]; setSel(new Set(list.slice(a0, a1 + 1).map((x) => x.s.id))); return; }
    if (e.ctrlKey || e.metaKey) { setSel((s0) => { const x = new Set(s0); x.has(r.s.id) ? x.delete(r.s.id) : x.add(r.s.id); return x; }); anchor.current = i; return; }
    anchor.current = i;
  };
  const selRows = list.filter((r) => sel.has(r.s.id));
  const applyBulk = () => {
    const h=Number(String(bulk.h).trim().replace(',','.'));
    if(bulk.h && (!Number.isFinite(h)||h<=0))return window.alert('Enter a positive clear height in metres.');
    const changes=[];
    for(const {s} of selRows){
      const patch={};
      const prior=answers.spaces[s.id]||{};
      for(const [field,val] of Object.entries({category:bulk.cat,conditioning:bulk.cond,clearHeight:h})){
        if(!val)continue;
        if(!replace && (prior[field]!=null || ['confirmed','extracted','conflict'].includes(s.st[field])))continue;
        patch[field]=val;
      }
      if(Object.keys(patch).length) changes.push([s.id,patch]);
    }
    if(!changes.length)return window.alert('All selected values are protected.');
    if(!window.confirm('Apply changes to '+changes.length+' of '+selRows.length+' selected rooms? '+(replace?'Includes existing overrides.':'Source and confirmed values are protected.')))return;
    edit(a=>{for(const [id,patch] of changes) a.spaces[id]={...a.spaces[id],...patch};},'Updated '+changes.length+' rooms.');
    setReplace(false);
    setBulk({ cat: '', cond: '', h: '' });
  };
  const resetSel = () => edit((a) => { for (const r of selRows) { const o = { ...(a.spaces[r.s.id] || {}) }; delete o.category; delete o.conditioning; delete o.clearHeight; a.spaces[r.s.id] = o; } }, `${plural(selRows.length, 'room')}: own values removed; they follow the category and floor defaults.`);
  const copy = () => {
    const head = ['Room ID', 'Room name', 'Category', 'Conditioning', 'Area m²', 'Clear height m', 'Volume m³', 'External wall m²', 'Glazing m²', 'Findings'];
    const val = (q) => (q.v === null ? 'missing' : q.v.toFixed(2));
    const lines = (selRows.length ? selRows : list).map((r) => [r.s.number, r.s.name, r.cat, CONDITIONING_LABEL[r.s.conditioning], val(r.h.area), val(r.h.clearHeight), val(r.h.airVolume), val(r.h.extWall), val(r.h.windows), r.issues].join('\t'));
    navigator.clipboard?.writeText([head.join('\t'), ...lines].join('\n'));
  };
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'a' && e.target.tagName !== 'INPUT') { e.preventDefault(); setSel(new Set(list.map((r) => r.s.id))); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'c' && e.target.tagName !== 'INPUT') { e.preventDefault(); copy(); }
    if (e.key === 'Escape') setSel(new Set());
  };
  const nOpt = FLOOR_OPT.filter(([k]) => show(k)).length;
  const totRow = (l, label, cls) => (
    <tr className={cls} key={label}><td className="ck" /><td colSpan={4}>{label}<span className="bm-cnt">{plural(l.length, 'room')}</span></td>
      <td className="n"><V q={sumL(l.map((r) => r.h.area))} /></td><td /><td className="n"><V q={sumL(l.map((r) => r.h.airVolume))} /></td><td className="n"><V q={sumL(l.map((r) => r.h.extWall))} /></td><td className="n"><V q={sumL(l.map((r) => r.h.windows))} /></td><td className="n">{l.reduce((t, r) => t + r.issues, 0) || ''}</td>
      {nOpt > 0 && <td colSpan={nOpt} />}</tr>);
  const body = [];
  const spacer=(n,key)=><tr key={key} aria-hidden="true"><td style={{height:n*34,padding:0,border:0}} colSpan={11+nOpt}/></tr>;
  if(start)body.push(spacer(start,'above'));
  list.slice(start,end).forEach((r, j) => {
    const i=start+j;
    const s = r.s, h = r.h;
    body.push(
      <tr key={s.id} data-id={s.id} className={'srow' + (sel.has(s.id) ? ' sel' : '') + (hi === s.id ? ' on' : '')} onClick={(e) => click(e, r, i)} onDoubleClick={() => onOpen(s.id)}>
        <td className="ck"><input type="checkbox" aria-label={`Select ${s.number}`} checked={sel.has(s.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => { setSel((s0) => { const x = new Set(s0); e.target.checked ? x.add(s.id) : x.delete(s.id); return x; }); anchor.current = i; }} /></td>
        <td className="id"><button className="bm-link" onClick={e=>{e.stopPropagation();onOpen(s.id);}}>{s.number}</button></td>
        <td><TextIn className={'bm-cin st-' + s.st.name} value={s.name} onCommit={(v) => setRoom(s.id, 'name', v, `${s.number}: name ${v}.`)} onPasteMany={(vals) => pasteDown(s.id, 'name', vals, (x) => x)} /></td>
        <td><CellSel value={s.category} st={s.st.category} options={catOptions} label={`${s.number} category`} title={(s.review?.length ? 'Review: ' + s.review.join('; ') + '. ' : '') + STATUS_LABEL[s.st.category]} onChange={(v) => setRoom(s.id, 'category', v, `${s.number}: category ${categoryById(v).label.toLowerCase()}.`)} />{s.review?.length ? <span className="bm-rv" title={'Review: ' + s.review.join('; ')}>?</span> : null}</td>
        <td><CellSel value={s.conditioning} st={s.st.conditioning} options={condOptions} label={`${s.number} conditioning`} onChange={(v) => setRoom(s.id, 'conditioning', v, `${s.number}: ${CONDITIONING_LABEL[v].toLowerCase()}.`)} /></td>
        <td className="n"><V q={h.area} /></td>
        <td className="n"><CellNum q={h.clearHeight} onCommit={(v) => setRoom(s.id, 'clearHeight', v, `${s.number}: clear height ${v} m.`)} onPasteMany={(vals) => pasteDown(s.id, 'clearHeight', vals, (x) => { const v = parseFloat(String(x).replace(',', '.')); return Number.isFinite(v) ? v : undefined; })} /></td>
        <td className="n"><V q={h.airVolume} /></td><td className="n"><V q={h.extWall} /></td><td className="n">{h.windows.v ? <V q={h.windows} /> : ''}</td>
        <td className="n">{r.issues ? <span className="bm-fnd" title={h.findings.filter((x) => x.severity !== 'info').map((x) => x.message).join('\n')}>{r.issues}</span> : ''}</td>
        {show('perimeter') && <td className="n"><V q={h.perimeter} /></td>}
        {show('shell') && <td className="n"><V q={h.shellVolume} /></td>}
        {show('envNet') && <td className="n"><V q={h.envNet} /></td>}
        {show('drawn') && <td>{s.rawName}</td>}
        {show('basis') && <td>{s.clearBasis}</td>}
        {show('status') && <td><St st={s.st.category} /></td>}
      </tr>);
    if (group && (i === list.length - 1 || list[i + 1].cat !== r.cat)) { const g = list.filter((x) => x.cat === r.cat); body.push(totRow(g, `${r.cat} subtotal`, 'sub')); }
  });
  return (
    <div className="bm-room" onKeyDown={onKey} tabIndex={-1} ref={wrap}>
      <div className="bm-rhead">
        <div className="bm-rrow">
          <b className="bm-rname">{f.name}</b>
          <label className="bm-rf">Level <CellNum q={{ v: f.elevation, st: f.st.elevation, why: f.heightSource.elevation }} d={3} onCommit={(v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), elevation: v }; }, `${f.name}: level ${v} m.`)} /> m</label>
          <label className="bm-rf">Floor height <CellNum q={{ v: f.floorToFloor, st: f.st.floorToFloor, why: f.heightSource.floorToFloor }} onCommit={(v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), floorToFloor: v }; }, `${f.name}: floor-to-floor ${v} m.`)} /> m</label>
          <label className="bm-rf">Clear ceiling <CellNum q={{ v: f.ceilingHeight, st: f.st.ceilingHeight, why: f.heightSource.ceilingHeight }} onCommit={(v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), ceilingHeight: v }; }, `${f.name}: clear ceiling ${v} m (rooms with a category or own value keep it).`)} /> m <Tip text="Floor default for rooms without their own or a category height stated by you. Changing it keeps room overrides." /></label>
          <label className="bm-rf"><input type="checkbox" checked={f.belowGrade} onChange={(e) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), belowGrade: e.target.checked }; }, `${f.name}: ${e.target.checked ? 'below grade' : 'above grade'}.`)} /> Below grade</label>
        </div>
        <div className="bm-rrow">
          <label className="bm-rf">Find <input className="bm-filter" type="search" aria-label="Filter rooms by number or name" value={flt.q} onChange={(e) => setFlt({ ...flt, q: e.target.value })} /></label>
          <select className="bm-fsel" aria-label="Category filter" value={flt.cat} onChange={(e) => setFlt({ ...flt, cat: e.target.value })}><option value="">All categories</option>{ALL_CATEGORIES.filter((c) => rooms.some((r) => r.s.category === c.id)).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          <select className="bm-fsel" aria-label="Conditioning filter" value={flt.cond} onChange={(e) => setFlt({ ...flt, cond: e.target.value })}><option value="">All conditioning</option>{condOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select className="bm-fsel" aria-label="Status filter" value={flt.st} onChange={(e) => setFlt({ ...flt, st: e.target.value })}><option value="">All values</option><option value="assumed">With assumed values</option><option value="review">To review</option><option value="conflict">Conflicts</option><option value="missing">Missing quantities</option><option value="findings">With findings</option></select>
          <span className="bm-sp" />
          <button type="button" className={'bm-tool' + (group ? ' on' : '')} onClick={() => setGroup(!group)} title="Subtotals by category">Group</button>
          <button type="button" className="bm-tool" onClick={copy} title="Copy selected rows (or all shown) for Excel. Ctrl+C">Copy</button>
          <ColMenu cols={cols} setCols={setCols} options={FLOOR_OPT} />
        </div>
      </div>
      {sel.size > 0 && (
        <div className="bm-bar bulk">
          <b>{selRows.length} selected</b>
          <label><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/> Include overrides</label>
          <select className="bm-fsel" aria-label="Set category" value={bulk.cat} onChange={(e) => setBulk({ ...bulk, cat: e.target.value })}><option value="">Category…</option>{catOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select className="bm-fsel" aria-label="Set conditioning" value={bulk.cond} onChange={(e) => setBulk({ ...bulk, cond: e.target.value })}><option value="">Conditioning…</option>{condOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <label className="bm-rf">Clear h <input className="bm-cin n" inputMode="decimal" aria-label="Set clear height" value={bulk.h} onChange={(e) => setBulk({ ...bulk, h: e.target.value })} /> m</label>
          <button type="button" className="bm-tool on" disabled={!bulk.cat && !bulk.cond && !Number.isFinite(parseFloat(bulk.h))} onClick={applyBulk}>Apply</button>
          <button type="button" className="bm-tool" onClick={resetSel} title="Remove the rooms' own category, conditioning and clear height">Use defaults</button>
          <button type="button" className="bm-link" onClick={() => setSel(new Set())}>Clear selection</button>
        </div>
      )}
      <div className="bm-sbody" onScroll={e=>{if(virtual)setOffset(e.currentTarget.scrollTop);}}>
        <table className={'bm-sheet'+(virtual?' bm-windowed':'')}>
          <thead><tr>
            <th className="ck"><input type="checkbox" aria-label="Select all shown" checked={list.length > 0 && list.every((r) => sel.has(r.s.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((r) => r.s.id)) : new Set())} /></th>
            <Th k="number" sort={sort} setSort={setSort} className="id">Room ID</Th><Th k="name" sort={sort} setSort={setSort}>Room name</Th><Th k="cat" sort={sort} setSort={setSort}>Category</Th><Th k="cond" sort={sort} setSort={setSort}>Conditioning</Th>
            <Th k="area" sort={sort} setSort={setSort} className="n">Area m²</Th><Th k="clear" sort={sort} setSort={setSort} className="n">Clear h m</Th><Th k="vol" sort={sort} setSort={setSort} className="n" title="Air volume (clear height)">Volume m³</Th>
            <Th k="ext" sort={sort} setSort={setSort} className="n">Ext. wall m²</Th><Th k="glz" sort={sort} setSort={setSort} className="n">Glazing m²</Th><Th k="fnd" sort={sort} setSort={setSort} className="n">Findings</Th>
            {FLOOR_OPT.filter(([k]) => show(k)).map(([k, l]) => <th key={k} className={['perimeter', 'shell', 'envNet'].includes(k) ? 'n' : ''}>{l}</th>)}
          </tr></thead>
          <tbody>{body}{end<list.length&&spacer(list.length-end,"below")}</tbody>
          <tfoot>{totRow(list, list.length === rooms.length ? `${f.name} total` : `Shown (${list.length} of ${rooms.length})`, 'tot')}</tfoot>
        </table>
      </div>
    </div>
  );
}

// ======================= room =======================
const OPT_COLS = [['length', 'Length m'], ['tilt', 'Tilt °'], ['azimuth', 'Azimuth °'], ['gbxml', 'gbXML type'], ['status', 'Boundary status'], ['sid', 'Surface id']];
const OPEN_COLS = [['windows', 'Glass m²', '', 'window'], ['doors', 'Door m²', '', 'door'], ['passages', 'Open passages m²', 'Openings without a door leaf or glazing', 'passage']];
const GROUPS = [['wall', 'Walls'], ['floor', 'Floor'], ['top', 'Ceiling / roof']];
const groupOf = (x) => (x.kind === 'wall' ? 'wall' : x.kind === 'floor' ? 'floor' : 'top');
export function SpacePanel({ p, s, answers, edit, surf, setSurf }) {
  const h = roomHeader(p, s);
  const fl = p.building.floors.find((f) => f.id === s.floorId);
  const [props, setProps] = useStored('bm-room-props', false);
  const [cols, setCols] = useStored('bm-room-cols', []);
  const [subs, setSubs] = useStored('bm-room-subtotals', false);
  const [openRows, setOpenRows] = useState(() => new Set());
  const body = useRef(null);
  const setSp = (k, label) => (v) => edit((a) => { a.spaces[s.id] = { ...(a.spaces[s.id] || {}), [k]: v }; }, `${s.number}: ${label} ${k === 'conditioning' ? CONDITIONING_LABEL[v].toLowerCase() : k === 'category' ? categoryById(v).label.toLowerCase() : v}${k === 'clearHeight' ? ' m' : ''}.`);
  const rows = useMemo(() => {
    const n = { wall: 0, floor: 0, top: 0 };
    return GROUPS.flatMap(([g]) => s.surfaces.filter((x) => groupOf(x) === g && !notApplicable(p, x)).map((x) => {
      const r = surfaceRow(p, x);
      const pre = g === 'wall' ? 'W' : g === 'floor' ? 'F' : r.name === 'Roof' ? 'R' : 'C';
      return { ...r, g, sid: pre + ++n[g], surface: x };
    }));
  }, [p, s]);
  // opening columns only when the room has that kind of opening on a listed surface
  const oc = OPEN_COLS.filter(([k]) => rows.some((r) => r[k].v > 0));
  useEffect(() => { setOpenRows(new Set()); }, [s.id]);
  useEffect(() => { if (surf) body.current?.querySelector(`tr[data-id="${surf}"]`)?.scrollIntoView({ block: 'nearest' }); }, [surf]);
  const show = (k) => cols.includes(k);
  const nOpt = OPT_COLS.filter(([k]) => show(k)).length;
  const toggleRow = (id) => setOpenRows((o) => { const x = new Set(o); x.has(id) ? x.delete(id) : x.add(id); return x; });
  const issues = h.findings.filter((f) => f.severity !== 'info');
  const env = rows.filter((r) => r.surface.boundary === 'exterior' || r.surface.boundary === 'ground');
  const plan = p.basis.north === 'missing';
  const Num = ({ q, blank }) => <td className="n">{blank && q.v === 0 ? '' : <V q={q} />}</td>;
  const totals = (l, label, cls) => (
    <tr className={cls} key={label}><td colSpan={4}>{label}<span className="bm-cnt">{plural(l.length, 'surface')}</span></td>
      <Num q={sumL(l.map((r) => r.gross))} />{oc.map(([k]) => <Num key={k} q={sumL(l.map((r) => r[k]))} blank />)}<Num q={sumL(l.map((r) => r.net))} />
      {nOpt > 0 && <td colSpan={nOpt} />}</tr>);
  return (
    <div className="bm-room">
      <div className="bm-rhead">
        <div className="bm-rrow">
          <b className="bm-rid">{s.number}</b><span className="bm-rname">{s.name}</span>
          <label className="bm-rf">Category <CellSel value={s.category} st={s.st.category} options={catOptions} label="Category" title={(s.review?.length ? 'Review: ' + s.review.join('; ') + '. ' : '') + STATUS_LABEL[s.st.category]} onChange={setSp('category', 'category')} />{s.review?.length ? <span className="bm-rv" title={'Review: ' + s.review.join('; ')}>?</span> : null}</label>
          <label className="bm-rf">Conditioning <CellSel value={s.conditioning} st={s.st.conditioning} options={condOptions} label="Conditioning" onChange={setSp('conditioning', 'conditioning')} /></label>
          <label className="bm-rf">Clear h <CellNum q={h.clearHeight} onCommit={setSp('clearHeight', 'clear height')} /> m</label>
        </div>
        <div className="bm-rrow">
          <span className="bm-rf">Area <V q={h.area} unit="m²" /></span>
          <span className="bm-rf">Volume <V q={h.airVolume} unit="m³" /></span>
          <span className="bm-rf">Perimeter <V q={h.perimeter} unit="m" /></span>
          {issues.length > 0 && <button type="button" className="bm-rissue" onClick={() => setProps(true)}>{plural(issues.length, 'finding')}</button>}
          <span className="bm-sp" />
          <button type="button" className={'bm-tool' + (subs ? ' on' : '')} onClick={() => setSubs(!subs)} title="Group subtotals and the all-surface total">Subtotals</button>
          <button type="button" className={'bm-tool' + (props ? ' on' : '')} aria-expanded={props} onClick={() => setProps(!props)}>Properties</button>
          <ColMenu cols={cols} setCols={setCols} options={OPT_COLS} />
        </div>
      </div>
      {props && (
        <div className="bm-rprops">
          <table className="bm-pt"><tbody>
            <tr><th>Number</th><td><TextIn value={s.number} onCommit={setSp('number', 'number')} /></td><th>Name <St st={s.st.name} /></th><td><TextIn value={s.name} onCommit={setSp('name', 'name')} /></td><th>Drawn name</th><td>{s.rawName || '–'}</td></tr>
            <tr><th>Level</th><td><V q={{ v: s.z0, st: fl.st.elevation, why: fl.heightSource.elevation }} d={3} unit="m" /></td>
              <th>Analytical volume <Tip text="Floor to the analytical top (floor above or roof plane)." /></th><td><V q={h.shellVolume} unit="m³" /></td><th>Analytical height</th><td>{s.top.kind === 'flat' ? <V q={h.shellHeight} unit="m" /> : 'Sloped plane'}</td></tr>
            <tr><th>Envelope gross / net</th><td><V q={h.envGross} unit="m²" /> / <V q={h.envNet} unit="m²" /></td><th>Clear height basis</th><td>{s.clearBasis}</td><th>Vertical shaft</th><td>{h.shaft || '–'}</td></tr>
            {s.review?.length ? <tr><th>Review</th><td colSpan={5} className="wrap">{s.review.join('; ')}</td></tr> : null}
            <tr><th>Ceiling</th><td><select aria-label="Suspended ceiling" value={String(answers.spaces[s.id]?.suspendedCeiling??'')} onChange={e=>{
              const value=e.target.value;
              edit(a=>{const room=(a.spaces[s.id]||={});if(!value)delete room.suspendedCeiling;else room.suspendedCeiling=value==='true';},'Ceiling updated');
            }}><option value="">Automatic</option><option value="true">Suspended</option><option value="false">Open to slab</option></select></td>
            <th>Underside height (m)</th><td><TextIn value={String(answers.spaces[s.id]?.undersideHeight??'')} onCommit={v=>{
              if(v.trim()&&!(Number.isFinite(+v)&&+v>0))return window.alert('Enter a positive height or clear it.');
              edit(a=>{const room=(a.spaces[s.id]||={});if(v.trim())room.undersideHeight=+v;else delete room.undersideHeight;},'Underside updated');
            }}/></td><th>Enclosed air</th><td><V q={h.enclosedVolume} unit="m³"/></td></tr>
            <tr><th>Comment</th><td colSpan={5}><TextIn value={answers.comments?.[s.id]||''} onCommit={v=>edit(a=>{(a.comments||={})[s.id]=v;},'Room comment updated')}/></td></tr>
            <tr><th>Source</th><td colSpan={5} className="src">{h.source}{h.labelSource && ` · label ${h.labelSource}`}</td></tr>
            {h.findings.map((f) => <tr key={f.id} className={f.severity}><th>{f.severity === 'error' ? 'Error' : f.severity === 'warning' ? 'Warning' : 'Info'}</th><td colSpan={5}>{f.message}</td></tr>)}
          </tbody></table>
        </div>
      )}
      <div className="bm-sbody" ref={body}>
        <table className="bm-sheet">
          <thead><tr><th className="id">ID</th><th>Surface</th><th>Exposure / Adjacent</th><th title={plan ? 'True north missing: directions relative to plan up' : ''}>{plan ? 'Plan direction' : 'Orientation'}</th><th className="n">Gross m²</th>{oc.map(([k, l, t]) => <th key={k} className="n" title={t}>{l}</th>)}<th className="n">Net m²</th>
            {OPT_COLS.filter(([k]) => show(k)).map(([k, l]) => <th key={k} className={k === 'gbxml' || k === 'status' || k === 'sid' ? '' : 'n'}>{l}</th>)}</tr></thead>
          <tbody>
            {GROUPS.map(([g, label]) => {
              const l = rows.filter((r) => r.g === g); if (!l.length) return null;
              return [
                ...l.flatMap((r) => {
                  const ops = r.surface.openings, isOpen = openRows.has(r.id);
                  return [
                    <tr key={r.id} data-id={r.id} className={'srow' + (r.id === surf ? ' on' : '')} onClick={() => setSurf(r.id === surf ? null : r.id)}>
                      <td className="id" title={r.id}>{ops.length ? <button type="button" className="bm-exp" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} openings of ${r.sid}`} onClick={(e) => { e.stopPropagation(); toggleRow(r.id); }}>{isOpen ? '▾' : '▸'}</button> : <span className="bm-exp" />}{r.sid}</td>
                      <td>{r.name}{r.note && <> <Tip text={r.note} /></>}</td>
                      <td className={r.boundarySt === 'assumed' ? 'st-assumed' : ''} title={r.boundarySt === 'assumed' ? `Assumed: ${r.boundaryWhy}` : r.adjacentCond}>{r.boundarySt === 'missing' ? <span className="bm-v missing" title={`Missing: ${r.boundaryWhy}`}>missing</span> : r.adjacentRoom ? <>{r.adjacentRoom}<span className={'bm-ctag c-' + r.adjacentShort}>{r.adjacentShort}</span></> : r.boundary}</td>
                      <td>{r.azimuth.st === 'missing' ? <span className="bm-v plan" title="True north missing: direction relative to plan up">{r.orientation}</span> : r.orientation}</td>
                      <Num q={r.gross} />{oc.map(([k]) => <Num key={k} q={r[k]} blank />)}<Num q={r.net} />
                      {show('length') && <td className="n">{r.length !== null ? r.length.toFixed(2) : ''}</td>}
                      {show('tilt') && <td className="n">{r.tilt.toFixed(0)}</td>}
                      {show('azimuth') && <td className="n">{r.azimuth.v === null ? <span className="bm-v missing" title="Missing: true north">missing</span> : r.azimuth.v.toFixed(0)}</td>}
                      {show('gbxml') && <td>{r.type}</td>}
                      {show('status') && <td><St st={r.boundarySt} /></td>}
                      {show('sid') && <td className="src">{r.id}</td>}
                    </tr>,
                    ...(isOpen ? ops.map((o, i) => { const a = openingArea(o);
                      return <tr key={o.id} className="orow" onClick={() => setSurf(r.id)}>
                        <td className="id">{r.sid}.{i + 1}</td><td><select aria-label={'Opening type '+o.id} value={o.type} onChange={e=>{
                          const next=e.target.value;
                          if(window.confirm('Update this opening on all shared surfaces? Verify sill and height afterwards.'))
                            edit(a=>{(a.openingTypes||={})[o.source.file+'|'+o.source.entity]=next;},'Updated opening type');
                        }}>{Object.entries(OPENING_LABEL).map(([type,label])=><option key={type} value={type}>{label}</option>)}</select></td>
                        <td title={`${o.source.file} · ${o.source.entity}`}>{o.width.toFixed(2)} × <span className={o.conflict ? 'bm-v conflict' : o.heightSource === 'default' ? 'bm-v assumed' : ''} title={o.conflict ? 'Conflict: ' + o.conflict : o.heightSource === 'default' ? 'Assumed: default opening height' : ''}>{o.height.toFixed(2)}</span> m{o.type === 'window' ? `, sill ${o.sill.toFixed(2)}` : ''}</td><td />
                        <td className="n" />{oc.map(([k, , , t]) => <td key={k} className="n">{o.type === t ? <V q={a} /> : ''}</td>)}<td className="n" />
                        {nOpt > 0 && <td colSpan={nOpt} />}</tr>; }) : []),
                  ];
                }),
                subs && l.length > 1 ? totals(l, `${label} subtotal`, 'sub') : null,
              ];
            })}
          </tbody>
          <tfoot>
            {totals(env, 'Envelope (outdoor air and ground)', 'tot')}
            {subs && totals(rows, 'All surfaces', 'tot')}
          </tfoot>
        </table>
      </div>
    </div>
  );
}
