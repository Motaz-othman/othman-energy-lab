import { describe, it, expect } from 'vitest';
import {
  air, pressurePa, density, viscosity, swameeJain, colebrook, frictionFactor, darcy, velocityPressure, reynolds,
  areaRound, diameterForArea, deRect, sideForDe, aspect, flatOval, roundUp, brent, brentLog,
  solve, roundState, rectState, rectFromDe, neighbours, SIZES_SI, SIZES_IP, VARS, type Var,
  toSI, fromSI, unit, MATERIALS, roughnessM, fittingLoss, runLoss, lock, context, CONFIG,
} from '../src/lib/ductcalc';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

describe('air', () => {
  it('standard air at 20 °C, sea level', () => {
    const a = air();
    expect(a.pPa).toBeCloseTo(101325, 6);
    expect(a.rho).toBeCloseTo(1.2041, 3);
    expect(a.mu).toBeCloseTo(1.813e-5, 7);
  });
  it('barometric pressure against the ASHRAE standard atmosphere table', () => {
    expect(pressurePa(1500) / 1000).toBeCloseTo(84.556, 1);
    expect(pressurePa(3000) / 1000).toBeCloseTo(70.12, 1);
  });
  it('density and viscosity follow temperature', () => {
    expect(density(0, 101325)).toBeCloseTo(1.2922, 3);
    expect(viscosity(0)).toBeCloseTo(1.716e-5, 9);
    expect(viscosity(50)).toBeGreaterThan(viscosity(20));
  });
  it('rejects impossible conditions', () => {
    expect(() => air(-300, 0)).toThrow();
    expect(() => air(20, 9000)).toThrow();
  });
});

describe('friction factor', () => {
  // Colebrook values as read from the Moody chart (relative roughness ε/D, Reynolds number, f)
  const moody: [number, number, number][] = [
    [0, 1e4, 0.0309], [0, 1e5, 0.0180], [0, 1e6, 0.0116], [0, 1e7, 0.0081],
    [1e-4, 1e5, 0.0185], [1e-4, 1e6, 0.0134], [1e-3, 1e5, 0.0222], [1e-3, 1e6, 0.0199],
    [1e-2, 1e6, 0.0380], [5e-2, 1e8, 0.0716],
  ];
  it.each(moody)('ε/D %s, Re %s → f %s (within 1 %)', (rr, Re, f) => {
    expect(rel(colebrook(Re, rr), f)).toBeLessThan(0.01);
  });
  it('Colebrook satisfies its own equation', () => {
    const Re = 2.5e5, rr = 3e-4, f = colebrook(Re, rr);
    expect(1 / Math.sqrt(f)).toBeCloseTo(-2 * Math.log10(rr / 3.7 + 2.51 / (Re * Math.sqrt(f))), 10);
  });
  it('Swamee-Jain is within 2 % of Colebrook', () => {
    for (const [rr, Re] of [[0, 1e5], [1e-3, 1e6], [1e-4, 5e4]]) expect(rel(swameeJain(Re, rr), colebrook(Re, rr))).toBeLessThan(0.02);
  });
  it('laminar below Re 2,300, Colebrook above', () => {
    expect(frictionFactor(1000, 9e-5, 0.3)).toBeCloseTo(0.064, 10);
    expect(frictionFactor(1e5, 9e-5, 0.3)).toBeCloseTo(colebrook(1e5, 3e-4), 12);
    expect(() => frictionFactor(0, 1e-4, 0.3)).toThrow();
  });
  it('Darcy-Weisbach, velocity pressure and Reynolds number', () => {
    expect(darcy(0.02, 0.5, 1.2, 10)).toBeCloseTo(2.4, 12);
    expect(velocityPressure(1.2, 10)).toBeCloseTo(60, 12);
    expect(reynolds(1.2, 10, 0.5, 1.8e-5)).toBeCloseTo(333333.33, 1);
  });
});

describe('geometry', () => {
  it('round area and diameter', () => {
    expect(areaRound(1)).toBeCloseTo(Math.PI / 4, 12);
    expect(diameterForArea(areaRound(0.37))).toBeCloseTo(0.37, 12);
  });
  it('Huebscher equivalent diameter against the ASHRAE table', () => {
    expect(deRect(0.6, 0.3) * 1000).toBeCloseTo(457, 0);     // 600 × 300 mm → 457 mm
    expect(deRect(12, 12)).toBeCloseTo(13.1, 1);              // 12 × 12 in → 13.1 in
    expect(deRect(24, 12)).toBeCloseTo(18.3, 1);              // 24 × 12 in → 18.3 in
    expect(deRect(0.3, 0.6)).toBeCloseTo(deRect(0.6, 0.3), 12);
    expect(() => deRect(0, 1)).toThrow();
  });
  it('second side for a given equivalent diameter', () => {
    const b = sideForDe(0.457, 0.6);
    expect(deRect(0.6, b)).toBeCloseTo(0.457, 9);
    expect(b).toBeCloseTo(0.3, 2);
    expect(rel(deRect(0.2, sideForDe(1.2, 0.2)), 1.2)).toBeLessThan(1e-9);   // very flat rectangle
  });
  it('aspect ratio, rounding up', () => {
    expect(aspect(0.3, 1.2)).toBe(4);
    expect(roundUp(0.301, 0.05)).toBeCloseTo(0.35, 12);
    expect(roundUp(0.35, 0.05)).toBeCloseTo(0.35, 12);
  });
  it('flat oval: a circle when both axes are equal, larger De for a longer major axis', () => {
    expect(rel(flatOval(1, 1).De, 1)).toBeLessThan(0.005);
    const o = flatOval(0.6, 0.3);
    expect(o.area).toBeCloseTo(Math.PI * 0.09 / 4 + 0.09, 12);
    expect(o.De).toBeGreaterThan(flatOval(0.5, 0.3).De);
  });
});

describe('root finding', () => {
  it('Brent finds roots and refuses an unbracketed range', () => {
    expect(brent((x) => x * x - 2, 0, 2)).toBeCloseTo(Math.SQRT2, 10);
    expect(brentLog((x) => Math.log(x) - 3, 1e-3, 1e3)).toBeCloseTo(Math.exp(3), 6);
    expect(() => brent((x) => x * x + 1, -1, 1)).toThrow(RangeError);
  });
});

describe('solver', () => {
  const ctx = context('galv');
  it('known duct: 1,000 L/s in a 400 mm galvanized duct (ASHRAE friction chart ~1.6 Pa/m at ~8 m/s)', () => {
    const r = solve(['Q', 'D'], { Q: 1, D: 0.4 }, ctx);
    expect(r.V).toBeCloseTo(7.958, 3);
    expect(r.S).toBeGreaterThan(1.4); expect(r.S).toBeLessThan(1.9);
    expect(r.Pv).toBeCloseTo(0.5 * ctx.rho * r.V * r.V, 10);
  });
  it('known duct: 1,000 cfm at 0.10 in. wg/100 ft needs about a 14 in galvanized duct', () => {
    const r = solve(['Q', 'S'], { Q: toSI('IP', 'Q', 1000), S: toSI('IP', 'S', 0.1) }, ctx);
    const d = fromSI('IP', 'D', r.D); expect(d).toBeGreaterThan(13.5); expect(d).toBeLessThan(14.5);
    const r12 = solve(['Q', 'D'], { Q: toSI('IP', 'Q', 1000), D: toSI('IP', 'D', 12) }, ctx);
    expect(fromSI('IP', 'V', r12.V)).toBeCloseTo(1273, 0);
  });

  // round trips: solve from Q + D, then from every other pair, and recover all four values
  const pairs: [Var, Var][] = [['Q', 'D'], ['Q', 'V'], ['D', 'V'], ['Q', 'S'], ['D', 'S'], ['V', 'S']];
  const cases: [string, number, number, string][] = [
    ['galvanized, 1 m³/s, 400 mm', 1, 0.4, 'galv'], ['flex, 0.05 m³/s, 150 mm', 0.05, 0.15, 'flex'],
    ['smooth, 20 m³/s, 1.6 m', 20, 1.6, 'smooth'], ['liner, 0.3 m³/s, 250 mm', 0.3, 0.25, 'liner'],
  ];
  it.each(cases)('round trip through all six modes: %s', (_n, Q, D, m) => {
    const c = context(m), base = roundState(Q, D, c);
    for (const p of pairs) {
      const r = solve(p, { [p[0]]: base[p[0]], [p[1]]: base[p[1]] }, c);
      for (const k of VARS) expect(rel(r[k], base[k])).toBeLessThan(1e-6);
    }
  });
  it('round trip at altitude and temperature', () => {
    const c = context('avg', 45, 1800), base = roundState(2.5, 0.63, c);
    const r = solve(['V', 'S'], { V: base.V, S: base.S }, c);
    expect(rel(r.D, 0.63)).toBeLessThan(1e-6);
    expect(c.rho).toBeLessThan(context('avg').rho);
  });
  it('clear errors for missing, negative or impossible inputs', () => {
    expect(() => solve(['Q', 'D'], { Q: 1 }, ctx)).toThrow(/diameter/);
    expect(() => solve(['Q', 'V'], { Q: -1, V: 5 }, ctx)).toThrow(/flow rate/);
    expect(() => solve(['Q', 'Q'] as [Var, Var], { Q: 1 }, ctx)).toThrow(/exactly two/);
    expect(() => solve(['Q', 'S'], { Q: 1000, S: 1e-6 }, ctx)).toThrow(/No solution/);
  });
  it('warnings for unusual ducts', () => {
    expect(solve(['Q', 'D'], { Q: 1, D: 0.15 }, ctx).warnings.join()).toMatch(/Velocity above/);
    expect(solve(['Q', 'D'], { Q: 1e-5, D: 0.3 }, ctx).regime).toBe('laminar');
  });
  it('standard size neighbours', () => {
    expect(neighbours(0.37, SIZES_SI)).toEqual({ smaller: 0.355, larger: 0.4 });
    expect(neighbours(0.4, SIZES_SI)).toEqual({ smaller: 0.355, larger: 0.4 });
    expect(neighbours(0.01, SIZES_SI).smaller).toBeNull();
    expect(neighbours(13 * 0.0254, SIZES_IP).larger).toBeCloseTo(14 * 0.0254, 12);
  });
});

describe('rectangular ducts', () => {
  const ctx = context('galv');
  it('velocity uses the actual area; friction uses De at the same airflow', () => {
    const r = rectState(0.6, 0.3, 1, ctx);
    expect(r.V).toBeCloseTo(1 / 0.18, 12);
    expect(r.S).toBeCloseTo(roundState(1, deRect(0.6, 0.3), ctx).S, 12);
    expect(r.Pv).toBeCloseTo(0.5 * ctx.rho * r.V * r.V, 10);
    // the common mistake (rectangle velocity with De) gives a different, wrong friction rate
    expect(rel(darcy(r.f, r.De, ctx.rho, r.V), r.S)).toBeGreaterThan(0.05);
  });
  it('equal-friction rectangle from a round size, with and without rounding', () => {
    const round = solve(['Q', 'S'], { Q: 1, S: 1 }, ctx), r = rectFromDe(round.D, 0.5, 1, ctx);
    expect(r.De).toBeCloseTo(round.D, 9);
    expect(r.S).toBeCloseTo(round.S, 6);
    const ru = rectFromDe(round.D, 0.5, 1, ctx, CONFIG.roundStepSI);
    expect(ru.b).toBeGreaterThanOrEqual(r.b);
    expect(Math.round(ru.b / CONFIG.roundStepSI * 1e6) % 1e6).toBe(0);
    expect(ru.S).toBeLessThan(round.S);
  });
  it('flags aspect ratios above 4:1', () => {
    expect(rectState(1.2, 0.2, 1, ctx).warnings.join()).toMatch(/Aspect ratio/);
    const q = rectState(0.5, 0.35, 1, ctx);   // velocity pressure of the equivalent round duct at the same airflow
    expect(q.PvDe).toBeCloseTo(ctx.rho * (1 / (Math.PI * q.De ** 2 / 4)) ** 2 / 2, 9);
    expect(rectState(0.6, 0.3, 1, ctx).warnings.join()).not.toMatch(/Aspect ratio/);
  });
});

describe('units', () => {
  it('conversion factors', () => {
    expect(toSI('IP', 'Q', 1000) * 1000).toBeCloseTo(471.947, 3);
    expect(toSI('IP', 'V', 1000)).toBeCloseTo(5.08, 10);
    expect(toSI('IP', 'S', 1)).toBeCloseTo(8.1722, 4);
    expect(toSI('IP', 'D', 12)).toBeCloseTo(0.3048, 12);
    expect(toSI('IP', 'T', 68)).toBeCloseTo(20, 12);
    expect(toSI('IP', 'P', 1)).toBeCloseTo(249.0889, 4);
    expect(toSI('SI', 'Q', 3600, true)).toBeCloseTo(1, 12);
    expect(unit('SI', 'Q', true).label).toBe('m³/h');
  });
  it('round trips in both systems', () => {
    for (const q of ['Q', 'V', 'S', 'D', 'L', 'T', 'Z', 'P', 'eps', 'rho'] as const)
      for (const s of ['SI', 'IP'] as const) expect(toSI(s, q, fromSI(s, q, 1.2345))).toBeCloseTo(1.2345, 10);
  });
});

describe('materials, fittings, locks', () => {
  it('roughness list and custom value', () => {
    expect(MATERIALS.find((m) => m.id === 'galv')!.epsMm).toBe(0.09);
    expect(roughnessM('flex')).toBeCloseTo(0.003, 12);
    expect(roughnessM('custom', 0.5)).toBeCloseTo(0.0005, 12);
    expect(() => roughnessM('custom')).toThrow();
    expect(() => roughnessM('nope')).toThrow();
  });
  it('fitting and duct-run losses', () => {
    expect(fittingLoss({ name: 'Elbow', C: 0.3, qty: 2 }, 40)).toBeCloseTo(24, 12);
    const r = runLoss(1.2, 30, [{ name: 'Elbow', C: 0.3, qty: 2 }, { name: 'Tee', C: 0.5, qty: 1 }], 40);
    expect(r).toEqual({ straight: 36, fittings: 44, total: 80 });
    expect(() => fittingLoss({ name: 'x', C: -1, qty: 1 }, 40)).toThrow();
  });
  it('locking a third field unlocks the oldest', () => {
    expect(lock(['Q', 'S'], 'V')).toEqual(['S', 'V']);
    expect(lock(['Q', 'S'], 'Q')).toEqual(['Q', 'S']);
    expect(lock(['S', 'V'], 'D')).toEqual(['V', 'D']);
  });
});
