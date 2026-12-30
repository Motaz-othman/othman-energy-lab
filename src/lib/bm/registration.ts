// Floor registration from vertical cores (stairs, lifts, shafts). Two storeys drawn on different origins are related by a
// translation that brings their cores onto each other. A candidate translation is supported only by one-to-one
// correspondences: each core of one storey can pair with at most one core of the other (maximum bipartite matching inside
// a distance gate), so three cores crowded around one reference point count once, not three times. Candidates come from
// every pair of cores, in an order-independent (sorted, spatially thinned) list; each is refined to the mean offset of
// its pairs and scored by independent matches, spatial spread and residual. A move is reported only when it is clearly
// better than leaving the plans as drawn and than the next-best different move; anything ambiguous stays as drawn.
export type XY = [number, number];
export interface Registration { verdict: 'aligned' | 'shifted' | 'unknown'; d: XY; n: number; spread: number; residual: number; runnerUp: number; why?: string }
export interface RegistrationOpts { gate?: number; maxPoints?: number; minSpread?: number }

// maximum one-to-one matching of b (moved by d) onto a within the gate (Kuhn's augmenting paths; sizes are small)
export function uniqueMatches(a: XY[], b: XY[], d: XY, gate = 1): [number, number][] {
  const adj = b.map((q) => a.map((p, i) => [i, Math.hypot(p[0] - q[0] - d[0], p[1] - q[1] - d[1])] as [number, number]).filter((x) => x[1] < gate).sort((x, y) => x[1] - y[1]).map((x) => x[0]));
  const ownerOfA = new Array<number>(a.length).fill(-1);
  const tryB = (j: number, seen: boolean[]): boolean => {
    for (const i of adj[j]) { if (seen[i]) continue; seen[i] = true; if (ownerOfA[i] < 0 || tryB(ownerOfA[i], seen)) { ownerOfA[i] = j; return true; } }
    return false;
  };
  for (let j = 0; j < b.length; j++) tryB(j, new Array(a.length).fill(false));
  const out: [number, number][] = []; ownerOfA.forEach((j, i) => { if (j >= 0) out.push([i, j]); });
  return out;
}

// a deterministic, spatially spread subset (farthest-point thinning from the sorted list), so the result does not depend
// on entity order and large plans do not sample only their first entities
export function spreadSample(pts: XY[], max: number): XY[] {
  const s = [...pts].sort((p, q) => p[0] - q[0] || p[1] - q[1]); if (s.length <= max) return s;
  const out: XY[] = [s[0]], dmin = s.map((p) => Math.hypot(p[0] - s[0][0], p[1] - s[0][1]));
  while (out.length < max) { let k = 0; for (let i = 1; i < s.length; i++) if (dmin[i] > dmin[k]) k = i; out.push(s[k]); for (let i = 0; i < s.length; i++) dmin[i] = Math.min(dmin[i], Math.hypot(s[i][0] - s[k][0], s[i][1] - s[k][1])); }
  return out;
}

const spreadOf = (pts: XY[]) => { let m = 0; for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) m = Math.max(m, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])); return m; };

export function registerCores(ca: XY[], cb: XY[], o: RegistrationOpts = {}): Registration {
  const gate = o.gate ?? 1, maxPts = o.maxPoints ?? 60, minSpread = o.minSpread ?? 2;
  const none = (n = 0, why?: string): Registration => ({ verdict: 'unknown', d: [0, 0], n, spread: 0, residual: 0, runnerUp: 0, why });
  if (Math.min(ca.length, cb.length) < 2) return none(0, 'fewer than two cores on one storey');
  const need = Math.max(2, Math.ceil(0.3 * Math.min(ca.length, cb.length)));
  const z = uniqueMatches(ca, cb, [0, 0], gate).length;
  if (z >= need) return { verdict: 'aligned', d: [0, 0], n: z, spread: 0, residual: 0, runnerUp: 0 };
  const A = spreadSample(ca, maxPts), B = spreadSample(cb, maxPts);
  type Cand = { d: XY; n: number; spread: number; residual: number };
  const cands: Cand[] = [];
  for (const p of A) for (const q of B) {
    let d: XY = [p[0] - q[0], p[1] - q[1]];
    if (cands.some((c) => Math.hypot(c.d[0] - d[0], c.d[1] - d[1]) < gate / 2)) continue;
    let m = uniqueMatches(ca, cb, d, gate); if (m.length < 2) continue;
    // refine to the mean offset of the pairs, then re-match once
    d = [m.reduce((t, [i, j]) => t + ca[i][0] - cb[j][0], 0) / m.length, m.reduce((t, [i, j]) => t + ca[i][1] - cb[j][1], 0) / m.length];
    m = uniqueMatches(ca, cb, d, gate);
    const residual = Math.sqrt(m.reduce((t, [i, j]) => t + (ca[i][0] - cb[j][0] - d[0]) ** 2 + (ca[i][1] - cb[j][1] - d[1]) ** 2, 0) / Math.max(1, m.length));
    cands.push({ d, n: m.length, spread: spreadOf(m.map(([i]) => ca[i])), residual });
  }
  if (!cands.length) return none(z, 'no shift pairs two or more cores');
  cands.sort((x, y) => y.n - x.n || x.residual - y.residual);
  const best = cands[0], second = cands.find((c) => Math.hypot(c.d[0] - best.d[0], c.d[1] - best.d[1]) > 2 * gate);
  const runnerUp = second?.n ?? 0;
  const r: Registration = { verdict: 'unknown', d: [0, 0], n: best.n, spread: best.spread, residual: best.residual, runnerUp };
  if (best.n < Math.max(3, need)) return { ...r, n: z, why: `only ${best.n} cores pair one-to-one under any shift` };
  if (best.n <= 2 * z) return { ...r, n: z, why: 'the plans line up nearly as well as drawn' };
  if (best.spread < minSpread) return { ...r, n: z, why: 'the paired cores are crowded in one spot' };
  if (runnerUp >= best.n) return { ...r, n: z, why: 'another, different shift pairs as many cores' };
  if (Math.hypot(best.d[0], best.d[1]) <= gate) return { ...r, n: z, why: 'the shift is within the matching tolerance' };
  return { ...r, verdict: 'shifted', d: best.d };
}
