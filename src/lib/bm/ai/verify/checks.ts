// Independent consistency checks (deterministic, browser side). Two kinds:
// 1. suspicion of one room: its category disagrees with its own geometry (area out of the range rooms of that kind have,
//    no way in, a corridor's proportions), with a size tag, with the drawing (several names in one zone), with its
//    neighbours (the same room number on both sides of a wall) or with the floors above and below (a lift or shaft found on
//    one floor only). A confidently classified room that fails one of these goes to the verification agent like an unsure
//    one: a high-confidence mistake is still a mistake.
// 2. checks of the building geometry that do not depend on any classification: floor alignment, floor area not covered by
//    any room, vertical continuity of shafts, and the consistency of thermal adjacencies.
// Nothing here changes the model; findings and suspicions only route work to the agent or to the engineer.
import * as G from '../../geom';
import type { Project, Space, Surface } from '../../types';
import { cardOf } from './knowledge';

export type SuspicionCode = 'area' | 'access' | 'shape' | 'size-tag' | 'several-names' | 'same-number' | 'vertical';
export interface Suspicion { code: SuspicionCode; weight: number; text: string; merge?: string }   // merge: id of the neighbour it may belong to

const r1 = (x: number) => Math.round(x * 10) / 10;
const UNNAMED = /^Unidentified space /;
const wallLen = (f: Surface) => (f.vertices.length >= 2 ? Math.hypot(f.vertices[1][0] - f.vertices[0][0], f.vertices[1][1] - f.vertices[0][1]) : 0);

// oriented extent of a ring: long and short side of the smallest rotated rectangle over its edge directions
export function extent(ring: [number, number][]): { long: number; short: number } {
  let best = { a: Infinity, long: 0, short: 0 };
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k], q = ring[(k + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-6) continue;
    const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of ring) { const a = v[0] * ux + v[1] * uy, b = -v[0] * uy + v[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const A = (a1 - a0) * (b1 - b0); if (A < best.a) best = { a: A, long: Math.max(a1 - a0, b1 - b0), short: Math.min(a1 - a0, b1 - b0) };
  }
  return { long: best.long, short: best.short };
}

export interface Context { byId: Map<string, Space>; floors: number; findings: Map<string, Set<string>>; group: Map<string, number> }
export function context(p: Project): Context {
  const byId = new Map(p.building.spaces.map((s) => [s.id, s]));
  const findings = new Map<string, Set<string>>();
  for (const f of p.findings || []) if (!f.resolved) for (const id of f.spaceIds || []) { const s = findings.get(id) || new Set(); s.add(f.code); findings.set(id, s); }
  const group = new Map<string, number>(); for (const s of p.building.spaces) if (s.shaftGroup) group.set(s.shaftGroup, (group.get(s.shaftGroup) || 0) + 1);
  const floors = new Set(p.building.spaces.map((s) => s.floorId)).size;
  return { byId, floors, findings, group };
}

// why this room's reading is doubtful; an empty list when nothing disagrees
export function suspicions(s: Space, cx: Context): Suspicion[] {
  const out: Suspicion[] = [];
  const card = cardOf(s.category), named = !UNNAMED.test(s.name);
  const e = extent(s.rings[0] as [number, number][]);
  const walls = s.surfaces.filter((f) => f.kind === 'wall');
  if (card && named) {
    if (s.floorArea < card.hard[0] || s.floorArea > card.hard[1]) out.push({ code: 'area', weight: 1, text: `${r1(s.floorArea)} m² is outside the range of a ${s.category} room (typically ${card.typ[0]}-${card.typ[1]} m²)` });
    const ways = walls.reduce((n, f) => n + f.openings.filter((o) => o.type !== 'window').length, 0);
    if (card.access === 'door' && !ways && s.floorArea >= 2) out.push({ code: 'access', weight: 0.6, text: 'no door or open passage found in its walls' });
    if (!card.narrow && e.short > 0 && e.short < 1.2 && e.long / e.short > 5 && s.floorArea > 4) out.push({ code: 'shape', weight: 0.6, text: `${r1(e.long)} x ${r1(e.short)} m: the proportions of a corridor or a duct` });
  }
  const fc = cx.findings.get(s.id);
  if (fc?.has('size-tag')) out.push({ code: 'size-tag', weight: 1, text: 'the area differs from the size tag written in the room by more than 10 %' });
  if (fc?.has('merged-rooms')) out.push({ code: 'several-names', weight: 1, text: 'several room names inside one enclosed zone' });
  if (named && s.number) {
    for (const f of walls) {
      const o = f.adjacentSpaceId ? cx.byId.get(f.adjacentSpaceId) : undefined;
      if (o && o.number === s.number && o.id !== s.id) { out.push({ code: 'same-number', weight: 1, text: `the room beyond one wall has the same number ${s.number}`, merge: o.id }); break; }
    }
  }
  if (cx.floors > 1 && (s.category === 'lift' || s.category === 'shaft') && s.shaftGroup && (cx.group.get(s.shaftGroup) || 0) < 2)
    out.push({ code: 'vertical', weight: 0.6, text: `a ${s.category} found on this floor only` });
  return out;
}
export const suspicionScore = (l: Suspicion[]) => l.reduce((m, x) => Math.max(m, x.weight), 0);

// ---------------- building geometry, independent of classification ----------------
export interface GeoFinding { code: 'floor-alignment' | 'uncovered' | 'vertical-continuity' | 'adjacency-reciprocity' | 'exterior-faces-room' | 'roof-covered'; severity: 'warning' | 'info'; floor?: string; floorId?: string; ring?: [number, number][]; spaceIds?: string[]; value?: number; text: string }
export interface GeoReport { findings: GeoFinding[]; stats: { floors: number; alignedPairs: number; pairs: number; uncoveredM2: number; verticalGroups: number; verticalContinuous: number; interiorSurfaces: number; reciprocal: number; exteriorWalls: number; exteriorFacingRoom: number } }

const outline = (sp: Space[]) => G.mpUnion(sp.map((s) => G.mpFromRings(s.rings)));
function bbox(sp: Space[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of sp) for (const [x, y] of s.rings[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
const shift = (m: G.MP, dx: number, dy: number): G.MP => m.map((pl) => pl.map((r) => r.map(([x, y]) => [x + dx, y + dy] as [number, number])));
const iou = (a: G.MP, b: G.MP) => { const i = G.mpArea(G.mpIntersect(a, b)), u = G.mpArea(G.mpUnion([a, b])); return u > 0 ? i / u : 0; };

export function geometryChecks(p: Project, opts: { wallGap?: number; minHole?: number } = {}): GeoReport {
  const gap = opts.wallGap ?? 0.35, minHole = opts.minHole ?? 2;
  const floors = [...p.building.floors].sort((a, b) => a.index - b.index), sp = p.building.spaces;
  const by = new Map(floors.map((f) => [f.id, sp.filter((s) => s.floorId === f.id)]));
  const byId = new Map(sp.map((s) => [s.id, s]));
  const findings: GeoFinding[] = [];
  const st: GeoReport['stats'] = { floors: floors.length, alignedPairs: 0, pairs: 0, uncoveredM2: 0, verticalGroups: 0, verticalContinuous: 0, interiorSurfaces: 0, reciprocal: 0, exteriorWalls: 0, exteriorFacingRoom: 0 };
  const outlines = new Map(floors.map((f) => [f.id, outline(by.get(f.id) || [])]));

  // 1. floor alignment: consecutive floors of similar extent should overlap; if moving one onto the other's centre would
  //    overlap them much better, the drawings were probably placed with different origins
  for (let k = 0; k + 1 < floors.length; k++) {
    const A = by.get(floors[k].id)!, B = by.get(floors[k + 1].id)!; if (A.length < 3 || B.length < 3) continue;
    const a = bbox(A), b = bbox(B), ra = a.w * a.h, rb = b.w * b.h; if (!(ra > 0 && rb > 0) || Math.max(ra, rb) / Math.min(ra, rb) > 3) continue;
    st.pairs++;
    // vertical cores (stairs, lifts, shafts) stand in the same place on aligned storeys: matching cores decide;
    // the outline comparison is only a fallback, and a strict one (storeys of different footprint are normal)
    const core = (l: Space[]) => l.filter((s) => s.category === 'stair' || s.category === 'lift' || s.category === 'shaft').map((s) => G.ringsCentroid(s.rings));
    const ca = core(A), cb = core(B), match = (dx: number, dy: number) => cb.filter((q) => ca.some((p) => Math.hypot(p[0] - q[0] - dx, p[1] - q[1] - dy) < 1)).length;
    const need = Math.max(2, Math.ceil(0.3 * Math.min(ca.length, cb.length)));
    let verdict: 'aligned' | 'shifted' | 'unknown' = 'unknown', dx = 0, dy = 0, why = '';
    if (Math.min(ca.length, cb.length) >= 2) {
      const z = match(0, 0);
      if (z >= need) verdict = 'aligned';
      else {
        let best = 0;
        for (const p of ca.slice(0, 40)) for (const q of cb.slice(0, 40)) { const m = match(p[0] - q[0], p[1] - q[1]); if (m > best) { best = m; dx = p[0] - q[0]; dy = p[1] - q[1]; } }
        if (best >= Math.max(3, need) && best > 2 * z) { verdict = 'shifted'; why = `${best} of its ${cb.length} stairs, lifts and shafts line up with those of ${floors[k].name} only when shifted`; }
      }
    } else {
      const oa = outlines.get(floors[k].id)!, ob = outlines.get(floors[k + 1].id)!;
      const now = iou(oa, ob); dx = a.cx - b.cx; dy = a.cy - b.cy; const moved = iou(oa, shift(ob, dx, dy));
      if (now < 0.2 && moved > 0.6) { verdict = 'shifted'; why = `its outline overlaps ${floors[k].name} by ${Math.round(now * 100)} %, and by ${Math.round(moved * 100)} % when shifted`; }
      else if (now > 0.5) verdict = 'aligned';
    }
    if (verdict === 'shifted' && Math.hypot(dx, dy) > 1) findings.push({ code: 'floor-alignment', severity: 'warning', floor: floors[k + 1].name, value: r1(Math.hypot(dx, dy)), text: `${floors[k + 1].name}: ${why} by ${r1(dx)}, ${r1(dy)} m. The storeys may not share an origin.` });
    else if (verdict === 'aligned') st.alignedPairs++;
  }
  // 2. uncovered floor area: rooms grown by half a wall and shrunk back close the wall gaps; holes left inside are floor
  //    area that no room covers (a missed room, an unclosed outline)
  for (const f of floors) {
    const o = outlines.get(f.id)!; if (!o.length) continue;
    const closed = G.mpOffset(G.mpOffset(o, gap), -gap);
    for (const h of G.mpRings(closed).flatMap((rs) => rs.slice(1))) {
      const a = Math.abs(G.signedArea(h)), e = extent(h as [number, number][]);
      if (a < minHole || e.short < 0.6) continue;
      st.uncoveredM2 += a;
      findings.push({ code: 'uncovered', severity: 'info', floor: f.name, floorId: f.id, ring: h as [number, number][], value: r1(a), text: `${r1(a)} m² on ${f.name} (${r1(e.long)} x ${r1(e.short)} m) is enclosed by rooms but belongs to none.` });
    }
  }
  st.uncoveredM2 = r1(st.uncoveredM2);
  // 3. vertical continuity: lifts, shafts and stairs stack; one found on a single floor of a multi-storey building is doubtful
  const groups = new Map<string, Space[]>(); for (const s of sp) if (s.shaftGroup) groups.set(s.shaftGroup, [...(groups.get(s.shaftGroup) || []), s]);
  if (floors.length > 1) for (const [, g] of groups) {
    if (g[0].category === 'stair' || g[0].category === 'lift' || g[0].category === 'shaft') {
      st.verticalGroups++;
      if (g.length > 1) st.verticalContinuous++;
      else if (g[0].category !== 'stair' || g[0].floorArea > 6) findings.push({ code: 'vertical-continuity', severity: 'info', spaceIds: [g[0].id], text: `${g[0].number || ''} ${g[0].name} (${g[0].category}) has no counterpart on the floor above or below.`.trim() });
    }
  }
  // 4. thermal adjacency: an interior surface must have its twin on the other side; an exterior wall must not have a room
  //    right behind it; a roof must not have a room above it
  const fl = new Map(floors.map((f, i) => [f.id, i]));
  for (const s of sp) for (const f of s.surfaces) {
    if (f.boundary === 'interior') {
      st.interiorSurfaces++;
      const o = f.adjacentSpaceId ? byId.get(f.adjacentSpaceId) : undefined;
      if (o && o.surfaces.some((t) => t.physicalId === f.physicalId && t.adjacentSpaceId === s.id)) st.reciprocal++;
      else findings.push({ code: 'adjacency-reciprocity', severity: 'warning', spaceIds: [s.id], text: `${s.number || s.name}: a ${f.kind} towards ${o ? o.number || o.name : 'a missing room'} has no matching surface on the other side.` });
    }
    if (f.kind === 'wall' && f.boundary === 'exterior' && f.edge) {
      st.exteriorWalls++;
      const ring = s.rings[f.edge.ring], a = ring[f.edge.index], b = ring[(f.edge.index + 1) % ring.length];
      const L = G.dist(a, b); if (L < 0.5) continue;
      const u: [number, number] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], t = (f.edge.t0 + f.edge.t1) / 2;
      const m: [number, number] = [a[0] + u[0] * t, a[1] + u[1] * t], out: [number, number] = f.edge.ring === 0 ? [u[1], -u[0]] : [-u[1], u[0]];
      const probe: [number, number] = [m[0] + out[0] * 0.6, m[1] + out[1] * 0.6];
      const hit = (by.get(s.floorId) || []).find((o) => o.id !== s.id && G.pointInRings(probe, o.rings));
      if (hit) { st.exteriorFacingRoom++; findings.push({ code: 'exterior-faces-room', severity: 'warning', spaceIds: [s.id, hit.id], text: `${s.number || s.name}: a wall marked exterior has ${hit.number || hit.name} 0.6 m behind it.` }); }
    }
    if (f.kind === 'roof' && f.boundary === 'exterior') {
      const up = floors[(fl.get(s.floorId) ?? -2) + 1]; if (!up) continue;
      const c = G.centroid(f.vertices.map((v) => [v[0], v[1]] as [number, number])), above = (by.get(up.id) || []).find((o) => G.pointInRings(c, o.rings));
      if (above && G.pointInRings(c, s.rings) && f.grossArea > 0.5) findings.push({ code: 'roof-covered', severity: 'info', spaceIds: [s.id, above.id], text: `${s.number || s.name}: its top is an exterior roof but ${above.number || above.name} on ${up.name} lies above it.` });
    }
  }
  return { findings, stats: st };
}
