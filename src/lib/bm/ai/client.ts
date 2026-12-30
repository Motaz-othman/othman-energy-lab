// Browser side of the AI agents: builds the consented request (room numbers, names, categories, areas, heights; label
// texts for the recognition agent; never linework, coordinates or files), stamps it with a revision of the room data so
// a proposal made for an older model is refused, and applies only the proposals the engineer approves, as ordinary edits.
import type { Answers } from '../build';
import type { Project, RawImport, Space } from '../types';
import { validateProposal, type Proposal, type RevisionView, type Role } from './controller';
import { LIMITS } from './limits';
import { modelRevision } from './verify/fingerprint';

// what the engineer is looking at (selected floor, room, surface) and the last turns of the conversation: text only, no geometry
export interface AiFocus { floor?: string; room?: string; surface?: string }
export interface AiTurn { who: 'engineer' | 'assistant' | 'tool'; text: string }
export interface AiRequestInput { role: Role; task: string; projectId: string; raw: RawImport; project: Project; focus?: AiFocus; recent?: AiTurn[] }
const roomOf = (s: Space) => ({ id: s.id, number: s.number || '', name: s.name || '', category: s.category, conditioning: s.conditioning, floorArea: +s.floorArea.toFixed(2), clearHeight: +s.clearHeight.toFixed(2) });

function fnv(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
// the whole-model revision (geometry, boundaries, adjacencies, openings and values): a reply for another revision is stale
export const revisionOf = (p: Project) => modelRevision(p);

// label texts inside detected rooms, by room: the recognition agent's evidence. Ids are short and opaque.
function labelEntities(raw: RawImport, project: Project) {
  const byRef = new Map(project.building.spaces.map((s) => [s.source.file + '|' + s.source.entity, s]));
  const out: { id: string; kind: string; text: string; room: string }[] = [];
  raw.rooms.forEach((r) => {
    const s = byRef.get(r.ref.file + '|' + r.ref.entity); if (!s) return;
    for (const l of r.labels || []) if (out.length < LIMITS.entities && l.text.trim()) out.push({ id: 'T' + out.length, kind: l.kind === 'size' ? 'SIZE' : 'TEXT', text: l.text.slice(0, 200), room: s.id });
  });
  return out;
}

export function buildRequest(i: AiRequestInput) {
  // the selected room and its floor go first, so the short room index the agent reads always includes them
  const sp = i.project.building.spaces, f = sp.find((s) => s.id === i.focus?.room)?.floorId;
  const rank = (s: Space) => (s.id === i.focus?.room ? 0 : f && s.floorId === f ? 1 : 2);
  const rooms = (i.focus?.room ? [...sp].sort((a, b) => rank(a) - rank(b)) : sp).slice(0, LIMITS.rooms).map(roomOf);
  const roomOk = rooms.some((r) => r.id === i.focus?.room);
  const context = {
    floor: (i.focus?.floor || '').slice(0, 60), room: roomOk ? i.focus!.room! : '', surface: (i.focus?.surface || '').slice(0, 120),
    recent: (i.recent || []).filter((t) => t.text?.trim()).slice(-LIMITS.recent).map((t) => ({ who: t.who, text: t.text.slice(0, LIMITS.recentText) })),
  };
  const ents = i.role === 'architect' ? labelEntities(i.raw, i.project) : [];
  // the recognition agent sees which label lies in which room as a short document per room
  const byRoom = new Map<string, string[]>(); for (const e of ents) byRoom.set(e.room, [...(byRoom.get(e.room) || []), `${e.id}="${e.text}"`]);
  const documents = [...byRoom].slice(0, LIMITS.docs).map(([room, l]) => ({ id: 'D' + room, text: `Room ${room}: labels ${l.join(', ')}`.slice(0, LIMITS.docText) }));
  return {
    consent: true, role: i.role, kind: i.role === 'architect' ? 'advanced' : 'quick', task: i.task.slice(0, LIMITS.task),
    project: i.projectId.replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local', revision: revisionOf(i.project),
    requestId: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
    rooms, entities: ents.map(({ id, kind, text }) => ({ id, kind, text })), documents, context,
  };
}
// what leaves the device, in words, for the consent line
export function payloadSummary(body: ReturnType<typeof buildRequest>) {
  const kb = new TextEncoder().encode(JSON.stringify(body)).length / 1024;
  const c = body.context, sel = [c.floor && 'floor', c.room && 'room', c.surface && 'surface'].filter(Boolean).join(', ');
  return `${body.rooms.length} rooms (number, name, category, area, height)${body.entities.length ? `, ${body.entities.length} label texts` : ''}${sel ? `, your selection (${sel})` : ''}${c.recent.length ? `, the last ${c.recent.length} chat lines` : ''} and your message, ${kb.toFixed(kb < 10 ? 1 : 0)} kB`;
}

export function viewOf(project: Project, entities: { id: string; kind: string; text: string }[] = []): RevisionView {
  return { revision: revisionOf(project), entities: new Map(entities.map((e) => [e.id, { kind: e.kind, text: e.text }])), rooms: new Map(project.building.spaces.map((s) => [s.id, { number: s.number, name: s.name, category: s.category, conditioning: s.conditioning }])) };
}
// approved proposals become answers (the same edits as typing in the schedules); anything stale or invalid is skipped
export function applyApproved(answers: Answers, ps: Proposal[], approved: Set<string>, view: RevisionView) {
  const na: Answers = structuredClone(answers), applied: string[] = [], skipped: { id: string; why: string }[] = [];
  for (const p of ps) {
    const why = !approved.has(p.id) ? 'not approved' : validateProposal(p, view);
    if (why) { skipped.push({ id: p.id, why }); continue; }
    for (const t of p.targets) na.spaces[t] = { ...(na.spaces[t] || {}), ...(p.change as any) };
    applied.push(p.id);
  }
  return { answers: na, applied, skipped };
}

// background verification: the review queue in batches (at most LIMITS.items items each). Each batch carries only its
// own rows (room refs, numbers, names, areas, proportions, neighbours) and the options per item: no ids, no geometry.
import type { Review } from './review';
import { itemRows } from './review';
export function verifyRequests(rv: Review, project: Project, projectId: string, size = 40) {
  const n = Math.max(1, Math.min(size, LIMITS.items)), out = [] as { body: any; items: string[] }[];
  for (let k = 0; k < rv.items.length; k += n) {
    const part = { ...rv, items: rv.items.slice(k, k + n) };
    out.push({ items: part.items.map((x) => x.id), body: {
      consent: true, role: 'verifier', kind: 'quick', task: 'Decide each item.',
      project: projectId.replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local', revision: revisionOf(project),
      requestId: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
      review: itemRows(part).slice(0, LIMITS.reviewText), items: part.items.map((x) => ({ id: x.id, kind: x.kind, options: x.options })),
    } });
  }
  return out;
}
