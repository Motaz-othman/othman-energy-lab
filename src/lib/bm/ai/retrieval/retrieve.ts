// Issue-specific evidence retrieval (brief section 13). Runs on the device over the current project only (the owner and
// project filter is the project object itself: nothing from another project is reachable). Four sources:
//   project     drawing labels and texts near the room or region (spatial grid), neighbouring rooms and their connection
//   memory      this project's confirmed decisions and accepted corrections for similar rooms (same name or category)
//   knowledge   the general knowledge card of the category concerned (typical areas, access, zoning note)
//   architectural  how the room was formed (inferred divisions, uncovered area) where it bears on the issue
// Exact matching for identifiers (room numbers, ids), spatial search for geometry; no semantic index (no measured need,
// no paid infrastructure). Every item carries its source reference, scope, revision and relevance; drawing text is
// marked untrusted. The result is cut to a token budget, most relevant first.
import type { P2, Project, Space, RoomLabel } from '../../types';
import type { Answers } from '../../build';
import * as G from '../../geom';
import { cardOf } from '../verify/knowledge';
import { modelRevision } from '../verify/fingerprint';
import type { IssueType } from '../geometry/issues';

export type EvidenceKind = 'label' | 'neighbour' | 'decision' | 'correction' | 'knowledge' | 'formation';
export interface Retrieved { kind: EvidenceKind; ref: string; text: string; scope: 'room' | 'floor' | 'project' | 'general'; revision: string; relevance: number; untrusted?: boolean }
export interface Query { roomId?: string; region?: { rings: P2[][]; at: P2 }; floorId?: string; issueType?: IssueType | 'classification'; tokenBudget?: number; radius?: number }

// a uniform grid over label positions, one per floor (built once per project)
class Grid {
  private cells = new Map<string, RoomLabel[]>();
  constructor(private size: number) {}
  add(l: RoomLabel) { const k = this.key(l.at); (this.cells.get(k) || this.cells.set(k, []).get(k)!).push(l); }
  private key(p: P2) { return Math.floor(p[0] / this.size) + ',' + Math.floor(p[1] / this.size); }
  near(p: P2, r: number): RoomLabel[] {
    const out: RoomLabel[] = [], n = Math.ceil(r / this.size), cx = Math.floor(p[0] / this.size), cy = Math.floor(p[1] / this.size);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const l of this.cells.get(cx + i + ',' + (cy + j)) || []) if (G.dist(l.at, p) <= r) out.push(l);
    return out;
  }
}
const grids = new WeakMap<Project, Map<string, Grid>>();
function gridOf(p: Project, floorId: string): Grid {
  let m = grids.get(p); if (!m) grids.set(p, (m = new Map()));
  let g = m.get(floorId);
  if (!g) {
    g = new Grid(5);
    const a = p.architecture?.find((x) => x.floorKey === floorId);
    const seen = new Set<string>();
    // labels found by wall detection; for drawings with room outlines, the texts of the drawing overlay of that floor
    const src: RoomLabel[] = a ? [...a.rooms.flatMap((r) => r.labels), ...a.outside, ...(a.tags || [])]
      : (p.drawing || []).filter((d) => d.floorKey === floorId).flatMap((d, i) => d.texts.map((t, k) => ({ text: t.text, at: t.at, ref: `${d.file}#t${i}.${k}`, kind: 'name' as const })));
    for (const l of src) { const k = l.ref + '|' + l.text; if (!seen.has(k)) { seen.add(k); g.add(l); } }
    m.set(floorId, g);
  }
  return g;
}

export function retrieveEvidence(p: Project, ans: Answers, q: Query): Retrieved[] {
  const revision = modelRevision(p), out: Retrieved[] = [];
  const byId = new Map(p.building.spaces.map((s) => [s.id, s]));
  const room = q.roomId ? byId.get(q.roomId) : undefined;
  const floorId = room?.floorId ?? q.floorId;
  const rings = room?.rings ?? q.region?.rings;
  const center: P2 | undefined = rings ? G.ringsCentroid(rings) : q.region?.at;
  const name = (s: Space) => [s.number, s.name].filter(Boolean).join(' ') || s.id;

  // project: labels inside (most relevant) and near the room or region, on its floor only
  if (floorId && center && rings) {
    const r = q.radius ?? Math.max(4, Math.sqrt(Math.abs(G.ringsArea(rings))));
    for (const l of gridOf(p, floorId).near(center, r)) {
      const inside = G.pointInRings(l.at, rings);
      out.push({ kind: 'label', ref: l.ref, text: `${inside ? 'inside' : `${G.dist(l.at, center).toFixed(1)} m away`}: "${l.text.replace(/\s+/g, ' ').slice(0, 60)}"`, scope: 'floor', revision, relevance: inside ? 0.95 : 0.6 - 0.3 * (G.dist(l.at, center) / r), untrusted: true });
    }
  }
  // project: neighbours across the room's walls, with how they connect
  if (room) {
    const nb = new Map<string, { len: number; door: boolean; passage: boolean; window: boolean }>();
    for (const f of room.surfaces) if (f.kind === 'wall' && f.adjacentSpaceId) {
      const e = nb.get(f.adjacentSpaceId) || { len: 0, door: false, passage: false, window: false };
      e.len += f.edge ? f.edge.t1 - f.edge.t0 : 0;
      for (const o of f.openings) { if (o.type === 'door') e.door = true; if (o.type === 'passage') e.passage = true; if (o.type === 'window') e.window = true; }
      nb.set(f.adjacentSpaceId, e);
    }
    for (const [id, e] of nb) { const s = byId.get(id); if (!s) continue;
      out.push({ kind: 'neighbour', ref: id, text: `${name(s)} (${s.category}), ${e.len.toFixed(1)} m shared, ${e.door ? 'door' : e.passage ? 'open passage' : e.window ? 'window' : 'wall'}`, scope: 'room', revision, relevance: e.door || e.passage ? 0.8 : 0.5 }); }
  }
  // memory: this project's confirmed decisions for rooms with the same name, and accepted corrections
  if (room) {
    const key = room.name.trim().toLowerCase();
    for (const s of p.building.spaces) if (s.id !== room.id && key && s.name.trim().toLowerCase() === key) {
      const ov = ans.spaces[s.id];
      if (ov?.category || ov?.conditioning) out.push({ kind: 'decision', ref: s.id, text: `engineer confirmed ${name(s)}: ${[ov.category && 'category ' + ov.category, ov.conditioning && 'conditioning ' + ov.conditioning].filter(Boolean).join(', ')}`, scope: 'project', revision, relevance: 0.9 });
    }
  }
  for (const e of ans.edits || []) if (e.why?.confirmed && e.why.issue && (!q.issueType || q.issueType !== 'classification'))
    out.push({ kind: 'correction', ref: e.why.candidate || e.op, text: `accepted correction: ${e.op}${e.why.reason ? ' (' + e.why.reason.slice(0, 60) + ')' : ''}`, scope: 'project', revision, relevance: 0.4 });
  // knowledge: the category card
  if (room) { const card = cardOf(room.category); if (card) out.push({ kind: 'knowledge', ref: 'card:' + card.id, text: `${room.category}: typical ${card.typ[0]}-${card.typ[1]} m², ${card.access === 'door' ? 'reached through a door or passage' : card.access === 'none' ? 'no access expected' : 'any access'}. ${card.note}`.slice(0, 220), scope: 'general', revision, relevance: q.issueType === 'classification' ? 0.85 : 0.45 }); }
  // architectural: how the room was formed
  if (room) { const v = room.surfaces.filter((f) => f.origin === 'virtual-division').length; if (v) out.push({ kind: 'formation', ref: room.id, text: `${v} boundar${v > 1 ? 'ies' : 'y'} inferred (no wall drawn)`, scope: 'room', revision, relevance: q.issueType === 'merged-space' || q.issueType === 'virtual-division' ? 0.85 : 0.35 }); }

  out.sort((a, b) => b.relevance - a.relevance);
  const budget = (q.tokenBudget ?? 300) * 4; let used = 0;
  return out.filter((x) => (used += x.text.length + 12) <= budget);
}
