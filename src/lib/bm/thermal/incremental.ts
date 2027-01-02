// Local recalculation of the thermal model after engineering edits or AI corrections (approved architecture: scalable,
// localised recalculation). The previous build is kept; an edit changes some spaces (outline, heights, category,
// conditioning); only those spaces and the spaces whose surfaces face them are rebuilt, from a local part of the
// building (them plus a halo wide enough that their own neighbours are complete), with the storeys and the per-storey
// envelope of the whole building passed in, so the part is built exactly as within the whole. Their surfaces replace
// the previous ones; every other space is kept as it was. Anything that can change the whole building (storey heights,
// project-wide answers, settings, a new import, a large edit) is a full build. Findings of the rebuilt spaces are
// replaced; building-wide findings are refreshed by the next full build (marked in the result).
import { buildingUse } from '../spacetypes';
import type { Project, Floor, Settings, Space } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import type { Coordinated } from '../coordinate';
import { buildProject, autoNumber, envelopeUnion, spaceIds, type Answers, type BuildCtx, type Strips } from '../build';
import { applyEdits } from '../arch/edit';
import { withOverrides } from '../interpret/resolve';
import * as G from '../geom';

export interface ThermalState {
  c: Coordinated; ans: Answers; settings: Settings; name: string; project: Project;
  floors: Floor[]; union: Map<string, G.MP>; strips: Strips; maxWall: number;
  sig: Map<string, string>;   // space id -> signature of everything that shapes its surfaces
}
export interface RebuildResult { state: ThermalState; full: boolean; reason?: string; changed: string[]; rebuilt: number; ms: number; staleFindings: boolean }

// highest point of a space's top over its outline (flat or one plane)
const topMax = (t: Space['top'] | undefined, ring: [number, number][]) => !t ? undefined : t.kind === 'flat' ? t.z : Math.max(...ring.map((q) => t.a + t.b * q[0] + t.c * q[1]));
const globalAns = (a: Answers) => JSON.stringify({ ...a, spaces: undefined, ai: undefined, edits: undefined, comments: undefined });

function signatures(c: Coordinated, ans: Answers, maxWall: number) {
  const ed = applyEdits(withOverrides(c, ans.overrides).rooms, ans.edits, maxWall);
  const sig = new Map<string, string>(), room = new Map<string, (typeof ed.rooms)[number]>(), sid = spaceIds(ed.rooms);
  for (const r of ed.rooms) { const id = sid.of(r); room.set(id, r);
    sig.set(id, JSON.stringify([r.floorKey, r.ring, r.holes || [], r.z0, r.top, r.clearHeight, r.suspendedCeiling, r.undersideHeight, r.conditioning, r.number, r.name, ans.spaces[id], ans.ai?.[id]])); }
  return { sig, room, rooms: ed.rooms, sid, ed };
}

export function buildFull(c: Coordinated, ans: Answers, settings: Settings = DEFAULT_SETTINGS, name = 'Building 01'): ThermalState {
  const ctx: BuildCtx = { out: {} };
  const project = buildProject(c, ans, settings, name, ctx);
  const maxWall = ctx.out!.maxWall!;
  return { c, ans, settings, name, project, floors: ctx.out!.floors!, union: ctx.out!.union!, strips: ctx.out!.strips!, maxWall, sig: signatures(c, ans, maxWall).sig };
}

export function rebuild(st: ThermalState, c: Coordinated, ans: Answers, settings: Settings = st.settings, maxShare = 0.25): RebuildResult {
  const t0 = Date.now();
  const full = (reason: string): RebuildResult => { const s = buildFull(c, ans, settings, st.name); return { state: s, full: true, reason, changed: [], rebuilt: s.project.building.spaces.length, ms: Date.now() - t0, staleFindings: false }; };
  if (c !== st.c) return full('new import');
  if (settings !== st.settings && JSON.stringify(settings) !== JSON.stringify(st.settings)) return full('settings changed');
  if (globalAns(ans) !== globalAns(st.ans)) return full('project-wide answers changed');
  const now = signatures(c, ans, st.maxWall);
  // a part of the rooms built alone would give colliding identities differently from the whole (spaceIds)
  if (now.sid.collisions) return full('room identity collision');
  const sidOf = now.sid.of;
  const use = ans.buildingUse ?? buildingUse(now.rooms.map((r) => r.name || r.number || ''));
  if (use !== st.project.building.use) return full('building use changed');
  const changed = new Set<string>();
  for (const [id, s] of now.sig) if (st.sig.get(id) !== s) changed.add(id);
  for (const id of st.sig.keys()) if (!now.sig.has(id)) changed.add(id);
  // what the corrections did is a property of the whole list: an edit that could not be applied is reported as in a full build
  const E = ans.edits, corrections = E?.length ? { count: now.ed.applied, firstAt: E[0].t, lastAt: E[E.length - 1].t } : undefined;
  if (now.ed.skipped.length || st.project.findings.some((f) => f.code === 'edit-skipped')) return full('a correction could not be applied');
  if (!changed.size) return { state: { ...st, ans, project: { ...st.project, corrections } }, full: false, changed: [], rebuilt: 0, ms: Date.now() - t0, staleFindings: false };
  if (changed.size > maxShare * now.sig.size) return full('large edit');
  // a storey's height can depend on the share of its rooms in a category (floor-to-floor hint): a changed category is a full build
  const prevById = new Map(st.project.building.spaces.map((s) => [s.id, s] as const));
  for (const id of changed) { const r = now.room.get(id), p = prevById.get(id);
    if (!r || !p) continue; const k = (a: Answers) => (a.spaces[id]?.type ?? '') + '|' + (a.spaces[id]?.category ?? a.ai?.[id]?.category ?? '');
    if (k(ans) !== k(st.ans)) return full('category changed (storey height hints)'); }

  // neighbourhoods: plan distance within the partition reach, storeys overlapping or next to each other
  const fl = new Map(st.floors.map((f) => [f.id, f] as const));
  const zr = (floorKey: string, z0?: number, topZ?: number): [number, number] => { const f = st.floors.find((x) => x.id === floorKey || (x as any).key === floorKey) || fl.get(floorKey); const e = f?.elevation ?? 0; return [z0 ?? e, Math.max(topZ ?? 0, e + (f?.floorToFloor ?? 3))]; };
  type G0 = { id: string; box: number[]; z: [number, number]; poly?: G.MP };
  const geoNow: G0[] = [...now.room].map(([id, r]) => { const xs = r.ring.map((p) => p[0]), ys = r.ring.map((p) => p[1]); const top = topMax(r.top, r.ring); return { id, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], z: zr(r.floorKey, r.z0, top) }; });
  const geoPrev: G0[] = st.project.building.spaces.filter((s) => changed.has(s.id)).map((s) => { const xs = s.rings[0].map((p) => p[0]), ys = s.rings[0].map((p) => p[1]); return { id: s.id, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], z: [s.z0, Math.max(s.z0 + (st.floors.find((f) => f.id === s.floorId)?.floorToFloor ?? 3), topMax(s.top, s.rings[0]) ?? 0)] as [number, number], poly: G.mpFromRings(s.rings) }; });
  const R = st.maxWall + settings.snapTol + 0.15;
  const near = (a: G0, b: G0, d = R) => !(a.box[2] + d < b.box[0] || b.box[2] + d < a.box[0] || a.box[3] + d < b.box[1] || b.box[3] + d < a.box[1]) && a.z[0] <= b.z[1] + 0.1 && b.z[0] <= a.z[1] + 0.1;
  const grid = new Map<string, G0[]>(), cell = 10, keyOf = (x: number, y: number) => x + ':' + y;
  for (const g of geoNow) for (let x = Math.floor((g.box[0] - R) / cell); x <= Math.floor((g.box[2] + R) / cell); x++) for (let y = Math.floor((g.box[1] - R) / cell); y <= Math.floor((g.box[3] + R) / cell); y++) (grid.get(keyOf(x, y)) || grid.set(keyOf(x, y), []).get(keyOf(x, y))!).push(g);
  const around = (g: G0, out: Set<string>, d = R) => { for (let x = Math.floor((g.box[0] - d) / cell); x <= Math.floor((g.box[2] + d) / cell); x++) for (let y = Math.floor((g.box[1] - d) / cell); y <= Math.floor((g.box[3] + d) / cell); y++) for (const h of grid.get(keyOf(x, y)) || []) if (near(g, h, d)) out.add(h.id); };
  const byIdNow = new Map(geoNow.map((g) => [g.id, g] as const));
  const K = new Set<string>([...changed].filter((id) => now.room.has(id)));
  for (const id of changed) { const g = byIdNow.get(id); if (g) around(g, K, 2 * R); }   // the zone (R) plus the outward probe of a wall (R)
  for (const g of geoPrev) around(g, K, 2 * R);
  // the local part: the rebuilt spaces and their own neighbours
  const U = new Set<string>(K); for (const id of K) around(byIdNow.get(id)!, U);
  const ansSub: Answers = { ...ans, edits: [], buildingUse: use };
  const local = () => { const R2 = R + st.maxWall; const sub = now.rooms.filter((r) => U.has(sidOf(r)));
    const openings = c.openings.filter((o) => { for (const id of K) { const g = byIdNow.get(id)!; if (o.at[0] >= g.box[0] - R2 && o.at[0] <= g.box[2] + R2 && o.at[1] >= g.box[1] - R2 && o.at[1] <= g.box[3] + R2) return true; } return false; });
    return { ...c, rooms: sub, openings, findings: [], notes: [] } as Coordinated; };
  // the envelope of each storey band, exactly as the full build makes it: the same union over the same inputs, the
  // outlines of every space and the partition strips of every pair of rooms, with the strips of pairs that involve a
  // changed room (both rooms are in the local part) taken from the local part
  const probe: BuildCtx = { floors: st.floors, out: {} };
  const pre = buildProject(local(), ansSub, settings, st.name, probe);
  const geomNow = new Map(pre.building.spaces.filter((x) => K.has(x.id)).map((x) => [x.id, x] as const));   // complete neighbours: K only
  const all: Space[] = []; for (const r of now.rooms) { const id = sidOf(r); const x = geomNow.get(id) ?? prevById.get(id); if (x) all.push(x); }
  // spaces whose built outline or levels changed: the edited ones, and neighbours whose outline depends on them (an
  // overlap trimmed against a room that is moved or deleted)
  const geoSig = (x: Space) => JSON.stringify([x.rings, x.z0, x.top, x.floorId]);
  const moved = new Set(changed); for (const [id, x] of geomNow) { const p = prevById.get(id); if (!p || geoSig(p) !== geoSig(x)) moved.add(id); }
  const hit = (pk: string) => { const i = pk.indexOf('|'); return moved.has(pk.slice(0, i)) || moved.has(pk.slice(i + 1)); };
  const strips: Strips = new Map(st.strips), union = new Map(st.union);
  const bands = st.floors.map((f) => ({ id: f.id, z0: f.elevation, z1: f.elevation + f.floorToFloor }));
  const inBand = (z: [number, number], b: { z0: number; z1: number }) => Math.min(z[1], b.z1) - Math.max(z[0], b.z0) > -0.1;
  const chgZ = [...geoPrev.map((g) => g.z), ...[...changed].filter((id) => byIdNow.has(id)).map((id) => byIdNow.get(id)!.z)];
  const ringKey = (r: [number, number][]) => r.map((q) => q[0].toFixed(5) + ',' + q[1].toFixed(5)).sort().join(';');
  const boxOf = (ring: [number, number][]) => [Math.min(...ring.map((q) => q[0])), Math.min(...ring.map((q) => q[1])), Math.max(...ring.map((q) => q[0])), Math.max(...ring.map((q) => q[1]))];
  const more = new Set<string>();
  for (const b of bands) {
    const ps = probe.out!.strips!.get(b.id); const os = st.strips.get(b.id);
    const touched = chgZ.some((z) => inBand(z, b)) || [...moved].some((id) => geomNow.has(id) && inBand([geomNow.get(id)!.z0, byIdNow.get(id)?.z[1] ?? geomNow.get(id)!.z0 + 3], b)) || [...(os?.keys() || []), ...(ps?.keys() || [])].some(hit);
    if (!touched) continue;
    const m = new Map([...(os || new Map<string, G.MP[]>())].filter(([k]) => !hit(k)));
    for (const [k, v] of ps || []) if (hit(k)) m.set(k, v);
    strips.set(b.id, m);
    const old = st.union.get(b.id) || [], nu = envelopeUnion(all, m, b); union.set(b.id, nu);
    // whether a hole in the envelope is enclosed (a courtyard, a void) or open to the outside, and whether it counts as a
    // void, is a property of the whole hole: the spaces around every hole that appears, disappears or changes are rebuilt
    const ho = new Map(G.mpRings(old).flatMap((q) => q.slice(1)).map((h) => [ringKey(h), h] as const));
    const hn = new Map(G.mpRings(nu).flatMap((q) => q.slice(1)).map((h) => [ringKey(h), h] as const));
    for (const [k, h] of [...ho].filter(([k]) => !hn.has(k)).concat([...hn].filter(([k]) => !ho.has(k)))) { void k; const hb = boxOf(h);
      for (const g of geoNow) if (!K.has(g.id) && inBand(g.z, b) && !(g.box[2] + R < hb[0] || hb[2] + R < g.box[0] || g.box[3] + R < hb[1] || hb[3] + R < g.box[1])) more.add(g.id); }
  }
  for (const id of more) { K.add(id); U.add(id); } for (const id of more) around(byIdNow.get(id)!, U);
  const ctx: BuildCtx = { floors: st.floors, out: {} };
  ctx.union = union;
  // the boundary between rebuilt and kept spaces must agree: a shared wall's identity and pieces are a function of both
  // sides, so a kept space whose walls facing a rebuilt space came out different is rebuilt too, until nothing changes
  const facingSig = (sp: Space | undefined, other: string) => JSON.stringify((sp?.surfaces || []).filter((f) => f.adjacentSpaceId === other)
    .map((f) => [f.physicalId, f.kind, f.boundary, f.grossArea.toFixed(6), f.netArea.toFixed(6)]).sort());
  let part!: Project, partById!: Map<string, Space>;
  for (let round = 0; ; round++) {
    part = buildProject(local(), ansSub, settings, st.name, ctx);
    partById = new Map(part.building.spaces.map((x) => [x.id, x] as const));
    const grow = new Set<string>();
    for (const q of K) { const a = partById.get(q), b = prevById.get(q);
      const others = new Set([...(a?.surfaces || []), ...(b?.surfaces || [])].map((f) => f.adjacentSpaceId).filter((x): x is string => !!x && !K.has(x) && now.room.has(x)));
      for (const o of others) if (facingSig(a, o) !== facingSig(b, o)) grow.add(o); }
    if (!grow.size) break;
    if (round >= 4) return full('edit did not settle locally');
    for (const id of grow) { K.add(id); U.add(id); } for (const id of grow) around(byIdNow.get(id)!, U);
  }

  const spaces: Space[] = [];
  // automatic numbers (rooms the drawing and the engineer leave unnumbered) depend on every such room of the storey,
  // so they are given again over the whole storey, exactly as the full build gives them
  const auto = (r: (typeof now.rooms)[number], id: string) => !(ans.spaces[id]?.number || r.number);
  for (const r of now.rooms) { const id = sidOf(r);
    let s = K.has(id) ? partById.get(id) : prevById.get(id); if (!s) continue;
    s = auto(r, id) ? { ...s, number: '' } : { ...s };   // copies: the previous state is left as it was
    spaces.push(s); }
  autoNumber(spaces, st.floors);
  const touched = new Set([...K, ...changed]);
  const keep = st.project.findings.filter((f) => !f.spaceIds?.some((id) => touched.has(id)));
  const fresh = part.findings.filter((f) => f.spaceIds?.some((id) => K.has(id)));
  const findings = [...keep, ...fresh].map((f, i) => ({ ...f, id: 'F' + String(i + 1).padStart(3, '0') }));
  const project: Project = { ...st.project, building: { ...st.project.building, spaces }, findings, corrections };
  for (const s of spaces) s.findings = findings.filter((f) => f.spaceIds?.includes(s.id)).map((f) => f.id);
  return { state: { ...st, ans, settings, project, union, strips, sig: now.sig }, full: false, changed: [...changed], rebuilt: K.size, ms: Date.now() - t0, staleFindings: true };
}
