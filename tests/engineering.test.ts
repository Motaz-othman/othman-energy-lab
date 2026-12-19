// Engineering assessment (Phase 1): the false PASS paths found in the Phase 0 audit must not return PASS.
// Synthetic results (no solver run): a converged, well-balanced default hall, changed one item at a time.
import { describe, it, expect } from 'vitest';
import { engineeringAssessment, rackGroups, worstStatus, marginsOf, simInput, DEFAULT_MARGINS, MARGIN_KEYS, type EngKey, ENCLOSED_DP } from '../src/lib/airflowsim/engineering';
import { DEFAULT_INPUT, checkInput, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { projectJson, readProject } from '../src/lib/airflowsim/exports';
const ENG = { airflowMargin: DEFAULT_MARGINS.airflow };

const ids = Array.from({ length: 4 }, (_, r) => Array.from({ length: 10 }, (_, p) => `R${r + 1}-${String(p + 1).padStart(2, '0')}`)).flat();
const groups = (ok: boolean) => ({ ok, items: [{ name: 'x', value: 0, limit: 1, ok }] });

function setup(o: { inp?: Partial<HallInput>; tIn?: (id: string) => number; ar?: number; running?: number; standby?: number; failed?: string[];
  converged?: boolean; heat?: number; dP?: number; recircWorst?: number; bypass?: number; heatKW?: number; timeStep?: Record<string, unknown> } = {}) {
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
    ...(o.timeStep ? { timeStep: o.timeStep } : {}),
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
  it('baseline without a unit capacity: every assessed item PASS, capacity NOT ASSESSED, overall CHECK (not PASS)', () => {
    const a = setup();
    expect(st(a, 'thermal')).toBe('pass'); expect(st(a, 'airflow')).toBe('pass'); expect(st(a, 'numerical')).toBe('pass');
    expect(st(a, 'capacity')).toBe('na'); expect(st(a, 'failure')).toBe('na');
    expect(a.overall).toBe('check');
  });
  it('with an adequate unit capacity the same hall is PASS overall', () => {
    const a = setup({ inp: { capKW: 200 } });
    expect(st(a, 'capacity')).toBe('pass'); expect(a.overall).toBe('pass');
  });
  it('missing capacity does not lift FAIL or INCONCLUSIVE', () => {
    expect(setup({ ar: 0.9 }).overall).toBe('fail');
    expect(setup({ converged: false }).overall).toBe('inconclusive');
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
  it('enclosed hot aisles: |aisle Δp| above the provisional threshold: distribution CHECK, airflow INCONCLUSIVE, never PASS', () => {
    const encl = { leakage: 'sealed', endDoors: true, rackGaps: 'pressure', containment: 'hot', capKW: 200 } as never;
    const hi = setup({ inp: encl, dP: ENCLOSED_DP + 5 });
    const d = hi.items.find((x) => x.key === 'distribution')!, a = hi.items.find((x) => x.key === 'airflow')!;
    expect(d.status).toBe('check'); expect(d.deficiency).toMatch(/Aisle differential pressure reaches 30.0 Pa/);
    expect(d.uncertainty).toMatch(/not the fan wall external static pressure/);
    expect(a.status).toBe('inconclusive'); expect(a.deficiency).toMatch(/feasibility not established/); expect(a.uncertainty).toMatch(/not the fan wall external static pressure/);
    expect(hi.overall).toBe('inconclusive');
    // shortfall direction: large negative Δp also questions the imposed airflow
    const neg = setup({ inp: encl, dP: -(ENCLOSED_DP + 5) });
    expect(neg.items.find((x) => x.key === 'airflow')!.status).toBe('inconclusive'); expect(neg.overall).not.toBe('pass');
    // an airflow FAIL stays FAIL
    expect(setup({ inp: encl, dP: ENCLOSED_DP + 5, ar: 0.9 }).items.find((x) => x.key === 'airflow')!.status).toBe('fail');
    // below the threshold: unchanged, PASS possible
    const lo = setup({ inp: encl, dP: 8 });
    expect(lo.items.find((x) => x.key === 'distribution')!.status).toBe('pass'); expect(lo.items.find((x) => x.key === 'distribution')!.finding).toMatch(/largest \|Δp\| 8.0 Pa/);
    expect(lo.items.find((x) => x.key === 'airflow')!.status).toBe('pass'); expect(lo.overall).toBe('pass');
    // ... but below the threshold is not presented as a fan check
    expect(lo.items.find((x) => x.key === 'airflow')!.finding).toMatch(/8\.0 Pa, below the provisional 25 Pa threshold \(not a fan check: fan delivery against it is not confirmed\)/);
    // not enclosed: no threshold
    const open = setup({ dP: ENCLOSED_DP + 5 });
    expect(open.items.find((x) => x.key === 'airflow')!.finding).not.toMatch(/threshold/);
    expect(open.items.find((x) => x.key === 'distribution')!.status).toBe('pass'); expect(open.items.find((x) => x.key === 'airflow')!.status).toBe('pass');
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

describe('screening margins: defaults, boundaries and inputs', () => {
  const lim = 27, cap = { capKW: 200 };
  it('defaults are the agreed preliminary policies', () => {
    expect(DEFAULT_MARGINS).toEqual({ thermal: 2, airflow: 0.05, capacity: 0.1, recirc: 0.1, bypass: 0.2 });
    expect(marginsOf({})).toEqual(DEFAULT_MARGINS);
  });
  it('thermal: 2 K margin boundary (inside the margin CHECK, at or beyond PASS)', () => {
    expect(st(setup({ inp: cap, tIn: () => lim - 2.01 }), 'thermal')).toBe('pass');
    expect(st(setup({ inp: cap, tIn: () => lim - 2 }), 'thermal')).toBe('pass');
    expect(st(setup({ inp: cap, tIn: () => lim - 1.99 }), 'thermal')).toBe('check');
    expect(st(setup({ inp: cap, tIn: () => lim }), 'thermal')).toBe('check');
    expect(st(setup({ inp: cap, tIn: () => lim + 0.01 }), 'thermal')).toBe('check');       // above recommended, within allowable
    expect(st(setup({ inp: cap, tIn: () => 32.01 }), 'thermal')).toBe('fail');
    expect(st(setup({ inp: cap, tIn: () => 32 }), 'thermal')).toBe('check');
  });
  it('thermal: low side boundary (recommended minimum 18 C + margin, allowable 15 C)', () => {
    expect(st(setup({ inp: cap, tIn: () => 20 }), 'thermal')).toBe('pass');
    expect(st(setup({ inp: cap, tIn: () => 19.99 }), 'thermal')).toBe('check');
    expect(st(setup({ inp: cap, tIn: () => 17.99 }), 'thermal')).toBe('check');
    expect(st(setup({ inp: cap, tIn: () => 14.99 }), 'thermal')).toBe('fail');
  });
  it('airflow: ratio 1.00 is CHECK (no margin), 0.999 FAIL, 1.05 PASS', () => {
    expect(st(setup({ ar: 0.999 }), 'airflow')).toBe('fail');
    expect(st(setup({ ar: 1.0 }), 'airflow')).toBe('check');
    expect(st(setup({ ar: 1.049 }), 'airflow')).toBe('check');
    expect(st(setup({ ar: 1.05 }), 'airflow')).toBe('pass');
  });
  it('capacity: 100 % CHECK, above 100 % FAIL, 90 % PASS (3 running units)', () => {
    expect(st(setup({ inp: { capKW: 400 / 3 } }), 'capacity')).toBe('check');
    expect(st(setup({ inp: { capKW: 400 / 3 - 0.1 } }), 'capacity')).toBe('fail');
    expect(st(setup({ inp: { capKW: 400 / 2.7 } }), 'capacity')).toBe('pass');      // load = 90 % of capacity
    expect(st(setup({ inp: { capKW: 400 / 2.71 } }), 'capacity')).toBe('check');    // just above 90 %
  });
  it('recirculation and bypass: CHECK above the threshold, never FAIL on their own', () => {
    expect(st(setup({ recircWorst: 0.1 }), 'recirculation')).toBe('pass');
    expect(st(setup({ recircWorst: 0.1001 }), 'recirculation')).toBe('check');
    expect(st(setup({ recircWorst: 0.9 }), 'recirculation')).toBe('check');
    expect(st(setup({ bypass: 0.2 }), 'recirculation')).toBe('pass');
    expect(st(setup({ bypass: 0.2001 }), 'recirculation')).toBe('check');
    expect(st(setup({ bypass: 0.9 }), 'recirculation')).toBe('check');
  });
  it('margins set in the inputs change the assessment', () => {
    const a = setup({ inp: { ...cap, engThermalK: 0.5 }, tIn: () => 26.4 });
    expect(st(a, 'thermal')).toBe('pass'); expect(a.margins.thermal).toBe(0.5);
    expect(st(setup({ inp: { engAirflowPct: 10 }, ar: 1.08 }), 'airflow')).toBe('check');
    expect(st(setup({ inp: { capKW: 160, engCapacityPct: 20 } }), 'capacity')).toBe('check');   // 83 % > 80 %
    expect(st(setup({ inp: { engRecircPct: 30 }, recircWorst: 0.25 }), 'recirculation')).toBe('pass');
    expect(st(setup({ inp: { engBypassPct: 5 }, bypass: 0.08 }), 'recirculation')).toBe('check');
  });
  it('out-of-range margins: input check errors; assessment falls back to the default', () => {
    expect(checkInput({ ...DEFAULT_INPUT, engThermalK: 11 })).toContain('Thermal margin: 0 to 10 K.');
    expect(checkInput({ ...DEFAULT_INPUT, engAirflowPct: -1 })).toContain('Airflow margin: 0 to 50 %.');
    expect(checkInput({ ...DEFAULT_INPUT, engBypassPct: 101 })).toContain('Bypass threshold: 0 to 100 %.');
    expect(marginsOf({ engThermalK: 11 }).thermal).toBe(2);
  });
  it('margins are not simulation inputs, and they round-trip through the project file', () => {
    const inp = { ...DEFAULT_INPUT, engThermalK: 1.5, engAirflowPct: 8, engCapacityPct: 15, engRecircPct: 12, engBypassPct: 25 };
    expect(simInput(inp)).toEqual(DEFAULT_INPUT);
    const back = readProject(projectJson(inp, 'quick')).input;
    for (const k of MARGIN_KEYS) expect(back[k]).toBe(inp[k]);
    expect(MARGIN_KEYS.some((k) => k in readProject(projectJson(DEFAULT_INPUT, 'quick')).input)).toBe(false);   // older files: defaults
  });
});

describe('automatic time step: time-step error estimate in numerical reliability', () => {
  const ts = (errServer: number, switched = true) => ({ dt0: 1, dt: 0.2, pct: 90, c0: 5, c0max: 7.6, c: 1, cmax: 1.5, switched, errServer, errDp: -0.9, stage1: { steps: 250, time: 250, serverMax: 20.6, dpMin: -0.6 } });
  it('error within the thermal margin: PASS, estimate reported', () => {
    const a = setup({ timeStep: ts(0.25) }), n = a.items.find((x) => x.key === 'numerical')!;
    expect(n.status).toBe('pass'); expect(n.finding).toMatch(/time-step error 0.25 K/); expect(n.uncertainty).toMatch(/1 s and 0.2 s/);
  });
  it('error larger than the thermal margin: CHECK (never PASS)', () => {
    expect(st(setup({ timeStep: ts(2.5) }), 'numerical')).toBe('check');
    expect(st(setup({ timeStep: ts(-2.5) }), 'numerical')).toBe('check');
    expect(st(setup({ timeStep: ts(1.5), inp: { engThermalK: 1 } }), 'numerical')).toBe('check');
    expect(setup({ timeStep: ts(2.5) }).overall).not.toBe('pass');
  });
  it('boundary: error equal to the margin is still PASS', () => {
    expect(st(setup({ timeStep: ts(2.0) }), 'numerical')).toBe('pass');
  });
  it('no switch or no estimate: no change; not converged stays INCONCLUSIVE', () => {
    expect(setup({ timeStep: ts(NaN) }).items.find((x) => x.key === 'numerical')!.finding).toBe('Converged; balances within 2 %');
    expect(setup({ timeStep: ts(5, false) }).items.find((x) => x.key === 'numerical')!.status).toBe('pass');
    expect(st(setup({ timeStep: ts(5), converged: false }), 'numerical')).toBe('inconclusive');
  });
});

describe('refinement probe in numerical reliability', () => {
  const pb = (o: Record<string, unknown>) => ({ dt: 0.2, air: 30, trigger: 0.2, time: 30, ms: 1000, dServer: 0.05, dRack: 0.03, localServer: 0.08, localRack: 0.04, zones: 0, refined: false, complete: true, ...o });
  const ts = (probe: Record<string, unknown>, switched = false, errServer = NaN) => ({ dt0: 1, dt: switched ? 0.2 : 1, pct: 90, c0: 5, c0max: 7.6, c: 5, cmax: 7.6, switched, errServer, errDp: NaN, stage1: { steps: 250, time: 250, serverMax: 20.6, dpMin: -0.6 }, probe });
  const num = (a: ReturnType<typeof setup>) => a.items.find((x) => x.key === 'numerical')!;
  it('below the trigger: PASS, screening result kept and reported as a sensitivity check', () => {
    const n = num(setup({ timeStep: ts(pb({})) }));
    expect(n.status).toBe('pass'); expect(n.finding).toMatch(/time-step check 0.08 K/); expect(n.uncertainty).toMatch(/screening result kept.*not an error bound/);
  });
  it('refined and complete: PASS with the refined estimate', () => {
    const n = num(setup({ timeStep: ts(pb({ dServer: 0.7, refined: true }), true, 0.25) }));
    expect(n.status).toBe('pass'); expect(n.finding).toMatch(/refined at 0.2 s; time-step error 0.25 K/); expect(n.uncertainty).toMatch(/refined result reported/);
  });
  it('refinement not completed (first 30 s or later): CHECK, never PASS', () => {
    const a = setup({ timeStep: ts(pb({ dServer: 0.7, refined: true, complete: false })) });
    expect(num(a).status).toBe('check'); expect(num(a).deficiency).toMatch(/not completed/); expect(a.overall).not.toBe('pass');
    expect(num(a).uncertainty).toMatch(/refinement not completed, screening result reported/); expect(num(a).uncertainty).not.toMatch(/refined result reported/);
    const b = setup({ timeStep: ts(pb({ dServer: NaN, dRack: NaN, complete: false })) });
    expect(num(b).status).toBe('check'); expect(num(b).finding).toMatch(/time-step refinement not completed/);
  });
  it('not converged stays INCONCLUSIVE whatever the probe', () => {
    expect(num(setup({ timeStep: ts(pb({})), converged: false })).status).toBe('inconclusive');
  });
});
