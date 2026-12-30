// Calibrated confidence. A model's stated confidence is not a probability: what matters is how often decisions stated
// at a given confidence turned out right. Each skill gets a monotone map from stated confidence to that observed rate,
// fitted only from confirmed outcomes:
//   - engineer: an AI value the engineer later confirmed (same value: right) or replaced (different value: wrong),
//     read from the project answers themselves, so nothing extra is tracked;
//   - reference: decisions scored against the reference key of a development set (never validation or blind sets).
// Fit: fixed bins, a Beta prior per bin that pulls towards a conservative default (stated confidence shrunk towards
// 0.5), then pool-adjacent-violators so the map never decreases. With few outcomes the prior dominates, so a skill with
// no history is trusted less than it says, never more. The auto-apply rule compares the calibrated value, not the
// stated one. Learning is controlled: only confirmed outcomes count, they stay with the owner (browser storage), the
// map is versioned by its outcome count, and clearing the outcomes resets it.
import type { Answers } from '../build';

export interface Outcome { key: string; skill: string; confidence: number; correct: boolean; source: 'engineer' | 'reference' }
export interface Bin { lo: number; hi: number; n: number; right: number; rate: number }
export interface SkillMap { skill: string; n: number; bins: Bin[] }
export type Calibration = Record<string, SkillMap>;

const BINS = 10, PRIOR_N = 6, SHRINK = 0.7;
const prior = (c: number) => 0.5 + (c - 0.5) * SHRINK;   // conservative default: below the stated confidence when above 0.5
const binOf = (c: number) => Math.min(BINS - 1, Math.max(0, Math.floor(c * BINS)));

// engineer outcomes from the answers: every field the AI inferred that the engineer has since set
export function outcomesFromAnswers(ans: Answers, scope: string): Outcome[] {
  const out: Outcome[] = [];
  for (const [room, v] of Object.entries(ans.ai || {})) {
    const mine = (ans.spaces as any)?.[room] || {};
    for (const k of ['name', 'category', 'conditioning'] as const) {
      if (v[k] === undefined || mine[k] === undefined || typeof v.confidence !== 'number') continue;
      out.push({ key: `${scope}|${room}|${k}`, skill: (v as any).skill || 'name-reading', confidence: v.confidence, correct: String(mine[k]).trim().toLowerCase() === String(v[k]).trim().toLowerCase(), source: 'engineer' });
    }
  }
  return out;
}

// pool-adjacent-violators on bin rates weighted by their (prior-augmented) counts
function monotone(bins: Bin[]): void {
  const blocks = bins.map((b, i) => ({ w: b.n + PRIOR_N, r: b.rate, from: i, to: i }));
  for (let i = 0; i < blocks.length - 1;) {
    if (blocks[i].r > blocks[i + 1].r) {
      const a = blocks[i], b = blocks[i + 1], w = a.w + b.w;
      blocks.splice(i, 2, { w, r: (a.r * a.w + b.r * b.w) / w, from: a.from, to: b.to });
      if (i > 0) i--;
    } else i++;
  }
  for (const k of blocks) for (let i = k.from; i <= k.to; i++) bins[i].rate = k.r;
}

export function fit(outcomes: Outcome[]): Calibration {
  const seen = new Map<string, Outcome>(); for (const o of outcomes) seen.set(o.key, o);   // one outcome per decision (latest wins)
  const cal: Calibration = {};
  for (const o of seen.values()) {
    const m = cal[o.skill] ||= { skill: o.skill, n: 0, bins: Array.from({ length: BINS }, (_, i) => ({ lo: i / BINS, hi: (i + 1) / BINS, n: 0, right: 0, rate: 0 })) };
    const b = m.bins[binOf(o.confidence)]; b.n++; b.right += o.correct ? 1 : 0; m.n++;
  }
  for (const m of Object.values(cal)) { for (const b of m.bins) b.rate = (b.right + PRIOR_N * prior((b.lo + b.hi) / 2)) / (b.n + PRIOR_N); monotone(m.bins); }
  return cal;
}

// the calibrated probability that a decision stated at confidence c by this skill is right
export function calibrated(cal: Calibration | undefined, skill: string, c: number): number {
  const m = cal?.[skill];
  return m ? m.bins[binOf(c)].rate : prior(c);
}

// expected calibration error of stated (raw) or calibrated confidence over a set of outcomes
export function ece(outcomes: Outcome[], cal?: Calibration): { n: number; ece: number; accuracy: number } {
  const bins = Array.from({ length: BINS }, () => ({ n: 0, conf: 0, right: 0 }));
  for (const o of outcomes) { const p = cal ? calibrated(cal, o.skill, o.confidence) : o.confidence, b = bins[binOf(p)]; b.n++; b.conf += p; b.right += o.correct ? 1 : 0; }
  const n = outcomes.length;
  return { n, ece: n ? bins.reduce((q, b) => q + (b.n ? Math.abs(b.right / b.n - b.conf / b.n) * b.n : 0), 0) / n : 0, accuracy: n ? outcomes.filter((o) => o.correct).length / n : 0 };
}

// the owner's outcome store (browser storage): bounded, deduplicated by decision key
export function outcomeStore(storage: Storage | null, owner: string, max = 5000) {
  const k = 'bm-ai-outcomes-v1|' + owner;
  const read = (): Outcome[] => { try { const v = JSON.parse(storage?.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  return {
    read,
    add(list: Outcome[]) { if (!storage || !list.length) return; const m = new Map(read().map((o) => [o.key, o])); for (const o of list) { m.delete(o.key); m.set(o.key, o); } try { storage.setItem(k, JSON.stringify([...m.values()].slice(-max))); } catch {} },
    clear() { storage?.removeItem(k); },
  };
}
