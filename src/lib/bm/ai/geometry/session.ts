// One geometry investigation for the app (runs in the worker): build the model, run the bounded reasoning loop and
// return plain data. Without decisions the rule decides only unambiguous cases and the items for the agent are returned;
// with the agent's decisions (option ids per item) each decision is validated and simulated again before it is proposed.
import type { Coordinated } from '../../coordinate';
import { buildProject, type Answers } from '../../build';
import { DEFAULT_SETTINGS, type Settings, type Project } from '../../types';
import { reasoningLoop } from './investigate';
import type { Change } from './candidates';

export interface GeometryProposal {
  issue: string; type: string; message: string; candidate: string; label: string; summary: string; change: Change;
  needsConfirmation: boolean; by: 'ai' | 'engineer' | 'rule'; reason: string; confidence: number;
  // reliable: decided by the rule (the only alternative that resolves the issue and improves the model), changes no other
  // named room, and is a solver decision (undone by Undo): applied without asking
  auto: boolean;
}
export interface GeometrySession {
  revision: string; investigated: number; deferred: number;
  items: { id: string; kind: 'geometry'; options: string[]; text: string }[];
  proposals: GeometryProposal[];
  unresolved: { type: string; message: string; why: string }[];
}

export async function geometrySession(c: Coordinated, ans: Answers, settings: Settings = DEFAULT_SETTINGS, name?: string,
  decisions?: { item: string; option: string; confidence: number; reason: string }[], o: { maxIssues?: number; timeMs?: number } = {}, built?: Project): Promise<GeometrySession> {
  const p = built || buildProject(c, ans, settings, name);
  const r = await reasoningLoop(p, c, ans, { maxIssues: o.maxIssues ?? 20, timeMs: o.timeMs ?? 15000, ...(decisions ? { decide: async () => decisions } : {}) });
  return {
    revision: r.revision, investigated: r.investigated, deferred: r.deferred,
    items: r.items.map((it) => ({ id: it.id, kind: it.kind, options: it.options, text: it.text })),
    proposals: r.proposals.map((x) => ({ issue: x.issue.id, type: x.issue.type, message: x.issue.message, candidate: x.candidate.id, label: x.candidate.label, summary: x.assessment.summary,
      change: x.candidate.change, needsConfirmation: x.needsConfirmation, by: x.decision.by, reason: x.decision.reason, confidence: x.decision.confidence,
      auto: x.decision.by === 'rule' && !x.needsConfirmation && x.issue.type === 'incorrect-boundary' && !!x.candidate.change.overrides?.length && !x.candidate.change.edits?.length })),
    unresolved: r.unresolved.map((u) => ({ type: u.issue.type, message: u.issue.message, why: u.why })),
  };
}
