// Bracketed root finding (Brent's method), used on a log scale by the solver.

/** Root of g on [a, b] by Brent's method; g(a) and g(b) must have opposite signs (or one is zero). */
export function brent(g: (x: number) => number, a: number, b: number, tol = 1e-12, maxIter = 200): number {
  let fa = g(a), fb = g(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (!(fa * fb < 0)) throw new RangeError('No solution in the search range.');
  let c = a, fc = fa, d = b - a, e = d;
  for (let i = 0; i < maxIter; i++) {
    if (fb * fc > 0) { c = a; fc = fa; d = b - a; e = d; }
    if (Math.abs(fc) < Math.abs(fb)) { a = b; b = c; c = a; fa = fb; fb = fc; fc = fa; }
    const tol1 = 2 * Number.EPSILON * Math.abs(b) + tol / 2, m = (c - b) / 2;
    if (Math.abs(m) <= tol1 || fb === 0) return b;
    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      let p: number, q: number; const s = fb / fa;
      if (a === c) { p = 2 * m * s; q = 1 - s; }
      else { const qq = fa / fc, r = fb / fc; p = s * (2 * m * qq * (qq - r) - (b - a) * (r - 1)); q = (qq - 1) * (r - 1) * (s - 1); }
      if (p > 0) q = -q; else p = -p;
      if (2 * p < Math.min(3 * m * q - Math.abs(tol1 * q), Math.abs(e * q))) { e = d; d = p / q; }
      else { d = m; e = m; }
    } else { d = m; e = m; }
    a = b; fa = fb;
    b += Math.abs(d) > tol1 ? d : (m > 0 ? tol1 : -tol1);
    fb = g(b);
  }
  return b;
}

/** Positive root of g on [lo, hi], searched on ln x; relative tolerance relTol. */
export function brentLog(g: (x: number) => number, lo: number, hi: number, relTol = 1e-9): number {
  return Math.exp(brent((u) => g(Math.exp(u)), Math.log(lo), Math.log(hi), relTol));
}
