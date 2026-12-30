// Background verification: the review queue (browser side, deterministic). Code decides which rooms need a second look
// and what the possible answers are; the verification agent only chooses among those answers, and code applies the choice.
// What an item carries is compact and text only: room number and name, area, proportions, the categories the name could
// mean, and the neighbouring rooms with the length of wall shared and the kind of opening in it. No coordinates, no
// linework. A drawing extract (image) is sent only for items the agent cannot decide from these facts, and only when the
// engineer allowed extracts.
import type { Answers } from '../build';
import type { Edit } from '../arch/edit';
import { ALL_CATEGORIES, categoryById, classifySpace } from '../classify';
import type { Project, Space } from '../types';
import { CONDITIONING_LABEL, type Conditioning } from '../types';

export type ItemKind = 'classify' | 'confirm' | 'untagged';
export interface Neighbour { ref: string; number: string; name: string; category: string; shared: number; via: 'door' | 'passage' | 'window' | 'wall' }
export interface ReviewItem {
  id: string;                 // I1, I2 … (opaque; maps to the room in the browser only)
  kind: ItemKind;
  room: string;               // space id
  facts: { number: string; name: string; floor: string; area: number; long: number; short: number; exterior: number; candidates: string[]; neighbours: Neighbour[] };
  options: string[];          // option ids the agent may choose: keep, category, name, merge:<ref>
}
export interface Decision { item: string; option: string; category?: string; conditioning?: Conditioning; name?: string; confidence: number; reason: string; needsView?: boolean }

const r1 = (x: number) => Math.round(x * 10) / 10;
const UNNAMED = /^Unidentified space /;

// oriented extent of a ring: long and short side of the smallest rotated rectangle over its edge directions
function extent(ring: [number, number][]): { long: number; short: number } {
  let best = { a: Infinity, long: 0, short: 0 };
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k], q = ring[(k + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-6) continue;
    const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of ring) { const a = v[0] * ux + v[1] * uy, b = -v[0] * uy + v[1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const A = (a1 - a0) * (b1 - b0); if (A < best.a) best = { a: A, long: Math.max(a1 - a0, b1 - b0), short: Math.min(a1 - a0, b1 - b0) };
  }
  return { long: best.long, short: best.short };
}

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
export function buildReview(p: Project, answers: Answers, max = 150): Review {
  const sp = p.building.spaces, byId = new Map(sp.map((s) => [s.id, s]));
  const refs = new Map<string, string>(), rooms = new Map<string, string>(); let n = 0;
  const ref = (id: string) => { let r = refs.get(id); if (!r) { r = 'R' + ++n; refs.set(id, r); rooms.set(r, id); } return r; };
  const floors = new Map(p.building.floors.map((f) => [f.id, f.name]));
  const items: ReviewItem[] = [];
  const answered = (s: Space) => { const a = answers.spaces?.[s.id]; return !!(a && (a.category || a.name)); };
  const facts = (s: Space) => {
    const e = extent(s.rings[0] as [number, number][]);
    const exterior = s.surfaces.filter((f) => f.kind === 'wall' && f.boundary === 'exterior').reduce((t, f) => t + (f.vertices.length >= 2 ? Math.hypot(f.vertices[1][0] - f.vertices[0][0], f.vertices[1][1] - f.vertices[0][1]) : 0), 0);
    return { number: UNNAMED.test(s.name) ? '' : s.number || '', name: UNNAMED.test(s.name) ? '' : s.name, floor: floors.get(s.floorId) || '', area: r1(s.floorArea), long: r1(e.long), short: r1(e.short), exterior: r1(exterior), candidates: [] as string[], neighbours: neighbours(s, byId, ref) };
  };
  for (const s of sp) {
    if (answered(s) || s.floorArea < 0.5) continue;
    if (UNNAMED.test(s.name)) {
      const f = facts(s);
      // an untagged space may be part of a neighbour (an alcove or a lobby open to it), or a room of its own (a corridor, a shaft)
      const merge = f.neighbours.filter((x) => x.via === 'passage' || (x.via === 'wall' && x.shared >= 0.5 * (2 * (f.long + f.short)))).map((x) => 'merge:' + x.ref);
      items.push({ id: '', kind: 'untagged', room: s.id, facts: f, options: ['keep', 'name', ...merge] });
    } else if (s.category === 'other') {
      const f = facts(s); f.candidates = classifySpace(s.rawName || s.name).alternatives;
      items.push({ id: '', kind: 'classify', room: s.id, facts: f, options: ['keep', 'category'] });
    } else {
      // classified, but only from an abbreviation, or the name also matched other categories: worth a second look
      const c = classifySpace(s.rawName || s.name);
      if (c.cat.id === s.category && (c.score === 2 || (c.matched?.length || 0) > 1)) {
        const f = facts(s); f.candidates = c.matched || [s.category];
        items.push({ id: '', kind: 'confirm', room: s.id, facts: f, options: ['keep', 'category'] });
      }
    }
  }
  const order = { classify: 0, untagged: 1, confirm: 2 };
  items.sort((a, b) => (a.kind === b.kind ? b.facts.area - a.facts.area : order[a.kind] - order[b.kind]));
  const out = items.slice(0, max); out.forEach((it, i) => { it.id = 'I' + (i + 1); ref(it.room); });
  return { items: out, rooms, refs };
}

// the request rows: one line per item, short field names (the system prompt explains them)
export function itemRows(rv: Review): string {
  return rv.items.map((it) => {
    const f = it.facts, nb = f.neighbours.map((x) => `${x.ref}(${[x.number, x.name].filter(Boolean).join(' ') || 'unnamed'}; ${x.category}; ${x.shared} m; ${x.via})`).join(', ');
    return `${it.id} ${it.kind} ${rv.refs.get(it.room)} | no:${f.number || '-'} | name:${f.name || '-'} | floor:${f.floor || '-'} | ${f.area} m2, ${f.long} x ${f.short} m, exterior wall ${f.exterior} m${f.candidates.length ? ` | name could mean: ${f.candidates.join('/')}` : ''}${it.kind === 'confirm' ? ` | read as: ${it.facts.candidates[0]}` : ''} | next to: ${nb || 'none'} | options: ${it.options.join(' ')}`;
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

export interface Plan { auto: { room: string; change: { name?: string; category?: string; conditioning?: Conditioning }; reason: string; confidence: number }[]; merges: { rooms: [string, string]; reason: string; confidence: number }[]; ask: { room: string; decision: Decision }[]; views: string[] }
// what to do with the decisions: confident names and categories are applied at once (one undoable step); merges change
// geometry and always wait for the engineer; unsure decisions become questions; "needs a view" items are listed
export function planDecisions(ds: Decision[], rv: Review, sp: Map<string, Space>, threshold = 0.75): Plan {
  const plan: Plan = { auto: [], merges: [], ask: [], views: [] };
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
    const change: Plan['auto'][number]['change'] = {};
    if (d.option === 'name') change.name = d.name!.trim();
    if (d.category) change.category = d.category;
    if (d.conditioning) change.conditioning = d.conditioning;
    if (d.confidence >= threshold) plan.auto.push({ room: it.room, change, reason: d.reason, confidence: d.confidence });
    else plan.ask.push({ room: it.room, decision: d });
  }
  return plan;
}

// applies the confident part to a copy of the answers; merges are added only when approved
export function applyPlan(answers: Answers, plan: Plan, approvedMerges: Set<number> = new Set()): Answers {
  const a: Answers = structuredClone(answers);
  for (const x of plan.auto) a.spaces[x.room] = { ...(a.spaces[x.room] || {}), ...x.change };
  const t = Date.now();
  plan.merges.forEach((m, i) => { if (approvedMerges.has(i)) (a.edits ||= []).push({ op: 'merge', rooms: m.rooms, t: t + i } as Edit); });
  return a;
}

export const CATEGORY_CODES = ALL_CATEGORIES.map((c) => c.id);
export const CONDITIONING_CODES = Object.keys(CONDITIONING_LABEL);
