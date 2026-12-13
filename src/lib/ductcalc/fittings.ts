// Fitting losses: Δp = C · Pv, with the loss coefficient C entered by the user from their own reference.

export interface Fitting { name: string; C: number; qty: number }

/** Loss of one fitting type (all units of it), Pa. */
export function fittingLoss(f: Fitting, Pv: number): number {
  if (!(f.C >= 0) || !(f.qty >= 0)) throw new Error('Loss coefficients and quantities must be zero or more.');
  return f.C * f.qty * Pv;
}

/** Straight duct friction plus fitting losses for a duct run, Pa. */
export function runLoss(S: number, lengthM: number, fittings: Fitting[], Pv: number): { straight: number; fittings: number; total: number } {
  const straight = S * Math.max(0, lengthM || 0), fit = fittings.reduce((s, f) => s + fittingLoss(f, Pv), 0);
  return { straight, fittings: fit, total: straight + fit };
}
