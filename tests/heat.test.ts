import { describe, it, expect } from 'vitest';
import { buildModel, checkInput, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { modelRunOptions } from '../src/lib/airflowsim/ffdrunner';
import { rackFlow } from '../src/lib/airflowsim/metrics';

const base: HallInput = { ...DEFAULT_INPUT };

describe('rack loads, hybrid racks and equipment (items 1c, 3)', () => {
  it('per-rack loads change that rack airflow and the total', () => {
    const m0 = buildModel(base, 'quick'), m = buildModel({ ...base, rackKW: { 'R1-01': 30, 'R2-03': 0 } }, 'quick');
    const r1 = m.racks.find((r) => r.id === 'R1-01')!, r2 = m.racks.find((r) => r.id === 'R2-03')!;
    expect(r1.q).toBeCloseTo(3 * m0.racks[0].q, 9);
    expect(r2.q).toBe(0); expect(r2.dT).toBe(0);
    expect(m.heatKW).toBeCloseTo(400 + 20 - 10, 9);
    expect(m.flow.qReq).toBeCloseTo(m.racks.reduce((a, r) => a + r.q, 0), 9);
  });
  it('air-cooled share scales the room heat and airflow', () => {
    const m = buildModel({ ...base, airPct: 30 }, 'quick'), m0 = buildModel(base, 'quick');
    expect(m.heatKW).toBeCloseTo(120, 9);
    expect(m.flow.qReq).toBeCloseTo(0.3 * m0.flow.qReq, 9);
    expect(m.assumptions.some((a) => /Hybrid racks: 30 %/.test(a))).toBe(true);
  });
  it('equipment block is coupled like a rack and adds its heat', () => {
    const m = buildModel({ ...base, equip: [{ kind: 'PDU', x: 1.2, y: 0.3, lx: 1.0, ly: 0.8, h: 2, kW: 6 }] }, 'quick');
    expect(m.equip).toHaveLength(1);
    expect(m.equip[0].q).toBeCloseTo(rackFlow(6000, 10, m.flow.rho), 9);
    expect(m.heatKW).toBeCloseTo(406, 9);
    const o = modelRunOptions(m);
    expect(o.racks).toHaveLength(m.racks.length + 1);
    expect(o.racks[m.racks.length].dT).toBe(10);
    expect(o.heatLoad).toBeCloseTo((406000) / (m.flow.rho * 1006), 6);
    expect(m.files['hall.cfd'] ?? Object.values(m.files).join('')).toMatch(/PDU-1 intake/);
  });
  it('rejects equipment on a rack or outside the hall', () => {
    const r = buildModel(base, 'quick').racks[0].box;
    expect(() => buildModel({ ...base, equip: [{ kind: 'CDU', x: r.x0, y: r.y0, lx: 1, ly: 1, h: 2, kW: 5 }] }, 'quick')).toThrow(/overlaps/);
    expect(() => buildModel({ ...base, equip: [{ kind: 'CDU', x: 0, y: 0, lx: 1, ly: 1, h: 2, kW: 5 }] }, 'quick')).toThrow(/outside/);
    expect(checkInput({ ...base, airPct: 120 }).length).toBe(1);
  });
});

import { readProject } from '../src/lib/airflowsim/exports';
describe('project file keeps rack loads and equipment', () => {
  it('round trip', () => {
    const input = { ...base, rackKW: { 'R1-02': 20, bad: 5 }, airPct: 70, equip: [{ kind: 'CDU', x: 1, y: 0.5, lx: 1.2, ly: 0.8, h: 2, kW: 3, dT: 8, facing: '+x' }, { kind: 'Laser', x: 1 }] };
    const p = readProject(JSON.stringify({ app: 'oenergylab-airflow-simulation', input }));
    expect(p.input.rackKW).toEqual({ 'R1-02': 20 });
    expect(p.input.airPct).toBe(70);
    expect(p.input.equip).toEqual([{ kind: 'CDU', x: 1, y: 0.5, lx: 1.2, ly: 0.8, h: 2, kW: 3, dT: 8, facing: '+x' }]);
  });
});
