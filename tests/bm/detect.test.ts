// Room detection from unprepared linework (no room polylines): synthetic plans with exact expected quantities.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, arc, lwpoly, line } from './dxf-writer';

type P = [number, number];
const L = (a: P, b: P, layer = '0'): [P, P, string] => [a, b, layer];
const hseg = (y: number, ...xs: number[]) => { const r: [P, P, string][] = []; for (let i = 0; i + 1 < xs.length; i += 2) r.push(L([xs[i], y], [xs[i + 1], y])); return r; };
const vseg = (x: number, ...ys: number[]) => { const r: [P, P, string][] = []; for (let i = 0; i + 1 < ys.length; i += 2) r.push(L([x, ys[i]], [x, ys[i + 1]])); return r; };

// Plan A, mm, no $INSUNITS, every wall on layer 0 as trimmed face lines (external 250, partitions 100, shaft 150)
const PLAN_A = dxf({
  rooms: [],
  lines: [
    ...hseg(0, 0, 1500, 3300, 7000, 8000, 12000), ...hseg(250, 250, 1500, 3300, 4950, 5050, 7000, 8000, 11750),
    ...vseg(1500, 0, 250), ...vseg(3300, 0, 250), ...vseg(7000, 0, 250), ...vseg(8000, 0, 250),
    ...vseg(12000, 0, 2000, 5000, 8000), ...vseg(11750, 250, 2000, 5000, 6100, 6250, 7750), ...hseg(2000, 11750, 12000), ...hseg(5000, 11750, 12000),
    ...hseg(8000, 0, 1500, 3300, 12000), ...hseg(7750, 250, 1500, 3300, 4950, 5050, 10100, 10250, 11750), ...vseg(1500, 7750, 8000), ...vseg(3300, 7750, 8000),
    ...vseg(0, 0, 8000), ...vseg(250, 250, 3950, 4050, 7750),
    ...vseg(4950, 250, 1000, 1900, 3950, 4050, 7750), ...vseg(5050, 250, 1000, 1900, 7750), ...hseg(1000, 4950, 5050), ...hseg(1900, 4950, 5050),
    ...hseg(3950, 250, 3000, 3900, 4950), ...hseg(4050, 250, 3000, 3900, 4950), ...vseg(3000, 3950, 4050), ...vseg(3900, 3950, 4050),
    ...vseg(10100, 6100, 7750), ...vseg(10250, 6250, 7750), ...hseg(6100, 10100, 11750), ...hseg(6250, 10250, 11750),
    // glazing in the window gaps
    ...[50, 125, 200].map((y) => L([1500, y], [3300, y], 'A-GLAZ')), ...[7800, 7875, 7950].map((y) => L([1500, y], [3300, y], 'A-GLAZ')),
    ...[11800, 11875, 11950].map((x) => L([x, 2000], [x, 5000], 'A-GLAZ')),
    // door leaves
    L([5050, 1000], [5950, 1000], 'A-DOOR'), L([3000, 4050], [3000, 4950], 'A-DOOR'), L([7000, 250], [7000, 1250], 'A-DOOR'),
  ],
  raw: [
    arc([5050, 1000], 900, 0, 90, 'A-DOOR'), arc([3000, 4050], 900, 0, 90, 'A-DOOR'), arc([7000, 250], 1000, 0, 90, 'A-DOOR'),
    lwpoly([[7800, 3800], [8200, 3800], [8200, 4200], [7800, 4200]], 'S-COLS'), lwpoly([[9800, 2800], [10200, 2800], [10200, 3200], [9800, 3200]], 'S-COLS'),
  ],
  texts: [{ at: [2600, 2000], text: 'OFFICE A', layer: 'A-AREA-IDEN' }, { at: [2600, 6000], text: 'MEETING', layer: 'A-AREA-IDEN' }, { at: [8000, 1500], text: 'OPEN PLAN', layer: 'A-AREA-IDEN' }, { at: [10700, 6800], text: 'RISER SHAFT', layer: 'A-AREA-IDEN' }],
});

// Plan B, metres: a lobby with a semicircular east end (concentric arcs, 0.2 m wall) and a 2 m gap with no symbol to the lounge
const PLAN_B = dxf({
  rooms: [],
  lines: [
    L([0, 0], [6, 0], 'A-WALL'), L([0.2, 0.2], [2.9, 0.2], 'A-WALL'), L([3.1, 0.2], [6, 0.2], 'A-WALL'),
    L([0, 4], [6, 4], 'A-WALL'), L([0.2, 3.8], [2.9, 3.8], 'A-WALL'), L([3.1, 3.8], [6, 3.8], 'A-WALL'),
    L([0, 0], [0, 4], 'A-WALL'), L([0.2, 0.2], [0.2, 3.8], 'A-WALL'),
    // partition at x = 3 with a 2 m opening (y 1.0 to 3.0), no door symbol
    L([2.9, 0.2], [2.9, 1.0], 'A-WALL'), L([3.1, 0.2], [3.1, 1.0], 'A-WALL'), L([2.9, 1.0], [3.1, 1.0], 'A-WALL'),
    L([2.9, 3.0], [2.9, 3.8], 'A-WALL'), L([3.1, 3.0], [3.1, 3.8], 'A-WALL'), L([2.9, 3.0], [3.1, 3.0], 'A-WALL'),
  ],
  raw: [arc([6, 2], 2.0, -90, 90, 'A-WALL'), arc([6, 2], 1.8, -90, 90, 'A-WALL')],
  texts: [{ at: [1.5, 2], text: 'LOBBY', layer: 'A-AREA-IDEN' }, { at: [5, 2], text: 'LOUNGE', layer: 'A-AREA-IDEN' }],
});

const build = (text: string, file: string) => {
  const raw = readDxf(text, file, file, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length });
  const ans: Answers = { ...emptyAnswers(), floors: { [file]: { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 } }, below: 'ground', above: 'exterior', north: 0 };
  return { raw, p: buildProject(coordinate([raw]), ans) };
};
const by = (p: any, n: string) => p.building.spaces.find((s: any) => s.name === n);
const ext = (s: any, az: number) => s.surfaces.filter((f: any) => f.kind === 'wall' && f.boundary === 'exterior' && Math.abs(((f.azimuth - az + 540) % 360) - 180) < 1).reduce((q: number, f: any) => q + f.grossArea, 0);

describe('detection: mm plan, walls on layer 0, columns, shaft, glazing gaps', () => {
  const { raw, p } = build(PLAN_A, 'Plan A.dxf');
  it('infers millimetres and the wall layer from geometry', () => {
    expect(raw.unitName).toMatch(/mm|millim/i);
    expect(raw.findings.some((f) => f.code === 'walls-by-geometry')).toBe(true);
    expect(raw.arch![0].thicknesses.map((t) => Math.round(t.t * 1000))).toEqual(expect.arrayContaining([100, 150, 250]));
  });
  it('finds the four rooms with exact areas (columns kept gross, shaft walls excluded)', () => {
    expect(p.building.spaces.length).toBe(4);
    expect(by(p, 'OFFICE A').floorArea).toBeCloseTo(4.7 * 3.7, 6);
    expect(by(p, 'MEETING').floorArea).toBeCloseTo(4.7 * 3.7, 6);
    expect(by(p, 'OPEN PLAN').floorArea).toBeCloseTo(6.7 * 7.5 - 1.65 * 1.65, 6);
    expect(by(p, 'RISER SHAFT').floorArea).toBeCloseTo(1.5 * 1.5, 6);
    expect(p.findings.some((f) => f.code === 'columns-in-room')).toBe(true);
  });
  it('openings: three doors, three windows, placed on the room walls', () => {
    const ops = p.building.spaces.flatMap((s: any) => s.surfaces.flatMap((f: any) => f.openings));
    const uniq = new Map(ops.map((o: any) => [o.id, o]));
    const n = (t: string) => [...uniq.values()].filter((o: any) => o.type === t).length;
    expect(n('door')).toBe(3);
    expect(n('window')).toBe(3);
    expect(p.findings.some((f) => f.code === 'opening-unplaced')).toBe(false);
    expect(p.findings.some((f) => f.code === 'wide-glazing')).toBe(true);
  });
  it('exterior walls, adjacency and the shaft', () => {
    const o = by(p, 'OFFICE A');
    expect(ext(o, 180)).toBeCloseTo(4.7 * 3, 6);
    expect(ext(o, 270)).toBeCloseTo(3.7 * 3, 6);
    expect(ext(by(p, 'OPEN PLAN'), 90)).toBeCloseTo((7.5 - 1.65) * 3, 6);
    const adj = (a: string, b: string) => by(p, a).surfaces.some((f: any) => f.boundary === 'interior' && f.adjacentSpaceId === by(p, b).id);
    expect(adj('OFFICE A', 'MEETING') && adj('OFFICE A', 'OPEN PLAN') && adj('MEETING', 'OPEN PLAN') && adj('OPEN PLAN', 'RISER SHAFT')).toBe(true);
    expect(adj('OFFICE A', 'RISER SHAFT')).toBe(false);
    expect(by(p, 'RISER SHAFT').category).toMatch(/shaft/);
  });
});

describe('detection: metres plan, curved wall, open-plan link', () => {
  const { p } = build(PLAN_B, 'Plan B.dxf');
  it('two named rooms over a 2 m gap with no symbol stay separate, joined by an open passage; curved end followed', () => {
    expect(p.building.spaces.length).toBe(2);
    const names = p.building.spaces.map((s) => s.name).join(' ');
    expect(names).toMatch(/LOBBY/);
    expect(names).toMatch(/LOUNGE/);
    // rectangle 5.8 x 3.6 plus half disc r 1.8, less the partition stubs (2 x 0.8 x 0.2) and the closed 2 m gap (0.2 m wall band)
    const exact = 5.8 * 3.6 + (Math.PI * 1.8 * 1.8) / 2 - 2 * 0.8 * 0.2;
    const sum = p.building.spaces.reduce((t, s) => t + s.floorArea, 0);
    expect(Math.abs(sum - (exact - 2.0 * 0.2)) / exact).toBeLessThan(0.01);
    expect(p.building.spaces.some((s) => s.surfaces.some((x) => x.openings.some((o) => o.type === 'passage')))).toBe(true);
  });
});

// a 600 column standing 0.48 m off a wall inside a room, with a door block named by its size ("1100x2200") swinging
// next to it: neither the column's faces nor the door block may close the gap between the column and the opposite wall
describe('free-standing column next to a door', () => {
  const W = 'A-WALL';
  const PLAN = dxf({
    rooms: [],
    lines: [
      L([0, 0], [6.6, 0], W), L([0.2, 0.2], [6, 0.2], W), L([0, 2.8], [6.6, 2.8], W), L([0.2, 2.6], [6, 2.6], W),
      L([6.6, 0], [6.6, 2.8], W), L([6, 0.2], [6, 2.6], W),   // a 600 wall: the column's faces pair up as a wall too
      // west wall with a 1.1 m door opening (y 0.5 to 1.6)
      L([0, 0], [0, 0.5], W), L([0.2, 0.2], [0.2, 0.5], W), L([0, 0.5], [0.2, 0.5], W),
      L([0, 1.6], [0, 2.8], W), L([0.2, 1.6], [0.2, 2.6], W), L([0, 1.6], [0.2, 1.6], W),
      // the column against the north wall, 0.48 m off the west wall
      L([0.68, 2.0], [1.28, 2.0], W), L([1.28, 2.0], [1.28, 2.6], W), L([1.28, 2.6], [0.68, 2.6], W), L([0.68, 2.6], [0.68, 2.0], W),
    ],
    blocks: [{ name: 'SNGL DOOR - 1100x2200', ents: [line([0, 0], [1.1, 0], '0'), arc([0, 0], 1.1, 0, 90, '0')] }],
    inserts: [{ block: 'SNGL DOOR - 1100x2200', at: [0.2, 0.5], layer: 'A-DOOR' }],
    texts: [{ at: [3.5, 1.4], text: 'UTILITY', layer: 'A-AREA-IDEN' }],
  });
  it('keeps the strip beside the column in the room', () => {
    const { p } = build(PLAN, 'col.dxf');
    const u = by(p, 'UTILITY'); expect(u).toBeTruthy();
    expect(u.floorArea).toBeCloseTo(5.8 * 2.4 - 0.36, 1);
  });
});

// a door at a corner whose two jambs differ in length (a 0.62 m nib against a 0.2 m wall end): the closure is the wall
// thickness both jambs share, so the room keeps its full floor up to the wall line
describe('door with unequal jambs', () => {
  const W = 'A-WALL';
  const PLAN = dxf({
    rooms: [],
    lines: [
      L([0, 0], [0, 3.62], W), L([0.2, 0.62], [0.2, 3.0], W), L([0.2, 0.62], [0.4, 0.62], W), L([0.4, 0], [0.4, 0.62], W), L([0, 0], [0.4, 0], W),
      L([1.45, 0], [6.2, 0], W), L([1.45, 0.2], [6.0, 0.2], W), L([1.45, 0], [1.45, 0.2], W),
      L([6.2, 0], [6.2, 3.62], W), L([6.0, 0.2], [6.0, 3.0], W), L([0, 3.62], [6.2, 3.62], W), L([0.2, 3.0], [6.0, 3.0], W),
      L([1.45, 0.2], [1.45, 1.25], 'A-DOOR'),
    ],
    raw: [arc([1.45, 0.2], 1.05, 90, 180, 'A-DOOR')],
    texts: [{ at: [2.2, 1.6], text: 'LOBBY', layer: 'A-AREA-IDEN' }],
  });
  it('closes the doorway along the wall line', () => {
    const { p } = build(PLAN, 'jamb.dxf');
    expect(by(p, 'LOBBY').floorArea).toBeCloseTo(5.8 * 2.8 - 0.2 * 0.42, 1);
  });
});

// IFC / Revit exports: two walls meet at a mitre (each wall's outline ends on the diagonal, drawn twice and split at
// different points) and a 0.35 m corner pier between the mitre and a window; its faces are split into pieces of
// 3 and 19 mm at mesh vertices. The pier and the mitre must close the corner, or the room leaks outside.
describe('mitred corner with a tessellated corner pier', () => {
  const W = 'A-WALL', G = 'A-GLAZ';
  const PLAN = dxf({
    rooms: [],
    lines: [
      // west wall (outline ends on the mitre, diagonal split at 0.11)
      L([0, 0], [0, 4], W), L([0.3, 0.3], [0.3, 3.7], W), L([0, 0], [0.11, 0.11], W), L([0.11, 0.11], [0.3, 0.3], W),
      // corner pier (diagonal again, split at 0.19; bottom split at 0.331, top at 0.347, end at 0.008 and 0.115)
      L([0, 0], [0.19, 0.19], W), L([0.19, 0.19], [0.3, 0.3], W), L([0, 0], [0.331, 0], W), L([0.331, 0], [0.35, 0], W),
      L([0.35, 0], [0.35, 0.008], W), L([0.35, 0.008], [0.35, 0.115], W), L([0.35, 0.115], [0.35, 0.3], W), L([0.35, 0.3], [0.347, 0.3], W), L([0.347, 0.3], [0.3, 0.3], W),
      // window 0.35 - 1.35 (frame lines in the wall), south wall from 1.35
      L([0.35, 0.13], [1.35, 0.13], G), L([0.35, 0.17], [1.35, 0.17], G),
      L([1.35, 0], [6, 0], W), L([1.35, 0.3], [5.7, 0.3], W), L([1.35, 0], [1.35, 0.3], W),
      // east and north walls
      L([6, 0], [6, 4], W), L([5.7, 0.3], [5.7, 3.7], W), L([0, 4], [6, 4], W), L([0.3, 3.7], [5.7, 3.7], W),
    ],
    texts: [{ at: [3, 2], text: 'OFFICE', layer: 'A-AREA-IDEN' }],
  });
  it('closes the corner; the room is found with its area', () => {
    const { p } = build(PLAN, 'mitre.dxf');
    expect(Math.abs(by(p, 'OFFICE').floorArea - 5.4 * 3.4) / (5.4 * 3.4)).toBeLessThan(0.02);
  });
});
