// Candidate corrections for one geometric issue (brief section 8). Every candidate is generated locally from drawing
// geometry (coverage pieces, wall-line divisions, existing rooms): the AI only chooses among their ids, it never
// supplies coordinates. The unchanged state is always a candidate ('keep').
import type { P2, Project, RawRoom, RoomLabel } from '../../types';
import type { Coordinated } from '../../coordinate';
import type { Answers } from '../../build';
import { applyEdits, roomKey, type Edit } from '../../arch/edit';
import { partitionByCuts } from '../../arch/partition';
import * as G from '../../geom';
import { digest } from '../verify/fingerprint';
import { withOverrides } from '../../interpret/resolve';
import { identitiesOf, uncertainDivisions, type GeometryIssue } from './issues';
import type { Override } from '../../interpret/types';

type Body<E> = E extends unknown ? Omit<E, 't' | 'why'> : never;
export type EditBody = Body<Edit>;
export interface Change { edits?: EditBody[]; alignment?: Record<string, 'as-drawn' | 'confirmed'>; overrides?: Override[] }
export interface Candidate {
  id: string; issueId: string; label: string; change: Change;
  consequential: boolean;     // changes rooms (adds, deletes, divides, moves a storey): needs the engineer's confirmation
  evidence: string[];         // source references the candidate rests on
}

export const KEEP = 'keep';
const cid = (issue: GeometryIssue, change: Change) => 'c' + digest(issue.id + JSON.stringify(change)).slice(0, 8);
const keep = (issue: GeometryIssue): Candidate => ({ id: KEEP, issueId: issue.id, label: 'keep the model as it is', change: {}, consequential: false, evidence: [] });

// the rooms as currently corrected (the engineer's edits replayed), by source key
export function liveRooms(c: Coordinated, ans: Answers): Map<string, RawRoom> {
  return new Map(applyEdits(withOverrides(c, ans.overrides).rooms, ans.edits).rooms.map((r) => [roomKey(r), r]));
}

export function geometryCandidates(issue: GeometryIssue, p: Project, c: Coordinated, ans: Answers): Candidate[] {
  const out: Candidate[] = [keep(issue)];
  const add = (label: string, change: Change, evidence: string[] = [], consequential = true) => {
    const x: Candidate = { id: cid(issue, change), issueId: issue.id, label, change, consequential, evidence };
    if (!out.some((o) => o.id === x.id)) out.push(x);
  };
  const byId = new Map(p.building.spaces.map((s) => [s.id, s]));
  const keyOf = (id: string) => { const s = byId.get(id); return s ? s.source.file + '|' + s.source.entity : ''; };
  const label = (id: string) => { const s = byId.get(id); return s ? s.number || s.name || id : id; };

  if (issue.type === 'missing-space' && issue.region && issue.floorId) {
    // a new room over the uncovered area, carrying the drawing labels found inside it
    const arch = p.architecture?.find((a) => a.floorKey === issue.floorId);
    const ring = issue.region.rings[0];
    const labels: RoomLabel[] = arch ? [...arch.rooms.flatMap((r) => r.labels), ...arch.outside, ...(arch.tags || [])].filter((l) => G.pointInRing(l.at, ring)) : [];
    const file = p.sources[0]?.file || 'model';
    const room = `${file}|AI-${issue.id.slice(2, 10)}`;
    add(`add a room of ${issue.region.area.toFixed(1)} m² over the uncovered area${labels.length ? ` (labels inside: ${[...new Set(labels.map((l) => l.text))].slice(0, 3).join(', ')})` : ''}`,
      { edits: [{ op: 'add', room, floorKey: issue.floorId, ring, labels }] }, labels.map((l) => l.ref));
  }
  if (issue.type === 'duplicate-space') for (const id of issue.spaceIds) add(`delete ${label(id)} (the other room keeps the area)`, { edits: [{ op: 'delete', room: keyOf(id) }] });
  if (issue.type === 'outside-footprint') for (const id of issue.spaceIds) add(`delete ${label(id)} (drawn outside the building)`, { edits: [{ op: 'delete', room: keyOf(id) }] });

  if (issue.type === 'merged-space') {
    // divisions along the drawn wall lines, at increasing reach: each distinct set of cuts is one candidate
    const id = issue.spaceIds[0], r = liveRooms(c, ans).get(keyOf(id));
    if (r) {
      const seen = new Map<string, P2>(); for (const l of (r.labels || []).filter((x) => x.kind !== 'size')) { const t = l.text.split('\n')[0].trim(); if (t && !seen.has(t)) seen.set(t, l.at); }
      const tags = [...seen.values()];
      if (tags.length >= 2 && tags.length <= 6) for (const maxCut of [6, 9, 12]) {
        const parts = partitionByCuts([r.ring, ...(r.holes || [])], tags, { maxCut });
        if (!parts) continue;
        const cuts: { a: P2; b: P2 }[] = []; for (const pt of parts) for (const k of pt.cuts) if (!cuts.some((x) => G.dist(x.a, k.a) < 1e-6 && G.dist(x.b, k.b) < 1e-6)) cuts.push(k);
        const edits = splitEdits(roomKey(r), r, cuts); if (!edits) continue;
        add(`divide ${label(id)} into ${parts.length} rooms along ${cuts.length} wall line${cuts.length > 1 ? 's' : ''} (${parts.map((x) => G.ringsArea(x.rings).toFixed(1)).join(' + ')} m²)`, { edits }, r.labels.map((l) => l.ref));
      }
    }
  }
  if (issue.type === 'incorrect-boundary' && issue.floorId) {
    // the solver's own competing decisions that change this room (alternatives it scored close to its choice): each is
    // one candidate, a boundary decision for the solver to solve again with. Never a coordinate from the AI.
    const s = byId.get(issue.spaceIds[0]), arch = p.architecture?.find((a) => a.floorKey === issue.floorId && a.evidence && a.solution);
    const used = new Set((ans.overrides || []).filter((o): o is Extract<Override, { candidate: string }> => 'candidate' in o && o.floorKey === issue.floorId).map((o) => o.candidate));
    if (s && arch?.solution) {
      const mine = new Set(identitiesOf(s, new Set(arch.solution.alternatives.flatMap((x) => [...x.before.flat(), ...x.after.flat()]))));
      const alts = arch.solution.alternatives.filter((x) => !used.has(x.sep) && [...x.before, ...x.after].some((g) => g.some((id) => mine.has(id))))
        // labelled rooms are never joined by a candidate (two names in one region after it, not before)
        .filter((x) => !x.after.some((g) => g.length > 1 && !x.before.some((b) => g.every((id) => b.includes(id)))))
        .sort((a, b) => a.delta - b.delta).slice(0, 4);
      for (const x of alts) {
        const others = [...new Set([...x.before.flat(), ...x.after.flat()].filter((id) => !mine.has(id)))];
        const what = x.active ? 'open' : 'close';
        add(`${what} the competing boundary ${x.sep} (${x.kind}) at ${label(s.id)}${others.length ? ` (also changes ${others.slice(0, 3).map((o) => o.replace(/^#/, '').split('@')[0]).join(', ')})` : ''}`,
          { overrides: [{ floorKey: issue.floorId, candidate: x.sep, set: x.active ? 'no-boundary' : 'boundary', by: 'ai', reason: `${issue.findingCodes[0] || 'boundary check'}: the solver's alternative at ${x.sep}` }] },
          [x.sep], others.length > 0);
      }
    }
  }
  if (issue.type === 'incorrect-boundary' && issue.floorId && issue.findingCodes[0] === 'division-uncertain') {
    // the solver's other cut for the same rooms, as a virtual (thermal-zone) boundary along its line: the line is the
    // solver's own candidate (a continuation of drawn wall faces), never a coordinate from the AI. It moves a division
    // between named rooms, so it always needs the engineer's confirmation
    const s = byId.get(issue.spaceIds[0]);
    // the current position, confirmed, is a candidate too: both settle the question, so the rule cannot pick one; the
    // AI (with the drawing evidence) or the engineer decides
    if (s) for (const v of uncertainDivisions(p, s)) add(`confirm the inferred boundary of ${label(s.id)} where it is`,
      { overrides: [{ floorKey: issue.floorId, add: { a: v.a, b: v.b }, virtual: true, by: 'ai', reason: 'division-uncertain: the current position confirmed' }] }, [v.id], false);
    if (s) for (const v of uncertainDivisions(p, s)) add(`move the inferred boundary of ${label(s.id)} to the other position the drawn walls support (extra cost ${v.swap!.toFixed(2)})`,
      { overrides: [{ floorKey: issue.floorId, add: { a: v.alt!.a, b: v.alt!.b }, virtual: true, by: 'ai', reason: 'division-uncertain: the solver\'s other cut for these rooms' }] }, [v.id], true);
  }
  if (issue.type === 'floor-misalignment' && issue.floorId) add('keep this storey as drawn (undo the core alignment)', { alignment: { [issue.floorId]: 'as-drawn' } }, [], true);
  return out;
}

// sequential split edits: each cut addresses the piece (key~1 / key~2 …) that contains it after the previous cuts
function splitEdits(key: string, r: RawRoom, cuts: { a: P2; b: P2 }[]): EditBody[] | null {
  let rooms: RawRoom[] = [r];
  const out: EditBody[] = [];
  for (const k of cuts) {
    const mid: P2 = [(k.a[0] + k.b[0]) / 2, (k.a[1] + k.b[1]) / 2];
    const host = rooms.find((x) => G.pointInRings(mid, [x.ring, ...(x.holes || [])])); if (!host) return null;
    const e: EditBody = { op: 'split', room: roomKey(host), a: k.a, b: k.b };
    const res = applyEdits(rooms, [{ ...e, t: 0 } as Edit]); if (res.skipped.length) return null;
    rooms = res.rooms; out.push(e);
  }
  return out.length ? out : null;
}
