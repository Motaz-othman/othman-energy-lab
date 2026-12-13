// Acceptance: every case in reference_cases.json must match within 1 %.
import { describe, it, expect } from 'vitest';
import data from './reference_cases.json';
import { context, solve, rectFromDe, toSI, fromSI, type Var, type System } from '../src/lib/ductcalc';

interface Case {
  units: System; material: string; eps?: number; temp: number; altitude: number; shape: 'round' | 'rect';
  fixed: ('Q' | 'V' | 'friction' | 'D_or_A')[]; Q?: number; V?: number; friction?: number; D_or_A?: number; B?: number | null; source: string;
}
const cases = (data as { cases: Case[] }).cases;
const KEY: Record<string, Var> = { Q: 'Q', V: 'V', friction: 'S', D_or_A: 'D' };

describe('reference cases (within 1 %)', () => {
  if (!cases.length) { it.skip('no reference cases yet: add them to tests/reference_cases.json', () => {}); return; }
  it.each(cases.map((c, i) => [`${i + 1}: ${c.source}`, c] as [string, Case]))('%s', (_n, c) => {
    const s = c.units, epsMm = c.eps == null ? undefined : s === 'IP' ? c.eps * 304.8 : c.eps;
    const ctx = context(c.material, toSI(s, 'T', c.temp), toSI(s, 'Z', c.altitude), epsMm);
    const conv = (k: Var, v: number) => toSI(s, k === 'S' ? 'S' : k, v);
    if (c.shape === 'round') {
      const locks = c.fixed.map((f) => KEY[f]) as [Var, Var];
      const r = solve(locks, Object.fromEntries(locks.map((k) => [k, conv(k, c[(Object.keys(KEY).find((x) => KEY[x] === k)) as keyof Case] as number)])), ctx);
      for (const [f, k] of Object.entries(KEY)) {
        const want = c[f as keyof Case] as number | undefined; if (want == null || c.fixed.includes(f as Case['fixed'][number])) continue;
        expect(Math.abs(fromSI(s, k, r[k]) - want) / want, `${f}`).toBeLessThan(0.01);
      }
    } else {
      // rectangle: airflow and friction (or velocity) fixed, side A given, side B checked
      const locks = c.fixed.filter((f) => f !== 'D_or_A').map((f) => KEY[f]) as Var[];
      const round = solve(locks as [Var, Var], Object.fromEntries(locks.map((k) => [k, conv(k, c[(Object.keys(KEY).find((x) => KEY[x] === k)) as keyof Case] as number)])), ctx);
      const r = rectFromDe(round.D, toSI(s, 'D', c.D_or_A!), round.Q, ctx);
      expect(Math.abs(fromSI(s, 'D', r.b) - c.B!) / c.B!, 'B').toBeLessThan(0.01);
    }
  });
});
