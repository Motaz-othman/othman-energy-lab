import { describe, it, expect } from 'vitest';
import { buildModel, checkInput, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { readProject } from '../src/lib/airflowsim/exports';

const base: HallInput = { ...DEFAULT_INPUT };
const run = (m: ReturnType<typeof buildModel>) => m.units.filter((u) => u.running);

describe('fan wall unit model (item 2)', () => {
  it('fixed control keeps the legacy behaviour', () => {
    const m = buildModel(base, 'quick');
    expect(run(m).length).toBe(3);
    expect(m.qEach).toBe(10);
    expect(m.flow.qSup).toBeCloseTo(30, 9);
    expect(m.warnings).toEqual([]);
  });
  it('demand control shares the rack airflow over every unit that is on', () => {
    const m = buildModel({ ...base, fanControl: 'demand', margin: 1.1 }, 'quick');
    expect(run(m).length).toBe(4);
    expect(m.qEach).toBeCloseTo((1.1 * m.flow.qReq) / 4, 9);
    expect(m.flow.ar).toBeCloseTo(1.1, 9);
  });
  it('caps each unit at an entered maximum and reports requested and delivered airflow', () => {
    const m = buildModel({ ...base, qMax: 12.5, fanControl: 'demand', margin: 1.2, unitsOff: [0, 1] }, 'quick');
    expect(run(m).length).toBe(2);
    expect(m.qEach).toBe(12.5);
    expect(m.warnings.some((w) => /Unit maximum airflow applies: requested .* delivered 12\.50/.test(w))).toBe(true);
    expect(m.units.filter((u) => u.failed).map((u) => u.name)).toHaveLength(2);
  });
  it('warns when the load exceeds the running capacity', () => {
    const m = buildModel({ ...base, capKW: 120, unitsOff: [1] }, 'quick');   // 400 kW against 3 × 120 kW
    expect(run(m).length).toBe(3);                                          // fixed: the standby unit starts
    expect(m.warnings.some((w) => /exceeds/.test(w))).toBe(true);
    expect(buildModel({ ...base, capKW: 150 }, 'quick').warnings).toEqual([]);
  });
  it('fixed control without a standby loses the unit', () => {
    const m = buildModel({ ...base, unitsStandby: 0, unitsOff: [2] }, 'quick');
    expect(run(m).length).toBe(2);
    expect(m.units[2].failed).toBe(true);
  });
  it('rejects all units off', () => {
    expect(checkInput({ ...base, unitsOff: [0, 1, 2, 3] }).length).toBeGreaterThan(0);
  });
  it('project files keep the unit model fields; older files get no cap', () => {
    const p = readProject(JSON.stringify({ app: 'oenergylab-airflow-simulation', input: { ...base, fanControl: 'demand', margin: 1.05, unitsOff: [1], qMax: null } }));
    expect(p.input.fanControl).toBe('demand'); expect(p.input.margin).toBe(1.05); expect(p.input.unitsOff).toEqual([1]); expect(p.input.qMax).toBeNull();
    const { qMax, capKW, ...old } = base;
    expect(readProject(JSON.stringify({ app: 'oenergylab-airflow-simulation', input: old })).input.qMax).toBeNull();
  });
});
