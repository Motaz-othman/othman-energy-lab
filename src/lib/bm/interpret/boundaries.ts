// Stage H: boundary candidates for the topology solver, from the shared evidence model and any overrides (an engineer's or
// an approved AI investigation's decision about one candidate). Each candidate's cost is minus the sum of its evidence
// (log-odds for "this is a boundary"). A wall whose evidence is overwhelming and uncontested is given to the solver as a
// fixed solid (it could never be worth removing, and fixing it keeps large floors fast); every other wall, every line
// candidate and every opening is a separator the solver decides, together with the implied divisions it generates.
import type { P2 } from '../types';
import { geomOn } from '../arch/geomflags';
import * as G from '../geom';
import type { Solid, Separator, SolveOpts, Label } from '../topo/solve';
import type { FloorEvidence, EvItem, Override } from './types';

export const LOCK = 4.5;   // summed evidence at which an uncontested wall is fixed
const FORCE = 20;          // an override outweighs any drawing evidence

export interface BoundaryProblem { solids: Solid[]; seps: Separator[]; labels: Label[]; opts: SolveOpts; locked: string[] }

export const evScore = (ev: EvItem[]) => ev.reduce((t, e) => t + e.weight, 0);
// a thin band along a partition, reaching 2 cm into the walls at its ends so it meets them in the arrangement
// a virtual (air) boundary has no thickness: 2 mm like the solver's own implied cuts, so it takes no floor area (a
// 30 mm band took 0.03 m2 per metre from the rooms it divides; switch virtualThin); an added partition keeps its band
const bandOf = (a0: P2, b0: P2, t = 0.015): P2[] => { const d = G.unit(G.sub(b0, a0)), n: P2 = [-d[1] * t, d[0] * t], a = G.sub(a0, G.mul(d, 0.02)), b = G.add(b0, G.mul(d, 0.02)); return [G.add(a, n), G.add(b, n), G.sub(b, n), G.sub(a, n)]; };
export const overrideId = (a: P2, b: P2) => 'OV' + [a, b].map((p) => p.map((v) => Math.round(v * 1000)).join(',')).sort().join('|').split('').reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261).toString(36);

export function boundaryProblem(ev: FloorEvidence, overrides: Override[] = [], o: { cuts?: boolean; alternatives?: number } = {}): BoundaryProblem {
  const mine = overrides.filter((x) => x.floorKey === ev.floorKey);
  const forced = new Map<string, EvItem>();
  for (const x of mine) if ('candidate' in x) forced.set(x.candidate, { source: x.by === 'ai' ? 'investigator' : 'engineer', note: (x.set === 'boundary' ? 'confirmed as a boundary' : 'confirmed as no boundary') + (x.reason ? `: ${x.reason}` : ''), weight: x.set === 'boundary' ? FORCE : -FORCE });
  const solids: Solid[] = [], seps: Separator[] = [], locked: string[] = [];
  for (const c of ev.walls) {
    if (c.status !== 'candidate') continue;
    const f = forced.get(c.id), items = f ? [...c.ev, f] : c.ev, score = evScore(items);
    if (c.kind === 'column') { if (!f || f.weight > 0) solids.push({ id: c.id, ring: c.ring, kind: 'column' }); continue; }
    if (!f && score >= LOCK && c.ev.every((e) => e.weight >= 0)) { solids.push({ id: c.id, ring: c.ring, kind: 'wall' }); locked.push(c.id); continue; }
    seps.push({ id: c.id, ring: c.ring, kind: c.kind === 'wall' ? 'wall' : 'partition', cost: -score, ...(c.tryOn ? { tryOn: true } : {}), why: items.map((e) => e.note).join('; ') });
  }
  for (const s of ev.seps) { const f = forced.get(s.id), items = f ? [...s.ev, f] : s.ev; seps.push({ id: s.id, ring: s.ring, kind: s.kind, cost: -evScore(items), why: items.map((e) => e.note).join('; ') }); }
  // a boundary the engineer or an approved investigation drew along drawn lines (exact geometry from the drawing)
  // a virtual one (a thermal-zone division where nothing is drawn) bounds the rooms as an inferred division, not a wall
  for (const x of mine) if ('add' in x) seps.push({ id: overrideId(x.add.a, x.add.b), ring: x.virtual && geomOn('virtualThin') ? bandOf(x.add.a, x.add.b, 0.001) : bandOf(x.add.a, x.add.b), kind: x.virtual ? 'virtual' : 'partition', cost: -FORCE, why: (x.by === 'ai' ? 'added by the AI investigation' : 'added by the engineer') + (x.virtual ? ' as a virtual thermal boundary' : '') + (x.reason ? `: ${x.reason}` : ''), line: [x.add.a, x.add.b] });
  const areas: Record<string, number> = {}; for (const a of ev.areas) areas[a.identity] = a.area;
  return { solids, seps, labels: ev.labels, locked, opts: { cuts: o.cuts ?? true, areas, pairs: ev.pairs.map((p) => ({ a: p.a, b: p.b, separate: p.separate, w: p.w })), alternatives: o.alternatives ?? 12, fill: geomOn('fillFloor') } };
}
