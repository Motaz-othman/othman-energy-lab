import { describe, it, expect } from 'vitest';
import { buildArrangement, regions, locate, faceRings, type InEdge, type EdgeKind } from '../../src/lib/bm/topo/arrangement';
import type { P2 } from '../../src/lib/bm/types';

const rect = (x0: number, y0: number, x1: number, y1: number, kind: EdgeKind = 'wall', src = 'r', optional = false): InEdge[] => {
  const p: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return p.map((a, i) => ({ a, b: p[(i + 1) % 4], kind, src: src + i, optional }));
};
const seg = (a: P2, b: P2, kind: EdgeKind = 'wall', optional = false, src = 's'): InEdge => ({ a, b, kind, src, optional });
const areas = (A: ReturnType<typeof buildArrangement>) => A.faces.filter((f) => f.bounded).map((f) => +f.area.toFixed(4)).sort((a, b) => a - b);

describe('planar arrangement', () => {
  it('one closed rectangle is one bounded face', () => {
    const A = buildArrangement(rect(0, 0, 10, 5));
    expect(areas(A)).toEqual([50]);
  });

  it('a partition from wall to wall splits the room (T-junctions are noded)', () => {
    const A = buildArrangement([...rect(0, 0, 10, 5), seg([4, 0], [4, 5])]);
    expect(areas(A)).toEqual([20, 30]);
  });

  it('crossing partitions are noded at their intersection', () => {
    const A = buildArrangement([...rect(0, 0, 10, 10), seg([0, 0], [10, 10]), seg([0, 10], [10, 0])]);
    expect(areas(A)).toEqual([25, 25, 25, 25]);
  });

  it('a partition that overshoots the outline is cut at the outline', () => {
    const A = buildArrangement([...rect(0, 0, 10, 5), seg([4, -1], [4, 6])]);
    expect(areas(A)).toEqual([20, 30]);
  });

  it('a dangling wall stub does not change the room', () => {
    const A = buildArrangement([...rect(0, 0, 10, 5), seg([4, 0], [4, 3])]);
    expect(areas(A)).toEqual([50]);
  });

  it('collinear overlapping duplicates merge into one edge carrying both sources', () => {
    const A = buildArrangement([...rect(0, 0, 10, 5), seg([2, 0], [8, 0], 'glazing', false, 'g')]);
    expect(areas(A)).toEqual([50]);
    const e = A.edges.find((E) => E.kinds.includes('glazing'))!;
    expect(e.kinds).toContain('wall');
    expect(e.srcs).toContain('g');
  });

  it('a free-standing block inside a room is a hole of the room and a face of its own', () => {
    const A = buildArrangement([...rect(0, 0, 10, 10), ...rect(4, 4, 6, 6, 'column', 'c')]);
    expect(areas(A)).toEqual([4, 96]);
    const room = A.faces.find((f) => f.bounded && Math.abs(f.area - 96) < 1e-6)!;
    expect(room.holes.length).toBe(1);
    expect(faceRings(A, room.id).length).toBe(2);
  });

  it('separate buildings stay separate; nothing joins the unbounded face', () => {
    const A = buildArrangement([...rect(0, 0, 5, 5), ...rect(20, 0, 25, 4)]);
    expect(areas(A)).toEqual([20, 25]);
    expect(A.faces[0].bounded).toBe(false);
    expect(A.faces[0].holes.length).toBe(2);
  });

  it('geometry touching within the grid tolerance is connected (snap rounding), never a stray component', () => {
    // a slightly slanted wall face (0.1 mm over 5 m) and a stub whose ends lie within a fraction of a grid cell of it, but
    // not on it: the stub must join the wall (one component), not float as an island
    const room: P2[] = [[0, 0], [10, 0], [10.0001, 5], [0, 5]];
    const A = buildArrangement([...room.map((p, i) => seg(p, room[(i + 1) % 4])), seg([10, 2], [12, 2]), seg([12, 2], [12, 4]), seg([12, 4], [10.00008, 4])]);
    expect(A.faces[0].holes.length).toBe(1);
    expect(A.faces.filter((f) => f.bounded).length).toBe(2);
  });

  it('locate finds the smallest face containing a point', () => {
    const A = buildArrangement([...rect(0, 0, 10, 10), ...rect(4, 4, 6, 6, 'column', 'c')]);
    expect(A.faces[locate(A, [5, 5])].area).toBeCloseTo(4, 6);
    expect(A.faces[locate(A, [1, 1])].area).toBeCloseTo(96, 6);
    expect(locate(A, [50, 50])).toBe(0);
  });

  it('inactive optional edges join faces into one region without re-noding', () => {
    const A = buildArrangement([...rect(0, 0, 10, 5), seg([4, 0], [4, 5], 'gap', true)]);
    const on = regions(A, { active: () => true }), off = regions(A, { active: () => false });
    expect(on.list.map((r) => +r.area.toFixed(4)).sort((a, b) => a - b)).toEqual([20, 30]);
    expect(off.list.map((r) => +r.area.toFixed(4))).toEqual([50]);
  });

  it('an optional edge that coincides with a mandatory one stays mandatory', () => {
    const A = buildArrangement([...rect(0, 0, 10, 5), seg([4, 0], [4, 5]), seg([4, 0], [4, 5], 'gap', true)]);
    expect(regions(A, { active: () => false }).list.length).toBe(2);
  });

  it('solid faces (wall bodies) are excluded from regions', () => {
    // a 0.2 m thick wall between two rooms, drawn as two faces
    const E = [...rect(0, 0, 10, 5), seg([4.9, 0], [4.9, 5]), seg([5.1, 0], [5.1, 5])];
    const A = buildArrangement(E);
    const solid = (f: number) => Math.abs(A.faces[f].area - 1) < 1e-6;
    expect(regions(A, { active: () => true }, solid).list.map((r) => +r.area.toFixed(4)).sort((a, b) => a - b)).toEqual([24.5, 24.5]);
  });

  it('is exact on large real-world coordinates (survey grid offsets)', () => {
    const X = 512345.678, Y = 2712345.123;
    const A = buildArrangement([...rect(X, Y, X + 7.3, Y + 4.1), seg([X + 3.05, Y], [X + 3.05, Y + 4.1])]);
    expect(areas(A)).toEqual([+(3.05 * 4.1).toFixed(4), +(4.25 * 4.1).toFixed(4)]);
  });

  it('scales near-linearly: a 60 x 60 grid of rooms (3,600 faces) builds quickly', () => {
    const E: InEdge[] = [];
    const n = 60, s = 4;
    for (let i = 0; i <= n; i++) { E.push(seg([i * s, 0], [i * s, n * s])); E.push(seg([0, i * s], [n * s, i * s])); }
    const t = Date.now(); const A = buildArrangement(E); const ms = Date.now() - t;
    expect(A.faces.filter((f) => f.bounded).length).toBe(n * n);
    expect(ms).toBeLessThan(5000);
  });
});
