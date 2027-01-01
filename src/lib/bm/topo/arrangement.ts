// Planar arrangement (topology core of the v2 engine).
//
// Every candidate edge of a floor (drawn wall faces, column outlines, opening closures, gap alternatives, virtual
// divisions) is noded into one planar graph. Base faces are the smallest regions the candidates can form. A
// configuration (which optional edges are active) never re-nodes: its regions are base faces joined across inactive
// edges (union-find), so testing an alternative closure is cheap and local. This is the operation the solver, local
// recalculation and AI hypothesis tests share.
//
// Robustness: coordinates are snapped to an integer grid (default 0.1 mm) relative to the drawing's lower-left corner,
// so orientation tests are exact for plans up to 6.7 km (larger extents raise q automatically). Intersections are rounded to the grid (snap rounding); a
// second noding pass catches the rare crossings rounding creates.
import type { P2 } from '../types';

export type EdgeKind = 'wall' | 'column' | 'glazing' | 'door' | 'opening' | 'gap' | 'virtual' | 'boundary' | 'other';
export interface InEdge { a: P2; b: P2; kind: EdgeKind; src: string; optional?: boolean }
export interface Vertex { x: number; y: number }                 // grid units
export interface Edge { u: number; v: number; kinds: EdgeKind[]; srcs: string[]; optional: boolean; left: number; right: number }
export interface Face { id: number; outer: number[]; holes: number[][]; area: number; bounded: boolean }   // cycles of half-edge ids; area m²
export interface Arrangement {
  q: number; ox: number; oy: number;       // grid size (m) and origin (m)
  verts: Vertex[]; edges: Edge[];          // half-edge h = 2*e (u->v) or 2*e+1 (v->u)
  faces: Face[];                           // faces[0] is the unbounded face
  next: Int32Array; faceOf: Int32Array;    // per half-edge
  toM: (v: number) => P2;
}

const B = 67108864;   // 2^26: vertex keys and orientation products stay exact for plans up to 6.7 km at a 0.1 mm grid
const key = (x: number, y: number) => x * B + y;

export function buildArrangement(input: InEdge[], q = 1e-4): Arrangement {
  let ox = Infinity, oy = Infinity;
  for (const e of input) for (const p of [e.a, e.b]) { if (p[0] < ox) ox = p[0]; if (p[1] < oy) oy = p[1]; }
  if (!Number.isFinite(ox)) { ox = 0; oy = 0; }
  ox -= 1; oy -= 1;
  let ext = 0; for (const e of input) for (const p of [e.a, e.b]) ext = Math.max(ext, p[0] - ox, p[1] - oy);
  while (ext / q >= B) q *= 10;
  const g = (p: P2): [number, number] => [Math.round((p[0] - ox) / q), Math.round((p[1] - oy) / q)];
  let segs = input.map((e, i) => { const [ax, ay] = g(e.a), [bx, by] = g(e.b); return { ax, ay, bx, by, i }; }).filter((s) => s.ax !== s.bx || s.ay !== s.by);
  for (let pass = 0; pass < 2; pass++) segs = node(segs);
  // vertices and undirected edges (duplicates merged, attributes unioned)
  const vid = new Map<number, number>(), verts: Vertex[] = [];
  const V = (x: number, y: number) => { const k = key(x, y); let id = vid.get(k); if (id === undefined) { id = verts.length; verts.push({ x, y }); vid.set(k, id); } return id; };
  const eid = new Map<string, number>(), edges: Edge[] = [];
  for (const s of segs) {
    const u = V(s.ax, s.ay), v = V(s.bx, s.by); if (u === v) continue;
    const k = u < v ? u + ',' + v : v + ',' + u; const src = input[s.i];
    let id = eid.get(k);
    if (id === undefined) { id = edges.length; edges.push({ u, v, kinds: [src.kind], srcs: [src.src], optional: !!src.optional, left: -1, right: -1 }); eid.set(k, id); }
    else { const E = edges[id]; if (!E.kinds.includes(src.kind)) E.kinds.push(src.kind); if (!E.srcs.includes(src.src)) E.srcs.push(src.src); E.optional = E.optional && !!src.optional; }
  }
  // half-edge structure: around each vertex, outgoing half-edges sorted by angle; next(h) = the half-edge leaving
  // head(h) that comes just clockwise after twin(h) — faces lie on the left, bounded faces traverse counter-clockwise
  const H = edges.length * 2, tail = (h: number) => (h & 1 ? edges[h >> 1].v : edges[h >> 1].u), head = (h: number) => (h & 1 ? edges[h >> 1].u : edges[h >> 1].v);
  const out: number[][] = verts.map(() => []);
  for (let h = 0; h < H; h++) out[tail(h)].push(h);
  const ang = new Float64Array(H);
  for (let h = 0; h < H; h++) { const a = verts[tail(h)], b = verts[head(h)]; ang[h] = Math.atan2(b.y - a.y, b.x - a.x); }
  const pos = new Int32Array(H);
  for (const list of out) { list.sort((p, r) => ang[p] - ang[r] || cmpExact(verts, tail, head, p, r)); list.forEach((h, i) => (pos[h] = i)); }
  const next = new Int32Array(H);
  for (let h = 0; h < H; h++) { const t = h ^ 1, list = out[tail(t)]; next[h] = list[(pos[t] - 1 + list.length) % list.length]; }
  // cycles
  const faceOf = new Int32Array(H).fill(-1); const cycles: { hs: number[]; a2: number }[] = [];
  for (let h0 = 0; h0 < H; h0++) {
    if (faceOf[h0] >= 0) continue;
    const hs: number[] = []; let h = h0, a2 = 0;
    do { faceOf[h] = cycles.length; hs.push(h); const p = verts[tail(h)], r = verts[head(h)]; a2 += p.x * r.y - r.x * p.y; h = next[h]; } while (h !== h0 && hs.length <= H);
    cycles.push({ hs, a2 });
  }
  // bounded faces = positive cycles; negative cycles are outer boundaries of connected components: each becomes a hole
  // of the smallest positive cycle containing it, or part of the unbounded face
  const faces: Face[] = [{ id: 0, outer: [], holes: [], area: 0, bounded: false }];
  const cycFace = new Int32Array(cycles.length).fill(-1);
  const pos2: number[] = [];
  cycles.forEach((c, i) => { if (c.a2 > 0) { cycFace[i] = faces.length; faces.push({ id: faces.length, outer: c.hs, holes: [], area: (c.a2 / 2) * q * q, bounded: true }); pos2.push(i); } });
  const ring = (hs: number[]) => hs.map((h) => verts[tail(h)]);
  const bb = pos2.map((i) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of ring(cycles[i].hs)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } return [x0, y0, x1, y1]; });
  cycles.forEach((c, i) => {
    if (c.a2 > 0) return;
    // a point strictly inside the component's outline region: the midpoint of its first edge nudged outward is
    // ambiguous; test with the cycle's lowest-leftmost vertex instead (it lies on no other component)
    const R = ring(c.hs); let pi = 0; for (let k = 1; k < R.length; k++) if (R[k].x < R[pi].x || (R[k].x === R[pi].x && R[k].y < R[pi].y)) pi = k;
    const p = R[pi]; let best = -1, bestA = Infinity;
    pos2.forEach((j, n) => { const [x0, y0, x1, y1] = bb[n]; if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) return; if (cycles[j].a2 / 2 >= bestA) return;
      if (cycles[j].hs.some((h) => tail(h) === tail(c.hs[pi]))) return;   // same component
      if (inside(p, ring(cycles[j].hs))) { best = j; bestA = cycles[j].a2 / 2; } });
    if (best >= 0) { cycFace[i] = cycFace[best]; faces[cycFace[best]].holes.push(c.hs); faces[cycFace[best]].area += (c.a2 / 2) * q * q; }
    else { cycFace[i] = 0; faces[0].holes.push(c.hs); }
  });
  for (let h = 0; h < H; h++) faceOf[h] = cycFace[faceOf[h]];
  edges.forEach((E, e) => { E.left = faceOf[2 * e]; E.right = faceOf[2 * e + 1]; });
  return { q, ox, oy, verts, edges, faces, next, faceOf, toM: (v) => [verts[v].x * q + ox, verts[v].y * q + oy] };
}

// tie-break for equal atan2 values (collinear overlapping directions cannot occur after noding; kept deterministic)
function cmpExact(verts: Vertex[], tail: (h: number) => number, head: (h: number) => number, p: number, r: number) { return head(p) - head(r) || tail(p) - tail(r); }

function inside(p: Vertex, R: Vertex[]) {
  let c = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const a = R[i], b = R[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; }
  return c;
}

// split every segment at every intersection, endpoint touch and collinear overlap (uniform grid spatial hash)
type S = { ax: number; ay: number; bx: number; by: number; i: number };
function node(segs: S[]): S[] {
  if (!segs.length) return segs;
  let L = 0; for (const s of segs) L += Math.hypot(s.bx - s.ax, s.by - s.ay); const cell = Math.max(64, (L / segs.length) * 2);
  const grid = new Map<number, number[]>();
  const cx0 = new Int32Array(segs.length), cy0 = new Int32Array(segs.length);
  segs.forEach((s, k) => { const x0 = Math.floor(Math.min(s.ax, s.bx) / cell), x1 = Math.floor(Math.max(s.ax, s.bx) / cell), y0 = Math.floor(Math.min(s.ay, s.by) / cell), y1 = Math.floor(Math.max(s.ay, s.by) / cell);
    cx0[k] = x0; cy0[k] = y0;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const c = x * 1048576 + y; let l = grid.get(c); if (!l) grid.set(c, (l = [])); l.push(k); } });
  const cuts: number[][] = segs.map(() => []);   // parameters along each segment as grid points [x,y,...]
  // each pair is met once, in the lowest cell both segments cover (no set of pairs: a dense hatch in one cell can hold
  // more pairs than a Set may store). The cuts are sorted along each segment below, so the order of meeting is immaterial.
  for (const [c, l] of grid) {
    const gx = Math.floor(c / 1048576), gy = c - gx * 1048576;
    for (let m = 0; m < l.length; m++) for (let n = m + 1; n < l.length; n++) {
      const a = l[m], b = l[n];
      if (Math.max(cx0[a], cx0[b]) !== gx || Math.max(cy0[a], cy0[b]) !== gy) continue;
      meet(segs[a], segs[b], cuts[a], cuts[b]);
    }
  }
  // snap rounding (hot pixels): every vertex — end point or rounded intersection — lying within one grid cell of a segment
  // becomes a node of that segment, so geometry that touches within the grid tolerance is connected (otherwise a
  // sub-millimetre gap between a wall end and another wall's face leaves a component that cannot be nested reliably)
  {
    const vcell = new Map<number, number[]>(), V: number[] = [];
    // a vertex met many times (end points of several segments, repeated crossings) is listed once
    const addV = (x: number, y: number) => { const l0 = vcell.get(Math.floor(x / cell) * 1048576 + Math.floor(y / cell)); if (l0) for (const i of l0) if (V[2 * i] === x && V[2 * i + 1] === y) return;
      const c = Math.floor(x / cell) * 1048576 + Math.floor(y / cell); let l = vcell.get(c); if (!l) vcell.set(c, (l = [])); l.push(V.length / 2); V.push(x, y); };
    segs.forEach((s, k) => { addV(s.ax, s.ay); addV(s.bx, s.by); const c = cuts[k]; for (let i = 0; i < c.length; i += 2) addV(c[i], c[i + 1]); });
    segs.forEach((s, k) => {
      const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy;
      const x0 = Math.floor((Math.min(s.ax, s.bx) - 1) / cell), x1 = Math.floor((Math.max(s.ax, s.bx) + 1) / cell), y0 = Math.floor((Math.min(s.ay, s.by) - 1) / cell), y1 = Math.floor((Math.max(s.ay, s.by) + 1) / cell);
      // cells of the segment's box that its line does not reach hold no vertex of it (a long oblique line)
      const far = (0.7072 * cell + 2) * Math.sqrt(L2);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { if (x1 > x0 && y1 > y0 && Math.abs(((cx + 0.5) * cell - s.ax) * dy - ((cy + 0.5) * cell - s.ay) * dx) > far) continue; for (const vi of vcell.get(cx * 1048576 + cy) || []) {
        const x = V[2 * vi], y = V[2 * vi + 1];
        if ((x === s.ax && y === s.ay) || (x === s.bx && y === s.by)) continue;
        const t = ((x - s.ax) * dx + (y - s.ay) * dy) / L2; if (t <= 0 || t >= 1) continue;
        const cr = (x - s.ax) * dy - (y - s.ay) * dx; if (cr * cr > 0.5625 * L2) continue;   // within 0.75 grid units
        cuts[k].push(x, y);
      } }
    });
  }
  const outS: S[] = [];
  segs.forEach((s, k) => {
    const pts: [number, number][] = [[s.ax, s.ay], [s.bx, s.by]]; const c = cuts[k]; for (let i = 0; i < c.length; i += 2) pts.push([c[i], c[i + 1]]);
    const dx = s.bx - s.ax, dy = s.by - s.ay; pts.sort((p, r) => ((p[0] - s.ax) * dx + (p[1] - s.ay) * dy) - ((r[0] - s.ax) * dx + (r[1] - s.ay) * dy));
    for (let i = 0; i + 1 < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; if (x0 !== x1 || y0 !== y1) outS.push({ ax: x0, ay: y0, bx: x1, by: y1, i: s.i }); }
  });
  return outS;
}
const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
const onSeg = (s: S, x: number, y: number) => Math.min(s.ax, s.bx) <= x && x <= Math.max(s.ax, s.bx) && Math.min(s.ay, s.by) <= y && y <= Math.max(s.ay, s.by);
function meet(s: S, t: S, cs: number[], ct: number[]) {
  if (Math.max(s.ax, s.bx) < Math.min(t.ax, t.bx) || Math.max(t.ax, t.bx) < Math.min(s.ax, s.bx) || Math.max(s.ay, s.by) < Math.min(t.ay, t.by) || Math.max(t.ay, t.by) < Math.min(s.ay, s.by)) return;
  const o1 = orient(s.ax, s.ay, s.bx, s.by, t.ax, t.ay), o2 = orient(s.ax, s.ay, s.bx, s.by, t.bx, t.by), o3 = orient(t.ax, t.ay, t.bx, t.by, s.ax, s.ay), o4 = orient(t.ax, t.ay, t.bx, t.by, s.bx, s.by);
  if (o1 === 0 && o2 === 0) {   // collinear: each endpoint inside the other splits it
    for (const [x, y] of [[t.ax, t.ay], [t.bx, t.by]]) if (onSeg(s, x, y)) cs.push(x, y);
    for (const [x, y] of [[s.ax, s.ay], [s.bx, s.by]]) if (onSeg(t, x, y)) ct.push(x, y);
    return;
  }
  if (o1 * o2 > 0 || o3 * o4 > 0) return;
  if (o1 === 0) { cs.push(t.ax, t.ay); return; }   // T-junctions: the touching endpoint splits the other segment
  if (o2 === 0) { cs.push(t.bx, t.by); return; }
  if (o3 === 0) { ct.push(s.ax, s.ay); return; }
  if (o4 === 0) { ct.push(s.bx, s.by); return; }
  const d = (s.bx - s.ax) * (t.by - t.ay) - (s.by - s.ay) * (t.bx - t.ax);
  const u = ((t.ax - s.ax) * (t.by - t.ay) - (t.ay - s.ay) * (t.bx - t.ax)) / d;
  const x = Math.round(s.ax + u * (s.bx - s.ax)), y = Math.round(s.ay + u * (s.by - s.ay));
  cs.push(x, y); ct.push(x, y);
}

// ---------- configurations: regions = base faces joined across inactive optional edges ----------
export interface Config { active: (e: number) => boolean }
export interface Region { faces: number[]; area: number }
export function regions(A: Arrangement, cfg: Config, isSolid: (f: number) => boolean = () => false): { regionOf: Int32Array; list: Region[] } {
  const par = new Int32Array(A.faces.length).map((_, i) => i);
  const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  A.edges.forEach((E, e) => { if (E.optional && !cfg.active(e) && E.left !== E.right && !isSolid(E.left) && !isSolid(E.right)) { const a = find(E.left), b = find(E.right); if (a !== b) par[a] = b; } });
  const regionOf = new Int32Array(A.faces.length).fill(-1); const list: Region[] = []; const idx = new Map<number, number>();
  for (let f = 1; f < A.faces.length; f++) { if (isSolid(f)) continue; const r = find(f); if (find(0) === r) continue; let k = idx.get(r); if (k === undefined) { k = list.length; idx.set(r, k); list.push({ faces: [], area: 0 }); } regionOf[f] = k; list[k].faces.push(f); list[k].area += A.faces[f].area; }
  return { regionOf, list };
}

// rings (m) of a face: outer CCW then holes
export function faceRings(A: Arrangement, f: number): P2[][] {
  const F = A.faces[f]; const tail = (h: number) => (h & 1 ? A.edges[h >> 1].v : A.edges[h >> 1].u);
  return [F.outer, ...F.holes].map((hs) => hs.map((h) => A.toM(tail(h))));
}

// the bounded face containing a point (m), or 0
export function locate(A: Arrangement, p: P2): number {
  const x = (p[0] - A.ox) / A.q, y = (p[1] - A.oy) / A.q; const tail = (h: number) => (h & 1 ? A.edges[h >> 1].v : A.edges[h >> 1].u);
  let best = 0, bestA = Infinity;
  for (let f = 1; f < A.faces.length; f++) { const F = A.faces[f]; if (F.area >= bestA) continue;
    const R = F.outer.map((h) => A.verts[tail(h)]); if (!inside({ x, y }, R)) continue;
    if (F.holes.some((hs) => inside({ x, y }, hs.map((h) => A.verts[tail(h)])))) continue;
    best = f; bestA = F.area; }
  return best;
}
