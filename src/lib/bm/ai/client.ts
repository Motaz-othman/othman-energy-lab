// Browser side of the AI agents: builds the consented request (room numbers, names, categories, areas, heights; label
// texts for the recognition agent; never linework, coordinates or files), stamps it with a revision of the room data so
// a proposal made for an older model is refused, and applies only the proposals the engineer approves, as ordinary edits.
import type { Answers } from '../build';
import type { Project, RawImport, Space } from '../types';
import { validateProposal, type Proposal, type RevisionView, type Role } from './controller';
import { LIMITS } from './limits';

export interface AiRequestInput { role: Role; task: string; projectId: string; raw: RawImport; project: Project }
const roomOf = (s: Space) => ({ id: s.id, number: s.number || '', name: s.name || '', category: s.category, conditioning: s.conditioning, floorArea: +s.floorArea.toFixed(2), clearHeight: +s.clearHeight.toFixed(2) });

function fnv(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
export const revisionOf = (p: Project) => 'r' + fnv(p.building.spaces.map((s) => [s.id, s.number, s.name, s.category, s.conditioning, s.clearHeight.toFixed(2)].join('|')).join('\n'));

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
  const rooms = i.project.building.spaces.slice(0, LIMITS.rooms).map(roomOf);
  const ents = i.role === 'architect' ? labelEntities(i.raw, i.project) : [];
  // the recognition agent sees which label lies in which room as a short document per room
  const byRoom = new Map<string, string[]>(); for (const e of ents) byRoom.set(e.room, [...(byRoom.get(e.room) || []), `${e.id}="${e.text}"`]);
  const documents = [...byRoom].slice(0, LIMITS.docs).map(([room, l]) => ({ id: 'D' + room, text: `Room ${room}: labels ${l.join(', ')}`.slice(0, LIMITS.docText) }));
  return {
    consent: true, role: i.role, kind: i.role === 'architect' ? 'advanced' : 'quick', task: i.task.slice(0, LIMITS.task),
    project: i.projectId.replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local', revision: revisionOf(i.project),
    requestId: 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10),
    rooms, entities: ents.map(({ id, kind, text }) => ({ id, kind, text })), documents,
  };
}
// what leaves the device, in words, for the consent line
export function payloadSummary(body: ReturnType<typeof buildRequest>) {
  const kb = new TextEncoder().encode(JSON.stringify(body)).length / 1024;
  return `${body.rooms.length} rooms (number, name, category, area, height)${body.entities.length ? `, ${body.entities.length} label texts` : ''} and your message, ${kb.toFixed(kb < 10 ? 1 : 0)} kB`;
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
