// The three schedule levels of the workspace, one spreadsheet design throughout:
//   Building → floor-by-floor schedule, space categories (defaults), assumptions register, model basis, findings
//   Floor    → editable room schedule (selection, bulk edit, sort, filter, subtotals, copy and paste)
//   Room     → surface schedule (expandable openings, envelope totals)
// All quantities come from the schedule layer (src/lib/bm/schedule.ts), the single source also used by Excel and gbXML.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CONDITIONING_LABEL, STATUS_LABEL, OPENING_LABEL } from '../../lib/bm/types';
import { isOutsideWall, wallFacing, WALL_DIRS, DIR_NAME, roomHeader, surfaceRow, notApplicable, openingArea, floorSummary, categorySummary, register, confirmItem } from '../../lib/bm/schedule';
import { exportedSurfaces } from '../../lib/bm/gbxml';
import { heightRange } from '../../lib/bm/range';
import { typeDef } from '../../lib/bm/classify';
import { typeLabel, USE_LABEL } from '../../lib/bm/spacetypes';
import { TypePick, projectTypes, typePatch } from './TypePick.jsx';
import { V, St, Tip, Field, NumIn, TextIn, CellNum, CellSel, ColMenu, Th, useStored, FloatWin, Cell, LookV2, EditText, sumL, ratioQ, plural, condOptions, BELOW_OPTS, ABOVE_OPTS, GAPS_OPTS } from './bm-ui.jsx';
import { Ico } from './WorkspaceUi.jsx';

const issuesOf = (p, ids) => p.findings.filter((f) => f.severity !== 'info' && (f.spaceIds?.some((i) => ids.includes(i))));

// ======================= building =======================
export function BuildingPanel({ p, answers, settings, edit, tab, setTab, openFloor, pickFloor, openSpace, win, setWin }) {
  const reg = useMemo(() => register(p), [p]);
  const nOut = reg.filter((r) => r.st !== 'assumed').length, nAsm = reg.length - nOut;
  const tabs = [['floors', 'Floors'], ['categories', 'Space types'], ['assumptions', `Assumptions${reg.length ? ` (${reg.length})` : ''}`], ['basis', 'Model basis'], ['findings', 'Findings']];
  void nAsm;
  const v2 = useContext(LookV2);
  const sp = p.building.spaces;
  const tot = (k) => ({ v: sp.reduce((t, x) => t + (x[k] || 0), 0), st: 'calculated' });
  return (
    <div className="bm-room">
      <div className="bm-strip">
        <Cell label="Building" w={200} className="name" title={p.building.name}><b>{p.building.name}</b></Cell>
        <Cell label="Floors" w={52}>{p.building.floors.length}</Cell>
        <Cell label="Rooms" w={52}>{sp.length}</Cell>
        <Cell label="Room area" unit="m²" w={88}><V q={tot('floorArea')} /></Cell>
        <Cell label="Volume" unit="m³" w={84}><V q={tot('airVolume')} /></Cell>
        {!v2 && <Cell label="Open items" w={72}>{reg.length ? <button type="button" className="bm-link" onClick={() => { setTab('assumptions'); setWin(true); }}>{reg.length}</button> : '–'}</Cell>}
        <button type="button" className={'bm-tool bm-strip-btn' + (win ? ' on' : '')} aria-expanded={win} aria-haspopup="dialog" onClick={() => setWin(!win)}><Ico n="props" />Properties</button>
      </div>
      {win && <FloatWin id="building" title="Building properties" sub={p.building.name} w={Math.min(980, window.innerWidth - 60)} h={Math.min(560, window.innerHeight - 220)} onClose={() => setWin(false)}>
      <div className="bm-room">
      <div className="bm-rhead bm-tabbar">
        <span className="bm-tabs2" role="tablist">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</span>
      </div>
      {tab === 'floors' && <FloorsSheet p={p} edit={edit} openFloor={openFloor} pickFloor={pickFloor} />}
      {tab === 'categories' && <CategoriesSheet p={p} answers={answers} edit={edit} />}
      {tab === 'assumptions' && <RegisterSheet p={p} reg={reg} edit={edit} openSpace={openSpace} openFloor={openFloor} />}
      {tab === 'basis' && <BasisPanel p={p} answers={answers} settings={settings} edit={edit} />}
      {tab === 'findings' && <FindingsPanel p={p} />}
      </div>
      </FloatWin>}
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
    const summary=typeLabel(range.category)+' · '+name(range.first)+' to '+name(range.last);
    if(!window.confirm(summary+'\nSet '+plan.targets.length+' rooms to '+h+' m? '+plan.kept+' protected.'))return;
    edit(a=>{for(const id of plan.targets)a.spaces[id]={...a.spaces[id],clearHeight:h};},summary+' · '+plan.targets.length+' heights updated.');
    setRange(null);
  };
  const resetOv = (c) => edit((a) => { for (const s of p.building.spaces.filter((x) => x.spaceType === c.id)) if (a.spaces[s.id]) { const o = { ...a.spaces[s.id] }; delete o.conditioning; delete o.clearHeight; a.spaces[s.id] = o; } }, `${c.label}: room overrides removed; rooms follow the defaults of the space type.`);
  return (
    <div className="bm-sbody">
      {range && <div className="bm-bar bulk">
        <b>{typeLabel(range.category)}</b>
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
        <thead><tr><th>Space type</th><th>Standard</th><th className="n">Spaces</th><th className="n">Total area m²</th><th>Conditioning</th><th className="n">Default clear height m</th><th className="n" title="Rooms with their own conditioning or clear height: kept when the default changes">Room overrides</th><th className="n">To review</th></tr></thead>
        <tbody>{rows.map((c) => (
          <tr key={c.id}>
            <td>{c.label} {floors.length>1 && <button className="bm-link" aria-label={c.label+' height by floor range'} onClick={()=>setRange({category:c.id,first:floors[0].id,last:floors.at(-1).id,height:''})}>By floor</button>}{c.reviewText && <> <Tip text={`Review: ${c.reviewText}`} /></>}</td><td>{c.standard}</td><td className="n">{c.spaces}</td><td className="n">{c.area.toFixed(2)}</td>
            <td><CellSel value={c.conditioning} st={c.condSt} options={condOptions} label={`${c.label} conditioning`} title={(c.mixed ? 'Rooms differ (individual overrides). ' : '') + STATUS_LABEL[c.condSt]} onChange={(v) => edit((a) => { a.categories[c.id] = v; }, `${c.label}: ${CONDITIONING_LABEL[v].toLowerCase()} (rooms with their own value keep it).`)} />{c.mixed && <span className="bm-mixed" title="Some rooms have their own conditioning">mixed</span>}</td>
            <td className="n">{c.fullHeight && <span className="bm-full" title="No suspended ceiling: clear height = floor-to-floor">full height</span>}{c.varies && <span className="bm-full">{c.varies}</span>}<CellNum q={{ v: c.height, st: c.height === null ? 'calculated' : c.heightSt, why: 'default of the space type' }} onCommit={(v) => edit((a) => { a.catHeight = { ...(a.catHeight || {}), [c.id]: v }; }, `${c.label}: default clear height ${v} m (rooms with their own value keep it).`)} /></td>
            <td className="n">{c.overrides ? <>{c.overrides} <button type="button" className="bm-link" onClick={() => resetOv(c)} title="Remove the rooms' own conditioning and clear height">reset</button></> : ''}</td>
            <td className="n">{c.review || ''}</td>
          </tr>))}</tbody>
        <tfoot><tr className="tot"><td>All space types</td><td /><td className="n">{rows.reduce((t, c) => t + c.spaces, 0)}</td><td className="n">{rows.reduce((t, c) => t + c.area, 0).toFixed(2)}</td><td colSpan={4} /></tr></tfoot>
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
  if (k === 'catc') { const l = p.building.spaces.filter((x) => x.spaceType === id); return <CellSel value={l[0]?.conditioning || 'ac'} st="assumed" options={condOptions} label="Conditioning" onChange={(v) => edit((a) => { a.categories[id] = v; }, `${typeLabel(id)}: ${CONDITIONING_LABEL[v].toLowerCase()}.`)} />; }
  if (k === 'cath') { const c = typeDef(id, p.building.spaces.find((x) => x.spaceType === id)?.category); return c.clearHeight === 'floor' ? null : <NumIn className="bm-cin n" value={c.clearHeight} onCommit={(v) => edit((a) => { a.catHeight = { ...(a.catHeight || {}), [id]: v }; }, `${c.label}: default clear height ${v} m.`)} />; }
  if (k === 'rcat' && s) return <TypePick p={p} value={s.spaceType} name={s.rawName || s.name} label="Space type" onChange={(v) => edit((a) => { a.spaces[id] = { ...(a.spaces[id] || {}), ...typePatch(v) }; }, `${s.number}: ${typeLabel(v)}.`)} />;
  if ((k === 'rch' || k === 'rop') && s) return <button type="button" className="bm-link" onClick={() => openSpace(id)}>Open room</button>;
  if (k === 'ch' && f) return <button type="button" className="bm-link" onClick={() => openFloor(id)}>Open floor</button>;
  return null;
}

function BasisPanel({ p, answers, settings, edit }) {
  const b = p.basis, D = answers.defaults || {};
  return (
    <div className="bm-sbody bm-pad">
      <div className="bm-fields">
        <Field label="Building use" st={p.building.useSt} tip="Read from the room names. It decides which ASHRAE space types apply."><select value={p.building.use} onChange={(e) => edit((a) => { a.buildingUse = e.target.value; }, `Building use: ${USE_LABEL[e.target.value]}.`)}>{Object.entries(USE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="True north (°)" st={b.north} tip="Clockwise from plan up. Needed for compass orientation and gbXML; areas do not depend on it."><NumIn value={b.north === 'missing' ? undefined : p.north.deg} onCommit={(v) => edit((a) => { a.north = ((v % 360) + 360) % 360; }, `True north ${v}°.`)} /></Field>
        <Field label="Below lowest floor" st={b.below}><select value={answers.below || 'ground'} onChange={(e) => edit((a) => { a.below = e.target.value; }, `Below the lowest floor: ${BELOW_OPTS.find((o) => o[0] === e.target.value)?.[1].toLowerCase()}.`)}>{BELOW_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Above top floor" st={b.above}><select value={answers.above || 'exterior'} onChange={(e) => edit((a) => { a.above = e.target.value; }, `Above the top floor: ${ABOVE_OPTS.find((o) => o[0] === e.target.value)?.[1].toLowerCase()}.`)}>{ABOVE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {b.gaps && <Field label="Undrawn enclosed areas" st={b.gaps}><select value={answers.gaps || 'unconditioned'} onChange={(e) => edit((a) => { a.gaps = e.target.value; }, `Undrawn enclosed areas: ${e.target.value}.`)}>{GAPS_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>}
        <Field label="Project floor-to-floor (m)" st={D.floorToFloor !== undefined ? 'confirmed' : 'assumed'} tip="Applies to floors without their own or an extracted height. Fallback 3.6 m."><NumIn value={D.floorToFloor ?? 3.6} onCommit={(v) => edit((a) => { a.defaults = { ...(a.defaults || {}), floorToFloor: v }; }, `Project floor-to-floor ${v} m (floors with their own height keep it).`)} /></Field>
        <Field label="Project clear height (m)" st={D.ceilingHeight !== undefined ? 'confirmed' : 'assumed'} tip="Applies to rooms without a room, space type or floor value. Without it, rooms use the height of their space type (fallback 3.0 m)."><NumIn value={D.ceilingHeight ?? 3.0} onCommit={(v) => edit((a) => { a.defaults = { ...(a.defaults || {}), ceilingHeight: v }; }, `Project clear height ${v} m (rooms, space types and floors with their own value keep it).`)} /></Field>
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
const FLOOR_OPT = [['perimeter', 'Perimeter m'], ['shell', 'Analytical volume m³'], ['envNet', 'Envelope net m²'], ['drawn', 'Drawn name'], ['basis', 'Clear height basis'], ['std', 'Standard'], ['status', 'Space type status']];
export function FloorPanel({ p, answers, floorId, edit, onPick, onOpen, hi, win, setWin }) {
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
    return { s, h, cat: typeLabel(s.spaceType), issues: issuesOf(p, [s.id]).length, flagged: [s.st.category, s.st.conditioning, s.st.clearHeight].some((x) => x === 'assumed') };
  }), [p, floorId]);

  const match = (r) => (!flt.q || (r.s.number + ' ' + r.s.name + ' ' + r.s.rawName).toLowerCase().includes(flt.q.toLowerCase())) && (!flt.cat || r.s.spaceType === flt.cat) && (!flt.cond || r.s.conditioning === flt.cond)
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
      for(const [field,val] of Object.entries({type:bulk.cat,conditioning:bulk.cond,clearHeight:h})){
        if(!val)continue;
        if(!replace && (prior[field]!=null || ['confirmed','extracted','conflict'].includes(s.st[field==='type'?'category':field])))continue;
        if(field==='type')Object.assign(patch,typePatch(val)); else patch[field]=val;
      }
      if(Object.keys(patch).length) changes.push([s.id,patch]);
    }
    if(!changes.length)return window.alert('All selected values are protected.');
    if(!window.confirm('Apply changes to '+changes.length+' of '+selRows.length+' selected rooms? '+(replace?'Includes existing overrides.':'Source and confirmed values are protected.')))return;
    edit(a=>{for(const [id,patch] of changes) a.spaces[id]={...a.spaces[id],...patch};},'Updated '+changes.length+' rooms.');
    setReplace(false);
    setBulk({ cat: '', cond: '', h: '' });
  };
  const resetSel = () => edit((a) => { for (const r of selRows) { const o = { ...(a.spaces[r.s.id] || {}) }; delete o.category; delete o.type; delete o.conditioning; delete o.clearHeight; a.spaces[r.s.id] = o; } }, `${plural(selRows.length, 'room')}: own values removed; they follow the space type and floor defaults.`);
  const copy = () => {
    const head = ['Room ID', 'Room name', 'Space type', 'Conditioning', 'Area m²', 'Clear height m', 'Volume m³', 'External wall m²', 'Glazing m²', 'Findings'];
    const val = (q) => (q.v === null ? 'missing' : q.v.toFixed(2));
    const lines = (selRows.length ? selRows : list).map((r) => [r.s.number, r.s.name, r.cat, CONDITIONING_LABEL[r.s.conditioning], val(r.h.area), val(r.h.clearHeight), val(r.h.airVolume), val(r.h.extWall), val(r.h.windows), r.issues].join('\t'));
    navigator.clipboard?.writeText([head.join('\t'), ...lines].join('\n'));
  };
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'a' && e.target.tagName !== 'INPUT') { e.preventDefault(); setSel(new Set(list.map((r) => r.s.id))); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'c' && e.target.tagName !== 'INPUT') { e.preventDefault(); copy(); }
    if (e.key === 'Escape' && sel.size) { e.preventDefault(); setSel(new Set()); }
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
        <td><TypePick p={p} value={s.spaceType} st={s.st.category} name={s.rawName || s.name} label={`${s.number} space type`} onChange={(v) => edit((a) => { a.spaces[s.id] = { ...(a.spaces[s.id] || {}), ...typePatch(v) }; }, `${s.number}: ${typeLabel(v)}.`)} />{s.review?.length ? <span className="bm-rv" title={'Review: ' + s.review.join('; ')}>?</span> : null}</td>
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
        {show('std') && <td>{h.standard}</td>}
        {show('status') && <td><St st={s.st.category} /></td>}
      </tr>);
    if (group && (i === list.length - 1 || list[i + 1].cat !== r.cat)) { const g = list.filter((x) => x.cat === r.cat); body.push(totRow(g, `${r.cat} subtotal`, 'sub')); }
  });
  return (
    <div className="bm-room" ref={wrap}>
      <div className="bm-strip">
        <Cell label="Floor" w={200} className="name" title={f.name}><b>{f.name}</b></Cell>
        <Cell label="Level" unit="m" w={66}><CellNum q={{ v: f.elevation, st: f.st.elevation, why: f.heightSource.elevation }} d={3} onCommit={(v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), elevation: v }; }, `${f.name}: level ${v} m.`)} /></Cell>
        <Cell label="Floor height" unit="m" w={88}><CellNum q={{ v: f.floorToFloor, st: f.st.floorToFloor, why: f.heightSource.floorToFloor }} onCommit={(v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), floorToFloor: v }; }, `${f.name}: floor-to-floor ${v} m.`)} /></Cell>
        <Cell label="Clear ceiling" unit="m" w={92} title="Floor default for rooms without their own or a space type height stated by you. Changing it keeps room overrides."><CellNum q={{ v: f.ceilingHeight, st: f.st.ceilingHeight, why: f.heightSource.ceilingHeight }} onCommit={(v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), ceilingHeight: v }; }, `${f.name}: clear ceiling ${v} m (rooms with a space type or own value keep it).`)} /></Cell>
        <Cell label="Below grade" w={72}><label className="bm-cell-ck"><input type="checkbox" checked={f.belowGrade} onChange={(e) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), belowGrade: e.target.checked }; }, `${f.name}: ${e.target.checked ? 'below grade' : 'above grade'}.`)} /></label></Cell>
        <Cell label="Rooms" w={52}>{rooms.length}</Cell>
        <Cell label="Area" long="Floor area" unit="m²" w={76}><V q={sumL(rooms.map((r) => r.h.area))} /></Cell>
        <Cell label="Volume" unit="m³" w={84}><V q={sumL(rooms.map((r) => r.h.airVolume))} /></Cell>
        <button type="button" className={'bm-tool bm-strip-btn' + (win ? ' on' : '')} aria-expanded={win} aria-haspopup="dialog" onClick={() => setWin(!win)}><Ico n="props" />Properties</button>
      </div>
      {win && <FloatWin id="floor" title="Floor properties" sub={f.name} w={Math.min(1040, window.innerWidth - 60)} h={Math.min(560, window.innerHeight - 220)} onClose={() => setWin(false)}>
      <div className="bm-room" onKeyDown={onKey} tabIndex={-1}>
      <div className="bm-rhead">
        <div className="bm-rrow">
          <label className="bm-rf">Find <input className="bm-filter" type="search" aria-label="Filter rooms by number or name" value={flt.q} onChange={(e) => setFlt({ ...flt, q: e.target.value })} /></label>
          <select className="bm-fsel" aria-label="Space type filter" value={flt.cat} onChange={(e) => setFlt({ ...flt, cat: e.target.value })}><option value="">All space types</option>{projectTypes(p).filter((c) => rooms.some((r) => r.s.spaceType === c.id)).concat(rooms.some((r) => r.s.spaceType === 'tbc') ? [{ id: 'tbc', label: 'To confirm' }] : []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          <select className="bm-fsel" aria-label="Conditioning filter" value={flt.cond} onChange={(e) => setFlt({ ...flt, cond: e.target.value })}><option value="">All conditioning</option>{condOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select className="bm-fsel" aria-label="Status filter" value={flt.st} onChange={(e) => setFlt({ ...flt, st: e.target.value })}><option value="">All values</option><option value="assumed">With assumed values</option><option value="review">To review</option><option value="conflict">Conflicts</option><option value="missing">Missing quantities</option><option value="findings">With findings</option></select>
          <span className="bm-sp" />
          <button type="button" className={'bm-tool' + (group ? ' on' : '')} onClick={() => setGroup(!group)} title="Subtotals by space type">Group</button>
          <button type="button" className="bm-tool" onClick={copy} title="Copy selected rows (or all shown) for Excel. Ctrl+C">Copy</button>
          <ColMenu cols={cols} setCols={setCols} options={FLOOR_OPT} />
        </div>
      </div>
      {sel.size > 0 && (
        <div className="bm-bar bulk">
          <b>{selRows.length} selected</b>
          <label><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/> Include overrides</label>
          <TypePick p={p} bulk value={bulk.cat} label="Set space type" onChange={(v) => setBulk({ ...bulk, cat: v })} />
          <select className="bm-fsel" aria-label="Set conditioning" value={bulk.cond} onChange={(e) => setBulk({ ...bulk, cond: e.target.value })}><option value="">Conditioning…</option>{condOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <label className="bm-rf">Clear h <input className="bm-cin n" inputMode="decimal" aria-label="Set clear height" value={bulk.h} onChange={(e) => setBulk({ ...bulk, h: e.target.value })} /> m</label>
          <button type="button" className="bm-tool on" disabled={!bulk.cat && !bulk.cond && !Number.isFinite(parseFloat(bulk.h))} onClick={applyBulk}>Apply</button>
          <button type="button" className="bm-tool" onClick={resetSel} title="Remove the rooms' own space type, conditioning and clear height">Use defaults</button>
          <button type="button" className="bm-link" onClick={() => setSel(new Set())}>Clear selection</button>
        </div>
      )}
      <div className="bm-sbody" onScroll={e=>{if(virtual)setOffset(e.currentTarget.scrollTop);}}>
        <table className={'bm-sheet'+(virtual?' bm-windowed':'')}>
          <thead><tr>
            <th className="ck"><input type="checkbox" aria-label="Select all shown" checked={list.length > 0 && list.every((r) => sel.has(r.s.id))} onChange={(e) => setSel(e.target.checked ? new Set(list.map((r) => r.s.id)) : new Set())} /></th>
            <Th k="number" sort={sort} setSort={setSort} className="id">Room ID</Th><Th k="name" sort={sort} setSort={setSort}>Room name</Th><Th k="cat" sort={sort} setSort={setSort}>Space type</Th><Th k="cond" sort={sort} setSort={setSort}>Conditioning</Th>
            <Th k="area" sort={sort} setSort={setSort} className="n">Area m²</Th><Th k="clear" sort={sort} setSort={setSort} className="n">Clear h m</Th><Th k="vol" sort={sort} setSort={setSort} className="n" title="Air volume (clear height)">Volume m³</Th>
            <Th k="ext" sort={sort} setSort={setSort} className="n">Ext. wall m²</Th><Th k="glz" sort={sort} setSort={setSort} className="n">Glazing m²</Th><Th k="fnd" sort={sort} setSort={setSort} className="n">Findings</Th>
            {FLOOR_OPT.filter(([k]) => show(k)).map(([k, l]) => <th key={k} className={['perimeter', 'shell', 'envNet'].includes(k) ? 'n' : ''}>{l}</th>)}
          </tr></thead>
          <tbody>{body}{end<list.length&&spacer(list.length-end,"below")}</tbody>
          <tfoot>{totRow(list, list.length === rooms.length ? `${f.name} total` : `Shown (${list.length} of ${rooms.length})`, 'tot')}</tfoot>
        </table>
      </div>
      </div>
      </FloatWin>}
    </div>
  );
}

// ======================= room =======================
// the room sheet shows the header only; Properties opens a palette with Geometry, Walls (by direction), Roof / ceiling and Floor
const GROUPS = [['wall', 'Walls'], ['floor', 'Floor'], ['top', 'Ceiling / roof']];
const groupOf = (x) => (x.kind === 'wall' ? 'wall' : x.kind === 'floor' ? 'floor' : 'top');
const DIRS = ['North', 'South', 'East', 'West'];
const dirOf = (r) => (r.azimuth.v === null ? 'Plan' : ['North', 'East', 'South', 'West'][Math.round((((r.azimuth.v % 360) + 360) % 360) / 90) % 4]);
// a value with the word "assumed" (or "missing") written next to it
function Qv({ q, unit, d = 2 }) {
  if (!q) return null;
  return <><V q={q} unit={unit} d={d} />{q.st === 'assumed' && <em className="bm-asm" title={q.why ? 'Assumed: ' + q.why : 'Assumed'}>assumed</em>}</>;
}
export function SpacePanel({ p, s, answers, edit, surf, setSurf, win: props, setWin: setProps }) {
  const v2 = useContext(LookV2);
  const h = roomHeader(p, s);
  const setSp = (k, label) => (v) => edit((a) => { a.spaces[s.id] = { ...(a.spaces[s.id] || {}), [k]: v }; }, `${s.number}: ${label} ${k === 'conditioning' ? CONDITIONING_LABEL[v].toLowerCase() : v}${k === 'clearHeight' ? ' m' : ''}.`);
  const clear = <Cell label="Clear h" long="Clear height" unit={v2 ? <label htmlFor="bw-clear">m<Ico n="pen" s={15} /></label> : 'm'} w={62}><CellNum q={h.clearHeight} id={v2 ? 'bw-clear' : undefined} onCommit={setSp('clearHeight', 'clear height')} /></Cell>;
  return (
    <div className="bm-room">
      <div className="bm-strip">
        <Cell label="Room" long="Selected room" w={200} className="name" title={s.number + ' ' + s.name}>{v2 ? <><EditText className="num" label="Room number" value={s.number} onCommit={setSp('number', 'number')} /><EditText label="Room name" value={s.name} empty="Name…" onCommit={setSp('name', 'name')} /></> : <><b>{s.number}</b> {s.name}</>}</Cell>
        <Cell label="Space type" long="Category" w={210} title={v2 && s.review?.length ? 'To review: ' + s.review.join('; ') : undefined}><TypePick p={p} value={s.spaceType} st={s.st.category} name={s.rawName || s.name} label="Space type" onChange={(v) => edit((a) => { a.spaces[s.id] = { ...(a.spaces[s.id] || {}), ...typePatch(v) }; }, `${s.number}: ${typeLabel(v)}.`)} />{s.review?.length ? <span className="bm-rv" title={'Review: ' + s.review.join('; ')}>?</span> : null}</Cell>
        <Cell label="Conditioning" w={132}><CellSel value={s.conditioning} st={s.st.conditioning} options={condOptions} label="Conditioning" onChange={setSp('conditioning', 'conditioning')} /></Cell>
        {v2 && clear}
        <Cell label="Area" long="Floor area" unit="m²" w={72} className="area"><V q={h.area} /></Cell>
        <Cell label="Volume" unit="m³" w={80}><V q={h.airVolume} /></Cell>
        {!v2 && clear}
        <button type="button" className={'bm-tool bm-strip-btn' + (props ? ' on' : '')} aria-expanded={props} aria-haspopup="dialog" onClick={() => setProps(!props)}><Ico n="props" />Properties</button>
      </div>
      {props && <FloatWin id="room" title="Room properties" sub={s.number + ' ' + s.name} onClose={() => setProps(false)}><RoomProperties {...{ p, s, h, answers, edit, setSp, surf, setSurf }} /></FloatWin>}
    </div>
  );
}

function RoomProperties({ p, s, h, answers, edit, setSp, surf, setSurf }) {
  const fl = p.building.floors.find((f) => f.id === s.floorId), v2 = useContext(LookV2);
  const [open, setOpen] = useStored('bm-props-open', ['geometry']);
  const [openDir, setOpenDir] = useState(() => new Set());
  const [openWall, setOpenWall] = useState(() => new Set());
  const box = useRef(null);
  const rows = useMemo(() => {
    const n = { wall: 0, floor: 0, top: 0 };
    return GROUPS.flatMap(([g]) => s.surfaces.filter((x) => groupOf(x) === g && !notApplicable(p, x)).map((x) => {
      const r = surfaceRow(p, x);
      const pre = g === 'wall' ? 'W' : g === 'floor' ? 'F' : r.name === 'Roof' ? 'R' : 'C';
      return { ...r, g, sid: pre + ++n[g], surface: x };
    }));
  }, [p, s]);
  // the outside walls of the room, one per direction (eight, turning with the north angle); walls towards other spaces
  // are partitions and have no direction
  const [out, parts] = useMemo(() => {
    const W = rows.filter((r) => r.g === 'wall'), face = wallFacing(s), m = new Map();
    for (const r of W) if (isOutsideWall(r.surface)) { const d = face.get(r.id), k = d + (r.surface.boundary === 'ground' ? ' g' : ''); if (!m.has(k)) m.set(k, { id: k, d, ground: r.surface.boundary === 'ground', l: [] }); m.get(k).l.push(r); }
    return [[...m.values()].sort((a, b) => WALL_DIRS.indexOf(a.d) - WALL_DIRS.indexOf(b.d)), W.filter((r) => !isOutsideWall(r.surface))];
  }, [rows, s]);
  // a surface picked in the drawing or the 3D view opens its group and direction
  useEffect(() => {
    const r = surf && rows.find((x) => x.id === surf); if (!r) return;
    const side = v2 && r.g === 'wall' && isOutsideWall(r.surface) ? out.find((w) => w.l.includes(r)) : null;
    const sec = v2 && r.g === 'wall' && !side ? 'parts' : r.g === 'wall' ? 'walls' : r.g === 'floor' ? 'floor' : 'roof';
    if (!open.includes(sec)) setOpen([...open, sec]);
    if (r.g === 'wall' && !v2) setOpenDir((o) => new Set([...o, dirOf(r)]));
    setTimeout(() => box.current?.querySelector(`[data-id="${side ? side.id : surf}"]`)?.scrollIntoView({ block: 'nearest' }), 0);
  }, [surf]);
  const isOpen = (k) => open.includes(k);
  const flip = (k) => setOpen(isOpen(k) ? open.filter((x) => x !== k) : [...open, k]);
  const tog = (set, k) => set((o) => { const x = new Set(o); x.has(k) ? x.delete(k) : x.add(k); return x; });
  const plan = ['assumed', 'missing', 'conflict'].includes(p.basis.north) ? p.basis.north : '';
  const Sec = ({ k, title, sum, children }) => (
    <section className={'bm-pp-sec' + (isOpen(k) ? ' open' : '')}>
      <button type="button" className="bm-pp-h" aria-expanded={isOpen(k)} onClick={() => flip(k)}><span className="bm-pp-car">{isOpen(k) ? '▾' : '▸'}</span><b>{title}</b><span className="bm-pp-sum">{sum}</span></button>
      {isOpen(k) && <div className="bm-pp-b">{children}</div>}
    </section>);
  const Row = ({ label, tip, children }) => <div className="bm-pp-r"><span className="bm-pp-l">{label}{tip && <> <Tip text={tip} /></>}</span><span className="bm-pp-v">{children}</span></div>;
  const glass = (l) => sumL(l.map((r) => r.windows));
  const adj = (r) => (r.boundarySt === 'missing' ? <span className="bm-v missing" title={'Missing: ' + r.boundaryWhy}>boundary missing</span> : <>{r.adjacentRoom ? <>{r.adjacentRoom}<span className={'bm-ctag c-' + r.adjacentShort}>{r.adjacentShort}</span></> : r.boundary}{r.boundarySt === 'assumed' && <em className="bm-asm" title={'Assumed: ' + r.boundaryWhy}>assumed</em>}</>);
  const Openings = ({ r, from = 0 }) => r.surface.openings.map((o, i) => (
    <div key={o.id} className="bm-pp-op">
      <span className="bm-pp-id">{r.sid}.{from + i + 1}</span>
      <select aria-label={'Opening type ' + o.id} value={o.type} onChange={(e) => { const next = e.target.value; if (window.confirm('Update this opening on all shared surfaces? Verify sill and height afterwards.')) edit((a) => { (a.openingTypes ||= {})[o.source.file + '|' + o.source.entity] = next; }, 'Updated opening type'); }}>{Object.entries(OPENING_LABEL).map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select>
      <span title={`${o.source.file} · ${o.source.entity}`}>{o.width.toFixed(2)} × {o.height.toFixed(2)} m{o.type === 'window' ? `, sill ${o.sill.toFixed(2)}` : ''}{o.conflict ? <em className="bm-asm c" title={'Conflict: ' + o.conflict}>conflict</em> : o.heightSource === 'default' && <em className="bm-asm" title="Height and sill not on the drawings: default values">assumed</em>}</span>
      <span className="n"><V q={openingArea(o)} unit="m²" /></span>
    </div>));
  const Surf = ({ r }) => {
    const ops = r.surface.openings.length, ex = openWall.has(r.id);
    return <>
      <div data-id={r.id} className={'bm-pp-s' + (r.id === surf ? ' on' : '')} onClick={() => setSurf(r.id === surf ? null : r.id)} title="Highlight in the drawing">
        {ops ? <button type="button" className="bm-exp" aria-expanded={ex} aria-label={(ex ? 'Hide' : 'Show') + ' openings of ' + r.sid} onClick={(e) => { e.stopPropagation(); tog(setOpenWall, r.id); }}>{ex ? '▾' : '▸'}</button> : <span className="bm-exp" />}
        <span className="bm-pp-id">{r.sid}</span>
        <span className="bm-pp-nm">{r.name}<small>{adj(r)}</small></span>
        <span className="n"><V q={r.gross} unit="m²" /></span>
        <span className="n g">{r.windows.v > 0 ? <V q={r.windows} unit="m²" /> : ''}</span>
      </div>
      {ex && <Openings r={r} />}
    </>;
  };
  const walls = rows.filter((r) => r.g === 'wall'), tops = rows.filter((r) => r.g === 'top'), floors = rows.filter((r) => r.g === 'floor');
  const dirs = [...DIRS, 'Plan'].map((d) => [d, walls.filter((r) => dirOf(r) === d)]).filter(([, l]) => l.length);
  const List = ({ l }) => <div className="bm-pp-list"><div className="bm-pp-s hd"><span className="bm-exp" /><span className="bm-pp-id">ID</span><span className="bm-pp-nm">Surface · facing</span><span className="n">Area</span><span className="n g">Glass</span></div>{l.map((r) => <Surf key={r.id} r={r} />)}</div>;
  const Tot = ({ l }) => <><Row label="Area"><V q={sumL(l.map((r) => r.gross))} unit="m²" /></Row>{glass(l).v > 0 && <Row label="Glass / rooflights"><V q={glass(l)} unit="m²" /></Row>}<Row label="Net area"><V q={sumL(l.map((r) => r.net))} unit="m²" /></Row></>;
  return (
    <div className="bm-pp" ref={box}>
      <div className="bm-pp-scroll">
        <Sec k="geometry" title="Geometry" sum={<><V q={h.area} unit="m²" /> · <V q={h.airVolume} unit="m³" /></>}>
          <Row label="Number"><TextIn value={s.number} onCommit={setSp('number', 'number')} /></Row>
          <Row label="Name"><TextIn value={s.name} onCommit={setSp('name', 'name')} /></Row>
          {s.rawName && s.rawName !== s.name && <Row label="Drawn name">{s.rawName}</Row>}
          <Row label="Level"><Qv q={{ v: s.z0, st: fl.st.elevation, why: fl.heightSource.elevation }} d={3} unit="m" /></Row>
          <Row label="Area"><Qv q={h.area} unit="m²" /></Row>
          <Row label="Perimeter"><Qv q={h.perimeter} unit="m" /></Row>
          <Row label="Volume" tip="Air volume: floor area × ceiling height."><Qv q={h.airVolume} unit="m³" /></Row>
          <Row label="Total height" tip="Floor to the analytical top (floor above or roof plane).">{s.top.kind === 'flat' ? <Qv q={h.shellHeight} unit="m" /> : 'Sloped roof'}</Row>
          <Row label="Ceiling height"><CellNum q={h.clearHeight} onCommit={setSp('clearHeight', 'clear height')} /> m{h.clearHeight.st === 'assumed' && <em className="bm-asm" title={'Assumed: ' + (h.clearHeight.why || '')}>assumed</em>}</Row>
          <Row label="Ceiling"><select aria-label="Suspended ceiling" value={String(answers.spaces[s.id]?.suspendedCeiling ?? '')} onChange={(e) => { const value = e.target.value; edit((a) => { const room = (a.spaces[s.id] ||= {}); if (!value) delete room.suspendedCeiling; else room.suspendedCeiling = value === 'true'; }, 'Ceiling updated'); }}><option value="">Automatic</option><option value="true">Suspended</option><option value="false">Open to slab</option></select></Row>
          <Row label="Underside height (m)"><TextIn value={String(answers.spaces[s.id]?.undersideHeight ?? '')} onCommit={(v) => { if (v.trim() && !(Number.isFinite(+v) && +v > 0)) return window.alert('Enter a positive height or clear it.'); edit((a) => { const room = (a.spaces[s.id] ||= {}); if (v.trim()) room.undersideHeight = +v; else delete room.undersideHeight; }, 'Underside updated'); }} /></Row>
          <Row label="Total volume" tip="Floor to the analytical top."><Qv q={h.shellVolume} unit="m³" /></Row>
          {h.shaft ? <Row label="Vertical shaft">{h.shaft}</Row> : null}
        </Sec>
        {v2 && <Sec k="walls" title="External walls" sum={out.length ? <>{[...new Set(out.map((w) => w.d))].join(' · ')} · <V q={sumL(out.flatMap((w) => w.l).map((r) => r.gross))} unit="m²" /></> : 'none'}>
          {plan && out.length > 0 && <p className="bm-pp-note">True north {plan === 'conflict' ? 'conflicts between drawings' : 'is not on the drawings'}: directions assume plan up is north.</p>}
          {!out.length && <p className="bm-pp-note">No wall of this room faces outdoors.</p>}
          {out.map((w) => { const ops = w.l.flatMap((r) => r.surface.openings), ex = openDir.has(w.id), on = w.l.some((r) => r.id === surf), last = w.l.reduce((a, r) => (r.surface.grossArea > a.surface.grossArea ? r : a)); return (
            <div key={w.id} className="bm-pp-dir" data-id={w.id}>
              <div className={'bm-pp-dh' + (on ? ' on' : '')} onClick={() => setSurf(on ? null : last.id)} title="Highlight in the drawing">
                {ops.length ? <button type="button" className="bm-exp" aria-expanded={ex} aria-label={(ex ? 'Hide' : 'Show') + ' openings of the ' + DIR_NAME[w.d] + ' wall'} onClick={(e) => { e.stopPropagation(); tog(setOpenDir, w.id); }}>{ex ? '▾' : '▸'}</button> : <span className="bm-exp" />}
                <b>{DIR_NAME[w.d]}{w.ground ? ' (below ground)' : ''}</b>{plan && <em className="bm-asm">assumed</em>}
                <span className="bm-pp-dv">wall <V q={sumL(w.l.map((r) => r.gross))} unit="m²" /></span>
                <span className="bm-pp-dv g">glass {glass(w.l).v > 0 ? <V q={glass(w.l)} unit="m²" /> : '0'}</span>
              </div>
              {ex && ops.length > 0 && <div className="bm-pp-list">{(() => { let n = 0; return w.l.map((r) => { const at = n; n += r.surface.openings.length; return <Openings key={r.id} r={{ ...r, sid: w.d }} from={at} />; }); })()}</div>}
            </div>); })}
        </Sec>}
        {v2 && parts.length > 0 && <Sec k="parts" title="Partitions" sum={<V q={sumL(parts.map((r) => r.gross))} unit="m²" />}>
          <div className="bm-pp-list"><div className="bm-pp-s hd"><span className="bm-exp" /><span className="bm-pp-nm">Adjacent space</span><span className="n">Area</span></div>
            {[...parts.reduce((m, r) => { const k = r.surface.adjacentSpaceId || r.boundary; (m.get(k) || m.set(k, []).get(k)).push(r); return m; }, new Map())].map(([k, l]) => { const on = l.some((r) => r.id === surf); return (
              <div key={k} data-id={l.find((r) => r.id === surf)?.id || l[0].id} className={'bm-pp-s' + (on ? ' on' : '')} onClick={() => setSurf(on ? null : l.reduce((a, r) => (r.surface.grossArea > a.surface.grossArea ? r : a)).id)} title="Highlight in the drawing">
                <span className="bm-exp" /><span className="bm-pp-nm">{adj(l[0])}</span><span className="n"><V q={sumL(l.map((r) => r.gross))} unit="m²" /></span>
              </div>); })}</div>
        </Sec>}
        {!v2 && <Sec k="walls" title="Walls" sum={<>{dirs.map(([d]) => d === 'Plan' ? 'plan' : d[0]).join(' · ')} · <V q={sumL(walls.map((r) => r.gross))} unit="m²" /></>}>
          {plan && <p className="bm-pp-note">True north {plan === 'conflict' ? 'conflicts between drawings' : 'is not on the drawings'}: directions assume plan up is north.</p>}
          {!dirs.length && <p className="bm-pp-note">No walls in this room.</p>}
          {dirs.map(([d, l]) => { const ex = openDir.has(d); return (
            <div key={d} className="bm-pp-dir">
              <button type="button" className="bm-pp-dh" aria-expanded={ex} onClick={() => tog(setOpenDir, d)}>
                <span className="bm-pp-car">{ex ? '▾' : '▸'}</span><b>{d === 'Plan' ? 'Direction unknown' : d}</b>{plan && d !== 'Plan' && <em className="bm-asm">assumed</em>}
                <span className="bm-pp-dv">wall <V q={sumL(l.map((r) => r.gross))} unit="m²" /></span>
                <span className="bm-pp-dv g">glass {glass(l).v > 0 ? <V q={glass(l)} unit="m²" /> : '0'}</span>
              </button>
              {ex && <List l={l} />}
            </div>); })}
        </Sec>}
        <Sec k="roof" title="Roof / ceiling" sum={tops.length ? <V q={sumL(tops.map((r) => r.gross))} unit="m²" /> : 'none'}>
          {tops.length ? <><Tot l={tops} /><List l={tops} /></> : <p className="bm-pp-note">No roof or ceiling surface listed (the room above is at the same condition).</p>}
        </Sec>
        <Sec k="floor" title="Floor" sum={floors.length ? <V q={sumL(floors.map((r) => r.gross))} unit="m²" /> : 'none'}>
          {floors.length ? <><Tot l={floors} /><List l={floors} /></> : <p className="bm-pp-note">No floor surface listed (the room below is at the same condition).</p>}
        </Sec>
      </div>
    </div>
  );
}
