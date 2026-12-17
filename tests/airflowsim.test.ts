import { DEFAULT_INPUT } from '../src/lib/airflowsim/ffdmodel';
// Data Hall Airflow Simulation engine: hand-calculated checks.
import { describe, it, expect } from 'vitest';
import {
  supplyDensity, rackFlow, flowCheck, rti, rciHi, rciLo, rciRating, recirculation, bypass, verdict, fanSaving,
  hallResults, hints, toSI, fromSI, type RackResult,
} from '../src/lib/airflowsim';

describe('boundary-condition flows', () => {
  it('rack airflow q = P / (ρ·cp·ΔT)', () => {
    // 10 kW, ΔT 12 K, ρ 1.2 kg/m³: 10000 / (1.2 × 1006 × 12) = 10000 / 14486.4 = 0.690303 m³/s
    expect(rackFlow(10000, 12, 1.2)).toBeCloseTo(0.690303, 5);
    expect(() => rackFlow(10000, 0, 1.2)).toThrow();
  });
  it('default hall: 40 racks × 10 kW, 3 + 1 units × 10 m³/s at 20 °C', () => {
    const f = flowCheck({ racks: 40, pRackW: 10000, dTserverK: 12, unitsRunning: 3, qUnit: DEFAULT_INPUT.qUnit, tSupC: 20, rh: 0 });
    expect(DEFAULT_INPUT.qUnit).toBe(10);
    expect(supplyDensity(20)).toBeCloseTo(1.2041, 3);
    expect(f.qReq).toBeCloseTo(400000 / (f.rho * 1006 * 12), 9);
    expect(f.qReq).toBeCloseTo(27.52, 1);
    expect(f.qSup).toBe(30);
    expect(flowCheck({ racks: 40, pRackW: 10000, dTserverK: 12, unitsRunning: 3, qUnit: 10, tSupC: 20 }).rho).toBeCloseTo(1.1989, 3);   // default: 50 % RH
    expect(f.ar).toBeCloseTo(30 / f.qReq, 9);
    expect(f.ar).toBeCloseTo(1.090, 2);
  });
});

describe('results metrics', () => {
  it('RTI: (T_ret − T_sup) / ΔT', () => {
    expect(rti(32, 20, 12)).toBeCloseTo(100, 9);
    expect(rti(30.2, 20, 12)).toBeCloseTo(85, 9);
  });
  it('RCI_HI and RCI_LO (Herrlin), A1 limits', () => {
    // 4 racks: 25, 27, 29, 30 °C → over-temperatures 0 + 0 + 2 + 3 = 5; band 32 − 27 = 5; n = 4 → 1 − 5/20 = 75 %
    expect(rciHi([25, 27, 29, 30], 27, 32)).toBeCloseTo(75, 9);
    expect(rciHi([20, 22], 27, 32)).toBe(100);
    // 16 °C on one of two racks: under 2; band 18 − 15 = 3; n = 2 → 1 − 2/6 = 66.7 %
    expect(rciLo([16, 20], 18, 15)).toBeCloseTo(66.667, 2);
    expect(rciHi([40, 40], 27, 32)).toBeLessThan(0);
    expect(rciRating(97)).toBe('good'); expect(rciRating(92)).toBe('acceptable'); expect(rciRating(80)).toBe('poor');
  });
  it('recirculation and bypass', () => {
    // T_in 23, T_sup 20, ΔT 12: (23 − 20) / (35 − 20) = 0.2
    expect(recirculation(23, 20, 12)).toBeCloseTo(0.2, 9);
    expect(recirculation(20, 20, 12)).toBe(0);
    // rack exhaust 32 (T_in 20 + ΔT 12), T_ret 29.6, T_sup 20: (32 − 29.6) / (32 − 20) = 0.2
    expect(bypass(29.6, 20, 32)).toBeCloseTo(0.2, 9);
    expect(bypass(32, 20, 32)).toBe(0);     // return at the exhaust temperature: no bypass
    expect(bypass(15, 20, 32)).toBe(1);
  });
  it('verdict', () => {
    expect(verdict([22, 26], 'A1', 1.2, 1)).toBe('pass');
    expect(verdict([22, 29], 'A1', 1.2, 1)).toBe('warning');
    expect(verdict([22, 33], 'A1', 1.2, 1)).toBe('fail');
    expect(verdict([22, 33], 'A2', 1.2, 1)).toBe('warning');
    expect(verdict([22, 24], 'A1', 0.9, 0)).toBe('fail');
    expect(verdict([22, 24], 'A1', 0.9, 1)).toBe('warning');
  });
  it('fan law saving to an airflow ratio of 1.10', () => {
    expect(fanSaving(1.254)).toBeCloseTo(1 - (1.1 / 1.254) ** 3, 9);
    expect(fanSaving(1.05)).toBe(0);
  });
  it('hall results and hints', () => {
    const f = flowCheck({ racks: 3, pRackW: 10000, dTserverK: 12, unitsRunning: 3, qUnit: 1, tSupC: 20, rh: 0 });
    const racks: RackResult[] = [{ id: 'A1', row: 1, pos: 1, tIn: 21 }, { id: 'A2', row: 1, pos: 2, tIn: 24 }, { id: 'A3', row: 1, pos: 3, tIn: 29 }];
    const r = hallResults({ racks, tRet: 28, tSup: 20, dTserver: 12, flow: f, cls: 'A1', standby: 1 });
    expect(r.maxInlet).toBe(29); expect(r.worst?.id).toBe('A3');
    expect(r.rciHi).toBeCloseTo((1 - 2 / 15) * 100, 9);
    expect(r.rti).toBeCloseTo(66.667, 2);
    expect(r.verdict).toBe('warning');
    expect(r.recircWorst).toBeCloseTo(9 / 21, 9);
    // ratio 3 / 2.07 = 1.45 > 1.10 (fan speed) and inlets 9 K above supply (recirculation): two causes, two hints
    const h = hints({ res: r, flow: f, containment: 'none', endDoors: false, farEndHot: true, cls: 'A1', tSup: 20 }).map((x) => x.id);
    expect(h).toEqual(expect.arrayContaining(['far', 'fans', 'seal']));
    expect(hints({ res: r, flow: f, containment: 'none', endDoors: false, farEndHot: false, cls: 'A1', tSup: 20 }).find((x) => x.id === 'fans')?.text)
      .toMatch(/^Supply airflow exceeds the rack demand by 45 % .*approximately 57 % fan power reduction by the fan affinity laws/);
  });
  it('hints: gaps and blanking panels only when recirculation is the cause', () => {
    const at = (ar: number, maxInlet: number, rti = 92, minDP = 2, lowDP: string[] = []) => {
      const flow = { ...flowCheck({ racks: 1, pRackW: 10000, dTserverK: 12, unitsRunning: 1, qUnit: 1, tSupC: 20 }), ar };
      const res = { maxInlet, rti } as any;
      return hints({ res, flow, containment: 'hot', endDoors: true, farEndHot: false, cls: 'A1', tSup: 20, minDP, lowDP, nRacks: 40 }).map((x) => x.id);
    };
    expect(at(1.09, 20.6)).not.toContain('seal');     // default hall: small rise, no hint
    expect(at(1.09, 20.6)).not.toContain('fans');     // ratio within 1.10
    expect(at(1.05, 23)).toContain('seal');           // enough air, inlets 3 K above supply
    expect(at(0.95, 23)).not.toContain('seal');       // short of air: not a sealing problem
    expect(at(1.3, 23)).toEqual(expect.arrayContaining(['fans', 'seal']));   // two separate causes
    expect(at(1.3, 20.5, 75)).toEqual(['fans', 'hotplenum']);               // bypass from over-supply: fan hint only
    expect(at(1.05, 20.5, 80)).toContain('seal');     // bypass not explained by over-supply
    // pressure: slowing the fans is only suggested with more than 1 Pa margin cold over hot
    expect(at(1.3, 20.5, 75, 0.5)).not.toContain('fans');
    // hot side above cold side: a pressure observation of its own, next to the inlet-rise (thermal) one
    expect(at(1.09, 22.3, 92, -1.7, ['R1-01', 'R1-02'])).toEqual(['seal', 'reach', 'hotplenum']);
    expect(at(1.09, 21, 92, -0.3, ['R1-01'])).toEqual(['reach', 'hotplenum']);
  });
  it('hints: long rows get a model-confidence note', () => {
    const flow = flowCheck({ racks: 1, pRackW: 10000, dTserverK: 12, unitsRunning: 1, qUnit: 1, tSupC: 20 });
    const res = { maxInlet: 21, rti: 92 } as any;
    expect(hints({ res, flow, containment: 'none', endDoors: true, farEndHot: false, cls: 'A1', tSup: 20, reach: 25 }).map(x => x.id)).toContain('long');
    expect(hints({ res, flow, containment: 'none', endDoors: true, farEndHot: false, cls: 'A1', tSup: 20, reach: 15 }).map(x => x.id)).not.toContain('long');
  });
});

describe('units', () => {
  it('I-P round trip', () => {
    for (const [q, x] of [['L', 24], ['T', 20], ['dT', 12], ['Q', 11.5], ['V', 2.5], ['P', 10]] as const)
      expect(toSI('IP', q, fromSI('IP', q, x))).toBeCloseTo(x, 9);
    expect(fromSI('IP', 'T', 20)).toBeCloseTo(68, 9);
    expect(fromSI('IP', 'dT', 12)).toBeCloseTo(21.6, 9);
    expect(fromSI('IP', 'Q', 11.5)).toBeCloseTo(24367, 0);
    expect(fromSI('IP', 'L', 24)).toBeCloseTo(78.74, 2);
  });
});

import { moistDensity, pSat } from '../src/lib/airflowsim/metrics';
describe('moist air density (item 7)', () => {
  it('saturation pressure and density against psychrometric tables', () => {
    expect(Math.abs(pSat(20) - 2339)).toBeLessThan(10);                       // 2.339 kPa at 20 °C
    expect(moistDensity(20, 0, 0)).toBeCloseTo(1.2041, 3);          // dry air, sea level
    expect(moistDensity(20, 0, 50)).toBeCloseTo(1.1989, 3);         // moist air is lighter
    expect(moistDensity(20, 1500, 50)).toBeLessThan(moistDensity(20, 0, 50) * 0.85);
  });
});

import { limitsOf } from '../src/lib/airflowsim/metrics';
describe('custom pass criterion (item 6)', () => {
  it('maximum only: pass up to the maximum, RCI as the share within it', () => {
    const c = limitsOf({ cls: 'Custom', customMax: 25 });
    expect(c.recMax).toBe(25); expect(c.band).toBe(false); expect(c.name).toMatch(/Custom: maximum server inlet 25.0/);
    expect(verdict([22, 24.9], c, 1.1, 1)).toBe('pass');
    expect(verdict([22, 25.5], c, 1.1, 1)).toBe('fail');
    expect(rciHi([22, 26], c.recMax, c.allMax)).toBe(50);
  });
  it('with a recommended band: warning between the band and the maximum', () => {
    const c = limitsOf({ cls: 'Custom', customMax: 30, customRecMin: 18, customRecMax: 25 });
    expect(verdict([22, 27], c, 1.1, 1)).toBe('warning');
    expect(rciHi([22, 27], c.recMax, c.allMax)).toBeCloseTo((1 - 2 / (5 * 2)) * 100, 9);
    expect(limitsOf({ cls: 'A1' }).name).toBe('ASHRAE A1');
  });
});
