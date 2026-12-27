// Building Excel workbook (exceljs, MIT). The ExcelJS module is passed in: the browser loads its bundled build on demand,
// tests use the Node build. Every sheet: units in headers, filters, frozen header row, stable room and surface ids.
import type { Project } from './types';
import { CONDITIONING_LABEL, OPENING_LABEL } from './types';
import { buildingSummary, roomHeader, surfaceRow, spaceLabel, BOUNDARY_LABEL } from './schedule';
import { exportedSurfaces } from './gbxml';
import { categoryById } from './classify';

type Col = { h: string; w: number; f?: string };
const N2 = '0.00', N3 = '0.000', N0 = '0';

export function buildWorkbook(ExcelJS: any, p: Project, extra?: { transfer?: { item: string; detail: string }[] }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Othman Energy Lab · AI Building Model & Area Schedule Generator';
  wb.created = new Date();
  const head = { font: { bold: true, color: { argb: 'FF0B2539' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6ECF1' } }, border: { bottom: { style: 'thin', color: { argb: 'FF8FA3B3' } } }, alignment: { vertical: 'middle', wrapText: true } };
  const sheet = (name: string, cols: Col[], rows: (string | number | null)[][]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c.h, width: c.w, style: c.f ? { numFmt: c.f } : {} }));
    const hr = ws.getRow(1); hr.height = 30; hr.eachCell((cell: any) => Object.assign(cell, head));
    for (const r of rows) ws.addRow(r.map((v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: cols.length } };
    return ws;
  };
  const B = p.building, sp = (id?: string) => B.spaces.find((s) => s.id === id);
  const floorName = (id: string) => B.floors.find((f) => f.id === id)?.name || '';
  const sm = buildingSummary(p);

  // 1 Summary
  const ws = wb.addWorksheet('Summary');
  ws.columns = [{ width: 44 }, { width: 18 }, { width: 14 }];
  const put = (a: string, b: string | number, unit = '', bold = false) => { const r = ws.addRow([a, b, unit]); if (typeof b === 'number') r.getCell(2).numFmt = Number.isInteger(b) && !unit ? N0 : N2; if (bold) r.font = { bold: true }; return r; };
  put('Project', p.name, '', true); put('Generated', new Date().toISOString().slice(0, 16).replace('T', ' ')); put('Sources', p.sources.map((s) => s.file).join(', '));
  put('True north (clockwise from plan up)', p.north.deg, '°'); put('North source', p.north.source);
  ws.addRow([]);
  put('Floors', sm.floors); put('Rooms', sm.rooms);
  put('Total room floor area (internal)', sm.grossArea, 'm²'); put('Conditioned floor area', sm.conditionedArea, 'm²');
  put('Unconditioned / ventilation-only area', sm.unconditionedArea, 'm²'); put('Excluded area (shafts, voids)', sm.excludedArea, 'm²');
  put('Conditioned air volume (clear height)', sm.conditionedAirVolume, 'm³'); put('Conditioned analytical volume (floor to floor)', sm.conditionedShellVolume, 'm³');
  ws.addRow([]);
  put('External wall, gross', sm.extWallGross, 'm²'); put('Windows', sm.windows, 'm²'); put('External doors', sm.extDoors, 'm²'); put('External open passages', sm.extPassages, 'm²'); put('External wall, net', sm.extWallNet, 'm²');
  put('Window-to-wall ratio', sm.extWallGross ? sm.windows / sm.extWallGross : 0, ''); ws.lastRow!.getCell(2).numFmt = '0.0%';
  put('Roof', sm.roof, 'm²'); put('Ground floor slab', sm.groundFloor, 'm²'); put('Exposed floor', sm.exposedFloor, 'm²'); put('Below-grade walls', sm.undergroundWalls, 'm²');
  put('Internal partitions (each counted once)', sm.partitions, 'm²');
  put('Windows / doors / open passages (number)', `${sm.count.window} / ${sm.count.door} / ${sm.count.passage}`);
  ws.addRow([]);
  const t = ws.addRow(['Orientation', 'Gross wall m²', 'Windows m²', 'Net wall m²', 'WWR']); t.font = { bold: true };
  ws.getColumn(4).width = 14; ws.getColumn(5).width = 10;
  for (const d of sm.byDir) { const r = ws.addRow([d.dir, d.gross, d.windows, d.net, d.wwr]); [2, 3, 4].forEach((i) => (r.getCell(i).numFmt = N2)); r.getCell(5).numFmt = '0.0%'; }
  ws.addRow([]);
  ws.addRow(['Conventions']).font = { bold: true };
  ws.addRow(['Room floor areas and wall lengths at the room-side (internal) face. Partition thickness excluded. Building totals count every partition and slab once; room schedules list both sides.']);
  ws.addRow(['Analytical spaces run floor to floor (plenum included); air volume = floor area × clear ceiling height. Azimuth: 0 N, 90 E, 180 S, 270 W. Tilt: 90 vertical, 0 up, 180 down.']);

  // 2 Rooms
  sheet('Rooms', [
    { h: 'Room ID', w: 12 }, { h: 'Floor', w: 16 }, { h: 'Number', w: 10 }, { h: 'Name', w: 26 }, { h: 'Category', w: 22 }, { h: 'Conditioning', w: 18 },
    { h: 'Floor level (m)', w: 10, f: N3 }, { h: 'Floor area (m²)', w: 11, f: N2 }, { h: 'Clear height (m)', w: 10, f: N3 }, { h: 'Floor-to-floor (m)', w: 10, f: N3 },
    { h: 'Air volume (m³)', w: 11, f: N2 }, { h: 'Analytical volume (m³)', w: 12, f: N2 }, { h: 'Perimeter (m)', w: 10, f: N2 },
    { h: 'External envelope gross (m²)', w: 12, f: N2 }, { h: 'External envelope net (m²)', w: 12, f: N2 }, { h: 'Shaft group', w: 9 }, { h: 'Source', w: 34 }, { h: 'Open findings', w: 40 },
  ], B.spaces.map((s) => { const h = roomHeader(p, s); return [s.id, h.floor, s.number, s.name, h.category, h.conditioning, s.z0, s.floorArea, s.clearHeight, h.shellHeight, s.airVolume, s.shellVolume, s.perimeter, h.envGross, h.envNet, s.shaftGroup || '', h.source, h.findings.filter((f) => !f.resolved).map((f) => f.message).join(' | ')]; }));

  const surfCols: Col[] = [
    { h: 'Room ID', w: 12 }, { h: 'Floor', w: 14 }, { h: 'Room', w: 24 }, { h: 'Surface ID', w: 22 }, { h: 'Surface', w: 9 }, { h: 'gbXML type', w: 15 }, { h: 'Boundary', w: 22 },
    { h: 'Adjacent space', w: 30 }, { h: 'Orientation', w: 10 }, { h: 'Azimuth (°)', w: 9, f: '0.0' }, { h: 'Tilt (°)', w: 8, f: '0.0' },
    { h: 'Gross (m²)', w: 10, f: N2 }, { h: 'Windows (m²)', w: 10, f: N2 }, { h: 'Doors (m²)', w: 10, f: N2 }, { h: 'Open passages (m²)', w: 10, f: N2 }, { h: 'Net (m²)', w: 10, f: N2 },
  ];
  const surfRows = (f: (s: any) => boolean, extraCol?: (s: any) => (string | number)[]) => B.spaces.flatMap((s) => s.surfaces.filter(f).map((x) => {
    const r = surfaceRow(p, x);
    return [s.id, floorName(s.floorId), spaceLabel(s), x.id, r.kind, r.type, r.boundary, r.adjacent, r.orientation, r.azimuth, r.tilt, r.gross, r.windows, r.doors, r.passages, r.net, ...(extraCol ? extraCol(x) : [r.note])];
  }));
  const exp = new Set(exportedSurfaces(p).map((s) => s.id));
  sheet('External walls', [...surfCols, { h: 'Note', w: 30 }], surfRows((x) => x.kind === 'wall' && (x.boundary === 'exterior' || x.boundary === 'ground')));
  sheet('Partitions', [...surfCols, { h: 'Counted in building total', w: 12 }, { h: 'Physical ID', w: 14 }, { h: 'Note', w: 30 }],
    surfRows((x) => x.kind === 'wall' && x.boundary !== 'exterior' && x.boundary !== 'ground', (x) => [exp.has(x.id) ? 'Yes' : 'No (other side)', x.physicalId, x.note || '']));
  // openings
  const ops: (string | number)[][] = [];
  for (const s of B.spaces) for (const x of s.surfaces) for (const o of x.openings) {
    const adj = sp(x.adjacentSpaceId);
    ops.push([o.id, OPENING_LABEL[o.type], s.id, floorName(s.floorId), spaceLabel(s), x.id, BOUNDARY_LABEL[x.boundary], adj ? spaceLabel(adj) : '', x.azimuth, o.width, o.height, o.sill, o.area, o.heightSource === 'drawing' ? 'Drawing' : o.heightSource === 'user' ? 'Stated' : 'Default (assumption)', exp.has(x.id) ? 'Yes' : 'No (other side)', `${o.source.file} · ${o.source.entity}${o.source.note ? ' · ' + o.source.note : ''}`]);
  }
  sheet('Openings', [{ h: 'Opening ID', w: 12 }, { h: 'Type', w: 13 }, { h: 'Room ID', w: 12 }, { h: 'Floor', w: 14 }, { h: 'Room', w: 24 }, { h: 'Parent surface', w: 22 }, { h: 'Boundary', w: 20 }, { h: 'Adjacent space', w: 22 }, { h: 'Azimuth (°)', w: 9, f: '0.0' }, { h: 'Width (m)', w: 9, f: N3 }, { h: 'Height (m)', w: 9, f: N3 }, { h: 'Sill (m)', w: 8, f: N3 }, { h: 'Area (m²)', w: 9, f: N2 }, { h: 'Height source', w: 18 }, { h: 'Counted in building total', w: 12 }, { h: 'Source', w: 30 }], ops);
  sheet('Roofs, floors, ceilings', [...surfCols, { h: 'Counted in building total', w: 12 }, { h: 'Note', w: 30 }], surfRows((x) => x.kind !== 'wall', (x) => [exp.has(x.id) ? 'Yes' : 'No (other side)', x.note || '']));
  sheet('Envelope (all surfaces)', [...surfCols, { h: 'Counted in building total', w: 12 }, { h: 'Physical ID', w: 14 }, { h: 'Note', w: 30 }], surfRows(() => true, (x) => [exp.has(x.id) ? 'Yes' : 'No (other side)', x.physicalId, x.note || '']));
  // findings and assumptions
  const fr: (string | number)[][] = [
    ...p.assumptions.map((a) => ['Assumption', a.id, a.source === 'user' ? 'Stated by user' : a.source === 'drawing' ? 'From drawing' : 'Default', a.text, '']),
    ...p.findings.map((f) => [f.severity === 'error' ? 'Error' : f.severity === 'warning' ? 'Warning' : 'Info', f.id, f.resolved === 'auto' ? 'Resolved automatically' : f.resolved === 'user' ? 'Resolved by user' : 'Open', f.message, (f.spaceIds || []).map((i) => spaceLabel(sp(i))).join(', ')]),
    ...(extra?.transfer || []).map((t) => ['gbXML transfer', '', '', `${t.item}: ${t.detail}`, '']),
    ...B.floors.map((f) => ['Floor heights', f.id, '', `${f.name}: level ${f.elevation.toFixed(3)} m (${f.heightSource.elevation}); floor to floor ${f.floorToFloor.toFixed(3)} m (${f.heightSource.floorToFloor}); clear ceiling ${f.ceilingHeight.toFixed(3)} m (${f.heightSource.ceilingHeight || 'stated'})`, '']),
    ...[...new Set(B.spaces.map((s) => s.category))].map((c) => { const l = B.spaces.filter((s) => s.category === c); return ['Conditioning', c, '', `${categoryById(c).label}: ${[...new Set(l.map((s) => CONDITIONING_LABEL[s.conditioning]))].join(' / ')} (${l.length} rooms)`, '']; }),
  ];
  sheet('Assumptions and findings', [{ h: 'Kind', w: 14 }, { h: 'ID', w: 10 }, { h: 'Status', w: 20 }, { h: 'Description', w: 100 }, { h: 'Rooms', w: 30 }], fr);
  return wb;
}
