// Room detection for architectural plans drawn without room boundaries (Phase A, deterministic).
// Input: every line, arc, polyline, text and block of one plan, already in metres. Nothing here is estimated by AI and no
// coordinate is invented: rooms are the regions enclosed by the drawn walls, with door and window openings closed
// jamb-to-jamb (or jamb-to-wall-face). Every decision that could be wrong is reported as a finding against the room.
//
// 1  Layer roles from layer names (AIA/ISO-style and common local names), else from geometry (share of line length that
//    has a parallel partner at a wall-like spacing).
// 2  Wall thicknesses: modes of the spacing between parallel wall lines, weighted by length. The thickness preference
//    (settings.wallPref) weights the search; it does not exclude walls outside it.
// 3  Wall bodies: closed outlines on wall layers (nested outlines = wall rings), paired lines (quads, extended to close
//    corners only where the extension meets another wall), concentric arcs (curved walls), columns.
// 4  Openings: facing free wall ends, or a free end facing a wall face, with nothing in between. Glazing in the gap →
//    window; a door swing or door block → door; neither → opening (closed when doorway-sized, else left open).
// 5  Rooms: holes of the union of all bodies and closures. Free-standing islands: columns (kept inside the room area)
//    or enclosed blocks (cut out). Names and size tags: texts inside each room.
import type { P2, ArchFloor, ArchLayer, ArchBody, ArchOpening, ArchRoom, LayerRole, RawRoom, RawOpening, RoomLabel, RawImport } from '../types';
import * as G from '../geom';
import { parseLabel, classifySpace, isRoomNo } from '../classify';
import { followLeaders, movedPositions, settleMoves } from './leaders';
import { partitionByCuts } from './partition';
import { solveRooms, type Separator, type Label as TLabel } from '../topo/solve';
import { draftingProfile } from '../topo/profile';

export interface PSeg { a: P2; b: P2; ref: string; layer: string; poly?: number }
export interface PPoly { pts: P2[]; closed: boolean; layer: string; ref: string }
export interface PArc { c: P2; r: number; a0: number; a1: number; layer: string; ref: string }
export interface PText { at: P2; text: string; h: number; layer: string; ref: string }
export interface PIns { name: string; layer: string; ref: string; box?: P2[] }
export interface Prims { segs: PSeg[]; polys: PPoly[]; arcs: PArc[]; texts: PText[]; inserts: PIns[] }
// engine: 'v1' rooms are the holes of the union of solids; 'v2' rooms are regions of the topology solver, whose separators
// (opening closures, door leaves, glazed partitions) are decided by weighted evidence; 'v2-parity' runs the topology
// solver with v1's decisions as fixed costs (it must give v1's rooms: a regression guard)
export interface DetectOpts { pref: [number, number]; arcTol: number; units: string; engine?: 'v1' | 'v2' | 'v2-parity'; reconsider?: number; debug?: (what: string, data: unknown) => void }
export interface DetectResult { rooms: RawRoom[]; openings: RawOpening[]; arch: ArchFloor; findings: RawImport['findings']; maxWall: number }

const RX: [LayerRole, RegExp][] = [
  ['annotation', /(dim|anno|text|txt|title|grid|iden|tag|note|symb|hatch|patt|leader|keynote|revc|vport|defpoints|nplt|no-?plot)/i],
  ['furniture', /(furn|fixt|eqpm|equip|sani|plumb|casework|appl|ovhd|ceil|light|elec|mech|hvac|^e-|^m-|^p-|^f-|land|plant|veg|car|park|strs|stair|escal|hral|handrail|rail|case\b|-case|spcl|pfix)/i],
  ['column', /(col(umn)?s?([-_ ]|$)|s-cols|pillar|poteau|stuetze|stutze)/i],
  ['door', /(door|^dr([-_ ]|$)|[-_ ]dr$|porte|tuer|tur)/i],
  ['glazing', /(glaz|glass|curt|c-?wall|window|^win|[-_ ]win|wdw|fenet|fenst)/i],
  ['wall', /(wall|wand|mur|pared|partition|prtn|ptn|masonry|blockwork|^a-w|s-wall|cloison)/i],
];
// a bound-xref layer (prefix "…$0$") is judged by its own name
export const layerRoleByName = (name: string): LayerRole => { const b = name.replace(/^.*\$0\$/, ""); return (RX.find(([, r]) => r.test(b)) || ["other"])[0]; };
const SIZE_RX = /(\d+(?:[.,]\d+)?\s*(?:'\s*-?\s*\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*"?|'|m|mm)?)\s*[x×X*]\s*(\d+(?:[.,]\d+)?\s*(?:'\s*-?\s*\d+(?:\.\d+)?(?:\s+\d+\/\d+)?\s*"?|'|m|mm)?)/;
const AREA_RX = /(\d+(?:[.,]\d+)?)\s*(m²|m2|sq\.?\s?m|sqm|sf|sq\.?\s?ft|ft²)/i;

// ---------- small helpers ----------
const keyOf = (p: P2) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
function hull(ps: P2[]): P2[] {
  const p = [...ps].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [], up: P2[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-12) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-12) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function bbox(r: P2[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  return [x0, y0, x1, y1];
}
const boxHit = (a: number[], b: number[], m = 0) => a[0] - m <= b[2] && b[0] - m <= a[2] && a[1] - m <= b[3] && b[1] - m <= a[3];
function segDist(p: P2, a: P2, b: P2): number {
  const d = G.sub(b, a), L2 = G.dot(d, d); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), d) / L2)) : 0;
  return G.dist(p, [a[0] + d[0] * t, a[1] + d[1] * t]);
}
const ringDist = (p: P2, r: P2[]) => r.reduce((m, a, i) => Math.min(m, segDist(p, a, r[(i + 1) % r.length])), Infinity);
const inOrOn = (p: P2, r: P2[], tol: number) => G.pointInRing(p, r) || ringDist(p, r) <= tol;

// uniform grid over segment boxes
class Grid<T> {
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
interface Pair { i: number; j: number; d: number; t0: number; t1: number; len: number }
const softPref = (d: number, [lo, hi]: [number, number]) => (d >= lo && d <= hi ? 1 : Math.exp(-(((d < lo ? lo - d : d - hi) / 0.12) ** 2)));

function findPairs(segs: PSeg[], idx: number[], dMax: number): Pair[] {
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

function thicknessModes(pairs: Pair[], pref: [number, number]): { t: number; share: number }[] {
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

function smallFaces(segs0: PSeg[], maxA: number): P2[][] {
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

// ---------- main ----------
export function detectRooms(P: Prims, file: string, floorKey: string, o: DetectOpts): DetectResult {
  const findings: RawImport['findings'] = [];
  const src = (entity: string, note?: string) => ({ file, entity, note });

  // 1 layer roles
  const layerLen = new Map<string, number>();
  P.segs.forEach((s) => layerLen.set(s.layer, (layerLen.get(s.layer) || 0) + G.dist(s.a, s.b)));
  const names = [...new Set([...P.segs.map((s) => s.layer), ...P.texts.map((t) => t.layer), ...P.arcs.map((a) => a.layer), ...P.inserts.map((i) => i.layer)])];
  const layers: ArchLayer[] = names.map((name) => ({ name, role: layerRoleByName(name), basis: layerRoleByName(name) === 'other' ? 'none' : 'name', length: layerLen.get(name) || 0, pairShare: 0 }));
  const role = (l: string) => layers.find((x) => x.name === l)?.role || 'other';
  // geometric evidence for layers without a telling name (e.g. walls on layer 0)
  const unnamed = layers.filter((l) => l.role === 'other' && l.length > 0);
  if (unnamed.length) {
    for (const L of unnamed) {
      const idx = P.segs.map((s, i) => (s.layer === L.name ? i : -1)).filter((i) => i >= 0);
      if (idx.length > 20000) continue;
      const pr = findPairs(P.segs, idx, 1.0);
      const used = new Set<number>(); let paired = 0;
      for (const p of pr) if (softPref(p.d, o.pref) > 0.5) { for (const i of [p.i, p.j]) if (!used.has(i)) { used.add(i); paired += G.dist(P.segs[i].a, P.segs[i].b); } }
      L.pairShare = L.length ? paired / L.length : 0;
      // walls on an unnamed layer: taken by their parallel-line pattern; next to named wall layers only when the layer is a
      // substantial share of the drawing (>= the named wall length) or mostly paired lines (>= 80 %, >= 20 m),
      // so stray paired lines do not become walls
      const namedWall = layers.filter((x) => x.role === "wall" && x.basis === "name").reduce((s, x) => s + x.length, 0);
      if (L.pairShare >= 0.6 && L.length >= 10 && (!namedWall || (L.pairShare >= 0.7 && L.length >= namedWall) || (L.pairShare >= 0.8 && L.length >= 20))) { L.role = "wall"; L.basis = "geometry"; }
    }
  }
  const wallLayers = layers.filter((l) => l.role === 'wall');
  if (!wallLayers.length) {
    findings.push({ severity: 'error', code: 'no-walls', message: `${file}: no wall layer found (by name or by parallel wall lines). Rooms cannot be detected.`, source: src('-') });
    return empty();
  }
  if (wallLayers.some((l) => l.basis === 'geometry')) findings.push({ severity: 'warning', code: 'walls-by-geometry', message: `Walls were taken from layer ${wallLayers.filter((l) => l.basis === 'geometry').map((l) => l.name).join(', ')} by their parallel-line pattern (no layer is named as walls).`, source: src('-') });

  // 2 wall thickness modes (all wall-layer edges, including outline edges)
  const wallIdx = P.segs.map((s, i) => (role(s.layer) === 'wall' ? i : -1)).filter((i) => i >= 0);
  const pairs = findPairs(P.segs, wallIdx, Math.max(1.0, o.pref[1] * 2));
  const modes = thicknessModes(pairs, o.pref);
  const tMax = Math.max(0.1, ...modes.map((m) => m.t));
  const fits = (d: number) => modes.some((m) => Math.abs(d - m.t) <= Math.max(0.015, m.t * 0.06));

  // 3 bodies
  const bodies: ArchBody[] = [];
  let bid = 0;
  const addBody = (kind: ArchBody['kind'], ring: P2[], layer: string, refs: string[], thickness?: number) => {
    const r = G.cleanRing(ring, 1e-4);
    if (r.length >= 3 && Math.abs(G.signedArea(r)) > 1e-5) bodies.push({ id: 'W' + ++bid, kind, ring: r, layer, refs, thickness });
  };
  // closed outlines on wall layers; nested outlines are rings of one wall (even-odd)
  const closedWall = P.polys.filter((p) => p.closed && role(p.layer) === 'wall' && p.pts.length >= 3).map((p) => ({ p, ring: G.cleanRing(p.pts, 1e-4), area: Math.abs(G.signedArea(p.pts)) })).filter((x) => x.ring.length >= 3).sort((a, b) => b.area - a.area);
  const depth = closedWall.map(() => 0), parent = closedWall.map(() => -1);
  closedWall.forEach((x, i) => { for (let j = i - 1; j >= 0; j--) if (closedWall[j].area > x.area && x.ring.every((q) => inOrOn(q, closedWall[j].ring, 1e-4))) { parent[i] = j; depth[i] = depth[j] + 1; break; } });
  const outlineEdges = new Set<number>();   // segments of outlines used as solids (excluded from line pairing)
  closedWall.forEach((x, i) => {
    if (depth[i] % 2) return;   // a hole of its parent
    const holes = closedWall.map((_, j) => j).filter((j) => parent[j] === i).map((j) => closedWall[j].ring);
    const area = x.area - holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);
    const per = G.perimeter(x.ring) + holes.reduce((s, h) => s + G.perimeter(h), 0);
    const width = (2 * area) / per;
    if (width > 2.5 * tMax && !holes.length) return;   // a large outline on a wall layer with no wall ring: read as lines
    let solid = G.mpFromRings([x.ring]);
    for (const h of holes) solid = G.mpDiff(solid, G.mpFromRings([h]));
    for (const rs of G.mpRings(solid)) {
      // bodies are kept as outer rings; a ring wall becomes its outer and inner outlines joined by the union later
      if (rs.length === 1) addBody('wall', rs[0], x.p.layer, [x.p.ref], width);
      else for (const piece of G.mpRings(cutRing(rs))) addBody('wall', piece[0], x.p.layer, [x.p.ref], width);
    }
    P.segs.forEach((s, k) => { if (s.ref === x.p.ref) outlineEdges.add(k); });
    holes.forEach((_, hi) => { const j = closedWall.findIndex((y) => y.ring === holes[hi]); P.segs.forEach((s, k) => { if (s.ref === closedWall[j].p.ref) outlineEdges.add(k); }); });
  });
  // paired lines (walls drawn with LINE / open polylines)
  const lineIdx = new Set(wallIdx.filter((i) => !outlineEdges.has(i)));
  const quads: { ring: P2[]; d: number; refs: string[]; ends: [P2, P2][]; ax: P2 }[] = [];
  {
    // the nearest partner at each point along a line, not one partner for the whole line: an exported face line is split
    // at junctions, and a short stub or a column face beside part of a long wall must not take the whole wall's partner
    const cand = new Map<string, { p: Pair; a: number; b: number }[]>();
    const along = (k: number, q: P2) => { const s0 = P.segs[k]; return G.dot(G.sub(q, s0.a), G.unit(G.sub(s0.b, s0.a))); };
    for (const p of pairs) {
      if (!lineIdx.has(p.i) || !lineIdx.has(p.j) || !fits(p.d)) continue;
      const sa = P.segs[p.i], sb = P.segs[p.j];
      const sideA = Math.sign(G.cross(G.sub(sa.b, sa.a), G.sub(sb.a, sa.a))), sideB = Math.sign(G.cross(G.sub(sb.b, sb.a), G.sub(sa.a, sb.a)));
      const u = G.unit(G.sub(sa.b, sa.a)), a0 = G.add(sa.a, G.mul(u, p.t0)), a1 = G.add(sa.a, G.mul(u, p.t1));
      const ib = [along(p.j, a0), along(p.j, a1)].sort((x, y) => x - y);
      for (const [k, a, b] of [[p.i + ':' + sideA, p.t0, p.t1], [p.j + ':' + sideB, ib[0], ib[1]]] as const) { if (!cand.has(k)) cand.set(k, []); cand.get(k)!.push({ p, a, b }); }
    }
    const keep = new Set<Pair>();
    for (const list of cand.values()) {
      list.sort((x, y) => x.p.d - y.p.d || (y.b - y.a) - (x.b - x.a));
      const cov: [number, number][] = [];
      for (const c of list) {
        let free = c.b - c.a;
        for (const [x, y] of cov) free -= Math.max(0, Math.min(y, c.b) - Math.max(x, c.a));
        if (free > 0.05) { keep.add(c.p); cov.push([c.a, c.b]); }
      }
    }
    for (const p of keep) {
      const sa = P.segs[p.i], sb = P.segs[p.j];
      const u = G.unit(G.sub(sa.b, sa.a)), n: P2 = [-u[1], u[0]];
      const s = Math.sign(G.dot(G.sub(sb.a, sa.a), n)) * p.d;
      const a0 = G.add(sa.a, G.mul(u, p.t0)), a1 = G.add(sa.a, G.mul(u, p.t1));
      const b0 = G.add(a0, G.mul(n, s)), b1 = G.add(a1, G.mul(n, s));
      quads.push({ ring: [a0, a1, b1, b0], d: p.d, refs: [sa.ref, sb.ref], ends: [[a0, b0], [a1, b1]], ax: u });
    }
  }
  // concentric arcs on wall layers: curved walls
  const wallArcs = P.arcs.filter((a) => role(a.layer) === 'wall');
  for (let i = 0; i < wallArcs.length; i++) for (let j = i + 1; j < wallArcs.length; j++) {
    const A = wallArcs[i], B = wallArcs[j];
    if (G.dist(A.c, B.c) > 0.01 || !fits(Math.abs(A.r - B.r))) continue;
    const s0 = Math.max(A.a0, B.a0 - (B.a0 - A.a0 > Math.PI ? 2 * Math.PI : 0)), s1 = Math.min(A.a1, B.a1);
    if (s1 - s0 < 0.02) continue;
    const ro = Math.max(A.r, B.r), ri = Math.min(A.r, B.r);
    const outer = G.arcPoints(A.c, ro, s0, s1 - s0, o.arcTol), inner = G.arcPoints(A.c, ri, s0, s1 - s0, o.arcTol).reverse();
    addBody('wall', [...outer, ...inner], A.layer, [A.ref, B.ref], ro - ri);
  }
  // columns drawn as loose lines (Revit structural columns export as four separate lines): small closed faces of the
  // wall/column line network, up to 1 m², become solid columns (a face already inside a wall body adds nothing)
  // (found before the corner closure, so a wall end can also close onto a pier or column drawn as loose lines, e.g. the
  //  triangle left between a wall's mitred end and the corner pier)
  const lineCols: P2[][] = [];
  {
    const short = P.segs.filter((s) => (role(s.layer) === 'wall' || role(s.layer) === 'column') && G.dist(s.a, s.b) >= 0.02 && G.dist(s.a, s.b) <= 1.2);
    // collinear pieces joined first: tessellated exports (IFC, Revit) split a face into very short pieces at mesh vertices
    const near = joinCollinear(P.segs.filter((s) => role(s.layer) === 'wall' || role(s.layer) === 'column')).filter((s) => G.dist(s.a, s.b) >= 0.02);
    const named = P.texts.filter((t) => t.text && /[A-Za-z]{2}/.test(t.text) && !/dim|axis|grid/i.test(t.layer));
    // a door or window frame drawn on the face of a column or wall pier can close its outline (a pier rebated for the
    // frame, a mitred corner pier): door- and window-layer lines count, as long as at least 75 % of
    // the outline is wall or column line (so door frames, leaves and swings never become columns themselves)
    const frames = P.segs.filter((s) => role(s.layer) === 'door' && G.dist(s.a, s.b) >= 0.02 && G.dist(s.a, s.b) <= 1.2);
    const wg = new Grid<number>(1); near.forEach((s, i) => wg.add(bbox([s.a, s.b]), i));
    const onWall = (p: P2) => [...wg.near([p[0] - 0.006, p[1] - 0.006, p[0] + 0.006, p[1] + 0.006])].some((i) => segDist(p, near[i].a, near[i].b) < 0.006);
    const wallFrac = (r: P2[]) => { let w = 0, t = 0; for (let k = 0; k < r.length; k++) { const a = r[k], b = r[(k + 1) % r.length], L = G.dist(a, b); t += L; if (onWall([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) w += L; } return t ? w / t : 0; };
    const faces = smallFaces(short.length ? [...near, ...frames] : [], 1.0).filter((r) => wallFrac(r) >= 0.75);
    // a column is compact: a long thin face (over 5 : 1, e.g. a wall stub beside a door closed by its end lines) is not one
    const slender = (r: P2[]) => { const a = Math.abs(G.signedArea(r)), w = (2 * a) / G.perimeter(r), l = G.perimeter(r) / 2 - w; return l > 5 * w; };
    for (const face of faces) if (!named.some((t) => G.pointInRing(t.at, face)) && !slender(face)) lineCols.push(face);
  }
  // corner closure for line walls: extend a quad end by its thickness only where the extension meets another wall
  const solidsSoFar = () => bodies.map((b) => ({ ring: b.ring, box: bbox(b.ring) }));
  {
    // only a free pier counts (no wall piece lies over it); a face under other walls is part of a junction already handled
    const qbox = quads.map((q) => bbox(q.ring));
    const free = (ring: P2[]) => { const a = Math.abs(G.signedArea(ring)), bx = bbox(ring); let o = 0;
      quads.forEach((q, i) => { if (boxHit(bx, qbox[i])) o += G.mpArea(G.mpIntersect(G.mpFromRings([ring]), G.mpFromRings([q.ring]))); }); return o < 0.1 * a; };
    const others = [...solidsSoFar(), ...quads.map((q) => ({ ring: q.ring, box: bbox(q.ring) })), ...lineCols.filter(free).map((ring) => ({ ring, box: bbox(ring), face: true }))];
    for (const q of quads) {
      let ring = q.ring;
      for (const [k, sgn] of [[0, -1], [1, 1]] as const) {
        const [p, r] = q.ends[k];
        const ext = G.mul(q.ax, sgn * q.d * 1.05);
        const piece: P2[] = [p, r, G.add(r, ext), G.add(p, ext)];
        // the test piece is 2 mm wider on each side: trimmed faces of an L corner only touch the other wall
        const lat = G.mul(G.unit(G.sub(r, p)), 0.002);
        const probe: P2[] = [G.sub(p, lat), G.add(r, lat), G.add(G.add(r, lat), ext), G.add(G.sub(p, lat), ext)];
        const pb = bbox(probe);
        // a face of loose lines lying on this wall itself (a thin wall drawn as a closed outline) is not another wall
        const own = (x: { ring: P2[]; face?: boolean }) => !!x.face && G.mpArea(G.mpIntersect(G.mpFromRings([x.ring]), G.mpFromRings([q.ring]))) >= 0.5 * Math.abs(G.signedArea(x.ring));
        const met = others.filter((x) => x.ring !== q.ring && boxHit(pb, x.box) && G.mpArea(G.mpIntersect(G.mpFromRings([probe]), G.mpFromRings([x.ring]))) > 1e-7 && !own(x));
        // a face of loose lines counts only when the end meets no wall and the face is the other half of a mitre: it has an
        // edge oblique to this wall (20-70 degrees, at least half the wall thickness long). Columns are never reached into
        const mitre = (ring: P2[]) => ring.some((v, i) => { const w = ring[(i + 1) % ring.length], L = G.dist(v, w); if (L < 0.5 * q.d) return false;
          const c = Math.abs(G.dot(G.unit(G.sub(w, v)), q.ax)); return c > Math.cos((70 * Math.PI) / 180) && c < Math.cos((20 * Math.PI) / 180); });
        const walls = met.filter((x) => !(x as { face?: boolean }).face), hits = walls.length ? walls : met.filter((x) => mitre(x.ring));
        if (hits.length) {
          // extend only to the far face of the wall met, so the corner does not protrude into the room beyond it
          const dir = G.unit(ext), reach = Math.min(G.len(ext), Math.max(0, ...hits.flatMap((x) => x.ring.map((v) => G.dot(G.sub(v, p), dir)))));
          const e2 = G.mul(dir, reach);
          if (reach > 1e-6) ring = G.mpRings(G.mpUnion([G.mpFromRings([ring]), G.mpFromRings([[p, r, G.add(r, e2), G.add(p, e2)]])]))[0]?.[0] || ring;
        }
      }
      addBody('wall', ring, P.segs.find((s) => s.ref === q.refs[0])?.layer || 'wall', q.refs, q.d);
    }
  }
  // columns: closed shapes on column layers (and circles there)
  for (const p of P.polys) if (p.closed && role(p.layer) === 'column' && p.pts.length >= 3) {
    const a = Math.abs(G.signedArea(p.pts)); const w = (2 * a) / G.perimeter(p.pts);
    if (w <= 1.5) addBody('column', p.pts, p.layer, [p.ref]);
  }

  // columns drawn as loose lines: found above (lineCols), added here so they keep their place in the body list
  for (const face of lineCols) addBody('column', face, 'column (lines)', []);
  // a short wall piece made of a compact column's faces (the opposite sides of a square column pair up like a wall's
  // faces, and the pair may be extended to the next wall) is that column: it holds the whole column, is as thick as the
  // column and not much longer. Dropped, so it takes no floor beside the column
  {
    const cols = bodies.filter((b) => { if (b.kind !== 'column') return false; const q = bbox(b.ring), s = Math.min(q[2] - q[0], q[3] - q[1]), l = Math.max(q[2] - q[0], q[3] - q[1]); return s >= 0.3 && l <= 1.5 * s; });
    if (cols.length) {
      const cg = new Grid<number>(2); cols.forEach((c, i) => cg.add(bbox(c.ring), i));
      const drop = (b: ArchBody) => { if (b.kind !== 'wall' || !b.thickness) return false; const a = Math.abs(G.signedArea(b.ring));
        for (const i of cg.near(bbox(b.ring))) { const c = cols[i], q = bbox(c.ring), s = Math.min(q[2] - q[0], q[3] - q[1]), ca = Math.abs(G.signedArea(c.ring));
          if (Math.abs(b.thickness - s) <= 0.1 * s && a <= 3.5 * ca && G.mpArea(G.mpIntersect(G.mpFromRings([b.ring]), G.mpFromRings([c.ring]))) >= 0.9 * ca) return true; }
        return false; };
      const kept = bodies.filter((b) => !drop(b)); if (kept.length < bodies.length) bodies.splice(0, bodies.length, ...kept);
    }
  }
  // 4 openings
  const bodyBox = bodies.map((b) => bbox(b.ring));
  const bgrid = new Grid<number>(2); bodies.forEach((b, i) => bgrid.add(bodyBox[i], i));
  interface End { a: P2; b: P2; mid: P2; n: P2; l: number; body: number; nib: boolean }
  const ends: End[] = [];
  // a wall piece lying inside a column (a square column's opposite faces also pair up as a short wall) is that column:
  // it has no wall end, so a free-standing column never becomes the jamb of an opening across a room. Only a compact
  // column counts (a short wall stub closed by a line also reads as a small face: it keeps its ends)
  const compact = (j: number) => { const b = bodyBox[j], s = Math.min(b[2] - b[0], b[3] - b[1]), l = Math.max(b[2] - b[0], b[3] - b[1]); return s >= 0.3 && l <= 1.5 * s; };
  const inColumn = (bi: number) => { const B = bodies[bi], a = Math.abs(G.signedArea(B.ring)); if (a <= 0) return false;
    for (const j of bgrid.near(bodyBox[bi])) if (j !== bi && bodies[j].kind === 'column' && compact(j) && G.mpArea(G.mpIntersect(G.mpFromRings([B.ring]), G.mpFromRings([bodies[j].ring]))) >= 0.9 * a) return true;
    return false; };
  bodies.forEach((B, bi) => {
    if (B.kind === 'column' || inColumn(bi)) return;
    const r = B.ring, n = r.length;
    for (let k = 0; k < n; k++) {
      const a = r[k], b = r[(k + 1) % n], l = G.dist(a, b);
      if (l < 0.02 || l > 1.5) continue;
      const prev = r[(k - 1 + n) % n], next = r[(k + 2) % n];
      // a jamb spans one of the wall thicknesses found in the drawing, or is short against the wall's own sides (thick walls)
      if (!fits(l) && (G.dist(prev, a) < 1.5 * l || G.dist(next, b) < 1.5 * l)) continue;
      // the long side of a nib (a short piece of wall between two doors): both sides a wall thickness, clearly shorter than the face
      const nib = fits(G.dist(prev, a)) && fits(G.dist(next, b)) && l > 1.5 * Math.max(G.dist(prev, a), G.dist(next, b));
      const e = G.unit(G.sub(b, a)), ep = G.unit(G.sub(a, prev)), en = G.unit(G.sub(next, b));
      if (Math.abs(G.dot(e, ep)) > 0.2 || Math.abs(G.dot(e, en)) > 0.2) continue;
      const out: P2 = [e[1], -e[0]];                      // CCW ring: outward normal
      if (G.dot(ep, out) < 0.8 || G.dot(en, out) > -0.8) continue;   // both sides run back into the body
      const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const probe = G.add(mid, G.mul(out, 0.006));
            const touching = [...bgrid.near([probe[0] - 0.01, probe[1] - 0.01, probe[0] + 0.01, probe[1] + 0.01])].some((j) => j !== bi && (inOrOn(probe, bodies[j].ring, 0.004)));
      if (!touching) ends.push({ a, b, mid, n: out, l, body: bi, nib });
    }
  });
  const glazSegs = P.segs.filter((s) => role(s.layer) === 'glazing');
  const doorArcs = P.arcs.filter((a) => role(a.layer) === 'door' || /door/i.test(a.ref));
  const doorSegs = P.segs.filter((s) => role(s.layer) === 'door');
  const doorIns = P.inserts.filter((i) => (role(i.layer) === 'door' || /door|^dr/i.test(i.name)) && i.box);
  const winIns = P.inserts.filter((i) => (role(i.layer) === 'glazing' || /win|wdw|glaz/i.test(i.name)) && i.box);
  const openings: ArchOpening[] = [];
  const closures: P2[][] = [], closureOf: number[] = [];
  let oid = 0;
  const blocked = (quad: P2[], skip: number[]) => {
    const qb = bbox(quad), qa = Math.abs(G.signedArea(quad));
    for (const j of bgrid.near(qb)) {
      if (skip.includes(j)) continue;
      const ov = G.mpArea(G.mpIntersect(G.mpFromRings([quad]), G.mpFromRings([bodies[j].ring])));
      if (ov > Math.max(2e-5, 0.002 * qa)) return true;   // anything solid in the gap (a mullion too) splits it
    }
    return false;
  };
  const classify = (quad: P2[], jambs: P2[], g: number): { type: ArchOpening['type']; symbols: string[]; basis: string } => {
    const qb = bbox(quad), grow = 0.03;
    const inQ = (p: P2) => p[0] >= qb[0] - grow && p[0] <= qb[2] + grow && p[1] >= qb[1] - grow && p[1] <= qb[3] + grow && inOrOn(p, quad, grow);
    const gl = glazSegs.filter((s) => inQ(s.a) && inQ(s.b));
    const glLen = gl.reduce((m, s) => Math.max(m, G.dist(s.a, s.b)), 0);
    if (glLen >= 0.6 * g) return { type: 'window', symbols: [...new Set(gl.map((s) => s.ref))].slice(0, 6), basis: 'glazing lines in the opening' };
    const m0: P2 = [(jambs[0][0] + jambs[1][0]) / 2, (jambs[0][1] + jambs[1][1]) / 2], m1: P2 = [(jambs[2][0] + jambs[3][0]) / 2, (jambs[2][1] + jambs[3][1]) / 2];
    // a door or window block closes this gap only when it spans it: a block at one jamb (a louvre in the façade, a door in
    // a cross wall) does not make a 7 m gap across a room a window or a door
    const gapDir = G.unit(G.sub(m1, m0)), spanOf = (box: P2[]) => { const t = box.map((q) => G.dot(G.sub(q, m0), gapDir)); return Math.max(...t) - Math.min(...t); };
    // ... and lies on it: the gap's centre line passes through the block (a door in the side wall next to the gap does not)
    const onLine = (box: P2[]) => { const bb = bbox(box), e = 0.05; for (let k = 0; k <= 20; k++) { const p = G.add(m0, G.mul(G.sub(m1, m0), k / 20)); if (p[0] >= bb[0] - e && p[0] <= bb[2] + e && p[1] >= bb[1] - e && p[1] <= bb[3] + e) return true; } return false; };
    const spans = (box: P2[]) => spanOf(box) >= 0.45 * g && spanOf(box) <= 1.4 * g + 0.1 && onLine(box);
    const wi = winIns.filter((i) => i.box!.some(inQ) && spans(i.box!));
    if (wi.length) return { type: 'window', symbols: wi.map((i) => i.ref), basis: `window block ${wi[0].name}` };
    // a single leaf swings about one jamb with the opening width as radius; a double door has two half-width leaves
    // the hinge of the leaf sits in this opening (not at a neighbouring door's jamb)
    const half = Math.max(G.dist(jambs[0], jambs[1]), G.dist(jambs[2], jambs[3])) / 2;
    const onAxis = (p: P2) => { const d = G.sub(m1, m0), L = G.len(d) || 1, t = G.dot(G.sub(p, m0), d) / L; return t >= -0.05 && t <= L + 0.05 && Math.abs(G.cross(d, G.sub(p, m0))) / L <= half + 0.03; };
    const near = doorArcs.filter((a) => onAxis(a.c));
    const single = near.filter((a) => a.r >= 0.4 * g && a.r <= 1.15 * g);
    const halves = near.filter((a) => a.r >= 0.35 * g && a.r <= 0.6 * g);
    if (single.length) return { type: 'door', symbols: single.map((a) => a.ref), basis: 'door swing' };
    if (halves.length >= 2) return { type: 'door', symbols: halves.map((a) => a.ref), basis: 'door swings (double door)' };
    // a door block whose name states its size ("1100x2200", "915 x 2134mm") fits only a gap of about that width
    const fitsName = (name: string) => { const m = /(\d{3,4})\s*[x×]\s*(\d{3,4})/i.exec(name); if (!m) return true; const w = Number(m[1]) / 1000; return w < 0.4 || w > 4 || (g >= 0.75 * w && g <= 1.3 * w + 0.1); };
    const di = doorIns.filter((i) => boxHit(bbox(i.box!), qb, 0.05) && spans(i.box!) && fitsName(i.name));
    if (di.length) return { type: 'door', symbols: di.map((i) => i.ref), basis: `door block ${di[0].name}` };
    // sliding / folding leaves: door-layer lines along the wall inside the opening
    const axis = G.unit(G.sub(jambs[2], jambs[0]));
    const along = doorSegs.filter((s) => inQ(s.a) && inQ(s.b) && Math.abs(G.dot(G.unit(G.sub(s.b, s.a)), axis)) > 0.95);
    const alongLen = along.reduce((m, s) => m + G.dist(s.a, s.b), 0);
    if (alongLen >= 0.6 * g) return { type: 'door', symbols: along.slice(0, 4).map((s) => s.ref), basis: 'sliding door leaves' };
    // folding leaves: door-layer lines zigzagging beside the opening (within half a leaf of its line) whose spans along it
    // cover most of the width. Pieces of a door swing (both ends on a swing's circle) are not leaves
    { const d = G.sub(m1, m0), L = G.len(d) || 1, lat = Math.min(0.6, 0.5 * g), iv: [number, number][] = [];
      const onSwing = (s: { a: P2; b: P2 }) => doorArcs.some((a) => Math.abs(G.dist(s.a, a.c) - a.r) < 0.03 && Math.abs(G.dist(s.b, a.c) - a.r) < 0.03);
      for (const s of doorSegs) { if (onSwing(s)) continue; const ta = G.dot(G.sub(s.a, m0), d) / L, tb = G.dot(G.sub(s.b, m0), d) / L, la = Math.abs(G.cross(d, G.sub(s.a, m0))) / L, lb = Math.abs(G.cross(d, G.sub(s.b, m0))) / L;
        if (la <= lat && lb <= lat && Math.min(ta, tb) >= -0.05 && Math.max(ta, tb) <= L + 0.05) iv.push([Math.max(0, Math.min(ta, tb)), Math.min(L, Math.max(ta, tb))]); }
      iv.sort((p, q) => p[0] - q[0]); let cov = 0, e = -Infinity; for (const [x, y] of iv) { if (y > e) { cov += y - Math.max(x, e); e = y; } }
      if (g > 1.2 && cov >= 0.6 * L) return { type: 'door', symbols: [], basis: 'folding door leaves' }; }
    // jamb marks (short door-layer lines across the wall at both jambs): a cased opening the architect drew deliberately
    const tick = (j1: P2, j2: P2) => doorSegs.some((s) => G.dist(s.a, s.b) <= 1.5 * Math.max(G.dist(j1, j2), 0.05) && segDist(j1, s.a, s.b) + segDist(j2, s.a, s.b) <= 0.04 + Math.max(G.dist(j1, j2), 0.05) * 0.2 || segDist([(j1[0] + j2[0]) / 2, (j1[1] + j2[1]) / 2], s.a, s.b) <= 0.02 && G.dist(s.a, s.b) <= 1.5 * G.dist(j1, j2));
    if (tick(jambs[0], jambs[1]) && tick(jambs[2], jambs[3])) return { type: 'opening', symbols: [], basis: 'cased opening (jamb marks)' };
    return { type: 'opening', symbols: [], basis: 'no door or window symbol' };
  };
  const usedEnd = new Set<number>();
  // facing free ends
  const cands: { i: number; j: number; g: number }[] = [];
  ends.forEach((e, i) => ends.forEach((f, j) => {
    if (j <= i || e.body === f.body) return;
    if (e.nib && f.nib) return;   // two nibs facing across a lobby are not the jambs of one opening
    if (G.dot(e.n, f.n) > -Math.cos((10 * Math.PI) / 180)) return;
    const v = G.sub(f.mid, e.mid), g = G.dot(v, e.n), lat = Math.abs(G.cross(e.n, v));
    if (g < 0.03 || g > 8 || lat > Math.max(0.5 * Math.max(e.l, f.l), 0.03)) return;
    cands.push({ i, j, g });
  }));
  cands.sort((a, b) => a.g - b.g);
  // gaps with a door or window symbol are closed first; a gap without one is closed afterwards, unless both of its jambs
  // stand beside doorways in the cross walls: that is a corridor running past doors, not an opening
  const deferred: typeof cands = [];
  const flanked = (e: End, axis: P2) => closures.some((q, ci) => { const op = openings[closureOf[ci]]; if (op.type === 'opening') return false;
    const d = G.unit(G.sub(op.b, op.a)); if (Math.abs(G.dot(d, axis)) > 0.3) return false;
    return [e.a, e.b].some((p) => inOrOn(p, q, 0.08)); });
  for (const pass of [0, 1]) for (const c of pass ? deferred.sort((a, b) => a.g - b.g) : cands) {
    if (usedEnd.has(c.i) || usedEnd.has(c.j)) continue;
    const e = ends[c.i], f = ends[c.j];
    // the wall in the opening is as thick as the part both jamb faces share: jambs of unequal length (a wall that turns
    // at the doorway) give a rectangle over that common part, not a slanted hull that cuts into the room
    const quad = (() => { const t: P2 = [-e.n[1], e.n[0]], pr = (p: P2) => G.dot(p, t), o0 = Math.max(Math.min(pr(e.a), pr(e.b)), Math.min(pr(f.a), pr(f.b))), o1 = Math.min(Math.max(pr(e.a), pr(e.b)), Math.max(pr(f.a), pr(f.b)));
      if (o1 - o0 < 0.03 || o1 - o0 >= 0.97 * Math.min(e.l, f.l) && Math.abs(e.l - f.l) < 0.03) return hull([e.a, e.b, f.a, f.b]);
      const se = G.dot(e.mid, e.n), sf = G.dot(f.mid, e.n), P = (s: number, o: number): P2 => G.add(G.mul(e.n, s), G.mul(t, o));
      return hull([P(se, o0), P(sf, o0), P(sf, o1), P(se, o1)]); })();
    if (blocked(quad, [e.body, f.body])) continue;
    const k = classify(quad, [e.a, e.b, f.a, f.b], c.g);
    if (!pass && k.type === 'opening' && k.basis !== 'cased opening (jamb marks)') { deferred.push(c); continue; }
    if (pass) { const axis = G.unit(G.sub(f.mid, e.mid)); if (flanked(e, axis) && flanked(f, axis)) continue; }
    usedEnd.add(c.i); usedEnd.add(c.j);
    openings.push({ id: 'G' + ++oid, ...k, a: e.mid, b: f.mid, width: c.g, thickness: Math.max(e.l, f.l), closed: true });
    closures.push(quad); closureOf.push(openings.length - 1);
  }
  // a free end facing a wall face (door next to a cross wall)
  ends.forEach((e, i) => {
    if (usedEnd.has(i)) return;
    const reach = 8;   // beyond 3.2 m only with a door or glazing in the gap (a glazed partition with a door)
    let best: { g: number; p: P2; q: P2; body: number } | null = null;
    const far = G.add(e.mid, G.mul(e.n, reach));
    for (const j of bgrid.near(bbox([e.a, e.b, far]))) {
      if (j === e.body) continue;
      const r = bodies[j].ring;
      for (let k = 0; k < r.length; k++) {
        const a = r[k], b = r[(k + 1) % r.length], d = G.sub(b, a), L = G.len(d);
        if (L < e.l) continue;
        const nn: P2 = [d[1] / L, -d[0] / L];
        if (G.dot(nn, e.n) > -Math.cos((10 * Math.PI) / 180)) continue;   // the face must look back at the end
        const g = G.dot(G.sub(a, e.mid), nn) / -G.dot(e.n, nn) * -1;
        const dist = -G.dot(G.sub(e.mid, a), nn) / G.dot(e.n, nn);
        if (!(dist > 0.03 && dist <= reach)) continue;
        // both jamb corners must project onto the face
        const pa = G.add(e.a, G.mul(e.n, dist)), pb = G.add(e.b, G.mul(e.n, dist));
        const onFace = (p: P2) => { const t = G.dot(G.sub(p, a), d) / (L * L); return t >= -1e-3 && t <= 1 + 1e-3; };
        if (!onFace(pa) || !onFace(pb)) continue;
        void g;
        if (!best || dist < best.g) best = { g: dist, p: pa, q: pb, body: j };
      }
    }
    if (!best) return;
    const quad = hull([e.a, e.b, best.p, best.q]);
    if (blocked(quad, [e.body, best.body])) return;
    const k = classify(quad, [e.a, e.b, best.p, best.q], best.g);
    if (k.type === 'opening' && k.basis !== 'cased opening (jamb marks)' && best.g > 1.05) return;   // a wall stopping short of a wall: no evidence of an opening
    if (best.g > 3.2 && k.type === 'opening') return;
    usedEnd.add(i);
    openings.push({ id: 'G' + ++oid, ...k, a: e.mid, b: [(best.p[0] + best.q[0]) / 2, (best.p[1] + best.q[1]) / 2], width: best.g, thickness: e.l, closed: true });
    closures.push(quad); closureOf.push(openings.length - 1);
  });
  // a door swing whose closed leaf crosses a gap still open after the rules above: the jambs are a column, or a corner
  // where two walls meet (no free wall end to pair). The leaf in its closed position lies in the wall plane from the
  // hinge to the far jamb; it closes the doorway when the hinge sits on a wall or column and the far end reaches another
  // one within 0.2 m, nothing solid lies between, and no closure covers it already.
  const bodyAt = (p: P2, tol: number, skip = -1) => { for (const j of bgrid.near([p[0] - tol, p[1] - tol, p[0] + tol, p[1] + tol])) if (j !== skip && bodies[j].kind !== 'closure' && inOrOn(p, bodies[j].ring, tol)) return j; return -1; };
  const closedAt = (p: P2) => closures.some((q) => inOrOn(p, q, 0.03));
  const swings = doorArcs.filter((a) => a.r >= 0.4 && a.r <= 1.6 && a.a1 - a.a0 >= (60 * Math.PI) / 180 && a.a1 - a.a0 <= (100 * Math.PI) / 180)
    .map((a) => ({ a, hb: bodyAt(a.c, 0.15), rad: [a.a0, a.a1].map((ang) => { const u: P2 = [Math.cos(ang), Math.sin(ang)]; return { u, e: G.add(a.c, G.mul(u, a.r)) }; }) }))
    .filter((w) => w.hb >= 0);
  // a strip along the closed leaf line from body hb (behind p) to body fb (beyond q)
  const leafClosure = (p: P2, q: P2, hb: number, fb: number, ref: string[], width: number) => {
    const u = G.unit(G.sub(q, p)), mid: P2 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (closedAt(mid) || bodyAt(mid, 0.005) >= 0) return;
    let t0 = 0; while (t0 < 0.15 && !inOrOn(G.sub(p, G.mul(u, t0)), bodies[hb].ring, 0.002)) t0 += 0.01;
    let t1 = 0; while (t1 < 0.2 && !inOrOn(G.add(q, G.mul(u, t1)), bodies[fb].ring, 0.002)) t1 += 0.01;
    const p0 = G.sub(p, G.mul(u, t0 + 0.02)), p1 = G.add(q, G.mul(u, t1 + 0.02)), n: P2 = [-u[1] * 0.025, u[0] * 0.025];
    const quad: P2[] = [G.add(p0, n), G.add(p1, n), G.sub(p1, n), G.sub(p0, n)];
    if (blocked(quad, [hb, fb])) return;
    openings.push({ id: 'G' + ++oid, type: 'door', symbols: ref, basis: ref.length > 1 ? 'door swings (closed leaves, double door)' : 'door swing (closed leaf)', a: p, b: q, width, thickness: 0.05, closed: true });
    closures.push(quad); closureOf.push(openings.length - 1);
  };
  const paired = new Set<number>();
  // double doors: two leaves whose closed positions meet end to end, each hinged on a wall or column
  swings.forEach((w, i) => swings.forEach((v, j) => {
    if (j <= i || paired.has(i) || paired.has(j) || Math.abs(w.a.r - v.a.r) > 0.2 * Math.max(w.a.r, v.a.r)) return;
    for (const x of w.rad) for (const y of v.rad) if (!paired.has(i) && G.dist(x.e, y.e) <= 0.1 && G.dot(x.u, y.u) < -0.98 && w.hb !== v.hb) {
      paired.add(i); paired.add(j); leafClosure(w.a.c, v.a.c, w.hb, v.hb, [w.a.ref, v.a.ref], w.a.r + v.a.r);
    }
  }));
  // single leaves: the closed leaf ends on another wall or column within 0.2 m
  swings.forEach((w, i) => {
    if (paired.has(i)) return;
    const leaves: { u: P2; e: P2; fb: number }[] = [];
    for (const { u, e } of w.rad) { let fb = -1; for (let t = 0; t <= 0.2 && fb < 0; t += 0.01) fb = bodyAt(G.add(e, G.mul(u, t)), 0.005, w.hb); if (fb >= 0) leaves.push({ u, e, fb }); }
    if (leaves.length !== 1) return;   // both or neither radius ends on a jamb: not a doorway the swing can tell
    leafClosure(w.a.c, leaves[0].e, w.hb, leaves[0].fb, [w.a.ref], w.a.r);
  });
  const NAME_LAYER = /(iden|room|name|area|rm-?name|space)/i;
  const nameLayerExists = P.texts.some((t) => NAME_LAYER.test(t.layer) && !/dim/i.test(t.layer));
  const labelText = P.texts.filter((t) => t.text && !/dim/i.test(t.layer) && role(t.layer) !== 'furniture');
  const isSize = (s: string) => SIZE_RX.test(s) && !/[a-z]{3,}/i.test(s.replace(SIZE_RX, '')) || AREA_RX.test(s) && s.replace(AREA_RX, '').trim().length < 3;
  // a name: letters, not a size or level mark; a leading room-number line (tag) does not count towards its length
  const nameLike = (t: PText) => {
    const s = t.text.trim().replace(/^[A-Z]{0,3}[-.]?\d{1,4}[A-Z]?\s*\n/i, '');
    if ((s.match(/[A-Za-z؀-ۿ]/g) || []).length < 2 || isSize(s) || s.length > 60 || s.split(/\s+/).length > 8) return false;
    return !/\b(FFL|SSL|TOS|TOW|FL)\b/i.test(s) && !/\d\s*%|\b(SLOPES?|FALLS?|GRADIENT)\b/i.test(s) && !/^[+±-]?\s?\d/.test(s) && !/^(TRENCH|PIT|RAMP|SLOPE|OPENING ABOVE|MATCH ?LINE|ROUTE)\b/i.test(s);
  };
  const isName = (t: PText) => nameLike(t) && (nameLayerExists ? NAME_LAYER.test(t.layer) : true);
  // a room with no label on the name layers may still carry a plain name text (shafts, plant, rooms without a tag)
  const fallbackName = (t: PText) => { const b = t.layer.replace(/^.*\$0\$/, ''); return nameLike(t) && !/axis|grid|dim|level|lvl/i.test(b) && (role(t.layer) !== 'annotation' || /text|txt|note/i.test(b)); };
  // 5 rooms. First with every gap closed; a wide gap without a symbol between two rooms is an open-plan link (unless both
  // rooms carry their own name) and is
  // opened again; in an external wall it stays closed as an opening (overhead door, missing window …).
  // (before the rooms are first formed, so a door hung across a corridor does not leave a leak that makes a wide gap look
  // like a link between two named rooms)
  // doors hung across a corridor between two continuous walls (fire and smoke doors): no wall ends to pair, so the
  // opening search above misses them. The closed leaf runs from the hinge towards the swing end that has no leaf panel
  // drawn; it is carried to the wall it meets (up to 2.2 leaf widths: a double door), only from a hinge on a wall.
  {
    const solidNear = (p: P2, tol: number) => [...bgrid.near([p[0] - tol, p[1] - tol, p[0] + tol, p[1] + tol])].some((j) => bodies[j].kind !== 'closure' && inOrOn(p, bodies[j].ring, tol));
    const band = (a: P2, b: P2, t = 0.03): P2[] => { const dd = G.unit(G.sub(b, a)), n: P2 = [-dd[1] * t, dd[0] * t]; return [G.add(a, n), G.add(b, n), G.sub(b, n), G.sub(a, n)]; };
    let did = 0;
    for (const arc of doorArcs) {
      const sweep = arc.a1 - arc.a0; if (arc.r < 0.3 || arc.r > 1.6 || sweep < 1.2 || sweep > 1.95) continue;
      const H = arc.c, E = [arc.a0, arc.a1].map((t) => [H[0] + arc.r * Math.cos(t), H[1] + arc.r * Math.sin(t)] as P2);
      const leaf = (e: P2) => { const u = G.unit(G.sub(e, H)); return doorSegs.some((s) => { const v = G.unit(G.sub(s.b, s.a)); if (Math.abs(G.cross(u, v)) > 0.1) return false;
        const ta = G.dot(G.sub(s.a, H), u), tb = G.dot(G.sub(s.b, H), u); const off = Math.abs(G.cross(u, G.sub(s.a, H)));
        return off <= 0.08 && Math.abs(tb - ta) >= 0.6 * arc.r && Math.min(ta, tb) > -0.1 && Math.max(ta, tb) < arc.r + 0.1; }); };
      // the face the hinge sits on: the closed leaf leaves it square, the open leaf runs along it
      let face: P2 | null = null, fd = 0.25;
      for (const j of bgrid.near([H[0] - 0.25, H[1] - 0.25, H[0] + 0.25, H[1] + 0.25])) { if (bodies[j].kind === 'closure') continue; const rg = bodies[j].ring;
        for (let k = 0; k < rg.length; k++) { const p0 = rg[k], p1 = rg[(k + 1) % rg.length]; if (G.dist(p0, p1) < 0.03) continue; const dd = segDist(H, p0, p1); if (dd < fd) { fd = dd; face = G.unit(G.sub(p1, p0)); } } }
      if (!face) continue;
      const c0 = Math.abs(G.dot(G.unit(G.sub(E[0], H)), face)), c1 = Math.abs(G.dot(G.unit(G.sub(E[1], H)), face));
      let closedEnd: P2;
      if (c0 < 0.3 && c1 > 0.9) closedEnd = E[0]; else if (c1 < 0.3 && c0 > 0.9) closedEnd = E[1];
      else { const l0 = leaf(E[0]), l1 = leaf(E[1]); if (l0 === l1) continue; closedEnd = l0 ? E[1] : E[0]; }
      const u = G.unit(G.sub(closedEnd, H));
      // a door already in a wall opening found above is closed there
      const mid = G.add(H, G.mul(u, arc.r * 0.5));
      if (closures.some((q) => inOrOn(mid, q, 0.15) || inOrOn(H, q, 0.05))) continue;
      let hit = -1; for (let t = 0.5 * arc.r; t <= 2.2 * arc.r; t += 0.01) if (solidNear(G.add(H, G.mul(u, t)), 0.005)) { hit = t; break; }
      if (hit < 0) continue;
      let back = 0; for (let t = 0; t <= 0.25; t += 0.01) if (solidNear(G.sub(H, G.mul(u, t)), 0.005)) { back = t; break; }
      bodies.push({ id: 'DX' + ++did, kind: 'closure', ring: band(G.sub(H, G.mul(u, back + 0.01)), G.add(H, G.mul(u, hit + 0.01))), layer: '(door across)', refs: [arc.ref] });
    }
  }
  const solid = bodies.map((b) => G.mpFromRings([G.cleanRing(b.ring, 1e-5)]));
  const holesOf = (mp: G.MP) => G.mpRings(mp).flatMap((rs) => rs.slice(1)).filter((h) => Math.abs(G.signedArea(h)) >= 0.3);
  const first = holesOf(G.mpUnion([...solid, ...closures.map((q) => G.mpFromRings([q]))]));
  const roomNames = P.texts.filter((t) => t.text && isName(t));
  const tagged = (h: P2[]) => roomNames.some((t) => G.pointInRing(t.at, h));
  const reopen = new Set<number>(), external = new Set<string>(), alcove = new Set<number>();
  closures.forEach((q, ci) => {
    const op = openings[closureOf[ci]];
    if (op.type !== 'opening') return;
    const mid: P2 = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2], ax = G.unit(G.sub(op.b, op.a)), nn: P2 = [-ax[1], ax[0]];
    const off = op.thickness / 2 + 0.05;
    const side = (p: P2) => first.findIndex((h) => G.pointInRing(p, h));
    const s1 = side(G.add(mid, G.mul(nn, off))), s2 = side(G.add(mid, G.mul(nn, -off)));
    if (s1 < 0 || s2 < 0) { external.add(op.id); return; }
    if (op.width <= 1.6 || op.basis === 'cased opening (jamb marks)') return;
    // two rooms each with their own name on the drawing are separate rooms: the gap stays closed as a passage between them
    if (s1 !== s2 && tagged(first[s1]) && tagged(first[s2])) return;
    if (s1 !== s2) { reopen.add(ci); op.closed = false; }
  });
  // thermal zoning of unnamed spaces: an unnamed space open (no door, no glazing) onto exactly one named room, with no door
  // of its own, smaller than that room and open across at least half its front, is an alcove or recess of it and joins it;
  // an unnamed space with doors, reached through a narrow gap, or open
  // onto several rooms, is a space of its own (a lobby, a corridor)
  {
    const sides = closures.map((q, ci) => { const op = openings[closureOf[ci]]; const mid: P2 = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2], ax = G.unit(G.sub(op.b, op.a)), nn: P2 = [-ax[1], ax[0]], off = op.thickness / 2 + 0.05;
      const side = (p: P2) => first.findIndex((h) => G.pointInRing(p, h)); return [side(G.add(mid, G.mul(nn, off))), side(G.add(mid, G.mul(nn, -off)))]; });
    // a space drawn with a cross (two diagonals spanning it) is a shaft, lift well or void: never an alcove of its neighbour
    // (the cross may span a group of wells: each diagonal only has to run across most of this space)
    const crossed = (h: P2[]) => {
      let ux = 1, uy = 0, best = 0;
      for (let i = 0; i < h.length; i++) { const p = h[i], q = h[(i + 1) % h.length], L = G.dist(p, q); if (L > best) { best = L; ux = (q[0] - p[0]) / L; uy = (q[1] - p[1]) / L; } }
      const U = (p: P2) => p[0] * ux + p[1] * uy, V = (p: P2) => -p[0] * uy + p[1] * ux;
      const u0 = Math.min(...h.map(U)), u1 = Math.max(...h.map(U)), v0 = Math.min(...h.map(V)), v1 = Math.max(...h.map(V)), D = Math.hypot(u1 - u0, v1 - v0);
      const [x0, y0, x1, y1] = bbox(h), sg = new Set<number>();
      for (const q of P.segs) {
        if (Math.max(q.a[0], q.b[0]) < x0 || Math.min(q.a[0], q.b[0]) > x1 || Math.max(q.a[1], q.b[1]) < y0 || Math.min(q.a[1], q.b[1]) > y1) continue;
        const pa = [U(q.a), V(q.a)], du = U(q.b) - pa[0], dv = V(q.b) - pa[1], L = Math.hypot(du, dv);
        if (L < 0.6 * D || Math.abs(du) < 0.25 * L || Math.abs(dv) < 0.25 * L) continue;
        let t0 = 0, t1 = 1;   // clip to the space's oriented box
        for (const [p, d, lo, hi] of [[pa[0], du, u0, u1], [pa[1], dv, v0, v1]]) { const ta = (lo - p) / d, tb = (hi - p) / d; t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb)); }
        if ((t1 - t0) * L < 0.6 * D) continue;
        const tm = (t0 + t1) / 2; if (!G.pointInRing(G.add(q.a, G.mul(G.sub(q.b, q.a), tm)), h)) continue;
        sg.add(Math.sign(du * dv)); if (sg.size === 2) return true;
      }
      return false;
    };
    const info = new Map<number, { open: Map<number, number[]>; doors: number }>();
    const at = (u: number) => { let x = info.get(u); if (!x) { x = { open: new Map(), doors: 0 }; info.set(u, x); } return x; };
    sides.forEach(([a, b], ci) => { if (a < 0 || b < 0 || a === b) return; const op = openings[closureOf[ci]];
      for (const [u, v] of [[a, b], [b, a]]) { if (op.type === 'opening' && op.basis !== 'cased opening (jamb marks)') { const m = at(u).open; m.set(v, [...(m.get(v) || []), ci]); } else at(u).doors++; } });
    for (const [u, x] of info) {
      if (tagged(first[u]) || x.doors || x.open.size !== 1 || crossed(first[u])) continue;
      const [t, cis] = [...x.open][0];
      if (!tagged(first[t]) || Math.abs(G.signedArea(first[u])) > Math.abs(G.signedArea(first[t]))) continue;
      // an alcove is open across most of its front: an enclosed space reached through a narrow gap (a lift well behind its
      // door opening, a store) stays a space of its own
      const op0 = openings[closureOf[cis[0]]], ax = G.unit(G.sub(op0.b, op0.a)), pr = first[u].map((p) => G.dot(p, ax));
      if (cis.reduce((s, ci) => s + openings[closureOf[ci]].width, 0) < 0.5 * (Math.max(...pr) - Math.min(...pr))) continue;
      for (const ci of cis) { reopen.add(ci); alcove.add(ci); openings[closureOf[ci]].closed = false; }
    }
  }
  closures.forEach((q, i) => { if (!reopen.has(i)) bodies.push({ id: 'C' + (i + 1), kind: 'closure', ring: G.cleanRing(q, 1e-5), layer: '(opening)', refs: [] }); });
  // glazed partitions (office fronts): glass lines outside any wall opening separate rooms; a door between two glass runs,
  // or between glass and a wall, closes the front. Used for the room outlines only (windows and doors are found above).
  {
    const inClosure = (p: P2) => closures.some((q) => inOrOn(p, q, 0.02));
    const band = (a: P2, b: P2, t = 0.03): P2[] => { const d = G.unit(G.sub(b, a)), n: P2 = [-d[1] * t, d[0] * t]; return [G.add(a, n), G.add(b, n), G.sub(b, n), G.sub(a, n)]; };
    const free = glazSegs.filter((s) => G.dist(s.a, s.b) >= 0.3 && !inClosure([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]));
    let gid = 0;
    // a glass run stopping just short of a wall or column (mullion offset, cladding line): its end is carried up to 0.15 m
    // along the run to the solid it meets, so the corner closes
    const solidAt = (p: P2) => [...bgrid.near([p[0] - 0.01, p[1] - 0.01, p[0] + 0.01, p[1] + 0.01])].some((j) => bodies[j].kind !== 'closure' && inOrOn(p, bodies[j].ring, 0.002));
    // ... or across a mullion gap (up to 0.25 m) to the next glass line of the same run
    const reachOut = (p: P2, d: P2) => {
      for (let t = 0; t <= 0.35; t += 0.005) if (solidAt(G.add(p, G.mul(d, t)))) return t;
      let best = 0;
      for (const o of free) for (const e of [o.a, o.b]) { const v = G.sub(e, p), t = G.dot(v, d); if (t > 0.001 && t <= 0.25 && Math.abs(G.cross(d, v)) < 0.03 && (!best || t < best)) best = t; }
      return best;
    };
    for (const s of free) {
      const u = G.unit(G.sub(s.b, s.a));
      const a2 = G.add(s.a, G.mul(u, -reachOut(s.a, G.mul(u, -1)))), b2 = G.add(s.b, G.mul(u, reachOut(s.b, u)));
      bodies.push({ id: 'GZ' + ++gid, kind: 'closure', ring: band(a2, b2), layer: '(glazed partition)', refs: [s.ref] });
    }
    // door gaps along a glass run: from each glass end, along the run, up to 2.0 m to the next glass line or wall, with a
    // door swing centred near the gap
    for (const s of free) for (const [p, q] of [[s.a, s.b], [s.b, s.a]] as [P2, P2][]) {
      const d = G.unit(G.sub(p, q));
      let best = Infinity;
      for (const o of free) if (o !== s) for (const e of [o.a, o.b]) { const v = G.sub(e, p), t = G.dot(v, d); if (t > 0.05 && t <= 2.0 && Math.abs(G.cross(d, v)) < 0.08) best = Math.min(best, t); }
      for (const j of bgrid.near(bbox([p, G.add(p, G.mul(d, 2.0))]))) { if (bodies[j].kind === 'column' || bodies[j].kind === 'closure') continue;
        for (let t = 0.05; t <= 2.0; t += 0.05) if (inOrOn(G.add(p, G.mul(d, t)), bodies[j].ring, 0.01)) { best = Math.min(best, t); break; } }
      if (!Number.isFinite(best) || best < 0.1) continue;
      const end = G.add(p, G.mul(d, best)), mid = G.add(p, G.mul(d, best / 2));
      if (!doorArcs.some((a) => G.dist(a.c, mid) <= best / 2 + 0.15 && a.r >= 0.35 * best && a.r <= 1.15 * best)) continue;
      bodies.push({ id: 'GZ' + ++gid, kind: 'closure', ring: band(p, end), layer: '(door in glazed partition)', refs: [s.ref] });
    }
  }
  let polys: P2[][][];
  const holeList: { ring: P2[]; area: number; poly: number; virtual?: ArchRoom['virtual'] }[] = [];
  let islandsOf: number[][];
  const placed = new Map<string, P2>();   // v2: labels read inside the space their text covers (insertion point in a wall)
  let topo: { decisions: { sep: string; active: boolean; margin: number }[]; seps: Separator[] } | null = null;
  if (o.engine === 'v2' || o.engine === 'v2-parity') {
    const parity = o.engine === 'v2-parity';
    // walls with weak evidence (not on a wall layer, or thinner than half the floor's thinnest wall mode) may be
    // reconsidered: kept unless the rooms argue against them (o.reconsider = the cost of removing one; off by default)
    const rc = o.reconsider ?? (globalThis as any).__BM_RECONSIDER__;
    const tMin = modes.length ? Math.min(...modes.map((m) => m.t)) : 0;
    const weak = (b: ArchBody) => rc != null && !parity && b.kind === 'wall' && (role(b.layer) !== 'wall' || (b.thickness != null && b.thickness < 0.5 * tMin));
    const solids = bodies.filter((b) => b.kind !== 'closure' && !weak(b)).map((b) => ({ id: b.id, ring: G.cleanRing(b.ring, 1e-5), kind: (b.kind === 'column' ? 'column' : 'wall') as 'wall' | 'column' }));
    const seps: Separator[] = [];
    for (const b of bodies) if (weak(b)) seps.push({ id: b.id, ring: G.cleanRing(b.ring, 1e-5), kind: 'weak-wall', cost: -Number(rc), why: 'wall with weak evidence (' + b.layer + ')' });
    closures.forEach((q, ci) => { const op = openings[closureOf[ci]], open = reopen.has(ci);
      const kind: Separator['kind'] = op.type === 'door' ? 'door' : op.type === 'window' ? 'window' : op.basis === 'cased opening (jamb marks)' ? 'cased' : 'opening';
      const cost = parity ? (open ? 10 : -10) : kind === 'door' || kind === 'window' ? -2 : kind === 'cased' ? -1 : external.has(op.id) ? -1
        // a gap of doorway width is a doorway even without a symbol; a wider one is evidence of an open-plan link, the
        // more so the wider it is
        // an unnamed recess open across most of its front onto one larger named room (no door of its own) is evidence for
        // an alcove of that room, also through a doorway-wide gap
        : alcove.has(ci) ? 0.5 : op.width <= 1.6 ? -1 : 0.25 + 0.25 * Math.min(op.width, 4);
      seps.push({ id: 'C' + (ci + 1), ring: G.cleanRing(q, 1e-5), kind, cost, why: op.basis }); });
    for (const b of bodies) if (b.kind === 'closure' && !/^C\d/.test(b.id)) seps.push({ id: b.id, ring: G.cleanRing(b.ring, 1e-5), kind: b.layer === '(glazed partition)' ? 'glazed' : b.layer === '(door across)' ? 'leaf' : 'door', cost: parity ? -10 : -2, why: b.layer });
    const ext = (t: PText): P2[] => { const ls = t.text.trim().split(/\r?\n/), h = t.h > 0 ? t.h : 0.25, w = 0.6 * h * Math.max(...ls.map((l) => l.length)), y0 = t.at[1] - (ls.length - 1) * 1.5 * h - 0.2 * h;
      return [[t.at[0] - 0.5 * w, y0], [t.at[0] + w, y0], [t.at[0] + w, t.at[1] + h], [t.at[0] - 0.5 * w, t.at[1] + h]]; };
    // one identity per room: a room number, and a name written near a number (within 1.5 m) is that number's; a name
    // without a number is its own identity, shared only with the same text written within 3 m (one label written twice:
    // two "OPEN TO BELOW" or "CORRIDOR" texts further apart are two spaces)
    const rt = roomTags(), byRef = new Map(P.texts.map((t) => [t.ref, t] as const));
    const tl: TLabel[] = rt.map((t) => { const pt = byRef.get(t.ref); return { id: t.ref, at: t.at, text: '#' + t.text, box: pt ? ext(pt) : undefined, room: true }; });
    const tagRef = new Set(rt.map((t) => t.ref));
    for (const t of labelText) { if (!isName(t) || tagRef.has(t.ref)) continue;
      const first = t.text.trim().split(/\r?\n/)[0].trim();
      let id = isRoomNo(first) ? '#' + first : '', bd = 1.5;
      if (!id) for (const g of rt) { const d = blockDist(t, g.at); if (d < bd) { bd = d; id = '#' + g.text; } }
      if (!id) { const u = t.text.trim().toUpperCase(), twin = tl.find((l) => l.text.startsWith(u + '@') && G.dist(l.at, t.at) <= 3); id = twin ? twin.text : u + '@' + t.ref; }
      tl.push({ id: t.ref, at: t.at, text: id, box: ext(t), room: true }); }
    // implied-boundary cuts stay with the partitioner below (its shape and stated-area evidence chooses better, measured
    // on the dev set); the solver decides the openings
    const sol = solveRooms(solids, seps, tl, { cuts: false });
    o.debug?.('topology', { solids, seps, labels: tl, solution: sol });
    tl.forEach((l, i) => { const p = sol.labelAt[i]; if (p && (p[0] !== l.at[0] || p[1] !== l.at[1])) placed.set(l.id, p); });
    topo = { decisions: sol.decisions, seps: sol.seps };
    // each region polygon is a "hole" (an enclosed area, as in v1); each of its inner rings an island inside it (as the
    // outline of a solid, CCW)
    polys = []; islandsOf = [];
    for (const r of sol.regions) for (const rs of r.rings) {
      // inferred boundaries the solver chose (continuations of wall faces), kept as virtual divisions as in v1
      const virtual = r.cuts.map((c) => ({ id: c.id, a: c.a, b: c.b, origin: 'virtual-division' as const, sourceRefs: r.labels, confidence: Math.max(0.3, Math.min(0.9, 0.5 + 0.2 * c.margin)), inferred: true }));
      holeList.push({ ring: G.cleanRing(rs[0], 1e-4), area: Math.abs(G.signedArea(rs[0])), poly: -1, ...(virtual.length ? { virtual } : {}) });
      islandsOf.push(rs.slice(1).map((h) => { polys.push([h.slice().reverse()]); return polys.length - 1; }));
    }
    // decisions changed by the evidence (v2 only): reported for review with their margins
    if (!parity) { const kindOf = new Map(sol.seps.map((x) => [x.id, x] as const));
      const ch = sol.decisions.filter((d) => { const s = kindOf.get(d.sep)!; return s.kind !== 'virtual' && (s.cost < 0) !== d.active; });
      if (ch.length) findings.push({ severity: 'info', code: 'topology-decisions', message: `${ch.length} openings were decided by the room labels around them (${ch.slice(0, 6).map((d) => d.sep + (d.active ? ' closed' : ' left open')).join(', ')}${ch.length > 6 ? ', …' : ''}).`, source: src('-'), resolved: 'auto' }); }
  } else {
    const union = G.mpUnion(bodies.map((b) => G.mpFromRings([G.cleanRing(b.ring, 1e-5)])));
    polys = G.mpRings(union);
    polys.forEach((rs, pi) => rs.slice(1).forEach((h) => holeList.push({ ring: G.cleanRing(h, 1e-4), area: Math.abs(G.signedArea(h)), poly: pi })));
    islandsOf = holeList.map(() => [] as number[]);
  }
  // bounding boxes only skip points that cannot be inside (same result, without testing every pair on large floors)
  const inBB = (q: P2, b: number[]) => q[0] >= b[0] - 1e-9 && q[0] <= b[2] + 1e-9 && q[1] >= b[1] - 1e-9 && q[1] <= b[3] + 1e-9;
  const holeBB = holeList.map((h) => bbox(h.ring));
  if (!topo) polys.forEach((rs, pi) => {
    const p0 = rs[0][0];
    let best = -1, ba = Infinity;
    holeList.forEach((h, hi) => { if (h.poly !== pi && h.area < ba && inBB(p0, holeBB[hi]) && G.pointInRing(p0, h.ring)) { best = hi; ba = h.area; } });
    if (best >= 0) islandsOf[best].push(pi);
  });
  const rooms: ArchRoom[] = [];
  // labels written outside their room with a leader line are read where the leader ends
  // a point inside an enclosed area big enough to be a room (not a cavity, not inside an island)
  const roomish = (p: P2) => holeList.some((h, hi) => h.area >= 1.5 && inBB(p, holeBB[hi]) && G.pointInRing(p, h.ring) && !islandsOf[hi].some((pi) => G.pointInRing(p, polys[pi][0])));
  const leaderMoves = settleMoves(followLeaders(roomTags(), labelText, P.segs, { annotation: (l) => role(l) === 'annotation' || NAME_LAYER.test(l) }), roomish);
  const movedAt = movedPositions(leaderMoves, labelText);
  for (const [ref, p] of placed) if (!movedAt.has(ref)) movedAt.set(ref, p);
  const tagList = roomTags().map((t) => (movedAt.has(t.ref) ? { ...t, at: movedAt.get(t.ref)! } : t));
  const labelTextM = labelText.map((t) => (movedAt.has(t.ref) ? { ...t, at: movedAt.get(t.ref)! } : t));
  if (leaderMoves.length) findings.push({ severity: 'info', code: 'leader-labels', message: `${leaderMoves.length} room labels written outside their rooms were read at the end of their leader lines (${leaderMoves.slice(0, 6).map((m) => m.tag).join(', ')}${leaderMoves.length > 6 ? ', …' : ''}).`, source: src('-'), resolved: 'auto' });
  let slivers = 0;
  holeList.forEach((h, hi) => {
    if (h.area < 0.3) return;
    const isl = islandsOf[hi].map((pi) => polys[pi]);
    const holes = isl.filter((rs) => Math.abs(G.signedArea(rs[0])) >= 2).map((rs) => G.cleanRing(rs[0], 1e-4, false));
    const columns = isl.filter((rs) => Math.abs(G.signedArea(rs[0])) < 2).map((rs) => rs[0]);
    const inRoom = (p: P2) => inBB(p, holeBB[hi]) && G.pointInRing(p, h.ring) && !holes.some((x) => G.pointInRing(p, x));
    let named = labelTextM.filter((t) => inRoom(t.at) && isName(t));
    if (!named.length && nameLayerExists) named = labelTextM.filter((t) => inRoom(t.at) && fallbackName(t));
    // an unlabelled sliver (wall cavity, small duct space between walls) is not a room
    if (!named.length && h.area < 1.5) { slivers++; return; }
    // an unnamed long strip between parallel lines (ramp edges, route lines, trenches) is not a room
    { const per = G.perimeter(h.ring), wd = (2 * h.area) / per; if (!named.length && wd < 1.3 && per / 2 > 15) { slivers++; return; } }
    const labels: RoomLabel[] = [
      ...pairTags(named, tagList.filter((t) => inRoom(t.at))),
      ...P.texts.filter((t) => role(t.layer) !== 'furniture' && inRoom(t.at) && isSize(t.text)).map((t) => ({ text: t.text.trim(), at: t.at, ref: t.ref, kind: 'size' as const })),
    ];
    const c = G.centroid(h.ring);
    rooms.push({ id: 'R' + Math.round(c[0] * 100).toString(36) + '_' + Math.round(c[1] * 100).toString(36), ring: G.cleanRing(h.ring, 1e-4), holes, labels, columns, ...(h.virtual ? { virtual: h.virtual } : {}) });
  });
  // a lift, shaft or riser tag written beside its small enclosure (in the lobby in front of the shaft) belongs to that
  // enclosure: moved when the room it fell in carries other tags too, to the nearest untagged room up to 25 m², 2.5 m away
  {
    const SHAFT = /\b(LIFTS?|ELEV(ATOR)?S?|SHAFTS?|RISERS?|DUCTS?|DUMB ?WAITER|HOIST|M\.?E\.?P|PLUMBING SHAFT)\b/i;
    const ringDist = (p: P2, r: P2[]) => { let m = Infinity; for (let k = 0; k < r.length; k++) m = Math.min(m, segDist(p, r[k], r[(k + 1) % r.length])); return m; };
    for (const R of rooms) {
      const nm = R.labels.filter((l) => l.kind === 'name'); if (nm.length < 2) continue;
      for (const l of nm.filter((x) => SHAFT.test(x.text))) {
        let best: ArchRoom | null = null, bd = 2.5;
        for (const S of rooms) { if (S === R || S.labels.some((x) => x.kind === 'name') || Math.abs(G.signedArea(S.ring)) > 25) continue;
          const dd = ringDist(l.at, S.ring); if (dd < bd) { bd = dd; best = S; } }
        if (best) { best.labels.push(l); R.labels.splice(R.labels.indexOf(l), 1); }
      }
    }
  }
  // an enclosure holding several room tags, divided by a screen, stub or column line that stops short of the opposite
  // wall: divided along the continuation of that element; each implied boundary is reported for confirmation
  {
    const out: ArchRoom[] = []; const names: string[] = [];
    for (const R of rooms) {
      const inR = (p: P2) => G.pointInRing(p, R.ring) && !R.holes.some((x) => G.pointInRing(p, x));
      const tg = tagList.filter((t) => inR(t.at)), uniq = tg.filter((t, i) => tg.findIndex((u) => u.text === t.text) === i);
      // a size or area tag printed beside a room tag (within 2.5 m, the nearest one) is evidence for where that room ends
      const sizes = R.labels.filter((l) => l.kind === 'size').map((l) => ({ at: l.at, a: sizeArea(l.text) })).filter((x): x is { at: P2; a: number } => !!x.a);
      const areas = uniq.map((t) => { let b: { d: number; a: number } | null = null; for (const z of sizes) { const d = G.dist(z.at, t.at); if (d <= 2.5 && (!b || d < b.d)) b = { d, a: z.a }; } return b?.a; });
      const parts = uniq.length >= 2 ? partitionByCuts([R.ring, ...R.holes], uniq.map((t) => t.at), { areas, maxCut: 8 }) : null;
      if (uniq.length >= 2) o.debug?.('partition', { rings: [R.ring, ...R.holes], tags: uniq, parts });
      if (!parts) { out.push(R); continue; }
      names.push(uniq.map((t) => t.text).join('/'));
      // each inferred cut is kept on both parts with one id, its endpoints and the tags that called for it, so the
      // builder can tell this boundary from a drawn wall all the way to the export
      const vb = (a: P2, b: P2) => { const k = [a, b].map((p) => p.map((x) => Math.round(x * 1000)).join(',')).sort().join('|'); return { id: 'VB' + k.split('').reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261).toString(36), a, b, origin: 'virtual-division' as const, sourceRefs: [...new Set(uniq.map((t) => t.ref))], confidence: 0.6, inferred: true }; };
      for (const pt of parts) {
        const rs = pt.rings, inP = (p: P2) => G.pointInRing(p, rs[0]) && !rs.slice(1).some((x) => G.pointInRing(p, x)), c = G.centroid(rs[0]);
        out.push({ id: 'R' + Math.round(c[0] * 100).toString(36) + '_' + Math.round(c[1] * 100).toString(36), ring: rs[0], holes: rs.slice(1), labels: R.labels.filter((l) => inP(l.at)), columns: R.columns.filter((q) => inP(q[0])), virtual: [...(R.virtual || []), ...pt.cuts.map((x) => vb(x.a, x.b))] });
      }
    }
    rooms.splice(0, rooms.length, ...out);
    if (names.length) findings.push({ severity: 'warning', code: 'implied-boundary', message: `${names.length} enclosures holding several room tags were divided where a screen, wall end or column line stops short of the opposite wall (${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}). Check these boundaries.`, source: src('-') });
  }
  if (slivers) findings.push({ severity: 'info', code: 'slivers', message: `${slivers} enclosed spaces without a name: under 1.5 m² (cavities between walls, small ducts) and unnamed long strips (ramp or route lines) were not modelled as rooms.`, source: src('-'), resolved: 'auto' });
  const tags = tagList;
  const outside: RoomLabel[] = labelText.filter((t) => isName(t) && !rooms.some((r) => G.pointInRing(t.at, r.ring))).map((t) => ({ text: t.text.trim(), at: t.at, ref: t.ref, kind: 'name' }));

  // ---------- importer output ----------
  const rawRooms: RawRoom[] = rooms.map((r) => {
    const raw: RawRoom = { ref: { file, entity: 'arch:' + r.id, layer: '(detected)' }, floorKey, ring: r.ring, holes: r.holes, labels: r.labels, ...(r.virtual?.length ? { virtual: r.virtual } : {}) };
    nameRoom(raw);
    return raw;
  });
  for (const r of rawRooms) roomFindings(r, findings, file);
  // two or more room numbers in one enclosed area: nothing is drawn between them (an open-plan zone, or a partition or
  // room separation line missing from the drawing); kept as one room and reported, never split by guesswork
  { const tagSet = new Set(tagList.map((t) => t.text));
    for (const r of rooms) {
      const nums = [...new Set(r.labels.filter((l) => l.kind === 'name').map((l) => l.text.split('\n')[0].trim()).filter((t) => tagSet.has(t)))];
      if (nums.length > 1) findings.push({ severity: 'warning', code: 'rooms-undivided', message: `Room numbers ${nums.join(', ')} are in one enclosed area: no wall or room boundary is drawn between them (open plan, or a partition or room separation line missing from the drawing). Modelled as one room. To separate them, draw the partition or boundary in the drawing, or export from Revit as gbXML or IFC, which carries the room boundaries.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id) });
    } }
  for (const r of rooms) if (r.columns.length) findings.push({ severity: 'info', code: 'columns-in-room', message: `${r.columns.length} free-standing column${r.columns.length > 1 ? 's' : ''} inside; floor area is gross of columns.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id), resolved: 'auto' });
  const rawOpenings: RawOpening[] = [];
  for (const op of openings) {
    if (!op.closed) {
      findings.push({ severity: 'info', code: 'open-gap', message: `Opening ${op.width.toFixed(2)} m wide without a door or window symbol was left open (rooms on both sides are one zone).`, source: src(op.id, op.basis) });
      continue;
    }
    const at: P2 = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2], ax = G.unit(G.sub(op.b, op.a));
    rawOpenings.push({ ref: { file, entity: op.id, layer: '(detected)', note: op.basis }, floorKey, type: op.type === 'opening' ? 'passage' : op.type, at, dir: ax, width: op.width });
    if (op.type === 'opening' && external.has(op.id)) findings.push({ severity: 'warning', code: 'external-gap', message: `Opening ${op.width.toFixed(2)} m wide in an external wall has no door leaf or glazing (${op.basis}); modelled as an open passage. Confirm whether it is a door or open to outdoors, and its height.`, source: src(op.id, op.basis) });
    else if (op.type === 'opening' && op.basis === 'cased opening (jamb marks)') { /* drawn deliberately: nothing to report */ }
    else if (op.type === 'opening' && op.width <= 1.6) findings.push({ severity: 'info', code: 'doorway-no-symbol', message: `Gap ${op.width.toFixed(2)} m wide with no door symbol was closed as a doorway.`, source: src(op.id, op.basis), resolved: 'auto' });
    if (op.type === 'window' && op.width >= 3) findings.push({ severity: 'warning', code: 'wide-glazing', message: `Glazing ${op.width.toFixed(2)} m wide: confirm the head height, or whether it is a full-height curtain wall.`, source: src(op.id, op.basis) });
  }
  // glazing that is in no opening (windows drawn over a continuous wall)
  const covered = (s: PSeg) => openings.some((op) => segDist([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], op.a, op.b) < Math.max(0.3, op.thickness));
  const stray = glazSegs.filter((s) => G.dist(s.a, s.b) > 0.3 && !covered(s));
  if (stray.length) findings.push({ severity: 'warning', code: 'glazing-unplaced', message: `${stray.length} glazing line${stray.length > 1 ? 's are' : ' is'} not in a wall opening; those windows are not in the model.`, source: src(stray.slice(0, 5).map((s) => s.ref).join(',')) });
  for (const t of outside) findings.push({ severity: 'warning', code: 'label-outside', message: `"${t.text}" is not inside an enclosed room: an outdoor area, or a room whose walls do not close.`, source: src(t.ref) });
  if (!rooms.length) findings.push({ severity: 'error', code: 'no-rooms', message: `${file}: walls were found but they enclose no rooms.`, source: src('-') });

  const arch: ArchFloor = { floorKey, file, units: o.units, layers, thicknesses: modes, bodies, openings, rooms, outside, tags };
  arch.profile = draftingProfile(P, arch);
  return { rooms: rawRooms, openings: rawOpenings, arch, findings, maxWall: tMax };

  // a room number written as its own text next to the name (GF038 under ATRIUM LOBBY) is one label with it
  // one label written as separate text lines (each line its own entity, stacked one text line apart and aligned) is one
  // label: its lines are joined top to bottom when the block carries exactly one room number (a room tag); unnumbered
  // labels close together in an open space (zones, equipment) stay separate
  function stackLines(ts: PText[], NUMLINE: RegExp): PText[] {
    if (ts.length < 2) return ts;
    const s = [...ts].sort((a, b) => b.at[1] - a.at[1]), out: PText[][] = [];
    const hOf = (t: PText) => (t.h > 0 ? t.h : 0.25), tagLine = (t: PText) => !/[a-z:=·]/.test(t.text) && t.text.trim().split(/\r?\n/).every((l) => l.trim().split(/\s+/).length <= 4), numbered = (g: PText[]) => g.filter((t) => NUMLINE.test(t.text.trim().split(/\r?\n/)[0].trim())).length;
    for (const t of s) {
      const g = out.find((g) => { const u = g[g.length - 1], h = Math.max(hOf(u), hOf(t)), dy = u.at[1] - t.at[1];
        return tagLine(u) && tagLine(t) && dy >= 0 && dy <= 2.2 * h && Math.abs(u.at[0] - t.at[0]) <= 4 * h && numbered([...g, t]) <= 1; });
      if (g) g.push(t); else out.push([t]);
    }
    // the room number line first (as in a single-entity tag), then the name lines in reading order
    const join = (g: PText[]) => { const l = g.flatMap((t) => t.text.trim().split(/\r?\n/).map((x) => x.trim())); return [...l.filter((x) => NUMLINE.test(x)), ...l.filter((x) => !NUMLINE.test(x))].join('\n'); };
    // a block without any room number is not a tag: its lines stay separate labels
    return out.flatMap((g) => (g.length === 1 ? [g[0]] : !numbered(g) ? g : [{ ...g[0], text: join(g), ref: g.map((t) => t.ref).join(',') }]));
  }
  // distance from a point to a text block of several lines (lines run down from the insertion point, about 1.5 heights apart)
  function blockDist(t: PText, p: P2) { const k = t.text.trim().split(/\r?\n/).length, h = t.h > 0 ? t.h : 0.25, y0 = t.at[1] - (k - 1) * 1.5 * h;
    return Math.hypot(t.at[0] - p[0], p[1] > t.at[1] ? p[1] - t.at[1] : p[1] < y0 ? y0 - p[1] : 0); }
  function pairTags(named: PText[], tagsIn: RoomLabel[]): RoomLabel[] {
    const NUMLINE = { test: isRoomNo };
    const names = named.filter((t) => !NUMLINE.test(t.text.trim())).map((t) => ({ ...t, text: t.text.trim() }));
    const nums = tagsIn.filter((t) => !names.some((n) => n.text.split(/\r?\n/)[0].trim() === t.text));
    const taken = new Set<number>(), lone: RoomLabel[] = [];
    for (const n of nums) {
      let bi = -1, bd = 1.5;
      names.forEach((t, i) => { const dd = blockDist(t, n.at); if (!taken.has(i) && dd < bd && !NUMLINE.test(t.text.split('\n')[0])) { bd = dd; bi = i; } });
      if (bi >= 0) { taken.add(bi); names[bi] = { ...names[bi], text: n.text.trim() + '\n' + names[bi].text, ref: n.ref + ',' + names[bi].ref }; }
      else lone.push({ text: n.text.trim(), at: n.at, ref: n.ref, kind: 'name' });
    }
    // numbers first, then the lines of one tag: a tag's number is often its own text, joined to the nearest line above
    return [...stackLines(names, NUMLINE).map((t) => ({ text: t.text, at: t.at, ref: t.ref, kind: 'name' as const })), ...lone];
  }
  // room-number tags: a text on the name layers that is a room number, or a label whose first line is one; the same number
  // written twice close together (tag and plain text) counts once
  function roomTags(): RoomLabel[] {
    const NUMLINE = { test: isRoomNo };
    const out: RoomLabel[] = [];
    const seen = new Map<string, P2[]>();
    for (const t of P.texts) {
      if (!t.text || (nameLayerExists ? !NAME_LAYER.test(t.layer) : role(t.layer) === 'annotation' && !/text|txt|note/i.test(t.layer)) || /dim|axis|grid|level/i.test(t.layer)) continue;
      const first = t.text.split(/\r?\n|\\P/)[0].trim();
      if (!NUMLINE.test(first) || /^\d{1,2}$/.test(first)) continue;
      const same = seen.get(first);
      if (same?.some((a) => G.dist(a, t.at) < 1.5)) continue;
      if (same) same.push(t.at); else seen.set(first, [t.at]);
      out.push({ text: first, at: t.at, ref: t.ref, kind: 'name' });
    }
    if (nameLayerExists) return out;
    // no room-name layer: numbers on general text layers count only as a numbering scheme (three or more of the same form,
    // e.g. 101, 102, 103), not one-off sheet numbers, levels or dates
    const shape = (t: string) => t.toUpperCase().replace(/\d/g, '9');
    const n = new Map<string, number>(); for (const t of out) n.set(shape(t.text), (n.get(shape(t.text)) || 0) + 1);
    return out.filter((t) => (n.get(shape(t.text)) || 0) >= 3);
  }
  function empty(): DetectResult { return { rooms: [], openings: [], findings, maxWall: 0, arch: { floorKey, file, units: o.units, layers, thicknesses: [], bodies: [], openings: [], rooms: [], outside: [] } }; }
}

// a ring polygon (outer + holes) as two simple halves: cut along a vertical line through the first hole
function cutRing(rs: P2[][]): G.MP {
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
export function nameRoom(r: RawRoom) {
  const labels = r.labels || [];
  let nm = labels.filter((l) => l.kind === 'name').sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]);
  // a room holding a proper name label (recognised, or a short capitalised title): notes, remarks and title-block marks
  // printed inside it are not names
  const known = (t: string) => classifySpace(t).cat.id !== 'other';
  const note = (t: string) => /[a-z]/.test(t) || t.replace(/\([^)]*\)?/g, ' ').replace(/\//g, ' ').trim().split(/\s+/).length > 3 || /[·:=]|\bCC BY\b|NOT FOR CONSTRUCTION|\bORIGIN \(/i.test(t);
  if (nm.length > 1 && nm.some((l) => known(l.text) || !note(l.text))) nm = nm.filter((l) => known(l.text) || !note(l.text));
  if (nm.length) { const L = parseLabel(nm.map((l) => l.text)); r.number = L.number;
    // several labels in one room: names joined (each label parsed on its own, so tag numbers stay out of the name)
    // the same name written twice (a tag and a plain text, or with different spacing) is listed once
    const key = (s: string) => s.replace(/[^A-Za-z0-9؀-ۿ]/g, '').toUpperCase();
    const parts = nm.map((l) => parseLabel([l.text]).name).filter((s): s is string => !!s);
    const uniq = parts.filter((s, i) => !parts.some((o, j) => j !== i && key(o).includes(key(s)) && (key(o) !== key(s) || j < i)));
    // a part ending in '/' or '-' continues on the next line ("ICU/" + "SECURITY/" + "ACCESS" reads ICU/SECURITY/ACCESS)
    const joined = uniq.reduce((a, s) => (!a ? s : /[/-]$/.test(a) ? a + s : a + ' / ' + s), '');
    r.name = nm.length > 1 ? joined || undefined : L.name; r.labelRef = { file: r.ref.file, entity: nm.map((l) => l.ref).join(','), layer: 'label' }; }
  else { r.name = undefined; r.number = undefined; r.labelRef = undefined; }
  const sz = labels.filter((l) => l.kind === 'size');
  r.nominal = undefined;
  if (sz.length === 1 && nm.length <= 1) { const a = sizeArea(sz[0].text); if (a) r.nominal = { area: a, text: sz[0].text, ref: sz[0].ref }; }
}
export function roomFindings(r: RawRoom, out: RawImport['findings'], file: string) {
  const nm = (r.labels || []).filter((l) => l.kind === 'name');
  const area = G.ringsArea([r.ring, ...(r.holes || [])]);
  const src = { file, entity: r.ref.entity };
  if (nm.length > 1) out.push({ severity: 'warning', code: 'merged-rooms', message: `${nm.map((l) => l.text).join(', ')} are not separated by walls in the drawing and form one zone of ${area.toFixed(1)} m². Split it in the plan if they are separate rooms.`, roomRef: r.ref.entity, source: src });
  else if (!nm.length && area >= 2) out.push({ severity: 'info', code: 'unnamed', message: `Enclosed area of ${area.toFixed(1)} m² has no room name.`, roomRef: r.ref.entity, source: src });
  if (r.nominal) {
    const dev = (area - r.nominal.area) / r.nominal.area;
    if (Math.abs(dev) > 0.1) out.push({ severity: 'warning', code: 'size-tag', message: `Area ${area.toFixed(2)} m² differs from the size tag ${r.nominal.text} (${r.nominal.area.toFixed(2)} m²) by ${(dev * 100).toFixed(0)} %.`, roomRef: r.ref.entity, source: { file, entity: r.nominal.ref } });
  }
}
