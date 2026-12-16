import { describe, it, expect } from 'vitest';
import { makeField } from '../src/lib/airflowsim/field';
import { autoRange, colourOf, cssScale, levels, meshStats, scalarAt, streamlines } from '../src/lib/airflowsim/scalars';
import { buildModel, DEFAULT_INPUT } from '../src/lib/airflowsim/ffdmodel';

// 4 × 1 × 1 cells along x, 1 m each; arrays include the ghost layer
const nx = 4, ny = 1, nz = 1, IM = nx + 2, IJ = IM * (ny + 2), N = IJ * (nz + 2);
const IX = (i: number, j: number, k: number) => i + IM * j + IJ * k;
const grid = { nx, ny, nz, fx: [0, 1, 2, 3, 4], fy: [0, 1], fz: [0, 1] };
const arr = () => new Float64Array(N);
const m = { flow: { rho: 1.2 }, input: { tSup: 20, dT: 10 } } as any;

describe('scalars', () => {
  const T = arr(), P = arr(), U = arr(), flags = arr().fill(-1);
  for (let i = 1; i <= 4; i++) { T[IX(i, 1, 1)] = 20 + 2.5 * i; P[IX(i, 1, 1)] = i; }
  for (let i = 0; i <= 4; i++) U[IX(i, 1, 1)] = 1;   // uniform 1 m/s along x
  const f = makeField(grid, { T, U, V: arr(), W: arr(), flags, P });

  it('temperature, speed, gauge pressure and rise index at a point', () => {
    expect(scalarAt('T', f, m)(1.5, 0.5, 0.5)).toBeCloseTo(25, 9);
    expect(scalarAt('U', f, m)(2, 0.5, 0.5)).toBeCloseTo(1, 9);
    expect(scalarAt('p', f, m)(2.5, 0.5, 0.5)).toBeCloseTo(1.2 * (3 - 2.5), 9);   // mean P = 2.5
    expect(scalarAt('RI', f, m)(1.5, 0.5, 0.5)).toBeCloseTo(50, 9);
  });
  it('ranges: fixed scales for T and RI, data range for p and U', () => {
    expect(autoRange('T', f, m)).toEqual([18, 38]);
    expect(autoRange('RI', f, m)).toEqual([0, 100]);
    const [lo, hi] = autoRange('p', f, m);
    expect(lo).toBeLessThanOrEqual(-1.8); expect(hi).toBeGreaterThanOrEqual(1.8);
    expect(autoRange('U', f, m)[0]).toBe(0);
  });
  it('banded colours step, smooth colours do not', () => {
    expect(colourOf(0.04, 0, 1, 10)).toEqual(colourOf(0, 0, 1, 10));
    expect(colourOf(0.04, 0, 1, 0)).not.toEqual(colourOf(0, 0, 1, 0));
    expect(levels(0, 10, 10)).toHaveLength(9);
    expect(levels(18, 38, 0)).toContain(20);
    expect(cssScale(10)).toContain('linear-gradient');
  });
  it('streamlines follow the flow from the running units and stop at the hall boundary', () => {
    const lines = streamlines(f, { units: [{ running: true, side: 0, box: { x0: 0, x1: 0, y0: 0.2, y1: 0.8, z0: 0.2, z1: 0.8 } } as any], Lx: 4, Ly: 1, Lz: 1 }, { perUnit: 4 });
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) { expect(l.pts[l.pts.length - 1][0]).toBeGreaterThan(3.5); expect(Math.abs(l.pts[l.pts.length - 1][1] - l.pts[0][1])).toBeLessThan(1e-9); }
  });
  it('mesh statistics of the default hall', () => {
    const q = meshStats(buildModel(DEFAULT_INPUT, 'quick'));
    expect(q.min).toBeGreaterThan(0); expect(q.max).toBeLessThanOrEqual(0.61);
    expect(q.aspect).toBeGreaterThanOrEqual(1); expect(q.aspect).toBeLessThan(10);
    expect(q.rackFace).toBeGreaterThanOrEqual(4); expect(q.aisle).toBeGreaterThanOrEqual(2);
  });
});
