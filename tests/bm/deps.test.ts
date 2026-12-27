// Dependency-based calculation: missing information affects only the quantities that depend on it.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { essentialQuestions, categoryRows } from '../../src/lib/bm/questions';
import { buildingSummary, roomQ, surfaceRow, outstanding, requirements } from '../../src/lib/bm/schedule';
import { buildWorkbook } from '../../src/lib/bm/excel';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';

const FILE = 'BFP-TP-04-clean.dxf';
const text = fs.readFileSync(path.join(__dirname, 'real', FILE), 'utf8');
const c = coordinate([readDxf(text, FILE, FILE, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length })]);

describe('nothing answered: the model is built at once', () => {
  const p = buildProject(c, emptyAnswers());
  const sm = buildingSummary(p);
  it('floor areas, rooms and plan geometry are available', () => {
    expect(p.building.spaces.length).toBe(3);
    expect(sm.grossArea.v).toBeGreaterThan(10);
    expect(sm.grossArea.st).toBe('calculated');
    for (const s of p.building.spaces) expect(roomQ(p, s).area.v).toBeCloseTo(s.floorArea, 9);
  });
  it('heights are missing, never zero: wall areas and volumes are missing', () => {
    const f = p.building.floors[0];
    expect(f.st.floorToFloor).toBe('missing');
    expect(f.st.ceilingHeight).toBe('missing');
    expect(f.st.elevation).toBe('assumed');
    for (const s of p.building.spaces) {
      const r = roomQ(p, s);
      expect(r.airVolume.v).toBeNull(); expect(r.airVolume.st).toBe('missing');
      expect(r.shellVolume.v).toBeNull();
      expect(r.extWall.v).toBeNull();
    }
    expect(sm.extWallGross.v).toBeNull();
    expect(sm.wwr.v).toBeNull();
  });
  it('wall lengths, opening widths and adjacency do not wait for heights', () => {
    const walls = p.building.spaces.flatMap((s) => s.surfaces.filter((x) => x.kind === 'wall').map((x) => surfaceRow(p, x)));
    expect(walls.every((w) => (w.length as number) > 0)).toBe(true);
    expect(walls.some((w) => w.boundary === 'Adjacent space')).toBe(true);
    expect(walls.some((w) => w.boundary === 'Outdoor air')).toBe(true);
    expect(sm.count.window).toBe(6);
  });
  it('north missing: orientation is missing, plan directions are kept', () => {
    expect(p.basis.north).toBe('missing');
    const w = surfaceRow(p, p.building.spaces[0].surfaces.find((x) => x.kind === 'wall' && x.boundary === 'exterior')!);
    expect(w.azimuth.v).toBeNull();
    expect(w.orientation).toMatch(/^plan /);
    expect(sm.plan).toBe(true);
  });
  it('unstated conditions above and below: roof and slab are missing, not zero', () => {
    expect(sm.roof.v).toBeNull(); expect(sm.groundFloor.v).toBeNull();
  });
  it('outstanding information names what depends on it; questions do not block', () => {
    const keys = outstanding(p).map((o) => o.key);
    expect(keys).toEqual(expect.arrayContaining(['ftf:' + FILE, 'ch:' + FILE, 'north', 'below', 'above', 'cond']));
    const qs = essentialQuestions(c, emptyAnswers(), p);
    expect(qs.map((q) => q.kind)).toEqual(expect.arrayContaining(['floors', 'north', 'below', 'above', 'conditioning']));
    expect(qs.every((q) => q.affects)).toBe(true);
  });
  it('Excel exports the incomplete schedule with "missing" cells; gbXML lists what it needs', async () => {
    expect(requirements(p, 'excel').ready).toBe(true);
    const g = requirements(p, 'gbxml');
    expect(g.ready).toBe(false);
    expect(g.blockers.join(' ')).toMatch(/floor-to-floor/);
    expect(g.blockers.join(' ')).toMatch(/True north/);
    const wb = buildWorkbook(ExcelJS, p);
    const back = new ExcelJS.Workbook(); await back.xlsx.load(await wb.xlsx.writeBuffer());
    const rooms = back.getWorksheet('Rooms')!;
    const head = (rooms.getRow(1).values as any[]).map(String);
    const air = head.indexOf('Air volume (m³)'), area = head.indexOf('Floor area (m²)');
    for (let i = 2; i <= rooms.rowCount; i++) { expect(rooms.getRow(i).getCell(air).value).toBe('missing'); expect(typeof rooms.getRow(i).getCell(area).value).toBe('number'); }
    let found = false; back.getWorksheet('Summary')!.eachRow((r: any) => { if (r.getCell(1).value === 'Outstanding information') found = true; });
    expect(found).toBe(true);
  });
});

describe('answers fill in only what depended on them', () => {
  const base = emptyAnswers();
  const p0 = buildProject(c, base);
  const a1: Answers = { ...base, floors: { [FILE]: { ceilingHeight: 2.7 } } };
  const p1 = buildProject(c, a1);
  it('ceiling height gives air volumes; wall areas still wait for floor-to-floor', () => {
    const s = p1.building.spaces[0];
    expect(roomQ(p1, s).airVolume.v).toBeCloseTo(s.floorArea * 2.7, 9);
    expect(roomQ(p1, s).airVolume.st).toBe('calculated');
    expect(roomQ(p1, s).extWall.v).toBeNull();
    expect(p1.building.spaces.map((x) => x.floorArea)).toEqual(p0.building.spaces.map((x) => x.floorArea));
  });
  it('everything stated: gbXML exports and reads back', () => {
    const a: Answers = { ...base, floors: { [FILE]: { floorToFloor: 3, ceilingHeight: 2.7 } }, north: 0, below: 'ground', above: 'exterior' };
    const p = buildProject(c, a);
    const sm = buildingSummary(p);
    expect(sm.extWallGross.v).toBeGreaterThan(0);
    expect(sm.roof.v).toBeCloseTo(sm.grossArea.v!, 6);
    expect(requirements(p, 'gbxml').ready).toBe(true);
    expect(verifyRoundTrip(p, exportGbxml(p).xml).ok).toBe(true);
    // conditioning still proposed from names: assumed, shown as such
    expect(sm.conditionedArea.st).toBe('assumed');
  });
  it('confirmed opening heights and conditioning clear the assumed status', () => {
    const a: Answers = { ...base, floors: { [FILE]: { floorToFloor: 3, ceilingHeight: 2.7 } }, north: 0, below: 'ground', above: 'exterior', openings: { windowHeight: 1.5, windowSill: 0.9, doorHeight: 2.1 } };
    const p = buildProject(c, a);
    expect(buildingSummary(p).windows.st).toBe('calculated');
    expect(outstanding(p).some((o) => o.key === 'win' || o.key === 'door')).toBe(false);
    const cats = Object.fromEntries(categoryRows(c, a).map((r) => [r.id, r.proposed]));
    const p2 = buildProject(c, { ...a, categories: cats });
    expect(buildingSummary(p2).conditionedArea.st).toBe('calculated');
    expect(outstanding(p2).some((o) => o.key === 'cond')).toBe(false);
  });
});
