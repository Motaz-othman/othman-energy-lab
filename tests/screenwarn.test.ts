// Screening limitation observations (2026-12-20): uneven supply / unit failures, recirculation near 10 %, indicative
// aisle pressure. Observations only: results, verdicts and thresholds are unchanged.
import { describe, it, expect } from 'vitest';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { unevenSupply } from '../src/lib/airflowsim/field';
import { hints, DP_INDICATIVE, type HallResults } from '../src/lib/airflowsim/metrics';

const model = (o: Partial<HallInput>) => buildModel({ ...DEFAULT_INPUT, ...o } as HallInput, 'quick');
const res = (o: Partial<HallResults>): HallResults => ({ maxInlet: 22, minInlet: 20, rciHi: 100, rciLo: 100, rti: 100, bypass: 0.05, recircAvg: 0.05, recircWorst: 0.05, verdict: 'pass', worst: null, ...o } as unknown as HallResults);
const base = (m: ReturnType<typeof model>, r: HallResults, extra: object = {}) => hints({ res: r, flow: m.flow, containment: 'hot', endDoors: true, farEndHot: false, cls: 'A1', tSup: 20, lowDP: [], minDP: 5, nRacks: 40, reach: 9, sides: 1, ...extra });
const ids = (h: ReturnType<typeof hints>) => h.map((x) => x.id);

describe('uneven supply and unit failures', () => {
  it('default hall (N+1, standby at one end) is not flagged; symmetric two fan walls are not flagged', () => {
    expect(unevenSupply(model({}))).toBe(false);
    expect(unevenSupply(model({ fanWalls: 2 }))).toBe(false);
  });
  it('two adjacent failed units and an off-centre load are uneven by position; any failed unit is flagged by name', () => {
    const s1 = model({ unitsOff: [0] });
    expect(unevenSupply(s1)).toBe(false);   // standby at the other end: centred like the default hall
    expect(ids(base(s1, res({}), { unitsOff: s1.units.filter((u) => u.failed).map((u) => u.name), unevenSupply: false }))).toContain('uneven');
    expect(unevenSupply(model({ unitsOff: [0, 1] }))).toBe(true);
    expect(unevenSupply(model({ qUnit: 12, rackKW: { 'R4-07': 30, 'R4-08': 30, 'R4-09': 30, 'R4-10': 30 } }))).toBe(true);
  });
  it('observation names the failed units and limits the local hotspot reliability', () => {
    const m = model({ unitsOff: [0, 1] });
    const h = base(m, res({}), { unitsOff: m.units.filter((u) => u.failed).map((u) => u.name), unevenSupply: true }).find((x) => x.id === 'uneven')!;
    expect(h.cat).toBe('model');
    expect(h.obs).toMatch(/Fan wall units FWU-1, FWU-2 off/);
    expect(h.risk).toMatch(/Local hotspot predictions have limited reliability/);
    expect(h.act).toMatch(/confirm rack-level actions .* with detailed CFD/);
    expect(ids(base(model({}), res({})))).not.toContain('uneven');
  });
});

describe('recirculation near the 10 % screening level', () => {
  const m = model({});
  it('flagged from 7 % up to, not including, 10 %', () => {
    expect(ids(base(m, res({ recircWorst: 0.069 })))).not.toContain('recnear');
    expect(ids(base(m, res({ recircWorst: 0.07 })))).toContain('recnear');
    expect(base(m, res({ recircWorst: 0.098 })).find((x) => x.id === 'recnear')!.obs).toMatch(/9\.8 %, close to the 10 % screening level/);
    expect(ids(base(m, res({ recircWorst: 0.10 })))).not.toContain('recnear');
  });
});

describe('aisle pressure is indicative wherever an observation relies on it', () => {
  it('negative differential observation and the fan-speed observation carry the caveat', () => {
    const m = model({});
    const reach = base(m, res({}), { lowDP: ['R1-01'], minDP: -1.2 }).find((x) => x.id === 'reach')!;
    expect(reach.risk).toContain(DP_INDICATIVE);
    const over = model({ qUnit: 12 });
    const fans = base(over, res({ rti: 95 }), { minDP: 3 }).find((x) => x.id === 'fans')!;
    expect(fans.act).toContain(DP_INDICATIVE);
    const fansOpen = hints({ res: res({ rti: 95 }), flow: over.flow, containment: 'none', endDoors: false, farEndHot: false, cls: 'A1', tSup: 20, lowDP: [], minDP: NaN, nRacks: 40 }).find((x) => x.id === 'fans')!;
    expect(fansOpen.act).not.toContain(DP_INDICATIVE);
  });
});
