// Geometric tolerances of one drawing, from its own drafting precision and its architectural dimensions, instead of
// fixed distances tuned on a particular drawing.
//  - precision: how closely the drafter's line ends meet. Measured as the typical gap between line ends that nearly
//    coincide (0 < gap < 25 mm); a drawing whose ends meet exactly gets the 1 mm floor of plan coordinates.
//  - tMin / tMax: the thinnest and thickest wall thickness the drawing uses (its thickness modes).
// Derived tolerances:
//  - coincide: two points are the same point (a few times the precision, at least 1 mm);
//  - join: a line end meets another line (five times the precision, never more than a quarter of the thinnest wall,
//    so a join cannot jump across a wall);
//  - nibEnd: how far a wall end may lie from a room face and still be that wall reaching the face. A nib or stub that
//    projects into a room ends at the face (the room's outline wraps around it); a collinear wall on the far side of the
//    host wall ends at least the host wall's thickness away (>= tMin). Half the thinnest wall separates the two cases;
//    never below the join tolerance;
//  - lateral: how far a line may lie beside the axis it is measured against (half the thickest wall: a wall drawn as two
//    faces either side of its axis), never below the join tolerance.
import type { P2 } from '../types.js';

export interface TolerancePolicy { precision: number; tMin: number; tMax: number; coincide: number; join: number; nibEnd: number; lateral: number; basis: string }

export function drawingPrecision(segs: { a: P2; b: P2 }[], limit = 20000): { precision: number; samples: number } {
  const pts: P2[] = [];
  for (let i = 0; i < segs.length && pts.length < limit; i++) pts.push(segs[i].a, segs[i].b);
  const cell = 0.05, grid = new Map<string, number[]>(), key = (x: number, y: number) => x + ',' + y;
  pts.forEach((p, i) => { const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell)); (grid.get(k) || grid.set(k, []).get(k)!).push(i); });
  const gaps: number[] = [];
  pts.forEach((p, i) => {
    const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell); let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of grid.get(key(cx + dx, cy + dy)) || []) {
      if (j === i) continue; const d = Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]); if (d > 1e-7 && d < best) best = d; }
    if (best < 0.025) gaps.push(best);
  });
  if (gaps.length < 5) return { precision: 0.001, samples: gaps.length };
  gaps.sort((a, b) => a - b);
  return { precision: Math.min(0.01, Math.max(0.0002, gaps[gaps.length >> 1])), samples: gaps.length };
}

export function tolerancePolicy(segs: { a: P2; b: P2 }[], thicknesses: number[]): TolerancePolicy {
  const { precision, samples } = drawingPrecision(segs);
  const ts = thicknesses.filter((t) => t > 0.01 && t < 1.5);
  const tMin = ts.length ? Math.min(...ts) : 0.1, tMax = ts.length ? Math.max(...ts) : 0.3;
  const coincide = Math.max(0.001, 2 * precision);
  const join = Math.max(coincide, Math.min(5 * precision, 0.25 * tMin));
  const nibEnd = Math.max(join, 0.5 * tMin);
  const lateral = Math.max(join, 0.5 * tMax);
  const r = (x: number) => Math.round(x * 10000) / 10000;
  return { precision: r(precision), tMin: r(tMin), tMax: r(tMax), coincide: r(coincide), join: r(join), nibEnd: r(nibEnd), lateral: r(lateral),
    basis: `${samples >= 5 ? `line ends meet within ${(precision * 1000).toFixed(1)} mm (${samples} near-coincident ends)` : 'line ends meet exactly (1 mm floor)'}; walls ${tMin.toFixed(3)}–${tMax.toFixed(3)} m` };
}
