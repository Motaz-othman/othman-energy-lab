// Drawing primitives of one plan and the geometric helpers every interpretation stage shares (moved out of detect.ts
// unchanged): parallel line pairs, wall thickness modes, small faces of the line network, collinear joining, the layer-name
// roles, and size/area tag parsing.
import type { P2, LayerRole } from "../types";
import * as G from "../geom";
export interface PSeg { a: P2; b: P2; ref: string; layer: string; poly?: number }
export interface PPoly { pts: P2[]; closed: boolean; layer: string; ref: string }
export interface PArc { c: P2; r: number; a0: number; a1: number; layer: string; ref: string }
export interface PText { at: P2; text: string; h: number; layer: string; ref: string }
export interface PIns { name: string; layer: string; ref: string; box?: P2[] }
export interface Prims { segs: PSeg[]; polys: PPoly[]; arcs: PArc[]; texts: PText[]; inserts: PIns[] }

export const RX: [LayerRole, RegExp][] = [
  ['annotation', /(dim|anno|text|txt|title|grid|iden|tag|note|symb|hatch|patt|leader|keynote|revc|vport|defpoints|nplt|no-?plot)/i],
  ['furniture', /(furn|fixt|eqpm|equip|sani|plumb|casework|appl|ovhd|ceil|light|elec|mech|hvac|^e-|^m-|^p-|^f-|land|plant|veg|car|park|strs|stair|escal|hral|handrail|rail|case\b|-case|spcl|pfix)/i],
  ['column', /(col(umn)?s?([-_ ]|$)|s-cols|pillar|poteau|stuetze|stutze)/i],
  ['door', /(door|^dr([-_ ]|$)|[-_ ]dr$|porte|tuer|tur)/i],
  ['glazing', /(glaz|glass|curt|c-?wall|window|^win|[-_ ]win|wdw|fenet|fenst)/i],
  ['wall', /(wall|wand|mur|pared|partition|prtn|ptn|masonry|blockwork|^a-w|s-wall|cloison)/i],
];
// a bound-xref layer (prefix "…$0$") is judged by its own name
export const layerRoleByName = (name: string): LayerRole => { const b = name.replace(/^.*\$0\$/, ""); return (RX.find(([, r]) => r.test(b)) || ["other"])[0]; };
export const SIZE_RX = /(\d+(?:[.,]\d+)?\s*(?:'\s*-?\s*\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*"?|'|m|mm)?)\s*[x×X*]\s*(\d+(?:[.,]\d+)?\s*(?:'\s*-?\s*\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*"?|'|m|mm)?)/;
export const AREA_RX = /(\d+(?:[.,]\d+)?)\s*(m²|m2|sq\.?\s?m|sqm|sf|sq\.?\s?ft|ft²)/i;


// ---------- small helpers ----------
export function hull(ps: P2[]): P2[] {
  const p = [...ps].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], up: P2[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-12) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-12) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
export function bbox(r: P2[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  return [x0, y0, x1, y1];
}
export const boxHit = (a: number[], b: number[], m = 0) => a[0] - m <= b[2] && b[0] - m <= a[2] && a[1] - m <= b[3] && b[1] - m <= a[3];
export function segDist(p: P2, a: P2, b: P2): number {
  const d = G.sub(b, a), L2 = G.dot(d, d); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), d) / L2)) : 0;
  return G.dist(p, [a[0] + d[0] * t, a[1] + d[1] * t]);
}
export const ringDist = (p: P2, r: P2[]) => r.reduce((m, a, i) => Math.min(m, segDist(p, a, r[(i + 1) % r.length])), Infinity);
export const inOrOn = (p: P2, r: P2[], tol: number) => G.pointInRing(p, r) || ringDist(p, r) <= tol;

// uniform grid over segment boxes
export class Grid<T> {
  m = new Map<string, T[]>();
  constructor(public cell: number) {}
  private keys(b: number[], f: (k: string) => void) {
    const c = this.cell, i0 = Math.floor(b[0] / c), i1 = Math.floor(b[2] / c), j0 = Math.floor(b[1] / c), j1 = Math.floor(b[3] / c);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) { f('*'); return; }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) f(i + ':' + j);
  }
  add(b: number[], v: T) { this.keys(b, (k) => { let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(v); }); }
  near(b: number[]): Set<T> { const s = new Set<T>(); this.keys(b, (k) => this.m.get(k)?.forEach((v) => s.add(v))); this.m.get('*')?.forEach((v) => s.add(v)); return s; }
}

// ---------- 1-2: layer roles and wall thickness ----------
export interface Pair { i: number; j: number; d: number; t0: number; t1: number; len: number }
export const softPref = (d: number, [lo, hi]: [number, number]) => (d >= lo && d <= hi ? 1 : Math.exp(-(((d < lo ? lo - d : d - hi) / 0.12) ** 2)));

export function findPairs(segs: PSeg[], idx: number[], dMax: number): Pair[] {
  const grid = new Grid<number>(1);
  const info = idx.map((i) => { const s = segs[i], d = G.sub(s.b, s.a), L = G.len(d); return { i, L, u: L ? ([d[0] / L, d[1] / L] as P2) : ([1, 0] as P2), box: bbox([s.a, s.b]) }; });
  info.forEach((q, k) => { if (q.L >= 0.1) grid.add(q.box, k); });
  const out: Pair[] = [], sin2 = Math.sin((2 * Math.PI) / 180);
  info.forEach((A, ka) => {
    if (A.L < 0.1) return;
    const sa = segs[A.i];
    const n: P2 = [-A.u[1], A.u[0]];
    for (const kb of grid.near([A.box[0] - dMax, A.box[1] - dMax, A.box[2] + dMax, A.box[3] + dMax])) {
      if (kb <= ka) continue;
      const B = info[kb], sb = segs[B.i];
      if (Math.abs(G.cross(A.u, B.u)) > sin2) continue;
      const da = G.dot(G.sub(sb.a, sa.a), n), db = G.dot(G.sub(sb.b, sa.a), n);
      if (Math.abs(da - db) > 0.01 || Math.sign(da) !== Math.sign(db)) continue;
      const d = Math.abs(da + db) / 2;
      if (d < 0.02 || d > dMax) continue;
      const ta = G.dot(G.sub(sb.a, sa.a), A.u), tb = G.dot(G.sub(sb.b, sa.a), A.u);
      const t0 = Math.max(0, Math.min(ta, tb)), t1 = Math.min(A.L, Math.max(ta, tb));
      // long face lines run past T-junctions and face different partners along their length: a short shared stretch is
      // still a wall piece when it is several thicknesses long (a fraction of the shorter line alone dropped such pieces)
      if (t1 - t0 < Math.max(0.05, Math.min(0.3 * Math.min(A.L, B.L), Math.max(0.3, 3 * d)))) continue;
      out.push({ i: A.i, j: B.i, d, t0, t1, len: t1 - t0 });
    }
  });
  return out;
}

export function thicknessModes(pairs: Pair[], pref: [number, number]): { t: number; share: number }[] {
  // nearest partner per side only: the opposite face of a wall is the closest parallel line
  const best = new Map<string, Pair>();
  for (const p of pairs) for (const k of [p.i + ':' + Math.sign(p.d), p.j + ':' + Math.sign(p.d)]) { const o = best.get(k); if (!o || p.d < o.d) best.set(k, p); }
  const bins = new Map<number, number>();
  let tot = 0;
  for (const p of new Set(best.values())) { const b = Math.round(p.d / 0.005); const w = p.len * softPref(p.d, pref); bins.set(b, (bins.get(b) || 0) + w); tot += w; }
  if (!tot) return [];
  const keys = [...bins.keys()].sort((a, b) => a - b);
  const sm = (k: number) => (bins.get(k - 1) || 0) * 0.5 + (bins.get(k) || 0) + (bins.get(k + 1) || 0) * 0.5;
  const peaks = keys.filter((k) => sm(k) >= sm(k - 1) && sm(k) > sm(k + 1) || (sm(k) > sm(k - 1) && sm(k) >= sm(k + 1)));
  // a mode is a share of the paired length, or, inside the preferred range, a wall family with enough length of its own
  // (shaft or core walls in a large plan): the range is a preference, not a limit
  return peaks.map((k) => ({ t: k * 0.005, share: (sm(k) / 2) / tot, len: (bins.get(k - 1) || 0) + (bins.get(k) || 0) + (bins.get(k + 1) || 0) }))
    .filter((m) => m.share >= 0.04 || (m.len >= 2.0 && m.t >= pref[0] && m.t <= pref[1]))
    .sort((a, b) => b.share - a.share).map(({ t, share }) => ({ t, share }));
}

// bounded faces of a line network (end points joined within 1 mm) with area up to maxA: walk each directed edge, turning
// to the next edge clockwise at every node
// Collinear pieces that touch or overlap, on one layer, joined into one line: a tessellated export (IFC, Revit) splits a
// face into pieces at mesh vertices, some only millimetres long. Lines are grouped by direction (0.001 rad) and offset (1 mm).
export function joinCollinear(segs: PSeg[]): PSeg[] {
  const groups = new Map<string, { s: PSeg; t0: number; t1: number; u: P2; o: P2 }[]>();
  for (const s of segs) {
    const d = G.sub(s.b, s.a), L = G.len(d); if (L < 1e-6) continue;
    let u: P2 = [d[0] / L, d[1] / L]; if (u[0] < -1e-9 || (Math.abs(u[0]) <= 1e-9 && u[1] < 0)) u = [-u[0], -u[1]];
    const n: P2 = [-u[1], u[0]], off = G.dot(s.a, n);
    const k = s.layer + '|' + Math.round(Math.atan2(u[1], u[0]) / 0.001) + '|' + Math.round(off / 0.001);
    const ta = G.dot(s.a, u), tb = G.dot(s.b, u);
    (groups.get(k) || groups.set(k, []).get(k)!).push({ s, t0: Math.min(ta, tb), t1: Math.max(ta, tb), u, o: G.mul(n, off) });
  }
  const out: PSeg[] = [];
  for (const g of groups.values()) {
    g.sort((x, y) => x.t0 - y.t0);
    let cur = { ...g[0] };
    const flush = () => out.push({ ...cur.s, a: G.add(cur.o, G.mul(cur.u, cur.t0)), b: G.add(cur.o, G.mul(cur.u, cur.t1)) });
    for (let i = 1; i < g.length; i++) { if (g[i].t0 <= cur.t1 + 0.001) cur.t1 = Math.max(cur.t1, g[i].t1); else { flush(); cur = { ...g[i] }; } }
    flush();
  }
  return out;
}

export function smallFaces(segs0: PSeg[], maxA: number): P2[][] {
  const key = (p: P2) => Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000);
  // noding: a line is split where another line's end point lies on it (overlapping linked-model lines, T junctions)
  const grid = new Grid<number>(1); segs0.forEach((s, i) => grid.add(bbox([s.a, s.b]), i));
  const segs: { a: P2; b: P2 }[] = [];
  segs0.forEach((s, i) => {
    const d = G.sub(s.b, s.a), L = G.len(d); const cuts = [0, 1];
    for (const j of grid.near(bbox([s.a, s.b]))) if (j !== i) for (const p of [segs0[j].a, segs0[j].b]) {
      const t = G.dot(G.sub(p, s.a), d) / (L * L); if (t > 1e-6 && t < 1 - 1e-6 && Math.abs(G.cross(d, G.sub(p, s.a))) / L < 0.001) cuts.push(t);
    }
    cuts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k++) if (cuts[k + 1] - cuts[k] > 1e-6) segs.push({ a: G.add(s.a, G.mul(d, cuts[k])), b: G.add(s.a, G.mul(d, cuts[k + 1])) });
  });
  const pts = new Map<string, P2>(), adj = new Map<string, string[]>();
  // line ends within 8 mm are one point (drawing precision: a wall line stopping 5 mm short of a door frame)
  const cell = new Map<string, string[]>(), ck = (p: P2) => Math.floor(p[0] / 0.01) + ',' + Math.floor(p[1] / 0.01);
  const snap = (p: P2) => { const cx = Math.floor(p[0] / 0.01), cy = Math.floor(p[1] / 0.01);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of cell.get((cx + i) + ',' + (cy + j)) || []) if (G.dist(pts.get(k)!, p) <= 0.008) return k;
    const k = key(p); pts.set(k, p); (cell.get(ck(p)) || cell.set(ck(p), []).get(ck(p))!).push(k); return k; };
  for (const s of segs) { const a = snap(s.a), b = snap(s.b); if (a === b) continue;
    (adj.get(a) || adj.set(a, []).get(a)!).push(b); (adj.get(b) || adj.set(b, []).get(b)!).push(a); }
  const ang = (u: string, v: string) => { const p = pts.get(u)!, q = pts.get(v)!; return Math.atan2(q[1] - p[1], q[0] - p[0]); };
  for (const [u, l] of adj) { const uniq = [...new Set(l)]; uniq.sort((x, y) => ang(u, x) - ang(u, y)); adj.set(u, uniq); }
  const seen = new Set<string>(), out: P2[][] = [];
  for (const [u0, l0] of adj) for (const v0 of l0) {
    if (seen.has(u0 + '>' + v0)) continue;
    const ring: P2[] = []; let u = u0, v = v0, ok = false;
    for (let k = 0; k < 16; k++) {
      seen.add(u + '>' + v); ring.push(pts.get(u)!);
      const l = adj.get(v)!; if (l.length < 2) break;
      const i = l.indexOf(u); const w = l[(i - 1 + l.length) % l.length];
      u = v; v = w;
      if (u === u0 && v === v0) { ok = true; break; }
    }
    if (!ok || ring.length < 3) continue;
    const a = G.signedArea(ring);
    if (a > 1e-4 && a <= maxA) { const [x0, y0, x1, y1] = bbox(ring); if (x1 - x0 <= 1.5 && y1 - y0 <= 1.5) out.push(ring); }
  }
  return out;
}

// a ring polygon (outer + holes) as two simple halves: cut along a vertical line through the first hole
export function cutRing(rs: P2[][]): G.MP {
  const [x0, y0, x1, y1] = bbox(rs[0]);
  const hx = rs[1].reduce((s, p) => s + p[0], 0) / rs[1].length;
  const mp = G.mpFromRings(rs);
  const L = G.mpIntersect(mp, G.mpFromRings([[[x0 - 1, y0 - 1], [hx, y0 - 1], [hx, y1 + 1], [x0 - 1, y1 + 1]]]));
  const R = G.mpIntersect(mp, G.mpFromRings([[[hx, y0 - 1], [x1 + 1, y0 - 1], [x1 + 1, y1 + 1], [hx, y1 + 1]]]));
  return [...L, ...R];
}

// ---------- names, size tags and per-room findings (also used again after corrections) ----------
export function parseLength(s: string): number | null {
  const t = s.trim().replace(',', '.');
  const fi = t.match(/^(\d+(?:\.\d+)?)\s*'\s*-?\s*(?:(\d+(?:\.\d+)?)(?:\s+(\d+)\/(\d+))?\s*"?)?$/);
  if (fi) return (parseFloat(fi[1]) * 12 + (fi[2] ? parseFloat(fi[2]) : 0) + (fi[3] ? parseFloat(fi[3]) / parseFloat(fi[4]) : 0)) * 0.0254;
  const mm = t.match(/^(\d+(?:\.\d+)?)\s*mm$/); if (mm) return parseFloat(mm[1]) / 1000;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*m?$/); if (m) { const v = parseFloat(m[1]); return v > 100 ? v / 1000 : v; }
  return null;
}
export function sizeArea(s: string): number | null {
  const a = s.match(AREA_RX);
  if (a) { const v = parseFloat(a[1].replace(',', '.')); return /f/i.test(a[2]) ? v * 0.09290304 : v; }
  const m = s.match(SIZE_RX); if (!m) return null;
  const w = parseLength(m[1]), l = parseLength(m[2]);
  return w && l ? w * l : null;
}
