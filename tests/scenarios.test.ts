import { describe, it, expect } from 'vitest';
import { DEFAULT_INPUT, buildModel } from '../src/lib/airflowsim/ffdmodel';
import { densitySearch, failureCandidates, scenarioInput, rackIds } from '../src/lib/airflowsim/scenarios';

describe('scenarios (item 1)', () => {
  it('normal and failure inputs', () => {
    const n = scenarioInput('normal', { ...DEFAULT_INPUT, unitsOff: [2] });
    expect(n.fanControl).toBe('demand'); expect(n.unitsOff).toEqual([]);
    const f = scenarioInput('failure', DEFAULT_INPUT);
    expect(f.unitsOff).toEqual([1]);
    const m = buildModel(f, 'quick');
    expect(m.units.filter((u) => u.running)).toHaveLength(3);
    expect(m.flow.ar).toBe(1);   // demand: the 3 remaining units carry the rack airflow, exactly (no false shortage)
  });
  it('worst-case candidates: both ends and the middle', () => {
    expect(failureCandidates(DEFAULT_INPUT)).toEqual([0, 1, 3]);
    expect(failureCandidates({ ...DEFAULT_INPUT, unitsRun: 1, unitsStandby: 1 })).toEqual([0, 1]);
    expect(rackIds(DEFAULT_INPUT)).toHaveLength(40);
  });
  it('density search: bisection to the limit', async () => {
    const run = async (inp: any) => 20 + 0.1 * (inp.rackKW?.['R1-01'] ?? 10);
    const r = await densitySearch({ inp: DEFAULT_INPUT, rack: 'R1-01', limit: 27, run, tol: 0.5 });
    expect(r.status).toBe('ok');
    expect(r.kW!).toBeGreaterThan(69.4); expect(r.kW!).toBeLessThanOrEqual(70);
    expect(r.runs).toBe(r.history.length);
    expect(r.runs).toBeLessThanOrEqual(14);
  });
  it('density search: cap and failing at low load', async () => {
    const c = await densitySearch({ inp: DEFAULT_INPUT, rack: 'R1-01', limit: 27, run: async () => 21, cap: 100 });
    expect(c.status).toBe('cap'); expect(c.kW).toBe(100);
    const f = await densitySearch({ inp: DEFAULT_INPUT, rack: 'R1-01', limit: 27, run: async () => 30 });
    expect(f.status).toBe('fails-low'); expect(f.kW).toBeNull();
  });
});
