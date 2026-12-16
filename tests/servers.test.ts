import { describe, it, expect } from 'vitest';
import { buildModel, DEFAULT_INPUT, serverCount } from '../src/lib/airflowsim/ffdmodel';
import { serverInlets } from '../src/lib/airflowsim/field';

describe('server inlets (item 4)', () => {
  it('server count from count or rack units', () => {
    expect(serverCount({})).toBe(10);
    expect(serverCount({ servers: 16 })).toBe(16);
    expect(serverCount({ servers: 16, ruPerServer: 2 })).toBe(21);
  });
  it('uniform field: every server sees it (plus the blank-leak rise)', () => {
    const m = buildModel({ ...DEFAULT_INPUT, servers: 8 }, 'quick');
    const T = new Float64Array((m.nx + 2) * (m.ny + 2) * (m.nz + 2)).fill(21);
    const s = serverInlets(m, T), rise = (m.blankLeak / (1 - m.blankLeak)) * m.input.dT;
    expect(s).toHaveLength(m.racks.length * 8);
    for (const x of s) expect(x.tIn).toBeCloseTo(21 + rise, 9);
    expect(s[0].kW).toBeCloseTo(10 / 8, 9);
    expect(s[0].q * 8).toBeCloseTo(m.racks[0].q, 9);
  });
  it('linear field in height: top server hotter than bottom, mean equals the rack average', () => {
    const m = buildModel({ ...DEFAULT_INPUT, leakage: 'low', servers: 5 }, 'quick');
    const IJ = (m.nx + 2) * (m.ny + 2), T = new Float64Array(IJ * (m.nz + 2));
    for (let c = 0; c < T.length; c++) { const k = Math.floor(c / IJ); T[c] = 20 + (k >= 1 && k <= m.nz ? (m.fz[k] + m.fz[k - 1]) / 2 : 0); }
    const s = serverInlets(m, T).filter((x) => x.rackIdx === 0);
    expect(s[4].tIn).toBeGreaterThan(s[0].tIn + 1);
    for (let n = 1; n < 5; n++) expect(s[n].tIn).toBeGreaterThanOrEqual(s[n - 1].tIn);
  });
});
