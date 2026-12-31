// Typed geometric issues (brief section 8). Each issue has a stable id derived from what it is about (floor, rooms by
// source key, region by rounded position), so it survives rebuilds that do not change it and can be addressed by an
// investigation even when the room name is already known. Issues may be attached to a floor region with no room
// (a missing room has no room object to target).
import type { P2, Project, Space } from '../../types';
import { digest } from '../verify/fingerprint';
import { geomOn } from '../../arch/geomflags';
import { perimeter } from '../../geom';

export type IssueType =
  | 'missing-space' | 'incorrect-boundary' | 'false-wall' | 'missing-wall' | 'incorrect-opening' | 'merged-space'
  | 'split-space' | 'shaft-conflict' | 'floor-misalignment' | 'coverage-gap' | 'adjacency-conflict' | 'virtual-division'
  | 'duplicate-space' | 'outside-footprint';

export interface GeometryIssue {
  id: string; type: IssueType; floorId?: string;
  spaceIds: string[];                 // rooms concerned (none for a missing room)
  region?: { rings: P2[][]; at: P2; area: number };   // the floor region concerned, when it is not a room
  labels?: string[];                  // label texts found in the region or room
  findingCodes: string[];             // the model findings the issue came from
  message: string;
}

const key = (s: Space) => s.source.file + '|' + s.source.entity;
const at2 = (p: P2) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
const mk = (type: IssueType, about: string, rest: Omit<GeometryIssue, 'id' | 'type'>): GeometryIssue => ({ id: 'GI' + digest(type + '|' + about).slice(0, 10), type, ...rest });

export function geometryIssues(p: Project): GeometryIssue[] {
  const out: GeometryIssue[] = [], byId = new Map(p.building.spaces.map((s) => [s.id, s]));
  const name = (id: string) => { const s = byId.get(id); return s ? s.number || s.name || id : id; };
  for (const f of p.building.floors) {
    const cv = p.coverage?.[f.id]; if (!cv) continue;
    for (const pc of cv.pieces) if (pc.kind === 'uncovered' && pc.rings)
      out.push(mk('missing-space', f.id + '|' + at2(pc.at), { floorId: f.id, spaceIds: [], region: { rings: pc.rings, at: pc.at, area: pc.area }, labels: pc.labels, findingCodes: ['unexplained-area'],
        message: `${f.name}: ${pc.area.toFixed(1)} m² enclosed by walls is in no room (${pc.why}).` }));
    for (const d of cv.duplicates) {
      const a = byId.get(d.a), b = byId.get(d.b); if (!a || !b) continue;
      out.push(mk('duplicate-space', [key(a), key(b)].sort().join('&'), { floorId: f.id, spaceIds: [d.a, d.b], findingCodes: ['duplicate-space'],
        message: `${f.name}: ${name(d.a)} and ${name(d.b)} overlap by ${d.area.toFixed(1)} m².` }));
    }
    for (const o of cv.outside) {
      const s = byId.get(o.id); if (!s) continue;
      out.push(mk('outside-footprint', key(s), { floorId: f.id, spaceIds: [o.id], findingCodes: ['space-outside-footprint'],
        message: `${f.name}: ${name(o.id)} lies ${o.area.toFixed(1)} m² outside the walls of the building.` }));
    }
  }
  // several room names in one enclosed zone: the zone may be several rooms (merged) or one room with a long name
  for (const fd of p.findings) {
    if ((fd.code !== 'merged-rooms' && fd.code !== 'multi-function-label') || fd.resolved) continue;
    for (const id of fd.spaceIds || []) { const s = byId.get(id); if (!s) continue;
      out.push(mk('merged-space', key(s), { floorId: s.floorId, spaceIds: [id], findingCodes: [fd.code], message: fd.message })); }
  }
  // inferred divisions: the room was divided where no wall is drawn
  for (const s of p.building.spaces) {
    const v = s.surfaces.filter((x) => x.origin === 'virtual-division');
    if (v.length) out.push(mk('virtual-division', key(s), { floorId: s.floorId, spaceIds: [s.id], findingCodes: [],
      message: `${name(s.id)}: ${v.length} boundar${v.length > 1 ? 'ies are' : 'y is'} an inferred division with no wall drawn.` }));
  }
  // boundaries that look wrong although nothing warns (floors solved from an evidence model only): the room's area
  // disagrees with the area stated in the drawing, or a named room is a sliver. The candidates are the solver's own
  // competing decisions next to the room (candidates.ts); nothing here changes the model.
  if (geomOn('boundaryCheck')) for (const s of p.building.spaces) {
    const sus = suspiciousBoundary(p, s); if (!sus) continue;
    out.push(mk('incorrect-boundary', key(s), { floorId: s.floorId, spaceIds: [s.id], findingCodes: [sus.code], message: `${name(s.id)}: ${sus.why}` }));
  }
  // storeys moved by core registration: kept as moved or as drawn
  for (const fd of p.findings) if (fd.code === 'plans-aligned-by-cores' && fd.resolved !== 'user' && fd.floorKeys?.length)
    out.push(mk('floor-misalignment', fd.floorKeys.join('&'), { floorId: fd.floorKeys[0], spaceIds: [], findingCodes: [fd.code], message: fd.message }));
  const seen = new Set<string>();
  return out.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

// identities the solver uses ('#101' for a room number, NAME@ref for a name) that denote this room
export const shortIdentity = (x: string) => (x.startsWith('#') ? x.slice(1) : x.split('@')[0]);
export function identitiesOf(s: Space, ids: Iterable<string>): string[] {
  const num = s.number?.trim(), nm = s.name?.trim().toUpperCase();
  return [...ids].filter((x) => (num ? x === '#' + num : !!nm && !x.startsWith('#') && shortIdentity(x).trim().toUpperCase() === nm));
}
// the inferred divisions of a space whose position is uncertain (the solver's cheapest other cut costs < 0.1 more)
export function uncertainDivisions(p: Project, s: Space) {
  const arch = p.architecture?.find((a) => a.floorKey === s.floorId); if (!arch) return [];
  const r = arch.rooms.find((x) => 'arch:' + x.id === s.source.entity);
  return (r?.virtual || []).filter((v) => v.alt && v.swap !== undefined && v.swap < 0.1);
}
function suspiciousBoundary(p: Project, s: Space): { code: string; why: string } | null {
  if (geomOn('divisionCheck') && uncertainDivisions(p, s).length) return { code: 'division-uncertain', why: 'an inferred boundary (no wall drawn) could equally lie elsewhere: the solver has another cut, along the drawn walls, that costs almost the same.' };
  const arch = p.architecture?.find((a) => a.floorKey === s.floorId && a.evidence && a.solution); if (!arch?.evidence) return null;
  const A = s.floorArea;
  // a stated area (size tag or schedule) for exactly this room
  const st = arch.evidence.areas.filter((a) => identitiesOf(s, [a.identity]).length);
  const names = new Set(st.map((a) => a.identity));
  if (st.length && names.size === 1) {
    const S = st[0].area;
    if (S > 0 && Math.abs(A - S) > 0.5 && Math.abs(A - S) / S > 0.1) return { code: 'stated-area-mismatch', why: `area ${A.toFixed(1)} m² differs from the ${S.toFixed(1)} m² stated in the drawing by ${Math.round(Math.abs(A - S) / S * 100)} %; a boundary may be closed in the wrong place.` };
  }
  // a named room that is a thin strip (compactness 4πA/P² below 0.12): usually a leak along a wall or a wrong closure
  const r = s.rings[0];
  if ((s.name || s.number) && r && A >= 1) { const P = perimeter(r), q = P > 0 ? 4 * Math.PI * A / (P * P) : 1;
    if (q < 0.12) return { code: 'sliver-room', why: `a named room shaped as a thin strip (${A.toFixed(1)} m², compactness ${q.toFixed(2)}); a boundary may be closed in the wrong place.` }; }
  return null;
}
