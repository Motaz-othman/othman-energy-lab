// Building Excel workbook (exceljs, MIT). The ExcelJS module is passed in: the browser loads its bundled build on demand,
// tests use the Node build. Every sheet: units in headers, filters, frozen header row, stable room and surface ids.
// Incomplete schedules export too: a value that depends on missing information is written as the word "missing"
// (amber), never as a number or zero; a value that depends on an assumption is shaded (yellow). The Summary lists the
// outstanding information and what depends on it.
import type { Project, Status } from './types';
import { CONDITIONING_LABEL, OPENING_LABEL, STATUS_LABEL } from './types';
import { buildingSummary, roomHeader, surfaceRow, spaceLabel, BOUNDARY_LABEL, register, openingArea, floorSummary, categorySummary, byType, type Q } from './schedule';
import type { Answers } from './build';
import { exportedSurfaces } from './gbxml';
import { typeLabel } from './spacetypes';

type Col = { h: string; w: number; f?: string };
type Cell = string | number | null | Q;
const isQ = (v: unknown): v is Q => !!v && typeof v === 'object' && 'st' in (v as object);
const FILL_MISSING = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE3B3' } }, FILL_ASSUMED = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF6CC' } }, FILL_CONFLICT = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9D9D6' } };
const FILL_OF = (st: Status) => (st === 'missing' ? FILL_MISSING : st === 'conflict' ? FILL_CONFLICT : st === 'assumed' ? FILL_ASSUMED : undefined);
// write one value into a cell with its status
function setCell(cell: any, v: Cell) {
  if (isQ(v)) {
    if (v.st === 'missing' || v.v === null) { cell.value = v.st === 'missing' ? 'missing' : null; if (v.st === 'missing') { cell.fill = FILL_MISSING; cell.font = { italic: true, color: { argb: 'FF8A4B00' } }; if (v.why) cell.note = 'Missing: ' + v.why; } return; }
    cell.value = Number.isFinite(v.v) ? v.v : null;
    if (v.st === 'assumed') { cell.fill = FILL_ASSUMED; if (v.why) cell.note = 'Assumed: ' + v.why; }
    if (v.st === 'conflict') { cell.fill = FILL_CONFLICT; cell.note = 'Conflict: ' + (v.why || 'contradictory inputs'); }
    return;
  }
  cell.value = typeof v === 'number' && !Number.isFinite(v) ? null : v;
}
const N2 = '0.00', N3 = '0.000', N0 = '0';

export function buildWorkbook(ExcelJS: any, p: Project, extra?: { transfer?: { item: string; detail: string }[]; answers?: Answers }) {
  const ans: Answers = extra?.answers || { floors: {}, categories: {}, spaces: {} };
  const wb = new ExcelJS.Workbook();
  wb.creator = 'OEnergy Lab · AI Building Model & Area Schedule Generator';
  wb.created = new Date();
  const head = { font: { bold: true, color: { argb: 'FF0B2539' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6ECF1' } }, border: { bottom: { style: 'thin', color: { argb: 'FF8FA3B3' } } }, alignment: { vertical: 'middle', wrapText: true } };
  const sheet = (name: string, cols: Col[], rows: Cell[][]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c.h, width: c.w, style: c.f ? { numFmt: c.f } : {} }));
    const hr = ws.getRow(1); hr.height = 30; hr.eachCell((cell: any) => Object.assign(cell, head));
    for (const r of rows) { const row = ws.addRow([]); r.forEach((v, i) => setCell(row.getCell(i + 1), v)); }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: cols.length } };
    return ws;
  };
  const B = p.building, rooms = new Map(B.spaces.map((s) => [s.id, s]));
  const sp = (id?: string) => id ? rooms.get(id) : undefined;
  const physical = new Map(exportedSurfaces(p).map((s) => [s.physicalId, s.id]));
  const floorName = (id: string) => B.floors.find((f) => f.id === id)?.name || '';
  const sm = buildingSummary(p);

  // 1 Summary
  const ws = wb.addWorksheet('Summary');
  ws.columns = [{ width: 46 }, { width: 18 }, { width: 10 }, { width: 14 }, { width: 50 }];
  const put = (a: string, b: Cell, unit = '', bold = false) => {
    const r = ws.addRow([a]); setCell(r.getCell(2), b); r.getCell(3).value = unit;
    if (isQ(b)) r.getCell(4).value = STATUS_LABEL[b.st === 'missing' ? 'missing' : b.st];
    if (typeof r.getCell(2).value === 'number') r.getCell(2).numFmt = Number.isInteger(r.getCell(2).value) && !unit ? N0 : N2;
    if (bold) r.font = { bold: true }; return r;
  };
  const north: Q = p.basis.north === 'missing' ? { v: null, st: 'missing', why: 'not identified in the drawings' } : { v: p.north.deg, st: p.basis.north };
  put('Project', p.name, '', true); put('Generated', new Date().toISOString().slice(0, 16).replace('T', ' ')); put('Sources', p.sources.map((s) => s.file).join(', '));
  put('True north (clockwise from plan up)', north, '°');
  put('Model ID', p.id);
  put('Model created', p.createdAt);
  put('Export status', 'Preliminary');
  for (const f of p.findings) if ((f.severity === 'error' || f.code === 'floor-coverage') && !f.resolved) put('Open finding ' + f.id, f.message);
  const legend = ws.addRow(['Cells: "missing" (amber) = information not available; yellow = calculated from a preliminary assumption; red = conflicting inputs. Status: Extracted (drawing), Calculated, Assumed, Confirmed (stated), Missing, Conflict. All assumptions: sheet "Assumptions register".']);
  legend.font = { italic: true, color: { argb: 'FF555555' } };
  ws.addRow([]);
  const fsum = B.floors.map((f) => floorSummary(p, f));
  put('Floors', sm.floors); put('Rooms', sm.rooms);
  put('Footprint', sm.footprint, 'm²');
  put('Gross floor area (floor outlines)', sm.grossFloorArea, 'm²');
  put('Total enclosed air volume', sm.enclosedVolume, 'm³');
  put('Total room floor area (internal)', sm.grossArea, 'm²'); put('Conditioned floor area', sm.conditionedArea, 'm²');
  put('Unconditioned / ventilation-only area', sm.unconditionedArea, 'm²'); put('Explicitly excluded area', sm.excludedArea, 'm²');
  put('Conditioned air volume (clear height)', sm.conditionedAirVolume, 'm³'); put('Conditioned analytical volume (floor to floor)', sm.conditionedShellVolume, 'm³');
  ws.addRow([]);
  put('External wall, gross', sm.extWallGross, 'm²'); put('Windows', sm.windows, 'm²'); put('External doors', sm.extDoors, 'm²'); put('External open passages', sm.extPassages, 'm²'); put('External wall, net', sm.extWallNet, 'm²');
  const wr = put('Window-to-wall ratio', sm.wwr, ''); if (typeof wr.getCell(2).value === 'number') wr.getCell(2).numFmt = '0.0%';
  put('Roof', sm.roof, 'm²'); put('Ground floor slab', sm.groundFloor, 'm²'); put('Exposed floor', sm.exposedFloor, 'm²'); put('Below-grade walls', sm.undergroundWalls, 'm²');
  put(sm.partitionsLoad ? 'Partitions between conditioned and unconditioned spaces' : 'Internal partitions (each counted once)', sm.partitions, 'm²');
  put('Windows / doors / open passages (number)', `${sm.count.window} / ${sm.count.door} / ${sm.count.passage}`);
  ws.addRow([]);
  const t = ws.addRow([sm.plan ? 'Orientation (north assumed)' : 'Orientation', 'Gross wall m²', 'Windows m²', 'Net wall m²', 'WWR']); t.font = { bold: true };
  for (const d of sm.byDir) {
    const r = ws.addRow([sm.plan ? 'plan ' + d.dir : d.dir]); [d.gross, d.windows, d.net, d.wwr].forEach((v, i) => setCell(r.getCell(i + 2), v));
    [2, 3, 4].forEach((i) => { if (typeof r.getCell(i).value === 'number') r.getCell(i).numFmt = N2; }); if (typeof r.getCell(5).value === 'number') r.getCell(5).numFmt = '0.0%';
  }
  ws.addRow([]);
  ws.addRow(['Floors']).font = { bold: true };
  ws.addRow(['Floor', 'Level (m)', 'Floor to floor (m)', 'Clear ceiling (m)', 'Spaces', 'Gross area (m²)', 'Room area (m²)', 'Conditioned area (m²)', 'Conditioned air volume (m³)', 'External wall gross (m²)', 'Glazing (m²)', 'WWR']).font = { bold: true };
  for (const x of fsum) {
    const r = ws.addRow([x.name]);
    [x.level, x.floorToFloor, x.ceiling].forEach((v, i) => { setCell(r.getCell(i + 2), v); r.getCell(i + 2).numFmt = N3; });
    r.getCell(5).value = x.spaces;
    [x.gross, x.roomArea, x.conditionedArea, x.volume, x.extWall, x.glazing].forEach((v, i) => { setCell(r.getCell(i + 6), v); r.getCell(i + 6).numFmt = N2; });
    setCell(r.getCell(12), x.wwr); r.getCell(12).numFmt = '0.0%';
  }
  const out = register(p);
  ws.addRow([]);
  ws.addRow([out.length ? `Outstanding information and assumptions: ${out.length} items (${out.filter((o) => o.st === 'missing').length} missing, ${out.filter((o) => o.st === 'conflict').length} conflicts, ${out.filter((o) => o.st === 'assumed').length} assumed): see sheet "Assumptions register".` : 'Outstanding information: none']).font = { bold: true };
  ws.addRow([]);
  ws.addRow(['Conventions']).font = { bold: true };
  ws.addRow(['Room floor areas and wall lengths at the room-side (internal) face. Partition thickness excluded. Building totals count every partition and slab once; room schedules list both sides.']);
  ws.addRow(['Analytical spaces run floor to floor (plenum included); air volume = floor area × clear ceiling height. Azimuth: 0 N, 90 E, 180 S, 270 W. Tilt: 90 vertical, 0 up, 180 down.']);

  // 2 Rooms
  sheet('Rooms', [
    { h: 'Room ID', w: 12 }, { h: 'Floor', w: 16 }, { h: 'Number', w: 10 }, { h: 'Name', w: 26 }, { h: 'Space type', w: 30 }, { h: 'Conditioning', w: 18 },
    { h: 'Floor level (m)', w: 10, f: N3 }, { h: 'Floor area (m²)', w: 11, f: N2 }, { h: 'Clear height (m)', w: 10, f: N3 }, { h: 'Floor-to-floor (m)', w: 10, f: N3 },
    { h: 'Air volume (m³)', w: 11, f: N2 }, { h: 'Analytical volume (m³)', w: 12, f: N2 }, { h: 'Perimeter (m)', w: 10, f: N2 },
    { h: 'External envelope gross (m²)', w: 12, f: N2 }, { h: 'External envelope net (m²)', w: 12, f: N2 }, { h: 'Shaft group', w: 9 }, { h: 'Conditioning status', w: 12 }, { h: 'Drawn name', w: 22 }, { h: 'Space type status', w: 12 }, { h: 'Clear height basis', w: 30 }, { h: 'Review', w: 40 }, { h: 'Source', w: 34 }, { h: 'Open findings', w: 40 },
    { h: 'Floor ID', w: 18 }, { h: 'Standard', w: 22 }, { h: 'Enclosed air volume (m³)', w: 16, f: N2 },
    { h: 'Enclosed volume status', w: 16 }, { h: 'Ceiling', w: 16 }, { h: 'ACH basis', w: 12 }, { h: 'ACH volume (m³)', w: 16, f: N2 }, { h: 'Engineering comment', w: 38 },
  ], B.spaces.map((s) => { const h = roomHeader(p, s); const fl = B.floors.find((f) => f.id === s.floorId)!;
    const lvl: Q = fl.st.elevation === 'missing' ? { v: null, st: 'missing', why: 'floor level' } : { v: s.z0, st: fl.st.elevation === 'assumed' ? 'assumed' : 'calculated', why: 'level datum 0.000' };
    const enclosed = h.enclosedVolume;
    return [s.id, h.floor, s.number, s.name, h.category, h.conditioning, lvl, h.area, h.clearHeight, h.shellHeight, h.airVolume, h.shellVolume, h.perimeter, h.envGross, h.envNet, s.shaftGroup || '', STATUS_LABEL[s.st.conditioning], s.rawName, STATUS_LABEL[s.st.category], s.clearBasis, (s.review || []).join('; '), h.source, h.findings.filter((f) => !f.resolved).map((f) => f.message).join(' | '),
      s.floorId, h.standard, enclosed, STATUS_LABEL[s.enclosedStatus], s.ceiling, s.achBasis, s.achBasis === 'enclosed' ? enclosed : h.airVolume, ans.comments?.[s.id] || '']; }));

  const surfCols: Col[] = [
    { h: 'Room ID', w: 12 }, { h: 'Floor', w: 14 }, { h: 'Room', w: 24 }, { h: 'Surface ID', w: 22 }, { h: 'Surface', w: 9 }, { h: 'gbXML type', w: 15 }, { h: 'Boundary', w: 22 },
    { h: 'Adjacent space', w: 30 }, { h: 'Orientation', w: 10 }, { h: 'Azimuth (°)', w: 9, f: '0.0' }, { h: 'Tilt (°)', w: 8, f: '0.0' },
    { h: 'Gross (m²)', w: 10, f: N2 }, { h: 'Windows (m²)', w: 10, f: N2 }, { h: 'Doors (m²)', w: 10, f: N2 }, { h: 'Open passages (m²)', w: 10, f: N2 }, { h: 'Net (m²)', w: 10, f: N2 },
  ];
  const surfRows = (f: (s: any) => boolean, extraCol?: (s: any) => (string | number)[]): Cell[][] => B.spaces.flatMap((s) => s.surfaces.filter(f).map((x) => {
    const r = surfaceRow(p, x);
    const bnd: Cell = r.boundarySt === 'missing' ? { v: null, st: 'missing', why: r.boundaryWhy } : r.boundary;
    return [s.id, floorName(s.floorId), spaceLabel(s), x.id, r.kind, r.type, bnd, r.adjacent, r.orientation, r.azimuth, r.tilt, r.gross, r.windows, r.doors, r.passages, r.net, ...(extraCol ? extraCol(x) : [r.note])];
  }));
  const exp = new Set(physical.values());
  sheet('External walls', [...surfCols, { h: 'Note', w: 30 }], surfRows((x) => x.kind === 'wall' && (x.boundary === 'exterior' || x.boundary === 'ground')));
  sheet('Partitions', [...surfCols, { h: 'Counted in building total', w: 12 }, { h: 'Physical ID', w: 14 }, { h: 'Note', w: 30 }],
    surfRows((x) => x.kind === 'wall' && x.boundary !== 'exterior' && x.boundary !== 'ground', (x) => [exp.has(x.id) ? 'Yes' : 'No (other side)', x.physicalId, x.note || '']));
  // openings
  const ops: Cell[][] = [];
  for (const s of B.spaces) for (const x of s.surfaces) for (const o of x.openings) {
    const adj = sp(x.adjacentSpaceId);
    const host = physical.get(x.physicalId)!;
    ops.push([o.id, OPENING_LABEL[o.type], s.id, floorName(s.floorId), spaceLabel(s), x.id, BOUNDARY_LABEL[x.boundary], adj ? spaceLabel(adj) : '', surfaceRow(p, x).azimuth, o.width, o.heightSource === 'default' ? { v: o.height, st: 'assumed', why: 'default opening height' } : o.height, o.type === 'window' && o.heightSource === 'default' ? { v: o.sill, st: 'assumed', why: 'default window sill' } : o.sill, openingArea(o), o.heightSource === 'drawing' ? 'Drawing' : o.heightSource === 'user' ? 'Stated' : 'Default (assumption)', exp.has(x.id) ? 'Yes' : 'No (other side)', `${o.source.file} · ${o.source.entity}${o.source.note ? ' · ' + o.source.note : ''}`, x.adjacentSpaceId || '', host, o.id + '-' + host]);
  }
  sheet('Openings', [{ h: 'Opening ID', w: 12 }, { h: 'Type', w: 13 }, { h: 'Room ID', w: 12 }, { h: 'Floor', w: 14 }, { h: 'Room', w: 24 }, { h: 'Parent surface', w: 22 }, { h: 'Boundary', w: 20 }, { h: 'Adjacent space', w: 22 }, { h: 'Azimuth (°)', w: 9, f: '0.0' }, { h: 'Width (m)', w: 9, f: N3 }, { h: 'Height (m)', w: 9, f: N3 }, { h: 'Sill (m)', w: 8, f: N3 }, { h: 'Area (m²)', w: 9, f: N2 }, { h: 'Height source', w: 18 }, { h: 'Counted in building total', w: 12 }, { h: 'Source', w: 30 },
    { h: 'Adjacent room ID', w: 18 }, { h: 'gbXML host ID', w: 24 }, { h: 'gbXML opening ID', w: 32 }], ops);
  sheet('Roofs, floors, ceilings', [...surfCols, { h: 'Counted in building total', w: 12 }, { h: 'Note', w: 30 }], surfRows((x) => x.kind !== 'wall', (x) => [exp.has(x.id) ? 'Yes' : 'No (other side)', x.note || '']));
  sheet('Envelope (all surfaces)', [...surfCols, { h: 'Counted in building total', w: 12 }, { h: 'Physical ID', w: 14 }, { h: 'Note', w: 30 },
    { h: 'Adjacent room ID', w: 18 }, { h: 'gbXML surface ID', w: 24 }], surfRows(() => true, (x) => [exp.has(x.id) ? 'Yes' : 'No (other side)', x.physicalId, x.note || '', x.adjacentSpaceId || '', physical.get(x.physicalId)!]));
  // findings and assumptions
  const fr: Cell[][] = [
    ...p.assumptions.map((a) => ['Assumption', a.id, a.source === 'user' ? 'Stated by user' : a.source === 'drawing' ? 'From drawing' : 'Default', a.text, '']),
    ...p.findings.map((f) => [f.severity === 'error' ? 'Error' : f.severity === 'warning' ? 'Warning' : 'Info', f.id, f.resolved === 'auto' ? 'Resolved automatically' : f.resolved === 'user' ? 'Resolved by user' : 'Open', f.message, (f.spaceIds || []).map((i) => spaceLabel(sp(i))).join(', ')]),
    ...(extra?.transfer || []).map((t) => ['gbXML transfer', '', '', `${t.item}: ${t.detail}`, '']),
    ...B.floors.map((f) => ['Floor heights', f.id, '', `${f.name}: level ${f.st.elevation === 'missing' ? 'missing' : f.elevation.toFixed(3) + ' m'} (${STATUS_LABEL[f.st.elevation].toLowerCase()}${f.heightSource.elevation && f.heightSource.elevation !== 'missing' ? ', ' + f.heightSource.elevation : ''}); floor to floor ${f.st.floorToFloor === 'missing' ? 'missing' : f.floorToFloor.toFixed(3) + ' m'} (${STATUS_LABEL[f.st.floorToFloor].toLowerCase()}); clear ceiling ${f.st.ceilingHeight === 'missing' ? 'missing' : f.ceilingHeight.toFixed(3) + ' m'} (${STATUS_LABEL[f.st.ceilingHeight].toLowerCase()})`, '']),
    ...byType(B.spaces).map(([c, l]) => { return ['Conditioning', '', '', `${typeLabel(c)}: ${[...new Set(l.map((s) => CONDITIONING_LABEL[s.conditioning]))].join(' / ')} (${l.length} rooms)`, '']; }),
  ];
  sheet('Assumptions and findings', [{ h: 'Kind', w: 14 }, { h: 'ID', w: 10 }, { h: 'Status', w: 20 }, { h: 'Description', w: 100 }, { h: 'Rooms', w: 30 }], fr);
  // assumptions and outstanding information register
  const wsR = sheet('Assumptions register', [{ h: 'Scope', w: 10 }, { h: 'Applies to', w: 24 }, { h: 'Item', w: 26 }, { h: 'Value used', w: 34 }, { h: 'Status', w: 11 }, { h: 'Affects', w: 44 }, { h: 'Review note', w: 40 }, { h: 'Item key', w: 30 }],
    out.map((r) => [r.scope, r.target, r.item, r.value, STATUS_LABEL[r.st], r.affects, r.review || '', r.key]));
  out.forEach((r, i) => { const fl = FILL_OF(r.st); if (fl) wsR.getRow(i + 2).getCell(5).fill = fl; });
  // space types with their defaults
  sheet('Space types', [{ h: 'Space type', w: 34 }, { h: 'Spaces', w: 8, f: N0 }, { h: 'Total area (m²)', w: 12, f: N2 }, { h: 'Conditioning', w: 20 }, { h: 'Conditioning status', w: 12 }, { h: 'Default clear height (m)', w: 12, f: N2 }, { h: 'Height status', w: 11 }, { h: 'Room overrides', w: 10, f: N0 }, { h: 'Rooms to review', w: 10, f: N0 }, { h: 'Review note', w: 36 }, { h: 'Standard', w: 22 }],
    categorySummary(p, ans).map((c) => [c.label, c.spaces, c.area, (c.mixed ? 'Mixed: ' : '') + CONDITIONING_LABEL[c.conditioning], STATUS_LABEL[c.condSt], c.fullHeight ? 'full floor height' : c.varies ?? c.height, STATUS_LABEL[c.heightSt], c.overrides, c.review, c.reviewText || '', c.standard]));
  return wb;
}
