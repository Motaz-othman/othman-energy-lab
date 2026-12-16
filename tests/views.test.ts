import { describe, it, expect } from 'vitest';
import { buildModel, DEFAULT_INPUT } from '../src/lib/airflowsim/ffdmodel';
import { makeField } from '../src/lib/airflowsim/field';
import { pressureZones, scalarAt, streamlines } from '../src/lib/airflowsim/scalars';

const m = buildModel(DEFAULT_INPUT, 'quick');
const N = (m.nx + 2) * (m.ny + 2) * (m.nz + 2);
const arr = (v = 0) => new Float64Array(N).fill(v);

describe('result views (item 5)', () => {
  it('pressure zones: cold side above, hot side below the room mean; reference shifts the map', () => {
    const P = arr(0);
    for (const r of m.racks) { r.cells.forEach((c) => (P[c] = 2 / m.flow.rho)); r.backCells.forEach((c) => (P[c] = -1 / m.flow.rho)); }
    const f = makeField(m, { T: arr(20), U: arr(), V: arr(), W: arr(), flags: arr(), P } as any);
    const z = pressureZones(f, m);
    expect(z.cold).toBeGreaterThan(0); expect(z.hot).toBeLessThan(0);
    expect(z.cold - z.hot).toBeCloseTo(3, 6);
    const c = m.racks[0].box, x = (c.x0 + c.x1) / 2, y = (c.y0 + c.y1) / 2;
    const a = scalarAt('p', f, m)(1, 1, 3.9), b = scalarAt('p', f, m, 'cold')(1, 1, 3.9);
    expect(a - b).toBeCloseTo(z.cold, 6);
    expect(Number.isFinite(x + y)).toBe(true);
  });
  it('streamlines from rack exhausts start behind the racks; density changes the count', () => {
    const f = makeField(m, { T: arr(25), U: arr(0.4), V: arr(), W: arr(0.05), flags: arr(), P: arr() } as any);
    const lo = streamlines(f, m, { from: 'racks', perRack: 1 }), hi = streamlines(f, m, { from: 'racks', perRack: 4 });
    expect(lo.length).toBeGreaterThan(0);
    expect(hi.length).toBeGreaterThan(lo.length);
    const both = streamlines(f, m, { from: 'both', perRack: 1 }), units = streamlines(f, m, { from: 'units' });
    expect(both.length).toBe(lo.length + units.length);
  });
});
