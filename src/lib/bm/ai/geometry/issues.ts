// Typed geometric issues (brief section 8). Each issue has a stable id derived from what it is about (floor, rooms by
// source key, region by rounded position), so it survives rebuilds that do not change it and can be addressed by an
// investigation even when the room name is already known. Issues may be attached to a floor region with no room
// (a missing room has no room object to target).
import type { P2, Project, Space } from '../../types';
import { digest } from '../verify/fingerprint';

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
  // storeys moved by core registration: kept as moved or as drawn
  for (const fd of p.findings) if (fd.code === 'plans-aligned-by-cores' && fd.resolved !== 'user' && fd.floorKeys?.length)
    out.push(mk('floor-misalignment', fd.floorKeys.join('&'), { floorId: fd.floorKeys[0], spaceIds: [], findingCodes: [fd.code], message: fd.message }));
  const seen = new Set<string>();
  return out.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}
