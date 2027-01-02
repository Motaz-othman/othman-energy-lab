// Re-entry into the pipeline at Stage H (boundary candidates) for floors whose evidence model is kept: overrides from the
// engineer or an approved AI investigation, and evidence that arrives after the import. The same functions solve the
// floor as the import did, so the authoritative model (build.ts) and every simulation (AI investigation) see the rooms the
// evidence and the overrides give, never a patched copy.
import type { ArchFloor, RawImport, RawOpening, RawRoom } from '../types';
import type { Coordinated } from '../coordinate';
import { solveRooms, type Solution } from '../topo/solve';
import { boundaryProblem, type BoundaryProblem } from './boundaries';
import { assembleRooms, type Assembled } from './rooms';
import { applySpaceRules } from '../arch/spacerules';
import type { FloorEvidence, Override, ScheduleEntry } from './types';

export function solveFloor(ev: FloorEvidence, overrides: Override[] = [], o: { alternatives?: number } = {}, arch?: ArchFloor): { prob: BoundaryProblem; sol: Solution; A: Assembled; rules?: ArchFloor['rules'] } {
  const prob = boundaryProblem(ev, overrides, o);
  const sol = solveRooms(prob.solids, prob.seps, prob.labels, prob.opts);
  const A = assembleRooms(ev, prob, sol); if (!arch) return { prob, sol, A };
  // the floor solved again gets the space rules again (showers, outdoor areas)
  const r = applySpaceRules(A.rooms, A.openings, { ...arch, bodies: A.bodies, openings: A.archOpenings, rooms: A.archRooms, rules: undefined });
  return { prob, sol, A: { ...A, rooms: r.rooms, openings: r.openings, archOpenings: r.arch.openings, archRooms: r.arch.rooms, findings: [...A.findings, ...r.findings] }, rules: r.arch.rules };
}

// Schedule evidence from other sheets (a room schedule drawing, the AI's reading of a table): each v2 floor whose room
// numbers appear in the schedule is solved again with those stated areas. Returns the import with those floors replaced
// and how many floors and rooms the schedule reached.
export function applyScheduleEvidence(c: Coordinated, entries: ScheduleEntry[]): { c: Coordinated; floors: number; matched: number } {
  const withArea = entries.filter((e) => e.area && e.area > 0);
  if (!withArea.length || !c.arch?.some((a) => a.evidence)) return { c, floors: 0, matched: 0 };
  let out: Coordinated = { ...c, arch: [...(c.arch || [])] }, floors = 0, matched = 0;
  for (let k = 0; k < out.arch!.length; k++) {
    const arch = out.arch![k], ev = arch.evidence; if (!ev || !c.floors.some((f) => f.key === arch.floorKey)) continue;
    const ids = new Set(ev.labels.map((l) => l.text));
    const mine = withArea.filter((e) => ids.has('#' + e.number) && !ev.areas.some((a) => a.identity === '#' + e.number && (a.source === 'schedule' || a.source === 'ai-schedule')));
    if (!mine.length) continue;
    const areas = [...ev.areas.filter((a) => !mine.some((e) => a.identity === '#' + e.number)), ...mine.map((e) => ({ identity: '#' + e.number, area: e.area!, source: e.source, ref: e.ref }))];
    const ev2: FloorEvidence = { ...ev, floorKey: arch.floorKey, areas, schedule: [...(ev.schedule || []), ...mine] };
    const { sol, A, rules } = solveFloor(ev2, [], {}, arch);
    const file = arch.file, isMine = (r: { floorKey: string; ref: { file: string } }) => r.floorKey === arch.floorKey && r.ref.file === file;
    out = { ...out,
      rooms: [...out.rooms.filter((r) => !(isMine(r) && r.ref.entity.startsWith('arch:'))), ...A.rooms],
      openings: [...A.openings, ...out.openings.filter((op) => !(isMine(op) && op.ref.layer === '(detected)') && !(op.floorKey === arch.floorKey && A.openings.some((d) => Math.hypot(d.at[0] - op.at[0], d.at[1] - op.at[1]) < Math.max(0.4, d.width / 2))))],
      findings: [...out.findings.filter((f) => !(f.source?.file === file && ASSEMBLY.has(f.code))), ...A.findings] };
    out.arch![k] = { ...arch, evidence: ev2, bodies: A.bodies, openings: A.archOpenings, rooms: A.archRooms, outside: A.outside, tags: A.tags, rules, solution: { decisions: sol.decisions, alternatives: sol.alternatives, cost: sol.cost } };
    floors++; matched += mine.length;
  }
  return { c: out, floors, matched };
}

// finding codes produced by room assembly (replaced when a floor is solved again); conventions, wall and glazing findings
// come from the drawing primitives and stay
const ASSEMBLY = new Set(['slivers', 'merged-rooms', 'unnamed', 'size-tag', 'rooms-undivided', 'columns-in-room', 'open-gap', 'external-gap', 'doorway-no-symbol', 'wide-glazing', 'label-outside', 'no-rooms', 'topology-decisions', 'leader-labels', 'shower-joined', 'outdoor-area', 'white-filled']);
const memo = new WeakMap<Coordinated, { key: string; out: Coordinated }>();

// the coordinated import with the floors that have overrides solved again (a new object; the import stays as read)
export function withOverrides(c: Coordinated, overrides: Override[] | undefined): Coordinated {
  if (!overrides?.length) return c;
  const key = JSON.stringify(overrides), hit = memo.get(c);
  if (hit && hit.key === key) return hit.out;
  const floors = [...new Set(overrides.map((x) => x.floorKey))];
  let out: Coordinated = c;
  for (const fk of floors) {
    const arch = c.arch?.find((a) => a.floorKey === fk && a.evidence);
    if (!arch?.evidence || !c.floors.some((f) => f.key === fk)) continue;
    const ev: FloorEvidence = { ...arch.evidence, floorKey: fk };
    const { sol, A, rules } = solveFloor(ev, overrides, {}, arch);
    const file = arch.file;
    const mine = (r: { floorKey: string; ref: { file: string; entity?: string; layer?: string } }) => r.floorKey === fk && r.ref.file === file;
    const rooms: RawRoom[] = [...out.rooms.filter((r) => !(mine(r) && r.ref.entity.startsWith('arch:'))), ...A.rooms];
    // what other documents gave an opening (a door or window schedule's height and sill) stays with it
    const det = A.openings.map((d) => { const o = out.openings.find((x) => x.floorKey === fk && x.type === d.type && Math.hypot(x.at[0] - d.at[0], x.at[1] - d.at[1]) < 0.1 && (x.height !== undefined || x.sill !== undefined));
      return o ? { ...d, ...(o.height !== undefined ? { height: o.height } : {}), ...(o.sill !== undefined ? { sill: o.sill } : {}), ...(o.note ? { note: o.note } : {}) } : d; });
    const openings: RawOpening[] = [...det, ...out.openings.filter((op) => !(mine(op) && op.ref.layer === '(detected)') && !(op.floorKey === fk && det.some((d) => Math.hypot(d.at[0] - op.at[0], d.at[1] - op.at[1]) < Math.max(0.4, d.width / 2))))];
    const findings: RawImport['findings'] = [...out.findings.filter((f) => !(f.source?.file === file && ASSEMBLY.has(f.code))), ...A.findings];
    const archs = (out.arch || []).map((a) => (a === arch || (a.floorKey === fk && a.file === file) ? { ...a, bodies: A.bodies, openings: A.archOpenings, rooms: A.archRooms, outside: A.outside, tags: A.tags, rules, solution: { decisions: sol.decisions, alternatives: sol.alternatives, cost: sol.cost } } : a));
    out = { ...out, rooms, openings, findings, arch: archs };
  }
  memo.set(c, { key, out });
  return out;
}
