// Correlated AI observations. The conventions reading, the sheet reading and its close-ups come from the same model
// looking at the same drawing: several AI items on one candidate are not independent confirmations. Policy:
//  - within one channel (ai-convention, ai-visual, ai-schedule) and one direction (for / against a boundary), only the
//    strongest item counts; the others stay listed (traceability) with weight 0, as the same observation seen again;
//  - across channels, the AI total for and the AI total against a boundary are each capped at AI_CAP, below the lock
//    level (LOCK = 4.5): AI statements alone can weigh a decision but never fix a boundary or override a drawn wall.
// Drawn evidence (vector, convention by name or geometry), schedules and the engineer are independent of the AI and
// are not touched.
import type { EvItem } from './types.js';

export const AI_CAP = 3;
const AI = new Set(['ai-convention', 'ai-visual', 'ai-schedule']);

export function correlateAi(items: { ev: EvItem[] }[]): void {
  for (const c of items) {
    const ai = c.ev.filter((e) => AI.has(e.source) && e.weight !== 0);
    if (ai.length < 2) continue;
    for (const ch of AI) for (const sign of [1, -1]) {
      const g = ai.filter((e) => e.source === ch && Math.sign(e.weight) === sign).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
      for (const e of g.slice(1)) { e.note += ` (same model as ${g[0].stmt?.join(', ') || 'a stronger AI item'}: not counted again; was ${e.weight.toFixed(2)})`; e.weight = 0; }
    }
    for (const sign of [1, -1]) {
      const g = ai.filter((e) => Math.sign(e.weight) === sign), tot = g.reduce((s, e) => s + Math.abs(e.weight), 0);
      if (tot <= AI_CAP) continue;
      for (const e of g) { const w = e.weight; e.weight = Math.round((w * AI_CAP / tot) * 1000) / 1000; e.note += ` (AI items on this candidate capped together at ${AI_CAP}; was ${w.toFixed(2)})`; }
    }
  }
}
