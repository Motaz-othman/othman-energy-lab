// Independent building footprint and floor coverage (brief section 6).
//
// The footprint is formed from the drawn walls, columns and opening closures only, never from the rooms, so a room
// that the reader did not find (or that was deleted) still lies inside it. Coverage then asks where the floor went:
//   accounted = union(rooms, wall footprints, exclusions)
//   uncovered = footprint − accounted
// Exclusions are pieces with evidence that they are not rooms of the thermal model: courtyards and open areas
// (labelled as such), and shafts or voids (labelled, or too small to be a room). Everything else that is wide enough
// to hold a person is reported as unexplained floor area, with any room labels found inside it.
// Rooms lying outside the footprint and rooms overlapping each other (duplicates) are reported separately.
import * as G from '../geom';
import type { ArchFloor, P2, RoomLabel } from '../types';

export type PieceKind = 'uncovered' | 'courtyard' | 'shaft' | 'void';
export interface CoveragePiece { kind: PieceKind; rings: P2[][]; area: number; at: P2; labels: RoomLabel[]; why: string }
export interface Coverage {
  basis: 'walls';
  footprintArea: number;
  roomArea: number;          // union of the rooms inside the footprint (overlaps counted once)
  wallArea: number;          // wall, column and closure footprint not covered by rooms
  exclusionArea: number;     // courtyards, shafts and voids
  uncoveredArea: number;     // unexplained floor area
  uncoveredPct: number;      // of the footprint
  pieces: CoveragePiece[];
  outside: { id: string; area: number }[];                  // room area lying outside the footprint
  duplicates: { a: string; b: string; area: number }[];      // rooms overlapping each other
}
export interface CoverageSpace { id: string; rings: P2[][] }
export interface CoverageOpts { close?: number; minWidth?: number; minArea?: number; voidArea?: number }

const OPEN = /\b(court ?yard|courtyard|patio|garden|yard|terrace|light ?well|atrium void|open (to )?(sky|air|below)|external|outdoor|landscap\w*|parking|balcony|roof)\b/i;
const SHAFT = /\b(shaft|riser|duct|void|lift|elevator|chute|flue|pipe ?space|service ?void)\b/i;

// the solid parts of a floor plan: wall and column bodies, closures and the wall continued across each opening
export function planSolids(arch: Pick<ArchFloor, 'bodies' | 'openings'>): G.MP {
  const parts: G.MP[] = arch.bodies.filter((b) => b.ring.length >= 3).map((b) => G.mpFromRings([b.ring]));
  for (const o of arch.openings) {
    const d = G.sub(o.b, o.a), L = G.len(d); if (L < 1e-6) continue;
    const u = G.mul(d, 1 / L), n: P2 = [-u[1], u[0]], h = Math.max(o.thickness, 0.05) / 2, e = 0.02;
    const a = G.sub(o.a, G.mul(u, e)), b = G.add(o.b, G.mul(u, e));
    parts.push(G.mpFromRings([[G.add(a, G.mul(n, h)), G.sub(a, G.mul(n, h)), G.sub(b, G.mul(n, h)), G.add(b, G.mul(n, h))]]));
  }
  return G.mpUnion(parts);
}

// the footprint: the solids with small gaps closed (offset out then in), filled to their outer outlines. Wall pieces
// with no room or room label inside their outline (a site wall fragment, a detail) are not part of the building.
export function buildingFootprint(arch: Pick<ArchFloor, 'bodies' | 'openings'>, evidence: P2[], close = 0.1): { footprint: G.MP; solids: G.MP } {
  const solids = planSolids(arch);
  const closed = close > 0 ? G.mpOffset(G.mpOffset(solids, close), -close) : solids;
  const outers = G.mpRings(closed).map((rs) => rs[0]).filter((r) => r.length >= 3 && evidence.some((p) => G.pointInRing(p, r)));
  return { footprint: G.mpUnion(outers.map((r) => G.mpFromRings([r]))), solids };
}

const bboxOf = (rs: P2[][]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of rs[0]) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } return [x0, y0, x1, y1]; };

export function floorCoverage(arch: ArchFloor, spaces: CoverageSpace[], o: CoverageOpts = {}): Coverage | null {
  if (!arch.bodies.length) return null;
  const minWidth = o.minWidth ?? 0.6, minArea = o.minArea ?? 1, voidArea = o.voidArea ?? 2.5;
  const labels: RoomLabel[] = [...arch.rooms.flatMap((r) => r.labels), ...arch.outside, ...(arch.tags || [])];
  const tagSet = new Set((arch.tags || []).map((t) => t.ref)), tagged = tagSet.size >= 5;
  const evidence = [...spaces.map((s) => G.ringsCentroid(s.rings)), ...labels.map((l) => l.at)];
  const { footprint, solids } = buildingFootprint(arch, evidence, o.close ?? 0.1);
  const footprintArea = G.mpArea(footprint);
  if (footprintArea < 1) return null;
  const sp = spaces.map((s) => ({ id: s.id, mp: G.mpFromRings(s.rings), box: bboxOf(s.rings), area: G.ringsArea(s.rings) }));
  const rooms = G.mpUnion(sp.map((s) => s.mp));
  const inRooms = G.mpIntersect(rooms, footprint);
  const roomArea = G.mpArea(inRooms);
  const wallArea = G.mpArea(G.mpDiff(G.mpIntersect(solids, footprint), rooms));
  const free = G.mpDiff(footprint, G.mpUnion([rooms, solids]));

  const pieces: CoveragePiece[] = [];
  for (const rs of G.mpRings(free)) {
    const area = G.ringsArea(rs); if (area < 0.05) continue;
    const mp = G.mpFromRings(rs);
    // pieces narrower than minWidth everywhere (drawing tolerance between room outlines and wall faces) are not floor
    if (!G.mpOffset(mp, -minWidth / 2).length) continue;
    const inside = labels.filter((l) => G.pointInRings(l.at, rs));
    const names = inside.map((l) => l.text).join(' ');
    const at = G.ringsCentroid(rs);
    let kind: PieceKind = 'uncovered', why = 'no room covers it';
    const air = (arch.rules || []).find((r) => r.kind === 'outdoor' && G.mpArea(G.mpIntersect(mp, G.mpFromRings([r.ring]))) > 0.5 * area);
    if (air) { kind = 'courtyard'; why = 'read as an outdoor area (an open side without a wall)'; }
    else if (OPEN.test(names)) { kind = 'courtyard'; why = `labelled "${inside.find((l) => OPEN.test(l.text))!.text}" (open area, not a room)`; }
    else if (SHAFT.test(names)) { kind = 'shaft'; why = `labelled "${inside.find((l) => SHAFT.test(l.text))!.text}" (shaft or void)`; }
    else if (!inside.length && area < voidArea) { kind = 'void'; why = `unlabelled enclosed space of ${area.toFixed(1)} m² (too small for a room: shaft or void)`; }
    else if (area < minArea) continue;
    else if (inside.length) why = `room labels inside but no room: ${[...new Set(inside.map((l) => l.text))].slice(0, 4).join(', ')}`;
    if (kind === 'uncovered' && tagged && !inside.some((l) => tagSet.has(l.ref))) why += '; no room number inside (may be an outdoor area)';
    pieces.push({ kind, rings: rs, area, at, labels: inside, why });
  }
  pieces.sort((a, b) => b.area - a.area);
  const sum = (k: PieceKind[]) => pieces.filter((p) => k.includes(p.kind)).reduce((t, p) => t + p.area, 0);
  const uncoveredArea = sum(['uncovered']), exclusionArea = sum(['courtyard', 'shaft', 'void']);

  const outside = sp.map((s) => ({ id: s.id, area: G.mpArea(G.mpDiff(s.mp, footprint)) })).filter((x) => x.area > Math.max(0.5, 0.05 * (sp.find((s) => s.id === x.id)!.area)));
  const duplicates: Coverage['duplicates'] = [];
  for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) {
    const a = sp[i], b = sp[j];
    if (a.box[2] <= b.box[0] || b.box[2] <= a.box[0] || a.box[3] <= b.box[1] || b.box[3] <= a.box[1]) continue;
    const ov = G.mpArea(G.mpIntersect(a.mp, b.mp));
    if (ov > Math.max(0.5, 0.1 * Math.min(a.area, b.area))) duplicates.push({ a: a.id, b: b.id, area: ov });
  }
  return { basis: 'walls', footprintArea, roomArea, wallArea, exclusionArea, uncoveredArea, uncoveredPct: (100 * uncoveredArea) / footprintArea, pieces, outside, duplicates };
}
