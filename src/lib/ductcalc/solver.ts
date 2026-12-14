// "Fix any two" solver for round ducts, and rectangular sizing at equal friction.
// Variables: Q airflow (m³/s), V velocity (m/s), S friction rate (Pa/m), D diameter (m).
import { CONFIG } from './config';
import { reynolds, frictionFactor, darcy, velocityPressure } from './friction';
import { areaRound, diameterForArea, deRect, sideForDe, aspect, roundUp } from './geometry';
import { brentLog } from './roots';

export type Var = 'Q' | 'V' | 'S' | 'D';
export const VARS: Var[] = ['Q', 'V', 'S', 'D'];
const LABEL: Record<Var, string> = { Q: 'flow rate', V: 'velocity', S: 'head loss', D: 'equivalent diameter' };

/** Air and duct wall: density ρ (kg/m³), viscosity μ (Pa·s), absolute roughness ε (m). */
export interface Ctx { rho: number; mu: number; eps: number }

export interface Round {
  Q: number; V: number; S: number; D: number; area: number;
  Re: number; f: number; Pv: number; regime: 'laminar' | 'transitional' | 'turbulent'; warnings: string[];
}

/** Everything about a round duct of diameter D carrying Q. */
export function roundState(Q: number, D: number, ctx: Ctx): Round {
  const area = areaRound(D), V = Q / area, Re = reynolds(ctx.rho, V, D, ctx.mu), f = frictionFactor(Re, ctx.eps, D);
  const S = darcy(f, D, ctx.rho, V), regime = Re < CONFIG.laminarRe ? 'laminar' : Re < 4000 ? 'transitional' : 'turbulent';
  return { Q, V, S, D, area, Re, f, Pv: velocityPressure(ctx.rho, V), regime, warnings: warnings(V, S, D, regime) };
}

function warnings(V: number, S: number, D: number, regime: string): string[] {
  const w: string[] = [];
  if (regime !== 'turbulent') w.push(regime === 'laminar' ? 'Laminar flow (Re below 2,300): unusual for a duct; check the inputs.' : 'Transitional flow (Re 2,300 to 4,000): friction is uncertain in this range.');
  if (V > 25) w.push('Velocity above 25 m/s (about 5,000 fpm): expect high noise and pressure loss.');
  if (S > 10) w.push('Head loss above 10 Pa/m (about 1.2 in. wg/100 ft): far above usual design values.');
  if (D > 3) w.push('Diameter above 3 m (about 118 in): check the flow rate and units.');
  return w;
}

const need = (v: number | undefined, k: Var): number => {
  if (v == null || !isFinite(v) || !(v > 0)) throw new Error(`Enter a positive ${LABEL[k]}.`);
  return v;
};

/** Solve a round duct from any two locked variables. */
export function solve(locks: [Var, Var], vals: Partial<Record<Var, number>>, ctx: Ctx): Round {
  const set = new Set(locks);
  if (set.size !== 2 || !locks.every((k) => VARS.includes(k))) throw new Error('Tick exactly two of flow rate, head loss, velocity and equivalent diameter.');
  const has = (k: Var) => set.has(k), g = (k: Var) => need(vals[k], k), { Dmin, Dmax, Vmin, Vmax } = CONFIG;
  const noRoot = (what: string) => new Error(`No solution: ${what}. Check the ticked values.`);
  if (has('Q') && has('D')) return roundState(g('Q'), g('D'), ctx);
  if (has('Q') && has('V')) return roundState(g('Q'), diameterForArea(g('Q') / g('V')), ctx);
  if (has('D') && has('V')) return roundState(g('V') * areaRound(g('D')), g('D'), ctx);
  if (has('Q') && has('S')) {   // friction falls as the diameter grows
    const Q = g('Q'), S = g('S');
    try { return roundState(Q, brentLog((D) => Math.log(roundState(Q, D, ctx).S / S), Dmin, Dmax), ctx); }
    catch { throw noRoot('no round duct between 5 mm and 20 m (0.2 in and 66 ft) gives this head loss at this flow rate'); }
  }
  if (has('D') && has('S')) {   // friction rises with the velocity
    const D = g('D'), S = g('S'), A = areaRound(D);
    try { const V = brentLog((v) => Math.log(roundState(v * A, D, ctx).S / S), Vmin, Vmax); return roundState(V * A, D, ctx); }
    catch { throw noRoot('this head loss needs a velocity outside 0.0001 to 500 m/s (0.02 to 98,000 fpm) in this duct'); }
  }
  // V + S: at a fixed velocity, friction falls as the diameter grows
  const V = g('V'), S = g('S');
  try { const D = brentLog((d) => Math.log(roundState(V * areaRound(d), d, ctx).S / S), Dmin, Dmax); return roundState(V * areaRound(D), D, ctx); }
  catch { throw noRoot('no round duct between 5 mm and 20 m (0.2 in and 66 ft) has this head loss at this velocity'); }
}

export interface Rect {
  a: number; b: number; bExact: number; De: number; area: number; V: number; S: number; Pv: number;
  /** velocity pressure in the equivalent round duct (diameter De, same airflow) */
  PvDe: number;
  aspect: number; Re: number; f: number; warnings: string[];
}

/** Rectangular duct a × b carrying Q. Velocity uses the actual area a·b; friction uses a round duct of
 *  diameter De carrying the same Q (Huebscher: equal friction at equal airflow). */
export function rectState(a: number, b: number, Q: number, ctx: Ctx, bExact = b): Rect {
  const De = deRect(a, b), eq = roundState(Q, De, ctx), area = a * b, V = Q / area, ar = aspect(a, b);
  const w = eq.warnings.filter((x) => !x.startsWith('Velocity'));
  if (V > 25) w.push('Velocity above 25 m/s (about 5,000 fpm): expect high noise and pressure loss.');
  if (ar > CONFIG.maxAspect) w.push(`Aspect ratio ${ar.toFixed(1)}:1 is above ${CONFIG.maxAspect}:1: more friction, more sheet metal and more noise.`);
  return { a, b, bExact, De, area, V, S: eq.S, Pv: velocityPressure(ctx.rho, V), PvDe: eq.Pv, aspect: ar, Re: eq.Re, f: eq.f, warnings: w };
}

/** The rectangle with side a and the same equivalent diameter as a round duct of diameter De (equal friction),
 *  with side b optionally rounded up to a multiple of roundStep (then the friction is that of the rounded rectangle). */
export function rectFromDe(De: number, a: number, Q: number, ctx: Ctx, roundStep?: number): Rect {
  const bExact = sideForDe(De, a), b = roundStep ? roundUp(bExact, roundStep) : bExact;
  return rectState(a, b, Q, ctx, bExact);
}

/** Standard round sizes (m): EN 1506 metric spiral sizes, and US round sizes in inches. */
export const SIZES_SI = [63, 80, 100, 125, 150, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000].map((x) => x / 1000);
export const SIZES_IP = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 54, 60, 66, 72].map((x) => x * 0.0254);

/** The standard sizes just below and just above D (an exact match is returned as the larger one). */
export function neighbours(D: number, sizes: number[]): { smaller: number | null; larger: number | null } {
  let smaller: number | null = null, larger: number | null = null;
  for (const s of sizes) { if (s < D * (1 - 1e-9)) smaller = s; else { larger = s; break; } }
  return { smaller, larger };
}
