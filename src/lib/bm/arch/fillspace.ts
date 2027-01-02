// No white area inside an enclosed room: a column, a boxed corner, a pier, a wall recess or a small unnamed box standing
// against a wall is part of the room, and the room's outline runs straight behind it on the wall face. The other way
// round, a thin tongue of a room running into the thickness of a wall belongs to the wall.
// An outline is straightened by leaving out a short chain of its edges and letting the two edges beside it meet. That is
// done only where a wall or another room stands behind the new edge. Shafts, spaces with a name, a number or a door of
// their own, and real lengths of wall stay as they are.
import * as G from '../geom';
import type { ArchFloor, P2, RawRoom, SpaceRule } from '../types';
import { SHAFT, boxOf, hit, isNamed, names, numberForm, pattern, rings, type Box } from './spacerules';

const MAX_FILL = 2.0;      // m²: above it an unnamed enclosed area is a space of its own
const MIN_GAIN = 0.01;
const MAX_TONGUE = 0.45;   // m² of a room taken back into the wall
const CHAIN = 14;          // edges left out at most
const JOG = 0.12;          // m: two edges this far out of line still are one wall

type Seg = { a: P2; b: P2 };
// centres of crossed boxes (two equal diagonals meeting in their middles): the sign of a shaft or a duct
export function crossMarks(segs: Seg[]): P2[] {
  const grid = new Map<string, { m: P2; u: P2; L: number }[]>(), out: P2[] = [];
  for (const s of segs) {
    const L = G.dist(s.a, s.b); if (L < 0.35 || L > 4) continue;
    const u = G.mul(G.sub(s.b, s.a), 1 / L) as P2, m: P2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], i = Math.round(m[0] / 0.06), j = Math.round(m[1] / 0.06);
    let found = false;
    for (let x = i - 1; x <= i + 1 && !found; x++) for (let y = j - 1; y <= j + 1 && !found; y++) for (const t of grid.get(x + ',' + y) || []) {
      const c = Math.abs(G.cross(u, t.u)); if (G.dist(t.m, m) > 0.04 || Math.abs(t.L - L) > 0.03 * L || c < 0.35) continue;
      // the grid lines of a round symbol cross square to each other along the drawing's axes: no box is drawn by them
      if (c > 0.995 && Math.min(Math.abs(u[0]), Math.abs(u[1])) < 0.02) continue;
      if (!out.some((p) => G.dist(p, m) < 0.05)) out.push(m); found = true; break; }
    const k = i + ',' + j; (grid.get(k) || grid.set(k, []).get(k)!).push({ m, u, L });
  }
  return out;
}

const signed = (r: P2[]) => G.signedArea(r);
interface Move { ring: P2[]; D: P2[]; gain: number; edges: [P2, P2][]; reach: number; inner: boolean }   // reach: how far an edge is run on, as a share of its own length; inner: they meet in an inner corner of the room, or in line
// the outline without the edges between i+1 and j: the edge before and the edge after run on until they meet
function shortcut(r: P2[], i: number, n: number): Move | null {
  const N = r.length, at = (k: number) => r[((k % N) + N) % N], p0 = at(i), p1 = at(i + 1), q0 = at(i + n), q1 = at(i + n + 1);
  const L1 = G.dist(p0, p1), L2 = G.dist(q0, q1); if (L1 < 0.05 || L2 < 0.05) return null;
  const u = G.mul(G.sub(p1, p0), 1 / L1) as P2, v = G.mul(G.sub(q1, q0), 1 / L2) as P2, c = G.cross(u, v), w = G.sub(q0, p1);
  let X: P2[], ends = true, reach = 0;   // (the two corners beside the chain stay, unless the edges now meet in one corner)
  if (Math.abs(c) < 0.03) {
    if (G.dot(u, v) < 0) return null;
    const along = G.dot(w, u), off = Math.abs(G.cross(u, w)); if (along < 0.02 || off > JOG) return null;
    reach = along / Math.max(L1, L2); X = off < 0.005 ? [] : [G.add(p1, G.mul(u, along)) as P2];
  } else {
    const s = G.cross(w, v) / c, t = G.cross(w, u) / c;   // p1 + s·u = q0 + t·v
    if (s < 0.05 - L1 || t > L2 - 0.05 || s > 4 || t < -4) return null;
    ends = false; reach = Math.max(s / L1, -t / L2);
    X = [G.add(p1, G.mul(u, s)) as P2];
  }
  const chain: P2[] = []; for (let k = i + 1; k <= i + n; k++) chain.push(at(k));
  const D = [...chain, ...X.slice().reverse()]; if (D.length < 3) return null;
  const rest: P2[] = []; for (let k = ends ? i + n : i + n + 1; k <= i + N + (ends ? 1 : 0); k++) rest.push(at(k));
  const ring = [...rest, ...X];
  // the chain runs the other way round the area that is gained
  const gain = -signed(D); if (Math.abs(gain) < MIN_GAIN) return null;
  const path = [p1, ...X, q0], edges: [P2, P2][] = []; for (let k = 0; k + 1 < path.length; k++) if (G.dist(path[k], path[k + 1]) > 0.02) edges.push([path[k], path[k + 1]]);
  return { ring, D, gain, edges, reach, inner: c > -0.03 };
}
const extent = (r: P2[]) => { let m = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) m = Math.max(m, G.dist(r[i], r[j])); return m; };
const width = (r: P2[]) => { const A = Math.abs(signed(r)), L = extent(r); return L ? A / L : 0; };

export function fillRooms(rooms0: RawRoom[], arch: ArchFloor, segs: Seg[], rules: SpaceRule[]): RawRoom[] {
  let rooms = rooms0; const faces = !arch.bodies.length; if (faces && !segs.length) return rooms;
  const marks = arch.crosses || [], form = numberForm(rooms);
  const solids = arch.bodies.filter((b) => b.ring.length >= 3).map((b) => ({ ring: b.ring, box: boxOf(b.ring), kind: b.kind, layer: b.layer, id: b.id }));
  const columns = solids.filter((s) => s.kind === 'column' && !/\(lines\)/.test(s.layer));   // on a column layer: crossed or not, a column
  const long = faces ? segs.filter((s) => G.dist(s.a, s.b) > 0.25).map((s) => ({ ...s, box: boxOf([s.a, s.b]) })) : [];
  const own = (r: RawRoom) => isNamed(r) || SHAFT.test(names(r)) || (!!r.number && (!form || pattern(r.number).replace(/A$/, '') === form));
  const shaftMark = (D: P2[]) => marks.some((m) => G.pointInRing(m, D) && !columns.some((c) => G.pointInRing(m, c.ring)));
  const ops = arch.openings.filter((o) => o.type !== 'opening' || o.width >= 0.5).map((o) => ({ o, m: [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2] as P2, box: boxOf([o.a, o.b]) }));
  // a crossed box read as a solid is a shaft: a space of its own, not a white spot
  for (const b of solids) { if (b.kind !== 'column' || columns.includes(b)) continue; const A = Math.abs(signed(b.ring)); if (A < 0.3 || A > MAX_FILL || !shaftMark(b.ring)) continue;
    const c = G.centroid(b.ring); if (!marks.some((m) => G.dist(m, c) < 0.1)) continue;
    const mp = G.mpFromRings([b.ring]); if (rooms.some((r) => hit(boxOf(r.ring), b.box) && G.mpArea(G.mpIntersect(mp, G.mpFromRings(rings(r)))) > 0.01)) continue;
    rooms = [...rooms, { ref: { file: arch.file, entity: 'arch:S' + b.id, layer: '(detected)' }, floorKey: arch.floorKey, ring: signed(b.ring) > 0 ? b.ring : b.ring.slice().reverse() as P2[], holes: [], labels: [] }];
    rules.push({ kind: 'shaft', room: 'arch:S' + b.id, area: A, ring: b.ring }); }
  const gone = new Set<string>();
  for (const key of rooms0.map((r) => r.ref.entity)) {
    if (gone.has(key)) continue;
    let room = rooms.find((r) => r.ref.entity === key)!;
    let ring = signed(room.ring) > 0 ? room.ring : room.ring.slice().reverse() as P2[], holes = room.holes || [], changed = 0, filled = 0; const taken: RawRoom[] = [];
    const bb = boxOf(ring), zone: Box = [bb[0] - 2, bb[1] - 2, bb[2] + 2, bb[3] + 2];
    const nearS = solids.filter((s) => hit(s.box, zone)), nearO = ops.filter((o) => hit(o.box, zone)), nearL = long.filter((s) => hit(s.box, zone));
    let others = rooms.filter((r) => r !== room && hit(boxOf(r.ring), zone)).map((r) => ({ r, rs: rings(r), box: boxOf(r.ring) }));
    // a wall, a closed opening or another room behind the new edge; what is left of an outside wall is still a wall
    // (0.15 m), so a thick or lined wall is not hollowed out
    const backed = (e: [P2, P2]) => { const L = G.dist(e[0], e[1]), u = G.mul(G.sub(e[1], e[0]), 1 / L) as P2, n: P2 = [u[1], -u[0]], N = Math.max(2, Math.round(L / 0.1)); let ok = 0;
      for (let k = 0; k < N; k++) { const s = G.add(e[0], G.mul(u, ((k + 0.5) * L) / N)); let f = false;
        const on = (d: number) => { const p = G.add(s, G.mul(n, d)) as P2, inB = (b: Box) => p[0] >= b[0] - 1e-6 && p[0] <= b[2] + 1e-6 && p[1] >= b[1] - 1e-6 && p[1] <= b[3] + 1e-6; return others.some((x) => inB(x.box) && G.pointInRings(p, x.rs)) ? 2 : nearS.some((x) => inB(x.box) && G.pointInRing(p, x.ring)) ? 1 : 0; };
        if (faces) for (let d = 0.03; d <= 0.5 && !f; d += 0.06) f = on(d) > 0;
        else { const a = Math.max(on(0.03), on(0.08)); f = a === 2 || (a === 1 && (on(0.15) > 0 || on(0.19) > 0)); }
        if (!f && faces) f = nearL.some((l) => { const c = G.unit(G.sub(l.b, l.a)); if (Math.abs(G.dot(c, n)) > 0.05) return false; const o = G.dot(G.sub(l.a, s), n), a = G.dot(G.sub(l.a, s), u), b = G.dot(G.sub(l.b, s), u); return o > -0.03 && o < 0.5 && Math.min(a, b) <= 0 && Math.max(a, b) >= 0; });
        if (f) ok++; }
      return ok >= 0.8 * N; };
    for (let pass = 0; pass < 60; pass++) {
      let best: (Move & { take: RawRoom[] }) | null = null;
      for (let i = 0; i < ring.length; i++) for (let n = 2; n <= Math.min(CHAIN, ring.length - 2); n++) {
        const m = shortcut(ring, i, n); if (!m || m.gain > MAX_FILL || m.gain < -MAX_TONGUE || (best && (m.gain > 0) === (best.gain > 0) && Math.abs(m.gain) <= Math.abs(best.gain)) || (best && best.gain < 0 && m.gain > 0)) continue;   // tongues first: no edge is run on from one
        if (G.selfIntersects(m.D) || signed(m.ring) <= 0 || G.selfIntersects(m.ring)) continue;
        const box = boxOf(m.D), w = width(m.D);
        const doors = nearO.filter((o) => hit(o.box, box, 0.3));
        if (m.gain < 0) {
          // a tongue thinner than a wall, with no door, window or label in it
          if (!m.inner || w > 0.3 || m.reach > 1 || extent(m.D) > 1.4 || doors.some((o) => G.pointInRing(o.m, m.D) || m.D.some((q, k) => G.distToSeg(o.m, q, m.D[(k + 1) % m.D.length]) < 0.15 + o.o.thickness / 2)) || (room.labels || []).some((l) => G.pointInRing(l.at, m.D))) continue;
          best = { ...m, take: [] }; continue;
        }
        if (m.reach > 3 || (extent(m.D) > 1.25 && w < 0.33)) continue;   // a length of wall
        if (shaftMark(m.D) || doors.some((o) => G.pointInRing(o.m, m.D) && Math.min(...m.D.map((q, k) => G.distToSeg(o.m, q, m.D[(k + 1) % m.D.length]))) > 0.02)) continue;
        const mp = G.mpFromRings([m.D]), take: RawRoom[] = []; let clash = false;
        for (const x of others) { if (!hit(x.box, box)) continue; const over = G.mpArea(G.mpIntersect(mp, G.mpFromRings(x.rs))); if (over < 0.004) continue;
          if (!own(x.r) && over > 0.9 * G.ringsArea(x.rs)) take.push(x.r); else { clash = true; break; } }
        if (clash || !m.edges.every(backed)) continue;
        best = { ...m, take };
      }
      if (!best) break;
      ring = G.cleanRing(best.ring, 1e-4); changed++; if (best.gain > 0) filled += best.gain;
      rules.push({ kind: best.gain > 0 ? 'filled' : 'trimmed', room: key, area: Math.abs(best.gain), ring: best.D });
      for (const t of best.take) { taken.push(t); gone.add(t.ref.entity); } if (best.take.length) others = others.filter((x) => !best!.take.includes(x.r));
    }
    if (!changed) continue;
    const made: RawRoom = { ...room, ring, holes };
    rooms = rooms.filter((r) => !taken.includes(r)).map((r) => (r === room ? made : r)); room = made;
  }
  return rooms;
}
