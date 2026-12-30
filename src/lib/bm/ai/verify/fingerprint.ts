// Revisions and fingerprints for verification (brief section 16). Two different things:
//   modelRevision   one digest of the whole model (rooms, rings, holes, levels, surfaces, boundaries, adjacencies,
//                   openings, engineering values): a reply computed for another revision is stale and is refused;
//   itemFingerprint one digest per review item, from the project scope and only what the decision depends on (the
//                   room's own canonical geometry and values, its neighbours, the skill, knowledge and model versions):
//                   an unchanged room in a changed model keeps its cached decision, a changed one does not.
// Canonical: coordinates rounded to the millimetre, lists in a stable order. Two independent 32-bit FNV-1a passes give a
// 64-bit digest (fast, synchronous; not a security hash: it detects changes, it does not authenticate).
import type { Project, Space } from '../../types';
import type { Review, ReviewItem } from '../review';
import { skillsText } from './skills';
import { knowledgeText } from './knowledge';
import { MODELS } from '../models';

function fnv(s: string, seed = 0x811c9dc5) { let h = seed; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
export const digest = (s: string) => fnv(s).toString(36).padStart(7, '0') + fnv(s, 0x01000193 ^ 0x9e3779b9).toString(36).padStart(7, '0');

const mm = (x: number) => Math.round(x * 1000);
const ringKey = (r: [number, number][] | number[][]) => r.map((p) => mm(p[0]) + ',' + mm(p[1])).join(' ');
const topKey = (s: Space) => JSON.stringify(s.top, (_k, v) => (typeof v === 'number' ? mm(v) : v));
export function spaceGeometry(s: Space) { return [s.floorId, s.rings.map(ringKey).join('|'), mm(s.z0), topKey(s)].join(';'); }
export function spaceBoundaries(s: Space) {
  return s.surfaces.map((f) => [f.kind, f.boundary, mm(f.grossArea), ...(f.openings || []).map((o) => [o.type, mm(o.t0), mm(o.width), mm(o.height), mm(o.sill)].join(':'))].join('/')).sort().join(' ');
}
export function spaceAdjacency(s: Space) { return [...new Set(s.surfaces.map((f) => f.adjacentSpaceId).filter(Boolean))].sort().join(' '); }
export function spaceValues(s: Space) { return [s.number, s.name, s.category, s.conditioning, mm(s.clearHeight), s.st?.name, s.st?.category, s.st?.conditioning].join('|'); }

export function modelRevision(p: Project): string {
  const sp = [...p.building.spaces].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return 'r' + digest(sp.map((s) => [s.id, spaceGeometry(s), spaceBoundaries(s), spaceAdjacency(s), spaceValues(s)].join('#')).join('\n') + '\nN' + mm(p.north?.deg ?? 0));
}

export const SKILL_VERSION = digest(skillsText());
export const KNOWLEDGE_VERSION = digest(knowledgeText());
export const MODEL_VERSION = MODELS.verifier;

export interface VerificationFingerprint {
  projectId: string; drawingRevision: string; geometryRevision: string; boundaryRevision: string; adjacencyRevision: string;
  engineeringRevision: string; skillVersion: string; knowledgeVersion: string; modelVersion: string;
}
// geometry translated to the room's own origin: the same room moved with its whole floor (an alignment) keeps its decision
function localGeometry(s: Space) {
  const r0 = s.rings[0]; let x0 = Infinity, y0 = Infinity; for (const [x, y] of r0) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); }
  return s.rings.map((r) => ringKey(r.map(([x, y]) => [x - x0, y - y0]))).join('|') + ';' + mm(s.clearHeight) + ';' + topKey(s);
}
export function itemFingerprint(it: ReviewItem, rv: Review, p: Project, scope: { projectId: string; drawingRevision?: string }): VerificationFingerprint {
  const by = new Map(p.building.spaces.map((s) => [s.id, s])), s = by.get(it.room);
  const nb = s ? [...new Set(s.surfaces.map((f) => f.adjacentSpaceId).filter((x): x is string => !!x))].sort().map((id) => by.get(id)).filter((x): x is Space => !!x) : [];
  return {
    projectId: scope.projectId,
    drawingRevision: scope.drawingRevision || '',
    geometryRevision: s ? digest(localGeometry(s)) : '',
    boundaryRevision: s ? digest(spaceBoundaries(s)) : '',
    adjacencyRevision: digest(nb.map((o) => [spaceValues(o), mm(o.floorArea)].join('|')).join('\n')),
    engineeringRevision: digest((s ? spaceValues(s) : '') + '\n' + it.kind + ' ' + it.options.map((o) => o.replace(/R\d+/, 'R')).join(' ') + '\n' + it.doubts.map((d) => d.code).join(' ')),
    skillVersion: it.skill + '@' + SKILL_VERSION, knowledgeVersion: KNOWLEDGE_VERSION, modelVersion: MODEL_VERSION,
  };
}
export const fingerprintKey = (f: VerificationFingerprint) => 'v2:' + digest(Object.values(f).join('\u0001'));
