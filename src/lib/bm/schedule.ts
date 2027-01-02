// Engineering schedules from the unified model, with dependency-based statuses. Building-level quantities use
// exportedSurfaces() (one side of every physical partition or slab), the same set written to gbXML.
// Every quantity is a Q: its value and status. A quantity that depends on a missing input has no value (null) and
// says what it waits for; it is never shown or exported as a number. Quantities that depend on an assumption are
// marked assumed. Everything here is deterministic code; nothing depends on AI.
import type { Project, Space, Surface, Boundary, Status, Opening, Floor, Conditioning, P2 } from './types';
import { CONDITIONING_LABEL, CONDITIONING_SHORT, isConditioned, derive, STATUS_LABEL } from './types';
import { cardinal } from './geom';
import * as G from './geom';
import { typeDef } from './classify';
import { SPACE_TYPES, typeById, typeLabel, standardLabel } from './spacetypes';
import type { Answers } from './build';
import { exportedSurfaces, surfaceType } from './gbxml';

export interface Q { v: number | null; st: Status; why?: string }
export const q = (v: number, st: Status, why?: string): Q => (st === 'missing' ? { v: null, st, why } : { v, st, why: st === 'assumed' || st === 'conflict' ? why : undefined });
export function sumQ(l: Q[]): Q {
  if (!l.length) return { v: 0, st: 'calculated' };
  const st = derive(...l.map((x) => x.st));
  if (st === 'missing') return { v: null, st, why: [...new Set(l.filter((x) => x.st === 'missing').map((x) => x.why).filter(Boolean))].join('; ') };
  return { v: l.reduce((s, x) => s + (x.v as number), 0), st, why: st === 'assumed' || st === 'conflict' ? [...new Set(l.filter((x) => x.st === st).map((x) => x.why).filter(Boolean))].join('; ') : undefined };
}
const ratio = (a: Q, b: Q): Q => (a.v === null || b.v === null ? { v: null, st: 'missing', why: a.v === null ? a.why : b.why } : { v: b.v ? a.v / b.v : 0, st: derive(a.st, b.st) });
export { STATUS_LABEL };

export const BOUNDARY_LABEL: Record<Boundary, string> = {
  exterior: 'Outdoor air', ground: 'Ground', interior: 'Adjacent space', 'unconditioned-external': 'Unconditioned (not modelled)', adiabatic: 'Conditioned (not modelled)', unresolved: 'Not stated',
};
const KIND: Record<string, string> = { wall: 'Wall', floor: 'Floor', ceiling: 'Ceiling', roof: 'Roof' };
export const spaceLabel = (s: Space | undefined) => (s ? [s.number, s.name].filter(Boolean).join(' ') : '');

// Each recalculation produces a new project. Release derived indexes with it.
const index = new WeakMap<Project, Map<string, Space>>();
function spaceOf(p: Project, id: string) {
  let rooms=index.get(p);
  if (!rooms) {
    rooms=new Map(p.building.spaces.map(s=>[s.id,s]));
    index.set(p,rooms);
  }
  return rooms.get(id)!;
}
const floorOf = (p: Project, s: Space) => p.building.floors.find((f) => f.id === s.floorId)!;

// ---- dependencies of one surface ----
export function openingArea(o: Opening): Q {
  if (o.conflict) return q(o.area, 'conflict', o.conflict);
  return o.heightSource === 'default' ? q(o.area, 'assumed', 'default opening height') : q(o.area, 'calculated');
}
// gross area of one surface: walls depend on the room height; a surface whose boundary is assumed (roof above, ground
// below, undrawn areas) carries that assumption into the envelope totals it is counted in
export function surfaceGross(p: Project, s: Surface): Q {
  const b = boundaryStatus(p, s), bst: Status = b.st === 'assumed' ? 'assumed' : 'calculated';
  if (s.kind !== 'wall') return q(s.grossArea, bst, b.why);
  const sp = spaceOf(p, s.spaceId), st = derive(sp.st.top, bst);
  return q(s.grossArea, st, sp.st.top === 'calculated' || sp.st.top === 'confirmed' || sp.st.top === 'extracted' ? b.why : `floor-to-floor height of ${floorOf(p, sp).name}`);
}
const openQ = (s: Surface, t?: Opening['type']) => sumQ(s.openings.filter((o) => !t || o.type === t).map(openingArea));
export function surfaceNet(p: Project, s: Surface): Q {
  const g = surfaceGross(p, s), o = openQ(s);
  if (g.v === null) return g;
  const st = derive(g.st, o.st);
  return { v: s.netArea, st, why: st === 'assumed' ? o.why : undefined };
}
// the boundary of a surface is missing where the condition beyond it was not stated
export function boundaryStatus(p: Project, s: Surface): { st: Status; why?: string } {
  if (s.boundary !== 'unresolved') return s.note?.includes('(assumed)') ? { st: 'assumed', why: s.note.replace(' (assumed)', '') } : { st: s.note?.includes('(stated)') || s.note?.includes('stated ') ? 'confirmed' : 'calculated' };
  if (s.kind === 'floor' && s.note?.includes('below the lowest')) return { st: 'missing', why: 'condition below the lowest floor' };
  if ((s.kind === 'ceiling' || s.kind === 'roof') && s.note?.includes('above the top')) return { st: 'missing', why: 'condition above the top floor' };
  return { st: 'missing', why: 'condition of the undrawn enclosed areas' };
}
export function orientation(p: Project, s: Surface): { text: string; az: Q } {
  const vertical = s.kind === 'wall' || (s.kind === 'roof' && s.tilt > 1 && s.tilt < 89);
  if (!vertical) return { text: s.kind === 'floor' ? 'Down' : 'Up', az: q(s.azimuth, 'calculated') };
  // without north evidence plan up is assumed to be north (0°): directions are given and marked assumed
  if (p.basis.north === 'conflict') return { text: `${cardinal(s.azimuth)} ${s.azimuth.toFixed(0)}°`, az: q(s.azimuth, 'conflict', 'conflicting true north evidence') };
  if (p.basis.north === 'assumed') return { text: `${cardinal(s.azimuth)} ${s.azimuth.toFixed(0)}°`, az: { v: s.azimuth, st: 'assumed', why: 'true north assumed plan up' } };
  return { text: `${cardinal(s.azimuth)} ${s.azimuth.toFixed(0)}°`, az: q(s.azimuth, 'calculated') };
}
// one engineering category per surface: External wall, Wall / Floor / Ceiling partition, Roof, Ground floor ...
// (a partition is any internal surface that stays in the schedule, i.e. one facing a room or area at another condition)
export function surfaceName(s: Surface, belowGrade: boolean, _adjCond?: Conditioning): string {
  const b = s.boundary, part = b === 'interior' || b === 'unconditioned-external' || b === 'adiabatic';
  if (s.kind === 'wall') return part ? 'Wall partition' : ({ exterior: 'External wall', ground: 'Underground wall', unresolved: 'Wall' } as Record<string, string>)[b];
  if (s.kind === 'floor') return part ? 'Floor partition' : ({ exterior: 'Exposed floor', ground: belowGrade ? 'Underground slab' : 'Ground floor', unresolved: 'Floor' } as Record<string, string>)[b];
  if (s.kind === 'roof' || b === 'exterior') return 'Roof';
  return part ? 'Ceiling partition' : ({ ground: 'Ceiling', unresolved: 'Ceiling' } as Record<string, string>)[b];
}
// not applicable to the room's loads, so not shown in the room schedule: internal surfaces between two
// comfort-conditioned rooms (air-conditioned or cooled, either side) and adiabatic surfaces. Partitions to special
// (freezer, cold room), ventilated, unconditioned or excluded rooms stay. gbXML and Excel keep every surface.
const COMFORT = (c: Conditioning) => c === 'ac' || c === 'heating' || c === 'cooling';
export function isConditionedInterior(p: Project, s: Surface): boolean {
  if (s.boundary !== 'interior' || !s.adjacentSpaceId) return false;
  const adj = spaceOf(p,s.adjacentSpaceId!);
  return !!adj && COMFORT(spaceOf(p, s.spaceId).conditioning) && COMFORT(adj.conditioning);
}
// a partition between two unconditioned (or ventilation-only) rooms carries no load either
const FREE = (c: Conditioning) => c === 'unconditioned' || c === 'ventilated';
export function isUnconditionedInterior(p: Project, s: Surface): boolean {
  if (s.boundary !== 'interior' || !s.adjacentSpaceId) return false;
  const adj = spaceOf(p, s.adjacentSpaceId!);
  return !!adj && FREE(spaceOf(p, s.spaceId).conditioning) && FREE(adj.conditioning);
}
// surfaces without thermal load: adiabatic, or partitions between rooms at the same kind of condition
// (an undrawn unconditioned area beside a space that is not conditioned either is at the same condition too)
export const notApplicable = (p: Project, s: Surface) => s.boundary === 'adiabatic' || isConditionedInterior(p, s) || isUnconditionedInterior(p, s) || (s.boundary === 'unconditioned-external' && readV2(p) && FREE(spaceOf(p, s.spaceId).conditioning));
// drawings read by engine v2
export const readV2 = (p: Project) => !!p.architecture?.some((a) => a.rules);

// The direction each outside wall of a space faces: one of eight, from its true azimuth (so it follows the north angle).
// A short return of a wall (the side of a pier, a step in the face) belongs to the wall it is part of and makes no
// direction of its own.
export const WALL_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const DIR_NAME: Record<string, string> = { N: 'North', NE: 'North-east', E: 'East', SE: 'South-east', S: 'South', SW: 'South-west', W: 'West', NW: 'North-west' };
export const isOutsideWall = (s: Surface) => s.kind === 'wall' && (s.boundary === 'exterior' || s.boundary === 'ground');
const facings = new WeakMap<Space, { key: string; map: Map<string, string> }>();
export function wallFacing(sp: Space): Map<string, string> {
  const walls = sp.surfaces.filter(isOutsideWall), key = walls.map((w) => w.id + w.azimuth + w.boundary).join(), had = facings.get(sp); if (had?.key === key) return had.map;
  const out = new Map(walls.map((w) => [w.id, cardinal(w.azimuth)] as const)), sum = new Map<string, { a: number; l: number; glass: boolean }>();
  const len = (w: Surface) => (w.edge ? w.edge.t1 - w.edge.t0 : 0);
  for (const w of walls) { const d = out.get(w.id)!, x = sum.get(d) || { a: 0, l: 0, glass: false }; x.a += w.grossArea; x.l = Math.max(x.l, len(w)); x.glass ||= w.openings.length > 0; sum.set(d, x); }
  const big = Math.max(0, ...[...sum.values()].map((x) => x.a)), small = (d: string) => { const x = sum.get(d)!; return !x.glass && x.l < 0.6 && x.a < 0.2 * big; };
  const main = walls.filter((w) => !small(out.get(w.id)!)), gap = (a: Surface, b: Surface) => Math.min(...a.vertices.flatMap((p) => b.vertices.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))));
  if (main.length) for (const w of walls) if (small(cardinal(w.azimuth))) { const to = main.map((m) => ({ m, d: gap(w, m) })).sort((a, b) => a.d - b.d || b.m.grossArea - a.m.grossArea)[0]; out.set(w.id, cardinal(to.m.azimuth)); }
  facings.set(sp, { key, map: out }); return out;
}
export function surfaceRow(p: Project, s: Surface) {
  const adj = s.adjacentSpaceId ? spaceOf(p,s.adjacentSpaceId!) : undefined;
  const sp = spaceOf(p, s.spaceId), fl = floorOf(p, sp);
  const o = orientation(p, s), b = boundaryStatus(p, s);
  return {
    id: s.id, kind: KIND[s.kind], type: s.boundary === 'unresolved' ? '' : surfaceType(s, fl.belowGrade), boundary: BOUNDARY_LABEL[s.boundary], boundarySt: b.st, boundaryWhy: b.why,
    adjacent: adj ? `${spaceLabel(adj)} (${CONDITIONING_LABEL[adj.conditioning]})` : '', name: surfaceName(s, fl.belowGrade, adj?.conditioning), adjacentRoom: adj ? spaceLabel(adj) : '', adjacentCond: adj ? CONDITIONING_LABEL[adj.conditioning] : '', adjacentShort: adj ? CONDITIONING_SHORT[adj.conditioning] : '',
    orientation: o.text, azimuth: o.az, tilt: s.tilt,
    length: s.kind === 'wall' && s.edge ? s.edge.t1 - s.edge.t0 : null,
    gross: surfaceGross(p, s), windows: openQ(s, 'window'), doors: openQ(s, 'door'), passages: openQ(s, 'passage'), net: surfaceNet(p, s),
    note: s.note || '', unresolved: s.boundary === 'unresolved',
  };
}
export type SurfaceRow = ReturnType<typeof surfaceRow>;

// ---- one room ----
export function roomQ(p: Project, s: Space) {
  const fl = floorOf(p, s);
  const topWhy = `floor-to-floor height of ${fl.name}`, clearWhy = `clear ceiling height of ${fl.name}`;
  const clear = q(s.clearHeight, s.st.clearHeight, clearWhy);
  const air = q(s.airVolume, derive(s.st.clearHeight), s.clearBasis);
  const ext = s.surfaces.filter((x) => x.boundary === 'exterior' || x.boundary === 'ground');
  return {
    area: q(s.floorArea, 'calculated'), perimeter: q(s.perimeter, 'calculated'), clearHeight: clear,
    shellHeight: s.top.kind === 'flat' ? q(s.top.z - s.z0, s.st.top, topWhy) : ({ v: null, st: 'calculated' } as Q),
    airVolume: air, achBasis: s.achBasis, ceilingType: s.ceiling,
    enclosedVolume: q(s.enclosedVolume, derive(s.enclosedStatus), 'underside of construction estimated from analytical top'),
    shellVolume: q(s.shellVolume, derive(s.st.top), topWhy),
    envGross: sumQ(ext.map((x) => surfaceGross(p, x))), envNet: sumQ(ext.map((x) => surfaceNet(p, x))),
    extWall: sumQ(s.surfaces.filter((x) => x.kind === 'wall' && x.boundary === 'exterior').map((x) => surfaceGross(p, x))),
    windows: sumQ(s.surfaces.flatMap((x) => x.openings.filter((o) => o.type === 'window')).map(openingArea)),
  };
}
export function roomHeader(p: Project, s: Space) {
  const fl = floorOf(p, s);
  return {
    id: s.id, number: s.number, name: s.name, category: typeLabel(s.spaceType), standard: standardLabel(typeById(s.spaceType)), conditioning: CONDITIONING_LABEL[s.conditioning],
    floor: fl.name, elevation: s.z0, ...roomQ(p, s),
    source: `${s.source.file} · ${s.source.entity}${s.source.layer ? ' · ' + s.source.layer : ''}`,
    labelSource: s.labelSource ? `${s.labelSource.file} · ${s.labelSource.entity}` : '',
    findings: p.findings.filter((f) => s.findings.includes(f.id) || f.spaceIds?.includes(s.id)),
    shaft: s.shaftGroup,
  };
}

// ---- building ----
export function buildingSummary(p: Project) {
  const S = p.building.spaces, exp = exportedSurfaces(p);
  const gross = (l: Surface[]) => sumQ(l.map((s) => surfaceGross(p, s))), N = (l: Surface[]) => sumQ(l.map((s) => surfaceNet(p, s)));
  const O = (l: Surface[], t: Opening['type']) => sumQ(l.flatMap((s) => s.openings.filter((o) => o.type === t)).map(openingArea));
  const cond = S.filter((s) => isConditioned(s.conditioning));
  const condSt: Status = S.some((s) => s.st.conditioning === 'assumed') ? 'assumed' : 'calculated';
  const condWhy = condSt === 'assumed' ? 'conditioning from room names' : undefined;
  const extW = exp.filter((s) => s.kind === 'wall' && s.boundary === 'exterior');
  const v2 = readV2(p);
  const byDir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((d) => {
    const l = extW.filter((s) => (v2 ? wallFacing(spaceOf(p, s.spaceId)).get(s.id) ?? cardinal(s.azimuth) : cardinal(s.azimuth)) === d);
    const g = gross(l), w = O(l, 'window');
    return { dir: d, n: l.length, gross: g, windows: w, doors: O(l, 'door'), passages: O(l, 'passage'), net: N(l), wwr: ratio(w, g) };
  }).filter((d) => d.n > 0);
  // an area whose classification depends on a condition that was not stated is missing, not zero
  const pending = (pred: (s: Surface) => boolean, why: string): Q[] => {
    if (exp.some(s => s.boundary === 'unresolved' && pred(s))) return [q(0, 'missing', why)];
    if (p.basis.below === 'missing' && exp.some(s => s.kind === 'floor' && pred(s))) return [q(0, 'missing', 'lower plans unavailable')];
    if (exp.some(s => s.note?.startsWith('incomplete floor coverage') && pred(s))) return [q(0, 'assumed', 'incomplete floor coverage')];
    return [];
  };
  const roofs = exp.filter((s) => s.boundary !== 'unresolved' && surfaceType(s, false) === 'Roof');
  const count = { window: 0, door: 0, passage: 0 }; const seen = new Set<string>();
  for (const s of exp) for (const o of s.openings) { const k = o.source.file + '|' + o.source.entity; if (!seen.has(k)) { seen.add(k); count[o.type]++; } }
  const extWallGross = gross(extW), windows = O(exp, 'window');
  const netRoomArea = q(S.reduce((t, s) => t + s.floorArea, 0), 'calculated');
  const outlines = p.building.floors.map(f => floorOutline(p, f));
  let footprint = q(0, 'missing', 'incomplete floor outline');
  if (outlines.every(o => o.polygon)) {
    try { footprint = q(G.mpArea(G.mpUnion(outlines.map(o => o.polygon!))), derive(...outlines.map(o => o.area.st)), 'estimated wall thickness'); }
    catch { /* keep the rest of the schedule available */ }
  }
  return {
    floors: p.building.floors.length, rooms: S.length,
    grossArea: netRoomArea, // compatibility with existing consumers labelled "internal room area"
    netRoomArea, footprint, grossFloorArea: sumQ(outlines.map(o => o.area)),
    enclosedVolume: sumQ(S.map(s => roomQ(p, s).enclosedVolume)),
    conditionedArea: q(cond.reduce((t, s) => t + s.floorArea, 0), condSt, condWhy),
    conditionedAirVolume: sumQ(cond.map((s) => roomQ(p, s).airVolume)),
    conditionedShellVolume: sumQ(cond.map((s) => roomQ(p, s).shellVolume)),
    excludedArea: q(S.filter((s) => s.conditioning === 'excluded').reduce((t, s) => t + s.floorArea, 0), condSt, condWhy),
    unconditionedArea: q(S.filter((s) => s.conditioning === 'unconditioned' || s.conditioning === 'ventilated').reduce((t, s) => t + s.floorArea, 0), condSt, condWhy),
    extWallGross, extWallNet: N(extW), windows, wwr: ratio(windows, extWallGross),
    extDoors: O(extW, 'door'), extPassages: O(extW, 'passage'), doors: O(exp, 'door'), passages: O(exp, 'passage'),
    roof: sumQ([gross(roofs), ...pending((s) => s.kind === 'ceiling' || s.kind === 'roof', 'condition above the top floor')]),
    groundFloor: sumQ([gross(exp.filter((s) => s.kind === 'floor' && s.boundary === 'ground')), ...pending((s) => s.kind === 'floor', 'condition below the lowest floor')]),
    exposedFloor: sumQ([gross(exp.filter((s) => s.kind === 'floor' && s.boundary === 'exterior')), ...pending((s) => s.kind === 'floor', 'condition below the lowest floor')]),
    partitions: gross(exp.filter((s) => s.kind === 'wall' && s.boundary !== 'exterior' && s.boundary !== 'ground' && !(v2 && notApplicable(p, s)))), partitionsLoad: v2,
    undergroundWalls: gross(exp.filter((s) => s.kind === 'wall' && s.boundary === 'ground')),
    byDir, plan: p.basis.north === 'assumed', count, physicalSurfaces: exp.length, roomSideSurfaces: S.reduce((t, s) => t + s.surfaces.length, 0),
    errors: p.findings.filter((f) => f.severity === 'error').length, warnings: p.findings.filter((f) => f.severity === 'warning').length,
  };
}

// ---- assumptions and outstanding information register ----
// One list of every input that is not extracted or confirmed: missing, in conflict, or a preliminary assumption. The
// workspace, the questions and the Excel export all read it. Room values that come from their category default are
// grouped per category; room-specific items (classification to review, height conflicts) are listed per room.
export type Scope = 'Building' | 'Floor' | 'Space type' | 'Room';
export interface RegItem { key: string; scope: Scope; target: string; item: string; value: string; st: Status; affects: string; confirmable: boolean; review?: string }
export interface Outstanding { key: string; st: Status; item: string; affects: string }
const BELOW_L: Record<string, string> = { ground: 'Ground contact', unconditioned: 'Unconditioned space', exterior: 'Outdoor air', adiabatic: 'Conditioned, not modelled' };
const ABOVE_L: Record<string, string> = { exterior: 'Roof (outdoor air)', unconditioned: 'Unconditioned space', adiabatic: 'Conditioned, not modelled' };
// the rooms of each space type of the project, in the order of the table (health care types first)
const ORDER = new Map(SPACE_TYPES.map((t, i) => [t.id, i] as const));
export function byType(spaces: Space[]): [string, Space[]][] {
  const m = new Map<string, Space[]>(); for (const s of spaces) (m.get(s.spaceType) || m.set(s.spaceType, []).get(s.spaceType)!).push(s);
  return [...m].sort((a, b) => (ORDER.get(a[0]) ?? 1e9) - (ORDER.get(b[0]) ?? 1e9));
}
const span = (v: number[]) => { const a = Math.min(...v), b = Math.max(...v); return b - a < 0.005 ? a.toFixed(2) : a.toFixed(2) + '–' + b.toFixed(2); };
const defOf = (p: Project, id: string) => typeDef(id, p.building.spaces.find((s) => s.spaceType === id)?.category);
export function register(p: Project): RegItem[] {
  const out: RegItem[] = [];
  const flagged = (st: Status) => st === 'assumed' || st === 'missing' || st === 'conflict';
  const b = p.basis;
  if (b.units === 'assumed') out.push({ key: 'units', scope: 'Building', target: 'Project', item: 'Drawing units', value: 'from the drawing extent', st: 'assumed', affects: 'all dimensions', confirmable: true });
  if (b.north === 'conflict') out.push({ key: 'north', scope: 'Building', target: 'Project', item: 'True north', value: p.north.deg + '°', st: 'conflict', affects: 'orientation of walls and windows', confirmable: false, review: 'Check conflicting north references' });
  if (b.north === 'assumed') out.push({ key: 'north', scope: 'Building', target: 'Project', item: 'True north', value: 'plan up = north (0°)', st: 'assumed', affects: 'orientation of walls and windows in schedules, Excel and gbXML', confirmable: false });
  if (b.below === 'missing') out.push({ key: 'below', scope: 'Building', target: 'Project', item: 'Below the lowest floor', value: 'Lower plans unavailable', st: 'missing', affects: 'floor exposure', confirmable: false });
  if (b.below === 'assumed') out.push({ key: 'below', scope: 'Building', target: 'Project', item: 'Below the lowest floor', value: BELOW_L.ground, st: 'assumed', affects: 'ground slab / exposed floor', confirmable: true });
  if (b.above === 'assumed') out.push({ key: 'above', scope: 'Building', target: 'Project', item: 'Above the top floor', value: ABOVE_L.exterior, st: 'assumed', affects: 'roof area', confirmable: true });
  const incomplete = p.findings.filter(f => f.code === 'floor-coverage');
  if (incomplete.length) out.push({ key: 'coverage', scope: 'Building', target: 'Project', item: 'Incomplete floor coverage', value: `${incomplete.length} rooms, provisionally unconditioned beyond`, st: 'assumed', affects: 'adjacency and exposure', confirmable: false, review: 'Check missing plans and levels' });
  const exposure = p.building.spaces.flatMap(s => s.surfaces.filter(x => x.note?.includes('setback (assumed)') || x.note?.includes('overhang (assumed)')));
  if (exposure.length) out.push({ key: 'exposure', scope: 'Building', target: 'Project', item: 'Setbacks and overhangs', value: `${exposure.reduce((v, x) => v + x.grossArea, 0).toFixed(2)} m² exposed`, st: 'assumed', affects: 'roof and exposed floor areas', confirmable: false, review: 'Verify adjacent plans and sections' });
  if (p.building.spaces.some(s => s.enclosedStatus === 'assumed')) out.push({ key: 'underside', scope: 'Building', target: 'Project', item: 'Slab or roof underside', value: 'Analytical top where thickness is unknown', st: 'assumed', affects: 'enclosed air volume', confirmable: false });
  if (b.gaps === 'assumed') out.push({ key: 'gaps', scope: 'Building', target: 'Project', item: 'Undrawn enclosed areas', value: 'Unconditioned', st: 'assumed', affects: 'boundaries of the surfaces facing them', confirmable: false });
  if (b.windowHeight === 'assumed') out.push({ key: 'win', scope: 'Building', target: 'Project', item: 'Window height / sill', value: `${p.settings.windowHeight.toFixed(2)} / ${p.settings.windowSill.toFixed(2)} m`, st: 'assumed', affects: 'window areas, net wall areas', confirmable: true });
  if (b.doorHeight === 'assumed') out.push({ key: 'door', scope: 'Building', target: 'Project', item: 'Door and passage height', value: `${p.settings.doorHeight.toFixed(2)} m`, st: 'assumed', affects: 'door and passage areas, net wall areas', confirmable: true });
  for (const f of p.building.floors) {
    if (flagged(f.st.floorToFloor)) out.push({ key: 'ftf:' + f.id, scope: 'Floor', target: f.name, item: 'Floor-to-floor height', value: `${f.floorToFloor.toFixed(2)} m (${f.heightSource.floorToFloor})`, st: f.st.floorToFloor, affects: 'wall areas, envelope, analytical volumes, levels above', confirmable: f.st.floorToFloor === 'assumed' });
    if (f.st.elevation === 'assumed' && f.index === 0) out.push({ key: 'el:' + f.id, scope: 'Floor', target: f.name, item: 'Floor level', value: `${f.elevation.toFixed(3)} m (datum)`, st: 'assumed', affects: 'absolute levels only', confirmable: true });
    if (f.st.ceilingHeight === 'conflict') out.push({ key: 'ch:' + f.id, scope: 'Floor', target: f.name, item: 'Clear ceiling height', value: `${f.ceilingHeight.toFixed(2)} m above floor-to-floor`, st: 'conflict', affects: 'air volumes', confirmable: false });
  }
  const S = p.building.spaces;
  // conditioning nobody decided: the provisional value and the floor area it applies to are reported, not hidden
  const cu = S.filter((s) => s.st.conditioning === 'unresolved');
  if (cu.length) out.push({ key: 'condu', scope: 'Building', target: 'Project', item: 'Conditioning unresolved', value: `${cu.length} room${cu.length > 1 ? 's' : ''}, ${cu.reduce((t, s) => t + s.floorArea, 0).toFixed(1)} m², provisionally ${[...new Set(cu.map((s) => CONDITIONING_LABEL[s.conditioning].toLowerCase()))].join(' / ')}`, st: 'unresolved', affects: 'conditioned area, loads and zoning', confirmable: false, review: 'Name or classify these rooms, or set their conditioning' });
  const ai = S.filter((s) => s.st.category === 'ai-inferred' || s.st.conditioning === 'ai-inferred' || s.st.name === 'ai-inferred');
  if (ai.length) out.push({ key: 'aiinf', scope: 'Building', target: 'Project', item: 'AI-inferred room values', value: `${ai.length} room${ai.length > 1 ? 's' : ''}, ${ai.reduce((t, s) => t + s.floorArea, 0).toFixed(1)} m²`, st: 'ai-inferred', affects: 'names, space types and conditioning of those rooms', confirmable: false, review: 'Accept or change them in the room schedule' });
  for (const [id, l] of byType(S)) {
    const c = typeDef(id, l[0].category);
    const ca = l.filter((s) => s.st.conditioning === 'assumed');
    if (ca.length) { const v = [...new Set(ca.map((s) => s.conditioning))]; out.push({ key: 'catc:' + c.id, scope: 'Space type', target: c.label, item: 'Conditioning', value: v.map((x) => CONDITIONING_LABEL[x]).join(' / ') + ` (${ca.length} room${ca.length > 1 ? 's' : ''})`, st: 'assumed', affects: 'conditioned area and volume', confirmable: !c.review, review: c.review }); }
    const ha = l.filter(s => s.st.clearHeight === 'assumed' && s.clearBasis === `space type ${c.label}`);
    if (ha.length) out.push({ key: 'cath:' + c.id, scope: 'Space type', target: c.label, item: 'Clear height', value: `${span(ha.map((s) => s.clearHeight))} m (${ha.length} rooms)`, st: 'assumed', affects: 'air volumes', confirmable: !c.review && new Set(ha.map((s) => s.clearHeight)).size === 1 && ha.length === l.filter(s => s.st.clearHeight === 'assumed').length, review: c.review });
  }
  for (const s of S) {
    const nm = spaceLabel(s);
    if (flagged(s.st.clearHeight) && s.clearBasis !== `space type ${typeLabel(s.spaceType)}`)
      out.push({ key: 'rch:' + s.id, scope: 'Room', target: nm, item: 'Clear height', value: `${s.clearHeight.toFixed(2)} m (${s.clearBasis})`, st: s.st.clearHeight, affects: 'air volume', confirmable: s.st.clearHeight === 'assumed' && !s.review?.length && s.ceiling !== 'not-applicable' });
    if (s.enclosedStatus === 'conflict') out.push({ key: 'underside:' + s.id, scope: 'Room', target: nm, item: 'Underside outside enclosure', value: s.enclosedVolume.toFixed(2) + ' m³', st: 'conflict', affects: 'enclosed air volume', confirmable: false });
    if (s.review?.length) out.push({ key: 'rcat:' + s.id, scope: 'Room', target: nm, item: 'Space type review', value: typeLabel(s.spaceType), st: 'assumed', affects: 'defaults and enclosure', confirmable: false, review: s.review.join('; ') });
    const oc = s.surfaces.flatMap((x) => x.openings.filter((o) => o.conflict));
    if (oc.length) out.push({ key: 'rop:' + s.id, scope: 'Room', target: nm, item: `Opening height${oc.length > 1 ? 's' : ''}`, value: oc[0].conflict! + (oc.length > 1 ? ` (+${oc.length - 1})` : ''), st: 'conflict', affects: 'opening and net wall areas', confirmable: false });
  }
  const un = S.flatMap((s) => s.surfaces.filter((x) => x.boundary === 'unresolved'));
  if (un.length) out.push({ key: 'unres', scope: 'Building', target: 'Project', item: 'Thermal boundary', value: `${un.length} surface${un.length > 1 ? 's' : ''} (wall junctions)`, st: 'missing', affects: 'boundary of those surfaces; required for gbXML', confirmable: false });
  return out;
}
export const outstanding = (p: Project): Outstanding[] => register(p).map((r) => ({ key: r.key, st: r.st, item: `${r.scope === 'Building' ? '' : r.target + ': '}${r.item}${r.value ? ' — ' + r.value : ''}`, affects: r.affects }));
// accepting an assumption records its current value as stated by the engineer
export function confirmItem(p: Project, a: Answers, key: string): void {
  const [k, ...parts] = key.split(':');
  const id = parts.join(':');
  const f = p.building.floors.find((x) => x.id === id);
  if (k === 'units' && p.basis.units === 'assumed') a.unitsConfirmed = true;
  if (k === 'below' && p.basis.below === 'assumed') a.below = 'ground';
  if (k === 'above' && p.basis.above === 'assumed') a.above = 'exterior';

  if (k === 'win' && p.basis.windowHeight === 'assumed') a.openings = { ...(a.openings || {}), windowHeight: p.settings.windowHeight, windowSill: a.openings?.windowSill ?? p.settings.windowSill };
  if (k === 'door' && p.basis.doorHeight === 'assumed') a.openings = { ...(a.openings || {}), doorHeight: p.settings.doorHeight };
  if (k === 'ftf' && f?.st.floorToFloor === 'assumed') a.floors[f.id] = { ...(a.floors[f.id] || {}), floorToFloor: +f.floorToFloor.toFixed(3) };
  if (k === 'el' && f?.st.elevation === 'assumed' && f.index === 0) a.floors[f.id] = { ...(a.floors[f.id] || {}), elevation: +f.elevation.toFixed(3) };
  if (k === 'catc' && !defOf(p, id).review) { const l = p.building.spaces.filter((s) => s.spaceType === id && s.st.conditioning === 'assumed'); if (l.length) a.categories[id] = l[0].conditioning; }
  if (k === 'cath') {
    const c = defOf(p, id);
    const rooms = p.building.spaces.filter(s => s.spaceType === id && s.st.clearHeight === 'assumed');
    if (!c.review && c.clearHeight !== 'floor' && rooms.length && rooms.every(s => s.clearBasis === `space type ${c.label}` && s.clearHeight === rooms[0].clearHeight))
      a.catHeight = { ...a.catHeight, [id]: rooms[0].clearHeight };
  }
  if (k === 'rch') {
    const s = p.building.spaces.find(x => x.id === id);
    if (s?.st.clearHeight === 'assumed' && !s.review?.length && s.ceiling !== 'not-applicable')
      a.spaces[id] = { ...a.spaces[id], clearHeight: s.clearHeight };
  }
}

// ---- floor and building schedules ----
// Gross floor area: the outline of the floor (rooms, partitions and walls, open holes retained). Where walls are drawn it is
// measured to their outer face; where only rooms are drawn, partitions up to 2 × 0.15 m are closed and external walls
// are taken as 0.15 m thick (assumed). Summed room areas are reported separately.
export function grossFloorArea(p: Project, f: Floor): Q {
  return floorOutline(p, f).area;
}
const outlinesByProject=new WeakMap<Project,Map<Floor,{area: Q; polygon?:G.MP}>>();
function floorOutline(p:Project,f:Floor) {
  let cache=outlinesByProject.get(p);
  if(!cache){cache=new Map();outlinesByProject.set(p,cache);}
  if(!cache.has(f))cache.set(f,calculateOutline(p,f));
  return cache.get(f)!;
}
function calculateOutline(p: Project, f: Floor): { area: Q; polygon?: G.MP } {
  const rooms = p.building.spaces.filter((s) => s.floorId === f.id);
  if (!rooms.length) return { area: q(0, 'missing', 'no rooms on level') };
  const arch = p.architecture?.find((a) => a.floorKey === f.id);
  const polys: G.MP[] = rooms.map((s) => G.mpFromRings(s.rings));
  let st: Status = 'calculated', why: string | undefined;
  if (arch && arch.bodies.length) for (const b of arch.bodies) polys.push(G.mpFromRings([b.ring]));
  else {
    const d = 0.15; st = 'assumed'; why = 'external walls taken as 0.15 m (walls not drawn)';
    for (const s of rooms) { const r = s.rings[0]; for (let i = 0; i < r.length; i++) { const a = r[i], b2 = r[(i + 1) % r.length], L = G.dist(a, b2); if (L < 1e-6) continue; const n: P2 = [(b2[1] - a[1]) / L * d, -(b2[0] - a[0]) / L * d]; polys.push(G.mpFromRings([[a, b2, [b2[0] + n[0], b2[1] + n[1]], [a[0] + n[0], a[1] + n[1]]]])); } }
  }
  try {
    const u = G.mpUnion(polys);
    return { polygon: u, area: q(G.mpArea(u), st, why) };
  } catch { return { area: q(0, 'missing', 'floor outline could not be formed') }; }
}
export function floorSummary(p: Project, f: Floor, exp = exportedSurfaces(p)) {
  const S = p.building.spaces.filter((s) => s.floorId === f.id), ids = new Set(S.map((s) => s.id));
  const mine = exp.filter((x) => ids.has(x.spaceId));
  const extW = mine.filter((x) => x.kind === 'wall' && x.boundary === 'exterior');
  const cond = S.filter((s) => isConditioned(s.conditioning));
  const condSt: Status = cond.some((s) => s.st.conditioning === 'assumed') || S.some((s) => s.st.conditioning === 'assumed' && !isConditioned(s.conditioning)) ? 'assumed' : 'calculated';
  const ewG = sumQ(extW.map((x) => surfaceGross(p, x)));
  const gl = sumQ(extW.flatMap((x) => x.openings.filter((o) => o.type === 'window')).map(openingArea));
  return {
    id: f.id, name: f.name, spaces: S.length,
    floorToFloor: q(f.floorToFloor, f.st.floorToFloor, f.heightSource.floorToFloor), level: q(f.elevation, f.st.elevation, f.heightSource.elevation), ceiling: q(f.ceilingHeight, f.st.ceilingHeight, f.heightSource.ceilingHeight),
    gross: grossFloorArea(p, f), roomArea: q(S.reduce((t, s) => t + s.floorArea, 0), 'calculated'),
    conditionedArea: q(cond.reduce((t, s) => t + s.floorArea, 0), condSt, condSt === 'assumed' ? 'conditioning from categories' : undefined),
    volume: sumQ(cond.map((s) => roomQ(p, s).airVolume)), shellVolume: sumQ(S.map((s) => roomQ(p, s).shellVolume)),
    extWall: ewG, extWallNet: sumQ(extW.map((x) => surfaceNet(p, x))), glazing: gl, wwr: ratio(gl, ewG),
    doors: sumQ(extW.flatMap((x) => x.openings.filter((o) => o.type === 'door')).map(openingArea)),
    passages: sumQ(extW.flatMap((x) => x.openings.filter((o) => o.type === 'passage')).map(openingArea)),
    roof: sumQ(mine.filter((x) => x.boundary !== 'unresolved' && surfaceType(x, false) === 'Roof').map((x) => surfaceGross(p, x))),
    ground: f.index === 0 && p.basis.below === 'missing' ? q(0, 'missing', 'lower plans unavailable') : sumQ(mine.filter((x) => x.kind === 'floor' && x.boundary === 'ground').map((x) => surfaceGross(p, x))),
    findings: p.findings.filter((x) => x.severity !== 'info' && x.spaceIds?.some((i) => ids.has(i))).length,
  };
}
export type FloorSummary = ReturnType<typeof floorSummary>;
// one row per space type of the project: rooms, area, conditioning (mixed when rooms differ), default height and overrides
export interface CatRow { id: string; label: string; standard: string; varies?: string; spaces: number; area: number; conditioning: Conditioning; mixed: boolean; condSt: Status; height: number | null; heightSt: Status; fullHeight: boolean; overrides: number; condOv: number; hOv: number; review: number; reviewText?: string }
export function categorySummary(p: Project, a: Answers): CatRow[] {
  return byType(p.building.spaces).map(([id, l]): CatRow => {
    const c = typeDef(id, l[0].category);
    const conds = [...new Set(l.map((s) => s.conditioning))];
    const stated = a.categories[c.id] ?? a.categories[c.cat], hStated = a.catHeight?.[c.id] ?? a.catHeight?.[c.cat];
    const hs = [...new Set(l.map((s) => typeDef(id, s.category).clearHeight))], varies = hStated === undefined && hs.length > 1 && hs.every((h) => h !== 'floor');
    const condOv = l.filter((s) => a.spaces[s.id]?.conditioning !== undefined).length, hOv = l.filter((s) => a.spaces[s.id]?.clearHeight !== undefined).length;
    return {
      id: c.id, label: c.label, standard: standardLabel(c), varies: varies ? span(hs as number[]) : undefined, spaces: l.length, area: l.reduce((t, s) => t + s.floorArea, 0),
      conditioning: stated || (conds.length === 1 ? conds[0] : c.conditioning), mixed: conds.length > 1, condSt: stated ? 'confirmed' : l.some((s) => s.st.conditioning === 'extracted') ? 'extracted' : 'assumed',
      height: hStated ?? (varies || c.clearHeight === 'floor' ? null : c.clearHeight), heightSt: hStated !== undefined ? 'confirmed' : 'assumed', fullHeight: c.clearHeight === 'floor' && hStated === undefined,
      overrides: condOv + hOv, condOv, hOv, review: l.filter((s) => s.review?.length).length, reviewText: c.review,
    };
  });
}

// ---- what an operation needs ----
// Excel: always available; outstanding information is listed and marked in the cells.
// gbXML: a valid model needs every wall height, true north and every thermal boundary.
export function requirements(p: Project, op: 'excel' | 'gbxml'): { ready: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (!p.building.spaces.length) blockers.push('No rooms.');
  if (op === 'gbxml') {
    for (const f of p.building.floors) if (f.st.floorToFloor === 'missing') blockers.push(`${f.name}: floor-to-floor height.`);
    // assumed values do not block: they are exported and listed in the assumptions register
    const un = p.building.spaces.flatMap((s) => s.surfaces.filter((x) => x.boundary === 'unresolved'));
    if (un.length) blockers.push(`Thermal boundary of ${un.length} surface${un.length > 1 ? 's' : ''}: ${[...new Set(un.map((x) => boundaryStatus(p, x).why))].join('; ')}.`);
    blockers.push(...p.findings.filter((f) => f.severity === 'error').map((f) => f.message));
  }
  return { ready: !blockers.length, blockers };
}
export const readiness = (p: Project) => requirements(p, 'gbxml');
