// Topology room solver (v2 engine, Phase 1).
//
// Spaces are regions of a planar arrangement built from every solid outline (wall bodies, columns) and every candidate
// separator (opening closures, door leaves, glazed partition bands, wall-line continuations). A face is solid when it
// lies in a solid; a separator's faces are solid only while the separator is active. A configuration (which separators
// are active) never re-nodes the plan: regions are connected space faces, found by union-find.
//
// Mandatory constraints: solids are never space; a space touching the outside of the drawing is not a room.
// Weighted evidence (each with its own cost, never forced): a separator's own evidence (door or window symbol, jamb
// marks, a wall-line continuation, a doorless gap), and per region the room labels it holds (one name per room is
// expected; legitimate exceptions — open-plan zones, unnamed lobbies — cost something, they are not forbidden).
// The solver is a local search (flip one separator at a time while the total cost falls). Every decision keeps its
// margin (the cost of flipping it in the final state) so weak decisions can be routed to AI investigation or the
// engineer, and every region its alternatives.
import type { P2 } from '../types';
import * as G from '../geom';
import { buildArrangement, faceRings, type Arrangement, type InEdge, type EdgeKind } from './arrangement';

export interface Solid { id: string; ring: P2[]; kind: EdgeKind }
export type SepKind = 'door' | 'window' | 'cased' | 'opening' | 'leaf' | 'glazed' | 'continuation' | 'virtual';
export interface Separator { id: string; ring: P2[]; kind: SepKind; cost: number; why?: string }   // cost < 0: evidence for a boundary
export interface Label { id: string; at: P2; text: string; box?: P2[]; room: boolean }               // room: a room name or number (not a size or note)
export interface SolveOpts { minRoom?: number; unnamedCost?: number; unnamedDoorCost?: number; mergeCost?: number; lostCost?: number; maxPasses?: number }
export interface Decision { sep: string; active: boolean; margin: number }
export interface SolvedRegion { faces: number[]; area: number; labels: string[]; rings: P2[][][]; seps: string[] }
export interface Solution {
  A: Arrangement; regions: SolvedRegion[]; decisions: Decision[]; cost: number;
  faceKind: Int8Array;          // 0 space, 1 solid, 2 separator
  faceSeps: number[][];         // separators covering each face
  labelAt: (P2 | null)[];       // per label: where it is read (its own point, or inside the face its extent overlaps most); null when in no space
}

// lostCost: a named space that opens onto the outside of the drawing is lost as a room (the costliest outcome)
// unnamedCost stays below a doorway's evidence (1): unnamed enclosed spaces (stores, shafts, voids) are legitimate rooms;
// it only tips wide doorless gaps (alcoves of a named room)
const DEF: Required<SolveOpts> = { minRoom: 1.5, unnamedCost: 0.75, unnamedDoorCost: 0.1, mergeCost: 1.5, lostCost: 4, maxPasses: 6 };

export function solveRooms(solids: Solid[], seps: Separator[], labels: Label[], o: SolveOpts = {}): Solution {
  const opt = { ...DEF, ...o };
  const edges: InEdge[] = [];
  const ringEdges = (r: P2[], kind: EdgeKind, src: string, optional: boolean) => { for (let i = 0; i < r.length; i++) edges.push({ a: r[i], b: r[(i + 1) % r.length], kind, src, optional }); };
  solids.forEach((s) => ringEdges(s.ring, s.kind, s.id, false));
  seps.forEach((s) => ringEdges(s.ring, 'gap', s.id, true));
  const A = buildArrangement(edges);
  const F = A.faces.length;

  // ---- face classification by an interior point ----
  const rings = A.faces.map((_, f) => (f ? faceRings(A, f) : []));
  const fbox = rings.map((rs) => (rs.length ? bbox(rs[0]) : [0, 0, 0, 0]));
  const pts = A.faces.map((_, f) => (f ? interiorPoint(A, f, rings[f]) : null));
  const solidIdx = index(solids.map((s) => s.ring)), sepIdx = index(seps.map((s) => s.ring));
  const faceKind = new Int8Array(F), faceSeps: number[][] = A.faces.map(() => []);
  for (let f = 1; f < F; f++) {
    const p = pts[f]; if (!p) { faceKind[f] = 1; continue; }   // degenerate sliver: treated as solid
    if (solidIdx.hit(p).length) { faceKind[f] = 1; continue; }
    faceSeps[f] = sepIdx.hit(p);
    faceKind[f] = faceSeps[f].length ? 2 : 0;
  }
  // ---- adjacency between non-solid faces (through edges) ----
  const adj: [number, number][] = [];
  A.edges.forEach((E) => { if (E.left !== E.right && faceKind[E.left] !== 1 && faceKind[E.right] !== 1) adj.push([E.left, E.right]); });
  const nbr: number[][] = A.faces.map(() => []); for (const [a, b] of adj) { nbr[a].push(b); nbr[b].push(a); }
  const sepFaces: number[][] = seps.map(() => []); for (let f = 1; f < F; f++) for (const i of faceSeps[f]) sepFaces[i].push(f);

  // ---- labels: the face holding the insertion point; when that is solid, outside or a separator, the space face with
  // the largest share of the text's extent ----
  const labelFace = labels.map((l) => {
    const f = locateFace(A, pts, rings, fbox, l.at);
    if (f > 0 && faceKind[f] === 0) return f;
    if (!l.box) return f > 0 && faceKind[f] === 2 ? f : -1;
    let best = -1, bestA = 0; const box = G.mpFromRings([l.box]);
    const b = bbox(l.box);
    for (let g = 1; g < F; g++) { if (faceKind[g] !== 0) continue; const [x0, y0, x1, y1] = fbox[g]; if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
      const a = G.mpArea(G.mpIntersect(box, G.mpFromRings(rings[g]))); if (a > bestA) { bestA = a; best = g; } }
    return best >= 0 ? best : f > 0 && faceKind[f] === 2 ? f : -1;
  });

  const active = new Uint8Array(seps.length);
  seps.forEach((s, i) => (active[i] = s.cost < 0 ? 1 : 0));
  const isSolid = (f: number) => faceKind[f] === 1 || (faceKind[f] === 2 && faceSeps[f].some((i) => active[i]));
  const evaluate = () => {
    const par = new Int32Array(F).map((_, i) => i);
    const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (const [a, b] of adj) if (!isSolid(a) && !isSolid(b)) { const ra = find(a), rb = find(b); if (ra !== rb) par[ra] = rb; }
    const area = new Map<number, number>(), names = new Map<number, Set<string>>(), doors = new Map<number, number>();
    for (let f = 1; f < F; f++) if (!isSolid(f)) { const r = find(f); area.set(r, (area.get(r) || 0) + A.faces[f].area); }
    labels.forEach((l, i) => { const f = labelFace[i]; if (f <= 0 || !l.room || isSolid(f)) return; const r = find(f); let s = names.get(r); if (!s) names.set(r, (s = new Set())); s.add(l.text); });
    // a region with its own door (an active door separator on its boundary) is a space of its own even without a name
    seps.forEach((s, i) => { if (!active[i] || s.kind !== 'door') return; const near = new Set<number>();
      for (const f of sepFaces[i]) for (const g of nbr[f]) if (!isSolid(g)) near.add(find(g));
      near.forEach((r) => doors.set(r, (doors.get(r) || 0) + 1)); });
    const out0 = find(0);
    let cost = 0;
    seps.forEach((s, i) => { if (active[i]) cost += s.cost; });
    cost += opt.lostCost * (names.get(out0)?.size || 0);
    for (const [r, a] of area) {
      if (r === out0) continue;
      const n = names.get(r)?.size || 0;
      if (n === 0) { if (a >= opt.minRoom) cost += doors.get(r) ? opt.unnamedDoorCost : opt.unnamedCost; }
      else if (n > 1) cost += opt.mergeCost * (n - 1);
    }
    return { cost, find, out0 };
  };

  // ---- local search: flip the separator that lowers the cost most, until none does ----
  let cur = evaluate().cost;
  for (let pass = 0; pass < opt.maxPasses; pass++) {
    let improved = false;
    for (let i = 0; i < seps.length; i++) {
      active[i] ^= 1; const c = evaluate().cost;
      if (c < cur - 1e-9) { cur = c; improved = true; } else active[i] ^= 1;
    }
    if (!improved) break;
  }
  const decisions: Decision[] = seps.map((s, i) => { active[i] ^= 1; const c = evaluate().cost; active[i] ^= 1; return { sep: s.id, active: !!active[i], margin: c - cur }; });

  // ---- regions ----
  const { find, out0 } = evaluate();
  const byRoot = new Map<number, number[]>();
  for (let f = 1; f < F; f++) if (!isSolid(f)) { const r = find(f); if (r === out0) continue; (byRoot.get(r) || byRoot.set(r, []).get(r)!).push(f); }
  const regions: SolvedRegion[] = [];
  for (const faces of byRoot.values()) {
    const area = faces.reduce((s, f) => s + A.faces[f].area, 0);
    const fs = new Set(faces);
    const lab = labels.filter((_, i) => fs.has(labelFace[i])).map((l) => l.id);
    const sp = new Set<string>(); for (const f of faces) for (const i of faceSeps[f]) sp.add(seps[i].id);
    const rr = G.mpRings(G.mpUnion(faces.map((f) => G.mpFromRings(rings[f]))));
    regions.push({ faces, area, labels: lab, rings: rr, seps: [...sp] });
  }
  const labelAt = labels.map((l, i) => { const f = labelFace[i]; if (f < 0 || isSolid(f)) return null; const g = locateFace(A, pts, rings, fbox, l.at); return g === f ? l.at : pts[f]; });
  return { A, regions, decisions, cost: cur, faceKind, faceSeps, labelAt };
}

// ---------- helpers ----------
function bbox(r: P2[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  return [x0, y0, x1, y1];
}

// rings in a uniform grid: which rings contain a point
function index(rings: P2[][]) {
  const boxes = rings.map(bbox);
  let L = 0; boxes.forEach((b) => (L += Math.max(b[2] - b[0], b[3] - b[1]))); const cell = Math.max(0.5, rings.length ? (L / rings.length) * 2 : 1);
  const grid = new Map<string, number[]>();
  boxes.forEach((b, i) => { const i0 = Math.floor(b[0] / cell), i1 = Math.floor(b[2] / cell), j0 = Math.floor(b[1] / cell), j1 = Math.floor(b[3] / cell);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 10000) { (grid.get('*') || grid.set('*', []).get('*')!).push(i); return; }
    for (let x = i0; x <= i1; x++) for (let y = j0; y <= j1; y++) { const k = x + ':' + y; (grid.get(k) || grid.set(k, []).get(k)!).push(i); } });
  return {
    hit(p: P2): number[] {
      const k = Math.floor(p[0] / cell) + ':' + Math.floor(p[1] / cell), out: number[] = [];
      for (const i of [...(grid.get(k) || []), ...(grid.get('*') || [])]) { const b = boxes[i]; if (p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) continue; if (winding(p, rings[i]) !== 0) out.push(i); }
      return out;
    },
  };
}

// winding number of a ring around a point: solids are filled by the non-zero rule (as in the polygon union), so a ring
// that overlaps itself stays solid where it overlaps
export function winding(p: P2, r: P2[]): number {
  let w = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
    if (a[1] <= p[1]) { if (b[1] > p[1] && c > 0) w++; } else if (b[1] <= p[1] && c < 0) w--;
  }
  return w;
}

// a point strictly inside face f: just left of the midpoint of one of its longer outer edges, checked against the face
export function interiorPoint(A: Arrangement, f: number, rs: P2[][] = faceRings(A, f)): P2 | null {
  const R = rs[0]; if (R.length < 3) return null;
  const order = R.map((_, i) => i).sort((i, j) => G.dist(R[j], R[(j + 1) % R.length]) - G.dist(R[i], R[(i + 1) % R.length]));
  for (const i of order.slice(0, 8)) {
    const a = R[i], b = R[(i + 1) % R.length], L = G.dist(a, b); if (L < 3 * A.q) break;
    const n: P2 = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    for (const eps of [Math.min(0.01, L / 4), 3 * A.q]) {
      const p: P2 = [(a[0] + b[0]) / 2 + n[0] * eps, (a[1] + b[1]) / 2 + n[1] * eps];
      if (G.pointInRing(p, R) && !rs.slice(1).some((h) => G.pointInRing(p, h))) return p;
    }
  }
  return null;
}

// the smallest bounded face containing a point, using the faces' interior classification (0 when outside)
function locateFace(A: Arrangement, pts: (P2 | null)[], rings: P2[][][], fbox: number[][], p: P2): number {
  let best = 0, bestA = Infinity;
  for (let f = 1; f < A.faces.length; f++) {
    const F = A.faces[f]; if (F.area >= bestA || !pts[f]) continue;
    const rs = rings[f]; const [x0, y0, x1, y1] = fbox[f]; if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) continue;
    if (G.pointInRing(p, rs[0]) && !rs.slice(1).some((h) => G.pointInRing(p, h))) { best = f; bestA = F.area; }
  }
  return best;
}
