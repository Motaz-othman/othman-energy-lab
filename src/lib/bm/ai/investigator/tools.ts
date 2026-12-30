// The investigation agent's tools, run on the device (worker): list the geometric issues, read the drawing evidence in
// a window, simulate the agent's own corrections on a copy of the model, and accept a proposal only for a simulation
// that resolved or improved its issue. The agent writes the interpretation; code measures it.
import type { Coordinated } from '../../coordinate';
import { buildProject, type Answers } from '../../build';
import type { Project, P2, Settings } from '../../types';
import { DEFAULT_SETTINGS } from '../../types';
import { geometryIssues, type GeometryIssue } from '../geometry/issues';
import { metrics, simulate, withCandidate, type Assessment, type Metrics } from '../geometry/simulate';
import type { Candidate, EditBody } from '../geometry/candidates';
import { liveRooms } from '../geometry/candidates';
import { applyEdits, roomKey } from '../../arch/edit';
import * as G from '../../geom';

export interface InvProposal { issue: string; type: string; message: string; simulation: string; label: string; summary: string; edits: EditBody[]; confidence: number; reason: string; evidence: string[]; support: number }
export interface InvState {
  c: Coordinated; ans: Answers; settings: Settings; project: Project; base: { project: Project; m: Metrics };
  issues: Map<string, GeometryIssue>;
  sims: Map<string, { issue: GeometryIssue; label: string; edits: EditBody[]; a: Assessment; support: number }>;
  proposals: InvProposal[];
}

export function startInvestigation(c: Coordinated, ans: Answers, settings: Settings = DEFAULT_SETTINGS, name?: string, built?: Project): InvState {
  const project = built || buildProject(c, ans, settings, name);
  return { c, ans, settings, project, base: { project, m: metrics(project) }, issues: new Map(geometryIssues(project).map((i) => [i.id, i])), sims: new Map(), proposals: [] };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const pt = (p: P2) => [r2(p[0]), r2(p[1])];
const keyOfSpace = (p: Project, id: string) => { const s = p.building.spaces.find((x) => x.id === id); return s ? s.source.file + '|' + s.source.entity : undefined; };

// how much of the outline edges an edit set creates or moves lies on drawn lines (within 0.15 m), by length
function wallSupport(st: InvState, edits: EditBody[]): number {
  const before = liveRooms(st.c, st.ans);
  const after = applyEdits(st.c.rooms, [...(st.ans.edits || []), ...edits.map((e) => ({ ...e, t: 0 }))] as any, st.project.settings.maxWall).rooms;
  // an edge lying on an earlier outline (whole or a piece of it after a split) is not new: only new lines need wall evidence
  const old: [P2, P2][] = []; for (const r of before.values()) r.ring.forEach((a, i) => old.push([a, r.ring[(i + 1) % r.ring.length]]));
  const onOld = (a: P2, b: P2) => old.some(([p, q]) => segDist(a, p, q) <= 0.01 && segDist(b, p, q) <= 0.01);
  let total = 0, onLine = 0;
  for (const r of after) {
    const segs = st.c.drawing.filter((d) => d.floorKey === r.floorKey).flatMap((d) => d.segs);
    r.ring.forEach((a, i) => {
      const b = r.ring[(i + 1) % r.ring.length]; if (onOld(a, b)) return;
      const L = G.dist(a, b); if (L < 0.05) return;
      const n = Math.max(2, Math.ceil(L / 0.25));
      for (let k = 0; k <= n; k++) {
        const q = G.add(a, G.mul(G.sub(b, a), k / n)); total++;
        if (segs.some((s) => segDist(q, s.a, s.b) <= 0.15)) onLine++;
      }
    });
  }
  return total ? Math.round((onLine / total) * 100) / 100 : 1;
}
function segDist(p: P2, a: P2, b: P2) { const ab = G.sub(b, a), L2 = G.dot(ab, ab); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), ab) / L2)) : 0; return G.dist(p, G.add(a, G.mul(ab, t))); }

export function runInvestigatorTool(st: InvState, name: string, input: any): unknown {
  const p = st.project;
  if (name === 'list_issues') return { floors: p.building.floors.map((f) => ({ id: f.id, name: f.name })), issues: [...st.issues.values()].slice(0, 25).map((i) => ({
    id: i.id, type: i.type, floor: i.floorId, message: i.message, labels: i.labels?.slice(0, 6),
    rooms: i.spaceIds.slice(0, 6).map((id) => { const s = p.building.spaces.find((x) => x.id === id); return s && { key: keyOfSpace(p, id), number: s.number, name: s.name, area: r2(s.floorArea), box: box(s.rings[0]) }; }).filter(Boolean),
    region: i.region && { at: pt(i.region.at), area: r2(i.region.area), box: box(i.region.rings[0]) } })) };
  if (name === 'inspect_region') {
    const { floor, x0, y0, x1, y1 } = input || {};
    const bx = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    if (![floor, ...bx].every((v, k) => (k ? Number.isFinite(v) : typeof v === 'string'))) return { error: 'floor and a numeric window are required' };
    if (bx[2] - bx[0] > 40 || bx[3] - bx[1] > 40) return { error: 'window larger than 40 x 40 m: inspect a smaller one' };
    const inB = (q: P2) => q[0] >= bx[0] && q[0] <= bx[2] && q[1] >= bx[1] && q[1] <= bx[3];
    const layers = st.c.drawing.filter((d) => d.floorKey === floor);
    const segs = layers.flatMap((d) => d.segs).filter((s) => inB(s.a) || inB(s.b)).slice(0, 400).map((s) => ({ ref: s.ref, layer: s.layer, a: pt(s.a), b: pt(s.b) }));
    const texts = layers.flatMap((d) => d.texts).filter((t) => inB(t.at)).slice(0, 80).map((t) => ({ text: t.text.slice(0, 60), at: pt(t.at) }));
    const rooms = [...liveRooms(st.c, st.ans).values()].filter((r) => r.floorKey === floor && r.ring.some(inB)).slice(0, 40).map((r) => ({ key: roomKey(r), number: r.number, name: r.name, ring: r.ring.map(pt) }));
    const openings = st.c.openings.filter((o) => o.floorKey === floor && inB(o.at)).slice(0, 60).map((o) => ({ type: o.type, at: pt(o.at), width: r2(o.width) }));
    return { floor, window: bx, segments: segs, truncated: segs.length >= 400, texts, rooms, openings };
  }
  if (name === 'simulate') {
    const issue = st.issues.get(input?.issue); if (!issue) return { error: 'unknown issue id' };
    const edits: EditBody[] = Array.isArray(input?.edits) ? input.edits.slice(0, 12) : [];
    if (!edits.length) return { error: 'no edits' };
    const id = 'SIM' + (st.sims.size + 1);
    const cand: Candidate = { id, issueId: issue.id, label: String(input.label || id).slice(0, 80), change: { edits }, consequential: true, evidence: [] };
    let a: Assessment; try { a = simulate(issue, cand, st.c, st.ans, st.base); } catch { return { error: 'the corrections could not be applied' }; }
    const support = a.valid ? wallSupport(st, edits) : 0;
    st.sims.set(id, { issue, label: cand.label, edits, a, support });
    return { simulation: id, valid: a.valid, why: a.why, resolves: a.resolves, improves: a.improves, effect: a.summary, delta: a.delta, newFindings: a.newContradictions, wallEvidence: support };
  }
  if (name === 'propose') {
    const s = st.sims.get(input?.simulation); if (!s) return { accepted: false, why: 'unknown simulation: simulate first' };
    if (!s.a.valid || !(s.a.resolves || s.a.improves) || s.a.newContradictions.length) return { accepted: false, why: 'this simulation did not resolve or improve its issue without new findings' };
    if (st.proposals.some((x) => x.issue === s.issue.id)) return { accepted: false, why: 'a proposal for this issue was already made' };
    const conf = Math.max(0, Math.min(1, Number(input.confidence) || 0));
    st.proposals.push({ issue: s.issue.id, type: s.issue.type, message: s.issue.message, simulation: input.simulation, label: s.label, summary: s.a.summary, edits: s.edits, confidence: conf, reason: String(input.reason || '').slice(0, 400), evidence: (input.evidence || []).slice(0, 20).map((x: unknown) => String(x).slice(0, 60)), support: s.support });
    return { accepted: true };
  }
  return { error: 'unknown tool' };
}
const box = (ring: P2[]) => { const xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]); return [r2(Math.min(...xs)), r2(Math.min(...ys)), r2(Math.max(...xs)), r2(Math.max(...ys))]; };
// the answers a confirmed proposal adds (one undoable step in the app)
export const proposalAnswers = (ans: Answers, pr: InvProposal, t = Date.now()) => withCandidate(ans, { id: pr.simulation, issueId: pr.issue, label: pr.label, change: { edits: pr.edits }, consequential: true, evidence: pr.evidence },
  { by: 'ai', issue: pr.issue, candidate: pr.simulation, reason: pr.reason, confidence: pr.confidence, confirmed: true }, t);
