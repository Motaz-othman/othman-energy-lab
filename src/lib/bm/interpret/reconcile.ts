// Engineering reconciliation of the AI-assisted interpretation against the deterministic one, before any AI-influenced
// geometry becomes the authoritative model.
//
//  1. The deterministic baseline (the drawing read without AI) is kept.
//  2. The AI-assisted interpretation is read from the same source evidence.
//  3. Their differences are found and grouped into regions: rooms that are not the same polygon in both (with the openings,
//     labels and thermal relationships around them), openings found by one reading only, and rooms named differently.
//  4. Each region is judged by both interpretations against the SAME independent evidence, never against either
//     reading's own claims: the drawn line work (layers both readings agree are annotation or furniture excluded), the
//     room labels of both readings, areas stated in the drawing or a drawn schedule (AI-read areas are not independent),
//     the openings of both readings, and engineering constraints (one identity per room, no sliver rooms, a door joins
//     two spaces). Physical walls and virtual thermal boundaries are judged differently: a physical boundary one reading
//     adds must be drawn (or cross a drawn opening); a demonstrable drawn wall (two faces a wall thickness apart) one
//     reading removes counts against it; a virtual boundary must separate two room identities. The number of rooms is
//     not a criterion.
//  5. Verdict per region, symmetric: better on some criteria and worse on none -> that reading is taken; worse on some
//     and better on none -> it is not; mixed or indistinguishable -> escalated to the engineer, with the reading that is
//     better on more criteria provisionally in place (on a tie, the one whose boundaries the drawing supports better;
//     on a full tie the drawing-only reading, stated as such). An engineer's decision replaces any verdict.
//  6. The authoritative model is rebuilt through the same pipeline: the AI statements behind each region the AI reading
//     loses are withdrawn (by their local ids, interpret/trace.ts) and the drawing is read again, so the result is one
//     evidence model (overrides and later investigation keep working), never a stitched copy. Statements are withdrawn
//     in order of reach (label pairs, then statements on candidates in the region, then AI-read schedule entries, then
//     drawing-wide layer statements); a statement a region taken from the AI reading also depends on is not withdrawn
//     (conflict, escalated).
//  7. The rebuilt model is validated: every region shows the geometry decided for it, geometry outside the regions is
//     preserved, and the thermal build has no error the two readings did not have.
//  8. Safeguards: if geometry outside the regions changed, if an engineer's decision is not shown by the rebuilt model,
//     or if the rebuilt model has a new critical (error) thermal finding, the result is HELD: the
//     last valid model (the baseline, or the model before an engineer's decision) is returned unchanged, no region is
//     accepted automatically, and the conflict is escalated with the reasons.
// The trace (statements, candidate weights, solver decisions per region) stays on the device.
import type { P2, RawOpening, RawRoom } from '../types.js';
import type { Coordinated } from '../coordinate';
import * as G from '../geom';
import { buildProject, emptyAnswers } from '../build';
import { tolerancePolicy, type TolerancePolicy } from './tolerance';
import { describeStatement, filterAi } from './trace';
import type { EvItem, FloorAi, FloorEvidence, ScheduleEntry } from './types';

export type Side = 'baseline' | 'ai';
export interface Criterion { name: string; evidence: string; better: 'lower' | 'higher'; baseline: number; ai: number; favours: Side | 'neither' }
export interface BoundaryChange { kind: 'physical' | 'virtual'; in: Side; a: P2; b: P2; length: number; drawn: number; paired: number; opening: boolean }
export interface RegionTrace {
  statements: { id: string; channel: string; what: string; group: 'pair' | 'candidate' | 'schedule' | 'layer' }[];
  candidates: { id: string; kind: string; score: number; ai: { stmt: string[]; weight: number; note: string }[]; ai_decision?: { active: boolean; margin: number }; baseline_decision?: { active: boolean; margin: number } }[];
  flipped: { id: string; kind: string; score: number; baseline?: { active: boolean; margin: number }; ai?: { active: boolean; margin: number } }[];   // solver decisions in the region that differ between the readings (closed = a boundary)
  withdrawn: string[];       // statements withdrawn so the region shows the decided geometry
  restoredBy?: string;       // the statement group whose withdrawal restored it (the causal statements)
}
export interface RegionReport {
  id: string; floorKey: string; box: [number, number, number, number];
  rooms: { baseline: string[]; ai: string[] };
  boundaries: BoundaryChange[];
  openings: { baseline: number; ai: number; changed: { type: string; at: P2; in: Side }[] };
  labels: { room: string; baseline: string; ai: string }[];
  thermal: { baseline: string[]; ai: string[] };   // adjacency relationships (room pairs) only one reading has
  criteria: Criterion[];
  verdict: 'accepted' | 'rejected' | 'escalated';
  take: Side;                // the geometry decided (provisional when escalated)
  decidedBy: 'evidence' | 'engineer';
  reason: string;
  trace: RegionTrace;
  satisfied?: boolean;       // the rebuilt model shows the decided geometry
}
// status: 'applied' (the rebuilt model is the authoritative model) or 'held' (a safeguard failed: the last valid model is
// kept unchanged, nothing is accepted automatically, and the reasons are in held)
export interface Reconciliation { v: 1; status: 'applied' | 'held'; held: string[]; regions: RegionReport[]; withdrawn: Record<string, string[]>; rebuilds: number; preserved: boolean; validation: string[]; notes: string[] }

type Room = RawRoom;
// per-object caches (never stored on the rooms: a copied room must not inherit the cache of its original)
const areaCache = new WeakMap<object, number>(), boxCache = new WeakMap<object, [number, number, number, number]>();
const ringArea = (r: P2[]) => Math.abs(G.signedArea(r));
const areaOf = (r: Room) => { let a = areaCache.get(r); if (a === undefined) areaCache.set(r, (a = ringArea(r.ring) - (r.holes || []).reduce((s, h) => s + ringArea(h), 0))); return a; };
const boxOf = (r: Room) => { let b = boxCache.get(r); if (!b) boxCache.set(r, (b = r.ring.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])] as [number, number, number, number], [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number]))); return b; };
const overlapBox = (a: number[], b: number[], m = 0) => a[0] - m <= b[2] && b[0] - m <= a[2] && a[1] - m <= b[3] && b[1] - m <= a[3];
const inBox = (p: P2, b: number[], m = 0) => p[0] >= b[0] - m && p[0] <= b[2] + m && p[1] >= b[1] - m && p[1] <= b[3] + m;
const mp = (r: Room) => G.mpFromRings([r.ring, ...(r.holes || [])]);
const inter = (a: Room, b: Room) => (overlapBox(boxOf(a), boxOf(b)) ? G.mpArea(G.mpIntersect(mp(a), mp(b))) : 0);
const same = (a: Room, b: Room) => { const A = areaOf(a), B = areaOf(b); return Math.abs(A - B) <= 0.02 * Math.max(A, B, 0.5) && inter(a, b) >= 0.98 * Math.max(A, B); };
const nameOf = (r: RawRoom) => [r.number, r.name].filter(Boolean).join(' ') || 'unnamed space';
const norm = (s: string | undefined) => (s || '').toUpperCase().replace(/\s+/g, ' ').trim();
const segDist = (p: P2, a: P2, b: P2) => { const ab = G.sub(b, a), L2 = G.dot(ab, ab); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), ab) / L2)) : 0; return G.dist(p, G.add(a, G.mul(ab, t))); };
const par = (u: P2, v: P2) => Math.abs(G.cross(u, v)) <= Math.sin(Math.PI / 18);
const edgesOf = (r: RawRoom) => [r.ring, ...(r.holes || [])].flatMap((rg) => rg.map((a, i) => [a, rg[(i + 1) % rg.length]] as [P2, P2]));
const r2 = (x: number) => Math.round(x * 100) / 100;

// ---------- the independent evidence of one floor (shared by both readings) ----------
interface Independent { pol: TolerancePolicy; labels: { key: string; at: P2 }[]; areas: Map<string, number>; segs: { a: P2; b: P2; u: P2 }[]; grid: Map<string, number[]>; openings: RawOpening[]; modes: number[] }
function independent(c0: Coordinated, c1: Coordinated, fk: string): Independent {
  const a0 = c0.arch?.find((a) => a.floorKey === fk), a1 = c1.arch?.find((a) => a.floorKey === fk);
  const e0 = a0?.evidence, e1 = a1?.evidence;
  const role0 = new Map((a0?.layers || []).map((l) => [l.name, l.role])), role1 = new Map((a1?.layers || []).map((l) => [l.name, l.role]));
  // drawn lines: every layer except those BOTH readings call annotation or furniture (an uncontested reading of the layer)
  const agreedOff = (l: string) => { const x = role0.get(l), y = role1.get(l); return x === y && (x === 'annotation' || x === 'furniture'); };
  // the line work of both readings (a reading that found no rooms on a floor may keep no drawing for it), each line once
  const seen = new Set<string>(), k = (p: P2) => Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000);
  const segs = [...c0.drawing, ...c1.drawing].filter((d) => d.floorKey === fk).flatMap((d) => d.segs).filter((s) => { if (agreedOff(s.layer) || G.dist(s.a, s.b) <= 0.02) return false;
    const key = s.layer + '|' + [k(s.a), k(s.b)].sort().join('|'); if (seen.has(key)) return false; seen.add(key); return true; }).map((s) => ({ a: s.a, b: s.b, u: G.unit(G.sub(s.b, s.a)) }));
  const grid = new Map<string, number[]>();
  segs.forEach((s, i) => { const x0 = Math.floor(Math.min(s.a[0], s.b[0]) - 0.5), x1 = Math.floor(Math.max(s.a[0], s.b[0]) + 0.5), y0 = Math.floor(Math.min(s.a[1], s.b[1]) - 0.5), y1 = Math.floor(Math.max(s.a[1], s.b[1]) + 0.5);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) return; for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + ',' + y; (grid.get(k) || grid.set(k, []).get(k)!).push(i); } });
  const thick = [...(e0?.conventions.modes || []), ...(e1?.conventions.modes || [])].map((m) => m.t);
  const pol = e0?.tolerance || e1?.tolerance || tolerancePolicy(segs, thick);
  // labels of both readings, one per identity and place
  const labels: Independent['labels'] = [];
  for (const l of [...(e0?.labels || []), ...(e1?.labels || [])]) { const key = norm(l.text.replace(/@.*$/, '').replace(/^#/, '#'));
    if (!labels.some((x) => x.key === key && G.dist(x.at, l.at) <= 1)) labels.push({ key, at: l.at }); }
  // stated areas from the drawing and drawn schedules only (an area the AI read is not independent of the AI reading)
  const areas = new Map<string, number>();
  for (const x of [...(e0?.areas || []), ...(e1?.areas || [])]) if (!String(x.source).startsWith('ai-')) areas.set(norm(x.identity.replace(/@.*$/, '')), x.area);
  const openings: RawOpening[] = [];
  for (const o of [...c0.openings, ...c1.openings]) if (o.floorKey === fk && !openings.some((x) => x.type === o.type && G.dist(x.at, o.at) <= Math.max(0.3, o.width / 2))) openings.push(o);
  return { pol, labels, areas, segs, grid, openings, modes: thick };
}

// drawn support along a boundary edge: the share of it on drawn lines, and on a demonstrable wall (a second parallel line
// at one of the drawing's wall thicknesses)
function support(ind: Independent, a: P2, b: P2) {
  const L = G.dist(a, b), u = G.unit(G.sub(b, a)), n = Math.max(3, Math.min(40, Math.ceil(L / 0.1))), tol = Math.max(0.02, 2 * ind.pol.join);
  const tLo = 0.6 * ind.pol.tMin, tHi = 1.2 * ind.pol.tMax; let on = 0, two = 0;
  for (let k = 0; k <= n; k++) { const p = G.add(a, G.mul(G.sub(b, a), (k + 0.5) / (n + 1)));
    const ids = ind.grid.get(Math.floor(p[0]) + ',' + Math.floor(p[1])) || [];
    let face = false, other = false;
    for (const i of ids) { const s = ind.segs[i]; if (!par(u, s.u)) continue; const d = segDist(p, s.a, s.b); if (d <= tol) face = true; else if (d >= tLo && d <= tHi) other = true; }
    if (face) on++; if (face && other) two++; }
  return { drawn: on / (n + 1), paired: two / (n + 1) };
}

// ---------- differences ----------
interface Diff { id: string; floorKey: string; box: [number, number, number, number]; R0: Room[]; R1: Room[]; ops: { o: RawOpening; in: Side }[]; labelOnly?: boolean }
export function diffInterpretations(c0: Coordinated, c1: Coordinated): Diff[] {
  const out: Diff[] = [];
  const floors = [...new Set([...c0.rooms, ...c1.rooms].map((r) => r.floorKey))];
  for (const fk of floors) {
    const A: Room[] = c0.rooms.filter((r) => r.floorKey === fk), B: Room[] = c1.rooms.filter((r) => r.floorKey === fk);
    const mB = new Set<Room>(), mA = new Map<Room, Room>();
    for (const a of A) { const b = B.find((x) => !mB.has(x) && same(a, x)); if (b) { mB.add(b); mA.set(a, b); } }
    const U: { r: Room; s: Side }[] = [...A.filter((a) => !mA.has(a)).map((r) => ({ r, s: 'baseline' as Side })), ...B.filter((b) => !mB.has(b)).map((r) => ({ r, s: 'ai' as Side }))];
    // regions: rooms of the two readings that overlap belong together
    const parent = U.map((_, i) => i), find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < U.length; i++) for (let j = i + 1; j < U.length; j++) if (U[i].s !== U[j].s && inter(U[i].r, U[j].r) > Math.max(0.05, 0.02 * Math.min(areaOf(U[i].r), areaOf(U[j].r)))) parent[find(i)] = find(j);
    const groups = new Map<number, Diff>();
    U.forEach((u, i) => { const g = find(i); const d = groups.get(g) || groups.set(g, { id: '', floorKey: fk, box: [Infinity, Infinity, -Infinity, -Infinity], R0: [], R1: [], ops: [] }).get(g)!;
      (u.s === 'baseline' ? d.R0 : d.R1).push(u.r); const b = boxOf(u.r); d.box = [Math.min(d.box[0], b[0]), Math.min(d.box[1], b[1]), Math.max(d.box[2], b[2]), Math.max(d.box[3], b[3])]; });
    const regs = [...groups.values()];
    // rooms that are the same polygon but carry another name or number
    for (const [a, b] of mA) if (norm(nameOf(a)) !== norm(nameOf(b))) regs.push({ id: '', floorKey: fk, box: boxOf(a), R0: [a], R1: [b], ops: [], labelOnly: true });
    // openings found by one reading only: with the region around them, or as their own region
    const o0 = c0.openings.filter((o) => o.floorKey === fk), o1 = c1.openings.filter((o) => o.floorKey === fk);
    const near = (o: RawOpening, l: RawOpening[]) => l.some((x) => x.type === o.type && G.dist(x.at, o.at) <= Math.max(0.3, Math.min(o.width, x.width) / 2));
    for (const [list, other, s] of [[o0, o1, 'baseline'], [o1, o0, 'ai']] as const) for (const o of list) { if (near(o, other)) continue;
      const g = regs.find((d) => !d.labelOnly && inBox(o.at, d.box, 0.5));
      if (g) g.ops.push({ o, in: s }); else { const h = regs.find((d) => !d.R0.length && !d.R1.length && G.dist(o.at, [(d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2]) <= 1.5);
        if (h) { h.ops.push({ o, in: s }); h.box = [Math.min(h.box[0], o.at[0] - 1), Math.min(h.box[1], o.at[1] - 1), Math.max(h.box[2], o.at[0] + 1), Math.max(h.box[3], o.at[1] + 1)]; }
        else regs.push({ id: '', floorKey: fk, box: [o.at[0] - 1, o.at[1] - 1, o.at[0] + 1, o.at[1] + 1], R0: [], R1: [], ops: [{ o, in: s }] }); } }
    for (const d of regs) { const c = [(d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2]; d.id = `RG${fk.length}-${Math.round(c[0] * 10).toString(36)}-${Math.round(c[1] * 10).toString(36)}${d.labelOnly ? 'L' : d.R0.length + d.R1.length ? '' : 'O'}`; out.push(d); }
  }
  return out;
}

// ---------- judging one region against the independent evidence ----------
function judge(d: Diff, c0: Coordinated, c1: Coordinated, ind: Independent) {
  const rooms = { baseline: c0.rooms.filter((r) => r.floorKey === d.floorKey) as Room[], ai: c1.rooms.filter((r) => r.floorKey === d.floorKey) as Room[] };
  const mine = { baseline: d.R0, ai: d.R1 };
  const box = d.box, labelsIn = ind.labels.filter((l) => inBox(l.at, box, 0.05));
  const ids = (r: Room) => new Set(ind.labels.filter((l) => G.pointInRings(l.at, [r.ring, ...(r.holes || [])])).map((l) => l.key));
  const roomAt = (s: Side, p: P2) => rooms[s].find((r) => inBox(p, boxOf(r)) && G.pointInRings(p, [r.ring, ...(r.holes || [])]));
  // boundaries only one reading has (in the region)
  const tolE = Math.max(0.02, 2 * ind.pol.join);
  const onEdges = (p: P2, u: P2, rs: Room[]) => rs.some((r) => edgesOf(r).some(([a, b]) => par(u, G.unit(G.sub(b, a))) && segDist(p, a, b) <= tolE));
  const boundaries: BoundaryChange[] = [];
  for (const s of ['baseline', 'ai'] as Side[]) { const o: Side = s === 'baseline' ? 'ai' : 'baseline';
    const others = rooms[o].filter((r) => overlapBox(boxOf(r), box, 0.5));
    for (const r of mine[s]) for (const [a, b] of edgesOf(r)) { const L = G.dist(a, b); if (L < 0.3) continue; const u = G.unit(G.sub(b, a));
      let off = 0; for (let k = 1; k <= 5; k++) if (!onEdges(G.add(a, G.mul(G.sub(b, a), k / 6)), u, others)) off++;
      if (off < 3) continue;
      if (boundaries.some((x) => x.in === s && segDist(G.mul(G.add(a, b), 0.5), x.a, x.b) <= ind.pol.tMax + tolE && par(u, G.unit(G.sub(x.b, x.a))))) continue;   // the same boundary seen from the room on its other side (its other face)
      const virt = (r.virtual || []).some((v) => segDist(G.mul(G.add(a, b), 0.5), v.a, v.b) <= Math.max(tolE, ind.pol.lateral) && par(u, G.unit(G.sub(v.b, v.a))));
      const sp = support(ind, a, b), mid = G.mul(G.add(a, b), 0.5);
      const opening = ind.openings.some((x) => x.type !== 'window' && segDist(x.at, a, b) <= ind.pol.tMax + 0.1 && Math.abs(G.dot(G.sub(x.at, mid), u)) <= L / 2);
      boundaries.push({ kind: virt ? 'virtual' : 'physical', in: s, a, b, length: r2(L), drawn: r2(sp.drawn), paired: r2(sp.paired), opening }); } }
  // doors in the region: each must join two spaces (or a space and the outside), not stand inside one room
  const doors = ind.openings.filter((o) => o.type === 'door' && inBox(o.at, box, 0.3));
  const doorInside = (s: Side) => doors.filter((o) => { const dirs: P2[] = o.dir ? [[-o.dir[1], o.dir[0]]] : [[1, 0], [0, 1]]; const h = ind.pol.tMax / 2 + 0.15;
    return dirs.every((n) => { const p = roomAt(s, G.add(o.at, G.mul(n, h))), q = roomAt(s, G.sub(o.at, G.mul(n, h))); return !!p && p === q; }); }).length;
  const len = (l: BoundaryChange[]) => r2(l.reduce((t, x) => t + x.length, 0));
  const crit: Criterion[] = [];
  const add = (name: string, evidence: string, better: 'lower' | 'higher', f: (s: Side) => number, eq = 0) => {
    const b = f('baseline'), a = f('ai'), diff = a - b;
    crit.push({ name, evidence, better, baseline: r2(b), ai: r2(a), favours: Math.abs(diff) <= eq ? 'neither' : (better === 'lower') === (diff < 0) ? 'ai' : 'baseline' }); };
  if (!d.labelOnly) {
    add('identity merges', 'room labels of both readings: labels of different rooms inside one room', 'lower', (s) => mine[s].reduce((t, r) => t + Math.max(0, ids(r).size - 1), 0));
    add('labels in no room', 'room labels of both readings in the region that no room of this reading contains', 'lower', (s) => labelsIn.filter((l) => !roomAt(s, l.at)).length);
    add('rooms without a label', 'rooms over 1 m² that contain no room label of either reading', 'lower', (s) => mine[s].filter((r) => !ids(r).size && areaOf(r) >= 1).length);
    add('sliver rooms', 'engineering constraint: rooms under 0.5 m²', 'lower', (s) => mine[s].filter((r) => areaOf(r) < 0.5).length);
    add('stated areas agreeing', 'areas stated in the drawing or a drawn schedule (within 10 %)', 'higher', (s) => [...ind.areas].filter(([k, A]) => { const r = mine[s].find((x) => ids(x).has(k)); return r && Math.abs(areaOf(r) - A) <= 0.1 * A; }).length);
    add('stated areas disagreeing', 'areas stated in the drawing or a drawn schedule (more than 10 % off)', 'lower', (s) => [...ind.areas].filter(([k, A]) => { const r = mine[s].find((x) => ids(x).has(k)); return r && Math.abs(areaOf(r) - A) > 0.1 * A; }).length);
    add('physical boundaries with nothing drawn (m)', 'drawn line work: a physical boundary only this reading has, under 60 % on drawn lines and not across a drawn opening', 'lower', (s) => len(boundaries.filter((x) => x.in === s && x.kind === 'physical' && x.drawn < 0.6 && !x.opening)), 0.3);
    add('drawn walls removed (m)', 'drawn line work: two faces a wall thickness apart along a boundary only the other reading has', 'lower', (s) => len(boundaries.filter((x) => x.in !== s && x.kind === 'physical' && x.paired >= 0.6)), 0.3);
    add('virtual boundaries separating no identities', 'room labels: a virtual boundary only this reading has, without different labels either side', 'lower', (s) => boundaries.filter((x) => x.in === s && x.kind === 'virtual').filter((x) => { const m = G.mul(G.add(x.a, x.b), 0.5), u = G.unit(G.sub(x.b, x.a)), n: P2 = [-u[1] * 0.15, u[0] * 0.15];
      const p = roomAt(s, G.add(m, n)), q = roomAt(s, G.sub(m, n)); if (!p || !q || p === q) return true; const ip = ids(p), iq = ids(q); return !ip.size || !iq.size || [...ip].some((k) => iq.has(k)); }).length);
  } else {
    add('label inside the room', 'the name or number given lies inside the room', 'higher', (s) => { const r = mine[s][0], n = norm(r.name || r.number); if (!n) return 0; return ind.labels.some((l) => (l.key.includes(n) || n.includes(l.key.replace(/^#/, ''))) && G.pointInRings(l.at, [r.ring, ...(r.holes || [])])) ? 1 : 0; });
  }
  add('doors inside one room', 'openings of both readings: a door must join two spaces or a space and the outside', 'lower', doorInside);
  // thermal relationships: neighbouring room pairs (faces within the thickest wall, overlapping 0.3 m) only one reading has
  const adj = (s: Side) => { const rs = rooms[s].filter((r) => overlapBox(boxOf(r), box, ind.pol.tMax + 0.2)), out = new Set<string>();
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { if (!overlapBox(boxOf(rs[i]), boxOf(rs[j]), ind.pol.tMax + 0.05)) continue;
      const near = edgesOf(rs[i]).some(([a, b]) => { const L = G.dist(a, b), u = G.unit(G.sub(b, a)); if (L < 0.3) return false;
        return edgesOf(rs[j]).some(([p, q]) => { if (!par(u, G.unit(G.sub(q, p))) || Math.abs(G.cross(u, G.sub(p, a))) > ind.pol.tMax + 0.05) return false;
          const tp = G.dot(G.sub(p, a), u), tq = G.dot(G.sub(q, a), u); return Math.min(L, Math.max(tp, tq)) - Math.max(0, Math.min(tp, tq)) >= 0.3; }); });
      if (near) out.add([nameOf(rs[i]), nameOf(rs[j])].sort().join(' – ')); }
    return out; };
  const ab = adj('baseline'), aa = adj('ai');
  const thermal = { baseline: [...ab].filter((x) => !aa.has(x)), ai: [...aa].filter((x) => !ab.has(x)) };
  return { crit, boundaries, thermal, doors: doors.length };
}

function verdictOf(crit: Criterion[], boundaries: BoundaryChange[]): { verdict: RegionReport['verdict']; take: Side; reason: string } {
  const forAi = crit.filter((c) => c.favours === 'ai'), forB = crit.filter((c) => c.favours === 'baseline');
  const list = (l: Criterion[]) => l.map((c) => `${c.name} ${c.baseline} → ${c.ai}`).join('; ');
  if (forAi.length && !forB.length) return { verdict: 'accepted', take: 'ai', reason: `the AI-assisted reading is better on ${list(forAi)} and worse on nothing` };
  if (forB.length && !forAi.length) return { verdict: 'rejected', take: 'baseline', reason: `the AI-assisted reading is worse on ${list(forB)} and better on nothing` };
  // escalated: provisional geometry by a symmetric rule
  let take: Side, why: string;
  if (forAi.length !== forB.length) { take = forAi.length > forB.length ? 'ai' : 'baseline'; why = `better on more criteria`; }
  else { const unsup = (s: Side) => boundaries.filter((x) => x.in === s && x.kind === 'physical').reduce((t, x) => t + x.length * (1 - x.drawn), 0);
    const u0 = unsup('baseline'), u1 = unsup('ai');
    if (Math.abs(u0 - u1) > 0.3) { take = u1 < u0 ? 'ai' : 'baseline'; why = 'its boundaries are better supported by the drawn line work'; }
    else { take = 'baseline'; why = 'no independent evidence distinguishes them; the drawing-only reading stays until you decide'; } }
  return { verdict: 'escalated', take, reason: forAi.length || forB.length ? `mixed: better on ${list(forAi) || 'nothing'}; worse on ${list(forB) || 'nothing'}. Provisionally the ${take === 'ai' ? 'AI-assisted' : 'drawing-only'} reading (${why})` : `the readings differ but no independent evidence distinguishes them. Provisionally the ${take === 'ai' ? 'AI-assisted' : 'drawing-only'} reading (${why})` };
}

// ---------- trace: the AI statements, candidate weights and solver decisions in a region ----------
const AI_SRC = new Set(['ai-convention', 'ai-visual', 'ai-schedule']);
function traceOf(d: Diff, c0: Coordinated, c1: Coordinated, ai: FloorAi | undefined, ind: Independent): RegionTrace {
  const a1 = c1.arch?.find((a) => a.floorKey === d.floorKey), a0 = c0.arch?.find((a) => a.floorKey === d.floorKey), e1 = a1?.evidence;
  const st = new Map<string, RegionTrace['statements'][number]>();
  const put = (id: string, group: RegionTrace['statements'][number]['group']) => { if (!st.has(id)) st.set(id, { ...describeStatement(ai, id), group }); };
  const m = ind.pol.tMax, box = d.box, ringBox = (r: P2[]) => r.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  const dec1 = new Map((a1?.solution?.decisions || []).map((x) => [x.sep, x])), dec0 = new Map((a0?.solution?.decisions || []).map((x) => [x.sep, x]));
  const candidates: RegionTrace['candidates'] = [];
  for (const c of [...(e1?.walls || []), ...(e1?.seps || [])] as { id: string; kind: string; ring: P2[]; ev: EvItem[] }[]) {
    if (!overlapBox(ringBox(c.ring), box, m)) continue;
    const aiEv = c.ev.filter((e) => AI_SRC.has(e.source));
    if (!aiEv.length) continue;
    aiEv.forEach((e) => (e.stmt || []).forEach((s) => put(s, s.startsWith('C') ? 'layer' : 'candidate')));
    const d1 = dec1.get(c.id), d0 = dec0.get(c.id);
    candidates.push({ id: c.id, kind: c.kind, score: r2(c.ev.reduce((t, e) => t + e.weight, 0)), ai: aiEv.map((e) => ({ stmt: e.stmt || [], weight: r2(e.weight), note: e.note })), ...(d1 ? { ai_decision: { active: d1.active, margin: r2(d1.margin) } } : {}), ...(d0 ? { baseline_decision: { active: d0.active, margin: r2(d0.margin) } } : {}) });
  }
  // label pairs read by the AI between rooms of this region
  const keys = new Set(ind.labels.filter((l) => inBox(l.at, box, 0.05)).map((l) => l.key));
  for (const p of e1?.pairs || []) if (p.stmt && keys.has(norm(p.a.replace(/@.*$/, ''))) && keys.has(norm(p.b.replace(/@.*$/, '')))) p.stmt.forEach((s) => put(s, 'pair'));
  // layer statements that changed the role of a layer drawn in this region, or made a label layer read here
  const layersHere = new Set(c1.drawing.filter((x) => x.floorKey === d.floorKey).flatMap((x) => x.segs).filter((s) => inBox(s.a, box, m) || inBox(s.b, box, m)).map((s) => s.layer));
  const textLayers = new Set((e1?.labelTexts || []).filter((t) => inBox(t.at, box, m)).map((t) => t.layer));
  for (const s of e1?.conventions.ai?.stmts || []) if (s.from !== s.to && (layersHere.has(s.layer) || textLayers.has(s.layer))) put(s.id, 'layer');
  // areas the AI read from a schedule for rooms of this region
  for (const x of e1?.areas || []) if (x.source === 'ai-schedule' && keys.has(norm(x.identity.replace(/@.*$/, '')))) put(x.ref, 'schedule');
  // the solver decisions that differ (same candidate id in both readings, or decided in one only)
  const e0 = a0?.evidence, geo = new Map<string, { kind: string; ring: P2[]; ev: EvItem[] }>();
  for (const c of [...(e0?.walls || []), ...(e0?.seps || []), ...(e1?.walls || []), ...(e1?.seps || [])] as { id: string; kind: string; ring: P2[]; ev: EvItem[] }[]) if (!geo.has(c.id)) geo.set(c.id, c);
  const flipped: RegionTrace['flipped'] = [];
  for (const id of new Set([...dec0.keys(), ...dec1.keys()])) { const g = geo.get(id); if (!g || !overlapBox(ringBox(g.ring), box, 0.05)) continue;
    const x0 = dec0.get(id), x1 = dec1.get(id); if (x0 && x1 && x0.active === x1.active) continue;
    const c1e = (e1?.walls || []).concat(e1?.seps as any || []).find((w: any) => w.id === id) as { ev: EvItem[] } | undefined;
    flipped.push({ id, kind: g.kind, score: r2((c1e || g).ev.reduce((t, e) => t + e.weight, 0)), ...(x0 ? { baseline: { active: x0.active, margin: r2(x0.margin) } } : {}), ...(x1 ? { ai: { active: x1.active, margin: r2(x1.margin) } } : {}) }); }
  return { statements: [...st.values()], candidates, flipped: flipped.slice(0, 40), withdrawn: [] };
}

const fileOf = (c: Coordinated, fk: string) => c.arch?.find((a) => a.floorKey === fk)?.file || c.rooms.find((r) => r.floorKey === fk)?.ref.file || fk;
const roomsMatch = (want: Room[], c: Coordinated, fk: string) => { const rs = c.rooms.filter((r) => r.floorKey === fk) as Room[]; return want.every((w) => rs.some((r) => same(w, r))); };

export interface ReconcileInput {
  baseline: Coordinated; assisted: Coordinated;
  ai: Record<string, FloorAi>; schedule?: ScheduleEntry[];
  rebuild: (ai: Record<string, FloorAi>, schedule: ScheduleEntry[]) => Promise<Coordinated> | Coordinated;
  decisions?: Record<string, Side>;   // the engineer's choice for escalated regions (region id -> reading)
  lastValid?: Coordinated;            // the model kept if a safeguard fails (default: the baseline)
  maxRebuilds?: number;
}

export async function reconcile(x: ReconcileInput): Promise<{ c: Coordinated; report: Reconciliation }> {
  const { baseline: c0, assisted: c1 } = x, notes: string[] = [];
  const diffs = diffInterpretations(c0, c1), inds = new Map<string, Independent>();
  const indOf = (fk: string) => inds.get(fk) || inds.set(fk, independent(c0, c1, fk)).get(fk)!;
  const regions: RegionReport[] = diffs.map((d) => {
    const ind = indOf(d.floorKey), j = judge(d, c0, c1, ind);
    let v = verdictOf(j.crit, j.boundaries); const dec = x.decisions?.[d.id];
    const rep: RegionReport = { id: d.id, floorKey: d.floorKey, box: d.box.map(r2) as RegionReport['box'], rooms: { baseline: d.R0.map(nameOf), ai: d.R1.map(nameOf) }, boundaries: j.boundaries,
      openings: { baseline: d.ops.filter((o) => o.in === 'baseline').length, ai: d.ops.filter((o) => o.in === 'ai').length, changed: d.ops.map((o) => ({ type: o.o.type, at: o.o.at.map(r2) as P2, in: o.in })) },
      labels: d.labelOnly ? [{ room: nameOf(d.R0[0]), baseline: nameOf(d.R0[0]), ai: nameOf(d.R1[0]) }] : [], thermal: j.thermal, criteria: j.crit,
      verdict: v.verdict, take: v.take, decidedBy: 'evidence', reason: v.reason, trace: traceOf(d, c0, c1, x.ai[fileOf(c1, d.floorKey)], ind) };
    if (dec) { rep.take = dec; rep.decidedBy = 'engineer'; rep.reason = `the engineer chose the ${dec === 'ai' ? 'AI-assisted' : 'drawing-only'} reading (${v.reason})`; }
    return rep;
  });
  const want = (r: RegionReport) => r.take;
  const loses = regions.filter((r) => want(r) === 'baseline'), keeps = regions.filter((r) => want(r) === 'ai');
  let c = c1, rebuilds = 0; const max = x.maxRebuilds ?? 6, withdrawn: Record<string, Set<string>> = {};
  // statements a region taken from the AI reading depends on are not withdrawn
  const needed = new Set(keeps.flatMap((r) => r.trace.statements.map((s) => `${fileOf(c1, r.floorKey)}|${s.id}`)));
  const fileKey = (r: RegionReport) => fileOf(c1, r.floorKey);
  if (loses.length) {
    for (const group of ['pair', 'candidate', 'schedule', 'layer'] as const) {
      if (rebuilds >= max) break;
      const open = loses.filter((r) => !roomsMatch(diffs.find((d) => d.id === r.id)!.R0, c, r.floorKey) || !opsMatch(r, c));
      if (!open.length) break;
      let added = 0;
      for (const r of open) for (const s of r.trace.statements) if (s.group === group) {
        const k = `${fileKey(r)}|${s.id}`; if (needed.has(k)) { if (!notes.includes(`conflict:${s.id}`)) notes.push(`conflict:${s.id}`); continue; }
        const set = withdrawn[fileKey(r)] ||= new Set(); if (!set.has(s.id)) { set.add(s.id); added++; } }
      if (!added) continue;
      const ai = Object.fromEntries(Object.entries(x.ai).map(([f, v]) => [f, filterAi(v, withdrawn[f] || [])!]));
      const sched = (x.schedule || []).filter((e) => !Object.values(withdrawn).some((s) => s.has(e.ref)));
      c = await x.rebuild(ai, sched); rebuilds++;
      for (const r of open) if (roomsMatch(diffs.find((d) => d.id === r.id)!.R0, c, r.floorKey) && opsMatch(r, c)) r.trace.restoredBy = group;
    }
  }
  // validation of the rebuilt model: each region shows its decided geometry; geometry outside the regions is preserved
  for (const r of regions) { const d = diffs.find((q) => q.id === r.id)!;
    r.satisfied = roomsMatch(want(r) === 'ai' ? d.R1 : d.R0, c, r.floorKey) && opsMatch(r, c, want(r));
    r.trace.withdrawn = [...(withdrawn[fileKey(r)] || [])].filter((s) => r.trace.statements.some((t) => t.id === s));
    if (!r.satisfied && r.verdict !== 'escalated') { const was = r.verdict; r.verdict = 'escalated';
      r.reason += `. Not applied: ${was === 'rejected' ? 'withdrawing the AI statements behind this change would also change regions taken from the AI reading (shared statements: ' + (notes.filter((n) => n.startsWith('conflict:')).map((n) => n.slice(9)).join(', ') || 'none found') + ')' : 'the rebuilt model does not show the AI-assisted geometry here'}; your decision is needed`; }
    else if (!r.satisfied) r.reason += `. The provisional ${want(r) === 'ai' ? 'AI-assisted' : 'drawing-only'} geometry is not shown here (${want(r) === 'baseline' ? 'no AI statement behind the change could be withdrawn' : 'the rebuild does not show it'}); the model shows the ${want(r) === 'ai' ? 'drawing-only' : 'AI-assisted'} geometry until you decide`; }
  const common = c0.rooms.filter((a) => c1.rooms.some((b) => same(a, b)));
  const preserved = common.every((a) => c.rooms.some((b) => same(a, b)));
  if (!preserved) notes.push(`${common.filter((a) => !c.rooms.some((b) => same(a, b))).length} rooms both readings agreed on changed in the rebuild`);
  const { text: validation, fresh } = validate(c, c0, c1);
  // safeguards: nothing is accepted automatically unless the rebuilt model is consistent
  const held: string[] = [];
  if (!preserved) held.push('geometry both readings agreed on changed in the rebuild');
  const blockers = (r: RegionReport) => { const l = r.trace.statements.filter((t) => notes.includes('conflict:' + t.id)).map((t) => t.what); return l.length ? ` (it needs withdrawing ${l.join('; ')}, which regions taken from the AI reading rely on)` : ''; };
  // (a region the evidence decided but the rebuild cannot show is already escalated above, with the reason: drawing-wide
  // statements cannot be withdrawn for one region without changing others; the engineer decides it)
  for (const r of regions) if (!r.satisfied && r.decidedBy === 'engineer') held.push(`your decision for ${r.rooms.baseline.join(', ') || r.rooms.ai.join(', ') || r.id} could not be applied${blockers(r)}`);
  if (fresh.length) held.push(`${fresh.length} new critical thermal finding(s)`);
  if (held.length) {
    c = x.lastValid || c0;
    for (const r of regions) { if (r.verdict === 'accepted') r.verdict = 'escalated';
      r.reason += `. Held: ${held.join('; ')}; the last valid model is kept and your review is needed`;
      const d = diffs.find((q) => q.id === r.id)!; r.satisfied = roomsMatch(r.take === 'ai' ? d.R1 : d.R0, c, r.floorKey) && opsMatch(r, c, r.take); }
  }
  const report: Reconciliation = { v: 1, status: held.length ? 'held' : 'applied', held, regions, withdrawn: Object.fromEntries(Object.entries(withdrawn).map(([k, v]) => [k, [...v]])), rebuilds, preserved, validation, notes: notes.filter((n) => !n.startsWith('conflict:')) };
  return { c: { ...c, reconciliation: report }, report };
}

// openings of a region: the decided reading's openings are present in the model
function opsMatch(r: RegionReport, c: Coordinated, side: Side = 'baseline'): boolean {
  return r.openings.changed.every((o) => { const has = c.openings.some((x) => x.floorKey === r.floorKey && x.type === o.type && G.dist(x.at, o.at) <= 0.3); return o.in === side ? has : !has; });
}

// the thermal build of the authoritative model has no error severity finding that both readings are free of
function validate(c: Coordinated, c0: Coordinated, c1: Coordinated): { text: string[]; fresh: string[] } {
  try {
    const errs = (k: Coordinated) => new Set(buildProject(k, emptyAnswers()).findings.filter((f) => f.severity === 'error').map((f) => f.code + ':' + f.message));
    const e = errs(c), e0 = errs(c0), e1 = errs(c1), fresh = [...e].filter((m) => !e0.has(m) && !e1.has(m));
    return { fresh, text: fresh.length ? fresh.map((m) => 'new error after reconciliation: ' + m.slice(m.indexOf(':') + 1)) : [`thermal build checked: ${e.size} error finding(s), none new against the two readings`] };
  } catch (err) { const m = 'thermal build failed: ' + String((err as Error)?.message || err); return { fresh: [m], text: [m] }; }
}

// one line for the engineer (counts only; the detail is in the reconciliation report on the device)
export function reconciliationText(r: Reconciliation): string {
  if (!r.regions.length) return 'Reconciliation: the AI-assisted reading gives the same geometry as the drawing-only reading.';
  if (r.status === 'held') return `Reconciliation held: ${r.held.join('; ')}. The last valid model is kept; ${r.regions.length} region${r.regions.length > 1 ? 's' : ''} for your review.`;
  const n = (v: RegionReport['verdict']) => r.regions.filter((x) => x.verdict === v);
  const desc = (x: RegionReport) => (x.rooms.ai.length || x.rooms.baseline.length ? `${x.rooms.baseline.join(', ') || '-'} | ${x.rooms.ai.join(', ') || '-'}` : `${x.openings.changed.length} opening(s)`);
  const parts = [`Reconciliation against the drawing evidence: ${r.regions.length} region${r.regions.length > 1 ? 's differ' : ' differs'}`];
  if (n('accepted').length) parts.push(`AI-assisted geometry taken in ${n('accepted').length} (${n('accepted').map(desc).join('; ')})`);
  if (n('rejected').length) parts.push(`rejected in ${n('rejected').length} (${n('rejected').map((x) => `${desc(x)}: ${x.reason}`).join('; ')})`);
  const mine = n('escalated').filter((x) => x.decidedBy === 'engineer' && x.satisfied), open = n('escalated').length - mine.length;
  if (mine.length) parts.push(`decided by you in ${mine.length} (${mine.map((x) => `${desc(x)}: ${x.take === 'ai' ? 'AI-assisted' : 'drawing-only'}`).join('; ')})`);
  if (open) parts.push(`${open} for your review`);
  return parts.join('; ') + '.';
}
