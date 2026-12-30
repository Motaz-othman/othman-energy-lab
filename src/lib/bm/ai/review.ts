// Background verification: the review queue (browser side, deterministic). Code decides which rooms need a second look
// and what the possible answers are; the verification agent only chooses among those answers, and code applies the choice.
// What an item carries is compact and text only: room number and name, area, proportions, the categories the name could
// mean, and the neighbouring rooms with the length of wall shared and the kind of opening in it. No coordinates, no
// linework. A drawing extract (image) is sent only for items the agent cannot decide from these facts, and only when the
// engineer allowed extracts.
import type { Answers } from '../build';
import { resolveEngineeringValue } from '../provenance';
import type { Edit } from '../arch/edit';
import { ALL_CATEGORIES, categoryById, classifySpace } from '../classify';
import type { Project, RawImport, Space } from '../types';
import { context, suspicions, extent, type Suspicion } from './verify/checks';
import { selectSkill, SKILLS, type SkillId } from './verify/skills';
import { geometryRow } from './verify/evidence';
import { CONDITIONING_LABEL, type Conditioning } from '../types';
import { calibrated, type Calibration } from './calibrate';
import { roomPlan } from './verify/plan';

export type ItemKind = 'classify' | 'confirm' | 'untagged' | 'suspect';
export interface Neighbour { ref: string; number: string; name: string; category: string; shared: number; via: 'door' | 'passage' | 'window' | 'wall' }
export interface ReviewItem {
  id: string;                 // I1, I2 … (opaque; maps to the room in the browser only)
  kind: ItemKind;
  room: string;               // space id
  facts: { number: string; name: string; floor: string; area: number; long: number; short: number; exterior: number; candidates: string[]; neighbours: Neighbour[] };
  options: string[];          // option ids the agent may choose: keep, category, name, merge:<ref>
  skill: SkillId;             // chosen by code from the kind of doubt
  doubts: Suspicion[];        // independent consistency checks this room fails
  geometry?: string;          // evidence level 1: simplified outline, openings, texts inside (local coordinates)
}
export interface Decision { item: string; option: string; category?: string; conditioning?: Conditioning; name?: string; confidence: number; reason: string; needsView?: boolean }

const r1 = (x: number) => Math.round(x * 10) / 10;
const UNNAMED = /^Unidentified space /;

// neighbours across interior walls, with the wall length shared and the strongest connection in it
function neighbours(s: Space, byId: Map<string, Space>, ref: (id: string) => string): Neighbour[] {
  const m = new Map<string, Neighbour>(), rank = { wall: 0, window: 1, door: 2, passage: 3 } as const;
  for (const f of s.surfaces) {
    if (f.kind !== 'wall' || f.boundary !== 'interior' || !f.adjacentSpaceId) continue;
    const o = byId.get(f.adjacentSpaceId); if (!o) continue;
    const v = f.vertices, len = v.length >= 2 ? Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]) : 0;
    const via = f.openings.reduce<Neighbour['via']>((b, x) => (rank[x.type] > rank[b] ? x.type : b), 'wall');
    const n = m.get(o.id) || { ref: ref(o.id), number: UNNAMED.test(o.name) ? '' : o.number || '', name: UNNAMED.test(o.name) ? '' : o.name, category: o.category, shared: 0, via: 'wall' as Neighbour['via'] };
    n.shared += len; if (rank[via] > rank[n.via]) n.via = via; m.set(o.id, n);
  }
  return [...m.values()].map((n) => ({ ...n, shared: r1(n.shared) })).sort((a, b) => b.shared - a.shared).slice(0, 6);
}

export interface Review { items: ReviewItem[]; rooms: Map<string, string>; refs: Map<string, string> }
// rooms already answered by the engineer are never queued; at most `max` items, untagged spaces by size first
export interface ReviewOptions { raw?: RawImport; suspects?: boolean }
export function buildReview(p: Project, answers: Answers, max = 500, opts: ReviewOptions = {}): Review {
  const sp = p.building.spaces, byId = new Map(sp.map((s) => [s.id, s]));
  const refs = new Map<string, string>(), rooms = new Map<string, string>(); let n = 0;
  const ref = (id: string) => { let r = refs.get(id); if (!r) { r = 'R' + ++n; refs.set(id, r); rooms.set(r, id); } return r; };
  const floors = new Map(p.building.floors.map((f) => [f.id, f.name]));
  const items: ReviewItem[] = [], cx = context(p);
  // a field the engineer decided is never put to the agent again; the room stays eligible for its other checks
  const decided = (s: Space, k: 'name' | 'category') => s.st?.[k] === 'confirmed' || !!answers.spaces?.[s.id]?.[k];
  // every item carries the checks its room fails, the skill those call for, and (for outline doubts) its geometry
  const item = (kind: ItemKind, s: Space, f: ReviewItem['facts'], options: string[], d = suspicions(s, cx)): ReviewItem => {
    const it: ReviewItem = { id: '', kind, room: s.id, facts: f, options, doubts: d, skill: 'name-reading' };
    it.skill = selectSkill(it);
    if (SKILLS[it.skill].firstEvidence === 'geometry') it.geometry = geometryRow(s, ref, opts.raw);
    return it;
  };
  const facts = (s: Space) => {
    const e = extent(s.rings[0] as [number, number][]);
    const exterior = s.surfaces.filter((f) => f.kind === 'wall' && f.boundary === 'exterior').reduce((t, f) => t + (f.vertices.length >= 2 ? Math.hypot(f.vertices[1][0] - f.vertices[0][0], f.vertices[1][1] - f.vertices[0][1]) : 0), 0);
    return { number: UNNAMED.test(s.name) ? '' : s.number || '', name: UNNAMED.test(s.name) ? '' : s.name, floor: floors.get(s.floorId) || '', area: r1(s.floorArea), long: r1(e.long), short: r1(e.short), exterior: r1(exterior), candidates: [] as string[], neighbours: neighbours(s, byId, ref) };
  };
  for (const s of sp) {
    if (s.floorArea < 0.5) continue;
    if (UNNAMED.test(s.name)) {
      if (decided(s, 'name')) continue;
      const f = facts(s);
      // an untagged space may be part of a neighbour (an alcove or a lobby open to it), or a room of its own (a corridor, a shaft)
      const merge = f.neighbours.filter((x) => x.via === 'passage' || (x.via === 'wall' && x.shared >= 0.5 * (2 * (f.long + f.short)))).map((x) => 'merge:' + x.ref);
      items.push(item('untagged', s, f, ['keep', 'name', ...merge]));
    } else if (decided(s, 'category')) {
      // category settled by the engineer: only an independent geometric doubt (a possible merge) is still checked
      const d = opts.suspects !== false ? suspicions(s, cx).filter((x) => x.merge) : [];
      if (d.length) { const f = facts(s); f.candidates = [s.category]; items.push(item('suspect', s, f, ['keep', ...d.map((x) => 'merge:' + ref(x.merge!))], d)); }
    } else if (s.category === 'other') {
      const f = facts(s); f.candidates = classifySpace(s.rawName || s.name).alternatives;
      items.push(item('classify', s, f, ['keep', 'category']));
    } else {
      // classified, but only from an abbreviation, or the name also matched other categories: worth a second look
      const c = classifySpace(s.rawName || s.name);
      if (c.cat.id === s.category && (c.score === 2 || (c.matched?.length || 0) > 1)) {
        const f = facts(s); f.candidates = c.matched || [s.category];
        items.push(item('confirm', s, f, ['keep', 'category']));
      } else if (opts.suspects !== false) {
        // a confident reading is still checked: if an independent consistency check disagrees, the room goes to the agent
        const d = suspicions(s, cx);
        if (d.length) { const f = facts(s); f.candidates = [s.category]; items.push(item('suspect', s, f, ['keep', 'category', ...d.filter((x) => x.merge).map((x) => 'merge:' + ref(x.merge!))], d)); }
      }
    }
  }
  const order = { classify: 0, untagged: 1, suspect: 2, confirm: 3 };   // doubted confident readings before mere confirmations
  items.sort((a, b) => (a.kind === b.kind ? b.facts.area - a.facts.area : order[a.kind] - order[b.kind]));
  const out = items.slice(0, max); out.forEach((it, i) => { it.id = 'I' + (i + 1); ref(it.room); });
  return { items: out, rooms, refs };
}

// the request rows: one line per item, short field names (the system prompt explains them)
export function itemRows(rv: Review): string {
  return rv.items.map((it) => {
    const f = it.facts, nb = f.neighbours.map((x) => `${x.ref}(${[x.number, x.name].filter(Boolean).join(' ') || 'unnamed'}; ${x.category}; ${x.shared} m; ${x.via})`).join(', ');
    return `${it.id} ${it.kind} ${rv.refs.get(it.room)} | no:${f.number || '-'} | name:${f.name || '-'} | floor:${f.floor || '-'} | ${f.area} m2, ${f.long} x ${f.short} m, exterior wall ${f.exterior} m${f.candidates.length ? ` | name could mean: ${f.candidates.join('/')}` : ''}${it.kind === 'confirm' || it.kind === 'suspect' ? ` | read as: ${it.facts.candidates[0]}` : ''}${it.doubts.length ? ` | doubt: ${it.doubts.map((d) => d.text).join('; ')}` : ''} | next to: ${nb || 'none'}${it.geometry ? ' | ' + it.geometry : ''} | options: ${it.options.join(' ')}`;
  }).join('\n');
}

// checks one decision against its item; returns why it is refused, or null
export function checkDecision(d: Decision, rv: Review): string | null {
  const it = rv.items.find((x) => x.id === d.item); if (!it) return 'unknown item';
  if (!it.options.includes(d.option)) return 'option not offered';
  if (!(d.confidence >= 0 && d.confidence <= 1)) return 'confidence';
  if (d.category !== undefined && (categoryById(d.category).id !== d.category)) return 'category';
  if (d.conditioning !== undefined && !Object.hasOwn(CONDITIONING_LABEL, d.conditioning)) return 'conditioning';
  if (d.option === 'category' && !d.category) return 'category missing';
  if (d.option === 'name' && (!d.name || !d.name.trim() || d.name.length > 40 || /[<>\x00-\x1f]/.test(d.name) || !d.category)) return 'name';
  return null;
}

export interface Plan { auto: { room: string; change: { name?: string; category?: string; conditioning?: Conditioning }; reason: string; confidence: number; skill?: string; calibrated?: number }[]; merges: { rooms: [string, string]; reason: string; confidence: number }[]; ask: { room: string; decision: Decision }[]; views: string[]; conflicts: { room: string; field: 'name' | 'category' | 'conditioning'; current: string; proposed: string; reason: string }[] }
// what to do with the decisions: confident names and categories are applied at once (one undoable step); merges change
// geometry and always wait for the engineer; unsure decisions become questions; "needs a view" items are listed
// with a calibration, the rule compares the calibrated probability of being right (threshold 0.7: without history this is
// about the stated 0.79, and it moves with the skill's confirmed record); without one, the stated confidence (0.75)
// blocked: rooms whose extent is still in question (an open geometric issue): their function depends on it (brief 12:
// extent before function), so a decision on them is never applied automatically; it is asked
export function planDecisions(ds: Decision[], rv: Review, sp: Map<string, Space>, threshold?: number, cal?: Calibration, blocked?: Set<string>): Plan {
  const plan: Plan = { auto: [], merges: [], ask: [], views: [], conflicts: [] };
  const seen = new Set<string>();
  for (const d of ds) {
    if (checkDecision(d, rv) || seen.has(d.item)) continue; seen.add(d.item);
    const it = rv.items.find((x) => x.id === d.item)!;
    if (d.needsView) { plan.views.push(it.id); continue; }
    if (d.option === 'keep') continue;
    if (d.option.startsWith('merge:')) {
      const other = rv.rooms.get(d.option.slice(6)), a = sp.get(it.room), b = other ? sp.get(other) : undefined;
      if (a && b) plan.merges.push({ rooms: [a.source.file + '|' + a.source.entity, b.source.file + '|' + b.source.entity], reason: d.reason, confidence: d.confidence });
      continue;
    }
    const proposed: Plan['auto'][number]['change'] = {};
    if (d.option === 'name') proposed.name = d.name!.trim();
    if (d.category) proposed.category = d.category;
    if (d.conditioning) proposed.conditioning = d.conditioning;
    // each field is resolved against its current provenance: an AI inference never replaces an engineer or drawing
    // value; a disagreement with one is reported as a conflict for the engineer, not applied
    const s = sp.get(it.room), change: Plan['auto'][number]['change'] = {};
    for (const k of ['name', 'category', 'conditioning'] as const) {
      const v = proposed[k]; if (v === undefined) continue;
      if (!s) { (change as any)[k] = v; continue; }
      const r = resolveEngineeringValue<string>(s[k], s.st?.[k] ?? 'assumed', v, 'ai-inferred', d.reason);
      if (r.accepted) (change as any)[k] = v;
      else if (r.conflict) plan.conflicts.push({ room: it.room, field: k, current: String(s[k]), proposed: String(v), reason: d.reason });
    }
    if (!Object.keys(change).length) continue;
    const p = cal ? calibrated(cal, it.skill, d.confidence) : d.confidence;
    if (p >= (threshold ?? (cal ? 0.7 : 0.75)) && !blocked?.has(it.room)) plan.auto.push({ room: it.room, change, reason: d.reason, confidence: d.confidence, skill: it.skill, ...(cal ? { calibrated: +p.toFixed(3) } : {}) });
    else plan.ask.push({ room: it.room, decision: { ...d, name: change.name ?? (d.option === 'name' ? undefined : d.name), category: change.category, conditioning: change.conditioning } });
  }
  return plan;
}

// applies the confident part to a copy of the answers, as AI inferences (answers.ai), never as the engineer's own answers
// (answers.spaces); fields the engineer has decided since the proposal are checked again and left alone. Merges are added
// only when approved.
export function applyPlan(answers: Answers, plan: Plan, approvedMerges: Set<number> = new Set()): Answers {
  const a: Answers = structuredClone(answers);
  for (const x of plan.auto) {
    const mine = a.spaces?.[x.room] || {}, keep: Plan['auto'][number]['change'] = {};
    for (const [k, v] of Object.entries(x.change) as [keyof typeof x.change, string][]) {
      const r = resolveEngineeringValue<string | undefined>(mine[k], mine[k] !== undefined ? 'confirmed' : 'missing', v, 'ai-inferred');
      if (r.accepted) (keep as any)[k] = v;
    }
    if (Object.keys(keep).length) (a.ai ||= {})[x.room] = { ...(a.ai?.[x.room] || {}), ...keep, reason: x.reason.slice(0, 300), confidence: x.confidence, ...(x.skill ? { skill: x.skill } : {}) };
  }
  const t = Date.now();
  plan.merges.forEach((m, i) => { if (approvedMerges.has(i)) (a.edits ||= []).push({ op: 'merge', rooms: m.rooms, t: t + i } as Edit); });
  return a;
}

export const CATEGORY_CODES = ALL_CATEGORIES.map((c) => c.id);
export const CONDITIONING_CODES = Object.keys(CONDITIONING_LABEL);

// rooms whose function waits for their extent: the engineering plan of each room (verify/plan.ts) with its open
// geometric issues includes a topology or missing-space skill, on which classification depends
export function extentBlocked(p: Project, issues: { spaceIds: string[]; type: string }[]): Set<string> {
  const out = new Set<string>();
  for (const s of p.building.spaces) { const own = issues.filter((i) => i.spaceIds.includes(s.id)); if (!own.length) continue;
    const r = roomPlan(s, [], own as any); if (r.plan.some((k) => k === 'topology' || k === 'missing-space' || k === 'functional-separation')) out.add(s.id); }
  return out;
}
