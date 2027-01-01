// One AI interpretation call (server): the drawing's conventions, the rendered sheet, or its tables, read before the
// geometry is reconstructed. Reserved at its worst case in the durable ledger before dispatch and settled after, under the
// same caps, kill switch and sign-in rule as every other role. The reading is validated here and again on the device.
import { PRICES, DEFAULT_CAPS, worstCaseUsd, actualUsd, type Ledger, type ModelAdapter, type Caps, type Usage } from '../controller.js';
import { INTERPRET_TOOLS, INTERPRET_SYSTEM, INTERPRET_LIMITS, INVENTORY_LIMITS, parseConventions, parseSchedule, parseVisual, parseInventory, type InterpretTask } from './spec.js';

export interface InterpretInput {
  user: { id: string; tier: 'guest' | 'registered' }; project: string; requestId: string; model: string; task: InterpretTask;
  payload: any; image?: { mediaType: 'image/png' | 'image/jpeg'; data: string }; caps?: Caps; now?: () => number;
}
export interface InterpretResult { ok: boolean; error?: string; result?: unknown; usd: number; usage?: Usage }

export async function interpreterCall(inp: InterpretInput, adapter: ModelAdapter, ledger: Ledger): Promise<InterpretResult> {
  const now = inp.now || Date.now, caps = inp.caps || DEFAULT_CAPS;
  const fail = (error: string): InterpretResult => ({ ok: false, error, usd: 0 });
  if (inp.user.tier !== 'registered') return fail('sign-in-required');
  if (!Object.hasOwn(PRICES, inp.model)) return fail('model-price-unknown');
  if (!/^[A-Za-z0-9:._-]{6,100}$/.test(inp.requestId) || !INTERPRET_TOOLS[inp.task]) return fail('invalid-request');
  const text = JSON.stringify(inp.payload ?? null);
  const inv = inp.task === 'inventory', maxTokens = inv ? INVENTORY_LIMITS.maxTokens : INTERPRET_LIMITS.maxTokens;
  if (text.length > (inv ? INVENTORY_LIMITS.payloadChars : INTERPRET_LIMITS.payloadChars)) return fail('request-too-large');
  if (inp.task === 'visual' && !inp.image) return fail('invalid-request');
  if (inp.image && (inp.task !== 'visual' || inp.image.data.length > INTERPRET_LIMITS.imageChars || !/^[A-Za-z0-9+/=]+$/.test(inp.image.data))) return fail('invalid-request');
  if (await ledger.killed().catch(() => true)) return fail('ai-switched-off');
  // an image costs at most about (w × h) / 750 tokens; the sheet is rendered at most 1568 px on its long side
  const max = worstCaseUsd(inp.model, INTERPRET_SYSTEM[inp.task].length + text.length + JSON.stringify(INTERPRET_TOOLS[inp.task]).length + (inp.image ? INTERPRET_LIMITS.imageTokens : 0), maxTokens);
  if (max === null) return fail('cost-cannot-be-bounded');
  if (max > caps.requestUsd) return fail('request-cost-limit');
  const key = `int:${inp.requestId}#0`;   // the ledger admits keys "<id>#<step>" (one step: #0)
  let res; try { res = await ledger.reserve({ key, user: inp.user.id, project: inp.project, product: 'building-model', maxUsd: max, kind: 'quick', tier: inp.user.tier, credits: 0 }, caps, now()); }
  catch { return fail('ledger-unavailable'); }
  if (res.ok !== true) return fail(res.error);
  if (res.duplicate) return fail('duplicate');
  const content: any[] = [];
  if (inp.image) content.push({ type: 'image', source: { type: 'base64', media_type: inp.image.mediaType, data: inp.image.data } });
  content.push({ type: 'text', text: `<document id="drawing">${text}</document>\nRecord your reading with ${INTERPRET_TOOLS[inp.task].name}.` });
  let turn;
  try { turn = await adapter.call({ model: inp.model, system: INTERPRET_SYSTEM[inp.task], messages: [{ role: 'user', content }], tools: [INTERPRET_TOOLS[inp.task]], maxTokens, ...(inv ? { noThinking: true } : {}), signal: AbortSignal.timeout(inv ? 30000 : 90000) }); }
  catch { return fail('provider-error'); }   // the reservation stays open at its worst case for reconciliation
  const u = turn.usage, ok = [u?.input, u?.output, u?.cacheRead ?? 0, u?.cacheWrite ?? 0].every((x) => Number.isSafeInteger(x) && x >= 0);
  if (!ok) return fail('invalid-usage');
  const usd = actualUsd(inp.model, { input: u.input, output: u.output, cacheRead: u.cacheRead || 0, cacheWrite: u.cacheWrite || 0 });
  if (!(usd <= max)) return fail('invalid-usage');
  try { await ledger.settle(key, usd); } catch { return fail('ledger-unavailable'); }
  if (turn.stop === 'refusal') return { ok: false, error: 'declined', usd };
  const call = turn.toolCalls.find((c) => c.name === INTERPRET_TOOLS[inp.task].name);
  // the upload chat: a plain-text answer (no tool call) is the reply, with nothing added to the lists
  if (!call && inv && typeof turn.text === 'string' && turn.text.trim()) return { ok: true, result: { reply: turn.text.replace(/\s+/g, ' ').trim().slice(0, 400), layout: [], sections: [], elevations: [] }, usd, usage: u };
  if (!call) return { ok: false, error: 'no-reading', usd, usage: u };
  // validated against what was sent (layer names, label texts, image size); anything else is dropped
  const p = inp.payload || {};
  const result = inp.task === 'conventions' ? parseConventions(call.input, new Set((p.layers || []).map((l: any) => String(l?.name))))
    : inv ? parseInventory(call.input)
    : inp.task === 'visual' ? parseVisual(call.input, p.transform, new Set((p.labels || []).map((l: any) => String(l?.text))))
    : parseSchedule(call.input, 'ai-schedule:' + inp.requestId);
  if (!result) return { ok: false, error: 'invalid-reading', usd, usage: u };
  return { ok: true, result, usd, usage: u };
}
