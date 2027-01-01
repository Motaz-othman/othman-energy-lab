// Building Model AI request handler (server). Pure function of its dependencies so it can be tested without network:
// identity comes from the verified sign-in token (never from the body), money from the durable ledger, the model from the
// adapter. Requests carry only what the user consented to send: entity ids, short label texts, room numbers and names.
import { runAgent, DEFAULT_CAPS, ALLOWANCE, type Ledger, type ModelAdapter, type Role, type Tier } from './controller.js';
import { MODELS } from './anthropic.js';
import { skillsText, isSkill } from './verify/skills.js';
import { knowledgeText } from './verify/knowledge.js';

export interface Deps {
  enabled: boolean;
  verifyToken: (token: string) => Promise<string | null>;   // user id or null
  guestId: (req: Request) => Promise<string>;
  ledger: Ledger;
  adapter: (role: Role) => ModelAdapter;
  log?: (o: unknown) => void;                               // content-free trace only
}
import { LIMITS } from './limits.js';
import { investigatorStep } from './investigator/server.js';
import { interpreterCall } from './interpreter/server.js';
import { INTERPRET_TASKS } from './interpreter/spec.js';
export { LIMITS };

const SYSTEM: Record<Role, string> = {
  verifier: `You are the verification agent of an HVAC building-model tool. Code has read a floor plan into rooms; you check the rooms code was unsure about and choose, for each item, one of the options code offers.
Items (one per line in <document id="items">): item id, kind, room ref | no: room number | name: room name as drawn | floor | area, long x short side, exterior wall length | name could mean: candidate categories | read as: the category code read | doubt: independent checks the room fails | next to: neighbouring rooms (ref, number and name, category, shared wall length, connection: door, passage = open opening without a door, window, or wall) | outline, openings and texts inside (when given: local coordinates in m, origin at the outline's lower-left corner) | options.
Kinds and options:
- classify: the name did not give one category. Option category with the category code the name means in context (abbreviations, hospital and back-of-house terms, the neighbours); keep if it cannot be told.
- confirm: code read the name as the category after "read as", but only from an abbreviation or with other categories also matching (listed after "name could mean"). keep when that reading is right; option category with the right code when the whole name means something else (a compound name is judged by its main use, not by a secondary word).
- untagged: a space with no label. Option name: give it a short generic name (Corridor, Lobby, Shaft, Store, Toilet, Duct, Plant, Void …) and its category, judged from its size, proportions and neighbours (a long narrow space linking many rooms is a corridor; a small space between toilets with no door is a duct or shaft). Option merge:<ref>: the space is part of that neighbour (an alcove, a recess, the rest of an open area joined by a passage). keep: it cannot be told.
- suspect: code read the room confidently but an independent check disagrees (after doubt). keep when the reading still holds; option category when another fits; merge:<ref> when offered and the two are one room.
- geometry: code found a geometric issue (a missing room, overlapping rooms, a room outside the walls, several rooms in one zone, a moved storey, a room whose area disagrees with the stated area or is a thin strip, an inferred division where nothing is drawn whose position the solver barely preferred over another) and generated the alternatives itself, each with its measured effect on the model (rooms, unexplained floor area, overlaps, rooms without access, new findings); for an incorrect boundary the alternatives are the solver's own competing boundary decisions; for an uncertain inferred division they are: confirm it where it is, or move it to the other position (look at which wall faces each position continues and where the doors and room labels are). Choose the candidate id the drawing evidence supports; keep when the alternatives cannot be told apart. Give no category, name or conditioning for a geometry item; code applies only the candidate it generated, after checks and the engineer's confirmation.
Rules: decide from the facts given; never invent rooms, numbers or dimensions. Give a confidence from 0 to 1: 0.9 only when the facts leave little doubt. Conditioning only when the category default clearly does not fit. Set needs_view only when an image of the drawing would decide it. Record all decisions with one call of decide, then stop.
` + skillsText() + '\n' + knowledgeText(),
  architect: `You are the architectural recognition agent of an HVAC building-model tool. You review how a floor plan was read: room labels, room categories, wall candidates and opening types.
Skills: (1) match labels to rooms; (2) classify a room's category from its label (office, meeting, toilet, stair, lift, shaft, store, electrical, server, mechanical, kitchen, parking, circulation, residential, retail, other); (3) flag a wall candidate or an opening type when the evidence supports it.
Rules: look up entities with get_entities or find_text before proposing. Every proposal cites the entity ids that are its evidence. Never state coordinates, areas, volumes or dimensions: code computes them. If the evidence is not enough, say "Insufficient evidence" and propose nothing. In the reply name rooms by number and name, never by internal room id. Keep the reply to three sentences.`,
  assistant: `You are the engineering assistant of an HVAC building-model tool. You answer questions about the model and prepare edits for the engineer to approve.
Skills: explain a quantity from the room data given; find rooms by number or name with get_rooms; prepare edits of category, conditioning, clear height (m), name or number with preview_edit. Nothing changes until the engineer approves.
Rules: use only the data given. Never invent dimensions or quantities. If the data does not answer the question, say so. In the reply name rooms by number and name, never by internal id. If the task is ambiguous (several rooms could be meant, or "this room" with no room selected), ask one short clarifying question and propose nothing. "This room", "here" or "it" mean the selected room in <context>. Reply in at most three short sentences.`,
};

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const idOk = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9:._-]{1,80}$/.test(v);

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (!d.enabled) return json({ error: 'AI is not enabled.' }, 503);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > LIMITS.verifierBytes) return json({ error: 'Request too large.' }, 413);
  let b: any; try { b = JSON.parse(raw); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (b?.consent !== true) return json({ error: 'Consent required.' }, 400);
  // the investigation agent: one step per request, tools run in the browser
  if (b.role === 'investigator') {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const uid = token ? await d.verifyToken(token).catch(() => null) : null;
    if (!uid) return json({ error: 'Sign in to use the AI investigation.' }, 401);
    if (!idOk(b.project) || !idOk(b.requestId)) return json({ error: 'Invalid request.' }, 400);
    const r = await investigatorStep({ user: { id: 'u:' + uid, tier: 'registered' }, project: 'u:' + b.project, requestId: b.requestId, step: b.step, model: MODELS.architect, messages: b.messages }, d.adapter('architect'), d.ledger);
    d.log?.({ bm_ai: { role: 'investigator', ok: r.ok, error: r.error, step: b.step, usd: +r.usd.toFixed(6), in: r.usage?.input, out: r.usage?.output, cr: r.usage?.cacheRead } });
    if (!r.ok) return json({ error: r.error === 'ai-switched-off' ? 'AI is switched off at the moment.' : 'AI investigation step failed. Nothing was changed.', code: r.error }, r.error === 'sign-in-required' ? 401 : 429);
    return json({ ok: true, content: r.content, stop: r.stop, usd: r.usd, model: MODELS.architect });
  }
  // AI interpretation before geometry reconstruction: conventions (layer list, blocks, text samples), the rendered sheet
  // (only when the engineer allowed sheet images), or tables; one call per request
  if (b.role === 'interpreter') {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const uid = token ? await d.verifyToken(token).catch(() => null) : null;
    if (!uid) return json({ error: 'Sign in to use AI interpretation.' }, 401);
    if (!idOk(b.project) || !idOk(b.requestId) || !INTERPRET_TASKS.includes(b.task)) return json({ error: 'Invalid request.' }, 400);
    const image = b.task === 'visual' && b.image && (b.image.mediaType === 'image/png' || b.image.mediaType === 'image/jpeg') && typeof b.image.data === 'string' ? { mediaType: b.image.mediaType, data: b.image.data } : undefined;
    const model = b.task === 'inventory' ? MODELS.assistant : MODELS.architect;   // the first read of the upload: light model
    const r = await interpreterCall({ user: { id: 'u:' + uid, tier: 'registered' }, project: 'u:' + b.project, requestId: b.requestId, model, task: b.task, payload: b.payload, image }, d.adapter('architect'), d.ledger);
    d.log?.({ bm_ai: { role: 'interpreter', task: b.task, ok: r.ok, error: r.error, usd: +r.usd.toFixed(6), in: r.usage?.input, out: r.usage?.output, image: !!image } });
    if (!r.ok) return json({ error: r.error === 'ai-switched-off' ? 'AI is switched off at the moment.' : 'AI interpretation failed. The drawing was read without it.', code: r.error }, r.error === 'sign-in-required' ? 401 : r.error === 'invalid-request' || r.error === 'request-too-large' ? 400 : 429);
    return json({ ok: true, result: r.result, usd: r.usd, model });
  }
  const role: Role = b.role === 'architect' ? 'architect' : b.role === 'verifier' ? 'verifier' : 'assistant';
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const uid = token ? await d.verifyToken(token).catch(() => null) : null;
  if (token && !uid) return json({ error: 'Your session has expired. Sign in again.' }, 401);
  if (role !== 'verifier' && new TextEncoder().encode(raw).length > LIMITS.bodyBytes) return json({ error: 'Request too large.' }, 413);
  const tier: Tier = uid ? 'registered' : 'guest';
  const kind = role === 'architect' || (role !== 'verifier' && b.kind === 'advanced') ? 'advanced' : 'quick';
  if (role === 'verifier' && tier === 'guest') return json({ error: 'Sign in to use AI verification.' }, 401);
  if (kind === 'advanced' && tier === 'guest') return json({ error: 'Sign in to use AI recognition.' }, 401);
  const user = uid ? 'u:' + uid : 'g:' + (await d.guestId(req));
  if (!idOk(b.project) || !idOk(b.requestId) || !idOk(b.revision)) return json({ error: 'Invalid request.' }, 400);
  const entities = new Map<string, any>(), rooms = new Map<string, any>();
  for (const e of (Array.isArray(b.entities) ? b.entities : []).slice(0, LIMITS.entities)) if (idOk(e?.id)) entities.set(e.id, { kind: str(e.kind, 20), layer: str(e.layer, 60), text: str(e.text, 200) });
  for (const r of (Array.isArray(b.rooms) ? b.rooms : []).slice(0, LIMITS.rooms)) if (idOk(r?.id)) rooms.set(r.id, { number: str(r.number, 20), name: str(r.name, 80), category: str(r.category, 20), conditioning: str(r.conditioning, 20), floorArea: Number.isFinite(r.floorArea) ? r.floorArea : undefined, clearHeight: Number.isFinite(r.clearHeight) ? r.clearHeight : undefined });
  const documents = role === 'verifier' ? [{ id: 'items', text: str(b.review, LIMITS.reviewText) }]
    : (Array.isArray(b.documents) ? b.documents : []).slice(0, LIMITS.docs).filter((x: any) => idOk(x?.id)).map((x: any) => ({ id: x.id, text: str(x.text, LIMITS.docText) }));
  const items = new Map<string, { kind: string; options: string[] }>();
  if (role === 'verifier') for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, LIMITS.items)) if (idOk(it?.id) && Array.isArray(it.options)) items.set(it.id, { kind: str(it.kind, 12), options: it.options.slice(0, 12).map((o: unknown) => str(o, 20)) });
  const skill = role === 'verifier' && isSkill(b.skill) ? b.skill : null, level = role === 'verifier' && [0, 1, 2].includes(b.level) ? b.level : 0;
  const images = role === 'verifier' && Array.isArray(b.images) ? b.images.slice(0, LIMITS.images).filter((im: any) => (im?.mediaType === 'image/png' || im?.mediaType === 'image/jpeg') && typeof im.data === 'string' && im.data.length <= LIMITS.imageChars && /^[A-Za-z0-9+/=]+$/.test(im.data) && (im.item === undefined || (idOk(im.item) && items.has(im.item)))).map((im: any) => ({ ...(im.item ? { item: im.item } : {}), ...(idOk(im.room) ? { room: im.room } : {}), mediaType: im.mediaType, data: im.data })) : [];
  const c = b.context && typeof b.context === 'object' ? b.context : {};
  const context = {
    floor: str(c.floor, 60), room: idOk(c.room) && rooms.has(c.room) ? c.room : '', surface: str(c.surface, 120),
    recent: (Array.isArray(c.recent) ? c.recent : []).slice(-LIMITS.recent).map((t: any) => ({ who: ['engineer', 'assistant', 'tool'].includes(t?.who) ? t.who : 'tool', text: str(t?.text, LIMITS.recentText) })).filter((t: any) => t.text.trim()),
  };
  const project = (uid ? 'u' : 'g') + ':' + b.project;
  const res = await runAgent({
    role, kind, user: { id: user, tier }, project, requestId: b.requestId.replace(/#/g, ''), model: MODELS[role],
    system: SYSTEM[role], task: role === 'verifier' ? `Skill: ${skill || 'name-reading'}. Evidence level ${level}. Decide each item.` : str(b.task, LIMITS.task) || (role === 'architect' ? 'Check room labels and categories.' : 'Answer the question.'),
    documents, context, view: { revision: b.revision, entities, rooms, items }, consent: true, images,
    caps: DEFAULT_CAPS, maxSteps: role === 'architect' ? 6 : role === 'verifier' ? 2 : 4, maxTokens: role === 'architect' ? 3000 : role === 'verifier' ? 4000 : 1200, timeoutMs: role === 'verifier' ? 60000 : 28000, credits: role === 'verifier' ? 0 : undefined,
  }, d.adapter(role), d.ledger);
  const sum = (k: 'input' | 'output' | 'cacheRead' | 'cacheWrite') => res.trace.reduce((t, x) => t + (x.usage?.[k] || 0), 0);
  const trace = { skill, level, in: sum('input'), out: sum('output'), cacheRead: sum('cacheRead'), cacheWrite: sum('cacheWrite'), ms: res.trace.reduce((t, x) => t + (x.ms || 0), 0), steps: res.steps, images: images.length };
  d.log?.({ bm_ai: { role, tier, ok: res.ok, skill, level, error: res.error, steps: res.steps, usd: +res.usd.toFixed(6), proposals: res.proposals.length, decisions: res.decisions?.length, images: images.length, rejected: res.rejected.length, trace: res.trace.map((t) => ({ e: t.event, ms: t.ms, usd: t.usd, model: t.model, in: t.usage?.input, out: t.usage?.output, cr: t.usage?.cacheRead, cw: t.usage?.cacheWrite })) } });
  const msg: Record<string, string> = { 'ai-switched-off': 'AI is switched off at the moment.', 'daily-allowance': 'Daily AI allowance used up; it renews tomorrow. Everything else keeps working.', 'monthly-credits': 'Monthly AI credits used up.', 'product-month-cap': 'The monthly AI budget is used up; AI is paused until next month.', 'day-cap': 'Today\'s AI budget is used up; try again tomorrow.', 'busy': 'AI is busy; try again in a minute.', 'user-month-cap': 'Your monthly AI allowance is used up.', 'project-month-cap': 'This project\'s monthly AI allowance is used up.', 'unverified-budget': 'AI is paused while the monthly budget is checked.', 'provider-error': 'The AI service did not answer. Nothing was changed.', timeout: 'The AI took too long. Nothing was changed.', declined: 'The request was declined.' };
  if (!res.ok) return json({ error: msg[res.error || ''] || 'AI request failed. Nothing was changed.', code: res.error }, res.error === 'sign-in-required' ? 401 : 429);
  return json({ ok: true, reply: res.reply, decisions: res.decisions, proposals: res.proposals, rejected: res.rejected.map((r) => ({ why: r.why })), usd: res.usd, model: MODELS[role], ...(role === 'verifier' ? { trace } : {}) });
}

// The signed-in user's (or this guest's) AI allowance: uses today and this month, and when each renews. No other
// user's data and no product-wide amounts are returned. The monthly part is shown as a share, not as money.
export async function handleUsage(req: Request, d: Deps): Promise<Response> {
  if (!d.enabled) return json({ enabled: false });
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const uid = token ? await d.verifyToken(token).catch(() => null) : null;
  if (token && !uid) return json({ enabled: true, error: 'Your session has expired. Sign in again.' }, 401);
  const tier: Tier = uid ? 'registered' : 'guest';
  const user = uid ? 'u:' + uid : 'g:' + (await d.guestId(req));
  const now = Date.now(), t = new Date(now);
  const raw = await d.ledger.usage?.(user, now).catch(() => null);
  if (!raw) return json({ enabled: true, tier });
  return json({ enabled: true, ...allowanceView(raw, tier, now), resets: { daily: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1)).toISOString(), monthly: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)).toISOString() } });
}
export function allowanceView(raw: { quick: number; advanced: number; monthUsd: number; paused: boolean }, tier: Tier, _now = Date.now()) {
  const lim = ALLOWANCE[tier], cap = DEFAULT_CAPS.userMonthUsd;
  const monthPct = Math.min(100, Math.round((raw.monthUsd / cap) * 100));
  const quickLeft = Math.max(0, lim.quick - raw.quick), advLeft = Math.max(0, lim.advanced - raw.advanced);
  const exhausted = raw.paused || monthPct >= 100 || quickLeft === 0;
  const low = !exhausted && (quickLeft <= Math.ceil(lim.quick * 0.2) || monthPct >= 80);
  return { tier, quick: { used: raw.quick, limit: lim.quick }, advanced: { used: raw.advanced, limit: lim.advanced }, month: { usedPct: monthPct }, paused: raw.paused, state: exhausted ? 'exhausted' : low ? 'low' : 'ok' };
}
