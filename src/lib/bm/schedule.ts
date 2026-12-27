// Engineering schedules from the unified model, with dependency-based statuses. Building-level quantities use
// exportedSurfaces() (one side of every physical partition or slab), the same set written to gbXML.
// Every quantity is a Q: its value and status. A quantity that depends on a missing input has no value (null) and
// says what it waits for; it is never shown or exported as a number. Quantities that depend on an assumption are
// marked assumed. Everything here is deterministic code; nothing depends on AI.
import type { Project, Space, Surface, Boundary, Status, Opening, Floor, Conditioning, P2 } from './types';
import { CONDITIONING_LABEL, CONDITIONING_SHORT, isConditioned, derive, STATUS_LABEL } from './types';
import { cardinal } from './geom';
import * as G from './geom';
import { categoryById, ALL_CATEGORIES } from './classify';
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

const spaceOf = (p: Project, id: string) => p.building.spaces.find((x) => x.id === id)!;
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
  // without true north the stored azimuth is the plan direction (plan up = 0°)
  if (p.basis.north === 'missing') return { text: `plan ${s.azimuth.toFixed(0)}°`, az: { v: null, st: 'missing', why: 'true north' } };
  return { text: `${cardinal(s.azimuth)} ${s.azimuth.toFixed(0)}°`, az: q(s.azimuth, 'calculated') };
}

// one engineering name for kind + exposure (e.g. External wall), instead of a kind and a gbXML type side by side
export function surfaceName(s: Surface, belowGrade: boolean, adjCond?: Conditioning): string {
  const b = s.boundary;
  if (b === 'interior' && adjCond && !isConditioned(adjCond)) return s.kind === 'wall' ? 'Partition to unconditioned' : s.kind === 'floor' ? 'Floor over unconditioned' : 'Ceiling to unconditioned';
  if (s.kind === 'wall') return ({ exterior: 'External wall', ground: 'Underground wall', interior: 'Internal wall', 'unconditioned-external': 'Wall to unconditioned', adiabatic: 'Adiabatic wall', unresolved: 'Wall' } as Record<Boundary, string>)[b];
  if (s.kind === 'floor') return ({ exterior: 'Exposed floor', ground: belowGrade ? 'Underground slab' : 'Ground floor', interior: 'Internal floor', 'unconditioned-external': 'Floor over unconditioned', adiabatic: 'Adiabatic floor', unresolved: 'Floor' } as Record<Boundary, string>)[b];
  if (s.kind === 'roof' || b === 'exterior') return 'Roof';
  return ({ ground: 'Ceiling', interior: 'Internal ceiling', 'unconditioned-external': 'Ceiling to unconditioned', adiabatic: 'Adiabatic ceiling', unresolved: 'Ceiling', exterior: 'Roof' } as Record<Boundary, string>)[b];
}
// an internal surface between two comfort-conditioned rooms (air-conditioned or cooled, either side) carries no
// design heat transfer; it is left out of the room schedule unless the engineer asks for it. Special/process rooms
// (freezer, cold room), ventilated, unconditioned and excluded neighbours stay listed.
const COMFORT = (c: Conditioning) => c === 'ac' || c === 'cooling';
export function isConditionedInterior(p: Project, s: Surface): boolean {
  if (s.boundary !== 'interior' || !s.adjacentSpaceId) return false;
  const adj = p.building.spaces.find((x) => x.id === s.adjacentSpaceId);
  return !!adj && COMFORT(spaceOf(p, s.spaceId).conditioning) && COMFORT(adj.conditioning);
}
export function surfaceRow(p: Project, s: Surface) {
  const adj = s.adjacentSpaceId ? p.building.spaces.find((x) => x.id === s.adjacentSpaceId) : undefined;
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
  const air = s.top.kind === 'flat' ? q(s.airVolume, derive(s.st.clearHeight), clearWhy) : q(s.airVolume, derive(s.st.top), topWhy);
  const ext = s.surfaces.filter((x) => x.boundary === 'exterior' || x.boundary === 'ground');
  return {
    area: q(s.floorArea, 'calculated'), perimeter: q(s.perimeter, 'calculated'), clearHeight: clear,
    shellHeight: s.top.kind === 'flat' ? q(s.top.z - s.z0, s.st.top, topWhy) : ({ v: null, st: 'calculated' } as Q),
    airVolume: air, shellVolume: q(s.shellVolume, derive(s.st.top), topWhy),
    envGross: sumQ(ext.map((x) => surfaceGross(p, x))), envNet: sumQ(ext.map((x) => surfaceNet(p, x))),
    extWall: sumQ(s.surfaces.filter((x) => x.kind === 'wall' && x.boundary === 'exterior').map((x) => surfaceGross(p, x))),
    windows: sumQ(s.surfaces.flatMap((x) => x.openings.filter((o) => o.type === 'window')).map(openingArea)),
  };
}
export function roomHeader(p: Project, s: Space) {
  const fl = floorOf(p, s);
  return {
    id: s.id, number: s.number, name: s.name, category: categoryById(s.category).label, conditioning: CONDITIONING_LABEL[s.conditioning],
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
  const G = (l: Surface[]) => sumQ(l.map((s) => surfaceGross(p, s))), N = (l: Surface[]) => sumQ(l.map((s) => surfaceNet(p, s)));
  const O = (l: Surface[], t: Opening['type']) => sumQ(l.flatMap((s) => s.openings.filter((o) => o.type === t)).map(openingArea));
  const cond = S.filter((s) => isConditioned(s.conditioning));
  const condSt: Status = S.some((s) => s.st.conditioning === 'assumed') ? 'assumed' : 'calculated';
  const condWhy = condSt === 'assumed' ? 'conditioning from room names' : undefined;
  const extW = exp.filter((s) => s.kind === 'wall' && s.boundary === 'exterior');
  const byDir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((d) => {
    const l = extW.filter((s) => cardinal(s.azimuth) === d);
    const g = G(l), w = O(l, 'window');
    return { dir: d, n: l.length, gross: g, windows: w, doors: O(l, 'door'), passages: O(l, 'passage'), net: N(l), wwr: ratio(w, g) };
  }).filter((d) => d.n > 0);
  // an area whose classification depends on a condition that was not stated is missing, not zero
  const pending = (pred: (s: Surface) => boolean, why: string): Q[] => (exp.some((s) => s.boundary === 'unresolved' && pred(s)) ? [{ v: null, st: 'missing', why }] : []);
  const roofs = exp.filter((s) => s.boundary !== 'unresolved' && surfaceType(s, false) === 'Roof');
  const count = { window: 0, door: 0, passage: 0 }; const seen = new Set<string>();
  for (const s of exp) for (const o of s.openings) { const k = o.source.file + '|' + o.source.entity; if (!seen.has(k)) { seen.add(k); count[o.type]++; } }
  const extWallGross = G(extW), windows = O(exp, 'window');
  return {
    floors: p.building.floors.length, rooms: S.length,
    grossArea: q(S.reduce((t, s) => t + s.floorArea, 0), 'calculated'),
    conditionedArea: q(cond.reduce((t, s) => t + s.floorArea, 0), condSt, condWhy),
    conditionedAirVolume: sumQ(cond.map((s) => roomQ(p, s).airVolume)),
    conditionedShellVolume: sumQ(cond.map((s) => roomQ(p, s).shellVolume)),
    excludedArea: q(S.filter((s) => s.conditioning === 'excluded').reduce((t, s) => t + s.floorArea, 0), condSt, condWhy),
    unconditionedArea: q(S.filter((s) => s.conditioning === 'unconditioned' || s.conditioning === 'ventilated').reduce((t, s) => t + s.floorArea, 0), condSt, condWhy),
    extWallGross, extWallNet: N(extW), windows, wwr: ratio(windows, extWallGross),
    extDoors: O(extW, 'door'), extPassages: O(extW, 'passage'), doors: O(exp, 'door'), passages: O(exp, 'passage'),
    roof: sumQ([G(roofs), ...pending((s) => s.kind === 'ceiling' || s.kind === 'roof', 'condition above the top floor')]),
    groundFloor: sumQ([G(exp.filter((s) => s.kind === 'floor' && s.boundary === 'ground')), ...pending((s) => s.kind === 'floor', 'condition below the lowest floor')]),
    exposedFloor: sumQ([G(exp.filter((s) => s.kind === 'floor' && s.boundary === 'exterior')), ...pending((s) => s.kind === 'floor', 'condition below the lowest floor')]),
    partitions: G(exp.filter((s) => s.kind === 'wall' && s.boundary !== 'exterior' && s.boundary !== 'ground')),
    undergroundWalls: G(exp.filter((s) => s.kind === 'wall' && s.boundary === 'ground')),
    byDir, plan: p.basis.north === 'missing', count, physicalSurfaces: exp.length, roomSideSurfaces: S.reduce((t, s) => t + s.surfaces.length, 0),
    errors: p.findings.filter((f) => f.severity === 'error').length, warnings: p.findings.filter((f) => f.severity === 'warning').length,
  };
}

// ---- assumptions and outstanding information register ----
// One list of every input that is not extracted or confirmed: missing, in conflict, or a preliminary assumption. The
// workspace, the questions and the Excel export all read it. Room values that come from their category default are
// grouped per category; room-specific items (classification to review, height conflicts) are listed per room.
export type Scope = 'Building' | 'Floor' | 'Category' | 'Room';
export interface RegItem { key: string; scope: Scope; target: string; item: string; value: string; st: Status; affects: string; confirmable: boolean; review?: string }
export interface Outstanding { key: string; st: Status; item: string; affects: string }
const BELOW_L: Record<string, string> = { ground: 'Ground contact', unconditioned: 'Unconditioned space', exterior: 'Outdoor air', adiabatic: 'Conditioned, not modelled' };
const ABOVE_L: Record<string, string> = { exterior: 'Roof (outdoor air)', unconditioned: 'Unconditioned space', adiabatic: 'Conditioned, not modelled' };
export function register(p: Project): RegItem[] {
  const out: RegItem[] = [];
  const flagged = (st: Status) => st === 'assumed' || st === 'missing' || st === 'conflict';
  const b = p.basis;
  if (b.units === 'assumed') out.push({ key: 'units', scope: 'Building', target: 'Project', item: 'Drawing units', value: 'from the drawing extent', st: 'assumed', affects: 'all dimensions', confirmable: true });
  if (b.north === 'missing') out.push({ key: 'north', scope: 'Building', target: 'Project', item: 'True north', value: 'plan up (drawing-relative)', st: 'missing', affects: 'orientation of walls and windows; required for gbXML', confirmable: false });
  if (b.below === 'assumed') out.push({ key: 'below', scope: 'Building', target: 'Project', item: 'Below the lowest floor', value: BELOW_L.ground, st: 'assumed', affects: 'ground slab / exposed floor', confirmable: true });
  if (b.above === 'assumed') out.push({ key: 'above', scope: 'Building', target: 'Project', item: 'Above the top floor', value: ABOVE_L.exterior, st: 'assumed', affects: 'roof area', confirmable: true });
  if (b.gaps === 'assumed') out.push({ key: 'gaps', scope: 'Building', target: 'Project', item: 'Undrawn enclosed areas', value: 'Unconditioned', st: 'assumed', affects: 'boundaries of the surfaces facing them', confirmable: true });
  if (b.windowHeight === 'assumed') out.push({ key: 'win', scope: 'Building', target: 'Project', item: 'Window height / sill', value: `${p.settings.windowHeight.toFixed(2)} / ${p.settings.windowSill.toFixed(2)} m`, st: 'assumed', affects: 'window areas, net wall areas', confirmable: true });
  if (b.doorHeight === 'assumed') out.push({ key: 'door', scope: 'Building', target: 'Project', item: 'Door and passage height', value: `${p.settings.doorHeight.toFixed(2)} m`, st: 'assumed', affects: 'door and passage areas, net wall areas', confirmable: true });
  for (const f of p.building.floors) {
    if (flagged(f.st.floorToFloor)) out.push({ key: 'ftf:' + f.id, scope: 'Floor', target: f.name, item: 'Floor-to-floor height', value: `${f.floorToFloor.toFixed(2)} m (${f.heightSource.floorToFloor})`, st: f.st.floorToFloor, affects: 'wall areas, envelope, analytical volumes, levels above', confirmable: f.st.floorToFloor === 'assumed' });
    if (f.st.elevation === 'assumed' && f.index === 0) out.push({ key: 'el:' + f.id, scope: 'Floor', target: f.name, item: 'Floor level', value: `${f.elevation.toFixed(3)} m (datum)`, st: 'assumed', affects: 'absolute levels only', confirmable: true });
    if (f.st.ceilingHeight === 'conflict') out.push({ key: 'ch:' + f.id, scope: 'Floor', target: f.name, item: 'Clear ceiling height', value: `${f.ceilingHeight.toFixed(2)} m above floor-to-floor`, st: 'conflict', affects: 'air volumes', confirmable: false });
  }
  const S = p.building.spaces;
  for (const c of ALL_CATEGORIES) {
    const l = S.filter((s) => s.category === c.id); if (!l.length) continue;
    const ca = l.filter((s) => s.st.conditioning === 'assumed');
    if (ca.length) { const v = [...new Set(ca.map((s) => s.conditioning))]; out.push({ key: 'catc:' + c.id, scope: 'Category', target: c.label, item: 'Conditioning', value: v.map((x) => CONDITIONING_LABEL[x]).join(' / ') + ` (${ca.length} room${ca.length > 1 ? 's' : ''})`, st: 'assumed', affects: 'conditioned area and volume', confirmable: true, review: c.review }); }
    const ha = l.filter((s) => s.st.clearHeight === 'assumed' && s.clearBasis.startsWith('category'));
    if (ha.length) out.push({ key: 'cath:' + c.id, scope: 'Category', target: c.label, item: 'Clear height', value: (c.clearHeight === 'floor' ? 'full floor height' : `${c.clearHeight.toFixed(2)} m`) + ` (${ha.length} room${ha.length > 1 ? 's' : ''})`, st: 'assumed', affects: 'air volumes', confirmable: c.clearHeight !== 'floor' });
  }
  for (const s of S) {
    const nm = spaceLabel(s);
    if (s.st.clearHeight === 'conflict') out.push({ key: 'rch:' + s.id, scope: 'Room', target: nm, item: 'Clear height', value: `${s.clearHeight.toFixed(2)} m above floor-to-floor`, st: 'conflict', affects: 'air volume', confirmable: false });
    const rv = (s.review || []).filter((r) => r.startsWith('classification'));
    if (rv.length) out.push({ key: 'rcat:' + s.id, scope: 'Room', target: nm, item: 'Space category', value: categoryById(s.category).label, st: 'assumed', affects: 'category defaults (conditioning, height)', confirmable: true, review: rv.join('; ').replace('classification: ', '') });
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
  const [k, id] = key.split(':');
  const f = p.building.floors.find((x) => x.id === id);
  if (k === 'units') a.unitsConfirmed = true;
  if (k === 'below') a.below = 'ground';
  if (k === 'above') a.above = 'exterior';
  if (k === 'gaps') a.gaps = 'unconditioned';
  if (k === 'win') a.openings = { ...(a.openings || {}), windowHeight: p.settings.windowHeight, windowSill: p.settings.windowSill };
  if (k === 'door') a.openings = { ...(a.openings || {}), doorHeight: p.settings.doorHeight };
  if (k === 'ftf' && f) a.floors[f.id] = { ...(a.floors[f.id] || {}), floorToFloor: +f.floorToFloor.toFixed(3) };
  if (k === 'el' && f) a.floors[f.id] = { ...(a.floors[f.id] || {}), elevation: +f.elevation.toFixed(3) };
  if (k === 'catc') { const l = p.building.spaces.filter((s) => s.category === id && s.st.conditioning === 'assumed'); if (l.length) a.categories[id] = l[0].conditioning; }
  if (k === 'cath') { const c = categoryById(id); if (c.clearHeight !== 'floor') a.catHeight = { ...(a.catHeight || {}), [id]: c.clearHeight }; }
  if (k === 'rcat') { const s = p.building.spaces.find((x) => x.id === id); if (s) a.spaces[id] = { ...(a.spaces[id] || {}), category: s.category }; }
}

// ---- floor and building schedules ----
// Gross floor area: the outline of the floor (rooms, partitions and walls, holes filled). Where walls are drawn it is
// measured to their outer face; where only rooms are drawn, partitions up to 2 × 0.15 m are closed and external walls
// are taken as 0.15 m thick (assumed). Summed room areas are reported separately.
export function grossFloorArea(p: Project, f: Floor): Q {
  const rooms = p.building.spaces.filter((s) => s.floorId === f.id);
  if (!rooms.length) return q(0, 'calculated');
  const arch = p.architecture?.find((a) => a.floorKey === f.id);
  const polys: G.MP[] = rooms.map((s) => G.mpFromRings([s.rings[0]]));
  let st: Status = 'calculated', why: string | undefined;
  if (arch && arch.bodies.length) for (const b of arch.bodies) polys.push(G.mpFromRings([b.ring]));
  else {
    const d = 0.15; st = 'assumed'; why = 'external walls taken as 0.15 m (walls not drawn)';
    for (const s of rooms) { const r = s.rings[0]; for (let i = 0; i < r.length; i++) { const a = r[i], b2 = r[(i + 1) % r.length], L = G.dist(a, b2); if (L < 1e-6) continue; const n: P2 = [(b2[1] - a[1]) / L * d, -(b2[0] - a[0]) / L * d]; polys.push(G.mpFromRings([[a, b2, [b2[0] + n[0], b2[1] + n[1]], [a[0] + n[0], a[1] + n[1]]]])); } }
  }
  try {
    const u = G.mpUnion(polys);
    const area = G.mpRings(u).reduce((t, rs) => t + Math.abs(G.signedArea(rs[0])), 0);
    return q(area, st, why);
  } catch { return { v: null, st: 'missing', why: 'floor outline could not be formed' }; }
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
    ground: sumQ(mine.filter((x) => x.kind === 'floor' && x.boundary === 'ground').map((x) => surfaceGross(p, x))),
    findings: p.findings.filter((x) => x.severity !== 'info' && x.spaceIds?.some((i) => ids.has(i))).length,
  };
}
export type FloorSummary = ReturnType<typeof floorSummary>;
// one row per space category: rooms, area, conditioning (mixed when rooms differ), default height and overrides
export interface CatRow { id: string; label: string; spaces: number; area: number; conditioning: Conditioning; mixed: boolean; condSt: Status; height: number | null; heightSt: Status; fullHeight: boolean; overrides: number; condOv: number; hOv: number; review: number; reviewText?: string }
export function categorySummary(p: Project, a: Answers): CatRow[] {
  return ALL_CATEGORIES.map((c): CatRow | null => {
    const l = p.building.spaces.filter((s) => s.category === c.id);
    if (!l.length) return null;
    const conds = [...new Set(l.map((s) => s.conditioning))];
    const stated = a.categories[c.id], hStated = a.catHeight?.[c.id];
    const condOv = l.filter((s) => a.spaces[s.id]?.conditioning !== undefined).length, hOv = l.filter((s) => a.spaces[s.id]?.clearHeight !== undefined).length;
    return {
      id: c.id, label: c.label, spaces: l.length, area: l.reduce((t, s) => t + s.floorArea, 0),
      conditioning: stated || (conds.length === 1 ? conds[0] : c.conditioning), mixed: conds.length > 1, condSt: stated ? 'confirmed' : l.some((s) => s.st.conditioning === 'extracted') ? 'extracted' : 'assumed',
      height: hStated ?? (c.clearHeight === 'floor' ? null : c.clearHeight), heightSt: hStated !== undefined ? 'confirmed' : 'assumed', fullHeight: c.clearHeight === 'floor' && hStated === undefined,
      overrides: condOv + hOv, condOv, hOv, review: l.filter((s) => s.review?.length).length, reviewText: c.review,
    };
  }).filter((x): x is CatRow => !!x);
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
    if (p.basis.north === 'missing') blockers.push('True north.');
    const un = p.building.spaces.flatMap((s) => s.surfaces.filter((x) => x.boundary === 'unresolved'));
    if (un.length) blockers.push(`Thermal boundary of ${un.length} surface${un.length > 1 ? 's' : ''}: ${[...new Set(un.map((x) => boundaryStatus(p, x).why))].join('; ')}.`);
    blockers.push(...p.findings.filter((f) => f.severity === 'error').map((f) => f.message));
  }
  return { ready: !blockers.length, blockers };
}
export const readiness = (p: Project) => requirements(p, 'gbxml');
