import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml, readGbxml, verifyRoundTrip, exportedSurfaces } from '../../src/lib/bm/gbxml';
import { buildingSummary } from '../../src/lib/bm/schedule';
import { buildWorkbook } from '../../src/lib/bm/excel';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { MULTI, SIMPLE } from './fixtures';

const load = (files: Record<string, string>) => coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
const multi = () => {
  const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior' };
  for (const k of Object.keys(MULTI)) ans.floors[k] = { ceilingHeight: 2.8 };
  return buildProject(load(MULTI), ans);
};

describe('gbXML export', () => {
  const p = multi();
  const g = exportGbxml(p);
  it('round trip reproduces the model quantities', () => {
    const v = verifyRoundTrip(p, g.xml);
    for (const r of v.rows) expect(r.diff, r.check).toBeLessThan(1e-4);
    expect(v.ok).toBe(true);
  });
  it('each physical partition is exported once', () => {
    const exp = exportedSurfaces(p);
    expect(new Set(exp.map((s) => s.physicalId)).size).toBe(exp.length);
    const allSides = p.building.spaces.flatMap((s) => s.surfaces);
    expect(exp.length).toBeLessThan(allSides.length);
  });
  it('re-import gives the same rooms, areas, volumes and envelope', () => {
    const raw = readGbxml(g.xml, 'export.xml', g.xml.length);
    const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior' };
    for (const f of raw.floors) ans.floors[f.key] = { ceilingHeight: 2.8 };
    const q = buildProject(coordinate([raw]), ans);
    expect(q.north.source).toBe('drawing');
    const a = buildingSummary(p), b = buildingSummary(q);
    expect(b.rooms).toBe(a.rooms);
    expect(b.grossArea.v!).toBeCloseTo(a.grossArea.v!, 4);
    expect(b.extWallGross.v!).toBeCloseTo(a.extWallGross.v!, 3);
    expect(b.roof.v!).toBeCloseTo(a.roof.v!, 3);
    expect(b.windows.v!).toBeCloseTo(a.windows.v!, 3);
    expect(b.partitions.v!).toBeCloseTo(a.partitions.v!, 2);
    expect(q.building.spaces.reduce((s, x) => s + x.shellVolume, 0)).toBeCloseTo(p.building.spaces.reduce((s, x) => s + x.shellVolume, 0), 3);
  });
  it('north rotation: exterior wall azimuths survive the export', () => {
    const ans: Answers = { ...emptyAnswers(), floors: { 'g.dxf': { elevation: 0, floorToFloor: 3.5, ceilingHeight: 2.7 } }, below: 'ground', above: 'exterior' };
    const s = buildProject(load({ 'g.dxf': SIMPLE }), ans);
    const x = exportGbxml(s).xml;
    const raw = readGbxml(x, 'x.xml', x.length);
    expect(raw.north?.deg).toBeCloseTo(0, 3);    // exported in true-north coordinates
    const az = [...x.matchAll(/surfaceType="ExteriorWall"[\s\S]*?<Azimuth>([\d.]+)<\/Azimuth>/g)].map((m) => +m[1]);
    expect(az.some((a) => Math.abs(a - 210) < 1e-3)).toBe(true);
  });
});

describe('Excel workbook', () => {
  it('has the agreed sheets and building totals', async () => {
    const p = multi();
    const wb = buildWorkbook(ExcelJS, p, { transfer: exportGbxml(p).notes });
    const buf = await wb.xlsx.writeBuffer();
    const back = new ExcelJS.Workbook(); await back.xlsx.load(buf);
    expect(back.worksheets.map((w: any) => w.name)).toEqual(['Summary', 'Rooms', 'External walls', 'Partitions', 'Openings', 'Roofs, floors, ceilings', 'Envelope (all surfaces)', 'Assumptions and findings', 'Assumptions register', 'Space categories']);
    const rooms = back.getWorksheet('Rooms')!;
    expect(rooms.rowCount - 1).toBe(p.building.spaces.length);
    const env = back.getWorksheet('Envelope (all surfaces)')!;
    let counted = 0; env.eachRow((r: any, i: number) => { if (i > 1 && r.getCell(17).value === 'Yes') counted++; });
    expect(counted).toBe(exportedSurfaces(p).length);
  });
});
