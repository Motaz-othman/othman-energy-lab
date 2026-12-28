// AI gateway for the Building Model tool (server side; the API key never reaches the browser).
// OFF unless BM_AI_ENABLED=1 and ANTHROPIC_API_KEY are set (spending needs the owner's approval).
// Privacy: receives only room numbers, names, proposed categories, open questions and the user's instruction. No drawing,
// coordinates or geometry are ever sent. The browser sends nothing unless the user has ticked consent.
// Spend controls: one bounded call per request (input ≤ 16 KB, max_tokens 2000, low effort), per-IP and per-instance daily
// limits, and a per-instance daily call ceiling (BM_AI_DAILY_CALLS, default 200). Worst case per call ≈ $0.06 at $4/$20 per MTok.
import Anthropic from '@anthropic-ai/sdk';

const MODEL = process.env.BM_AI_MODEL || 'claude-opus-5-5';
const enabled = () => process.env.BM_AI_ENABLED === '1' && !!process.env.ANTHROPIC_API_KEY;
const perIp = new Map<string, { day: string; n: number }>();
let global = { day: '', n: 0 };
const today = () => new Date().toISOString().slice(0, 10);
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const CATS = ['lift', 'shaft', 'void', 'stair', 'toilet', 'electrical', 'server', 'mechanical', 'store', 'parking', 'meeting', 'office', 'pantry', 'prayer', 'circulation', 'residential', 'retail', 'other'];
const COND = ['ac', 'cooling', 'ventilated', 'unconditioned', 'excluded'];
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['reply', 'roomCategories', 'categoryConditioning', 'floors', 'north', 'below', 'above', 'gaps'],
  properties: {
    reply: { type: 'string', description: 'One to three short sentences to the engineer. No filler.' },
    roomCategories: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'category'], properties: { id: { type: 'string' }, category: { type: 'string', enum: CATS } } } },
    categoryConditioning: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['category', 'conditioning'], properties: { category: { type: 'string', enum: CATS }, conditioning: { type: 'string', enum: COND } } } },
    floors: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'elevation', 'floorToFloor', 'ceilingHeight'], properties: { key: { type: 'string' }, elevation: { type: ['number', 'null'] }, floorToFloor: { type: ['number', 'null'] }, ceilingHeight: { type: ['number', 'null'] } } } },
    north: { type: ['number', 'null'] },
    below: { type: ['string', 'null'], enum: ['ground', 'unconditioned', 'exterior', 'adiabatic', null] },
    above: { type: ['string', 'null'], enum: ['exterior', 'unconditioned', 'adiabatic', null] },
    gaps: { type: ['string', 'null'], enum: ['conditioned', 'unconditioned', 'exterior', null] },
  },
};
const SYSTEM = `You support an HVAC engineer preparing a building geometry model. Exact geometry is computed elsewhere; never estimate dimensions or areas.
From the room list and the engineer's message:
- roomCategories: only for rooms whose category is "other" or clearly wrong from the name; use the given category ids.
- categoryConditioning, floors, north, below, above, gaps: fill only what the engineer actually stated in this message (metres, degrees clockwise from plan up). Use null or an empty list for anything not stated. Never invent values.
- reply: short and specific; state what you set and anything you could not interpret.`;

export async function GET(req: Request) {
  // Preview only: ?check=1 tests the key and model access with the Models API (no tokens, no cost); returns no key material
  if (new URL(req.url).searchParams.get('check') === '1' && process.env.VERCEL_ENV !== 'production') {
    if (!process.env.ANTHROPIC_API_KEY) return json({ key: 'missing' });
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
    const models: Record<string, string> = {};
    for (const id of ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5']) {
      try { await client.models.retrieve(id); models[id] = 'available'; }
      catch (e: any) { models[id] = e instanceof Anthropic.AuthenticationError ? 'key rejected' : e instanceof Anthropic.NotFoundError ? 'not found' : 'error ' + (e?.status || ''); }
    }
    return json({ key: Object.values(models).includes('key rejected') ? 'rejected' : 'ok', models, enabled: enabled() });
  }
  return json({ enabled: enabled(), model: enabled() ? MODEL : null });
}

export async function POST(req: Request) {
  if (!enabled()) return json({ error: 'AI is not enabled on this server.' }, 503);
  const body = await req.text();
  if (body.length > 16384) return json({ error: 'Request too large.' }, 413);
  let data: any; try { data = JSON.parse(body); } catch { return json({ error: 'Invalid JSON.' }, 400); }
  if (data.consent !== true) return json({ error: 'Consent required.' }, 400);
  const ip = (req.headers.get('x-forwarded-for') || 'x').split(',')[0].trim();
  const d = today();
  if (global.day !== d) global = { day: d, n: 0 };
  const lim = perIp.get(ip); const cur = lim && lim.day === d ? lim : { day: d, n: 0 };
  if (cur.n >= 20) return json({ error: 'Daily AI limit reached for this connection.' }, 429);
  if (global.n >= Number(process.env.BM_AI_DAILY_CALLS || 200)) return json({ error: 'Daily AI limit reached.' }, 429);
  cur.n++; perIp.set(ip, cur); global.n++;
  const rooms = (Array.isArray(data.rooms) ? data.rooms : []).slice(0, 400).map((r: any) => ({ id: String(r.id).slice(0, 24), number: String(r.number || '').slice(0, 16), name: String(r.name || '').slice(0, 60), category: String(r.category || '').slice(0, 16) }));
  const user = JSON.stringify({ message: String(data.message || '').slice(0, 2000), floors: (data.floors || []).slice(0, 40), openQuestions: (data.questions || []).slice(0, 10), rooms });
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 });
    const msg: any = await (client.beta.messages as any).create({
      model: MODEL, max_tokens: 2000, output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM, messages: [{ role: 'user', content: user }],
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    });
    if (msg.stop_reason === 'refusal') return json({ error: 'The request was declined.' }, 422);
    if (msg.stop_reason === 'max_tokens') return json({ error: 'The answer was cut off; try a shorter instruction.' }, 422);
    const text = msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    return json({ ok: true, result: JSON.parse(text), usage: { input: msg.usage?.input_tokens, output: msg.usage?.output_tokens } });
  } catch (e: any) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'AI provider busy; try again shortly.' }, 503);
    if (e instanceof Anthropic.APIError) return json({ error: `AI provider error ${e.status}.` }, 502);
    return json({ error: 'AI request failed.' }, 500);
  }
}
