// The architectural reasoning loop (brief section 9) and applying a selected correction (section 8).
//
//   for each issue: evidence and candidates (local) → simulate and validate each (local) → a decision (AI, engineer, or
//   a rule when one candidate alone resolves the issue without side effects) → verify the selected candidate again
//   against the current model → propose it, or register the issue as unresolved.
//
// Bounded: a maximum number of issues and a time budget. The unchanged state is always a candidate. Consequential
// corrections (adding, deleting or dividing rooms, moving a storey) are only proposed: they are applied after the
// engineer confirms them, with the edit recording why it was selected; undo is the ordinary edit undo.
import type { Project } from '../../types';
import type { Coordinated } from '../../coordinate';
import type { Answers } from '../../build';
import { modelRevision } from '../verify/fingerprint';
import { retrieveEvidence } from '../retrieval/retrieve';
import { geometryIssues, type GeometryIssue } from './issues';
import { KEEP, type Candidate } from './candidates';
import { investigateIssue, metrics, simulate, validateDecision, withCandidate, type Assessment, type Investigation } from './simulate';

export interface GeometryDecision { issue: string; candidate: string; revision: string; confidence: number; reason: string; by: 'ai' | 'engineer' | 'rule' }
export type ApplyResult =
  | { status: 'applied'; answers: Answers; candidate: Candidate; assessment: Assessment }
  | { status: 'needs-confirmation'; candidate: Candidate; assessment: Assessment }
  | { status: 'kept' }
  | { status: 'rejected'; why: string };

export function applyGeometryDecision(d: GeometryDecision, p: Project, c: Coordinated, ans: Answers, o: { confirmed?: boolean; now?: number } = {}): ApplyResult {
  const v = validateDecision(d, p, c, ans); if (!v.ok) return { status: 'rejected', why: v.why };
  if (v.candidate.id === KEEP) return { status: 'kept' };
  if (!(d.confidence >= 0 && d.confidence <= 1)) return { status: 'rejected', why: 'confidence' };
  const a = simulate(v.issue, v.candidate, c, ans, { project: p, m: metrics(p) });
  if (!a.valid) return { status: 'rejected', why: a.why || 'invalid candidate' };
  // a model's or a rule's choice must leave the model better on the checks; the engineer may accept any valid candidate
  if (d.by !== 'engineer' && !a.improves) return { status: 'rejected', why: 'does not improve the model: ' + a.summary };
  if (v.candidate.consequential && !o.confirmed) return { status: 'needs-confirmation', candidate: v.candidate, assessment: a };
  const answers = withCandidate(ans, v.candidate, { by: d.by === 'engineer' ? 'engineer' : 'ai', issue: d.issue, candidate: d.candidate, reason: d.reason.slice(0, 200), confidence: d.confidence, confirmed: !!o.confirmed }, o.now);
  return { status: 'applied', answers, candidate: v.candidate, assessment: a };
}

// the verification items for geometric issues: one line of facts per issue and the candidate ids as its options
export interface GeometryItem { id: string; kind: 'geometry'; options: string[]; issue: string; text: string }
export function geometryItems(invs: Investigation[], start = 1, evidenceOf?: (issue: GeometryIssue) => string[]): GeometryItem[] {
  return invs.filter((v) => v.candidates.length >= 2).map((v, k) => {
    const id = 'G' + (start + k);
    const cands = v.candidates.map((cd) => `${cd.id}: ${cd.label} → ${v.assessments.get(cd.id)!.summary}`).join(' || ');
    const labels = v.issue.labels?.length ? ` | labels: ${[...new Set(v.issue.labels)].slice(0, 6).join(', ')}` : '';
    const ev = evidenceOf?.(v.issue) || [], evidence = ev.length ? ` | evidence: ${ev.join('; ').replace(/[|\n]/g, ' ')}` : '';
    return { id, kind: 'geometry', issue: v.issue.id, options: v.candidates.map((cd) => cd.id), text: `${id} | geometry | ${v.issue.type} | ${v.issue.message.replace(/[|\n]/g, ' ')}${labels}${evidence} | candidates: ${cands} | options: ${v.candidates.map((cd) => cd.id).join(', ')}` };
  });
}

const PRIORITY: GeometryIssue['type'][] = ['missing-space', 'duplicate-space', 'outside-footprint', 'merged-space', 'split-space', 'floor-misalignment', 'coverage-gap', 'incorrect-boundary', 'false-wall', 'missing-wall', 'incorrect-opening', 'shaft-conflict', 'adjacency-conflict', 'virtual-division'];
export interface LoopResult {
  revision: string;
  investigated: number; deferred: number;
  items: GeometryItem[];               // the investigations offered to the agent (two or more candidates each)
  proposals: { issue: GeometryIssue; candidate: Candidate; assessment: Assessment; decision: GeometryDecision; needsConfirmation: boolean }[];
  unresolved: { issue: GeometryIssue; why: string }[];
}
export interface LoopOptions {
  maxIssues?: number; timeMs?: number; now?: () => number;
  // the architectural agent: decides items (by id) among their options. Absent: only unambiguous rule decisions.
  decide?: (items: GeometryItem[]) => Promise<{ item: string; option: string; confidence: number; reason: string }[]>;
}

export async function reasoningLoop(p: Project, c: Coordinated, ans: Answers, o: LoopOptions = {}): Promise<LoopResult> {
  const now = o.now || Date.now, t0 = now(), revision = modelRevision(p), base = { project: p, m: metrics(p) };
  // most consequential first: missing and doubled floor area, then divisions; inferred divisions last
  const all = geometryIssues(p).sort((x, y) => PRIORITY.indexOf(x.type) - PRIORITY.indexOf(y.type)), max = o.maxIssues ?? 20;
  const res: LoopResult = { revision, investigated: 0, deferred: 0, items: [], proposals: [], unresolved: [] };
  const invs: Investigation[] = [];
  for (const issue of all) {
    if (res.investigated >= max || now() - t0 > (o.timeMs ?? 20000)) { res.deferred++; continue; }
    const inv = investigateIssue(issue, p, c, ans, base); res.investigated++;
    if (inv.candidates.length < 2) { res.unresolved.push({ issue, why: 'no supported alternative to the current model' }); continue; }
    invs.push(inv);
  }
  const propose = (inv: Investigation, d: GeometryDecision) => {
    const r = applyGeometryDecision(d, p, c, ans, { confirmed: false });
    if (r.status === 'needs-confirmation' || r.status === 'applied') res.proposals.push({ issue: inv.issue, candidate: r.candidate, assessment: r.assessment, decision: d, needsConfirmation: r.status === 'needs-confirmation' });
    else if (r.status === 'kept') res.unresolved.push({ issue: inv.issue, why: 'kept as it is' });
    else res.unresolved.push({ issue: inv.issue, why: r.why });
  };
  // issue-specific evidence (retrieval): nearby labels, neighbours, this project's decisions, the category card
  const evidenceOf = (i: GeometryIssue) => retrieveEvidence(p, ans, { roomId: i.spaceIds[0], region: i.region, floorId: i.floorId, issueType: i.type, tokenBudget: 120 }).map((e) => e.text);
  const items = res.items = geometryItems(invs, 1, evidenceOf), byItem = new Map(items.map((it) => [it.id, it]));
  if (o.decide) {
    const decisions = await o.decide(items);
    const done = new Set<string>();
    for (const d of decisions) {
      const it = byItem.get(d.item); if (!it || done.has(it.id) || !it.options.includes(d.option)) continue;
      done.add(it.id);
      propose(invs.find((v) => v.issue.id === it.issue)!, { issue: it.issue, candidate: d.option, revision, confidence: d.confidence, reason: d.reason, by: 'ai' });
    }
    for (const it of items) if (!done.has(it.id)) res.unresolved.push({ issue: invs.find((v) => v.issue.id === it.issue)!.issue, why: 'no decision' });
  } else for (const inv of invs) {
    // a rule decides only when exactly one candidate resolves the issue and improves the model; otherwise unresolved
    const good = inv.candidates.filter((cd) => { const a = inv.assessments.get(cd.id)!; return a.resolves && a.improves; });
    if (good.length === 1) propose(inv, { issue: inv.issue.id, candidate: good[0].id, revision, confidence: 0.6, reason: 'the only alternative that resolves the issue without side effects', by: 'rule' });
    else res.unresolved.push({ issue: inv.issue, why: good.length ? 'several alternatives resolve it; the evidence does not tell them apart' : 'no alternative resolves it without side effects' });
  }
  return res;
}
