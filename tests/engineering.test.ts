// Engineering assessment (Phase 1): the false PASS paths found in the Phase 0 audit must not return PASS.
// Synthetic results (no solver run): a converged, well-balanced default hall, changed one item at a time.
import { describe, it, expect } from 'vitest';
import { engineeringAssessment, rackGroups, worstStatus, ENG, type EngKey } from '../src/lib/airflowsim/engineering';
import { DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';

const ids = Array.from({ length: 4 }, (_, r) => Array.from({ length: 10 }, (_, p) => `R${r + 1}-${String(p + 1).padStart(2, '0')}`)).flat();
const groups = (ok: boolean) => ({ ok, items: [{ name: 'x', value: 0, limit: 1, ok }] });

function setup(o: { inp?: Partial<HallInput>; tIn?: (id: string) => number; ar?: number; running?: number; standby?: number; failed?: string[];
  converged?: boolean; heat?: number; dP?: number; recircWorst?: number; bypass?: number; heatKW?: number } = {}) {
  const inp = { ...DEFAULT_INPUT, ...o.inp } as HallInput;
  const t = o.tIn ?? (() => 20.6);
  const racks = ids.map((id, n) => ({ id, row: Math.floor(n / 10), pos: n % 10, tIn: t(id) }));
  const units = ['FWU-1', 'FWU-2', 'FWU-3', 'FWU-4'].map((name) => ({ name, running: true, failed: (o.failed ?? []).includes(name) }));
  const ar = o.ar ?? 1.085;
  const m = {
    input: inp, flow: { ar, qSup: 27.8 * ar, qReq: 27.8, qRack: 0.7, rho: 1.19 }, heatKW: o.heatKW ?? 400, running: o.running ?? 3, standby: o.standby ?? 1,
    units, qEach: 10, capped: false, aisleCells: { cold: 4, hot: 4 }, racks: racks.map((k) => ({ id: k.id })),
  };
  const conv = o.converged ?? true;
  const r = {
    converged: conv,
    assessment: { thermal: groups(conv), pressure: groups(true), momentum: groups(true), conservation: groups(true) },
    history: [{ heat: o.heat ?? 1, imbalance: 0.001 }],
  };
  const dp = o.dP ?? 1.5;
  const s = {
    racks, servers: racks.map((k) => ({ rack: k.id, n: 1, tIn: k.tIn })), dP: racks.map(() => dp), lowDP: dp <= 0 ? ids.slice(0, 5) : [],
    res: { maxInlet: Math.max(...racks.map((k) => k.tIn)), recircWorst: o.recircWorst ?? 0.05, bypass: o.bypass ?? 0.08 }, farEndHot: false,
  };
  return engineeringAssessment(m as never, r as never, s as never);
}
const st = (a: ReturnType<typeof setup>, k: EngKey) => a.items.find((x) => x.key === k)!.status;

describe('engineering assessment: false PASS prevention', () => {
  it('baseline: converged, ample margins -> PASS on every assessed item, capacity and failure not assessed', () => {
    const a = setup();
    expect(st(a, 'thermal')).toBe('pass'); expect(st(a, 'airflow')).toBe('pass'); expect(st(a, 'numerical')).toBe('pass');
    expect(st(a, 'capacity')).toBe('na'); expect(st(a, 'failure')).toBe('na');
    expect(a.overall).toBe('pass');
  });
  it('capacity below the load FAILS even with acceptable temperatures (audit C1)', () => {
    const a = setup({ inp: { capKW: 100 } });   // 3 x 100 = 300 kW < 400 kW
    expect(st(a, 'thermal')).toBe('pass');
    expect(st(a, 'capacity')).toBe('fail'); expect(a.overall).toBe('fail');
  });
  it('capacity within the margin is CHECK, ample capacity PASS', () => {
    expect(st(setup({ inp: { capKW: 140 } }), 'capacity')).toBe('check');   // 400 / 420 = 95 %
    expect(st(setup({ inp: { capKW: 160 } }), 'capacity')).toBe('pass');    // 400 / 480 = 83 %
  });
  it('running supply below demand FAILS even with a standby unit and acceptable temperatures (audit A1)', () => {
    const a = setup({ ar: 0.923, standby: 1, tIn: () => 24 });
    expect(st(a, 'airflow')).toBe('fail'); expect(a.overall).toBe('fail');
    expect(a.items.find((x) => x.key === 'airflow')!.action).toMatch(/standby/);
  });
  it('airflow within the margin is CHECK', () => { expect(st(setup({ ar: 1 + ENG.airflowMargin / 2 }), 'airflow')).toBe('check'); });
  it('inlets below the allowable minimum FAIL (audit T3)', () => {
    const a = setup({ inp: { tSup: 14 }, tIn: () => 14.6 });
    expect(st(a, 'thermal')).toBe('fail'); expect(a.items.find((x) => x.key === 'thermal')!.finding).toMatch(/below allowable/);
  });
  it('peak inlet within the engineering margin of the recommended limit is CHECK, not PASS (audit T0)', () => {
    const a = setup({ tIn: (id) => (id === 'R3-10' ? 26.4 : 25.9) });
    expect(st(a, 'thermal')).toBe('check'); expect(a.items.find((x) => x.key === 'thermal')!.location).toMatch(/row 3/);
  });
  it('a run that has not converged cannot PASS: thermal and overall INCONCLUSIVE (audit N1)', () => {
    const a = setup({ converged: false });
    expect(st(a, 'thermal')).toBe('inconclusive'); expect(st(a, 'numerical')).toBe('inconclusive'); expect(a.overall).toBe('inconclusive');
    expect(a.items.some((x) => x.status === 'pass' && ['thermal', 'distribution', 'recirculation'].includes(x.key))).toBe(false);
  });
  it('energy balance outside 2 % is not reliable', () => { expect(setup({ heat: 0.95 }).overall).toBe('inconclusive'); });
  it('not converged with a gross exceedance is still FAIL (audit L1)', () => {
    const a = setup({ converged: false, tIn: (id) => (id.startsWith('R4') ? 36 : 22) });
    expect(st(a, 'thermal')).toBe('fail'); expect(a.overall).toBe('fail');
  });
  it('not converged with a marginal exceedance is INCONCLUSIVE', () => {
    expect(st(setup({ converged: false, tIn: (id) => (id === 'R1-01' ? 32.4 : 22) }), 'thermal')).toBe('inconclusive');
  });
  it('negative cold-to-hot pressure difference is CHECK with location and uncertainty', () => {
    const a = setup({ dP: -0.6 }), d = a.items.find((x) => x.key === 'distribution')!;
    expect(d.status).toBe('check'); expect(d.location).toMatch(/row 1/); expect(d.uncertainty).toMatch(/time step/);
  });
  it('significant recirculation or bypass is CHECK', () => {
    expect(st(setup({ recircWorst: 0.3 }), 'recirculation')).toBe('check');
    expect(st(setup({ bypass: 0.3 }), 'recirculation')).toBe('check');
  });
  it('failure scenario: FAIL when airflow fails after the failure; CHECK when redundancy is used up', () => {
    expect(st(setup({ failed: ['FWU-1', 'FWU-2'], running: 2, standby: 0, ar: 0.72 }), 'failure')).toBe('fail');
    expect(st(setup({ failed: ['FWU-2'], running: 3, standby: 0 }), 'failure')).toBe('check');
  });
  it('helpers: worst status and rack grouping', () => {
    expect(worstStatus(['pass', 'check', 'na'])).toBe('check'); expect(worstStatus(['check', 'inconclusive'])).toBe('inconclusive'); expect(worstStatus(['inconclusive', 'fail'])).toBe('fail');
    expect(rackGroups(['R3-08', 'R3-09', 'R3-10', 'R2-10'])).toBe('row 3: 3 racks, R3-08 to R3-10; row 2: R2-10');
  });
});
