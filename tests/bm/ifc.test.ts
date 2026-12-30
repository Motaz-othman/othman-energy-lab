import { describe, it, expect, beforeAll } from 'vitest';
import * as W from 'web-ifc';
import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { IFC_MODEL } from './ifc-writer';

let p: ReturnType<typeof buildProject>;
beforeAll(async () => {
  const api = new (W as any).IfcAPI();
  await api.Init();
  const raw = readIfc(W as any, api, new TextEncoder().encode(IFC_MODEL), 'model.ifc');
  const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior' };
  for (const f of raw.floors) ans.floors[f.key] = { ceilingHeight: 2.8 };
  p = buildProject(coordinate([raw]), ans);
}, 60000);

const sp = (n: string) => p.building.spaces.find((s) => s.number === n)!;
const sum = (l: any[]) => l.reduce((q, s) => q + s.grossArea, 0);

describe('IFC import', () => {
  it('storeys, spaces, names, north', () => {
    expect(p.building.floors.map((f) => [f.name, f.elevation])).toEqual([['Level 0', 0], ['Level 1', 3.5]]);
    expect(p.building.spaces.map((s) => s.number).sort()).toEqual(['101', 'G01', 'G02', 'G03']);
    expect(sp('G02').name).toBe('Corridor');
    expect(p.north.deg).toBeCloseTo(340, 4);
  });
  it('areas and flat volumes exact', () => {
    expect(sp('G01').floorArea).toBeCloseTo(64, 6);
    expect(sp('G01').shellVolume).toBeCloseTo(64 * 3.5, 6);
  });
  it('sloped (clipped) space: planar top, exact volume, tilted roof', () => {
    const s = sp('101');
    expect(s.top.kind).toBe('plane');
    expect(s.shellVolume).toBeCloseTo(224, 3);
    const roof = s.surfaces.filter((x) => x.kind === 'roof');
    expect(sum(roof)).toBeCloseTo(64 * Math.hypot(1, 0.125), 3);
    expect(roof[0].tilt).toBeCloseTo((Math.atan(0.125) * 180) / Math.PI, 3);
    // east and west walls are trapezoids: 8 m × average (3.0 + 4.0)/2
    const w = s.surfaces.filter((x) => x.kind === 'wall');
    expect(sum(w)).toBeCloseTo(8 * 3 + 8 * 4 + 2 * 8 * 3.5, 3);
  });
  it('touching spaces (zero-thickness walls) are partitions', () => {
    const c = sp('G02').surfaces.filter((x) => x.kind === 'wall' && x.boundary === 'interior');
    expect(sum(c)).toBeCloseTo(2 * 8 * 3.5, 6);
  });
  it('horizontal: G01 ceiling under 101; G02/G03 roofs', () => {
    expect(sp('G01').surfaces.filter((x) => x.kind === 'ceiling' && x.boundary === 'interior').length).toBeGreaterThan(0);
    expect(sum(sp('G03').surfaces.filter((x) => x.kind === 'roof'))).toBeCloseTo(32, 6);
  });
  it('window and door from IFC sizes', () => {
    const o = sp('G01').surfaces.flatMap((x) => x.openings);
    expect(o.length).toBe(1);
    expect(o[0].width).toBeCloseTo(2.4, 6); expect(o[0].height).toBeCloseTo(1.5, 6); expect(o[0].sill).toBeCloseTo(0.9, 6);
    const d = sp('G02').surfaces.flatMap((x) => x.openings);
    expect(d[0]?.type).toBe('door');
  });
  it('gbXML round trip of the IFC model', () => {
    const g = exportGbxml(p);
    expect(verifyRoundTrip(p, g.xml).ok).toBe(true);
  });
});

// storey level and space assignment when the storeys' Elevation attribute is not in the geometry's frame
describe('IFC storey datum', () => {
  const two = [
    { name: 'L0', elev: 0, spaces: [{ name: 'A01', long: 'Office', pts: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]] as [number, number][], height: 3000 }] },
    { name: 'L1', elev: 3500, spaces: [{ name: 'B01', long: 'Office', pts: [[0, 0], [5000, 0], [5000, 4000], [0, 4000]] as [number, number][], height: 3000 }] },
  ];
  let api: any;
  beforeAll(async () => { api = new (W as any).IfcAPI(); await api.Init(); }, 60000);
  const read = (o: Parameters<typeof import('./ifc-writer').ifc>[2]) => import('./ifc-writer').then(({ ifc }) => readIfc(W as any, api, new TextEncoder().encode(ifc(two, [0, 1], o)), 't.ifc'));
  const storeyOf = (r: any, n: string) => r.floors.find((f: any) => f.key === r.rooms.find((s: any) => s.number === n).floorKey).name;

  it('building placed 50 m up (site datum), Elevation relative to the building: storeys from placement, spaces on their own storey', async () => {
    const r = await read({ siteZ: 50000 });
    expect(r.floors.map((f) => +f.elevation!.toFixed(3))).toEqual([50, 53.5]);
    expect([storeyOf(r, 'A01'), storeyOf(r, 'B01')]).toEqual(['L0', 'L1']);
    expect(r.findings.filter((f) => f.code === 'ifc-storey-datum').length).toBe(2);
    expect(r.floors[0].floorToFloor).toBeCloseTo(3.5, 6);
  });
  it('no Elevation attribute: the placement gives the level', async () => {
    const r = await read({ attr: () => null });
    expect(r.floors.map((f) => +f.elevation!.toFixed(3))).toEqual([0, 3.5]);
    expect(storeyOf(r, 'B01')).toBe('L1');
  });
  it('spaces outside the spatial structure fall back to height, and say so', async () => {
    const r = await read({ siteZ: 20000, unlinked: true });
    expect([storeyOf(r, 'A01'), storeyOf(r, 'B01')]).toEqual(['L0', 'L1']);
    expect(r.findings.some((f) => f.code === 'ifc-space-storey')).toBe(true);
  });
});
