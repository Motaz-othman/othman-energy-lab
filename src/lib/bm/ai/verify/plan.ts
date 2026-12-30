// Engineering skills and a dependency-aware investigation plan (brief section 12). A room's unresolved issues are kept
// apart from its classification state: every relevant skill runs for a room, deterministic checks first, then the
// skills a decision depends on (the room's extent before its function), and one model call serves the issues that the
// same evidence resolves (skills sharing a model skill are grouped). The five existing verifier skills and the geometry
// skill meet the contract; deterministic skills are code (no model call).
import type { Project, Space } from '../../types';
import type { SkillId } from './skills';
import type { IssueType, GeometryIssue } from '../geometry/issues';
import type { Suspicion } from './checks';

export type Trigger = IssueType | 'unclassified' | 'unconfirmed' | 'untagged' | 'area' | 'access' | 'shape' | 'size-tag' | 'several-names' | 'same-number' | 'vertical' | 'thermal';
export type EvidenceType = 'facts' | 'geometry' | 'neighbours' | 'coverage' | 'labels' | 'vertical' | 'image';
export type ToolId = 'decide' | 'get_rooms' | 'get_entities';
export interface EngineeringSkill {
  id: string; version: string; title: string;
  triggers: Trigger[]; dependencies: string[]; requiredEvidence: EvidenceType[]; allowedTools: ToolId[];
  model: SkillId | null;          // the verifier skill that executes it (null: deterministic code)
}

export const SKILL_REGISTRY: EngineeringSkill[] = [
  { id: 'thermal-validation', version: '1', title: 'Thermal validation', triggers: ['thermal', 'adjacency-conflict'], dependencies: [], requiredEvidence: ['geometry'], allowedTools: [], model: null },
  { id: 'floor-registration', version: '1', title: 'Floor registration and vertical continuity', triggers: ['floor-misalignment', 'shaft-conflict', 'vertical'], dependencies: [], requiredEvidence: ['vertical'], allowedTools: ['decide'], model: 'vertical' },
  { id: 'wall-opening', version: '1', title: 'Wall and opening interpretation', triggers: ['false-wall', 'missing-wall', 'incorrect-opening'], dependencies: [], requiredEvidence: ['geometry'], allowedTools: ['decide'], model: 'geometry' },
  { id: 'missing-space', version: '1', title: 'Missing-space recovery', triggers: ['missing-space', 'coverage-gap', 'duplicate-space', 'outside-footprint'], dependencies: ['wall-opening'], requiredEvidence: ['coverage', 'labels'], allowedTools: ['decide'], model: 'geometry' },
  { id: 'topology', version: '1', title: 'Spatial topology and boundaries', triggers: ['merged-space', 'split-space', 'incorrect-boundary', 'several-names', 'size-tag', 'same-number', 'access', 'shape'], dependencies: ['wall-opening', 'missing-space'], requiredEvidence: ['geometry', 'neighbours'], allowedTools: ['decide'], model: 'boundary' },
  { id: 'functional-separation', version: '1', title: 'Functional separation', triggers: ['virtual-division'], dependencies: ['topology'], requiredEvidence: ['geometry', 'labels'], allowedTools: ['decide'], model: 'geometry' },
  { id: 'label-association', version: '1', title: 'Label association', triggers: ['untagged', 'same-number'], dependencies: ['topology'], requiredEvidence: ['labels', 'neighbours'], allowedTools: ['decide', 'get_entities'], model: 'space-identification' },
  { id: 'classification', version: '1', title: 'Engineering classification and conditioning', triggers: ['unclassified', 'unconfirmed', 'area'], dependencies: ['topology', 'label-association'], requiredEvidence: ['facts', 'neighbours'], allowedTools: ['decide'], model: 'name-reading' },
];
const byId = new Map(SKILL_REGISTRY.map((s) => [s.id, s]));

// the skills a set of triggers needs, in an order that respects dependencies (deterministic first, then by dependency
// depth), each once; skills that a needed skill depends on are included only when they are themselves triggered
export function planFor(triggers: Trigger[]): EngineeringSkill[] {
  const need = SKILL_REGISTRY.filter((s) => s.triggers.some((t) => triggers.includes(t)));
  const depth = (s: EngineeringSkill, seen = new Set<string>()): number => { if (seen.has(s.id)) return 0; seen.add(s.id); return s.dependencies.reduce((m, d) => Math.max(m, 1 + depth(byId.get(d)!, seen)), 0); };
  return need.sort((a, b) => (a.model === null ? 0 : 1) - (b.model === null ? 0 : 1) || depth(a) - depth(b) || SKILL_REGISTRY.indexOf(a) - SKILL_REGISTRY.indexOf(b));
}

// one room: its triggers from classification state, independent doubts and geometric issues; the plan; and the model
// calls it needs (one per distinct verifier skill, in plan order)
export function roomPlan(s: Space, doubts: Suspicion[], issues: GeometryIssue[], o: { thermal?: boolean } = {}) {
  const t = new Set<Trigger>();
  if (s.category === 'other') t.add('unclassified');
  else if (s.st?.category === 'assumed') t.add('unconfirmed');
  if (!s.number && !s.name.trim()) t.add('untagged');
  for (const d of doubts) t.add(d.code as Trigger);
  for (const i of issues) if (i.spaceIds.includes(s.id)) t.add(i.type);
  if (o.thermal) t.add('thermal');
  const plan = planFor([...t]);
  const calls: SkillId[] = []; for (const k of plan) if (k.model && !calls.includes(k.model)) calls.push(k.model);
  return { triggers: [...t], plan: plan.map((k) => k.id), deterministic: plan.filter((k) => !k.model).map((k) => k.id), calls };
}

// the whole project: rooms with more than one skill, and the total model calls if each distinct skill per room were a call
export function projectPlan(p: Project, doubtsOf: (s: Space) => Suspicion[], issues: GeometryIssue[]) {
  const rooms = p.building.spaces.map((s) => ({ id: s.id, ...roomPlan(s, doubtsOf(s), issues) })).filter((r) => r.plan.length);
  return { rooms, multiSkill: rooms.filter((r) => r.plan.length > 1).length, calls: rooms.reduce((t, r) => t + r.calls.length, 0) };
}
