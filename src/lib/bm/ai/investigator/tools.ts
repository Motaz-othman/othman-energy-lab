// The investigation agent's tools, run on the device (worker). The agent is not limited to the problems code flagged: it
// surveys any floor or region (the solver's close decisions and alternatives, disagreements between the AI's sheet reading
// and the vector interpretation, stated areas the rooms do not match, regions holding several room identities, rejected
// candidates, and code's issues as one source among these), reads the original drawing evidence, opens its own
// investigation of a region, changes the candidate interpretation temporarily (a candidate is or is not a boundary, a
// partition along drawn lines, or room edits), has the affected topology and thermal geometry solved again on a copy, and
// compares the original and alternative results. A proposal is accepted only for a simulation that measurably improved
// the issue or region without new findings; it reaches the model only through the engineer's approval.
import type { Coordinated } from '../../coordinate';
import { buildProject, type Answers } from '../../build';
import type { Project, P2, Settings, ArchFloor } from '../../types';
import { DEFAULT_SETTINGS } from '../../types';
import { geometryIssues, type GeometryIssue } from '../geometry/issues';
import { metrics, simulate, withCandidate, type Assessment, type Metrics } from '../geometry/simulate';
import type { Candidate, EditBody } from '../geometry/candidates';
import { liveRooms } from '../geometry/candidates';
import { applyEdits, roomKey } from '../../arch/edit';
import { solveFloor, withOverrides } from '../../interpret/resolve';
import { evScore, LOCK } from '../../interpret/boundaries';
import { axisOf } from '../../interpret/fuse';
import type { FloorEvidence, Override } from '../../interpret/types';
import type { Solution } from '../../topo/solve';
import * as G from '../../geom';

export interface RegionStats { rooms: number; merged: number; agree: number; disagree: number; unlabeled: number; identities: { ids: string[]; area: number; stated?: number }[] }
export interface Comparison { region: number[]; before: RegionStats; after: RegionStats; rooms: { before: { name: string; area: number }[]; after: { name: string; area: number }[] } }
export interface InvProposal {
  issue?: string; investigation?: string; type: string; message: string; simulation: string; label: string; summary: string;
  edits: EditBody[]; overrides: Override[]; confidence: number; reason: string; evidence: string[]; support: number; compare?: Comparison;
}
export interface Investigation { id: string; floor: string; box: number[]; hypothesis: string }
interface Sim { issue: GeometryIssue | null; inv: Investigation | null; label: string; edits: EditBody[]; overrides: Override[]; a: Assessment; support: number; compare: Comparison | null; better: boolean }
export interface InvState {
  c: Coordinated; ans: Answers; settings: Settings; project: Project; base: { project: Project; m: Metrics };
  issues: Map<string, GeometryIssue>;
  investigations: Map<string, Investigation>;
  sims: Map<string, Sim>;
  proposals: InvProposal[];
  solved: Map<string, { ev: FloorEvidence; sol: Solution }>;
}

export function startInvestigation(c: Coordinated, ans: Answers, settings: Settings = DEFAULT_SETTINGS, name?: string, built?: Project): InvState {
  const project = built || buildProject(c, ans, settings, name);
  return { c, ans, settings, project, base: { project, m: metrics(project) }, issues: new Map(geometryIssues(project).map((i) => [i.id, i])), investigations: new Map(), sims: new Map(), proposals: [], solved: new Map() };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const pt = (p: P2): P2 => [r2(p[0]), r2(p[1])];
const keyOfSpace = (p: Project, id: string) => { const s = p.building.spaces.find((x) => x.id === id); return s ? s.source.file + '|' + s.source.entity : undefined; };
const box = (ring: P2[]) => { const xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]); return [r2(Math.min(...xs)), r2(Math.min(...ys)), r2(Math.max(...xs)), r2(Math.max(...ys))]; };
const inBox = (bx: number[] | undefined, q: P2) => !bx || (q[0] >= bx[0] && q[0] <= bx[2] && q[1] >= bx[1] && q[1] <= bx[3]);
function segDist(p: P2, a: P2, b: P2) { const ab = G.sub(b, a), L2 = G.dot(ab, ab); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), ab) / L2)) : 0; return G.dist(p, G.add(a, G.mul(ab, t))); }
// a segment meets an axis-aligned window (Liang-Barsky clip): a wall crossing the window with both ends outside counts
export function segInBox(a: P2, b: P2, bx: number[]): boolean {
  let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - bx[0]], [dx, bx[2] - a[0]], [-dy, a[1] - bx[1]], [dy, bx[3] - a[1]]] as const) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
const archOf = (c: Coordinated, floor: string): (ArchFloor & { evidence: FloorEvidence }) | undefined => c.arch?.find((a) => a.floorKey === floor && a.evidence) as any;
// the floor solved as the current model has it (the engineer's approved overrides included), cached per investigation;
// with extra overrides, the alternative (never cached, never written to the model)
function solvedFloor(st: InvState, floor: string, extra: Override[] = []) {
  const a = archOf(st.c, floor); if (!a) return null;
  if (!extra.length) { const hit = st.solved.get(floor); if (hit) return hit; }
  const ev: FloorEvidence = { ...a.evidence, floorKey: floor };
  const { sol } = solveFloor(ev, [...(st.ans.overrides || []), ...extra]);
  const out = { ev, sol }; if (!extra.length) st.solved.set(floor, out);
  return out;
}
const idOf = (ev: FloorEvidence) => { const m = new Map(ev.labels.map((l) => [l.id, l.text])); return (labelIds: string[]) => [...new Set(labelIds.map((x) => m.get(x)).filter((x): x is string => !!x))]; };
const shortId = (s: string) => (s.startsWith('#') ? s.slice(1) : s.split('@')[0]);
export function regionStats(ev: FloorEvidence, sol: Solution, bx?: number[]): RegionStats {
  const ids = idOf(ev), stated = new Map(ev.areas.map((a) => [a.identity, a.area]));
  const out: RegionStats = { rooms: 0, merged: 0, agree: 0, disagree: 0, unlabeled: 0, identities: [] };
  for (const r of sol.regions) {
    const ring = r.rings[0]?.[0]; if (!ring?.length) continue;
    if (!inBox(bx, G.centroid(ring))) continue;
    const id = ids(r.labels);
    if (!id.length) { if (r.area >= 4) out.unlabeled += r.area; continue; }
    out.rooms++; if (id.length > 1) out.merged++;
    const s = id.length === 1 ? stated.get(id[0]) : undefined;
    if (s) { if (Math.abs(r.area - s) / s <= 0.1) out.agree++; else out.disagree++; }
    out.identities.push({ ids: id.map(shortId), area: r2(r.area), ...(s ? { stated: s } : {}) });
  }
  out.unlabeled = r2(out.unlabeled);
  return out;
}

// how much of what a change adds is drawn: new or moved room edges, and added partitions, measured against wall-like
// drawn lines only (wall, glazing and door layers, and the wall candidates' centre lines), parallel within 10° and
// within 0.6 x the wall thickness (at least 0.05 m), through a 1 m grid
export function wallSupport(st: InvState, edits: EditBody[], overrides: Override[]): number {
  const lines = new Map<string, { a: P2; b: P2; tol: number }[]>(), grids = new Map<string, Map<string, number[]>>();
  const linesOf = (fk: string) => {
    let L = lines.get(fk); if (L) return L; L = [];
    const a = st.c.arch?.find((x) => x.floorKey === fk);
    const role = new Map((a?.layers || []).map((l) => [l.name, l.role]));
    const t = Math.max(0.1, ...(a?.thicknesses || []).map((x) => x.t)), tol = Math.max(0.05, 0.6 * t);
    for (const d of st.c.drawing) if (d.floorKey === fk) for (const s of d.segs) { const r = role.get(s.layer); if ((r === 'wall' || r === 'glazing' || r === 'door') && G.dist(s.a, s.b) > 0.05) L.push({ a: s.a, b: s.b, tol }); }
    for (const w of archOf(st.c, fk)?.evidence.walls || []) { if (w.kind === 'column' || w.status !== 'candidate') continue; const ax = axisOf(w.ring); if (ax && ax.L > 0.05) L.push({ a: ax.a, b: ax.b, tol: Math.max(0.05, 0.6 * (w.thickness || t)) }); }
    lines.set(fk, L); return L;
  };
  const gridOf = (fk: string) => {
    let g = grids.get(fk); if (g) return g; const m = new Map<string, number[]>(); g = m;
    linesOf(fk).forEach((s, i) => {
      const x0 = Math.floor(Math.min(s.a[0], s.b[0]) - s.tol), x1 = Math.floor(Math.max(s.a[0], s.b[0]) + s.tol), y0 = Math.floor(Math.min(s.a[1], s.b[1]) - s.tol), y1 = Math.floor(Math.max(s.a[1], s.b[1]) + s.tol);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) return;
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + ',' + y; (m.get(k) || m.set(k, []).get(k)!).push(i); }
    });
    grids.set(fk, m); return m;
  };
  let total = 0, on = 0;
  const edge = (fk: string, a: P2, b: P2) => {
    const Lg = G.dist(a, b); if (Lg < 0.05) return;
    const u = G.unit(G.sub(b, a)), L = linesOf(fk), g = gridOf(fk), n = Math.max(2, Math.ceil(Lg / 0.25));
    for (let k = 0; k <= n; k++) {
      const q = G.add(a, G.mul(G.sub(b, a), k / n)); total++;
      const cell = g.get(Math.floor(q[0]) + ',' + Math.floor(q[1])) || [];
      if (cell.some((i) => { const s = L[i], d = G.unit(G.sub(s.b, s.a)); return Math.abs(G.cross(u, d)) <= Math.sin(Math.PI / 18) && segDist(q, s.a, s.b) <= s.tol; })) on++;
    }
  };
  if (edits.length) {
    const before = liveRooms(st.c, st.ans);
    const after = applyEdits(withOverrides(st.c, st.ans.overrides).rooms, [...(st.ans.edits || []), ...edits.map((e) => ({ ...e, t: 0 }))] as any, st.project.settings.maxWall).rooms;
    // an edge lying on an earlier outline (whole or a piece of it after a split) is not new: only new lines need wall evidence
    const old: [P2, P2][] = []; for (const r of before.values()) r.ring.forEach((a, i) => old.push([a, r.ring[(i + 1) % r.ring.length]]));
    const onOld = (a: P2, b: P2) => old.some(([p, q]) => segDist(a, p, q) <= 0.01 && segDist(b, p, q) <= 0.01);
    for (const r of after) r.ring.forEach((a, i) => { const b = r.ring[(i + 1) % r.ring.length]; if (!onOld(a, b)) edge(r.floorKey, a, b); });
  }
  for (const o of overrides) if ('add' in o) edge(o.floorKey, o.add.a, o.add.b);
  return total ? r2(on / total) : 1;
}

// the overrides an agent's changes describe, checked against the floor's candidates; an added partition is snapped to
// the drawn boundaries it must connect (each end within 0.5 m of a wall candidate or a solved body)
function overridesFrom(st: InvState, floor: string, changes: any[]): { ok: true; list: Override[] } | { ok: false; why: string } {
  const a = archOf(st.c, floor); if (!a) return { ok: false, why: 'this floor has no evidence model (only floors read by the topology engine take candidate changes): use room edits' };
  const ids = new Set([...a.evidence.walls.map((w) => w.id), ...a.evidence.seps.map((s) => s.id)]);
  const rejected = new Map(a.evidence.walls.filter((w) => w.status === 'rejected').map((w) => [w.id, w.why]));
  const list: Override[] = [];
  for (const ch of changes.slice(0, 8)) {
    const reason = String(ch?.reason || '').slice(0, 160) || undefined;
    if (ch && typeof ch.candidate === 'string' && (ch.set === 'boundary' || ch.set === 'no-boundary')) {
      if (rejected.has(ch.candidate)) return { ok: false, why: `${ch.candidate} was rejected before solving (${rejected.get(ch.candidate)}): it cannot be a boundary` };
      if (!ids.has(ch.candidate)) return { ok: false, why: `unknown candidate ${ch.candidate} on floor ${floor}` };
      list.push({ floorKey: floor, candidate: ch.candidate, set: ch.set, by: 'ai', ...(reason ? { reason } : {}) });
    } else if (ch && Array.isArray(ch.add?.a) && Array.isArray(ch.add?.b)) {
      const raw = [ch.add.a, ch.add.b].map((q: any) => [Number(q[0]), Number(q[1])] as P2);
      if (!raw.every((q) => q.every(Number.isFinite))) return { ok: false, why: 'a partition needs numeric ends' };
      const rings = [...a.evidence.walls.filter((w) => w.status === 'candidate').map((w) => w.ring), ...a.bodies.map((b) => b.ring)];
      const snap = (q: P2): P2 | null => { let best: P2 | null = null, bd = 0.5;
        for (const r of rings) for (let i = 0; i < r.length; i++) { const p = r[i], s = r[(i + 1) % r.length], ab = G.sub(s, p), L2 = G.dot(ab, ab); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(q, p), ab) / L2)) : 0; const c = G.add(p, G.mul(ab, t)), d = G.dist(q, c); if (d < bd) { bd = d; best = c; } }
        return best; };
      const A = snap(raw[0]), B = snap(raw[1]);
      if (!A || !B) return { ok: false, why: 'each end of a partition must lie within 0.5 m of a drawn wall: take wall coordinates from inspect_region' };
      if (G.dist(A, B) < 0.3 || G.dist(A, B) > 30) return { ok: false, why: 'a partition must be 0.3 to 30 m long' };
      list.push({ floorKey: floor, add: { a: pt(A), b: pt(B) }, by: 'ai', ...(reason ? { reason } : {}) });
    } else return { ok: false, why: 'a change is {candidate, set: "boundary"|"no-boundary"} or {add: {a: [x,y], b: [x,y]}}' };
  }
  return { ok: true, list };
}

function surveyFloor(st: InvState, floor: string, bx?: number[]) {
  const p = st.project, out: any = { floor };
  const spaces = p.building.spaces.filter((s) => s.floorId === floor && (!bx || s.rings[0]?.some((q) => inBox(bx, q))));
  out.rooms = spaces.length;
  out.codeIssues = [...st.issues.values()].filter((i) => i.floorId === floor && (!bx || (i.region ? inBox(bx, i.region.at) : i.spaceIds.some((id) => spaces.some((s) => s.id === id))))).slice(0, 10).map((i) => ({ id: i.id, type: i.type, message: i.message }));
  const s = solvedFloor(st, floor);
  if (!s) { out.note = 'no evidence model for this floor (rooms came from drawn room outlines or the classic reader): code issues and the drawing are the evidence'; return out; }
  const { ev, sol } = s, ids = idOf(ev), byId = new Map([...ev.walls.map((w) => [w.id, w.ring] as const), ...ev.seps.map((x) => [x.id, x.ring] as const)]);
  const at = (id: string) => { const r = byId.get(id); return r ? G.centroid(r) : undefined; };
  // the solver's closest decisions: changing one costs little, so the drawing must settle it
  out.closeDecisions = sol.alternatives.filter((x) => { const q = at(x.sep); return q && inBox(bx, q); }).slice(0, 10).map((x) => ({ candidate: x.sep, kind: x.kind, now: x.active ? 'boundary' : 'open', costToFlip: r2(x.delta), at: pt(at(x.sep)!), roomsNow: x.before.map((g) => g.map(shortId)), roomsIfFlipped: x.after.map((g) => g.map(shortId)) }));
  const rs = regionStats(ev, sol, bx);
  out.severalIdentities = rs.identities.filter((x) => x.ids.length > 1).slice(0, 10);
  out.statedAreaMismatch = rs.identities.filter((x) => x.stated && x.ids.length === 1 && Math.abs(x.area - x.stated) / x.stated > 0.1).slice(0, 10);
  out.unlabeledArea = rs.unlabeled;
  // the AI's sheet reading against the solved rooms: label pairs it reads as one space or as separated
  const regionOf = new Map<string, number>(); sol.regions.forEach((r, i) => ids(r.labels).forEach((x) => regionOf.set(x, i)));
  out.visualDisagreements = ev.pairs.filter((x) => regionOf.has(x.a) && regionOf.has(x.b) && (regionOf.get(x.a) === regionOf.get(x.b)) === x.separate).slice(0, 10)
    .map((x) => ({ labels: [shortId(x.a), shortId(x.b)], sheetReads: x.separate ? 'separated' : 'one open space', modelHas: x.separate ? 'one room' : 'separate rooms', weight: r2(x.w) }));
  if (ev.visual) {
    const T = ev.visual.transform, toPlan = (q: [number, number]): P2 => [q[0] / T.s + T.x0, T.y1 - q[1] / T.s];
    const axes = ev.walls.filter((w) => w.kind !== 'column').map((w) => axisOf(w.ring)).filter((x): x is NonNullable<typeof x> => !!x);
    out.visualWallsWithoutCandidate = ev.visual.walls.map((w) => ({ a: toPlan(w.a), b: toPlan(w.b), c: w.confidence })).filter((w) => G.dist(w.a, w.b) > 0.5 && inBox(bx, G.mul(G.add(w.a, w.b), 0.5)))
      .filter((w) => { const m = G.mul(G.add(w.a, w.b), 0.5); return !axes.some((x) => segDist(m, x.a, x.b) <= Math.max(0.3, 6 / T.s)); }).slice(0, 8).map((w) => ({ a: pt(w.a), b: pt(w.b), confidence: w.c }));
  }
  const rej = ev.walls.filter((w) => w.status === 'rejected' && inBox(bx, G.centroid(w.ring)));
  out.rejectedCandidates = { count: rej.length, sample: rej.slice(0, 6).map((w) => ({ id: w.id, kind: w.kind, layer: w.layer, why: w.why, at: pt(G.centroid(w.ring)) })) };
  out.uncertainWalls = ev.walls.filter((w) => w.status === 'candidate' && w.kind !== 'column' && evScore(w.ev) < LOCK && inBox(bx, G.centroid(w.ring))).length;
  return out;
}

const roomsIn = (p: Project, floor: string, bx?: number[]) => p.building.spaces.filter((s) => s.floorId === floor && (!bx || s.rings[0]?.some((q) => inBox(bx, q)))).slice(0, 30).map((s) => ({ name: [s.number, s.name].filter(Boolean).join(' ') || s.id, area: r2(s.floorArea) }));

export function runInvestigatorTool(st: InvState, name: string, input: any): unknown {
  const p = st.project;
  const floors = p.building.floors.map((f) => ({ id: f.id, name: f.name, evidenceModel: !!archOf(st.c, f.id) }));
  if (name === 'survey') {
    const floor = input?.floor;
    const bx = ['x0', 'y0', 'x1', 'y1'].every((k) => Number.isFinite(input?.[k])) ? [Math.min(input.x0, input.x1), Math.min(input.y0, input.y1), Math.max(input.x0, input.x1), Math.max(input.y0, input.y1)] : undefined;
    if (floor !== undefined && !p.building.floors.some((f) => f.id === floor)) return { error: 'unknown floor', floors };
    const list = floor ? [floor] : p.building.floors.map((f) => f.id).slice(0, 6);
    return { floors, survey: list.map((f) => surveyFloor(st, f, floor ? bx : undefined)), ...(floor ? {} : { note: 'survey one floor (optionally a window) for detail' }) };
  }
  if (name === 'list_issues') return { floors, issues: [...st.issues.values()].slice(0, 25).map((i) => ({
    id: i.id, type: i.type, floor: i.floorId, message: i.message, labels: i.labels?.slice(0, 6),
    rooms: i.spaceIds.slice(0, 6).map((id) => { const s = p.building.spaces.find((x) => x.id === id); return s && { key: keyOfSpace(p, id), number: s.number, name: s.name, area: r2(s.floorArea), box: box(s.rings[0]) }; }).filter(Boolean),
    region: i.region && { at: pt(i.region.at), area: r2(i.region.area), box: box(i.region.rings[0]) } })) };
  if (name === 'inspect_region') {
    const { floor, x0, y0, x1, y1 } = input || {};
    const bx = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    if (![floor, ...bx].every((v, k) => (k ? Number.isFinite(v) : typeof v === 'string'))) return { error: 'floor and a numeric window are required' };
    if (bx[2] - bx[0] > 40 || bx[3] - bx[1] > 40) return { error: 'window larger than 40 x 40 m: inspect a smaller one' };
    const arch = st.c.arch?.find((a) => a.floorKey === floor), role = new Map((arch?.layers || []).map((l) => [l.name, l.role]));
    const rank = (layer: string) => ({ wall: 0, glazing: 1, door: 2, window: 2, other: 4, furniture: 6 } as Record<string, number>)[role.get(layer) || 'other'] ?? 5;
    // segments crossing the window (not only those with an end inside it), wall-like layers and long lines first
    const all = st.c.drawing.filter((d) => d.floorKey === floor).flatMap((d) => d.segs).filter((s) => segInBox(s.a, s.b, bx))
      .sort((a, b) => rank(a.layer) - rank(b.layer) || G.dist(b.a, b.b) - G.dist(a.a, a.b));
    const segs = all.slice(0, 350).map((s) => ({ ref: s.ref, layer: s.layer, role: role.get(s.layer) || 'other', a: pt(s.a), b: pt(s.b) }));
    const tx = st.c.drawing.filter((d) => d.floorKey === floor).flatMap((d) => d.texts).filter((t) => inBox(bx, t.at));
    const texts = tx.slice(0, 80).map((t) => ({ text: t.text.slice(0, 60), at: pt(t.at) }));
    const rooms = [...liveRooms(st.c, st.ans).values()].filter((r) => r.floorKey === floor && r.ring.some((q, i) => segInBox(q, r.ring[(i + 1) % r.ring.length], bx))).slice(0, 40).map((r) => ({ key: roomKey(r), number: r.number, name: r.name, ring: r.ring.map(pt) }));
    const out: any = { floor, window: bx, segments: segs, texts, rooms, truncated: { segments: all.length - segs.length, texts: tx.length - texts.length } };
    const s = solvedFloor(st, floor);
    if (s) {
      const dec = new Map(s.sol.decisions.map((d) => [d.sep, d])), hit = (r: P2[]) => r.some((q, i) => segInBox(q, r[(i + 1) % r.length], bx));
      const cands = s.ev.walls.filter((w) => hit(w.ring)).map((w) => {
        const ax = axisOf(w.ring), d = dec.get(w.id);
        return { id: w.id, kind: w.kind, layer: w.layer, status: w.status, ...(w.why ? { why: w.why } : {}), evidence: r2(evScore(w.ev)), notes: w.ev.slice(0, 4).map((e) => `${e.source}: ${e.note} (${e.weight > 0 ? '+' : ''}${r2(e.weight)})`),
          decision: w.status === 'rejected' ? 'rejected' : d ? (d.active ? 'boundary' : 'open') + ` (margin ${r2(d.margin)})` : 'fixed wall', axis: ax ? [pt(ax.a), pt(ax.b)] : undefined, thickness: w.thickness ? r2(w.thickness) : undefined };
      });
      out.candidates = cands.slice(0, 80); out.truncated.candidates = Math.max(0, cands.length - 80);
      const seps = s.ev.seps.filter((x) => hit(x.ring)).map((x) => { const d = dec.get(x.id); return { id: x.id, kind: x.kind, evidence: r2(evScore(x.ev)), notes: x.ev.slice(0, 3).map((e) => `${e.source}: ${e.note}`), decision: d ? (d.active ? 'closed' : 'open') + ` (margin ${r2(d.margin)})` : 'not used', at: pt(G.centroid(x.ring)) }; });
      out.openings = seps.slice(0, 50); out.truncated.openings = Math.max(0, seps.length - 50);
      out.labels = s.ev.labels.filter((l) => inBox(bx, l.at)).slice(0, 40).map((l) => ({ identity: shortId(l.text), at: pt(l.at) }));
      out.statedAreas = s.ev.areas.filter((a) => out.labels.some((l: any) => l.identity === shortId(a.identity))).map((a) => ({ identity: shortId(a.identity), area: a.area, source: a.source }));
      out.solvedRooms = regionStats(s.ev, s.sol, bx).identities;
    } else out.openings = st.c.openings.filter((o) => o.floorKey === floor && inBox(bx, o.at)).slice(0, 60).map((o) => ({ type: o.type, at: pt(o.at), width: r2(o.width) }));
    return out;
  }
  if (name === 'open_investigation') {
    const { floor, x0, y0, x1, y1, hypothesis } = input || {};
    if (!p.building.floors.some((f) => f.id === floor)) return { error: 'unknown floor', floors };
    if (![x0, y0, x1, y1].every(Number.isFinite)) return { error: 'a numeric window is required' };
    if (typeof hypothesis !== 'string' || hypothesis.trim().length < 8) return { error: 'state the hypothesis (what you think the model has wrong and why)' };
    if (st.investigations.size >= 6) return { error: 'at most 6 investigations per run' };
    const id = 'INV' + (st.investigations.size + 1);
    st.investigations.set(id, { id, floor, box: [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)].map(r2), hypothesis: hypothesis.slice(0, 300) });
    return { investigation: id };
  }
  if (name === 'simulate') {
    const issue = input?.issue ? st.issues.get(input.issue) : undefined, inv = input?.investigation ? st.investigations.get(input.investigation) : undefined;
    if (!issue && !inv) return { error: 'give an issue id (list_issues) or an investigation id (open_investigation)' };
    const floor = inv?.floor || issue?.floorId;
    const edits: EditBody[] = Array.isArray(input?.edits) ? input.edits.slice(0, 12) : [];
    let overrides: Override[] = [];
    if (Array.isArray(input?.changes) && input.changes.length) {
      if (!floor) return { error: 'this issue has no floor: candidate changes need one' };
      const r = overridesFrom(st, floor, input.changes); if (!r.ok) return { error: r.why };
      overrides = r.list;
    }
    if (!edits.length && !overrides.length) return { error: 'no changes or edits' };
    const id = 'SIM' + (st.sims.size + 1);
    const cand: Candidate = { id, issueId: issue?.id || inv!.id, label: String(input.label || id).slice(0, 80), change: { edits, overrides }, consequential: true, evidence: [] };
    let a: Assessment; try { a = simulate(issue || null, cand, st.c, st.ans, st.base); } catch { return { error: 'the changes could not be applied' }; }
    const support = a.valid ? wallSupport(st, edits, overrides) : 0;
    // the region compared: the investigation's window, or the issue's region or rooms
    const bx = inv?.box || (issue?.region ? box(issue.region.rings[0]) : issue?.spaceIds.length ? box(issue.spaceIds.flatMap((sid) => p.building.spaces.find((s) => s.id === sid)?.rings[0] || [])) : undefined);
    let compare: Comparison | null = null, better = a.valid && (a.resolves || a.improves);
    if (a.valid && floor) {
      const before = solvedFloor(st, floor), after = overrides.length ? solvedFloor(st, floor, overrides) : before;
      let alt: Project | null = null; try { alt = buildProject(st.c, withCandidate(st.ans, cand), st.settings); } catch { /* reported by the assessment */ }
      if (before && after) {
        compare = { region: bx || [], before: regionStats(before.ev, before.sol, bx), after: regionStats(after.ev, after.sol, bx), rooms: { before: roomsIn(p, floor, bx), after: alt ? roomsIn(alt, floor, bx) : [] } };
        const B = compare.before, A = compare.after;
        const gain = +(A.merged < B.merged) + +(A.agree > B.agree) + +(A.disagree < B.disagree) + +(A.unlabeled < B.unlabeled - 0.5);
        const loss = +(A.merged > B.merged) + +(A.agree < B.agree) + +(A.disagree > B.disagree) + +(A.unlabeled > B.unlabeled + 0.5);
        better = a.valid && !a.newContradictions.length && loss === 0 && (a.resolves || a.improves || gain > 0);
      }
    }
    st.sims.set(id, { issue: issue || null, inv: inv || null, label: cand.label, edits, overrides, a, support, compare, better });
    return { simulation: id, valid: a.valid, why: a.why, resolves: a.resolves, improves: better, effect: a.summary, delta: a.delta, newFindings: a.newContradictions, wallEvidence: support, compare };
  }
  if (name === 'propose') {
    const s = st.sims.get(input?.simulation); if (!s) return { accepted: false, why: 'unknown simulation: simulate first' };
    if (!s.a.valid || !s.better || s.a.newContradictions.length) return { accepted: false, why: 'this simulation did not measurably improve its issue or region without new findings' };
    if (s.overrides.some((o) => 'add' in o) && s.support < 0.6) return { accepted: false, why: `an added partition must follow drawn wall lines (wall evidence ${s.support}, at least 0.6 needed)` };
    const target = s.issue?.id || s.inv!.id;
    if (st.proposals.some((x) => (x.issue || x.investigation) === target)) return { accepted: false, why: 'a proposal for this issue or investigation was already made' };
    const conf = Math.max(0, Math.min(1, Number(input.confidence) || 0));
    st.proposals.push({ ...(s.issue ? { issue: s.issue.id } : { investigation: s.inv!.id }), type: s.issue?.type || 'investigation', message: s.issue?.message || s.inv!.hypothesis, simulation: input.simulation, label: s.label, summary: s.a.summary,
      edits: s.edits, overrides: s.overrides, confidence: conf, reason: String(input.reason || '').slice(0, 400), evidence: (Array.isArray(input.evidence) ? input.evidence : []).slice(0, 12).map((x: unknown) => String(x).slice(0, 80)), support: s.support, ...(s.compare ? { compare: s.compare } : {}) });
    return { accepted: true };
  }
  return { error: 'unknown tool' };
}
// the answers a confirmed proposal adds (one undoable step in the app): room edits and candidate decisions together
export const proposalAnswers = (ans: Answers, pr: InvProposal, t = Date.now()) => withCandidate(ans,
  { id: pr.simulation, issueId: pr.issue || pr.investigation || '', label: pr.label, change: { edits: pr.edits, overrides: (pr.overrides || []).map((o) => ({ ...o, by: 'ai' as const })) }, consequential: true, evidence: pr.evidence },
  { by: 'ai', issue: pr.issue || pr.investigation || '', candidate: pr.simulation, reason: pr.reason, confidence: pr.confidence, confirmed: true }, t);
