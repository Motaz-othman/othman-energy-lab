// Deterministic 2D/3D geometry used by the building model engine. No estimates: exact polygon arithmetic on source coordinates.
import { Clipper64, PolyTree64, ClipType, FillRule, inflatePaths, JoinType, EndType, type PolyPath64, type Paths64 } from 'clipper2-ts';
import type { P2, P3, Top } from './types';

export const EPS = 1e-9;
export const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
export const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
export const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
export const len = (a: P2) => Math.hypot(a[0], a[1]);
export const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const unit = (a: P2): P2 => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export const round = (x: number, d = 3) => { const k = 10 ** d; return Math.round(x * k) / k; };

export function signedArea(r: P2[]): number {
  let s = 0;
  for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
export const ringsArea = (rings: P2[][]) => rings.reduce((s, r, i) => s + (i === 0 ? Math.abs(signedArea(r)) : -Math.abs(signedArea(r))), 0);
export const perimeter = (r: P2[]) => r.reduce((s, p, i) => s + dist(p, r[(i + 1) % r.length]), 0);

export function centroid(r: P2[]): P2 {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n], c = p[0] * q[1] - q[0] * p[1];
    a += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
  }
  if (Math.abs(a) < EPS) return r[0];
  return [cx / (3 * a), cy / (3 * a)];
}
// area centroid of a ring set with holes
export function ringsCentroid(rings: P2[][]): P2 {
  let A = 0, X = 0, Y = 0;
  rings.forEach((r, i) => { const a = Math.abs(signedArea(r)) * (i === 0 ? 1 : -1), c = centroid(r); A += a; X += c[0] * a; Y += c[1] * a; });
  return Math.abs(A) < EPS ? rings[0][0] : [X / A, Y / A];
}

// remove repeated vertices (within tol) and collinear vertices (deviation below tol); orientation: CCW when ccw = true
export function cleanRing(ring: P2[], tol = 1e-3, ccw = true): P2[] {
  let r = ring.slice();
  if (r.length > 1 && dist(r[0], r[r.length - 1]) <= tol) r.pop();
  const out: P2[] = [];
  for (const p of r) if (!out.length || dist(out[out.length - 1], p) > tol) out.push(p);
  if (out.length > 1 && dist(out[0], out[out.length - 1]) <= tol) out.pop();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const ac = sub(c, a), L = len(ac);
      if (L < EPS) { out.splice(i, 1); changed = true; break; }
      const dev = Math.abs(cross(ac, sub(b, a))) / L;
      if (dev <= tol * 0.5 && dot(sub(b, a), ac) > 0 && dot(sub(c, b), ac) > 0) { out.splice(i, 1); changed = true; break; }
    }
  }
  if ((signedArea(out) > 0) !== ccw) out.reverse();
  return out;
}

function segInter(a: P2, b: P2, c: P2, d: P2): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a)), d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}
export function selfIntersects(r: P2[]): boolean {
  const n = r.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segInter(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return true;
  }
  return false;
}

export function pointInRing(p: P2, r: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export const pointInRings = (p: P2, rings: P2[][]) => pointInRing(p, rings[0]) && !rings.slice(1).some((h) => pointInRing(p, h));

// arc from a to b with DXF bulge (tan(θ/4)); returns intermediate points (not a, not b), chord error ≤ tol
export function bulgePoints(a: P2, b: P2, bulge: number, tol: number): P2[] {
  if (Math.abs(bulge) < 1e-9) return [];
  const theta = 4 * Math.atan(bulge), c = dist(a, b);
  const m = mul(add(a, b), 0.5), dirAB = unit(sub(b, a)), left: P2 = [-dirAB[1], dirAB[0]];
  const ctr = add(m, mul(left, ((c / 2) * (1 - bulge * bulge)) / (2 * bulge)));
  const r = dist(ctr, a);
  return arcPoints(ctr, r, Math.atan2(a[1] - ctr[1], a[0] - ctr[0]), theta, tol).slice(1, -1);
}
// points on an arc from start angle a0 sweeping by sw (rad, signed), including both ends
export function arcPoints(ctr: P2, r: number, a0: number, sw: number, tol: number): P2[] {
  const maxStep = Math.min((5 * Math.PI) / 180, 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / Math.max(r, tol)))));
  const n = Math.max(1, Math.ceil(Math.abs(sw) / maxStep));
  const pts: P2[] = [];
  for (let i = 0; i <= n; i++) { const t = a0 + (sw * i) / n; pts.push([ctr[0] + r * Math.cos(t), ctr[1] + r * Math.sin(t)]); }
  return pts;
}

// ---------- polygon boolean operations (Clipper2, Boost licence) ----------
// Exact integer arithmetic on coordinates scaled to 0.01 mm: no failures on nearly coincident edges (overlapping
// structural and architectural lines of linked models). An MP is a list of polygons, each [outer, ...holes], rings closed.
type Ring = [number, number][]; type Poly = Ring[]; export type MP = Poly[];
const closeRing = (r: P2[]): Ring => { const o = r.map((p) => [p[0], p[1]] as [number, number]); o.push([r[0][0], r[0][1]]); return o; };
export const toPoly = (rings: P2[][]): Poly => rings.map(closeRing);
export const mpFromRings = (rings: P2[][]): MP => [toPoly(rings)];
const SC = 1e5;
const ringArea2 = (r: Ring) => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a; };
// outer rings counter-clockwise, holes clockwise: non-zero filling then unions overlapping polygons correctly
function toPaths(m: MP): Paths64 {
  const out: Paths64 = [];
  for (const pl of m) pl.forEach((r, i) => {
    if (r.length < 4) return;
    const pts = r.slice(0, -1).map(([x, y]) => ({ x: Math.round(x * SC), y: Math.round(y * SC) }));
    const ccw = ringArea2(r) > 0;
    if ((i === 0) !== ccw) pts.reverse();
    out.push(pts);
  });
  return out;
}
function fromTree(t: PolyPath64): MP {
  const out: MP = [];
  const ring = (n: PolyPath64): Ring => { const p = n.polygon!.map((q) => [q.x / SC, q.y / SC] as [number, number]); p.push([p[0][0], p[0][1]]); return p; };
  const walk = (n: PolyPath64) => {
    for (let i = 0; i < n.count; i++) {
      const o = n.child(i); if (!o.polygon || o.polygon.length < 3) continue;
      const poly: Poly = [ring(o)];
      for (let j = 0; j < o.count; j++) { const h = o.child(j); if (h.polygon && h.polygon.length >= 3) poly.push(ring(h)); walk(h); }
      out.push(poly);
    }
  };
  walk(t);
  return out;
}
function boolOp(ct: ClipType, subj: MP[], clip: MP[]): MP {
  const c = new Clipper64();
  c.addSubject(subj.flatMap(toPaths));
  if (clip.length) c.addClip(clip.flatMap(toPaths));
  const tree = new PolyTree64();
  c.execute(ct, FillRule.NonZero, tree);
  return fromTree(tree);
}
export function mpUnion(list: MP[]): MP { const l = list.filter((m) => m.length); if (!l.length) return []; return boolOp(ClipType.Union, l, []); }
export const mpIntersect = (a: MP, b: MP): MP => (a.length && b.length ? boolOp(ClipType.Intersection, [a], [b]) : []);
export const mpDiff = (a: MP, b: MP): MP => (!a.length ? [] : !b.length ? a : boolOp(ClipType.Difference, [a], [b]));
// open rings (without the repeated closing point), outer CCW, holes CW
export function mpRings(m: MP): P2[][][] {
  return m.map((poly) => poly.map((r, i) => cleanRing(r.slice(0, -1) as P2[], 1e-6, i === 0)));
}
// grows (d > 0) or shrinks (d < 0) a multipolygon by d metres, mitred corners; offset out then in closes gaps narrower than 2d
export function mpOffset(m: MP, d: number): MP {
  if (!m.length) return [];
  const p = inflatePaths(toPaths(m), d * SC, JoinType.Miter, EndType.Polygon, 2);
  const c = new Clipper64(); c.addSubject(p); const t = new PolyTree64(); c.execute(ClipType.Union, FillRule.NonZero, t);
  return fromTree(t);
}
export const mpArea = (m: MP) => mpRings(m).reduce((s, rs) => s + ringsArea(rs), 0);

// ---------- 3D ----------
export function polyArea3(v: P3[]): number {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return Math.hypot(nx, ny, nz) / 2;
}
export function newellNormal(v: P3[]): P3 {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
export const topZ = (t: Top, p: P2) => (t.kind === 'flat' ? t.z : t.a + t.b * p[0] + t.c * p[1]);
// plan azimuth (deg clockwise from plan +Y) of a horizontal direction
export const planAzimuth = (n: P2) => ((Math.atan2(n[0], n[1]) * 180) / Math.PI + 360) % 360;
export const norm360 = (a: number) => ((a % 360) + 360) % 360;
export function cardinal(az: number): string {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(norm360(az) / 45) % 8];
}
// least-squares plane z = a + b x + c y through points; returns the plane and the largest residual
export function fitPlane(pts: P3[]): { a: number; b: number; c: number; maxRes: number } {
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  for (const [x, y, z] of pts) { n++; sx += x; sy += y; sz += z; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; }
  const M = [[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]], R = [sz, sxz, syz];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-12) { const z = sz / Math.max(n, 1); return { a: z, b: 0, c: 0, maxRes: Math.max(...pts.map((p) => Math.abs(p[2] - z))) }; }
  const col = (k: number) => M.map((row, i) => row.map((v, j) => (j === k ? R[i] : v)));
  const a = det(col(0)) / D, b = det(col(1)) / D, c = det(col(2)) / D;
  return { a, b, c, maxRes: Math.max(0, ...pts.map(([x, y, z]) => Math.abs(z - (a + b * x + c * y)))) };
}
// distance from a point to a segment
export const distToSeg = (p: P2, a: P2, b: P2): number => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
