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
import { candidates as cutCandidates } from '../arch/partition';
import { geomOn } from '../arch/geomflags';

export interface Solid { id: string; ring: P2[]; kind: EdgeKind }
export type SepKind = 'door' | 'window' | 'cased' | 'opening' | 'leaf' | 'glazed' | 'continuation' | 'virtual' | 'weak-wall' | 'wall' | 'partition';
export interface Separator { id: string; ring: P2[]; kind: SepKind; cost: number; why?: string; line?: [P2, P2]; tryOn?: boolean }   // line: the inferred boundary of a virtual separator   // cost < 0: evidence for a boundary; tryOn: starts active whatever its cost (several are needed together to close a room), the search drops it where it is not worth it
export interface Label { id: string; at: P2; text: string; box?: P2[]; room: boolean }               // room: a room name or number (not a size or note)
// areas: stated area per room identity (schedule, size tag); a region holding exactly that identity is weighed by how
// well its area agrees (areaW). pairs: evidence that two identities are, or are not, separated (AI reading of the sheet).
// alternatives: how many of the weakest decisions are reported with the solution they would give instead.
export interface SolveOpts { minRoom?: number; unnamedCost?: number; unnamedDoorCost?: number; mergeCost?: number; lostCost?: number; sliverCost?: number; maxPasses?: number; cuts?: boolean; maxCut?: number;
  areas?: Record<string, number>; areaW?: number; pairs?: { a: string; b: string; separate: boolean; w: number }[]; alternatives?: number; altMargin?: number; fill?: boolean }   // fill: separators that divide nothing are given back to the floor (below)
// one competing interpretation: the decision flipped, its extra cost, and the room identities grouped before and after
// active: the decision taken (the alternative is the other one); delta: what flipping it costs; before/after: the room groupings
export interface Alternative { sep: string; kind: SepKind; active: boolean; delta: number; before: string[][]; after: string[][] }
export interface Decision { sep: string; active: boolean; margin: number }
export interface SolvedRegion { faces: number[]; area: number; labels: string[]; rings: P2[][][]; seps: string[]; cuts: { id: string; a: P2; b: P2; margin: number; swap?: number; alt?: { a: P2; b: P2 } }[] }   // swap: extra cost of the cheapest other implied cut dividing the same regions (small: the position is uncertain)
export interface Solution {
  A: Arrangement; regions: SolvedRegion[]; decisions: Decision[]; cost: number;
  faceKind: Int8Array;          // 0 space, 1 solid, 2 separator
  faceSeps: number[][];         // separators covering each face
  labelAt: (P2 | null)[];       // per label: where it is read (its own point, or inside the face its extent overlaps most); null when in no space
  seps: Separator[];            // all separators considered (input and generated cuts)
  alternatives: Alternative[];  // the weakest decisions, each with the grouping of rooms it would give instead
}

// lostCost: a named space that opens onto the outside of the drawing is lost as a room (the costliest outcome)
// unnamedCost stays below a doorway's evidence (1): unnamed enclosed spaces (stores, shafts, voids) are legitimate rooms;
// it only tips wide doorless gaps (alcoves of a named room)
// sliverCost: a named room thinner than a corridor's proportions (isoperimetric ratio < 0.12) is implausible
const DEF: Required<SolveOpts> = { minRoom: 1.5, unnamedCost: 0.75, unnamedDoorCost: 0.1, mergeCost: 1.5, lostCost: 4, sliverCost: 1, maxPasses: 6, cuts: false, maxCut: 6, areas: {}, areaW: 1.5, pairs: [], alternatives: 0, altMargin: 4, fill: false };

// Two stages: the separators given, then — for every region still holding several room identities — the boundaries the
// drawing implies (straight continuations of wall faces at concave corners and islands, partition.ts) as further
// separators, each costing by its length and the length of the element it continues; the second solve starts from the
// first one's decisions, so closures and implied boundaries are weighed together.
export function solveRooms(solids: Solid[], seps: Separator[], labels: Label[], o: SolveOpts = {}): Solution {
  const opt = { ...DEF, ...o };
  const done = (r: Once): Solution => ({ ...r.sol, alternatives: opt.alternatives > 0 ? r.alternatives(opt.alternatives, opt.altMargin) : [] });
  const once = solveOnce(solids, seps, labels, opt), first = once.sol;
  if (!opt.cuts) return done(once);
  const ident = (r: SolvedRegion) => new Set(r.labels.map((id) => labels.find((l) => l.id === id)!).filter((l) => l.room).map((l) => l.text)).size;
  const extra: Separator[] = [];
  for (const r of first.regions) {
    if (ident(r) < 2) continue;
    for (const rs of r.rings) for (const c of cutCandidates(rs, opt.maxCut)) {
      if (c.L < 0.3) continue;
      const u = G.unit(G.sub(c.b, c.a)), n: P2 = [-u[1] * 0.001, u[0] * 0.001], e = G.mul(u, 0.005);
      const a2 = G.sub(c.a, e), b2 = G.add(c.b, e);
      const k = [c.a, c.b].map((p) => p.map((x) => Math.round(x * 1000)).join(',')).sort().join('|');
      if (extra.some((x) => x.id === 'VB' + k)) continue;
      // evidence against a boundary at this place (a wide gap, an opening confirmed as open) holds for an implied one too
      const m = G.mul(G.add(c.a, c.b), 0.5), against = Math.max(0, ...seps.filter((x) => x.cost > 0 && onRing(m, x.ring)).map((x) => x.cost));
      // supported at both ends: the cut closes the gap between two collinear faces (the mouth of a branch off a continuing
      // run), not a line ending against the middle of the opposite face (which would cut through the run itself)
      const both = geomOn('cutSwap') && bridged(c.a, c.b, rs);
      extra.push({ id: 'VB' + k, ring: [G.add(a2, n), G.add(b2, n), G.sub(b2, n), G.sub(a2, n)], kind: 'virtual', cost: 0.4 + 0.8 * (c.L / opt.maxCut) - 0.3 * Math.min(c.support / 2, 1) + against - (both ? 0.25 : 0), why: 'continuation of a wall face' + (both ? ' (in line with the faces on both sides)' : '') + (against ? ' (across an open gap)' : ''), line: [c.a, c.b] });
    }
  }
  if (!extra.length) return done(once);
  const init = new Map(first.decisions.map((d) => [d.sep, d.active] as const));
  return done(solveOnce(solids, [...seps, ...extra], labels, opt, init));
}

// the far end b of a cut from a to b lies on a corner whose face continues in the cut's direction beyond b (>= 0.25 m)
function bridged(a: P2, b: P2, rings: P2[][]): boolean {
  const u = G.unit(G.sub(b, a));
  for (const r of rings) for (let k = 0; k < r.length; k++) { const w = r[k]; if (G.dist(w, b) > 0.02) continue;
    for (const nb of [r[(k + 1) % r.length], r[(k + r.length - 1) % r.length]]) { const L = G.dist(w, nb); if (L >= 0.25 && G.dot(G.unit(G.sub(nb, w)), u) > 0.999) return true; } }
  return false;
}

// a point inside a ring or within 2 cm of its outline
function onRing(p: P2, r: P2[]): boolean {
  if (winding(p, r) !== 0) return true;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], ab = G.sub(b, a), L2 = G.dot(ab, ab), t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), ab) / L2)) : 0; if (G.dist(p, G.add(a, G.mul(ab, t))) <= 0.02) return true; }
  return false;
}
interface Once { sol: Omit<Solution, "alternatives">; alternatives: (k: number, maxMargin: number) => Alternative[] }
function solveOnce(solids: Solid[], seps: Separator[], labels: Label[], opt: Required<SolveOpts>, init?: Map<string, boolean>): Once {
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
  const fgrid = boxGrid(fbox);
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
    const f = locateFace(A, pts, rings, fbox, fgrid, l.at);
    if (f > 0 && faceKind[f] === 0) return f;
    if (!l.box) return f > 0 && faceKind[f] === 2 ? f : -1;
    let best = -1, bestA = 0; const box = G.mpFromRings([l.box]);
    const b = bbox(l.box);
    for (const g of fgrid.near(b)) { if (faceKind[g] !== 0) continue; const [x0, y0, x1, y1] = fbox[g]; if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
      const a = G.mpArea(G.mpIntersect(box, G.mpFromRings(rings[g]))); if (a > bestA) { bestA = a; best = g; } }
    return best >= 0 ? best : f > 0 && faceKind[f] === 2 ? f : -1;
  });

  const active = new Uint8Array(seps.length);
  seps.forEach((s, i) => (active[i] = init?.has(s.id) ? (init.get(s.id) ? 1 : 0) : s.cost < 0 || s.tryOn ? 1 : 0));
  // boundary length per region (for the sliver check): edges with a solid, or a different region, on the other side
  const elen = A.edges.map((E) => { const a = A.verts[E.u], b = A.verts[E.v]; return Math.hypot(b.x - a.x, b.y - a.y) * A.q; });
  const isSolid = (f: number) => faceKind[f] === 1 || (faceKind[f] === 2 && faceSeps[f].some((i) => active[i]));
  // the cost of one region (the same terms for the whole-floor evaluation and for the local change of one flip): names
  // lost to the outside, an unnamed room, several identities in one room, an implausibly thin named room, disagreement
  // with a stated area, and pairwise evidence that two identities are (or are not) separated
  const pairsOf = new Map<string, { other: string; separate: boolean; w: number }[]>();
  for (const p of opt.pairs) for (const [x, y] of [[p.a, p.b], [p.b, p.a]]) (pairsOf.get(x) || pairsOf.set(x, []).get(x)!).push({ other: y, separate: p.separate, w: p.w });
  const term = (names: Set<string>, a: number, outside: boolean, door: boolean, P: number): number => {
    const n = names.size;
    if (outside) return opt.lostCost * n;
    let c = 0;
    if (n === 0) { if (a >= opt.minRoom) c += door ? opt.unnamedDoorCost : opt.unnamedCost; }
    else if (n > 1) c += opt.mergeCost * (n - 1);
    if (n && opt.sliverCost && P > 0 && (4 * Math.PI * a) / (P * P) < 0.12) c += opt.sliverCost;
    if (n === 1) { const [x] = names, A = opt.areas[x]; if (A > 0) c += opt.areaW * (Math.min(Math.abs(a - A) / A / 0.25, 2) - 0.5); }
    if (pairsOf.size) for (const x of names) for (const p of pairsOf.get(x) || []) if (p.separate ? names.has(p.other) : !names.has(p.other)) c += p.w / 2;
    return c;
  };
  const NONE = new Set<string>();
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
    const per = new Map<number, number>();
    if (opt.sliverCost) A.edges.forEach((E, e) => { if (E.left === E.right) return; const sl = isSolid(E.left), sr = isSolid(E.right);
      const rl = sl ? -1 : find(E.left), rr = sr ? -1 : find(E.right); if (rl === rr) return;
      if (rl >= 0) per.set(rl, (per.get(rl) || 0) + elen[e]); if (rr >= 0) per.set(rr, (per.get(rr) || 0) + elen[e]); });
    let cost = 0;
    seps.forEach((s, i) => { if (active[i]) cost += s.cost; });
    cost += opt.lostCost * (names.get(out0)?.size || 0);
    for (const [r, a] of area) { if (r === out0) continue; cost += term(names.get(r) || NONE, a, false, !!doors.get(r), per.get(r) || 0); }
    return { cost, find, out0 };
  };

  // ---- exact local cost change of one flip: the cost is a sum over regions (plus the active separators), and a flip
  // changes only the regions that hold or border that separator's faces, so those regions are flooded before and after
  // the flip and their costs compared. Same terms as evaluate(), without re-solving the whole floor (5,000-10,000 spaces).
  const faceEdges: number[][] = A.faces.map(() => []);
  A.edges.forEach((E, e) => { if (E.left === E.right) return; faceEdges[E.left].push(e); faceEdges[E.right].push(e); });
  const faceNames: string[][] = A.faces.map(() => []);
  labels.forEach((l, i) => { const f = labelFace[i]; if (f > 0 && l.room) faceNames[f].push(l.text); });
  const doorNbr: number[][] = A.faces.map(() => []);   // door separators whose faces border a face
  seps.forEach((s, i) => { if (s.kind !== 'door') return; const seen = new Set<number>();
    for (const f of sepFaces[i]) for (const g of nbr[f]) if (!seen.has(g)) { seen.add(g); doorNbr[g].push(i); } });
  const mark = new Int32Array(F); let stamp = 0;
  const regionCostsAround = (i: number | number[]): number => {
    const base = stamp; let total = 0; const seeds: number[] = [];
    for (const k of typeof i === 'number' ? [i] : i) for (const f of sepFaces[k]) { seeds.push(f); for (const g of nbr[f]) seeds.push(g); }
    for (const s0 of seeds) {
      if (mark[s0] > base || isSolid(s0)) continue;
      stamp++; const faces = [s0]; mark[s0] = stamp;
      for (let k = 0; k < faces.length; k++) for (const g of nbr[faces[k]]) if (mark[g] !== stamp && !isSolid(g)) { mark[g] = stamp; faces.push(g); }
      let a = 0, outside = false, door = false, P = 0; const names = new Set<string>();
      for (const f of faces) {
        if (f === 0) outside = true; else a += A.faces[f].area;
        for (const t of faceNames[f]) names.add(t);
        if (!door) for (const j of doorNbr[f]) if (active[j]) { door = true; break; }
        if (opt.sliverCost) for (const e of faceEdges[f]) { const E = A.edges[e]; const g = E.left === f ? E.right : E.left; if (mark[g] !== stamp || isSolid(g)) P += elen[e]; }
      }
      total += term(names, a, outside, door, P);
    }
    return total;
  };
  // the room identities of the regions that hold or border one separator (for describing an alternative)
  const groupsAround = (i: number): string[][] => {
    const base = stamp, out: string[][] = []; const seeds: number[] = [];
    for (const f of sepFaces[i]) { seeds.push(f); for (const g of nbr[f]) seeds.push(g); }
    for (const s0 of seeds) {
      if (mark[s0] > base || isSolid(s0)) continue;
      stamp++; const faces = [s0]; mark[s0] = stamp; const names = new Set<string>(); let outside = false;
      for (let k = 0; k < faces.length; k++) { const f = faces[k]; if (f === 0) outside = true; for (const t of faceNames[f]) names.add(t);
        for (const g of nbr[f]) if (mark[g] !== stamp && !isSolid(g)) { mark[g] = stamp; faces.push(g); } }
      if (names.size) out.push([...(outside ? ["(outside)"] : []), ...[...names].sort()]);
    }
    return out.sort((a, b) => a.join().localeCompare(b.join()));
  };
  const flipDelta = (i: number): number => {
    const before = regionCostsAround(i); active[i] ^= 1;
    const after = regionCostsAround(i); active[i] ^= 1;
    return (active[i] ? -seps[i].cost : seps[i].cost) + after - before;
  };

  // ---- floor filling: every enclosed part of the floor belongs to a room. A separator that is neither a door, a window
  // nor a drawn wall (a gap closed between two wall ends, a loose line, an implied cut) is kept only where it has rooms to
  // separate: with one room on both of its sides it takes floor for nothing; a loose line or separation line divides only
  // spaces that each carry a name of their own; a small unnamed recess beyond a gap without a door is part of the room it
  // opens to. Separators the engineer or an approved investigation set (cost -20) stay. Regions only join here, so one
  // union-find follows every change.
  const fillFloor = () => {
    const par = new Int32Array(F).map((_, i) => i);
    const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    const area = A.faces.map((f) => (f.bounded ? f.area : 0)), names = faceNames.map((l) => new Set(l));
    const join = (a: number, b: number) => { const x = find(a), y = find(b); if (x === y) return; par[x] = y; area[y] += area[x]; names[x].forEach((t) => names[y].add(t)); };
    for (const [a, b] of adj) if (!isSolid(a) && !isSolid(b)) join(a, b);
    const RECESS = 4, loose = new Set<SepKind>(['opening', 'cased', 'continuation', 'virtual', 'partition', 'weak-wall']);
    for (let pass = 0, changed = true; changed && pass < 20; pass++) {
      changed = false;
      for (let i = 0; i < seps.length; i++) {
        const s = seps[i]; if (!active[i] || !loose.has(s.kind) || s.cost <= -15) continue;
        const N = new Set<number>(); for (const f of sepFaces[i]) for (const g of nbr[f]) if (!isSolid(g)) N.add(find(g));
        if (!N.size) continue;
        if (N.size > 1) {
          if (N.has(find(0))) continue;
          const un = [...N].filter((r) => !names[r].size); if (N.size - un.length > 1) continue;
          if (s.kind !== 'partition' && un.filter((r) => area[r] >= RECESS).length > (N.size === un.length ? 1 : 0)) continue;
        } else if (N.has(find(0))) continue;
        active[i] = 0; changed = true;
        for (const f of sepFaces[i]) if (!isSolid(f)) for (const g of nbr[f]) if (!isSolid(g)) join(f, g);
      }
    }
  };

  // ---- local search: flip a separator whenever that lowers the cost, until no flip does ----
  let cur = evaluate().cost;
  for (let pass = 0; pass < opt.maxPasses; pass++) {
    let improved = false;
    for (let i = 0; i < seps.length; i++) {
      const d = flipDelta(i);
      if (d < -1e-9) { active[i] ^= 1; cur += d; improved = true; }
    }
    if (!improved) break;
  }
  // ---- swap pass for inferred boundaries (virtual separators): single flips cannot replace one implied cut with a
  // cheaper one dividing the same region (removing the first merges two names, adding the second alone makes an empty
  // strip), so which cut survives would depend on the order of the separators. An active virtual cut is exchanged for an
  // inactive one bordering the same regions when the exact joint change lowers the cost; best exchange first, ties by id.
  if (geomOn('cutSwap')) {
    const virt = seps.map((x, i) => i).filter((i) => seps[i].kind === 'virtual');
    if (virt.length > 1 && virt.length <= 4000) for (let round = 0; round < 50; round++) {
      const { find } = evaluate();
      const regs = (i: number) => { const r = new Set<number>(); for (const f of sepFaces[i]) for (const g of nbr[f]) if (!isSolid(g)) r.add(find(g)); return r; };
      const R = new Map(virt.map((i) => [i, regs(i)] as const));
      let best: { i: number; j: number; d: number } | null = null;
      for (const i of virt) { if (!active[i]) continue; const ri = R.get(i)!;
        for (const j of virt) { if (active[j] || i === j) continue; let share = false; for (const r of R.get(j)!) if (ri.has(r)) { share = true; break; } if (!share) continue;
          const before = regionCostsAround([i, j]); active[i] = 0; active[j] = 1;
          const after = regionCostsAround([i, j]); active[i] = 1; active[j] = 0;
          const d = after - before - seps[i].cost + seps[j].cost;
          if (d < -1e-6 && (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && (seps[i].id + seps[j].id) < (seps[best.i].id + seps[best.j].id)))) best = { i, j, d }; } }
      if (!best) break;
      active[best.i] = 0; active[best.j] = 1;
      // a removed cut may leave single flips worth making (an unneeded cut elsewhere): one more single-flip pass
      for (let i = 0; i < seps.length; i++) { const d = flipDelta(i); if (d < -1e-9) active[i] ^= 1; }
    }
  }
  // swap margins of the implied cuts kept: how much more the cheapest exchange for another cut would cost
  const swapMargin = new Map<number, number>(), swapAlt = new Map<number, number>();
  { const virt = seps.map((x, i) => i).filter((i) => seps[i].kind === 'virtual');
    if (virt.length > 1 && virt.length <= 4000) {
      const { find } = evaluate();
      const regs = (i: number) => { const r = new Set<number>(); for (const f of sepFaces[i]) for (const g of nbr[f]) if (!isSolid(g)) r.add(find(g)); return r; };
      const R = new Map(virt.map((i) => [i, regs(i)] as const));
      for (const i of virt) { if (!active[i]) continue; const ri = R.get(i)!; let m = Infinity;
        for (const j of virt) { if (active[j] || i === j) continue; let share = false; for (const r of R.get(j)!) if (ri.has(r)) { share = true; break; } if (!share) continue;
          const before = regionCostsAround([i, j]); active[i] = 0; active[j] = 1;
          const after = regionCostsAround([i, j]); active[i] = 1; active[j] = 0;
          const d = after - before - seps[i].cost + seps[j].cost; if (d < m || (d === m && swapAlt.has(i) && seps[j].id < seps[swapAlt.get(i)!].id)) { m = d; swapAlt.set(i, j); } }
        if (Number.isFinite(m)) swapMargin.set(i, m); } } }
  if (opt.fill) fillFloor();
  cur = evaluate().cost;
  const decisions: Decision[] = seps.map((s, i) => ({ sep: s.id, active: !!active[i], margin: flipDelta(i) }));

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
    // inferred boundaries (active virtual separators) on this region's edge
    const cuts: SolvedRegion['cuts'] = []; const seen = new Set<number>();
    for (const f of faces) for (const g of nbr[f]) if (faceKind[g] === 2) for (const i of faceSeps[g]) if (active[i] && seps[i].kind === 'virtual' && seps[i].line && !seen.has(i)) { seen.add(i); cuts.push({ id: seps[i].id, a: seps[i].line![0], b: seps[i].line![1], margin: decisions[i].margin, ...(swapMargin.has(i) ? { swap: swapMargin.get(i)! } : {}), ...(swapAlt.has(i) && seps[swapAlt.get(i)!].line ? { alt: { a: seps[swapAlt.get(i)!].line![0], b: seps[swapAlt.get(i)!].line![1] } } : {}) }); }
    regions.push({ faces, area, labels: lab, rings: rr, seps: [...sp], cuts });
  }
  const labelAt = labels.map((l, i) => { const f = labelFace[i]; if (f < 0 || isSolid(f)) return null; const g = locateFace(A, pts, rings, fbox, fgrid, l.at); return g === f ? l.at : pts[f]; });
  const alternatives = (k: number, maxMargin: number): Alternative[] => {
    const out: Alternative[] = [];
    const order = decisions.map((_, i) => i).filter((i) => decisions[i].margin < maxMargin).sort((x, y) => decisions[x].margin - decisions[y].margin);
    for (const i of order.slice(0, 20 * k)) {
      const before = groupsAround(i); active[i] ^= 1; const after = groupsAround(i); active[i] ^= 1;
      if (JSON.stringify(before) === JSON.stringify(after)) continue;   // flipping it changes no room
      out.push({ sep: seps[i].id, kind: seps[i].kind, active: !!active[i], delta: Math.round(decisions[i].margin * 1000) / 1000, before, after });
      if (out.length >= k) break;
    }
    return out;
  };
  return { sol: { A, regions, decisions, cost: cur, faceKind, faceSeps, labelAt, seps }, alternatives };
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
function locateFace(A: Arrangement, pts: (P2 | null)[], rings: P2[][][], fbox: number[][], fgrid: ReturnType<typeof boxGrid>, p: P2): number {
  let best = 0, bestA = Infinity;
  for (const f of fgrid.near([p[0], p[1], p[0], p[1]])) {
    const F = A.faces[f]; if (F.area >= bestA || !pts[f]) continue;
    const rs = rings[f]; const [x0, y0, x1, y1] = fbox[f]; if (p[0] < x0 || p[0] > x1 || p[1] < y0 || p[1] > y1) continue;
    if (G.pointInRing(p, rs[0]) && !rs.slice(1).some((h) => G.pointInRing(p, h))) { best = f; bestA = F.area; }
  }
  return best;
}

// face bounding boxes in a uniform grid: the faces (index >= 1, ascending) whose box may meet a query box
function boxGrid(boxes: number[][]) {
  let L = 0, n = 0; for (let f = 1; f < boxes.length; f++) { L += Math.max(boxes[f][2] - boxes[f][0], boxes[f][3] - boxes[f][1]); n++; }
  const cell = Math.max(0.5, n ? (L / n) * 2 : 1), grid = new Map<number, number[]>(), wide: number[] = [];
  const key = (x: number, y: number) => x * 1048576 + y;
  for (let f = 1; f < boxes.length; f++) { const b = boxes[f];
    const i0 = Math.floor(b[0] / cell), i1 = Math.floor(b[2] / cell), j0 = Math.floor(b[1] / cell), j1 = Math.floor(b[3] / cell);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) { wide.push(f); continue; }
    for (let x = i0; x <= i1; x++) for (let y = j0; y <= j1; y++) { const k = key(x, y); (grid.get(k) || grid.set(k, []).get(k)!).push(f); } }
  return {
    near(b: number[]): number[] {
      const i0 = Math.floor(b[0] / cell), i1 = Math.floor(b[2] / cell), j0 = Math.floor(b[1] / cell), j1 = Math.floor(b[3] / cell);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) { const all: number[] = []; for (let f = 1; f < boxes.length; f++) all.push(f); return all; }
      const out = new Set<number>(wide);
      for (let x = i0; x <= i1; x++) for (let y = j0; y <= j1; y++) for (const f of grid.get(key(x, y)) || []) out.add(f);
      return [...out].sort((a, c) => a - c);
    },
  };
}
