import { describe, it, expect } from 'vitest';
import { colour, locate, makeField, sampleT, sampleVel, returnTemp, farEndHot } from '../src/lib/airflowcheck/field';

// 2 × 1 × 1 cells, faces 0–1–2 (x), 0–1 (y), 0–1 (z); arrays include the ghost layer: 4 × 3 × 3
const nx = 2, ny = 1, nz = 1, IM = nx + 2, IJ = IM * (ny + 2), N = IJ * (nz + 2);
const IX = (i: number, j: number, k: number) => i + IM * j + IJ * k;
const grid = { nx, ny, nz, fx: [0, 1, 2], fy: [0, 1], fz: [0, 1] };
const arr = () => new Float64Array(N);

describe('field', () => {
  it('colour scale: blue at 18 °C, red at 38 °C, clamped outside', () => {
    expect(colour(18)).toEqual([32, 84, 168]);
    expect(colour(38)).toEqual([196, 36, 36]);
    expect(colour(10)).toEqual(colour(18));
    expect(colour(28)).toEqual([64, 168, 72]);
  });
  it('locate clamps to the cell centres', () => {
    const c = new Float64Array([0, 0.5, 1.5, 0]);
    expect(locate(c, 2, 0.2)).toEqual([1, 1, 0]);
    expect(locate(c, 2, 1.0)).toEqual([1, 2, 0.5]);
    expect(locate(c, 2, 1.9)).toEqual([2, 2, 0]);
  });
  it('interpolates linearly and skips solid cells', () => {
    const T = arr(), flags = arr().fill(-1);
    T[IX(1, 1, 1)] = 20; T[IX(2, 1, 1)] = 30;
    const f = makeField(grid, { T, U: arr(), V: arr(), W: arr(), flags });
    expect(sampleT(f, 1.0, 0.5, 0.5)).toBeCloseTo(25, 9);
    expect(sampleT(f, 0.75, 0.5, 0.5)).toBeCloseTo(22.5, 9);
    flags[IX(2, 1, 1)] = 1;                 // solid: its value is ignored
    expect(sampleT(f, 1.0, 0.5, 0.5)).toBeCloseTo(20, 9);
    flags[IX(1, 1, 1)] = 1;
    expect(sampleT(f, 1.0, 0.5, 0.5)).toBeNaN();
  });
  it('velocity: centre average of the face values, interpolated', () => {
    const U = arr(), flags = arr().fill(-1);
    // east faces: cell 1 has faces 0 (idx-1) and 1; cell 2 faces 1 and 2
    U[IX(0, 1, 1)] = 0; U[IX(1, 1, 1)] = 2; U[IX(2, 1, 1)] = 4;
    const f = makeField(grid, { T: arr(), U, V: arr(), W: arr(), flags });
    expect(sampleVel(f, 0.5, 0.5, 0.5)![0]).toBeCloseTo(1, 9);   // cell 1 centre: (0 + 2) / 2
    expect(sampleVel(f, 1.0, 0.5, 0.5)![0]).toBeCloseTo(2, 9);   // halfway between 1 and 3
    flags[IX(1, 1, 1)] = 1; flags[IX(2, 1, 1)] = 1;
    expect(sampleVel(f, 1.0, 0.5, 0.5)).toBeNull();
  });
  it('return temperature is flow-weighted over outflowing faces', () => {
    const T = arr(), W = arr();
    T[IX(1, 1, 1)] = 30; T[IX(2, 1, 1)] = 40;
    W[IX(1, 1, 1)] = 1; W[IX(2, 1, 1)] = 3;
    const ports = [{ kind: 'return' as const, faces: [
      { idx: IX(1, 1, 1), comp: 'W' as const, sign: 1 as const, area: 1, cell: IX(1, 1, 1) },
      { idx: IX(2, 1, 1), comp: 'W' as const, sign: 1 as const, area: 1, cell: IX(2, 1, 1) },
    ] }];
    // (1·30 + 3·40) / 4 = 37.5
    expect(returnTemp({ ports } as any, { T, U: arr(), V: arr(), W })).toBeCloseTo(37.5, 9);
  });
  it('far-end hot: far racks more than 1 K above the rest', () => {
    const box = (x: number) => ({ x0: x, x1: x + 0.6, y0: 0, y1: 1, z0: 0, z1: 2 });
    const m = { Lx: 10, racks: [box(1), box(2), box(8), box(9)].map(b => ({ box: b })) } as any;
    expect(farEndHot(m, [20, 20, 22, 23])).toBe(true);
    expect(farEndHot(m, [20, 20, 20.5, 20.5])).toBe(false);
  });
});
