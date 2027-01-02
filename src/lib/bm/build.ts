// Geometry engine: coordinated drawings + the user's answers → unified building model with room-side thermal surfaces.
// Walls: each room edge is split where it faces another room within the maximum partition thickness (anti-parallel edges);
// the rest faces outdoors, or an enclosed undrawn area (unresolved until the user states its condition). Floors/ceilings:
// exact polygon overlaps with the spaces below/above. Openings are attached to the nearest wall segment of their floor.
import type { P2, P3, Project, RawFloor, RawRoom, Space, Surface, Floor, Finding, Settings, Top, Boundary, Conditioning, Assumption, Opening } from './types';
import { DEFAULT_SETTINGS, isConditioned, OPENING_LABEL, PROVISIONAL_FTF, FALLBACK, derive, type Status } from './types';
import * as G from './geom';
import { buildingUse, matchType, typeById, typeOfCategory, type BuildingUse, type SpaceType } from './spacetypes';
import { classifySpace, categoryById, CATEGORIES, subtypeOf, multiFunction } from './classify';
import { translateFloor, type Coordinated } from './coordinate';
import { withOverrides } from './interpret/resolve';
import { applyEdits, roomKey, type Edit } from './arch/edit';
import { floorCoverage } from './arch/footprint';
import { fitToHost } from './precision';

export interface Answers {
  // decisions about boundary candidates (v2 evidence model) by the engineer or an approved AI investigation: the floors
  // they concern are solved again from their evidence before anything else reads the rooms
  overrides?: import('./interpret/types').Override[];
  floors: Record<string, { elevation?: number; floorToFloor?: number; ceilingHeight?: number; belowGrade?: boolean }>;
  north?: number;
  below?: 'ground' | 'unconditioned' | 'exterior' | 'adiabatic';
  above?: 'exterior' | 'unconditioned' | 'adiabatic';
  gaps?: 'conditioned' | 'unconditioned' | 'exterior';
  buildingUse?: BuildingUse;              // which space types apply (read from the room names unless stated)
  categories: Record<string, Conditioning>;   // by space type id (older projects: by category id)
  spaces: Record<string, { name?: string; number?: string; category?: string; type?: string; conditioning?: Conditioning; clearHeight?: number; suspendedCeiling?: boolean; undersideHeight?: number }>;
  openings?: { windowHeight?: number; windowSill?: number; doorHeight?: number };
  defaults?: { floorToFloor?: number; ceilingHeight?: number };   // project-wide heights stated by the engineer
  catHeight?: Record<string, number>;                             // clear height per space category stated by the engineer
  // Only explicitly selected fallback inputs belong here. Never seed from resolved room values.
  reused?: { floorToFloor?: number; ceilingHeight?: number; catHeight?: Record<string, number>; categories?: Record<string, Conditioning> };
  unitsConfirmed?: boolean;
  comments?: Record<string,string>;
  openingTypes?: Record<string, Opening['type']>;
  edits?: Edit[];        // geometry corrections made on the drawing overlay (replayed on every build)
  alignment?: Record<string, 'confirmed' | 'as-drawn'>;   // per floor key: the engineer confirmed a core alignment or kept the plan as drawn
  // AI verifier suggestions, kept apart from the engineer's own answers in `spaces`: they rank below engineer and drawing
  // values (status 'ai-inferred') and become confirmed only when the engineer accepts them (moved into `spaces`)
  ai?: Record<string, { name?: string; category?: string; conditioning?: Conditioning; reason?: string; confidence?: number; skill?: string }>;
}
export const emptyAnswers = (): Answers => ({ floors: {}, categories: {}, spaces: {} });

export function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36).padStart(7, '0');
}
// a second, independent 32-bit hash: identifiers built from both (64 bits) do not collide at 10,000-room scale
function hashId2(s: string): string {
  let h = 0x9747b28c;
  for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 0x5bd1e995); h ^= h >>> 13; }
  return (h >>> 0).toString(36).padStart(7, '0');
}
const hashLong = (s: string) => hashId(s) + hashId2(s);
// room identity: 'S' + 32-bit hash of the drawing entity, kept as it is because saved projects refer to it. Two rooms whose
// hashes collide (about 1 % of 10,000-room projects) would share one identity: the later one (entity order) takes a suffix
export function spaceIds(rooms: { ref: { file: string; entity: string } }[]) {
  const by = new Map<string, Set<string>>();
  for (const r of rooms) { const k = r.ref.file + '|' + r.ref.entity, h = 'S' + hashId(k); if (!by.has(h)) by.set(h, new Set()); by.get(h)!.add(k); }
  const m = new Map<string, string>(); let collisions = 0;
  for (const [h, ks] of by) [...ks].sort().forEach((k, i) => { m.set(k, i ? h + 'x' + i : h); if (i) collisions++; });
  return { of: (r: { ref: { file: string; entity: string } }) => m.get(r.ref.file + '|' + r.ref.entity) ?? 'S' + hashId(r.ref.file + '|' + r.ref.entity), collisions };
}
const r3 = (x: number) => G.round(x, 3);

// ---------- floors ----------
// Floor-to-floor height, in order: stated for the floor > extracted (level marks, sections, difference of two levels) >
// stated for the project > category hint (a floor dominated by high-bay space) > fallback 3.6 m. Floor clear ceiling (the
// floor default for rooms): stated for the floor > extracted > stated for the project > fallback 3.0 m. Every value
// carries its status; nothing waits for an answer. `missing` lists what was not found (heights that are assumed).
export type FloorHint = Record<string, { floorToFloor: number; why: string }>;
export function resolveFloors(raw: RawFloor[], ans: Answers, hint: FloorHint = {}): { floors: Floor[]; missing: { key: string; name: string; what: ('elevation' | 'floorToFloor' | 'ceilingHeight')[] }[] } {
  const floors: Floor[] = [], missing: { key: string; name: string; what: ('elevation' | 'floorToFloor' | 'ceilingHeight')[] }[] = [];
  const D = ans.defaults || {};
  // Roof uses the sentinel 1000. A skipped numbered plan is not a double-height storey.
  const steps = raw.map((f, i) => {
    const next = raw[i + 1]?.order;
    // podium floors (orders 0.51, 0.52 …): the next one up, or level 1 unless the levels show floors missing between them
    if (next !== undefined && f.order !== undefined && f.order > 0.5 && f.order < 1) return next < 1 ? Math.max(1, Math.round((next - f.order) * 100)) : f.elevation !== undefined && raw[i + 1].elevation! - f.elevation > 8 ? 2 : Math.max(1, Math.ceil(next));
    return next !== undefined && next < 1000 && f.order !== undefined ? Math.max(1, Math.ceil(next) - Math.floor(f.order)) : 1;
  });
  const el: (number | undefined)[] = [], stE: Status[] = [], srcE: string[] = [];
  const ftf: (number | undefined)[] = [], stF: Status[] = [], srcF: string[] = [];
  raw.forEach((f, i) => {
    const ue = ans.floors[f.key]?.elevation, uf = ans.floors[f.key]?.floorToFloor;
    el[i] = ue ?? f.elevation; stE[i] = ue !== undefined ? 'confirmed' : f.elevation !== undefined ? (f.elevationEstimated ? 'assumed' : 'extracted') : 'missing'; srcE[i] = ue !== undefined ? 'stated' : f.src.elevation || '';
    ftf[i] = uf ?? f.floorToFloor; stF[i] = uf !== undefined ? 'confirmed' : f.floorToFloor !== undefined ? 'extracted' : 'missing'; srcF[i] = uf !== undefined ? 'stated' : f.src.floorToFloor || '';
  });
  for (let i = 0; i + 1 < raw.length; i++) if (steps[i] === 1 && ftf[i] === undefined && el[i] !== undefined && el[i + 1] !== undefined) { ftf[i] = el[i + 1]! - el[i]!; stF[i] = derive(stE[i], stE[i + 1]); srcF[i] = 'difference of levels'; }
  const what = raw.map(() => [] as ('elevation' | 'floorToFloor' | 'ceilingHeight')[]);
  raw.forEach((f, i) => {
    if (ftf[i] !== undefined) return;
    what[i].push('floorToFloor');
    if (D.floorToFloor !== undefined) { ftf[i] = D.floorToFloor; stF[i] = 'confirmed'; srcF[i] = 'project default (stated)'; }
    else if (ans.reused?.floorToFloor !== undefined) { ftf[i] = ans.reused.floorToFloor; stF[i] = 'assumed'; srcF[i] = 'reused assumption'; }
    else if (hint[f.key]) { ftf[i] = hint[f.key].floorToFloor; stF[i] = 'assumed'; srcF[i] = hint[f.key].why; }
    else { ftf[i] = FALLBACK.floorToFloor; stF[i] = 'assumed'; srcF[i] = 'fallback'; }
  });
  // the lowest floor without a level is the datum 0.000 (a convention: assumed); upper floors stack on floor-to-floor
  // unless the first floor with a level lies less than 2 m per storey above that datum (a basement under a ground floor
  // at -0.10): then the floors below it are placed downwards from that level by their floor-to-floor heights (assumed)
  const j0 = el.findIndex((v) => v !== undefined);
  if (raw.length && el[0] === undefined && j0 > 0 && el[j0]! < 2 * j0) {
    for (let i = j0 - 1; i >= 0; i--) { el[i] = el[i + 1]! - steps[i] * ftf[i]!; stE[i] = 'assumed'; srcE[i] = `${raw[i + 1].name} − floor-to-floor`; what[i].push('elevation'); }
  }
  if (raw.length && el[0] === undefined) { el[0] = 0; stE[0] = 'assumed'; srcE[0] = 'datum 0.000 (lowest floor)'; what[0].push('elevation'); }
  for (let i = 1; i < raw.length; i++) if (el[i] === undefined) { el[i] = el[i - 1]! + steps[i - 1] * ftf[i - 1]!; stE[i] = steps[i - 1] > 1 ? 'assumed' : derive(stE[i - 1], stF[i - 1]); srcE[i] = `${raw[i - 1].name} + floor-to-floor`; what[i].push('elevation'); }
  raw.forEach((f, i) => {
    const a = ans.floors[f.key] || {};
    if (steps[i] === 1 && el[i + 1] !== undefined && Math.abs(el[i]! + ftf[i]! - el[i + 1]!) > 0.05) {
      stF[i] = 'conflict';
      srcF[i] += ' (inconsistent with next elevation)';
    }
    let ch = a.ceilingHeight ?? f.ceilingHeight, stC: Status = a.ceilingHeight !== undefined ? 'confirmed' : f.ceilingHeight !== undefined ? 'extracted' : 'assumed';
    let srcC = a.ceilingHeight !== undefined ? 'stated' : f.src.ceilingHeight || '';
    if (ch === undefined) { what[i].push('ceilingHeight'); if (D.ceilingHeight !== undefined) { ch = D.ceilingHeight; stC = 'confirmed'; srcC = 'project default (stated)'; } else if (ans.reused?.ceilingHeight !== undefined) { ch = ans.reused.ceilingHeight; srcC = 'reused assumption'; } else { ch = FALLBACK.ceilingHeight; srcC = 'fallback (rooms use their category height)'; } }
    // a floor clear height above its floor-to-floor contradicts it: kept and flagged
    if (ch > ftf[i]! + 1e-6) { if (stC === 'assumed') { ch = ftf[i]!; srcC += ', limited to floor-to-floor'; } else stC = 'conflict'; }
    if (what[i].length) missing.push({ key: f.key, name: f.name, what: what[i] });
    floors.push({
      id: f.key, name: f.name, index: i, elevation: el[i]!, floorToFloor: ftf[i]!, ceilingHeight: ch,
      belowGrade: !!a.belowGrade,
      heightSource: { elevation: srcE[i] || '', floorToFloor: srcF[i] || '', ceilingHeight: srcC },
      st: { elevation: stE[i], floorToFloor: stF[i], ceilingHeight: stC },
      sourceFile: f.file, missingAbove: steps[i] > 1,
    });
  });
  return { floors, missing };
}

interface Edge { space: Space; ring: number; i: number; a: P2; b: P2; u: P2; n: P2; L: number }
interface Cand { b: Space; edge: number; s: number; t0: number; t1: number; z0: number; z1: number }
const zmax = (s: Space) => (s.top.kind === 'flat' ? s.top.z : Math.max(...s.rings[0].map((p) => G.topZ(s.top, p))));
const zminTop = (s: Space) => (s.top.kind === 'flat' ? s.top.z : Math.min(...s.rings[0].map((p) => G.topZ(s.top, p))));

// Context for a local rebuild (thermal/incremental.ts): the storeys and the per-storey envelope union of the whole
// project, so a part of the building is built exactly as within the whole; out receives the same from a build.
// numbering where the drawing gives none (spaces with an empty number): floor index × 100 + sequence, stable by position
export function autoNumber(spaces: Space[], floors: Floor[]) {
  for (const fl of floors) {
    const list = spaces.filter((s) => s.floorId === fl.id && !s.number);
    list.sort((a, b) => { const ca = G.ringsCentroid(a.rings), cb = G.ringsCentroid(b.rings); return cb[1] - ca[1] || ca[0] - cb[0]; });
    const used = new Set(spaces.map((s) => s.number));
    let k = 1;
    for (const s of list) { let n: string; do { n = String(Math.max(fl.index, 0) * 100 + k++).padStart(3, '0'); } while (used.has(n)); s.number = n; used.add(n); }
  }
}
// a floor band's envelope: its rooms (and rooms of other floors reaching into it) ∪ the partition strips between rooms.
// One union over inputs in a fixed order (rooms by id, strips by room pair), so the same inputs give the same envelope
export type Strips = Map<string, Map<string, G.MP[]>>;   // band (floor id) → room pair 'A|B' → strips
export function envelopeUnion(spaces: Space[], strips: Map<string, G.MP[]> | undefined, b: { z0: number; z1: number }): G.MP {
  const rs = spaces.filter((s) => Math.min(zmax(s), b.z1) - Math.max(s.z0, b.z0) > 0.05).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)).map((s) => G.mpFromRings(s.rings));
  const st = [...(strips || new Map<string, G.MP[]>())].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).flatMap((e) => e[1]);
  return G.mpUnion([...rs, ...st]);
}
// incremental recalculation: the storeys and band envelopes of the whole building passed in; what the build made returned
export interface BuildCtx { floors?: Floor[]; union?: Map<string, G.MP>; out?: { floors?: Floor[]; union?: Map<string, G.MP>; strips?: Strips; maxWall?: number } }
export function buildProject(c: Coordinated, ans: Answers, settings: Settings = DEFAULT_SETTINGS, name = 'Building 01', ctx?: BuildCtx): Project {
  c = withOverrides(c, ans.overrides);
  // storeys the engineer keeps as drawn: the automatic core alignment is reversed (on a copy; the import stays as read)
  const kept = (c.alignments || []).filter((a) => a.floorKeys.some((k) => ans.alignment?.[k] === 'as-drawn'));
  if (kept.length) { c = structuredClone(c); for (const a of kept) for (const k of a.floorKeys) translateFloor(c, k, -a.dx, -a.dy); }
  const alignOf = (f: { code: string; floorKeys?: string[] }) => (f.code === 'plans-aligned-by-cores' ? ans.alignment?.[f.floorKeys?.[0] || ''] : undefined);
  const S = { ...settings, maxWall: Math.max(settings.maxWall, c.maxWallHint ? c.maxWallHint * 1.2 + 0.02 : 0) }, findings: Finding[] = [], assumptions: Assumption[] = [];
  let fid = 0;
  const F = (f: Omit<Finding, 'id'>) => { const x = { ...f, id: 'F' + String(++fid).padStart(3, '0') }; findings.push(x); return x; };
  // corrections first: findings about rooms that were corrected are re-evaluated on the corrected outlines
  const ed = applyEdits(c.rooms, ans.edits, S.maxWall);
  const liveKeys = new Set(ed.rooms.map(roomKey));
  const stale = (f: { roomRef?: string; source?: { file: string } }) => !!f.roomRef && (!liveKeys.has((f.source?.file || '') + '|' + f.roomRef) || ed.touched.has((f.source?.file || '') + '|' + f.roomRef));
  c.findings.filter((f) => !stale(f)).forEach((f) => { const d = alignOf(f);
    F(d === 'confirmed' ? { ...f, severity: 'info', resolved: 'user', message: f.message + ' Alignment confirmed by the engineer.' }
      : d === 'as-drawn' ? { ...f, severity: 'warning', resolved: 'user', message: f.message.replace(/: moved by .*$/, ': kept as drawn by the engineer (not moved). Its stairs, lifts and shafts do not line up with the storey next to it; vertical adjacency between these storeys may be wrong.') } : f); });
  ed.findings.forEach((f) => F(f));
  c.notes.forEach((n) => F({ severity: 'warning', code: 'level-marks', message: n }));
  const nameOf = (r: RawRoom) => (r.name || r.number || '');
  const cls = new Map(ed.rooms.map((r) => [r, classifySpace(nameOf(r))]));
  const SID = spaceIds(ed.rooms);
  const use = ans.buildingUse ?? buildingUse(ed.rooms.map(nameOf));
  // a small enclosure without any label and without a door is a shaft; any other unlabelled enclosure is a room to confirm
  const ways = new Map<string, P2[]>();
  for (const o of c.openings) if (o.type !== 'window') (ways.get(o.floorKey) || ways.set(o.floorKey, []).get(o.floorKey)!).push(o.at);
  const shaftLike = (r: RawRoom) => { if (r.name || r.number || r.labels?.some((l) => l.kind === 'name') || r.virtual?.length || Math.abs(G.signedArea(r.ring)) > 8) return false;
    if (Math.abs(G.signedArea(r.ring)) < 1) return true;   // too small to enter: a duct or pipe space
    const w = ways.get(r.floorKey); return !!w && !w.some((p) => r.ring.some((a, i) => G.distToSeg(p, a, r.ring[(i + 1) % r.ring.length]) < 0.35)); };
  // the space type (ASHRAE 170 or 62.1) and the internal category that carries its defaults: the engineer's type, a stated
  // or AI category, the name matched against the table, a certain category of the name, otherwise to confirm
  const typed = new Map<RawRoom, { type: SpaceType; category: string; near: SpaceType[] }>();
  const typeOf = (r: RawRoom) => { const had = typed.get(r); if (had) return had;
    const id = SID.of(r), ov = ans.spaces[id], cat = ov?.category || ans.ai?.[id]?.category, own = ov?.type ? typeById(ov.type) : undefined, nm = nameOf(r), m = matchType(nm, use), k = cls.get(r)!;
    let type: SpaceType;
    if (own && (!ov!.category || own.cats.includes(ov!.category))) type = own;
    else if (cat) type = typeOfCategory(cat, nm, use);
    // a cubicle alone is a toilet, shower or changing cubicle when it is no larger than one
    else if (/^cubic(le|al)s?$/i.test(nm.replace(/[^a-z]/gi, '')) && Math.abs(G.signedArea(r.ring)) < 3) type = typeById('62-wc-public');
    else if (m.sure) type = m.type;
    else if (k.cat.id !== 'other' && !k.review) type = typeOfCategory(k.cat.id, nm, use);
    else type = typeById(shaftLike(r) ? 'none-shaft' : 'tbc');
    const category = cat && (!own || own.cats.includes(cat)) ? cat : type.cats.includes(k.cat.id) ? k.cat.id : type.cats[0];
    const v = { type, category, near: [m.type, ...m.alternatives].filter((t) => t.id !== 'tbc').slice(0, 3) }; typed.set(r, v); return v; };
  const catOf = (r: RawRoom) => typeOf(r).category;
  const hint: FloorHint = {};
  for (const fk of new Set(ed.rooms.map((r) => r.floorKey))) {
    const L = ed.rooms.filter((r) => r.floorKey === fk), tot = L.reduce((q, r) => q + Math.abs(G.signedArea(r.ring)), 0);
    for (const c2 of CATEGORIES.filter((x) => x.floorToFloor)) {
      const a2 = L.filter((r) => catOf(r) === c2.id).reduce((q, r) => q + Math.abs(G.signedArea(r.ring)), 0);
      if (tot > 0 && a2 / tot > 0.5) hint[fk] = { floorToFloor: c2.floorToFloor!, why: `${c2.label.toLowerCase()} floor (category assumption)` };
    }
  }
  const { floors } = ctx?.floors ? { floors: ctx.floors } : resolveFloors(c.floors, ans, hint);
  if (ctx?.out) { ctx.out.floors = floors; ctx.out.maxWall = S.maxWall; ctx.out.union = new Map(); }
  const floorOf = new Map(floors.map((f) => [f.id, f]));

  // ---------- spaces ----------
  const spaces: Space[] = [];
  const virtualOf = new Map<string, NonNullable<RawRoom['virtual']>>();   // space id → inferred divisions on its outline
  const byFloor = new Map<string, RawRoom[]>();
  for (const r of ed.rooms) { if (!byFloor.has(r.floorKey)) byFloor.set(r.floorKey, []); byFloor.get(r.floorKey)!.push(r); }
  for (const fl of floors) {
    const list = byFloor.get(fl.id) || [];
    // snap vertices of different rooms that lie within snapTol (minor drafting gaps): justified only by near-coincident source points
    // on copies: snapping moves points, and the imported rooms must stay as imported (every build starts from them)
    const rings = list.map((r) => G.cleanRing(r.ring, 1e-3).map((p) => [p[0], p[1]] as P2));
    let snapped = 0;
    const nbr = neighbourLists(rings.map((r) => bboxOf([r])), 3 * S.snapTol);
    for (let i = 0; i < rings.length; i++) for (const j of nbr[i]) if (j > i)
      for (const p of rings[i]) for (const q of rings[j]) {
        const d = G.dist(p, q);
        if (d > 1e-6 && d <= S.snapTol) { q[0] = p[0]; q[1] = p[1]; snapped++; }
      }
    if (snapped) F({ severity: 'info', code: 'snapped', message: `${fl.name}: ${snapped} room vertices within ${S.snapTol * 1000} mm of another room's vertex were joined.`, resolved: 'auto' });
    // enclosed rooms become holes of the room around them (room drawn around a shaft or core)
    const holes: P2[][][] = rings.map(() => []);
    const enclosedBy = rings.map(() => -1);
    const nbr2 = neighbourLists(rings.map((r) => bboxOf([r])), 1e-3);
    rings.forEach((ri, i) => {
      let best = -1, bestA = Infinity;
      nbr2[i].forEach((j) => {
        const rj = rings[j];
        const Aj = Math.abs(G.signedArea(rj));
        if (Aj > Math.abs(G.signedArea(ri)) && ri.every((p) => G.pointInRing(p, rj) || onRing(p, rj)) && Aj < bestA && !(ri.every((p) => onRing(p, rj)))) { best = j; bestA = Aj; }
      });
      enclosedBy[i] = best;
    });
    list.forEach((r, i) => {
      const own = nbr2[i].filter((j) => enclosedBy[j] === i);
      holes[i] = (r.holes || []).map(h => G.cleanRing(h, 1e-3, false));
      // A source hole may already describe the entire enclosed core.
      for (const j of own) if (!holes[i].some(h => rings[j].every(p => G.pointInRing(p, h) || onRing(p, h))))
        holes[i].push(G.cleanRing(rings[j], 1e-6, false));
    });
    list.forEach((r, i) => {
      const rr = [rings[i], ...holes[i]];
      const cl = cls.get(r)!;
      const id = SID.of(r);
      const ov = ans.spaces[id] || {}, ai = ans.ai?.[id] || {};
      // provenance per field: engineer (confirmed) > drawing (extracted) > AI (ai-inferred) > rule or default (assumed)
      const { type, category, near } = typeOf(r), cat = categoryById(category);
      const byType = <T,>(m: Record<string, T> | undefined): T | undefined => m?.[type.id] ?? m?.[category];
      const stCat: Status = ov.category || ov.type ? 'confirmed' : ai.category ? 'ai-inferred' : 'assumed';
      const fileCond = r.conditioning ?? (c as Coordinated & { conditions?: Record<string, Conditioning> }).conditions?.[r.ref.entity];
      // conditioning is resolved on its own, not taken blindly from the category: engineer, drawing, the engineer's rule for
      // the space type, an AI inference, a reused assumption, then the default (every enclosed space is air-conditioned
      // except stairs, lifts, shafts, voids, tanks, parking and outdoor areas)
      const cond: Conditioning = ov.conditioning ?? fileCond ?? byType(ans.categories) ?? ai.conditioning ?? byType(ans.reused?.categories) ?? (r.maybeOutdoor && !r.maybeOutdoor.indoorName ? 'unconditioned' : cat.conditioning);
      const stCond: Status = ov.conditioning ? 'confirmed' : fileCond ? 'extracted' : byType(ans.categories) ? 'confirmed' : ai.conditioning ? 'ai-inferred' : 'assumed';
      const stTop: Status = r.top ? 'extracted' : derive(fl.st.floorToFloor);   // height of the space: the level datum does not change it
      const z0 = r.z0 ?? fl.elevation;
      const top: Top = r.top ?? { kind: 'flat', z: fl.elevation + fl.floorToFloor };
      const area = G.ringsArea(rr);
      const ctr = G.ringsCentroid(rr);
      const topH = G.topZ(top, ctr) - z0;
      const shell = area * topH;
      const underside = ov.undersideHeight ?? r.undersideHeight;
      const enclosedHeight = underside ?? topH;
      const minHeight = top.kind === 'flat' ? topH : Math.min(...rr[0].map(p => G.topZ(top, p))) - z0;
      const enclosedStatus: Status = (underside !== undefined && enclosedHeight > minHeight + 1e-6) || enclosedHeight <= 0 ? 'conflict'
        : ov.undersideHeight !== undefined ? 'confirmed' : underside !== undefined ? 'extracted' : 'assumed';
      const suspended = ov.suspendedCeiling ?? (ov.clearHeight !== undefined || ans.floors[fl.id]?.ceilingHeight !== undefined ? true : r.suspendedCeiling);
      const reused = byType(ans.reused?.catHeight) ?? ans.reused?.ceilingHeight;
      const floorOverride = ans.floors[fl.id]?.ceilingHeight;
      let clear: number, stClear: Status, basis: string;
      if (suspended === false) { clear = enclosedHeight; stClear = enclosedStatus; basis = 'no suspended ceiling, slab or roof underside'; }
      else if (ov.clearHeight !== undefined) { clear = ov.clearHeight; stClear = 'confirmed'; basis = 'room (stated)'; }
      else if (floorOverride !== undefined) { clear = floorOverride; stClear = 'confirmed'; basis = 'floor (stated)'; }
      else if (r.clearHeight !== undefined) { clear = r.clearHeight; stClear = 'extracted'; basis = 'drawing'; }
      else if (c.floors[fl.index].ceilingHeight !== undefined) { clear = fl.ceilingHeight; stClear = 'extracted'; basis = 'floor drawing'; }
      else if (byType(ans.catHeight) !== undefined) { clear = byType(ans.catHeight)!; stClear = 'confirmed'; basis = `space type ${type.label} (stated)`; }
      else if (ans.defaults?.ceilingHeight !== undefined) { clear = ans.defaults.ceilingHeight; stClear = 'confirmed'; basis = 'project default (stated)'; }
      else if (reused !== undefined) { clear = reused; stClear = 'assumed'; basis = 'reused assumption'; }
      else if (cat.clearHeight === 'floor' || (top.kind === 'plane' && suspended !== true)) { clear = enclosedHeight; stClear = 'assumed'; basis = 'full enclosure height'; }
      else { clear = cat.clearHeight; stClear = 'assumed'; basis = `space type ${type.label}`; }
      const followsRoof = underside === undefined && (suspended === false || basis === 'full enclosure height');
      const limit = Math.min(enclosedHeight, followsRoof ? topH : minHeight);
      if (clear > limit + 1e-6 || clear <= 0) {
        if (stClear === 'assumed' && limit > 0 && clear > limit) { clear = limit; basis += ', limited to enclosure'; }
        else stClear = 'conflict';
      }
      const review: string[] = [];
      if (r.maybeOutdoor && !ov.category && !ov.type && !ov.conditioning) review.push(`may be an outdoor area: ${r.maybeOutdoor.why}`);
      if (type.id === 'tbc' && !ov.type && !ov.category) review.push('no space type from the name' + (near.length ? '; nearest: ' + near.map((t) => t.label).join(', ') : ''));
      if (cat.review && (stCond === 'assumed' || ['void', 'atrium', 'outdoor', 'kitchen', 'cold', 'storage', 'server', 'mechanical'].includes(category))) review.push(cat.review);
      if (cat.exceptional && stClear === 'assumed') review.push(`${cat.exceptional}: ordinary room heights not applied`);
      const sp: Space = {
        id, number: ov.number || r.number || '', name: ov.name || r.name?.trim() || ai.name || (r.number || ov.number ? '' : `Unidentified space ${id}`), category, spaceType: type.id, conditioning: cond, floorId: fl.id,
        rings: rr, z0, top, clearHeight: clear, floorArea: area, shellVolume: shell,
        airVolume: area * clear, enclosedVolume: area * enclosedHeight, enclosedStatus,
        ceiling: suspended === false ? 'not-applicable' : suspended ? 'suspended' : 'unknown',
        achBasis: suspended === false ? 'enclosed' : 'clear', perimeter: rr.reduce((s, q) => s + G.perimeter(q), 0),
        surfaces: [], source: r.ref, labelSource: r.labelRef, findings: [],
        st: { name: ov.name ? 'confirmed' : r.name?.trim() ? 'extracted' : ai.name ? 'ai-inferred' : 'missing', category: stCat, conditioning: stCond, clearHeight: stClear, top: stTop },
        rawName: r.name || '', review: review.length ? review : undefined, clearBasis: basis,
      };
      if (!ov.category && !ov.type && !ov.conditioning) { if (r.maybeOutdoor) sp.maybeOutdoor = r.maybeOutdoor.why; if (r.maybeShower) sp.maybeShower = r.maybeShower; }
      { const st = category !== 'other' ? subtypeOf(sp.name, category) : undefined; if (st) sp.subtype = st; }
      // a label naming several uses: one room with a long name, or rooms drawn as one (checked as a possible merged space)
      { const mf = r.name && !ov.name ? multiFunction(r.name) : null;
        if (mf) sp.findings.push(F({ severity: 'info', code: 'multi-function-label', message: `Room ${sp.number || sp.name}: the label "${r.name.trim()}" names several uses (${mf.join(', ')}). Check whether it is one room or several drawn as one.`, spaceIds: [id], source: r.ref }).id); }
      if (!(minHeight > 0) || !(area > 0)) sp.findings.push(F({ severity: 'error', code: 'invalid-enclosure', message: `Room ${sp.number || r.ref.entity} needs positive area and enclosure height.`, spaceIds: [id] }).id);
      if (stClear === 'conflict') sp.findings.push(F({ severity: 'warning', code: 'height-conflict', message: `Room ${sp.number || r.ref.entity}: clear height ${clear.toFixed(2)} m is inconsistent with the available enclosure ${limit.toFixed(2)} m.`, spaceIds: [id] }).id);
      if (enclosedBy[i] >= 0) sp.findings.push(F({ severity: 'info', code: 'enclosed', message: `Space ${r.ref.entity} lies inside another room boundary; it was cut out of that room's area.`, source: r.ref, resolved: 'auto' }).id);
      if (r.hint) sp.findings.push(F({ severity: 'warning', code: 'import-note', message: r.hint, source: r.ref, spaceIds: [sp.id] }).id);
      if (r.virtual?.length) virtualOf.set(id, r.virtual);
      spaces.push(sp);
    });
  }
  // numbering where the drawing gives none: floor index × 100 + sequence (Space 001, 101 …), stable by position
  autoNumber(spaces, floors);
  const dupNum = new Map<string, Space[]>();
  spaces.forEach((s) => { const k = s.floorId + '|' + s.number; dupNum.set(k, [...(dupNum.get(k) || []), s]); });
  for (const [, l] of dupNum) if (l.length > 1) F({ severity: 'warning', code: 'duplicate-number', message: `Room number ${l[0].number} is used by ${l.length} rooms on one floor.`, spaceIds: l.map((s) => s.id) });

  // overlaps on the same floor are drawing errors (not repaired)
  for (const fl of floors) {
    const L = spaces.filter((s) => s.floorId === fl.id);
    const nb = neighbourLists(L.map((s) => bboxOf(s.rings)), 1e-6);
    for (let i = 0; i < L.length; i++) for (const j of nb[i]) if (j > i) {
      const ov = G.mpArea(G.mpIntersect(G.mpFromRings(L[i].rings), G.mpFromRings(L[j].rings)));
      if (ov > 0.05) { const f = F({ severity: 'error', code: 'overlap', message: `Rooms ${L[i].number} and ${L[j].number} overlap by ${ov.toFixed(2)} m².`, spaceIds: [L[i].id, L[j].id] }); L[i].findings.push(f.id); L[j].findings.push(f.id); }
    }
    for (const s of L) if (s.floorArea < 0.5) s.findings.push(F({ severity: 'warning', code: 'tiny', message: `Room ${s.number} is only ${s.floorArea.toFixed(2)} m².`, spaceIds: [s.id] }).id);
  }
  // vertical shaft continuity
  const shafts = spaces.filter((s) => categoryById(s.category).shaft);
  let gk = 0;
  for (const s of shafts) {
    if (s.shaftGroup) continue;
    s.shaftGroup = 'V' + ++gk;
    const stack = [s];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const o of shafts) if (!o.shaftGroup && o.category === cur.category && Math.abs(floorOf.get(o.floorId)!.index - floorOf.get(cur.floorId)!.index) === 1
        && !floors[Math.min(floorOf.get(o.floorId)!.index, floorOf.get(cur.floorId)!.index)].missingAbove) {
        const ov = G.mpArea(G.mpIntersect(G.mpFromRings(cur.rings), G.mpFromRings(o.rings)));
        if (ov > 0.5 * Math.min(cur.floorArea, o.floorArea)) { o.shaftGroup = s.shaftGroup; stack.push(o); }
      }
    }
  }

  const north = ans.north ?? c.north?.deg ?? 0;
  const trueAz = (n: P2) => G.norm360(G.planAzimuth(n) - north);

  // ---------- walls: matching ----------
  const edges = new Map<string, Edge[]>();
  for (const s of spaces) edges.set(s.id, s.rings.flatMap((ring, ri) => ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length], d = G.sub(b, a), L = G.len(d), u = G.unit(d);
    return { space: s, ring: ri, i, a, b, u, n: [u[1], -u[0]] as P2, L };
  })));
  const zOverlap = (a: Space, b: Space) => Math.min(zmax(a), zmax(b)) - Math.max(a.z0, b.z0) > 0.01;
  const cosTol = Math.cos((S.angleTolDeg * Math.PI) / 180);
  const cands = new Map<string, Cand[]>();   // key space|edgeIdx
  const strips: Strips = new Map();  // floor id → room pair → partition strips
  if (ctx?.out) ctx.out.strips = strips;
  const edgeKey = (s: Space, k: number) => s.id + '|' + k;
  const bands = floors.map((f) => ({ f, z0: f.elevation, z1: f.elevation + f.floorToFloor }));
  const near2d = neighbourLists(spaces.map((s) => bboxOf(s.rings)), S.maxWall + S.snapTol + 0.1);
  const nearOf = new Map(spaces.map((A, i) => [A, near2d[i].map((j) => spaces[j])]));
  for (const A of spaces) {
    const EA = edges.get(A.id)!;
    const others = nearOf.get(A)!.filter((B) => zOverlap(A, B));
    EA.forEach((e, k) => {
      const list: Cand[] = [];
      for (const B of others) {
        edges.get(B.id)!.forEach((f, kb) => {
          if (G.dot(e.u, f.u) > -cosTol) return;
          const s1 = G.dot(G.sub(f.a, e.a), e.n), s2 = G.dot(G.sub(f.b, e.a), e.n);
          const smin = Math.min(s1, s2), smax = Math.max(s1, s2);
          if (smax < -S.snapTol || smin > S.maxWall || smax - smin > Math.max(0.02, S.maxWall * 0.25)) return;
          const ta = G.dot(G.sub(f.a, e.a), e.u), tb = G.dot(G.sub(f.b, e.a), e.u);
          const t0 = Math.max(0, Math.min(ta, tb)), t1 = Math.min(e.L, Math.max(ta, tb));
          if (t1 - t0 < S.minSegment) return;
          list.push({ b: B, edge: kb, s: (s1 + s2) / 2, t0, t1, z0: Math.max(A.z0, B.z0), z1: Math.min(zmax(A), zmax(B)) });
        });
      }
      cands.set(edgeKey(A, k), list);
      // strips for the envelope (one side is enough; both sides produce the same quad)
      for (const cd of list) {
        if (cd.b.id < A.id) continue;
        const q: P2[] = [G.add(e.a, G.mul(e.u, cd.t0)), G.add(e.a, G.mul(e.u, cd.t1)), G.add(G.add(e.a, G.mul(e.u, cd.t1)), G.mul(e.n, Math.max(cd.s, 0.001))), G.add(G.add(e.a, G.mul(e.u, cd.t0)), G.mul(e.n, Math.max(cd.s, 0.001)))];
        for (const bd of bands) if (Math.min(cd.z1, bd.z1) - Math.max(cd.z0, bd.z0) > 0.05) {
          const m = strips.get(bd.f.id) || strips.set(bd.f.id, new Map()).get(bd.f.id)!, pk = A.id + '|' + cd.b.id;
          (m.get(pk) || m.set(pk, []).get(pk)!).push(G.mpFromRings([G.cleanRing(q, 1e-6)]));
        }
      }
    });
  }
  // envelope per floor band: rooms (and rooms of lower floors reaching into the band) ∪ partition strips
  const pockets = !!c.arch?.some((a) => a.rules);   // drawings read by engine v2
  const wideHole = (h: P2[]) => !pockets || G.mpOffset(G.mpFromRings([h]), -0.3).length > 0;   // a long gap narrower than 0.6 m is no area
  const openAir = (fid: string, p: P2) => pockets && !!c.arch?.some((a) => a.floorKey === fid && a.rules?.some((r) => r.kind === 'outdoor' && G.pointInRing(p, r.ring)));   // an area read as outdoors
  const holeMin = Math.max(pockets ? 2 : 1.0, 2 * S.maxWall * S.maxWall);
  const env = new Map<string, { outer: P2[][]; holes: P2[][]; bigHoles: P2[][] }>();
  for (const bd of bands) {
    const U = ctx?.union?.get(bd.f.id) ?? envelopeUnion(spaces, strips.get(bd.f.id), bd);
    ctx?.out?.union?.set(bd.f.id, U);
    const polys = G.mpRings(U);
    const outer = polys.map((p) => p[0]), holes = polys.flatMap((p) => p.slice(1));
    env.set(bd.f.id, { outer, holes, bigHoles: holes.filter((h) => Math.abs(G.signedArea(h)) >= holeMin && wideHole(h)) });
  }
  // the band containing z; in a gap between storey bands (a storey shorter than the step to the next one) the band below,
  // under the lowest band the lowest one
  const bandAt = (z: number) => bands.find((b) => z >= b.z0 - 1e-6 && z < b.z1 - 1e-6)
    || bands.reduce<(typeof bands)[number] | undefined>((best, b) => (b.z0 <= z + 1e-6 && (!best || b.z0 > best.z0) ? b : best), undefined)
    || bands.reduce<(typeof bands)[number] | undefined>((lo, b) => (!lo || b.z0 < lo.z0 ? b : lo), undefined);
  const envClass = (p: P2, z: number): 'outside' | 'void' | 'inside' => {
    const bd = bandAt(z); if (!bd) return 'outside';
    const E = env.get(bd.f.id)!;
    if (!E.outer.some((r) => G.pointInRing(p, r))) return 'outside';
    if (E.bigHoles.some((h) => G.pointInRing(p, h))) return openAir(bd.f.id, p) ? 'outside' : 'void';
    if (E.holes.some((h) => G.pointInRing(p, h))) return 'inside';
    return 'inside';
  };
  // conditions not stated are preliminary assumptions (ground below, roof above, undrawn areas unconditioned), marked
  // "(assumed)" in the surface note and in the model basis, and changed by the engineer at any time
  const tagG = ans.gaps ? 'stated' : 'assumed', gapsV = ans.gaps ?? 'unconditioned';
  const gapBoundary = (): { boundary: Boundary; note: string } =>
    gapsV === 'conditioned' ? { boundary: 'adiabatic', note: `unidentified area conditioned (${tagG})` }
      : gapsV === 'exterior' ? { boundary: 'exterior', note: `unidentified area open to outdoors (${tagG})` }
        : { boundary: 'unconditioned-external', note: `unidentified area unconditioned (${tagG})` };

  // ---------- walls: cells → surfaces ----------
  const touches = (q: P2, r: P2[]) => r.some((a, i) => G.distToSeg(q, a, r[(i + 1) % r.length]) < 0.03);
  const voidAreas: { floor: string; ring: P2[] }[] = [];
  for (const [fidk, E] of env) for (const h of E.bigHoles) voidAreas.push({ floor: fidk, ring: h });
  for (const A of spaces) {
    const fl = floorOf.get(A.floorId)!;
    edges.get(A.id)!.forEach((e, k) => {
      const list = cands.get(edgeKey(A, k))!;
      const h = (t: number) => G.topZ(A.top, G.add(e.a, G.mul(e.u, t)));
      const ztop = Math.max(h(0), h(e.L));
      const zs = new Set<number>([A.z0, ztop]);
      list.forEach((cd) => { zs.add(Math.max(cd.z0, A.z0)); zs.add(Math.min(cd.z1, ztop)); });
      // the neighbour's side of the same partition is split at its own neighbours' levels too: take those breaks as well,
      // so both sides of a partition are cut at the same heights and every piece has its twin (reciprocity)
      list.forEach((cd) => { for (const c2 of cands.get(edgeKey(cd.b, cd.edge)) || []) { zs.add(Math.max(c2.z0, A.z0)); zs.add(Math.min(c2.z1, ztop)); } });
      bands.forEach((b) => { if (b.z0 > A.z0 && b.z0 < ztop) zs.add(b.z0); });
      const Z = [...zs].filter((z) => z >= A.z0 - 1e-9 && z <= ztop + 1e-9).sort((a, b) => a - b).filter((z, i, arr) => !i || z - arr[i - 1] > 1e-4);
      const ts = new Set<number>([0, e.L]);
      list.forEach((cd) => { ts.add(cd.t0); ts.add(cd.t1); });
      if (A.top.kind === 'plane') { const h0 = h(0), h1 = h(e.L); if (Math.abs(h1 - h0) > 1e-9) for (const z of Z) { const t = ((z - h0) / (h1 - h0)) * e.L; if (t > 0 && t < e.L) ts.add(t); } }
      const T = [...ts].sort((a, b) => a - b).filter((t, i, arr) => !i || t - arr[i - 1] > 1e-4);
      for (let zi = 0; zi + 1 < Z.length; zi++) {
        const z0 = Z[zi], z1 = Z[zi + 1], zm = (z0 + z1) / 2;
        type Cell = { t0: number; t1: number; key: string; boundary: Boundary; adj?: Space; adjEdge?: number; note?: string; matched: boolean };
        const cells: Cell[] = [];
        for (let ti = 0; ti + 1 < T.length; ti++) {
          const t0 = T[ti], t1 = T[ti + 1], tm = (t0 + t1) / 2;
          if (h(tm) <= z0 + 1e-6) continue;   // above the sloped top
          const cov = list.filter((cd) => cd.t0 <= t0 + 1e-6 && cd.t1 >= t1 - 1e-6 && cd.z0 <= zm && cd.z1 >= zm).sort((p, q) => p.s - q.s)[0];
          if (cov) { cells.push({ t0, t1, key: 'I|' + cov.b.id + '|' + cov.edge, boundary: 'interior', adj: cov.b, adjEdge: cov.edge, matched: true }); continue; }
          const p = G.add(G.add(e.a, G.mul(e.u, tm)), G.mul(e.n, 0.05));
          // non-parallel or curved neighbours: probe along the outward normal up to the partition thickness
          let near: Space | undefined;
          for (let d = 0.05; d <= S.maxWall + 1e-9 && !near; d += 0.05) {
            const q = G.add(G.add(e.a, G.mul(e.u, tm)), G.mul(e.n, d));
            near = nearOf.get(A)!.find((B) => B.z0 <= zm && zmax(B) >= zm && G.pointInRings(q, B.rings));
          }
          if (near) { cells.push({ t0, t1, key: 'R|' + near.id, boundary: 'interior', adj: near, adjEdge: -1, note: 'matched by proximity (faces not parallel)', matched: true }); continue; }
          const cls = envClass(p, zm);
          if (cls === 'void') { const g = gapBoundary(); cells.push({ t0, t1, key: 'G|' + g.boundary, boundary: g.boundary, note: g.note, matched: false }); }
          else if (cls === 'inside') cells.push({ t0, t1, key: 'J', boundary: 'unresolved', note: 'junction', matched: false });
          else cells.push({ t0, t1, key: fl.belowGrade ? 'X|ground' : 'X|exterior', boundary: fl.belowGrade ? 'ground' : 'exterior', matched: false });
        }
        // the end of an internal wall where it meets the outside wall: a hand's width is no outside wall of its own
        if (pockets) for (let i = 0; i < cells.length; i++) { const cl = cells[i]; if (cl.key !== 'X|exterior' || cl.t1 - cl.t0 > 0.2) continue;
          if (cells[i - 1]?.key.startsWith('X|') || cells[i + 1]?.key.startsWith('X|')) continue;
          const nb = [cells[i - 1], cells[i + 1]].filter((x) => x?.key.startsWith('I|') && x.t1 - x.t0 > cl.t1 - cl.t0).sort((p, q) => (q.t1 - q.t0) - (p.t1 - p.t0))[0];
          if (nb) Object.assign(cl, { key: nb.key, boundary: nb.boundary, adj: nb.adj, adjEdge: nb.adjEdge, note: nb.note, matched: nb.matched }); }
        // junction pieces (wall ends inside the envelope, ≤ maxWall long) join the neighbouring partition; longer ones stay unresolved
        for (let i = 0; i < cells.length; i++) {
          const cl = cells[i];
          if (cl.key !== 'J') continue;
          const prev = cells[i - 1], next = cells[i + 1];
          const nb = [prev, next].filter((x) => x && x.key !== 'J' && x.t0 <= cl.t1 + 1e-6 && x.t1 >= cl.t0 - 1e-6).sort((p, q) => (q.t1 - q.t0) - (p.t1 - p.t0))[0];
          if (nb && cl.t1 - cl.t0 <= S.maxWall + S.snapTol) Object.assign(cl, { key: nb.key, boundary: nb.boundary, adj: nb.adj, adjEdge: nb.adjEdge, note: nb.note, matched: nb.matched });
          else {
            // a small pocket between rooms (a casing, a gap left in the drawing) is no space of its own: it is at the
            // condition of the rooms around it, so it makes no partition unless one of them is not conditioned
            const p = G.add(G.add(e.a, G.mul(e.u, (cl.t0 + cl.t1) / 2)), G.mul(e.n, 0.05)), hole = pockets && !ans.gaps ? env.get(bandAt(zm)?.f.id || '')?.holes.find((x) => G.pointInRing(p, x)) : undefined;
            const touch = (B: Space) => !!hole && (hole.some((q) => touches(q, B.rings[0])) || B.rings[0].some((q) => touches(q, hole)));
            const round = hole ? nearOf.get(A)!.filter((B) => B.z0 <= zm && zmax(B) >= zm && B.category !== 'outdoor' && touch(B)) : [];
            const free = (x: Space) => x.conditioning === 'unconditioned' || x.conditioning === 'ventilated';
            const g = pockets && !ans.gaps && (free(A) || !round.some(free)) ? { boundary: 'adiabatic' as Boundary, note: 'small pocket between rooms at the same condition' } : gapBoundary();
            Object.assign(cl, { key: 'G|' + g.boundary, boundary: g.boundary, note: g.note });
          }
        }
        // a short piece matched only by proximity (a wall end at a corner where the partition turns) is the end of the
        // partition run beside it towards the same space: join that run, so both sides pair by their edges
        for (let i = 0; i < cells.length; i++) {
          const cl = cells[i];
          if (!cl.key.startsWith('R|') || cl.t1 - cl.t0 > S.maxWall + S.snapTol) continue;
          const nb = [cells[i - 1], cells[i + 1]].find((x) => x && x.key.startsWith('I|') && x.adj?.id === cl.adj?.id);
          if (nb) Object.assign(cl, { key: nb.key, adjEdge: nb.adjEdge, note: nb.note, matched: true });
        }
        // merge runs
        const runs: Cell[][] = [];
        for (const cl of cells) { const last = runs[runs.length - 1]; if (last && last[last.length - 1].key === cl.key && Math.abs(last[last.length - 1].t1 - cl.t0) < 1e-6) last.push(cl); else runs.push([cl]); }
        runs.forEach((run, ri) => {
          const t0 = run[0].t0, t1 = run[run.length - 1].t1;
          const tb = [t0, ...run.map((x) => x.t1)];
          const P = (t: number, z: number): P3 => { const q = G.add(e.a, G.mul(e.u, t)); return [q[0], q[1], z]; };
          const verts: P3[] = [P(t0, z0), P(t1, z0)];
          for (let j = tb.length - 1; j >= 0; j--) verts.push(P(tb[j], Math.min(z1, h(tb[j]))));
          const V = dedupe3(verts);
          if (V.length < 3) return;
          const gross = G.polyArea3(V);
          if (gross < 1e-4) return;
          const c0 = run[0];
          const id = `${A.id}-W${e.ring}.${e.i}.${zi}.${ri}`;
          const physicalId = c0.boundary === 'interior' && c0.adj
            ? 'P' + hashLong([[A.id, String(k)], [c0.adj.id, String(c0.adjEdge)]].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map((x) => x.join(':')).join('|') + '|' + r3(z0))
            : id;
          A.surfaces.push({
            id, physicalId, spaceId: A.id, kind: 'wall', boundary: c0.boundary, adjacentSpaceId: c0.adj?.id,
            azimuth: r3(trueAz(e.n)), tilt: 90, vertices: V, grossArea: gross, openings: [], netArea: gross,
            edge: { ring: e.ring, index: e.i, t0, t1, z0, z1 }, note: c0.note,
          });
        });
      }
    });
  }
  // the two faces of one partition share a physical id. Faces matched by proximity (not parallel) and faces split at a
  // different vertex on each side get different ids above; each face still without a twin is paired with the nearest
  // twinless face of the adjacent room that points back at it (same height band, comparable length, mutual best), so the
  // partition is counted once and an opening in it reaches both rooms
  {
    const byId = new Map(spaces.map((s) => [s.id, s]));
    const pid = new Map<string, Set<string>>();
    for (const A of spaces) for (const s of A.surfaces) if (s.kind === 'wall' && s.boundary === 'interior') pid.set(s.physicalId, (pid.get(s.physicalId) || new Set()).add(s.spaceId));
    const lone = (s: Surface) => (pid.get(s.physicalId)?.size || 0) < 2;
    const mid = (s: Surface): P2 => [(s.vertices[0][0] + s.vertices[1][0]) / 2, (s.vertices[0][1] + s.vertices[1][1]) / 2];
    const len = (s: Surface) => Math.hypot(s.vertices[1][0] - s.vertices[0][0], s.vertices[1][1] - s.vertices[0][1]);
    const facing = (s: Surface, B: Space) => B.surfaces.filter((t) => t.kind === 'wall' && t.boundary === 'interior' && t.adjacentSpaceId === s.spaceId && lone(t) && Math.abs(t.edge!.z0 - s.edge!.z0) < 1e-3);
    const best = (s: Surface, l: Surface[]) => {
      let b: Surface | undefined, bd = Infinity; const L = len(s), m = mid(s);
      for (const t of l) { const Lt = len(t), d = G.dist(m, mid(t)); if (Math.abs(Lt - L) > 2 * S.maxWall + 0.1 && Math.max(Lt, L) > 1.6 * Math.min(Lt, L)) continue; if (d <= S.maxWall + 0.5 * Math.max(L, Lt) && d < bd) { bd = d; b = t; } }
      return b;
    };
    for (const A of spaces) for (const s of A.surfaces) {
      if (s.kind !== 'wall' || s.boundary !== 'interior' || !s.adjacentSpaceId || !s.edge || !lone(s)) continue;
      const B = byId.get(s.adjacentSpaceId); if (!B) continue;
      const t = best(s, facing(s, B)); if (!t || best(t, facing(t, A)) !== s) continue;
      const id = 'P' + hashLong([s.id, t.id].sort().join('|'));
      for (const x of [s, t]) { pid.get(x.physicalId)?.delete(x.spaceId); x.physicalId = id; }
      pid.set(id, new Set([A.id, B.id]));
    }
  }

  // ---------- walls: reciprocity ----------
  // pieces that did not pair by their edges (neighbour faces not parallel, matched by proximity) are paired here: for each
  // pair of spaces, the unpaired pieces facing each other at the same level, by the largest overlap along the wall
  {
    const byId = new Map(spaces.map((s) => [s.id, s] as const));
    const key = (w: Surface) => w.physicalId + '|' + w.spaceId;
    const twinOf = new Set<string>();
    for (const A of spaces) for (const w of A.surfaces) if (w.kind === 'wall' && w.boundary === 'interior' && w.adjacentSpaceId) {
      const B = byId.get(w.adjacentSpaceId); if (B?.surfaces.some((x) => x.physicalId === w.physicalId && x.adjacentSpaceId === A.id)) twinOf.add(key(w));
    }
    const span = (w: Surface, o: P2, u: P2) => { const ts = w.vertices.map((v) => G.dot(G.sub([v[0], v[1]], o), u)); return [Math.min(...ts), Math.max(...ts)]; };
    for (const A of spaces) {
      const loose = A.surfaces.filter((w) => w.kind === 'wall' && w.boundary === 'interior' && w.adjacentSpaceId && !twinOf.has(key(w)) && w.adjacentSpaceId > A.id);
      for (const w of loose) {
        const B = byId.get(w.adjacentSpaceId!)!, z0 = w.edge?.z0 ?? 0;
        const v = w.vertices, o: P2 = [v[0][0], v[0][1]], d: P2 = [v[1][0] - v[0][0], v[1][1] - v[0][1]], L = Math.hypot(d[0], d[1]); if (L < 1e-6) continue;
        const u: P2 = [d[0] / L, d[1] / L], [a0, a1] = span(w, o, u);
        let best: Surface | undefined, bo = 0.01;
        for (const x of B.surfaces) {
          if (x.kind !== 'wall' || x.boundary !== 'interior' || x.adjacentSpaceId !== A.id || twinOf.has(key(x)) || Math.abs((x.edge?.z0 ?? 0) - z0) > 1e-3) continue;
          const [b0, b1] = span(x, o, u), ov = Math.min(a1, b1) - Math.max(a0, b0); if (ov > bo) { bo = ov; best = x; }
        }
        if (!best) continue;
        best.physicalId = w.physicalId; twinOf.add(key(w)); twinOf.add(key(best));
      }
    }
  }

  // ---------- floors and ceilings ----------
  const lowest = Math.min(...floors.map((f) => f.elevation));
  const elevatedStart = (c.floors[0]?.order ?? 0) > 1 && !ans.below && !floors[0]?.belowGrade;
  const topFloor = floors[floors.length - 1];
  const tagB = ans.below ? 'stated' : 'assumed', tagA = ans.above ? 'stated' : 'assumed', belowV = ans.below ?? 'ground', aboveV = ans.above ?? 'exterior';
  const belowB = (): { boundary: Boundary; note: string } => belowV === 'unconditioned' ? { boundary: 'unconditioned-external', note: `unconditioned space below (${tagB})` } : belowV === 'exterior' ? { boundary: 'exterior', note: `exposed floor (${tagB})` } : belowV === 'adiabatic' ? { boundary: 'adiabatic', note: `conditioned below (${tagB})` } : { boundary: 'ground', note: `ground contact (${tagB})` };
  const aboveB = (): { boundary: Boundary; note: string } => aboveV === 'unconditioned' ? { boundary: 'unconditioned-external', note: `unconditioned space above (${tagA})` } : aboveV === 'adiabatic' ? { boundary: 'adiabatic', note: `conditioned above (${tagA})` } : { boundary: 'exterior', note: `roof (${tagA})` };
  // Only an aligned, populated neighbouring plan supports an inferred setback or overhang.
  const uncertain = new Set(c.findings.filter(f => f.code === 'plans-not-aligned').map(f => f.floorKeys?.[0]));
  const covered = floors.map((f, i) => {
    const next = floors[i + 1];
    return !!next && !f.missingAbove && !uncertain.has(f.id) && byFloor.has(f.id) && byFloor.has(next.id)
      && Math.abs(f.elevation + f.floorToFloor - next.elevation) <= 0.05;
  });
  const skipped = floors.filter(f => f.missingAbove || uncertain.has(f.id));
  const crossesGap = (lower: Space, upper: Space) => skipped.some(f =>
    floorOf.get(lower.floorId)!.index <= f.index && f.index < floorOf.get(upper.floorId)!.index);
  const provisional = { boundary: 'unconditioned-external' as const, note: 'incomplete floor coverage, unconditioned (assumed)' };
  for (const A of spaces) {
    const fl = floorOf.get(A.floorId)!;
    const neighbours = nearOf.get(A)!;
    const below = neighbours.filter(B => !crossesGap(B, A) && B.top.kind === 'flat' && Math.abs(B.top.z - A.z0) <= 0.05);
    let k = 0;
    for (const pc of horizontalPieces(A, below)) {
      const b = pc.adj ? { boundary: 'interior' as const, note: '' }
        : elevatedStart && fl.index === 0 ? provisional
        : Math.abs(A.z0 - lowest) <= 0.05 ? (fl.belowGrade && !ans.below ? { boundary: 'ground' as const, note: 'below grade (stated)' } : belowB())
        : !covered[fl.index - 1] || Math.abs(A.z0 - fl.elevation) > 0.05 ? provisional
        : fl.belowGrade ? { boundary: 'ground' as const, note: 'below grade (stated)' }
        : envClass(pc.probe, A.z0 - 0.06) === 'outside' ? { boundary: 'exterior' as const, note: 'exposed floor overhang (assumed)' }
        : gapBoundary();
      for (const ring of pc.rings) A.surfaces.push(hSurf(A, 'floor', ring, A.z0, b.boundary, pc.adj, b.note, k++));
    }
    if (A.top.kind === 'flat') {
      const zt = A.top.z;
      const above = neighbours.filter(B => !crossesGap(A, B) && Math.abs(B.z0 - zt) <= 0.05);
      let kk = 0;
      for (const pc of horizontalPieces(A, above)) {
        const b = pc.adj ? { boundary: 'interior' as const, note: '' }
          : fl === topFloor || zt >= topFloor.elevation + topFloor.floorToFloor - 0.05 ? aboveB()
          : !covered[fl.index] || Math.abs(zt - floors[fl.index + 1].elevation) > 0.05 ? provisional
          : envClass(pc.probe, zt + 0.06) === 'outside' ? { boundary: 'exterior' as const, note: 'roof below an upper floor setback (assumed)' }
          : gapBoundary();
        for (const ring of pc.rings) A.surfaces.push(hSurf(A, b.boundary === 'exterior' ? 'roof' : 'ceiling', ring, zt, b.boundary, pc.adj, b.note, kk++));
      }
    } else {
      const zlo = zminTop(A), zhi = zmax(A);
      const clash = spaces.filter((B) => B !== A && B.z0 > zlo - 0.05 && B.z0 < zhi + 0.05 && G.mpArea(G.mpIntersect(G.mpFromRings(A.rings), G.mpFromRings(B.rings))) > 0.05);
      if (clash.length) A.findings.push(F({ severity: 'error', code: 'sloped-under-space', message: `Room ${A.number} has a sloped top with a space above it (${clash.map((b) => b.number).join(', ')}). Only a single planar top per space is supported.`, spaceIds: [A.id] }).id);
      const b = fl === topFloor || covered[fl.index] ? aboveB() : provisional;
      let kk = 0;
      for (const ring of splitHoles(A.rings)) {
        const V = ring.map((p) => [p[0], p[1], G.topZ(A.top, p)] as P3);
        const nrm = G.newellNormal(V);
        const tid = `${A.id}-T${kk++}`;
        A.surfaces.push({ id: tid, physicalId: tid, spaceId: A.id, kind: b.boundary === 'exterior' ? 'roof' : 'ceiling', boundary: b.boundary, azimuth: r3(trueAz([nrm[0], nrm[1]])), tilt: r3((Math.acos(Math.max(-1, Math.min(1, nrm[2]))) * 180) / Math.PI), vertices: V, grossArea: G.polyArea3(V), openings: [], netArea: G.polyArea3(V), note: b.note });
      }
    }
  }
  // twins on both sides of horizontal interior surfaces share the physical id (same overlap polygon)
  // (set in hSurf via the sorted pair key)

  // ---------- outdoor spaces ----------
  // a balcony, terrace, courtyard or yard drawn as a room is outdoor air for the rooms around it: a wall facing it is an
  // external wall, a floor over it an exposed floor, a ceiling under it a roof (each named in its note); its own surfaces
  // towards the building are external too
  {
    const outdoor = new Set(spaces.filter((s) => s.category === 'outdoor').map((s) => s.id));
    const nameOf = new Map(spaces.map((s) => [s.id, (s.number + ' ' + s.name).trim()] as const));
    if (outdoor.size) for (const A of spaces) for (const f of A.surfaces) {
      if (f.boundary !== 'interior' || !f.adjacentSpaceId || !(outdoor.has(f.adjacentSpaceId) || outdoor.has(A.id))) continue;
      const other = nameOf.get(f.adjacentSpaceId);
      f.note = outdoor.has(A.id) ? `outdoor space: faces ${other}` : `faces outdoor space ${other}`;
      f.boundary = 'exterior'; f.adjacentSpaceId = undefined; f.physicalId = f.id;
      if (f.kind === 'ceiling') f.kind = 'roof';
    }
  }

  // ---------- openings ----------
  const oh = { window: ans.openings?.windowHeight ?? S.windowHeight, sill: ans.openings?.windowSill ?? S.windowSill, door: ans.openings?.doorHeight ?? S.doorHeight };
  let usedDefaultW = false, usedDefaultD = false, unplaced = 0;
  for (const original of c.openings) {
    const override=ans.openingTypes?.[roomKey(original)];
    const o=override && Object.hasOwn(OPENING_LABEL,override) && override!==original.type ?
      {...original,type:override,ref:{...original.ref,note:'Engineer reclassified from '+original.type}}:original;
    const fl = floorOf.get(o.floorKey); if (!fl) continue;
    const z0 = fl.elevation + (o.sill ?? (o.type === 'window' ? oh.sill : 0));
    const height = o.height ?? (o.type === 'window' ? oh.window : oh.door);
    if (o.height === undefined) { if (o.type === 'window') usedDefaultW = true; else usedDefaultD = true; }
    type Cand = { s: Surface; e: Edge; d: number; score: number; tc: number; A: Space };
    let best: Cand | null = null;
    const cands: Cand[] = [];
    for (const A of spaces) {
      if (A.floorId !== fl.id) continue;
      for (const s of A.surfaces) {
        if (s.kind !== 'wall' || !s.edge || z0 < s.edge.z0 - 1e-6 || z0 >= s.edge.z1 - 1e-6) continue;
        const e = edges.get(A.id)!.find((x) => x.ring === s.edge!.ring && x.i === s.edge!.index)!;
        if (o.dir && Math.abs(G.dot(o.dir, e.u)) < Math.cos((10 * Math.PI) / 180)) continue;
        const d = G.dot(G.sub(o.at, e.a), e.n), tc = G.dot(G.sub(o.at, e.a), e.u);
        if (d < -0.05 || d > S.maxWall + 0.05) continue;
        const score = Math.abs(d) - (o.type === 'window' && s.boundary === 'exterior' ? 0.3 : 0);
        const k: Cand = { s, e, d, score, tc, A };
        if (o.dir && tc + o.width / 2 > s.edge.t0 + 0.02 && tc - o.width / 2 < s.edge.t1 - 0.02) cands.push(k);
        if (tc < s.edge.t0 - 0.05 || tc > s.edge.t1 + 0.05) continue;
        if (!best || score < best.score) best = k;
      }
    }
    if (!best) { unplaced++; F({ severity: 'warning', code: 'opening-unplaced', message: `${OPENING_LABEL[o.type]} ${o.ref.entity}${o.ref.note ? ' (' + o.ref.note + ')' : ''} is not on a room wall of ${fl.name}; it was not used.`, source: o.ref }); continue; }
    // pieces along the opening axis (s from -w/2 to w/2): the whole opening on one wall, or, where it runs past the
    // end of that wall on the same face line (a zone boundary without a wall, a corner vertex), divided between the walls
    const ax: P2 = o.dir ? (G.dot(o.dir, best.e.u) < 0 ? [-o.dir[0], -o.dir[1]] : o.dir) : best.e.u, hw = o.width / 2;
    const span = (k: Cand): [number, number] => { const sg = G.dot(k.e.u, ax) < 0 ? -1 : 1, x = [(k.s.edge!.t0 - k.tc) * sg, (k.s.edge!.t1 - k.tc) * sg]; return [Math.max(-hw, Math.min(...x)), Math.min(hw, Math.max(...x))]; };
    const pieces: { k: Cand; s0: number; s1: number }[] = [];
    const [b0, b1] = span(best);
    if (!o.dir || (b0 <= -hw + 0.02 && b1 >= hw - 0.02)) pieces.push({ k: best, s0: -hw, s1: hw });
    else {
      pieces.push({ k: best, s0: b0, s1: b1 });
      const B0 = best;
      const same = cands.filter((k) => k.s !== B0.s && k.s.physicalId !== B0.s.physicalId && G.dot(k.e.n, B0.e.n) > 0.98 && Math.abs(k.d - B0.d) <= 0.05);
      for (const side of [-1, 1]) {
        let edgeS = side < 0 ? b0 : b1;
        for (let guard = 0; guard < 6 && (side < 0 ? edgeS > -hw + 0.02 : edgeS < hw - 0.02); guard++) {
          let nx: { k: Cand; s0: number; s1: number } | null = null;
          for (const k of same) {
            const [x0, x1] = span(k);
            if (side < 0 && x0 < edgeS - 0.02 && x1 >= edgeS - 0.03) { const q = { k, s0: x0, s1: edgeS }; if (!nx || q.s0 < nx.s0) nx = q; }
            if (side > 0 && x1 > edgeS + 0.02 && x0 <= edgeS + 0.03) { const q = { k, s0: edgeS, s1: x1 }; if (!nx || q.s1 > nx.s1) nx = q; }
          }
          if (!nx) break;
          pieces.push(nx); edgeS = side < 0 ? nx.s0 : nx.s1;
        }
      }
      if (pieces.length === 1) pieces[0] = { k: best, s0: -hw, s1: hw };  // nothing beyond: keep it whole (reported as extending past its wall)
    }
    const baseId = 'O' + hashId(o.ref.file + '|' + o.ref.entity);
    pieces.sort((p, q) => p.s0 - q.s0).forEach((pc, n) => {
      const { s, e } = pc.k, w = pc.s1 - pc.s0, mid = G.add(o.at, G.mul(ax, (pc.s0 + pc.s1) / 2));
      const op: Opening = { id: baseId + (pieces.length > 1 ? '-' + (n + 1) : ''), type: o.type, width: w, height, sill: z0 - fl.elevation, area: w * height, t0: G.dot(G.sub(mid, e.a), e.u) - w / 2, source: o.ref, heightSource: o.height !== undefined ? 'drawing' : (o.type === 'window' ? ans.openings?.windowHeight : ans.openings?.doorHeight) !== undefined ? 'user' : 'default' };
      // an opening cannot extend past the wall that hosts it: the overhang (a drawing or detection artefact) is clipped
      // to the wall's length and top, and reported with both sizes so the engineer can correct the source
      // one precision policy (precision.ts): drift up to 1 µm is snapped into the host silently; more is clipped and reported
      const se = s.edge!, fit = fitToHost(op.t0, op.width, z0, op.height, se), a0 = fit.t0, a1 = fit.t0 + fit.width, top = fit.z0 + fit.height;
      if (a1 - a0 < 0.05 || top - z0 < 0.05) { F({ severity: 'warning', code: 'opening-dropped', message: `${OPENING_LABEL[o.type]} ${o.ref.entity}: no usable part lies on its wall; not used. Check its position in the drawing.`, spaceIds: [s.spaceId], source: o.ref }); return; }
      if (fit.clipped) F({ severity: op.width - (a1 - a0) <= 0.05 && op.height - (top - z0) <= 0.05 ? 'info' : 'warning', code: 'opening-clipped', message: `${OPENING_LABEL[o.type]} ${o.ref.entity}: ${op.width.toFixed(2)} × ${op.height.toFixed(2)} m reduced to ${(a1 - a0).toFixed(2)} × ${(top - z0).toFixed(2)} m to fit its wall (${(se.t1 - se.t0).toFixed(2)} m long, top ${(se.z1 - fl.elevation).toFixed(2)} m). Check the drawing.`, spaceIds: [s.spaceId], source: o.ref });
      op.t0 = a0; op.width = a1 - a0; op.sill = fit.z0 - fl.elevation; op.height = top - fit.z0; op.area = op.width * op.height;
      s.openings.push(op);
      // the other side of a partition gets the same opening
      if (s.boundary === 'interior' && s.adjacentSpaceId) {
        const B = spaces.find((x) => x.id === s.adjacentSpaceId)!;
        const twin = B.surfaces.find((x) => x.physicalId === s.physicalId && x.kind === 'wall');
        if (twin && twin.edge) {
          const eb = edges.get(B.id)!.find((x) => x.ring === twin.edge!.ring && x.i === twin.edge!.index)!;
          const tmid = G.add(e.a, G.mul(e.u, op.t0 + op.width / 2));
          // one opening through one wall: where the other face is shorter (wall ends at angled junctions) the opening is
          // reduced to the part both faces share, identically on both sides, and reported
          const t0 = G.dot(G.sub(tmid, eb.a), eb.u) - op.width / 2, tf = fitToHost(t0, op.width, fl.elevation + op.sill, op.height, twin.edge), b0 = tf.t0, b1 = tf.t0 + tf.width, btop = tf.height;
          if (b1 - b0 < 0.05 || btop < 0.05) { s.openings.splice(s.openings.indexOf(op), 1); F({ severity: 'warning', code: 'opening-dropped', message: `${OPENING_LABEL[o.type]} ${o.ref.entity}: no usable part lies on both faces of its wall; not used. Check its position in the drawing.`, spaceIds: [s.spaceId, B.id], source: o.ref }); return; }
          // both faces carry one opening of one size: drift is snapped on both, a genuine difference is clipped and reported
          { const h = [b0, b1].map((t) => G.dot(G.sub(G.add(eb.a, G.mul(eb.u, t)), e.a), e.u));
            if (tf.clipped) F({ severity: op.width - (b1 - b0) <= 0.05 && op.height - btop <= 0.05 ? 'info' : 'warning', code: 'opening-clipped', message: `${OPENING_LABEL[o.type]} ${o.ref.entity}: ${op.width.toFixed(2)} × ${op.height.toFixed(2)} m reduced to ${(b1 - b0).toFixed(2)} × ${btop.toFixed(2)} m, the part shared by both faces of its wall. Check the drawing.`, spaceIds: [s.spaceId, B.id], source: o.ref });
            const lo = Math.max(Math.min(...h), op.t0), hi = Math.min(Math.max(...h), op.t0 + op.width);
            op.t0 = lo; op.width = Math.min(hi - lo, b1 - b0); op.height = btop; op.area = op.width * op.height;
          }
          // the twin is the same opening seen from the other face: its interval is the host's mapped across, kept inside its face
          const twinT = (t: number) => G.dot(G.sub(G.add(e.a, G.mul(e.u, t)), eb.a), eb.u);
          const tw0 = Math.min(Math.max(Math.min(twinT(op.t0), twinT(op.t0 + op.width)), twin.edge.t0), twin.edge.t1 - op.width);
          twin.openings.push({ ...op, t0: tw0 });
        }
      }
    });
    const rooms = [...new Set(pieces.map((pc) => pc.k.A))];
    if (rooms.length > 1) F({ severity: 'info', code: 'opening-shared', message: `${OPENING_LABEL[o.type]} ${o.ref.entity} (${o.width.toFixed(2)} m) spans the boundary between ${rooms.map((A) => A.name || A.number).join(' and ')}; its area is divided between them (${pieces.map((pc) => (pc.s1 - pc.s0).toFixed(2)).join(' + ')} m).`, spaceIds: rooms.map((A) => A.id), source: o.ref, resolved: 'auto' });
  }
  if (unplaced) void unplaced;
  // a void over the space it opens into: the slab drawn between them is not there. The model keeps the agreed method
  // (an interior floor/ceiling between the two spaces) and says so, with the area, so the engineer can join them as one
  // multi-storey space in the load calculation or confirm the slab.
  for (const V of spaces) {
    if (V.category !== 'void') continue;
    for (const s of V.surfaces) {
      if (s.kind !== 'floor' || s.boundary !== 'interior' || !s.adjacentSpaceId) continue;
      const B = spaces.find((x) => x.id === s.adjacentSpaceId); if (!B) continue;
      const nm = (x: Space) => [x.number, x.name].filter(Boolean).join(' ') || x.id;
      V.findings.push(F({ severity: s.grossArea < 1 ? 'info' : 'warning', code: 'void-slab', message: `Void ${nm(V)} lies over ${nm(B)}: the ${s.grossArea.toFixed(1)} m² between them is modelled as an interior slab, not as an opening. Treat them as one multi-storey space in the load calculation, or confirm the slab.`, spaceIds: [V.id, B.id] }).id);
    }
  }
  // openings on one wall may not overlap (a duplicate or a door drawn over a window): the overlap is removed from the
  // opening whose id sorts later, keeping its larger remaining part; ordering by id gives both sides of a partition
  // the same result. Reported, never silent.
  for (const A of spaces) for (const s of A.surfaces) {
    if (s.openings.length < 2) continue;
    const kept: Opening[] = [];
    for (const o of [...s.openings].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      let lo = o.t0, hi = o.t0 + o.width;
      for (const k of kept) {
        const vOver = Math.min(o.sill + o.height, k.sill + k.height) - Math.max(o.sill, k.sill);
        const k0 = k.t0, k1 = k.t0 + k.width;
        if (vOver <= 0.001 || k1 <= lo + 0.001 || k0 >= hi - 0.001) continue;
        const left = k0 - lo, right = hi - k1;
        if (left <= 0.05 && right <= 0.05) { lo = hi; break; }
        if (left >= right) hi = Math.min(hi, k0); else lo = Math.max(lo, k1);
      }
      // the same opening found twice (each leaf of a wall drawn as several leaves, or drawn twice): same type and width,
      // wholly covered. Reported as information; a different opening lying on another stays a warning
      if (hi - lo < 0.05) { const twin = kept.find((k) => k.type === o.type && Math.abs(k.width - o.width) <= 0.1 && k.t0 <= o.t0 + 0.1 && k.t0 + k.width >= o.t0 + o.width - 0.1);
        F({ severity: twin ? 'info' : 'warning', code: 'opening-overlap', message: twin ? `${OPENING_LABEL[o.type]} ${o.source.entity} is the same opening as ${twin.source.entity} (found twice, for example in two leaves of the wall); used once.` : `${OPENING_LABEL[o.type]} ${o.source.entity} lies on another opening of the same wall; not used twice.`, spaceIds: [s.spaceId], source: o.source }); continue; }
      if (lo > o.t0 + 1e-6 || hi < o.t0 + o.width - 1e-6) {
        F({ severity: 'warning', code: 'opening-overlap', message: `${OPENING_LABEL[o.type]} ${o.source.entity} overlapped another opening on the same wall; its width was reduced from ${o.width.toFixed(2)} to ${(hi - lo).toFixed(2)} m.`, spaceIds: [s.spaceId], source: o.source });
        o.t0 = lo; o.width = hi - lo; o.area = o.width * o.height;
      }
      kept.push(o);
    }
    s.openings = kept;
  }
  // virtual divisions: an interior wall surface lying on an inferred division of either room it separates is not a wall.
  // It keeps its place in the shell (both rooms stay closed, the shared interface keeps one id) as an air boundary: no
  // opaque area, no construction, no resistance (gbXML surfaceType "Air"); a door or window placed on it is superseded.
  {
    const onLine = (p: P2, v: { a: P2; b: P2 }) => { const d = G.sub(v.b, v.a), L = G.len(d); if (L < 1e-9) return { off: Infinity, t: 0 }; const u = G.mul(d, 1 / L); const w = G.sub(p, v.a); return { off: Math.abs(w[0] * u[1] - w[1] * u[0]), t: G.dot(w, u) / L }; };
    for (const A of spaces) for (const s of A.surfaces) {
      if (s.kind !== 'wall' || s.boundary !== 'interior' || !s.edge || !s.adjacentSpaceId) continue;
      const vs = [...(virtualOf.get(A.id) || []), ...(virtualOf.get(s.adjacentSpaceId) || [])]; if (!vs.length) continue;
      const e = edges.get(A.id)!.find((x) => x.ring === s.edge!.ring && x.i === s.edge!.index)!;
      const p0 = G.add(e.a, G.mul(e.u, s.edge.t0)), p1 = G.add(e.a, G.mul(e.u, s.edge.t1)), len = s.edge.t1 - s.edge.t0;
      const v = vs.find((x) => { const q0 = onLine(p0, x), q1 = onLine(p1, x); if (q0.off > 0.01 || q1.off > 0.01) return false; const lo = Math.max(0, Math.min(q0.t, q1.t)), hi = Math.min(1, Math.max(q0.t, q1.t)); return (hi - lo) * G.dist(x.a, x.b) >= 0.9 * len; });
      if (!v) continue;
      s.origin = 'virtual-division'; s.evidence = { id: v.id, origin: v.origin, sourceRefs: v.sourceRefs, confidence: v.confidence, inferred: v.inferred };
      s.note = (s.note ? s.note + '; ' : '') + 'virtual division (no wall drawn): air boundary';
      if (s.openings.length) F({ severity: 'info', code: 'virtual-division-opening', message: `${s.openings.length} opening(s) on a virtual division of ${A.number || A.name} are superseded: the whole interval is open.`, spaceIds: [A.id] });
      s.openings = [];
    }
  }
  for (const A of spaces) for (const s of A.surfaces) {
    const tot = s.openings.reduce((q, o) => q + o.area, 0);
    // after clipping and overlap removal: openings filling more than the wall's gross area remain a real contradiction
    if (tot > s.grossArea + 1e-6) F({ severity: 'error', code: 'opening-area', message: `Openings (${tot.toFixed(2)} m²) exceed their wall (${s.grossArea.toFixed(2)} m²).`, spaceIds: [s.spaceId], source: s.openings[0].source });
    s.netArea = s.origin === 'virtual-division' ? 0 : Math.max(0, s.grossArea - tot);   // an air boundary has no opaque area
  }
  // opening heads against the room: above the clear ceiling or the floor-to-floor contradicts the heights (kept, flagged)
  let headConf = 0;
  for (const A of spaces) {
    const topH = (A.top.kind === 'flat' ? A.top.z : zminTop(A)) - A.z0, fl = floorOf.get(A.floorId)!;
    for (const s of A.surfaces) for (const o of s.openings) {
      const head = o.sill + o.height - (A.z0 - fl.elevation);
      if (head > topH + 0.005) o.conflict = `head ${head.toFixed(2)} m above the floor-to-floor height ${topH.toFixed(2)} m`;
      else if (head > A.clearHeight + 0.005) o.conflict = `head ${head.toFixed(2)} m above the clear height ${A.clearHeight.toFixed(2)} m`;
      if (o.conflict) headConf++;
    }
  }
  if (headConf) F({ severity: 'warning', code: 'opening-height-conflict', message: `${headConf} opening${headConf > 1 ? 's' : ''} reach above the room's clear height or floor-to-floor (marked Conflict in the schedule).` });
  if (usedDefaultW) assumptions.push({ id: 'A-win', text: `Window height ${oh.window} m and sill ${oh.sill} m where the drawing gives none`, source: ans.openings?.windowHeight !== undefined ? 'user' : 'default' });
  if (usedDefaultD) assumptions.push({ id: 'A-door', text: `Door and open passage height ${oh.door} m where the drawing gives none`, source: ans.openings?.doorHeight !== undefined ? 'user' : 'default' });

  // ---------- consistency findings ----------
  for (const A of spaces) {
    const gaps = A.surfaces.filter(s => s.note === provisional.note);
    if (gaps.length) A.findings.push(F({ severity: 'warning', code: 'floor-coverage', spaceIds: [A.id], surfaceIds: gaps.map(s => s.id),
      message: `Room ${A.number} has incomplete floor coverage. Check adjacent plans, alignment and levels before assigning exposure.` }).id);
    const un = A.surfaces.filter((s) => s.boundary === 'unresolved');
    if (un.length) A.findings.push(F({ severity: 'warning', code: 'unresolved-boundary', message: `Room ${A.number}: ${un.length} surface${un.length > 1 ? 's' : ''} (${un.reduce((q, s) => q + s.grossArea, 0).toFixed(1)} m²) with an unknown thermal boundary.`, spaceIds: [A.id] }).id);
    // closure: floor and top plan areas equal the room area
    const fa = A.surfaces.filter((s) => s.kind === 'floor').reduce((q, s) => q + s.grossArea, 0);
    const ta = A.surfaces.filter(s => s.kind === 'roof' || s.kind === 'ceiling').reduce((q, s) => q + Math.abs(G.signedArea(s.vertices.map(([x,y]): P2 => [x,y]))), 0);
    if (Math.abs(ta - A.floorArea) > Math.max(0.01, 0.001 * A.floorArea)) A.findings.push(F({ severity: 'warning', code: 'closure', message: `Room ${A.number}: projected top area ${ta.toFixed(2)} m² vs room area ${A.floorArea.toFixed(2)} m².`, spaceIds: [A.id] }).id);
    if (Math.abs(fa - A.floorArea) > Math.max(0.01, 0.001 * A.floorArea)) A.findings.push(F({ severity: 'warning', code: 'closure', message: `Room ${A.number}: floor surfaces ${fa.toFixed(2)} m² vs room area ${A.floorArea.toFixed(2)} m².`, spaceIds: [A.id] }).id);
    if (categoryById(A.category).shaft && isConditioned(A.conditioning)) A.findings.push(F({ severity: 'warning', code: 'shaft-conditioned', message: `Room ${A.number} (${A.name || 'shaft'}) is a shaft marked as conditioned.`, spaceIds: [A.id] }).id);
  }
  // reciprocity of interior partitions: both sides exist and their areas agree
  const phys = new Map<string, Surface[]>();
  for (const A of spaces) for (const s of A.surfaces) if (s.boundary === 'interior') phys.set(s.physicalId, [...(phys.get(s.physicalId) || []), s]);
  // rooms found from wall linework sit on the two faces of a wall, so the faces of a partition differ in length by the
  // wall thickness at its ends: expected, reported as information only when every mismatch is between such rooms
  let mism = 0, mismDrawn = 0;
  const detected = (x: Surface) => spaces.find((A) => A.id === x.spaceId)?.source.layer === '(detected)';
  for (const [, l] of phys) {
    let bad = false;
    if (l.length !== 2) bad = true;
    else { const [a, b] = l; bad = Math.abs(a.grossArea - b.grossArea) > Math.max(0.02, 0.02 * a.grossArea); }
    if (bad && l[0].kind !== 'wall') {
      F({ severity: 'warning', code: 'slab-reciprocity', message: 'Check paired slab geometry and elevations.', spaceIds: l.map(s => s.spaceId), surfaceIds: l.map(s => s.id) });
      continue;
    }
    if (bad) { mism++; if (!l.every(detected)) mismDrawn++; }
  }
  if (mism) F({ severity: mismDrawn ? 'warning' : 'info', ...(mismDrawn ? {} : { resolved: 'auto' as const }), code: 'reciprocity', message: `${mism} interior surfaces have no matching surface of the same size on the adjacent room's side (offset partition ends). Building totals use one side.` });
  assumptions.push({ id: 'A-north', text: `True north ${north.toFixed(1)}° clockwise from plan up`, source: ans.north !== undefined ? 'user' : c.north ? 'drawing' : 'default' });
  if (voidAreas.length) {
    const tot = voidAreas.reduce((q, v) => q + Math.abs(G.signedArea(v.ring)), 0);
    F({ severity: ans.gaps ? 'info' : 'warning', code: 'unidentified-areas', message: `${voidAreas.length} enclosed area${voidAreas.length > 1 ? 's' : ''} not drawn as rooms (${tot.toFixed(1)} m²): treated as ${gapsV} (${tagG}).`, resolved: ans.gaps ? 'user' : undefined });
  }
  assumptions.push({ id: 'A-conv', text: 'Room areas and wall lengths are measured at the room-side (internal) face of walls. Analytical spaces run from floor level to the floor above (plenum included); air volume uses the clear ceiling height.', source: 'default' });
  assumptions.push({ id: 'A-tol', text: `Tolerances: vertex join ${S.snapTol * 1000} mm, partition thickness ≤ ${S.maxWall} m, parallel ±${S.angleTolDeg}°, curve chords ≤ ${S.arcTol * 1000} mm deviation.`, source: 'default' });

  // findings about one detected room or one opening are shown against that room and that surface in the schedule
  const spaceByKey = new Map(spaces.map((s) => [s.source.file + '|' + s.source.entity, s]));
  const surfByOpening = new Map<string, Surface>();
  for (const s of spaces) for (const sf of s.surfaces) for (const o of sf.openings) surfByOpening.set(o.source.file + '|' + o.source.entity, sf);
  for (const f of findings) {
    const sp = f.roomRef ? spaceByKey.get((f.source?.file || '') + '|' + f.roomRef) : undefined;
    if (sp) { f.spaceIds = [sp.id]; if (!sp.findings.includes(f.id)) sp.findings.push(f.id); }
    const sf = f.source ? surfByOpening.get(f.source.file + '|' + f.source.entity) : undefined;
    if (sf) {
      f.surfaceIds = [sf.id]; f.spaceIds = [...new Set([...(f.spaceIds || []), sf.spaceId])];
      const owner = spaces.find((x) => x.id === sf.spaceId);
      if (owner && !owner.findings.includes(f.id)) owner.findings.push(f.id);
    }
  }

  // independent coverage (brief section 6): the footprint drawn by the walls, against the rooms of the model
  const coverage: NonNullable<Project['coverage']> = {};
  for (const f of floors) {
    const arch = c.arch?.find((a) => a.floorKey === f.id); if (!arch) continue;
    const mine = spaces.filter((s) => s.floorId === f.id);
    let cv: ReturnType<typeof floorCoverage> = null;
    try { cv = floorCoverage(arch, mine.map((s) => ({ id: s.id, rings: s.rings }))); } catch { cv = null; }
    if (!cv) continue;
    coverage[f.id] = { footprint: cv.footprintArea, rooms: cv.roomArea, walls: cv.wallArea, exclusions: cv.exclusionArea, unexplained: cv.uncoveredArea, unexplainedPct: cv.uncoveredPct,
      pieces: cv.pieces.map((p) => ({ kind: p.kind, area: p.area, at: p.at, labels: p.labels.map((l) => l.text), why: p.why, ...(p.kind === 'uncovered' ? { rings: p.rings } : {}) })), outside: cv.outside, duplicates: cv.duplicates };
    const un = cv.pieces.filter((p) => p.kind === 'uncovered');
    if (un.length) F({ severity: 'warning', code: 'unexplained-area', floorKeys: [f.id],
      message: `${f.name}: ${cv.uncoveredArea.toFixed(1)} m² (${cv.uncoveredPct.toFixed(1)}% of the ${cv.footprintArea.toFixed(0)} m² enclosed by the walls) is in no room: ${un.length} area${un.length > 1 ? 's' : ''}, largest ${un[0].area.toFixed(1)} m² (${un[0].why}). A room may be missing; check the plan.` });
    const num = (id: string) => mine.find((s) => s.id === id)?.number || id;
    if (cv.duplicates.length) F({ severity: 'warning', code: 'duplicate-space', floorKeys: [f.id], spaceIds: [...new Set(cv.duplicates.flatMap((d) => [d.a, d.b]))],
      message: `${f.name}: rooms overlap (${cv.duplicates.slice(0, 4).map((d) => `${num(d.a)} and ${num(d.b)}, ${d.area.toFixed(1)} m²`).join('; ')}${cv.duplicates.length > 4 ? '; …' : ''}). Overlapping floor area would be counted twice.` });
    if (cv.outside.length) F({ severity: 'warning', code: 'space-outside-footprint', floorKeys: [f.id], spaceIds: cv.outside.map((o) => o.id),
      message: `${f.name}: ${cv.outside.length} room${cv.outside.length > 1 ? 's lie' : ' lies'} partly outside the walls of the building (${cv.outside.slice(0, 4).map((o) => `${num(o.id)} ${o.area.toFixed(1)} m²`).join(', ')}).` });
  }

  const project: Project = {
    schema: 'oel-building-model/1', id: 'P' + hashId(c.sources.map((s) => s.file + s.bytes).join('|')), name, createdAt: c.createdAt ?? new Date().toISOString(), units: 'm',
    north: { deg: north, source: ans.north !== undefined ? 'user' : c.north ? 'drawing' : 'unset', ref: c.north?.ref },
    building: { id: 'B01', name, floors, spaces, use, useSt: ans.buildingUse ? 'confirmed' : 'assumed' }, findings, assumptions, sources: c.sources, drawing: c.drawing, settings: S,
    basis: {
      north: ans.north !== undefined ? 'confirmed' : findings.some(f => f.code === 'north-conflict') ? 'conflict' : c.north ? 'extracted' : 'assumed',   // no evidence: plan up assumed (0°), editable
      below: ans.below ? 'confirmed' : elevatedStart ? 'missing' : 'assumed', above: ans.above ? 'confirmed' : 'assumed',
      gaps: voidAreas.length ? (ans.gaps ? 'confirmed' : 'assumed') : undefined,
      units: ans.unitsConfirmed ? 'confirmed' : c.findings.some((f) => f.code === 'units-inferred') ? 'assumed' : 'extracted',
      windowHeight: usedDefaultW ? (ans.openings?.windowHeight !== undefined ? 'confirmed' : 'assumed') : undefined,
      doorHeight: usedDefaultD ? (ans.openings?.doorHeight !== undefined ? 'confirmed' : 'assumed') : undefined,
    },
    architecture: c.arch, coverage: Object.keys(coverage).length ? coverage : undefined, corrections: ans.edits?.length ? { count: ed.applied, firstAt: ans.edits[0].t, lastAt: ans.edits[ans.edits.length - 1].t } : undefined,
  };
  return project;

  function hSurf(A: Space, kind: 'floor' | 'ceiling' | 'roof', ring: P2[], z: number, boundary: Boundary, adj: Space | undefined, note: string, k: number): Surface {
    const plan = kind === 'floor' ? [...ring].reverse() : ring;      // outward normal: floor down, ceiling/roof up
    // exact vertices: the surface polygon must carry the same area as the room (rounding to 1 mm changed areas of plans
    // drawn in inches by up to 0.05 %, which the gbXML read-back check correctly rejected)
    const V = plan.map((p) => [p[0], p[1], z] as P3);
    const area = Math.abs(G.signedArea(ring));
    const id = `${A.id}-${kind === 'floor' ? 'F' : 'C'}${k}`;
    const physicalId = adj && boundary === 'interior' ? 'H' + hashLong([A.id, adj.id].sort().join('|') + '|' + r3(kind === 'floor' ? z : adj.z0) + '|' + r3(G.centroid(ring)[0]) + ',' + r3(G.centroid(ring)[1])) : id;
    return { id, physicalId, spaceId: A.id, kind, boundary, adjacentSpaceId: adj?.id, azimuth: 0, tilt: kind === 'floor' ? 180 : 0, vertices: V, grossArea: area, openings: [], netArea: area, note };
  }
}

// Neighbour lists from a uniform grid over bounding boxes: for each item, the indices (ascending) of the other items whose
// boxes come within pad of its own. Used only to skip pairs that cannot pass the exact tests that follow, so results are
// the same as comparing every pair; it keeps large floors (thousands of rooms) from growing with the square of the count.
type BB = [number, number, number, number];
export function bboxOf(rings: P2[][]): BB {
  const b: BB = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings) for (const q of r) { if (q[0] < b[0]) b[0] = q[0]; if (q[1] < b[1]) b[1] = q[1]; if (q[0] > b[2]) b[2] = q[0]; if (q[1] > b[3]) b[3] = q[1]; }
  return b;
}
export function neighbourLists(boxes: BB[], pad: number): number[][] {
  const n = boxes.length, out: number[][] = boxes.map(() => []);
  if (n < 2) return out;
  let w = 0; for (const b of boxes) w += Math.max(b[2] - b[0], b[3] - b[1]);
  const cell = Math.max(w / n, pad, 1e-6) * 2;
  const grid = new Map<string, number[]>();
  const cellsOf = (b: BB, f: (k: string) => void) => {
    for (let x = Math.floor((b[0] - pad) / cell); x <= Math.floor((b[2] + pad) / cell); x++)
      for (let y = Math.floor((b[1] - pad) / cell); y <= Math.floor((b[3] + pad) / cell); y++) f(x + ',' + y);
  };
  boxes.forEach((b, i) => { if (Number.isFinite(b[0])) cellsOf(b, (k) => { const l = grid.get(k); l ? l.push(i) : grid.set(k, [i]); }); });
  boxes.forEach((b, i) => {
    if (!Number.isFinite(b[0])) return;
    const seen = new Set<number>();
    cellsOf(b, (k) => { for (const j of grid.get(k) || []) if (j !== i && !seen.has(j)) { seen.add(j); const c = boxes[j]; if (c[0] <= b[2] + pad && c[2] >= b[0] - pad && c[1] <= b[3] + pad && c[3] >= b[1] - pad) out[i].push(j); } });
    out[i].sort((a, c) => a - c);
  });
  return out;
}
function onRing(p: P2, r: P2[]): boolean {
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], ab = G.sub(b, a), L = G.len(ab);
    if (L < 1e-9) continue;
    const t = G.dot(G.sub(p, a), ab) / (L * L);
    if (t >= -1e-6 && t <= 1 + 1e-6 && Math.abs(G.cross(ab, G.sub(p, a))) / L < 1e-4) return true;
  }
  return false;
}
function dedupe3(v: P3[]): P3[] {
  const o: P3[] = [];
  for (const p of v) { const q = o[o.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-4) o.push(p); }
  if (o.length > 1) { const a = o[0], b = o[o.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= 1e-4) o.pop(); }
  // drop collinear points
  for (let i = 0; o.length > 3 && i < o.length; i++) {
    const a = o[(i - 1 + o.length) % o.length], b = o[i], c = o[(i + 1) % o.length];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const cr = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    if (cr < 1e-7) { o.splice(i, 1); i--; }
  }
  return o;
}

// polygons with holes → simple polygons (vertical cuts through each hole); exact area preserved
export function splitHoles(rings: P2[][]): P2[][] {
  // a hole thinner than a millimetre (a rounding sliver of a model's mesh) cannot be cut through: it is no hole
  const wide = (r: P2[]) => { const X = r.map((p) => p[0]), Y = r.map((p) => p[1]); return Math.max(...X) - Math.min(...X) > 1e-3 && Math.max(...Y) - Math.min(...Y) > 1e-3 && Math.abs(G.signedArea(r)) > 1e-6; };
  rings = [rings[0], ...rings.slice(1).filter(wide)];
  if (rings.length === 1) return [rings[0]];
  // the cut runs through the hole even where its centroid falls outside its own width
  const h = rings[1], hx = h.map((p) => p[0]), lo = Math.min(...hx), hi = Math.max(...hx), cx = G.centroid(h)[0], x = cx > lo + 2e-4 && cx < hi - 2e-4 ? cx : (lo + hi) / 2;
  const all = rings.flat(), y0 = Math.min(...all.map((p) => p[1])) - 1, y1 = Math.max(...all.map((p) => p[1])) + 1;
  const x0 = Math.min(...all.map((p) => p[0])) - 1, x1 = Math.max(...all.map((p) => p[0])) + 1;
  const L = G.mpIntersect(G.mpFromRings(rings), G.mpFromRings([[[x0, y0], [x, y0], [x, y1], [x0, y1]]]));
  const R = G.mpIntersect(G.mpFromRings(rings), G.mpFromRings([[[x, y0], [x1, y0], [x1, y1], [x, y1]]]));
  return [...G.mpRings(L), ...G.mpRings(R)].flatMap((rs) => splitHoles(rs));
}

// overlap pieces of A's plan with the given spaces (each piece: rings without holes), plus the uncovered remainder pieces
function horizontalPieces(A: Space, others: Space[]) {
  const out: { adj?: Space; rings: P2[][]; probe: P2 }[] = [];
  const mA = G.mpFromRings(A.rings);
  const covered: G.MP[] = [];
  for (const B of others) {
    const ov = G.mpIntersect(mA, G.mpFromRings(B.rings));
    if (!ov.length) continue;
    covered.push(ov);
    for (const rs of G.mpRings(ov)) out.push({ adj: B, rings: splitHoles(rs), probe: G.ringsCentroid(rs) });
  }
  // Even a narrow remainder can be an actual exposed ledge. Assigning it to a nearby
  // room produces an unpaired interior face with no corresponding overlap.
  for (const rs of G.mpRings(G.mpDiff(mA, G.mpUnion(covered)))) {
    if (G.ringsArea(rs) > 1e-8) out.push({ rings: splitHoles(rs), probe: interiorPoint(rs) });
  }
  return out;
}
// a point strictly inside a (possibly thin or concave) polygon: midpoint of the widest horizontal chord through the centroid height
function interiorPoint(rs: P2[][]): P2 {
  const c = G.ringsCentroid(rs);
  if (G.pointInRings(c, rs)) return c;
  const ys = rs[0].map((p) => p[1]).sort((a, b) => a - b);
  for (const y of [c[1], (ys[0] + ys[ys.length - 1]) / 2, ...ys.slice(0, -1).map((v, i) => (v + ys[i + 1]) / 2)]) {
    const xs: number[] = [];
    for (const r of rs) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); }
    xs.sort((a, b) => a - b);
    let best = -1, bx = 0;
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > best) { best = xs[i + 1] - xs[i]; bx = (xs[i] + xs[i + 1]) / 2; }
    if (best > 0) return [bx, y];
  }
  return c;
}

