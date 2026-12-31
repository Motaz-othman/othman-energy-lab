// Simulate and validate a candidate (brief sections 8 and 9): rebuild a temporary model with the candidate applied and
// compare it with the unchanged model. Checks: the edits apply, unexplained area, duplicate and outside rooms, errors,
// new contradictions (finding codes not present before), rooms without access, and whether the issue is gone.
// Nothing here calls a model; it runs on the device (or in the worker).
import type { Project } from '../../types';
import type { Coordinated } from '../../coordinate';
import { buildProject, type Answers } from '../../build';
import type { Edit } from '../../arch/edit';
import { modelRevision } from '../verify/fingerprint';
import { geometryIssues, type GeometryIssue } from './issues';
import { geometryCandidates, KEEP, type Candidate } from './candidates';

export interface Metrics { rooms: number; unexplained: number; duplicates: number; outside: number; errors: number; noAccess: Set<string>; codes: Set<string> }
export interface Assessment {
  candidate: string; valid: boolean; why?: string;
  applied: number; skipped: string[];
  delta: { rooms: number; unexplained: number; duplicates: number; outside: number; errors: number; noAccess: number };
  newContradictions: string[];      // finding codes the candidate introduces
  resolves: boolean;                // the issue is no longer found
  improves: boolean;                // strictly better on the checks and no new contradictions
  summary: string;                  // one line for the investigation item (measured effects only)
}

export function metrics(p: Project): Metrics {
  const cv = Object.values(p.coverage || {});
  const noAccess = new Set(p.building.spaces.filter((s) => s.floorArea >= 2 && !s.surfaces.some((f) => f.openings.some((o) => o.type === 'door' || o.type === 'passage'))).map((s) => s.id));
  return { rooms: p.building.spaces.length, unexplained: cv.reduce((t, c) => t + c.unexplained, 0), duplicates: cv.reduce((t, c) => t + c.duplicates.length, 0), outside: cv.reduce((t, c) => t + c.outside.length, 0),
    // contradictions: unresolved warnings and errors (information notes are not contradictions)
    errors: p.findings.filter((f) => f.severity === 'error' && !f.resolved).length, noAccess, codes: new Set(p.findings.filter((f) => !f.resolved && f.severity !== 'info').map((f) => f.code)) };
}

// the answers with a candidate applied (edits appended after the engineer's own; alignment merged)
export function withCandidate(ans: Answers, cand: Candidate, why?: Edit['why'], t = Date.now()): Answers {
  const ch = cand.change;
  return { ...ans,
    edits: ch.edits?.length ? [...(ans.edits || []), ...ch.edits.map((e) => ({ ...e, t, ...(why ? { why } : {}) }) as Edit)] : ans.edits,
    alignment: ch.alignment ? { ...(ans.alignment || {}), ...ch.alignment } : ans.alignment,
    // candidate decisions (boundary / no boundary, a partition along drawn lines): the topology is solved again with them
    overrides: ch.overrides?.length ? [...(ans.overrides || []), ...ch.overrides] : ans.overrides };
}

export function simulate(issue: GeometryIssue | null, cand: Candidate, c: Coordinated, ans: Answers, base: { project: Project; m: Metrics }): Assessment {
  const zero = { rooms: 0, unexplained: 0, duplicates: 0, outside: 0, errors: 0, noAccess: 0 };
  if (cand.id === KEEP) return { candidate: KEEP, valid: true, applied: 0, skipped: [], delta: zero, newContradictions: [], resolves: false, improves: false, summary: 'no change' };
  let p: Project;
  try { p = buildProject(c, withCandidate(ans, cand), base.project.settings); }
  catch (e) { return { candidate: cand.id, valid: false, why: 'the model could not be rebuilt', applied: 0, skipped: [], delta: zero, newContradictions: [], resolves: false, improves: false, summary: 'invalid: the model could not be rebuilt' }; }
  const ownEdits = cand.change.edits?.length || 0;
  if (!ownEdits && !cand.change.overrides?.length && !cand.change.alignment) return { candidate: cand.id, valid: false, why: 'no change', applied: 0, skipped: [], delta: zero, newContradictions: [], resolves: false, improves: false, summary: 'invalid: no change' };
  const applied = (p.corrections?.count ?? 0) - (base.project.corrections?.count ?? 0);
  const m = metrics(p), b = base.m;
  // access: rooms that were there before and lose their access count against the candidate; rooms it creates are reported
  const baseIds = new Set(base.project.building.spaces.map((s) => s.id));
  const lost = [...m.noAccess].filter((id) => baseIds.has(id) && !b.noAccess.has(id)).length, newNoAccess = [...m.noAccess].filter((id) => !baseIds.has(id)).length;
  const delta = { rooms: m.rooms - b.rooms, unexplained: m.unexplained - b.unexplained, duplicates: m.duplicates - b.duplicates, outside: m.outside - b.outside, errors: m.errors - b.errors, noAccess: lost };
  // findings only about rooms the candidate itself creates (name it, set its category) are not contradictions
  const aboutNew = (fd: Project['findings'][number]) => !!fd.spaceIds?.length && fd.spaceIds.every((id) => !baseIds.has(id));
  const newContradictions = [...new Set(p.findings.filter((fd) => !fd.resolved && fd.severity !== 'info' && !b.codes.has(fd.code) && !aboutNew(fd)).map((fd) => fd.code))];
  const resolves = !!issue && !geometryIssues(p).some((i) => i.id === issue.id);
  // an edit that did not apply leaves the model as it was: the candidate is invalid
  const skipped = applied < ownEdits ? [`${ownEdits - applied} of its ${ownEdits} edits could not be applied`] : [];
  const valid = !skipped.length && m.errors <= b.errors;
  const worse = delta.unexplained > 0.5 || delta.duplicates > 0 || delta.outside > 0 || delta.errors > 0 || delta.noAccess > 0 || newContradictions.length > 0;
  const better = resolves || delta.unexplained < -0.5 || delta.duplicates < 0 || delta.outside < 0;
  const fmt = (x: number, u = '') => (x > 0 ? '+' : '') + (Math.abs(x) < 0.05 ? '0' : u ? x.toFixed(1) : String(Math.round(x))) + u;
  const summary = !valid ? `invalid: ${skipped[0] || 'adds an error'}`
    : [`rooms ${fmt(delta.rooms)}`, `unexplained ${fmt(delta.unexplained, ' m²')}`, delta.duplicates && `overlaps ${fmt(delta.duplicates)}`, delta.outside && `outside ${fmt(delta.outside)}`,
       delta.noAccess && `rooms losing access ${fmt(delta.noAccess)}`, newNoAccess && `${newNoAccess} new room${newNoAccess > 1 ? 's' : ''} without a door or passage`, newContradictions.length && `new findings: ${newContradictions.join(', ')}`, resolves ? 'issue resolved' : 'issue remains'].filter(Boolean).join('; ');
  return { candidate: cand.id, valid, ...(valid ? {} : { why: skipped[0] || 'adds an error' }), applied, skipped, delta, newContradictions, resolves, improves: valid && better && !worse, summary };
}

export interface Investigation { issue: GeometryIssue; candidates: Candidate[]; assessments: Map<string, Assessment> }

// one issue: its candidates and their measured effects (invalid candidates are dropped, keep is always there)
export function investigateIssue(issue: GeometryIssue, p: Project, c: Coordinated, ans: Answers, base = { project: p, m: metrics(p) }): Investigation {
  const assessments = new Map<string, Assessment>(), candidates: Candidate[] = [];
  for (const cand of geometryCandidates(issue, p, c, ans)) {
    const a = simulate(issue, cand, c, ans, base);
    if (!a.valid) continue;
    assessments.set(cand.id, a); candidates.push(cand);
  }
  return { issue, candidates, assessments };
}

// Validate a decision against the current local model (brief section 8): the revision must be current, the issue must
// still exist, and the candidate id must be one code generates now for that issue. Returns the candidate or the reason.
export function validateDecision(d: { issue: string; candidate: string; revision: string }, p: Project, c: Coordinated, ans: Answers): { ok: true; issue: GeometryIssue; candidate: Candidate } | { ok: false; why: string } {
  if (d.revision !== modelRevision(p)) return { ok: false, why: 'stale revision: the model changed since the decision' };
  const issue = geometryIssues(p).find((i) => i.id === d.issue); if (!issue) return { ok: false, why: 'unknown or resolved issue' };
  const cand = geometryCandidates(issue, p, c, ans).find((x) => x.id === d.candidate); if (!cand) return { ok: false, why: 'unknown candidate' };
  return { ok: true, issue, candidate: cand };
}
