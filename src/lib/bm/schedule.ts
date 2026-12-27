// Engineering schedules from the unified model, with dependency-based statuses. Building-level quantities use
// exportedSurfaces() (one side of every physical partition or slab), the same set written to gbXML.
// Every quantity is a Q: its value and status. A quantity that depends on a missing input has no value (null) and
// says what it waits for; it is never shown or exported as a number. Quantities that depend on an assumption are
// marked assumed. Everything here is deterministic code; nothing depends on AI.
import type { Project, Space, Surface, Boundary, Status, Opening } from './types';
import { CONDITIONING_LABEL, isConditioned, derive, STATUS_LABEL } from './types';
import { cardinal } from './geom';
import { categoryById } from './classify';
import { exportedSurfaces, surfaceType } from './gbxml';

export interface Q { v: number | null; st: Status; why?: string }
export const q = (v: number, st: Status, why?: string): Q => (st === 'missing' ? { v: null, st, why } : { v, st, why: st === 'assumed' ? why : undefined });
export function sumQ(l: Q[]): Q {
  if (!l.length) return { v: 0, st: 'calculated' };
  const st = derive(...l.map((x) => x.st));
  if (st === 'missing') return { v: null, st, why: [...new Set(l.filter((x) => x.st === 'missing').map((x) => x.why).filter(Boolean))].join('; ') };
  return { v: l.reduce((s, x) => s + (x.v as number), 0), st, why: st === 'assumed' ? [...new Set(l.filter((x) => x.st === 'assumed').map((x) => x.why).filter(Boolean))].join('; ') : undefined };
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
  return o.heightSource === 'default' ? q(o.area, 'assumed', 'default opening height') : q(o.area, 'calculated');
}
export function surfaceGross(p: Project, s: Surface): Q {
  if (s.kind !== 'wall') return q(s.grossArea, 'calculated');
  const sp = spaceOf(p, s.spaceId);
  return q(s.grossArea, derive(sp.st.top), `floor-to-floor height of ${floorOf(p, sp).name}`);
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
  if (s.boundary !== 'unresolved') return { st: s.note?.includes('(stated)') || s.note?.includes('stated ') ? 'confirmed' : 'calculated' };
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
export function surfaceName(s: Surface, belowGrade: boolean): string {
  const b = s.boundary;
  if (s.kind === 'wall') return ({ exterior: 'External wall', ground: 'Underground wall', interior: 'Internal wall', 'unconditioned-external': 'Wall to unconditioned', adiabatic: 'Adiabatic wall', unresolved: 'Wall' } as Record<Boundary, string>)[b];
  if (s.kind === 'floor') return ({ exterior: 'Exposed floor', ground: belowGrade ? 'Underground slab' : 'Ground floor', interior: 'Internal floor', 'unconditioned-external': 'Floor over unconditioned', adiabatic: 'Adiabatic floor', unresolved: 'Floor' } as Record<Boundary, string>)[b];
  if (s.kind === 'roof' || b === 'exterior') return 'Roof';
  return ({ ground: 'Ceiling', interior: 'Internal ceiling', 'unconditioned-external': 'Ceiling to unconditioned', adiabatic: 'Adiabatic ceiling', unresolved: 'Ceiling', exterior: 'Roof' } as Record<Boundary, string>)[b];
}
export function surfaceRow(p: Project, s: Surface) {
  const adj = s.adjacentSpaceId ? p.building.spaces.find((x) => x.id === s.adjacentSpaceId) : undefined;
  const sp = spaceOf(p, s.spaceId), fl = floorOf(p, sp);
  const o = orientation(p, s), b = boundaryStatus(p, s);
  return {
    id: s.id, kind: KIND[s.kind], type: s.boundary === 'unresolved' ? '' : surfaceType(s, fl.belowGrade), boundary: BOUNDARY_LABEL[s.boundary], boundarySt: b.st, boundaryWhy: b.why,
    adjacent: adj ? `${spaceLabel(adj)} (${CONDITIONING_LABEL[adj.conditioning]})` : '', name: surfaceName(s, fl.belowGrade), adjacentRoom: adj ? spaceLabel(adj) : '', adjacentCond: adj ? CONDITIONING_LABEL[adj.conditioning] : '',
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

// ---- outstanding information: what is missing or assumed, and what depends on it ----
export interface Outstanding { key: string; st: Status; item: string; affects: string }
export function outstanding(p: Project): Outstanding[] {
  const out: Outstanding[] = [];
  for (const f of p.building.floors) {
    if (f.st.floorToFloor === 'missing') out.push({ key: 'ftf:' + f.id, st: 'missing', item: `${f.name}: floor-to-floor height`, affects: 'wall areas, envelope, analytical volumes; required for gbXML' });
    if (f.st.ceilingHeight === 'missing') out.push({ key: 'ch:' + f.id, st: 'missing', item: `${f.name}: clear ceiling height`, affects: 'air volumes' });
    if (f.st.elevation === 'missing') out.push({ key: 'el:' + f.id, st: 'missing', item: `${f.name}: floor level`, affects: 'vertical position of the floor' });
    else if (f.st.elevation === 'assumed') out.push({ key: 'el:' + f.id, st: 'assumed', item: `${f.name}: level 0.000 (datum)`, affects: 'absolute levels only' });
  }
  const b = p.basis;
  if (b.north === 'missing') out.push({ key: 'north', st: 'missing', item: 'True north', affects: 'orientation of walls and windows; required for gbXML' });
  if (b.below === 'missing') out.push({ key: 'below', st: 'missing', item: 'Condition below the lowest floor', affects: 'ground slab or exposed floor; required for gbXML' });
  if (b.above === 'missing') out.push({ key: 'above', st: 'missing', item: 'Condition above the top floor', affects: 'roof area; required for gbXML' });
  if (b.gaps === 'missing') out.push({ key: 'gaps', st: 'missing', item: 'Undrawn enclosed areas', affects: 'boundaries of the surfaces facing them; required for gbXML' });
  if (b.units === 'assumed') out.push({ key: 'units', st: 'assumed', item: 'Drawing units (from the drawing extent)', affects: 'all dimensions' });
  if (b.windowHeight === 'assumed') out.push({ key: 'win', st: 'assumed', item: `Window height ${p.settings.windowHeight} m, sill ${p.settings.windowSill} m (default)`, affects: 'window areas, net wall areas' });
  if (b.doorHeight === 'assumed') out.push({ key: 'door', st: 'assumed', item: `Door and passage height ${p.settings.doorHeight} m (default)`, affects: 'door and passage areas, net wall areas' });
  const asmCond = p.building.spaces.filter((s) => s.st.conditioning === 'assumed');
  if (asmCond.length) out.push({ key: 'cond', st: 'assumed', item: `Conditioning of ${asmCond.length} room${asmCond.length > 1 ? 's' : ''} (from room names)`, affects: 'conditioned area and volume' });
  return out;
}

// ---- what an operation needs ----
// Excel: always available; outstanding information is listed and marked in the cells.
// gbXML: a valid model needs every wall height, true north and every thermal boundary.
export function requirements(p: Project, op: 'excel' | 'gbxml'): { ready: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (!p.building.spaces.length) blockers.push('No rooms.');
  if (op === 'gbxml') {
    for (const f of p.building.floors) if (f.st.floorToFloor === 'missing') blockers.push(`${f.name}: floor-to-floor height.`);
    if (p.basis.north === 'missing') blockers.push('True north.');
    const un = p.building.spaces.flatMap((s) => s.surfaces.filter((x) => x.boundary === 'unresolved'));
    if (un.length) blockers.push(`Thermal boundary of ${un.length} surface${un.length > 1 ? 's' : ''}: ${[...new Set(un.map((x) => boundaryStatus(p, x).why))].join('; ')}.`);
    blockers.push(...p.findings.filter((f) => f.severity === 'error').map((f) => f.message));
  }
  return { ready: !blockers.length, blockers };
}
export const readiness = (p: Project) => requirements(p, 'gbxml');
