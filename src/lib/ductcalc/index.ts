// Duct calculator engine: public API. Pure TypeScript, SI units inside, no UI or framework dependencies.
export { CONFIG } from './config';
export { MATERIALS, CUSTOM_ID, roughnessM, type Material } from './materials';
export { air, pressurePa, density, viscosity, type Air } from './air';
export { reynolds, swameeJain, colebrook, frictionFactor, darcy, velocityPressure } from './friction';
export { areaRound, diameterForArea, deRect, sideForDe, aspect, flatOval, roundUp } from './geometry';
export { brent, brentLog } from './roots';
export { solve, roundState, rectState, rectFromDe, neighbours, SIZES_SI, SIZES_IP, VARS, type Var, type Ctx, type Round, type Rect } from './solver';
export { UNITS, unit, toSI, fromSI, IN_WG, FT, IN, CFM, type System, type Qty } from './units';
export { fittingLoss, runLoss, type Fitting } from './fittings';
export { lock } from './locks';

import { air as airAt } from './air';
import { roughnessM } from './materials';
import type { Ctx } from './solver';
/** Solver context for a material (or custom roughness, mm), air temperature (°C) and altitude (m). */
export function context(material: string, tempC?: number, altitudeM?: number, customMm?: number): Ctx {
  const a = airAt(tempC, altitudeM);
  return { rho: a.rho, mu: a.mu, eps: roughnessM(material, customMm) };
}
