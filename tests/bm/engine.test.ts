import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { SIMPLE, MULTI, CURVED } from './fixtures';

const load = (files: Record<string, string>) => coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
const sp = (p: any, n: string) => p.building.spaces.find((s: any) => s.number === n);
const sum = (l: any[], k = 'grossArea') => l.reduce((q, s) => q + s[k], 0);

describe('simple building', () => {
  const c = load({ 'Ground floor.dxf': SIMPLE });
  const ans: Answers = { ...emptyAnswers(), floors: { 'Ground floor.dxf': { elevation: 0, floorToFloor: 3.5, ceilingHeight: 2.7 } }, below: 'ground', above: 'exterior' };
  const p = buildProject(c, ans);
  it('reads rooms, labels and north', () => {
    expect(p.building.spaces.length).toBe(3);
    expect(sp(p, '101').name).toBe('OFFICE');
    expect(sp(p, '101').category).toBe('office');
    expect(sp(p, '103').category).toBe('toilet');
    expect(p.north.deg).toBeCloseTo(330, 6);
  });
  it('areas and volumes are exact', () => {
    expect(sp(p, '101').floorArea).toBeCloseTo(9.75 * 9.6, 9);
    expect(sp(p, '101').shellVolume).toBeCloseTo(9.75 * 9.6 * 3.5, 9);
    expect(sp(p, '101').airVolume).toBeCloseTo(9.75 * 9.6 * 2.7, 9);
  });
  it('walls: exterior, partitions and the junction', () => {
    const s = sp(p, '101');
    const walls = s.surfaces.filter((x: any) => x.kind === 'wall');
    expect(sum(walls)).toBeCloseTo((9.75 + 9.6) * 2 * 3.5, 6);
    const ext = walls.filter((x: any) => x.boundary === 'exterior');
    expect(sum(ext)).toBeCloseTo((9.75 * 2 + 9.6) * 3.5, 6);
    const int = walls.filter((x: any) => x.boundary === 'interior');
    expect(sum(int)).toBeCloseTo(9.6 * 3.5, 6);
    expect(new Set(int.map((x: any) => x.adjacentSpaceId)).size).toBe(2);
    expect(walls.some((x: any) => x.boundary === 'unresolved')).toBe(false);
  });
  it('orientation: south wall faces 180° − (−30°) …', () => {
    const s = sp(p, '101');
    const south = s.surfaces.find((x: any) => x.kind === 'wall' && x.boundary === 'exterior' && Math.abs(x.vertices[0][1] - 0.2) < 1e-6 && Math.abs(x.vertices[1][1] - 0.2) < 1e-6);
    // plan azimuth 180, north at 330 → true azimuth 180 − 330 = 210
    expect(south.azimuth).toBeCloseTo(210, 3);
    expect(south.openings.length).toBe(1);
    expect(south.openings[0].width).toBeCloseTo(2.0, 6);
    expect(south.netArea).toBeCloseTo(9.75 * 3.5 - 2.0 * DEFAULT_SETTINGS.windowHeight, 6);
  });
  it('door is on both sides of the partition', () => {
    const a = sp(p, '101').surfaces.filter((x: any) => x.openings.some((o: any) => o.type === 'door'));
    const b = sp(p, '102').surfaces.filter((x: any) => x.openings.some((o: any) => o.type === 'door'));
    expect(a.length).toBe(1); expect(b.length).toBe(1);
    expect(a[0].physicalId).toBe(b[0].physicalId);
  });
  it('floor on ground, roof above', () => {
    const s = sp(p, '102');
    expect(sum(s.surfaces.filter((x: any) => x.kind === 'floor' && x.boundary === 'ground'))).toBeCloseTo(9.75 * 4.75, 6);
    expect(sum(s.surfaces.filter((x: any) => x.kind === 'roof'))).toBeCloseTo(9.75 * 4.75, 6);
  });
  it('no blocking findings', () => {
    expect(p.findings.filter((f) => f.severity === 'error')).toEqual([]);
  });
});

describe('multi-floor building with shafts', () => {
  const c = load(MULTI);
  const ans: Answers = { ...emptyAnswers(), floors: {}, below: 'ground', above: 'exterior' };
  for (const k of Object.keys(MULTI)) ans.floors[k] = { ceilingHeight: 2.8 };
  const p = buildProject(c, ans);
  it('levels come from the section', () => {
    const f = p.building.floors;
    expect(f.map((x) => x.name)).toEqual(['Ground floor', 'First floor', 'Second floor']);
    expect(f.map((x) => x.elevation)).toEqual([0, 4, 7.6]);
    expect(f.map((x) => +x.floorToFloor.toFixed(6))).toEqual([4, 3.6, 3.6]);
  });
  it('shafts are unconditioned and continuous', () => {
    const lifts = p.building.spaces.filter((s) => s.category === 'lift');
    expect(lifts.length).toBe(3);
    expect(new Set(lifts.map((s) => s.shaftGroup)).size).toBe(1);
    expect(lifts.every((s) => s.conditioning === 'unconditioned')).toBe(true);
    const riser = p.building.spaces.filter((s) => s.category === 'shaft');
    expect(riser.length).toBe(3); expect(riser.every(s=>s.conditioning==='unconditioned')).toBe(true);
  });
  it('office walls next to the shafts are partitions, not exterior', () => {
    const o = sp(p, '101');
    const east = o.surfaces.filter((x: any) => x.kind === 'wall' && x.vertices.every((v: any) => Math.abs(v[0] - 11.95) < 1e-6));
    expect(east.every((x: any) => x.boundary === 'interior')).toBe(true);
    expect(sum(east)).toBeCloseTo(11.6 * 3.6, 6);
  });
  it('first-floor meeting room: floor over the store; second floor has no room above part of it → roof', () => {
    const m = sp(p, '104');
    const fl = m.surfaces.filter((x: any) => x.kind === 'floor');
    expect(fl.every((x: any) => x.boundary === 'interior')).toBe(true);
    expect(sum(fl)).toBeCloseTo(4.75 * 11.6, 6);
    const roof = m.surfaces.filter((x: any) => x.kind === 'roof');
    expect(sum(roof)).toBeCloseTo(4.75 * 11.6, 6);   // nothing above on the second floor → setback roof
  });
  it('window with attributes keeps its height and sill', () => {
    const w = sp(p, '104').surfaces.flatMap((x: any) => x.openings);
    expect(w.length).toBe(1);
    expect(w[0].height).toBeCloseTo(1.8, 9); expect(w[0].sill).toBeCloseTo(0.6, 9);
  });
  it('second floor: exterior wall where the meeting room is missing', () => {
    const r = sp(p, '201');
    expect(r.surfaces.filter((x: any) => x.boundary === 'unresolved').length).toBe(0);
  });
});

describe('irregular and curved geometry', () => {
  const c = load({ 'Ground floor.dxf': CURVED });
  const ans: Answers = { ...emptyAnswers(), floors: { 'Ground floor.dxf': { elevation: 0, floorToFloor: 4, ceilingHeight: 3 } }, below: 'ground', above: 'exterior', north: 0 };
  const p = buildProject(c, ans);
  it('L-shaped area exact', () => expect(sp(p, '001').floorArea).toBeCloseTo(64, 9));
  it('curved bay area within chord tolerance', () => {
    const a = sp(p, '002').floorArea, exact = 36 + (Math.PI * 9) / 2;
    expect(Math.abs(a - exact) / exact).toBeLessThan(0.002);
  });
  it('curved wall area within tolerance', () => {
    const walls = sp(p, '002').surfaces.filter((x: any) => x.kind === 'wall');
    const exact = (6 * 3 + Math.PI * 3) * 4;
    expect(Math.abs(sum(walls) - exact) / exact).toBeLessThan(0.002);
  });
});
