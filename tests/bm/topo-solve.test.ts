import { describe, it, expect } from 'vitest';
import { solveRooms, type Solid, type Separator, type Label } from '../../src/lib/bm/topo/solve';
import type { P2 } from '../../src/lib/bm/types';

const box = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
// a 10 x 5 m plan (outside faces), 0.2 m walls, a cross wall at x = 5 with a 1 m gap at y = 2..3
const frame = (): Solid[] => [
  { id: 'S', ring: box(0, 0, 10, 0.2), kind: 'wall' }, { id: 'N', ring: box(0, 4.8, 10, 5), kind: 'wall' },
  { id: 'W', ring: box(0, 0, 0.2, 5), kind: 'wall' }, { id: 'E', ring: box(9.8, 0, 10, 5), kind: 'wall' },
  { id: 'X1', ring: box(4.9, 0.2, 5.1, 2), kind: 'wall' }, { id: 'X2', ring: box(4.9, 3, 5.1, 4.8), kind: 'wall' },
];
const gap = (kind: Separator['kind'], cost: number): Separator => ({ id: 'gap', ring: box(4.9, 2, 5.1, 3), kind, cost });
const lab = (id: string, at: P2, text = id): Label => ({ id, at, text, room: true });
const areas = (r: { area: number }[]) => r.map((x) => +x.area.toFixed(3)).sort((a, b) => a - b);

describe('topology room solver', () => {
  it('a door closes the gap: two rooms', () => {
    const s = solveRooms(frame(), [gap('door', -1)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])]);
    expect(areas(s.regions)).toEqual([4.7 * 4.6, 4.7 * 4.6].map((a) => +a.toFixed(3)));
    expect(s.decisions[0].active).toBe(true);
    expect(s.decisions[0].margin).toBeGreaterThan(0);
  });

  it('a doorless gap between two named rooms is closed (two names in one region cost more)', () => {
    const s = solveRooms(frame(), [gap('opening', 0.5)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])]);
    expect(s.regions.length).toBe(2);
    expect(s.decisions[0].active).toBe(true);
  });

  it('a doorless gap to an unnamed space without a door of its own stays open (an alcove of the named room)', () => {
    const s = solveRooms(frame(), [gap('opening', 0.5)], [lab('A', [2, 2.5])]);
    expect(s.regions.length).toBe(1);
    expect(+s.regions[0].area.toFixed(3)).toBe(+(9.6 * 4.6 - 0.2 * 3.6).toFixed(3));
    expect(s.regions[0].labels).toEqual(['A']);
  });

  it('the evidence for an open-plan link wins over the label preference when it is strong', () => {
    const s = solveRooms(frame(), [gap('opening', 3)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])]);
    expect(s.regions.length).toBe(1);
    expect(s.regions[0].labels.sort()).toEqual(['A', 'B']);
  });

  it('a label whose insertion point lies in a wall is placed by its text extent', () => {
    const t: Label = { id: 'A', at: [5, 4], text: 'A', room: true, box: box(5, 3.9, 6.2, 4.2) };
    const s = solveRooms(frame(), [gap('door', -1)], [t]);
    const withA = s.regions.find((r) => r.labels.includes('A'))!;
    expect(withA).toBeTruthy();
    expect(Math.min(...withA.rings[0][0].map((p) => p[0]))).toBeCloseTo(5.1, 6);
  });

  it('space outside the building is never a room', () => {
    const s = solveRooms(frame(), [gap('door', -1)], []);
    expect(s.regions.every((r) => r.area < 30)).toBe(true);
  });

  it('a free-standing column is a hole of its room', () => {
    const solids = [...frame(), { id: 'C', ring: box(2, 2, 2.4, 2.4), kind: 'column' as const }];
    const s = solveRooms(solids, [gap('door', -1)], [lab('A', [1, 1])]);
    const r = s.regions.find((x) => x.labels.includes('A'))!;
    expect(r.rings[0].length).toBe(2);
    expect(r.area).toBeCloseTo(4.7 * 4.6 - 0.16, 6);
  });

  it('two overlapping separators over one gap are one boundary when either is active', () => {
    const s = solveRooms(frame(), [gap('door', -1), { id: 'g2', ring: box(4.95, 2, 5.05, 3), kind: 'opening', cost: 0.5 }], [lab('A', [2, 2.5])]);
    expect(s.regions.length).toBe(2);
  });
});

describe('implied boundaries (second stage)', () => {
  it('two named rooms in one enclosure are divided along the continuation of a wall stub', () => {
    // 10 x 5 enclosure; a stub from the north wall at x = 5 stops 2 m short of the south wall
    const solids: Solid[] = [...frame().filter((s) => !s.id.startsWith('X')), { id: 'X', ring: box(4.9, 2, 5.1, 4.8), kind: 'wall' }];
    const s = solveRooms(solids, [], [lab('A', [2, 1]), lab('B', [8, 1])], { cuts: true });
    expect(s.regions.length).toBe(2);
    const r = s.regions.find((x) => x.labels.includes('A'))!;
    expect(r.cuts.length).toBe(1);
    // along either face of the stub
    expect(r.area).toBeGreaterThan(4.7 * 4.6 - 0.01); expect(r.area).toBeLessThan(4.7 * 4.6 + 0.2 * 1.8 + 0.01);
  });
  it('without a second identity no boundary is invented', () => {
    const solids: Solid[] = [...frame().filter((s) => !s.id.startsWith('X')), { id: 'X', ring: box(4.9, 2, 5.1, 4.8), kind: 'wall' }];
    const s = solveRooms(solids, [], [lab('A', [2, 1])], { cuts: true });
    expect(s.regions.length).toBe(1);
  });

  it('scales to a large floor: 900 rooms, every gap starting open, solved locally', () => {
    // a 30 x 30 grid of 4 m bays, each inner wall with a 1 m gap of weak evidence (+0.5, so open at the start):
    // every column starts as one region with 30 names, and the search must close every gap one flip at a time
    const n = 30, s = 4, solids: Solid[] = [], seps: Separator[] = [], labels: Label[] = [];
    for (let i = 0; i <= n; i++) solids.push({ id: 'V' + i, ring: box(i * s - 0.1, -0.1, i * s + 0.1, n * s + 0.1), kind: 'wall' });
    for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) {
      solids.push({ id: `H${i}_${j}a`, ring: box(i * s + 0.1, j * s - 0.1, i * s + 1.5, j * s + 0.1), kind: 'wall' });
      solids.push({ id: `H${i}_${j}b`, ring: box(i * s + 2.5, j * s - 0.1, i * s + s - 0.1, j * s + 0.1), kind: 'wall' });
      if (j === 0 || j === n) { solids.push({ id: `H${i}_${j}g`, ring: box(i * s + 1.5, j * s - 0.1, i * s + 2.5, j * s + 0.1), kind: 'wall' }); continue; }
      seps.push({ id: `G${i}_${j}`, ring: box(i * s + 1.5, j * s - 0.1, i * s + 2.5, j * s + 0.1), kind: 'opening', cost: 0.5 });
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) labels.push(lab(`R${i}.${j}`, [i * s + 2, j * s + 2]));
    const t = Date.now();
    const sol = solveRooms(solids, seps, labels);
    expect(Date.now() - t).toBeLessThan(20000);
    expect(sol.regions.length).toBe(n * n);
    expect(sol.regions.every((r) => r.labels.length === 1 && Math.abs(r.area - 3.8 * 3.8) < 1e-6)).toBe(true);
    expect(sol.decisions.every((d) => d.active && d.margin > 0)).toBe(true);
  });
});
