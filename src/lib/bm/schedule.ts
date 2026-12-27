// Engineering schedules from the unified model. Building-level quantities use exportedSurfaces() (one side of every
// physical partition or slab), the same set written to gbXML, so Excel and gbXML cannot disagree.
import type { Project, Space, Surface, Boundary } from './types';
import { CONDITIONING_LABEL, isConditioned } from './types';
import { cardinal } from './geom';
import { categoryById } from './classify';
import { exportedSurfaces, surfaceType } from './gbxml';

export const BOUNDARY_LABEL: Record<Boundary, string> = {
  exterior: 'Outdoor air', ground: 'Ground', interior: 'Adjacent space', 'unconditioned-external': 'Unconditioned (not modelled)', adiabatic: 'Conditioned (not modelled)', unresolved: 'UNRESOLVED',
};
const KIND: Record<string, string> = { wall: 'Wall', floor: 'Floor', ceiling: 'Ceiling', roof: 'Roof' };

export const spaceLabel = (s: Space | undefined) => (s ? [s.number, s.name].filter(Boolean).join(' ') : '');
export function surfaceRow(p: Project, s: Surface) {
  const adj = s.adjacentSpaceId ? p.building.spaces.find((x) => x.id === s.adjacentSpaceId) : undefined;
  const win = s.openings.filter((o) => o.type === 'window').reduce((q, o) => q + o.area, 0);
  const door = s.openings.filter((o) => o.type === 'door').reduce((q, o) => q + o.area, 0);
  const pass = s.openings.filter((o) => o.type === 'passage').reduce((q, o) => q + o.area, 0);
  const sp = p.building.spaces.find((x) => x.id === s.spaceId)!;
  const fl = p.building.floors.find((f) => f.id === sp.floorId)!;
  return {
    id: s.id, kind: KIND[s.kind], type: surfaceType(s, fl.belowGrade), boundary: BOUNDARY_LABEL[s.boundary],
    adjacent: adj ? `${spaceLabel(adj)} (${CONDITIONING_LABEL[adj.conditioning]})` : '',
    orientation: s.kind === 'wall' || (s.kind === 'roof' && s.tilt > 1 && s.tilt < 89) ? `${cardinal(s.azimuth)} ${s.azimuth.toFixed(0)}°` : s.kind === 'floor' ? 'Down' : 'Up',
    azimuth: s.azimuth, tilt: s.tilt, gross: s.grossArea, windows: win, doors: door, passages: pass, net: s.netArea,
    note: s.note || '', unresolved: s.boundary === 'unresolved',
  };
}
export type SurfaceRow = ReturnType<typeof surfaceRow>;

export function roomHeader(p: Project, s: Space) {
  const fl = p.building.floors.find((f) => f.id === s.floorId)!;
  const ext = s.surfaces.filter((x) => x.boundary === 'exterior' || x.boundary === 'ground');
  return {
    id: s.id, number: s.number, name: s.name, category: categoryById(s.category).label, conditioning: CONDITIONING_LABEL[s.conditioning],
    floor: fl.name, elevation: s.z0, area: s.floorArea, clearHeight: s.clearHeight, shellHeight: s.top.kind === 'flat' ? s.top.z - s.z0 : NaN,
    airVolume: s.airVolume, shellVolume: s.shellVolume, perimeter: s.perimeter,
    envGross: ext.reduce((q, x) => q + x.grossArea, 0), envNet: ext.reduce((q, x) => q + x.netArea, 0),
    source: `${s.source.file} · ${s.source.entity}${s.source.layer ? ' · ' + s.source.layer : ''}`,
    labelSource: s.labelSource ? `${s.labelSource.file} · ${s.labelSource.entity}` : '',
    findings: p.findings.filter((f) => s.findings.includes(f.id) || f.spaceIds?.includes(s.id)),
    shaft: s.shaftGroup,
  };
}

export function buildingSummary(p: Project) {
  const S = p.building.spaces, exp = exportedSurfaces(p);
  const sum = (l: Surface[], k: 'grossArea' | 'netArea' = 'grossArea') => l.reduce((q, s) => q + s[k], 0);
  const cond = S.filter((s) => isConditioned(s.conditioning));
  const extW = exp.filter((s) => s.kind === 'wall' && s.boundary === 'exterior');
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const byDir = dirs.map((d) => {
    const l = extW.filter((s) => cardinal(s.azimuth) === d);
    const g = sum(l), w = l.reduce((q, s) => q + s.openings.filter((o) => o.type === 'window').reduce((a, o) => a + o.area, 0), 0);
    return { dir: d, gross: g, windows: w, doors: l.reduce((q, s) => q + s.openings.filter((o) => o.type === 'door').reduce((a, o) => a + o.area, 0), 0), passages: l.reduce((q, s) => q + s.openings.filter((o) => o.type === 'passage').reduce((a, o) => a + o.area, 0), 0), net: sum(l, 'netArea'), wwr: g ? w / g : 0 };
  });
  const roofs = exp.filter((s) => surfaceType(s, false) === 'Roof');
  return {
    floors: p.building.floors.length, rooms: S.length,
    grossArea: S.reduce((q, s) => q + s.floorArea, 0),
    conditionedArea: cond.reduce((q, s) => q + s.floorArea, 0), conditionedAirVolume: cond.reduce((q, s) => q + s.airVolume, 0),
    conditionedShellVolume: cond.reduce((q, s) => q + s.shellVolume, 0),
    excludedArea: S.filter((s) => s.conditioning === 'excluded').reduce((q, s) => q + s.floorArea, 0),
    unconditionedArea: S.filter((s) => s.conditioning === 'unconditioned' || s.conditioning === 'ventilated').reduce((q, s) => q + s.floorArea, 0),
    extWallGross: sum(extW), extWallNet: sum(extW, 'netArea'),
    windows: exp.reduce((q, s) => q + s.openings.filter((o) => o.type === 'window').reduce((a, o) => a + o.area, 0), 0),
    extDoors: extW.reduce((q, s) => q + s.openings.filter((o) => o.type === 'door').reduce((a, o) => a + o.area, 0), 0),
    extPassages: extW.reduce((q, s) => q + s.openings.filter((o) => o.type === 'passage').reduce((a, o) => a + o.area, 0), 0),
    doors: exp.reduce((q, s) => q + s.openings.filter((o) => o.type === 'door').reduce((a, o) => a + o.area, 0), 0),
    passages: exp.reduce((q, s) => q + s.openings.filter((o) => o.type === 'passage').reduce((a, o) => a + o.area, 0), 0),
    count: (() => { const c = { window: 0, door: 0, passage: 0 }; const seen = new Set<string>(); for (const s of exp) for (const o of s.openings) { const k = o.source.file + '|' + o.source.entity; if (!seen.has(k)) { seen.add(k); c[o.type]++; } } return c; })(),
    roof: sum(roofs), groundFloor: sum(exp.filter((s) => s.kind === 'floor' && s.boundary === 'ground')),
    exposedFloor: sum(exp.filter((s) => s.kind === 'floor' && s.boundary === 'exterior')),
    partitions: sum(exp.filter((s) => s.kind === 'wall' && s.boundary !== 'exterior' && s.boundary !== 'ground')),
    undergroundWalls: sum(exp.filter((s) => s.kind === 'wall' && s.boundary === 'ground')),
    byDir, physicalSurfaces: exp.length, roomSideSurfaces: S.reduce((q, s) => q + s.surfaces.length, 0),
    errors: p.findings.filter((f) => f.severity === 'error').length, warnings: p.findings.filter((f) => f.severity === 'warning').length,
  };
}

// export readiness: what blocks an approved export
export function readiness(p: Project): { ready: boolean; blockers: string[] } {
  const blockers = p.findings.filter((f) => f.severity === 'error').map((f) => f.message);
  if (!p.building.spaces.length) blockers.push('No rooms.');
  return { ready: !blockers.length, blockers };
}
