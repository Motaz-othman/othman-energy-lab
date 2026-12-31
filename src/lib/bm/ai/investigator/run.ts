// The investigation loop (browser). The server makes one model call per step; every tool the agent calls runs on the
// device (in the worker) against the model built from the drawing, so drawings never leave the browser: only the
// extracts the agent asks for (segments, texts and room outlines in one bounded region) go into the conversation.
import { INVESTIGATOR_LIMITS } from './spec';
import type { InvProposal } from './tools';

export interface InvStep { step: number; text: string; calls: { name: string; input: unknown; result: unknown }[]; usd: number }
export interface InvRun { ok: boolean; error?: string; steps: InvStep[]; proposals: InvProposal[]; usd: number; stopped: 'done' | 'budget' | 'steps' | 'error' | 'cancelled' }
export interface InvDeps {
  post: (body: Record<string, unknown>) => Promise<{ ok: boolean; content?: any[]; stop?: string; usd?: number; error?: string; code?: string }>;
  tool: (name: string, input: unknown) => Promise<{ result: unknown; proposals: InvProposal[] }>;
  project: string; budgetUsd?: number; cancelled?: () => boolean; onStep?: (s: InvStep) => void;
}

const TASK = 'Investigate this floor-plan model. Start with survey (problems code flagged are one source among others), read the drawing where something looks wrong with inspect_region, open an investigation for problems nobody flagged, test your interpretation with simulate, and propose only changes the comparison and the drawing support.';
const RESULT_CHARS = 24_000;
const COST_STOPS = new Set(['request-cap', 'request-cost-limit']);

export async function runInvestigation(d: InvDeps): Promise<InvRun> {
  const requestId = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10), budget = d.budgetUsd ?? 1;
  const messages: any[] = [{ role: 'user', content: TASK }], steps: InvStep[] = [];
  let usd = 0, proposals: InvProposal[] = [];
  const end = (stopped: InvRun['stopped'], error?: string): InvRun => ({ ok: stopped !== 'error', error, steps, proposals, usd, stopped });
  for (let step = 0; step < INVESTIGATOR_LIMITS.steps; step++) {
    if (d.cancelled?.()) return end('cancelled');
    const r = await d.post({ consent: true, role: 'investigator', project: d.project, requestId, step, messages });
    usd += Number(r.usd) || 0;
    // the server admits a step only while its worst case fits what is left of the per-investigation limit: that refusal
    // is the cost limit being reached, not a failure
    if (!r.ok && COST_STOPS.has(r.code || "")) return end('budget');
    if (!r.ok || !Array.isArray(r.content)) return end('error', r.error || 'The AI step failed.');
    const content = r.content.filter((b) => b && ['text', 'tool_use', 'thinking', 'redacted_thinking'].includes(b.type));
    messages.push({ role: 'assistant', content });
    const uses = content.filter((b) => b.type === 'tool_use');
    const s: InvStep = { step, text: content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(), calls: [], usd: Number(r.usd) || 0 };
    steps.push(s);
    if (!uses.length) { d.onStep?.(s); return end('done'); }
    const results: any[] = [];
    for (const u of uses) {
      let out: unknown;
      try { const t = await d.tool(u.name, u.input); out = t.result; proposals = t.proposals; }
      catch (e: any) { out = { error: String(e?.message || e).slice(0, 200) }; }
      s.calls.push({ name: u.name, input: u.input, result: out });
      let text = JSON.stringify(out);
      if (text.length > RESULT_CHARS) text = text.slice(0, RESULT_CHARS) + '…(truncated)';
      results.push({ type: 'tool_result', tool_use_id: u.id, content: text });
    }
    messages.push({ role: 'user', content: results });
    d.onStep?.(s);
    if (usd >= budget) return end('budget');
  }
  return end('steps');
}
