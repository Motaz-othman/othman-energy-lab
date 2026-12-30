// One step of the investigation agent (server). The browser keeps the conversation and runs the tools on the device;
// each step is one model call, reserved at its worst case in the durable ledger before dispatch and settled after, under
// the same caps, kill switch and sign-in rule as every other role. The conversation the browser sends is checked for
// shape and size; tool results are data (the system prompt says so) and only the tools below exist.
import { PRICES, DEFAULT_CAPS, worstCaseUsd, actualUsd, type Ledger, type ModelAdapter, type Caps, type Usage } from '../controller.js';
import { INVESTIGATOR_TOOLS, INVESTIGATOR_SYSTEM, INVESTIGATOR_LIMITS } from './spec.js';

export { INVESTIGATOR_LIMITS };
export interface StepInput { user: { id: string; tier: 'guest' | 'registered' }; project: string; requestId: string; step: number; model: string; messages: unknown; caps?: Caps; now?: () => number }
export interface StepResult { ok: boolean; error?: string; content?: unknown[]; stop?: string; usd: number; usage?: Usage }

const TOOL_NAMES = new Set(INVESTIGATOR_TOOLS.map((t) => t.name));
// alternating user/assistant turns; user turns are the task text or tool results, assistant turns echo earlier replies
export function checkMessages(m: unknown): m is any[] {
  if (!Array.isArray(m) || !m.length || m.length > INVESTIGATOR_LIMITS.messages || m[0]?.role !== 'user' || typeof m[0].content !== 'string') return false;
  return m.every((x: any, i) => x && x.role === (i % 2 ? 'assistant' : 'user') && (typeof x.content === 'string' || (Array.isArray(x.content) && x.content.length <= 24 && x.content.every((b: any) =>
    b && (b.type === 'text' ? typeof b.text === 'string' : b.type === 'tool_use' ? TOOL_NAMES.has(b.name) && typeof b.id === 'string' : b.type === 'tool_result' ? typeof b.tool_use_id === 'string' && typeof b.content === 'string' : b.type === 'thinking' || b.type === 'redacted_thinking')))));
}

export async function investigatorStep(inp: StepInput, adapter: ModelAdapter, ledger: Ledger): Promise<StepResult> {
  const now = inp.now || Date.now, caps = inp.caps || DEFAULT_CAPS;
  const fail = (error: string): StepResult => ({ ok: false, error, usd: 0 });
  if (inp.user.tier !== 'registered') return fail('sign-in-required');
  if (!Object.hasOwn(PRICES, inp.model)) return fail('model-price-unknown');
  if (!Number.isInteger(inp.step) || inp.step < 0 || inp.step >= INVESTIGATOR_LIMITS.steps) return fail('step-limit');
  if (!/^[A-Za-z0-9:._-]{6,100}$/.test(inp.requestId) || !checkMessages(inp.messages)) return fail('invalid-request');
  const messages = inp.messages as any[];
  const bytes = new TextEncoder().encode(JSON.stringify({ s: INVESTIGATOR_SYSTEM, messages, t: INVESTIGATOR_TOOLS })).length;
  if (bytes > INVESTIGATOR_LIMITS.bytes) return fail('conversation-too-long');
  if (await ledger.killed().catch(() => true)) return fail('ai-switched-off');
  const max = worstCaseUsd(inp.model, bytes, INVESTIGATOR_LIMITS.maxTokens);
  if (max === null) return fail('cost-cannot-be-bounded');
  if (max > caps.requestUsd) return fail('request-cost-limit');
  const key = `inv:${inp.requestId}#${inp.step}`;
  let res; try { res = await ledger.reserve({ key, user: inp.user.id, project: inp.project, product: 'building-model', maxUsd: max, kind: 'quick', tier: inp.user.tier, credits: 0 }, caps, now()); }
  catch { return fail('ledger-unavailable'); }
  if (res.ok !== true) return fail(res.error);
  if (res.duplicate) return fail('duplicate');
  let turn;
  // the conversation so far is cached at its last block: each step then pays full price only for what is new since the
  // previous step (the worst case above already allows for the cache write)
  const last = messages[messages.length - 1], tail = typeof last.content === 'string' ? [{ type: 'text', text: last.content }] : last.content;
  const cached = [...messages.slice(0, -1), { ...last, content: tail.map((b: any, i: number) => (i === tail.length - 1 ? { ...b, cache_control: { type: 'ephemeral' } } : b)) }];
  try { turn = await adapter.call({ model: inp.model, system: INVESTIGATOR_SYSTEM, messages: cached, tools: INVESTIGATOR_TOOLS, maxTokens: INVESTIGATOR_LIMITS.maxTokens, signal: AbortSignal.timeout(60000) }); }
  catch { return fail('provider-error'); }   // the reservation stays open at its worst case for reconciliation
  const u = turn.usage, ok = [u?.input, u?.output, u?.cacheRead ?? 0, u?.cacheWrite ?? 0].every((x) => Number.isSafeInteger(x) && x >= 0);
  if (!ok) return fail('invalid-usage');
  const usd = actualUsd(inp.model, { input: u.input, output: u.output, cacheRead: u.cacheRead || 0, cacheWrite: u.cacheWrite || 0 });
  if (!(usd <= max)) return fail('invalid-usage');
  try { await ledger.settle(key, usd); } catch { return fail('ledger-unavailable'); }
  if (turn.stop === 'refusal') return { ok: false, error: 'declined', usd };
  const content = Array.isArray(turn.raw) && turn.raw.length ? turn.raw : [{ type: 'text', text: turn.text }, ...turn.toolCalls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input }))];
  return { ok: true, content, stop: turn.stop, usd, usage: u };
}
