// Geometry corrections made on the drawing overlay. Stored as a list (with times) in the answers and replayed on every
// build, so every quantity of every affected room, surface and the building totals recalculates from the corrected
// outlines. Rooms are addressed by their source key (file|entity); split pieces get key~1, key~2 …
import type { P2, RawRoom, RawImport, RoomLabel } from '../types';
import * as G from '../geom';
import { nameRoom, roomFindings } from './detect';

// why: where a correction came from (an AI-selected candidate keeps its issue, candidate id, confidence and reason)
export interface EditOrigin { by: 'ai' | 'engineer' | 'rule'; issue?: string; candidate?: string; reason?: string; confidence?: number; confirmed?: boolean }
export type Edit = { t: number; anchor?: P2; next?: P2; why?: EditOrigin } & (
  | { op: 'move'; room: string; ring: number; i: number; to: P2 }
  | { op: 'insert'; room: string; ring: number; i: number; at: P2 }   // new vertex after index i
  | { op: 'remove'; room: string; ring: number; i: number }
  | { op: 'split'; room: string; a: P2; b: P2; virtual?: boolean }   // virtual: a thermal-zone division where no wall is drawn (an air boundary)
  | { op: 'merge'; rooms: [string, string] }
  | { op: 'delete'; room: string }
  | { op: 'add'; room: string; floorKey: string; ring: P2[]; labels?: RoomLabel[] }   // a room drawn over floor area no room covers (proposed by the geometry check); labels: drawing labels found in that area
);
export const roomKey = (r: { ref: { file: string; entity: string } }) => r.ref.file + '|' + r.ref.entity;

export interface EditResult { rooms: RawRoom[]; findings: RawImport['findings']; applied: number; skipped: string[]; touched: Set<string> }

export function applyEdits(input: RawRoom[], edits: Edit[] | undefined, maxWall = 0.75): EditResult {
  const findings: RawImport['findings'] = [], skipped: string[] = [];
  if (!edits?.length) return { rooms: input, findings, applied: 0, skipped, touched: new Set() };
  let rooms = input.map((r) => ({ ...r, ring: r.ring.map((p) => [p[0], p[1]] as P2), holes: (r.holes || []).map((h) => h.map((p) => [p[0], p[1]] as P2)) }));
  const touched = new Set<string>();
  const find = (k: string) => rooms.find((r) => roomKey(r) === k);
  const ringOf = (r: RawRoom, k: number) => (k === 0 ? r.ring : r.holes![k - 1]);
  const setRing = (r: RawRoom, k: number, v: P2[]) => { if (k === 0) r.ring = v; else r.holes![k - 1] = v; };
  let applied = 0;
  for (const e of edits) {
    const fail = (why: string) => skipped.push(`${e.op}: ${why}`);
    if (e.op === 'move' || e.op === 'insert' || e.op === 'remove') {
      const r = find(e.room); if (!r) { fail('room not found'); continue; }
      const ring = ringOf(r, e.ring); if (!ring || e.i < 0 || e.i >= ring.length) { fail('vertex not found'); continue; }
      // Display rings may be cleaned or reversed. Resolve the original vertex by
      // coordinate so a saved correction cannot silently move a different point.
      let i=e.i;
      if(e.anchor){
        i=ring.findIndex(v=>G.dist(v,e.anchor!)<1e-5);
        if(i<0){ fail('vertex changed');continue; }
        if(e.op==='insert'&&e.next){
          const prev=(i+ring.length-1)%ring.length;
          if(G.dist(ring[prev],e.next)<1e-5)i=prev;
          else if(G.dist(ring[(i+1)%ring.length],e.next)>=1e-5){ fail('edge changed'); continue; }
        }
      }
      const next = ring.map((p) => [p[0], p[1]] as P2);
      if (e.op === 'move') next[i] = [e.to[0], e.to[1]];
      else if (e.op === 'insert') next.splice(i + 1, 0, [e.at[0], e.at[1]]);
      else { if (next.length <= 3) { fail('a room needs three vertices'); continue; } next.splice(i, 1); }
      if (Math.abs(G.signedArea(next))<0.05 || G.selfIntersects(next)) { fail('the outline would cross itself'); continue; }
      setRing(r, e.ring, next); touched.add(roomKey(r)); applied++;
    } else if (e.op === 'split') {
      const r = find(e.room); if (!r) { fail('room not found'); continue; }
      const pieces = splitRoom(r, e.a, e.b);
      if (pieces.length !== 2) { fail('the line does not cut the room in two'); continue; }
      const k = roomKey(r);
      const made = pieces.map((rs, i) => ({ ...r, ref: { ...r.ref, entity: r.ref.entity + '~' + (i + 1) }, ring: rs[0], holes: rs.slice(1),
        labels: (r.labels || []).filter((l) => G.pointInRings(l.at, rs)),
        ...(e.virtual ? { virtual: [...(r.virtual || []), { id: 'ES' + Math.round(e.a[0] * 100).toString(36) + '_' + Math.round(e.a[1] * 100).toString(36) + '_' + Math.round(e.b[0] * 100).toString(36) + '_' + Math.round(e.b[1] * 100).toString(36), a: e.a, b: e.b, origin: 'thermal-zone' as const, sourceRefs: ['edit:' + k, ...(e.why?.issue ? [e.why.issue] : [])], confidence: e.why?.confidence ?? 0.9, inferred: false }] } : {}) }));
      rooms = rooms.flatMap((x) => (roomKey(x) === k ? made : [x]));
      made.forEach((m) => touched.add(roomKey(m))); applied++;
    } else if (e.op === 'merge') {
      const a = find(e.rooms[0]), b = find(e.rooms[1]); if (!a || !b || a === b) { fail('rooms not found'); continue; }
      // rooms on either side of a wall: the wall between them (where their faces look at each other, up to the partition
      // thickness limit) becomes part of the merged room; the walls that remain keep their faces
      const u = G.mpRings(G.mpUnion([G.mpFromRings([a.ring, ...(a.holes || [])]), G.mpFromRings([b.ring, ...(b.holes || [])]), ...wallBetween(a.ring, b.ring, maxWall).map((q) => G.mpFromRings([q]))]));
      if (u.length !== 1) { fail(`the rooms are not next to each other (no shared wall up to ${maxWall} m thick)`); continue; }
      a.ring = G.cleanRing(u[0][0], 1e-4); a.holes = u[0].slice(1).map((h) => G.cleanRing(h, 1e-4, false));
      a.labels = [...(a.labels || []), ...(b.labels || [])];
      rooms = rooms.filter((x) => x !== b); touched.add(roomKey(a)); applied++;
    } else if (e.op === 'add') {
      if (find(e.room)) { fail('room already added'); continue; }
      const ring = G.cleanRing(e.ring.map((p) => [p[0], p[1]] as P2), 1e-4), a = Math.abs(G.signedArea(ring));
      if (ring.length < 3 || a < 0.5 || G.selfIntersects(ring)) { fail('the outline is not a valid room'); continue; }
      const over = rooms.filter((r) => r.floorKey === e.floorKey).reduce((t, r) => t + G.mpArea(G.mpIntersect(G.mpFromRings([ring]), G.mpFromRings([r.ring, ...(r.holes || [])]))), 0);
      if (over > 0.05 * a) { fail('the area overlaps rooms already there'); continue; }
      const [file, entity] = [e.room.slice(0, e.room.indexOf('|')), e.room.slice(e.room.indexOf('|') + 1)];
      rooms.push({ ref: { file, entity }, floorKey: e.floorKey, ring, holes: [], labels: (e.labels || []).filter((l) => G.pointInRing(l.at, ring)).map((l) => ({ ...l })), hint: 'room added by the engineer over floor area no room covered; set its name and category' });
      applied++;
    } else if (e.op === 'delete') {
      const r = find(e.room); if (!r) { fail('room not found'); continue; }
      rooms = rooms.filter((x) => x !== r); applied++;
    }
  }
  for (const r of rooms) if (touched.has(roomKey(r))) {
    if (r.labels) { nameRoom(r); roomFindings(r, findings, r.ref.file); }
    r.hint = undefined;
  }
  if (skipped.length) findings.push({ severity: 'warning', code: 'edit-skipped', message: `${skipped.length} correction${skipped.length > 1 ? 's' : ''} could not be applied: ${skipped.slice(0, 3).join('; ')}.` });
  return { rooms, findings, applied, skipped, touched };
}

// The footprint of the wall separating two rooms: for each pair of facing edges (antiparallel, room B on the outer side
// of room A's edge, 1 mm to maxWall apart) the quadrilateral between the parts of the two faces that overlap.
export function wallBetween(ra: P2[], rb: P2[], maxWall: number): P2[][] {
  const A = G.signedArea(ra) > 0 ? ra : [...ra].reverse(), B = G.signedArea(rb) > 0 ? rb : [...rb].reverse();
  const out: P2[][] = [];
  for (let i = 0; i < A.length; i++) {
    const p = A[i], q = A[(i + 1) % A.length], La = G.dist(p, q); if (La < 0.05) continue;
    const ua = G.unit(G.sub(q, p));
    for (let j = 0; j < B.length; j++) {
      const s = B[j], t = B[(j + 1) % B.length]; if (G.dist(s, t) < 0.05) continue;
      const ub = G.unit(G.sub(t, s)), cosab = G.dot(ua, ub);
      if (cosab > -0.995) continue;                                  // facing faces run in opposite directions
      const side = (x: P2) => ua[0] * (x[1] - p[1]) - ua[1] * (x[0] - p[0]);   // > 0 inside A (left of a CCW edge)
      const d0 = -side(s), d1 = -side(t);
      if (Math.min(d0, d1) < 0.001 || Math.max(d0, d1) > maxWall) continue;
      const ts = G.dot(G.sub(s, p), ua), tt = G.dot(G.sub(t, p), ua);
      const t0 = Math.max(0, Math.min(ts, tt)), t1 = Math.min(La, Math.max(ts, tt));
      if (t1 - t0 < 0.05) continue;
      const onB = (x: number): P2 => G.add(s, G.mul(ub, (x - ts) / cosab));
      out.push([G.add(p, G.mul(ua, t0)), G.add(p, G.mul(ua, t1)), onB(t1), onB(t0)]);
    }
  }
  return out;
}

// Clip by the full line to avoid cutting spurious end caps. Require the actual cut to lie within the extended stroke.
export function splitRoom(r: RawRoom, a: P2, b: P2): P2[][][] {
  const L = G.dist(a, b); if (L < 0.05) return [];
  const u = G.unit(G.sub(b, a)), n: P2 = [-u[1], u[0]], ext = 0.5;
  const rs = [r.ring, ...(r.holes || [])];
  const xs = rs.flat().map((p) => p[0]), ys = rs.flat().map((p) => p[1]);
  const D = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 1;
  const along = (p: P2) => (p[0]-a[0])*u[0] + (p[1]-a[1])*u[1];
  const span = rs.flat().map(along);
  const a0 = G.add(a, G.mul(u, Math.min(...span)-1)), b0 = G.add(a, G.mul(u, Math.max(...span)+1));
  const left: P2[] = [a0, b0, G.add(b0, G.mul(n, D)), G.add(a0, G.mul(n, D))];
  const room = G.mpFromRings(rs);
  const A = G.mpRings(G.mpIntersect(room, G.mpFromRings([left]))), B = G.mpRings(G.mpDiff(room, G.mpFromRings([left])));
  if (A.length !== 1 || B.length !== 1 || [A[0], B[0]].some(part => G.ringsArea(part) <= .05)) return [];
  const cuts = A[0].flat().filter(p => Math.abs((p[0]-a[0])*n[0] + (p[1]-a[1])*n[1]) < 1e-6);
  if (cuts.length < 2 || cuts.some(p => along(p) < -ext || along(p) > L+ext)) return [];
  const keep = [...A, ...B].map((p) => [G.cleanRing(p[0], 1e-4), ...p.slice(1).map((h) => G.cleanRing(h, 1e-4, false))]);
  return keep;
}
