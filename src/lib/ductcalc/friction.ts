// Reynolds number, friction factor (laminar / Colebrook) and Darcy-Weisbach friction loss.
import { CONFIG } from './config';

/** Reynolds number Re = ρ V D / μ. */
export function reynolds(rho: number, V: number, D: number, mu: number): number {
  return (rho * V * D) / mu;
}

/** Swamee-Jain explicit approximation of the Colebrook friction factor (start value). */
export function swameeJain(Re: number, relRough: number): number {
  const t = Math.log10(relRough / 3.7 + 5.74 / Math.pow(Re, 0.9));
  return 0.25 / (t * t);
}

/** Colebrook friction factor, solved iteratively from the Swamee-Jain value:
 *  1/√f = −2 log10( ε/(3.7 D) + 2.51/(Re √f) ). */
export function colebrook(Re: number, relRough: number): number {
  let x = 1 / Math.sqrt(swameeJain(Re, relRough));   // x = 1/√f
  for (let i = 0; i < 100; i++) {
    const nx = -2 * Math.log10(relRough / 3.7 + (2.51 * x) / Re);
    if (Math.abs(nx - x) <= 1e-12 * Math.abs(nx)) { x = nx; break; }
    x = nx;
  }
  return 1 / (x * x);
}

/** Darcy friction factor: 64/Re in laminar flow, Colebrook otherwise. */
export function frictionFactor(Re: number, eps: number, D: number): number {
  if (!(Re > 0)) throw new Error('The Reynolds number must be positive.');
  if (Re < CONFIG.laminarRe) return 64 / Re;
  return colebrook(Re, eps / D);
}

/** Darcy-Weisbach friction loss per unit length, Pa/m: f (1/D) (ρ V²/2). */
export function darcy(f: number, D: number, rho: number, V: number): number {
  return (f / D) * (rho * V * V) / 2;
}

/** Velocity pressure, Pa: ρ V²/2. */
export function velocityPressure(rho: number, V: number): number {
  return (rho * V * V) / 2;
}
