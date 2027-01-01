// Stage D: vector interpretation of one plan, driven by the drafting conventions (Stage C) and the label reading. Builds
// the wall bodies from the drawn lines on the layers the conventions name as walls (closed outlines, paired lines with
// corner closure, concentric arcs, columns from loose lines), finds openings between facing wall ends and classifies them
// (glazing, door swing, door or window block, sliding / folding leaves, jamb marks), closes doors hung across corridors
// and glazed office fronts. Moved out of detectRooms unchanged in behaviour; v1 assembles rooms from this result directly,
// v2 turns it into candidates of the shared evidence model (fuse.ts) together with the wall-like line work v1 ignores
// (candidates.ts), and the topology solver decides.
import type { P2, ArchBody, ArchOpening } from "../types";
import * as G from "../geom";
import { type Prims, type PSeg, type Pair, bbox, boxHit, segDist, inOrOn, hull, Grid, smallFaces, joinCollinear, cutRing, findPairs } from "./prims";
import type { Conventions } from "../interpret/types";
import type { LabelReader } from "./labelread";
import { geomOn as geomFlag, type GeomFlag } from "./geomflags";

export interface VectorResult {
  bodies: ArchBody[]; openings: ArchOpening[]; closures: P2[][]; closureOf: number[];
  reopen: Set<number>; external: Set<string>; alcove: Set<number>; reveal?: Set<number>; alts?: { quad: P2[]; type: ArchOpening['type']; basis: string; width: number; a: P2; b: P2 }[];
  glazSegs: PSeg[]; doorArcs: Prims["arcs"];
}

// wall-face pairs of one drawing, computed once per conventions object (shared by convention and vector stages)
const PAIRS = new WeakMap<Conventions, { idx: number[]; pairs: Pair[] }>();
export function wallPairs(P: Prims, conv: Conventions): { idx: number[]; pairs: Pair[] } {
  let x = PAIRS.get(conv); if (x) return x;
  const roleOf = new Map(conv.layers.map((l) => [l.name, l.role] as const));
  const idx = P.segs.map((s, i) => (roleOf.get(s.layer) === "wall" ? i : -1)).filter((i) => i >= 0);
  x = { idx, pairs: findPairs(P.segs, idx, Math.max(1.0, conv.pref[1] * 2)) }; PAIRS.set(conv, x); return x;
}

export function interpretVector(P: Prims, conv: Conventions, lab: LabelReader, o: { arcTol: number; engine?: string }): VectorResult {
  // the geometry corrections of the bm-v2-geometry stage apply to the v2 engine only: v1 (the fallback) reads as before
  const geomOn = (f: GeomFlag) => o.engine === 'v2' && geomFlag(f);
  const roleOf = new Map(conv.layers.map((l) => [l.name, l.role] as const));
  const role = (l: string) => roleOf.get(l) || "other";
  const modes = conv.modes, tMax = conv.tMax;
  const fits = (d: number) => modes.some((m) => Math.abs(d - m.t) <= Math.max(0.015, m.t * 0.06));
  const { idx: wallIdx, pairs } = wallPairs(P, conv);
  // 3 bodies
  const bodies: ArchBody[] = [];
  let bid = 0;
  const addBody = (kind: ArchBody['kind'], ring: P2[], layer: string, refs: string[], thickness?: number, weak?: boolean) => {
    const r = G.cleanRing(ring, 1e-4);
    if (r.length >= 3 && Math.abs(G.signedArea(r)) > 1e-5) bodies.push({ id: 'W' + ++bid, kind, ring: r, layer, refs, thickness, ...(weak ? { weak } : {}) });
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
  const quads: { ring: P2[]; d: number; refs: string[]; ends: [P2, P2][]; ax: P2; weak?: boolean }[] = [];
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
    // every such face is solid, long thin ones included: a wall stub or a jamb piece drawn as a closed outline closes the
    // opening beside it (excluding slender faces left wide openings unclosed: Duplex living room lost, Clinic rooms worse)
    for (const face of faces) if (!named.some((t) => G.pointInRing(t.at, face))) lineCols.push(face);
  }
  // corner closure for line walls: extend a quad end by its thickness only where the extension meets another wall
  // a column face and the face of a wall beside it are two lines at a wall thickness, but the space between them is floor:
  // a pair shorter than about its own thickness is a wall piece only when each of its ends is drawn closed or the wall goes
  // on in line beyond it. Otherwise it is weak: the solver keeps it where it has rooms to separate, and gives it back to
  // the floor where it has the same room on both sides
  if (geomOn('fillFloor')) {
    const wl = new Grid<number>(2), wsegs = P.segs.filter((s) => role(s.layer) === 'wall' || role(s.layer) === 'column' || role(s.layer) === 'door' || role(s.layer) === 'glazing'); wsegs.forEach((s, i) => wl.add(bbox([s.a, s.b]), i));
    const qg = new Grid<number>(2); quads.forEach((q, i) => qg.add(bbox(q.ring), i));
    const closedEnd = ([p, r]: [P2, P2]) => { const m: P2 = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2], u = G.unit(G.sub(r, p));
      return [...wl.near([m[0] - 0.02, m[1] - 0.02, m[0] + 0.02, m[1] + 0.02])].some((i) => { const s = wsegs[i]; return segDist(m, s.a, s.b) < 0.02 && Math.abs(G.dot(u, G.unit(G.sub(s.b, s.a)))) > 0.98; }); };
    const goesOn = (q: (typeof quads)[number], qi: number, k: number) => { const [p, r] = q.ends[k]; const d = G.mul(q.ax, k ? 0.03 : -0.03), a = G.add(p, d), b = G.add(r, d), c: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return [...qg.near([c[0] - 0.01, c[1] - 0.01, c[0] + 0.01, c[1] + 0.01])].some((j) => j !== qi && Math.abs(quads[j].d - q.d) < 0.03 && Math.abs(G.dot(quads[j].ax, q.ax)) > 0.99 && inOrOn(c, quads[j].ring, 0.004)); };
    quads.forEach((q, qi) => { q.weak = !( q.d < 0.2 || G.dist(q.ring[0], q.ring[1]) > 1.6 * q.d || q.ends.every((e, k) => closedEnd(e) || goesOn(q, qi, k))); });
  }
  const solidsSoFar = () => bodies.map((b) => ({ ring: b.ring, box: bbox(b.ring) }));
  {
    // only a free pier counts (no wall piece lies over it); a face under other walls is part of a junction already handled
    const qbox = quads.map((q) => bbox(q.ring));
    const free = (ring: P2[]) => { const a = Math.abs(G.signedArea(ring)), bx = bbox(ring); let o = 0;
      quads.forEach((q, i) => { if (boxHit(bx, qbox[i])) o += G.mpArea(G.mpIntersect(G.mpFromRings([ring]), G.mpFromRings([q.ring]))); }); return o < 0.1 * a; };
    const others = [...solidsSoFar(), ...quads.map((q) => ({ ring: q.ring, box: bbox(q.ring) })), ...lineCols.filter(free).map((ring) => ({ ring, box: bbox(ring), face: true }))];
    for (const q of quads) {
      let ring = q.ring;
      for (const [k, sgn] of q.weak ? [] : [[0, -1], [1, 1]] as const) {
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
      addBody('wall', ring, P.segs.find((s) => s.ref === q.refs[0])?.layer || 'wall', q.refs, q.d, q.weak);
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
  interface End { a: P2; b: P2; mid: P2; n: P2; l: number; body: number; nib: boolean; stub?: boolean }
  const ends: End[] = [];
  // a wall piece lying inside a column (a square column's opposite faces also pair up as a short wall) is that column:
  // it has no wall end, so a free-standing column never becomes the jamb of an opening across a room. Only a compact
  // column counts (a short wall stub closed by a line also reads as a small face: it keeps its ends)
  const compact = (j: number) => { const b = bodyBox[j], s = Math.min(b[2] - b[0], b[3] - b[1]), l = Math.max(b[2] - b[0], b[3] - b[1]); return s >= 0.3 && l <= 1.5 * s; };
  const inColumn = (bi: number) => { const B = bodies[bi], a = Math.abs(G.signedArea(B.ring)); if (a <= 0) return false;
    for (const j of bgrid.near(bodyBox[bi])) if (j !== bi && bodies[j].kind === 'column' && compact(j) && G.mpArea(G.mpIntersect(G.mpFromRings([B.ring]), G.mpFromRings([bodies[j].ring]))) >= 0.9 * a) return true;
    return false; };
  // a short wall stub drawn as its own closed outline (the jamb piece of a doorway beside a wall corner) reads as a column;
  // it is a stub when it abuts another wall body. Its free faces are jambs only for a true wall end of the same thickness,
  // exactly in line, across a doorway-wide gap (pairing below); a free-standing column never is
  const contact = (i: number, j: number) => { const A = bodyBox[i], B = bodyBox[j]; if (A[0] > B[2] + 0.004 || B[0] > A[2] + 0.004 || A[1] > B[3] + 0.004 || B[1] > A[3] + 0.004) return false;
    return bodies[i].ring.some((p) => inOrOn(p, bodies[j].ring, 0.004)) || bodies[j].ring.some((p) => inOrOn(p, bodies[i].ring, 0.004)); };
  // attached: a wall body is reached through touching pieces (a wall broken into small faces by crossing lines), within 4 steps
  const touchesWall = (bi: number) => { const seen = new Set([bi]); let front = [bi];
    for (let d = 0; d < 4 && front.length; d++) { const next: number[] = [];
      for (const i of front) for (const j of bgrid.near([bodyBox[i][0] - 0.01, bodyBox[i][1] - 0.01, bodyBox[i][2] + 0.01, bodyBox[i][3] + 0.01])) {
        if (seen.has(j) || bodies[j].kind === 'closure' || !contact(i, j)) continue; seen.add(j);
        if (bodies[j].kind !== 'column' && !inColumn(j)) return true; next.push(j); }
      front = next; }
    return false; };
  // an end face lying along a face of another wall that continues past both of its corners: the wall runs into that
  // wall (a T-junction drawn as overlapping outlines), so the face is not the jamb of an opening. The other face must run
  // on at least 6 cm past both corners: overlapping outlines of one wall mass (a parapet drawn several times) stop at or
  // just past the corner and leave the jamb alone
  const flush = (a: P2, b: P2, bi: number, out: P2) => { const u = G.unit(G.sub(b, a)), L = G.dist(a, b), behind = G.sub([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], G.mul(out, 0.01));
    for (const j of bgrid.near(bbox([a, b]))) { if (j === bi || bodies[j].kind === 'closure') continue; const r = bodies[j].ring;
      if (!inOrOn(behind, r, 0.002)) continue;   // the other wall lies behind the face, the end's own wall running through it
      for (let k = 0; k < r.length; k++) { const p = r[k], q = r[(k + 1) % r.length], v = G.sub(q, p), M = G.len(v); if (M < L + 0.12) continue;
        const w = G.mul(v, 1 / M); if (Math.abs(G.cross(u, w)) > 0.01) continue;
        if (Math.abs(G.cross(w, G.sub(a, p))) > 0.004 || Math.abs(G.cross(w, G.sub(b, p))) > 0.004) continue;
        const ta = G.dot(G.sub(a, p), w), tb = G.dot(G.sub(b, p), w); if (Math.min(ta, tb) >= 0.06 && Math.max(ta, tb) <= M - 0.06) return true; } }
    return false; };
  bodies.forEach((B, bi) => {
    const stub = (B.kind === 'column' || inColumn(bi)) && B.kind !== 'closure' && Math.abs(G.signedArea(B.ring)) < 0.25 && touchesWall(bi);
    if ((B.kind === 'column' || inColumn(bi)) && !stub) return;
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
      if (!touching && !(geomOn('flushEnd') && flush(a, b, bi, out))) ends.push({ a, b, mid, n: out, l, body: bi, nib, ...(stub ? { stub: true } : {}) });
    }
  });
  const glazSegs = P.segs.filter((s) => role(s.layer) === 'glazing');
  const doorArcs = P.arcs.filter((a) => role(a.layer) === 'door' || /door/i.test(a.ref));
  const doorSegs = P.segs.filter((s) => role(s.layer) === 'door');
  // the glazing and door lines near a gap, in drawing order (a large floor has tens of thousands, and every gap asks)
  const nearSegs = (list: PSeg[]) => { const gr = new Grid<number>(2); list.forEach((s, i) => gr.add(bbox([s.a, s.b]), i));
    return (b: number[], m: number) => [...gr.near([b[0] - m, b[1] - m, b[2] + m, b[3] + m])].sort((x, y) => x - y).map((i) => list[i]); };
  const glazNear = nearSegs(glazSegs), doorNear = nearSegs(doorSegs);
  // a door line lying on a swing's circle is a piece of that swing, whichever gap asks: decided once per line
  const swingOf = new Map<PSeg, boolean>();
  const onSwing = (s: PSeg) => { let v = swingOf.get(s); if (v === undefined) swingOf.set(s, (v = doorArcs.some((a) => Math.abs(G.dist(s.a, a.c) - a.r) < 0.03 && Math.abs(G.dist(s.b, a.c) - a.r) < 0.03))); return v; };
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
    const nearDoor = doorNear(qb, 0.7);
    const gl = glazNear(qb, 0.1).filter((s) => inQ(s.a) && inQ(s.b));
    const m0: P2 = [(jambs[0][0] + jambs[1][0]) / 2, (jambs[0][1] + jambs[1][1]) / 2], m1: P2 = [(jambs[2][0] + jambs[3][0]) / 2, (jambs[2][1] + jambs[3][1]) / 2];
    // glazing across the gap: the union of the glass lines' spans along it (a window cut from a model or drawn with
    // mullions arrives as many short pieces; no single piece need span the gap)
    const glLen = (() => { const d = G.unit(G.sub(m1, m0)), iv = gl.filter((s) => Math.abs(G.dot(G.unit(G.sub(s.b, s.a)), d)) > 0.9)
      .map((s) => { const ta = G.dot(G.sub(s.a, m0), d), tb = G.dot(G.sub(s.b, m0), d); return [Math.min(ta, tb), Math.max(ta, tb)] as [number, number]; }).sort((p, q) => p[0] - q[0]);
      let cov = 0, e = -Infinity; for (const [x, y] of iv) if (y > e) { cov += y - Math.max(x, e); e = y; } return cov; })();
    if (glLen >= 0.6 * g) return { type: 'window', symbols: [...new Set(gl.map((s) => s.ref))].slice(0, 6), basis: 'glazing lines in the opening' };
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
    const along = nearDoor.filter((s) => inQ(s.a) && inQ(s.b) && Math.abs(G.dot(G.unit(G.sub(s.b, s.a)), axis)) > 0.95);
    const alongLen = along.reduce((m, s) => m + G.dist(s.a, s.b), 0);
    if (alongLen >= 0.6 * g) return { type: 'door', symbols: along.slice(0, 4).map((s) => s.ref), basis: 'sliding door leaves' };
    // folding leaves: door-layer lines zigzagging beside the opening (within half a leaf of its line) whose spans along it
    // cover most of the width. Pieces of a door swing (both ends on a swing's circle) are not leaves
    { const d = G.sub(m1, m0), L = G.len(d) || 1, lat = Math.min(0.6, 0.5 * g), iv: [number, number][] = [];
      for (const s of nearDoor) { const ta = G.dot(G.sub(s.a, m0), d) / L, tb = G.dot(G.sub(s.b, m0), d) / L, la = Math.abs(G.cross(d, G.sub(s.a, m0))) / L, lb = Math.abs(G.cross(d, G.sub(s.b, m0))) / L;
        if (la <= lat && lb <= lat && Math.min(ta, tb) >= -0.05 && Math.max(ta, tb) <= L + 0.05 && !onSwing(s) && !ownedElsewhere(s, quad)) iv.push([Math.max(0, Math.min(ta, tb)), Math.min(L, Math.max(ta, tb))]); }
      iv.sort((p, q) => p[0] - q[0]); let cov = 0, e = -Infinity; for (const [x, y] of iv) { if (y > e) { cov += y - Math.max(x, e); e = y; } }
      if (g > 1.2 && cov >= 0.6 * L) return { type: 'door', symbols: [], basis: 'folding door leaves' }; }
    // jamb marks (short door-layer lines across the wall at both jambs): a cased opening the architect drew deliberately
    const tick = (j1: P2, j2: P2) => nearDoor.some((s) => G.dist(s.a, s.b) <= 1.5 * Math.max(G.dist(j1, j2), 0.05) && segDist(j1, s.a, s.b) + segDist(j2, s.a, s.b) <= 0.04 + Math.max(G.dist(j1, j2), 0.05) * 0.2 || segDist([(j1[0] + j2[0]) / 2, (j1[1] + j2[1]) / 2], s.a, s.b) <= 0.02 && G.dist(s.a, s.b) <= 1.5 * G.dist(j1, j2));
    if (tick(jambs[0], jambs[1]) && tick(jambs[2], jambs[3])) return { type: 'opening', symbols: [], basis: 'cased opening (jamb marks)' };
    // a leaf drawn open as a plain line, without its swing: it starts at a jamb corner and is as long as the opening
    if (geomOn('fillFloor')) { const leaf = nearDoor.find((s) => { const L = G.dist(s.a, s.b); if (L < 0.4 || L < 0.85 * g || L > 1.1 * g + 0.05 || Math.abs(G.dot(G.unit(G.sub(s.b, s.a)), axis)) > 0.95) return false;
      return [[s.a, s.b], [s.b, s.a]].some(([h, e]) => jambs.some((j) => G.dist(h, j) <= 0.08) && !inQ(e)); });
      if (leaf) return { type: 'door', symbols: [leaf.ref], basis: 'open door leaf' }; }
    return { type: 'opening', symbols: [], basis: 'no door or window symbol' };
  };
  const usedEnd = new Set<number>();
  const gapQuads: P2[][] = [], gapGrid = new Grid<number>(2);
  const ownedElsewhere = (s: { a: P2; b: P2 }, quad: P2[]) => { if (!gapQuads.length) return false; const qa = Math.abs(G.signedArea(quad)) || 1e-9, qm = G.mpFromRings([quad]);
    return [...gapGrid.near(bbox([s.a, s.b]))].map((k) => gapQuads[k]).some((g) => inOrOn(s.a, g, 0.01) && inOrOn(s.b, g, 0.01) && !(inOrOn(s.a, quad, 0.01) && inOrOn(s.b, quad, 0.01)) && G.mpArea(G.mpIntersect(qm, G.mpFromRings([g]))) < 0.5 * qa); };
  // facing free ends
  const cands: { i: number; j: number; g: number }[] = [], stubC: typeof cands = [];
  ends.forEach((e, i) => ends.forEach((f, j) => {
    if (j <= i || e.body === f.body) return;
    if (e.nib && f.nib) return;   // two nibs facing across a lobby are not the jambs of one opening
    if (e.stub && f.stub) return;
    if (G.dot(e.n, f.n) > -Math.cos((10 * Math.PI) / 180)) return;
    const v = G.sub(f.mid, e.mid), g = G.dot(v, e.n), lat = Math.abs(G.cross(e.n, v));
    if (g < 0.03 || g > 8 || lat > Math.max(0.5 * Math.max(e.l, f.l), 0.03)) return;
    if ((e.stub || f.stub) && (g > 1.6 || Math.abs(e.l - f.l) > 0.03 || lat > 0.03)) return;   // a stub's face: same wall, in line, a doorway
    (e.stub || f.stub ? stubC : cands).push({ i, j, g });
  }));
  cands.sort((a, b) => a.g - b.g);
  // the gap between every facing pair of wall ends: door lines inside one of them (a sliding door's leaves, a door frame)
  // belong to that gap's door. Folding leaves of another opening lie beside it, never inside another wall gap
  if (geomOn('leafOwn')) for (const c of [...cands, ...stubC]) { const e = ends[c.i], f = ends[c.j]; const q = hull([e.a, e.b, f.a, f.b]); gapGrid.add(bbox(q), gapQuads.push(q) - 1); }
  // gaps with a door or window symbol are closed first; a gap without one is closed afterwards, unless both of its jambs
  // stand beside doorways in the cross walls: that is a corridor running past doors, not an opening
  const deferred: typeof cands = [];
  const flanked = (e: End, axis: P2) => closures.some((q, ci) => { const op = openings[closureOf[ci]]; if (op.type === 'opening') return false;
    const d = G.unit(G.sub(op.b, op.a)); if (Math.abs(G.dot(d, axis)) > 0.3) return false;
    return [e.a, e.b].some((p) => inOrOn(p, q, 0.08)); });
  // stub jambs last (pass 2), only for gaps no other opening already closes
  const lost: typeof cands = [];   // pairings lost because an end was already taken by a shorter gap (competing closures)
  for (const pass of [0, 1, 2]) for (const c of pass === 2 ? stubC.sort((a, b) => a.g - b.g) : pass ? deferred.sort((a, b) => a.g - b.g) : cands) {
    if (usedEnd.has(c.i) || usedEnd.has(c.j)) { if (pass < 2 && geomOn('altPair') && !lost.includes(c)) lost.push(c); continue; }
    const e = ends[c.i], f = ends[c.j];
    // the wall in the opening is as thick as the part both jamb faces share: jambs of unequal length (a wall that turns
    // at the doorway) give a rectangle over that common part, not a slanted hull that cuts into the room
    const quad = (() => { const t: P2 = [-e.n[1], e.n[0]], pr = (p: P2) => G.dot(p, t), o0 = Math.max(Math.min(pr(e.a), pr(e.b)), Math.min(pr(f.a), pr(f.b))), o1 = Math.min(Math.max(pr(e.a), pr(e.b)), Math.max(pr(f.a), pr(f.b)));
      if (o1 - o0 < 0.03 || o1 - o0 >= 0.97 * Math.min(e.l, f.l) && Math.abs(e.l - f.l) < 0.03) return hull([e.a, e.b, f.a, f.b]);
      const se = G.dot(e.mid, e.n), sf = G.dot(f.mid, e.n), P = (s: number, o: number): P2 => G.add(G.mul(e.n, s), G.mul(t, o));
      return hull([P(se, o0), P(sf, o0), P(sf, o1), P(se, o1)]); })();
    if (blocked(quad, [e.body, f.body])) continue;
    if (pass === 2) { const qa = Math.abs(G.signedArea(quad)), qm = G.mpFromRings([quad]); if (closures.some((q) => G.mpArea(G.mpIntersect(qm, G.mpFromRings([q]))) > 0.2 * qa)) continue; }
    const k = classify(quad, [e.a, e.b, f.a, f.b], c.g);
    if (!pass && k.type === 'opening' && k.basis !== 'cased opening (jamb marks)') { deferred.push(c); continue; }
    if (pass) { const axis = G.unit(G.sub(f.mid, e.mid)); if (flanked(e, axis) && flanked(f, axis)) continue; }
    usedEnd.add(c.i); usedEnd.add(c.j);
    openings.push({ id: 'G' + ++oid, ...k, a: e.mid, b: f.mid, width: c.g, thickness: Math.max(e.l, f.l), closed: true });
    closures.push(quad); closureOf.push(openings.length - 1);
  }
  // a free end facing a wall face (door next to a cross wall)
  ends.forEach((e, i) => {
    if (usedEnd.has(i) || e.stub) return;   // a stub is a jamb only opposite a true wall end
    const reach = 8;   // beyond 3.2 m only with a door or glazing in the gap (a glazed partition with a door)
    let best: { g: number; p: P2; q: P2; body: number } | null = null;
    const far = G.add(e.mid, G.mul(e.n, reach));
    for (const j of bgrid.near(bbox([e.a, e.b, far]))) {
      if (j === e.body) continue;
      const r = bodies[j].ring;
      for (let k = 0; k < r.length; k++) {
        const a = r[k], b = r[(k + 1) % r.length], d = G.sub(b, a), L = G.len(d);
        if (L < e.l - 0.005) continue;   // a face as wide as the end (to drawing precision) holds both jamb corners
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
  // competing closures: each pairing lost to a shorter gap (one per wall end, up to 3 m, nothing solid between, not over a
  // closure already made) is kept with its own classification; the topology solver weighs it against the closure taken
  const alts: { quad: P2[]; type: ArchOpening['type']; basis: string; width: number; a: P2; b: P2 }[] = [];
  if (lost.length) { const altEnd = new Set<number>();
    for (const c of lost.sort((x, y) => x.g - y.g)) {
      if (c.g > 3 || altEnd.has(c.i) || altEnd.has(c.j)) continue;
      const e = ends[c.i], f = ends[c.j];
      const quad = (() => { const t: P2 = [-e.n[1], e.n[0]], pr = (p: P2) => G.dot(p, t), o0 = Math.max(Math.min(pr(e.a), pr(e.b)), Math.min(pr(f.a), pr(f.b))), o1 = Math.min(Math.max(pr(e.a), pr(e.b)), Math.max(pr(f.a), pr(f.b)));
        if (o1 - o0 < 0.03 || o1 - o0 >= 0.97 * Math.min(e.l, f.l) && Math.abs(e.l - f.l) < 0.03) return hull([e.a, e.b, f.a, f.b]);
        const se = G.dot(e.mid, e.n), sf = G.dot(f.mid, e.n), P = (s: number, o: number): P2 => G.add(G.mul(e.n, s), G.mul(t, o));
        return hull([P(se, o0), P(sf, o0), P(sf, o1), P(se, o1)]); })();
      if (blocked(quad, [e.body, f.body])) continue;
      const qa = Math.abs(G.signedArea(quad)), qm = G.mpFromRings([quad]);
      if (closures.some((q) => G.mpArea(G.mpIntersect(qm, G.mpFromRings([q]))) > 0.2 * qa)) continue;
      const k = classify(quad, [e.a, e.b, f.a, f.b], c.g);
      alts.push({ quad, type: k.type, basis: k.basis, width: c.g, a: e.mid, b: f.mid }); altEnd.add(c.i); altEnd.add(c.j);
    } }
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
  // one door symbol closes one gap: a door block whose own swing closes another gap is not also the door of a gap further
  // along its reach (the line of a wall continued across the room in front of the door). Gaps of the same width are the
  // leaves of one wall and keep it
  if (geomOn('fillFloor')) { const own = new Map<string, ArchOpening>();
    for (const o of openings) if (o.type === 'door' && o.basis.startsWith('door swing')) for (const r of o.symbols) { const k = r.lastIndexOf('/'); if (k > 0) own.set(r.slice(0, k), o); }
    for (const o of openings) { if (o.type !== 'door' || !o.basis.startsWith('door block') || o.symbols.length !== 1) continue; const q = own.get(o.symbols[0]);
      if (q && Math.abs(q.width - o.width) > 0.1) { o.type = 'opening'; o.symbols = []; o.basis = 'no door or window symbol'; } } }
  const { isName } = lab;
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
  // one opening through a wall drawn as several leaves leaves a gap in each leaf (parallel, the same width, overlapping
  // along the wall, within 0.5 m across): the spaces it joins are found beyond the outermost leaf, not in the cavities
  const stack = closures.map((_, ci) => ci), sfind = (i: number): number => (stack[i] === i ? i : (stack[i] = sfind(stack[i])));
  { const cg = new Grid<number>(1); closures.forEach((q, ci) => cg.add(bbox(q), ci));
    closures.forEach((q, ci) => { const o = openings[closureOf[ci]], d = G.unit(G.sub(o.b, o.a)), n: P2 = [-d[1], d[0]], m: P2 = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], u = [G.dot(o.a, d), G.dot(o.b, d)].sort((x, y) => x - y);
      for (const cj of cg.near((([x0, y0, x1, y1]) => [x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 0.5])(bbox(q)))) { if (cj <= ci) continue; const p = openings[closureOf[cj]];
        if (Math.abs(G.dot(G.unit(G.sub(p.b, p.a)), d)) < 0.95 || Math.abs(p.width - o.width) > Math.max(0.1, 0.1 * o.width)) continue;
        if (Math.abs(G.dot(G.sub([(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], m), n)) > 0.5) continue;
        const v = [G.dot(p.a, d), G.dot(p.b, d)].sort((x, y) => x - y); if (Math.min(u[1], v[1]) - Math.max(u[0], v[0]) < 0.8 * Math.min(u[1] - u[0], v[1] - v[0])) continue;
        stack[sfind(cj)] = sfind(ci); } }); }
  const sidesOf = (ci: number): [number, number] => { const op = openings[closureOf[ci]], mid: P2 = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2], ax = G.unit(G.sub(op.b, op.a)), nn: P2 = [-ax[1], ax[0]];
    let lo = -op.thickness / 2, hi = op.thickness / 2; const r = sfind(ci);
    closures.forEach((_, cj) => { if (cj === ci || sfind(cj) !== r) return; const p = openings[closureOf[cj]], t = G.dot(G.sub([(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], mid), nn); lo = Math.min(lo, t - p.thickness / 2); hi = Math.max(hi, t + p.thickness / 2); });
    const side = (p: P2) => first.findIndex((h) => G.pointInRing(p, h)); return [side(G.add(mid, G.mul(nn, hi + 0.05))), side(G.add(mid, G.mul(nn, lo - 0.05)))]; };
  closures.forEach((q, ci) => {
    const op = openings[closureOf[ci]];
    if (op.type !== 'opening') return;
    const [s1, s2] = sidesOf(ci);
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
    const sides = closures.map((q, ci) => sidesOf(ci));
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
      if ([...new Map(cis.map((ci) => [sfind(ci), openings[closureOf[ci]].width])).values()].reduce((s, w) => s + w, 0) < 0.5 * (Math.max(...pr) - Math.min(...pr))) continue;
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
    // (with the façade correction: also to the closure of a wall opening it meets, a window or door beside the glass)
    const og = new Grid<number>(1); if (geomOn('facade')) closures.forEach((q, ci) => og.add(bbox(q), ci));
    const openAt = (p: P2) => [...og.near([p[0] - 0.01, p[1] - 0.01, p[0] + 0.01, p[1] + 0.01])].some((ci) => inOrOn(p, closures[ci], 0.002));
    const reachOut = (p: P2, d: P2) => {
      for (let t = 0; t <= 0.35; t += 0.005) { const q = G.add(p, G.mul(d, t)); if (solidAt(q) || openAt(q)) return geomOn('facade') ? t + 0.01 : t; }   // into the solid: a contact found within the probe tolerance leaves no gap
      let best = 0;
      for (const o of free) for (const e of [o.a, o.b]) { const v = G.sub(e, p), t = G.dot(v, d); if (t > 0.001 && t <= 0.25 && Math.abs(G.cross(d, v)) < 0.03 && (!best || t < best)) best = t; }
      return best;
    };
    for (const s of free) {
      const u = G.unit(G.sub(s.b, s.a));
      const a2 = G.add(s.a, G.mul(u, -reachOut(s.a, G.mul(u, -1)))), b2 = G.add(s.b, G.mul(u, reachOut(s.b, u)));
      bodies.push({ id: 'GZ' + ++gid, kind: 'closure', ring: band(a2, b2), layer: '(glazed partition)', refs: [s.ref] });
    }
    // a glass line running within 0.15 m of a parallel wall face (a curtain wall or window frame set in front of the wall
    // ends) is sealed to it over that stretch: the sliver between them is part of the façade, not a passage joining the rooms
    if (geomOn('facade')) for (const s of free) { const L = G.dist(s.a, s.b), u = G.unit(G.sub(s.b, s.a)), nr: P2 = [-u[1], u[0]];
      for (const side of [1, -1]) { let run: { t0: number; t1: number; g: number } | null = null;
        const flushRun = () => { if (run && run.t1 - run.t0 >= 0.1) { const p0 = G.add(s.a, G.mul(u, run.t0)), p1 = G.add(s.a, G.mul(u, run.t1)), o0 = G.mul(nr, side * 0.025), o1 = G.mul(nr, side * (run.g + 0.005));
          bodies.push({ id: 'GZ' + ++gid, kind: 'closure', ring: [G.add(p0, o0), G.add(p1, o0), G.add(p1, o1), G.add(p0, o1)], layer: '(glazed partition)', refs: [s.ref] }); } run = null; };
        for (let k = 0; k * 0.05 <= L; k++) { const tt = Math.min(k * 0.05, L), p = G.add(s.a, G.mul(u, tt)); let g = 0;
          for (let d = 0.035; d <= 0.15; d += 0.005) if (solidAt(G.add(p, G.mul(nr, side * d)))) { g = d; break; }
          if (g && run && Math.abs(g - run.g) <= 0.02) { run.t1 = tt; run.g = Math.max(run.g, g); } else { flushRun(); if (g) run = { t0: tt, t1: tt, g }; } }
        flushRun(); } }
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
  // a wall end stopping short of a line of glazing across its axis (a curtain wall or glazed screen drawn in front of the
  // partitions, up to 0.8 m away) is continued to it as a candidate boundary: otherwise the strip between the wall ends and
  // the glass joins every room along the façade, and the rooms are closed early at their window recesses instead
  if (geomOn('facade')) { let fid = 0; const gl = glazSegs.filter((s) => G.dist(s.a, s.b) >= 0.2);
    const gg = new Grid<number>(2); gl.forEach((s, k) => gg.add(bbox([s.a, s.b]), k));
    ends.forEach((e, i) => { if (usedEnd.has(i) || e.stub || e.nib) return;
      const reach = G.add(e.mid, G.mul(e.n, 0.85)); let best = Infinity;
      for (const k of gg.near(bbox([e.a, e.b, G.add(e.a, G.mul(e.n, 0.85)), G.add(e.b, G.mul(e.n, 0.85))]))) { const s = gl[k], L = G.dist(s.a, s.b), d = G.unit(G.sub(s.b, s.a));
        if (Math.abs(G.dot(d, e.n)) > 0.2) continue;
        const den = G.cross(e.n, d); if (Math.abs(den) < 1e-6) continue;
        const hit = (p: P2) => { const tt = G.cross(G.sub(s.a, p), d) / den, sp = G.dot(G.sub(G.add(p, G.mul(e.n, tt)), s.a), d); return sp >= -0.02 && sp <= L + 0.02 ? tt : -1; };
        const ha = hit(e.a), hb = hit(e.b); if (ha < 0.01 || hb < 0.01 || ha > 0.8 || hb > 0.8) continue; best = Math.min(best, Math.max(ha, hb)); }
      void reach; if (!Number.isFinite(best)) return;
      const quad: P2[] = [e.a, e.b, G.add(e.b, G.mul(e.n, best + 0.01)), G.add(e.a, G.mul(e.n, best + 0.01))];
      if (blocked(quad, [e.body])) return;
      const qa = Math.abs(G.signedArea(quad)), qm = G.mpFromRings([quad]);
      if (closures.some((q) => G.mpArea(G.mpIntersect(qm, G.mpFromRings([q]))) > 0.3 * qa)) return;
      bodies.push({ id: 'FC' + ++fid, kind: 'closure', ring: quad, layer: '(wall continued to glazing)', refs: [] });
    }); }
  // glazing that is itself the envelope (a glazed façade or curtain wall with no wall gap to hold it) is a window: glass
  // lines outside every wall opening are merged into runs (pieces of one line of glazing, mullion gaps up to 0.3 m, the
  // parallel lines of one frame within 0.35 m), and a run of at least 0.4 m with no enclosed area on one side becomes a
  // window over its length. A glass run between two enclosed areas is a glazed partition (kept above as a boundary only)
  {
    const inGap = (p: P2) => closures.some((q) => inOrOn(p, q, 0.02));
    const gs = glazSegs.filter((s) => G.dist(s.a, s.b) >= 0.005 && !inGap([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]));
    if (gs.length && gs.length <= 20000) {
      const par = gs.map((_, i) => i), find = (i: number): number => (par[i] === i ? i : (par[i] = find(par[i])));
      const dir = gs.map((s) => { const d = G.unit(G.sub(s.b, s.a)); return d[0] < 0 || (d[0] === 0 && d[1] < 0) ? G.mul(d, -1) : d; });
      const grid = new Grid<number>(1); gs.forEach((s, i) => grid.add(bbox([s.a, s.b]), i));
      gs.forEach((s, i) => { for (const j of grid.near((([x0, y0, x1, y1]) => [x0 - 0.35, y0 - 0.35, x1 + 0.35, y1 + 0.35])(bbox([s.a, s.b])))) { if (j <= i) continue; const d = dir[i], e = dir[j];
        if (Math.abs(G.cross(d, e)) > 0.08) continue;
        const o = gs[j], lat = Math.abs(G.cross(d, G.sub([(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], s.a))); if (lat > 0.35) continue;
        const ti = [G.dot(s.a, d), G.dot(s.b, d)].sort((p, q) => p - q), tj = [G.dot(o.a, d), G.dot(o.b, d)].sort((p, q) => p - q);
        if (Math.max(ti[0], tj[0]) - Math.min(ti[1], tj[1]) > 0.15) continue;
        par[find(i)] = find(j); } });
      const groups = new Map<number, number[]>(); gs.forEach((_, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)!).push(i); });
      const solidAt = (p: P2) => [...bgrid.near([p[0] - 0.01, p[1] - 0.01, p[0] + 0.01, p[1] + 0.01])].some((j) => bodies[j].kind !== 'closure' && inOrOn(p, bodies[j].ring, 0.002));
      const inHole = (p: P2) => first.some((h) => G.pointInRing(p, h));
      let wid = 0;
      for (const idx of groups.values()) {
        const k0 = idx.reduce((m, i) => (G.dist(gs[i].a, gs[i].b) > G.dist(gs[m].a, gs[m].b) ? i : m), idx[0]), d = dir[k0], n: P2 = [-d[1], d[0]];
        const iv = idx.map((i) => { const t = [G.dot(gs[i].a, d), G.dot(gs[i].b, d)].sort((p, q) => p - q); return t as [number, number]; }).sort((p, q) => p[0] - q[0]);
        const offs = idx.map((i) => G.dot([(gs[i].a[0] + gs[i].b[0]) / 2, (gs[i].a[1] + gs[i].b[1]) / 2], n));
        const c = offs.reduce((s, v) => s + v, 0) / offs.length, spread = Math.max(...offs) - Math.min(...offs);
        const runs: [number, number][] = []; for (const [x, y] of iv) { const r = runs[runs.length - 1]; if (r && x <= r[1] + 0.15) r[1] = Math.max(r[1], y); else runs.push([x, y]); }
        for (const [t0, t1] of runs) {
          if (t1 - t0 < 0.4) continue;
          const P0 = G.add(G.mul(d, t0), G.mul(n, c)), P1 = G.add(G.mul(d, t1), G.mul(n, c)), mid: P2 = [(P0[0] + P1[0]) / 2, (P0[1] + P1[1]) / 2];
          // already a window found in a wall gap here
          // (parallel, on the same line, over at least half of the shorter of the two)
          if (openings.some((o) => { if (o.type !== 'window' || Math.abs(G.dot(G.unit(G.sub(o.b, o.a)), d)) < 0.9) return false; if (Math.abs(G.dot(G.sub([(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], mid), n)) > 0.5) return false;
            const u = [G.dot(o.a, d), G.dot(o.b, d)].sort((p, q) => p - q); return Math.min(u[1], t1) - Math.max(u[0], t0) >= 0.5 * Math.min(u[1] - u[0], t1 - t0); })) continue;
          const off = spread / 2 + 0.4, sa = G.add(mid, G.mul(n, off)), sb = G.add(mid, G.mul(n, -off));
          if (solidAt(sa) || solidAt(sb) || (inHole(sa) && inHole(sb))) continue;
          const id = 'GW' + ++wid; openings.push({ id, type: 'window', symbols: [...new Set(idx.map((i) => gs[i].ref))].slice(0, 6), basis: 'glazed run without a wall gap (glazed façade or curtain wall)', a: P0, b: P1, width: t1 - t0, thickness: Math.max(0.05, spread), closed: true });
          external.add(id);
        }
      }
    }
  }
  // one opening through a wall drawn as several leaves (veneer, cavity, inner leaf as separate bodies): each leaf leaves its
  // own gap and only one carries the window or door symbol. A symbol-less gap parallel to a window or door, of the same
  // width, overlapping it along the wall and within 0.5 m across it, is the same opening and takes its type
  for (let changed = true, pass = 0; changed && pass < 4; pass++) {
    changed = false;
    for (const o of openings) {
      if (o.type !== 'opening') continue;
      const d = G.unit(G.sub(o.b, o.a)), n: P2 = [-d[1], d[0]], m: P2 = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
      const u = [G.dot(o.a, d), G.dot(o.b, d)].sort((p, q) => p - q);
      const k = openings.find((q) => { if (q === o || (q.type !== 'window' && q.type !== 'door')) return false;
        if (Math.abs(G.dot(G.unit(G.sub(q.b, q.a)), d)) < 0.95 || Math.abs(q.width - o.width) > Math.max(0.1, 0.1 * o.width)) return false;
        if (Math.abs(G.dot(G.sub([(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2], m), n)) > 0.5) return false;
        const v = [G.dot(q.a, d), G.dot(q.b, d)].sort((p, r) => p - r); return Math.min(u[1], v[1]) - Math.max(u[0], v[0]) >= 0.8 * Math.min(u[1] - u[0], v[1] - v[0]); });
      if (!k) continue;
      o.type = k.type; o.basis = `${k.type} in the next leaf of the same wall (wall drawn as several leaves)`; o.symbols = [...k.symbols];
      if (external.has(k.id)) external.add(o.id); changed = true;
    }
  }
  // the reveal of a window or door: a gap without a symbol in an external wall, in line with a window or door further out
  // in the same wall (a wall drawn as several leaves, the window set in the outer one), is the mouth of the reveal, not
  // the envelope: the room runs up to the window
  const reveal = new Set<number>();
  if (geomOn('reveal')) closures.forEach((_, ci) => {
    const o = openings[closureOf[ci]]; if (reopen.has(ci) || !external.has(o.id)) return;
    const nextLeaf = / in the next leaf of the same wall/.test(o.basis);
    if (!nextLeaf && !(o.type === 'opening' && o.basis !== 'cased opening (jamb marks)')) return;
    const [s1, s2] = sidesOf(ci), out = s1 < 0 && s2 >= 0 ? 1 : s2 < 0 && s1 >= 0 ? -1 : 0; if (!out) return;
    const d = G.unit(G.sub(o.b, o.a)), n: P2 = [-d[1], d[0]], m: P2 = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
    const u = [G.dot(o.a, d), G.dot(o.b, d)].sort((x, y) => x - y);
    if (closures.some((__, cj) => { if (cj === ci || reopen.has(cj)) return false; const p = openings[closureOf[cj]];
      if ((p.type !== 'window' && p.type !== 'door') || / in the next leaf of the same wall/.test(p.basis) || Math.abs(G.dot(G.unit(G.sub(p.b, p.a)), d)) < 0.95) return false;
      const s = G.dot(G.sub([(p.a[0] + p.b[0]) / 2, (p.a[1] + p.b[1]) / 2], m), n) * out; if (s <= 0.02 || s > 0.6) return false;
      const v = [G.dot(p.a, d), G.dot(p.b, d)].sort((x, y) => x - y); return Math.min(u[1], v[1]) - Math.max(u[0], v[0]) >= 0.8 * (v[1] - v[0]); })) reveal.add(ci);
  });
  return { bodies, openings, closures, closureOf, reopen, external, alcove, reveal, alts, glazSegs, doorArcs };
}
