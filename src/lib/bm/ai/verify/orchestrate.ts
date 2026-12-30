// Autonomous verification run (browser side; the same code drives the evaluation harness). Progressive evidence:
//   round 1  every queued item with its facts (level 0; outline doubts already carry their geometry), batched by skill;
//   round 2  items the agent could not decide (needs a view, or confidence below 0.6) again with their simplified geometry
//            (level 1: outline, openings, texts inside);
//   round 3  items still undecided, as drawing extracts (level 2), only when the engineer allowed extracts.
// Answers already given for the same facts (decision cache, keyed by the facts, never by ids) are reused without a call.
// Every batch leaves a trace (skill, level, tokens, cache, time, cost, decisions, refusals): the run report shows what ran.
import type { Answers } from '../../build';
import type { Project, RawImport } from '../../types';
import { buildReview, itemRows, type Decision, type Review, type ReviewItem } from '../review';
import { geometryRow } from './evidence';
import type { SkillId } from './skills';
import { LIMITS } from '../limits';

export interface BatchTrace { round: number; skill: SkillId; level: 0 | 1 | 2; items: number; usd: number; in: number; out: number; cacheRead: number; cacheWrite: number; ms: number; decisions: number; rejected: number; error?: string }
export interface RunReport {
  items: number; byKind: Record<string, number>; bySkill: Record<string, number>;
  cached: number; escalated: { geometry: number; image: number }; batches: BatchTrace[];
  usd: number; tokens: { in: number; out: number; cacheRead: number; cacheWrite: number }; ms: number; failed?: string;
}
export interface SendResult { ok: boolean; status: number; decisions?: Decision[]; usd?: number; rejected?: number; trace?: { in?: number; out?: number; cacheRead?: number; cacheWrite?: number; ms?: number }; error?: string }
export interface DecisionCache { get(key: string): Decision | undefined; set(key: string, d: Decision): void }
export interface RunOptions {
  projectId: string; revision: string;
  send: (body: unknown) => Promise<SendResult>;
  raw?: RawImport; cache?: DecisionCache; maxItems?: number; batchSize?: number;
  extract?: (roomId: string) => Promise<{ mediaType: 'image/png' | 'image/jpeg'; data: string } | null>;   // only when extracts are allowed
  now?: () => number;
}

function fnv(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
// the cache key: the skill and the item's facts with its ids and neighbour refs taken out
export function cacheKey(it: ReviewItem, rv: Review): string {
  const row = itemRows({ ...rv, items: [it] }).replace(/^I\d+ /, '').replace(/\bR\d+\b/g, 'R');
  return it.skill + ':' + fnv(row);
}
const cacheable = (d: Decision) => !d.needsView && !d.option.startsWith('merge:') && d.confidence >= 0.75;

export function batches(rv: Review, items: ReviewItem[], size: number): { skill: SkillId; items: ReviewItem[] }[] {
  const by = new Map<SkillId, ReviewItem[]>(); for (const it of items) by.set(it.skill, [...(by.get(it.skill) || []), it]);
  const out: { skill: SkillId; items: ReviewItem[] }[] = [];
  for (const [skill, l] of by) {
    let cur: ReviewItem[] = [];
    for (const it of l) {   // a batch stays under the size and under the text limit
      const next = [...cur, it];
      if (cur.length && (next.length > size || itemRows({ ...rv, items: next }).length > LIMITS.reviewText)) { out.push({ skill, items: cur }); cur = [it]; } else cur = next;
    }
    if (cur.length) out.push({ skill, items: cur });
  }
  return out;
}

export function batchBody(rv: Review, items: ReviewItem[], skill: SkillId, level: 0 | 1 | 2, o: { projectId: string; revision: string }, images: { mediaType: string; data: string }[] = []) {
  return {
    consent: true, role: 'verifier', kind: 'quick', skill, level,
    project: o.projectId.replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local', revision: o.revision,
    requestId: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
    review: itemRows({ ...rv, items }).slice(0, LIMITS.reviewText), items: items.map((x) => ({ id: x.id, kind: x.kind, options: x.options })),
    ...(images.length ? { images } : {}),
  };
}

async function sendRound(rv: Review, rep: RunReport, final: Map<string, Decision>, o: Pick<RunOptions, 'send' | 'extract' | 'projectId' | 'revision'>, round: number, level: 0 | 1 | 2, items: ReviewItem[], sizeOf: number, withImages = false) {
  for (const b of batches(rv, items, sizeOf)) {
    if (rep.failed) return;
    let images: { mediaType: string; data: string }[] = [];
    if (withImages && o.extract) images = (await Promise.all(b.items.map((it) => o.extract!(it.room).catch(() => null)))).filter((x): x is NonNullable<typeof x> => !!x);
    const r = await o.send(batchBody(rv, b.items, b.skill, level, o, images)).catch(() => ({ ok: false, status: 0, error: 'AI check failed.' } as SendResult));
    const tr: BatchTrace = { round, skill: b.skill, level, items: b.items.length, usd: Number(r.usd) || 0, in: r.trace?.in || 0, out: r.trace?.out || 0, cacheRead: r.trace?.cacheRead || 0, cacheWrite: r.trace?.cacheWrite || 0, ms: r.trace?.ms || 0, decisions: r.decisions?.length || 0, rejected: r.rejected || 0 };
    if (!r.ok) { tr.error = r.error || 'AI check failed.'; rep.failed = tr.error; }
    rep.batches.push(tr); rep.usd += tr.usd;
    rep.tokens.in += tr.in; rep.tokens.out += tr.out; rep.tokens.cacheRead += tr.cacheRead; rep.tokens.cacheWrite += tr.cacheWrite;
    const ids = new Set(b.items.map((x) => x.id));
    for (const d of r.decisions || []) if (ids.has(d.item)) final.set(d.item, d);
  }
}

export async function runVerification(p: Project, answers: Answers, o: RunOptions): Promise<{ review: Review; decisions: Decision[]; report: RunReport }> {
  const now = o.now || Date.now, t0 = now();
  const rv = buildReview(p, answers, o.maxItems ?? 500, { raw: o.raw });
  const size = Math.max(1, Math.min(o.batchSize ?? 40, LIMITS.items));
  const rep: RunReport = { items: rv.items.length, byKind: {}, bySkill: {}, cached: 0, escalated: { geometry: 0, image: 0 }, batches: [], usd: 0, tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }, ms: 0 };
  for (const it of rv.items) { rep.byKind[it.kind] = (rep.byKind[it.kind] || 0) + 1; rep.bySkill[it.skill] = (rep.bySkill[it.skill] || 0) + 1; }
  const final = new Map<string, Decision>();
  const keys = new Map(rv.items.map((it) => [it.id, cacheKey(it, rv)]));
  const todo: ReviewItem[] = [];
  for (const it of rv.items) { const c = o.cache?.get(keys.get(it.id)!); if (c && it.options.includes(c.option)) { final.set(it.id, { ...c, item: it.id }); rep.cached++; } else todo.push(it); }

  const run = (round: number, level: 0 | 1 | 2, items: ReviewItem[], sizeOf: number, withImages = false) => sendRound(rv, rep, final, o, round, level, items, sizeOf, withImages);
  await run(1, 0, todo, size);
  // round 2: undecided or unsure items, with their geometry (items that already had it are not sent again at this level)
  const unsure = (it: ReviewItem) => { const d = final.get(it.id); return !d || d.needsView || d.confidence < 0.6; };
  const r2 = todo.filter((it) => unsure(it) && !it.geometry);
  if (r2.length && !rep.failed) {
    const ref = (id: string) => { let r = rv.refs.get(id); if (!r) { r = 'R' + (rv.refs.size + 1); rv.refs.set(id, r); rv.rooms.set(r, id); } return r; };
    const sp = new Map(p.building.spaces.map((s) => [s.id, s]));
    for (const it of r2) { const s = sp.get(it.room); if (s) it.geometry = geometryRow(s, ref, o.raw); }
    rep.escalated.geometry = r2.length;
    await run(2, 1, r2, size);
  }
  // round 3: still undecided and needing a look: drawing extracts, a few per request
  const r3 = o.extract ? todo.filter((it) => final.get(it.id)?.needsView) : [];
  if (r3.length && !rep.failed) { rep.escalated.image = r3.length; await run(3, 2, r3.slice(0, 3 * LIMITS.images), LIMITS.images, true); }
  if (o.cache) for (const it of rv.items) { const d = final.get(it.id); if (d && cacheable(d)) o.cache.set(keys.get(it.id)!, d); }
  rep.ms = now() - t0;
  return { review: rv, decisions: [...final.values()], report: rep };
}

// drawing extracts on request: the engineer allowed a look at the drawing for these items (level 2, a few per request)
export async function runExtracts(rv: Review, itemIds: string[], o: Pick<RunOptions, 'send' | 'extract' | 'projectId' | 'revision'>) {
  const rep: RunReport = { items: itemIds.length, byKind: {}, bySkill: {}, cached: 0, escalated: { geometry: 0, image: itemIds.length }, batches: [], usd: 0, tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 }, ms: 0 };
  const final = new Map<string, Decision>(), items = rv.items.filter((it) => itemIds.includes(it.id)).slice(0, 3 * LIMITS.images);
  await sendRound(rv, rep, final, o, 3, 2, items, LIMITS.images, true);
  return { decisions: [...final.values()], report: rep };
}

// a decision cache in browser storage: one per device, keyed by facts only (no project ids, no names beyond the hash)
export function storageCache(store: Pick<Storage, 'getItem' | 'setItem'> | null, key = 'bm-ai-decisions-v1', max = 3000): DecisionCache {
  let m: Record<string, Decision> = {};
  try { m = JSON.parse(store?.getItem(key) || '{}') || {}; } catch { m = {}; }
  let dirty = false;
  const save = () => { if (!dirty) return; dirty = false; const ks = Object.keys(m); if (ks.length > max) for (const k of ks.slice(0, ks.length - max)) delete m[k]; try { store?.setItem(key, JSON.stringify(m)); } catch { /* storage full: cache is optional */ } };
  return { get: (k) => m[k], set: (k, d) => { delete m[k]; m[k] = { ...d, item: '' }; dirty = true; queueMicrotask(save); } };
}

// one sentence for the chat, and the breakdown for its tooltip
export function reportLine(r: RunReport): { text: string; tip: string } {
  const sent = r.batches.reduce((t, b) => t + b.items, 0), calls = r.batches.length;
  const hit = r.tokens.cacheRead / Math.max(1, r.tokens.in + r.tokens.cacheRead + r.tokens.cacheWrite);
  const skills = Object.entries(r.bySkill).map(([k, v]) => `${k} ${v}`).join(', ');
  const tip = [`Rooms checked: ${r.items} (${Object.entries(r.byKind).map(([k, v]) => `${k} ${v}`).join(', ')})`, `Skills: ${skills}`,
    `Requests: ${calls}${r.escalated.geometry ? `; ${r.escalated.geometry} rooms looked at again with their outline` : ''}${r.escalated.image ? `; ${r.escalated.image} with a drawing extract` : ''}`,
    `Reused from earlier checks: ${r.cached}`, `Tokens: ${r.tokens.in} in, ${r.tokens.out} out, ${r.tokens.cacheRead} from the prompt cache (${Math.round(hit * 100)} %)`,
    `Cost: US$${r.usd.toFixed(4)}; time ${(r.ms / 1000).toFixed(0)} s`].join('\n');
  return { text: `AI checked ${r.items} rooms (${sent} sent in ${calls} request${calls === 1 ? '' : 's'}${r.cached ? `, ${r.cached} reused` : ''})`, tip };
}
