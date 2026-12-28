// Open questions: only what cannot reasonably be assumed. Heights, boundaries, opening sizes, categories and
// conditioning are preliminary assumptions applied at once (see the assumptions register); questions never block the
// workspace and each says which quantities wait for it. An answer is recorded as a confirmed statement and the model
// recalculates.
import type { Coordinated } from './coordinate';
import type { Project, Conditioning } from './types';
import type { Answers } from './build';
import { ringsArea } from './geom';
import { classifyName, categoryById, ALL_CATEGORIES } from './classify';
import { register } from './schedule';

export type QKind = 'units' | 'north' | 'assumptions';
export interface Question { kind: QKind; text: string; affects: string; tip?: string; files?: string[]; count?: number; area?: number }

export function essentialQuestions(c: Coordinated, ans: Answers, preview?: Project): Question[] {
  const q: Question[] = [];
  const inferred = c.findings.filter((f) => f.code === 'units-inferred');
  if (inferred.length && !ans.unitsConfirmed)
    q.push({ kind: 'units', affects: 'all dimensions', text: `Drawing units are not stated in ${inferred.map((f) => f.source?.file).join(', ')}. Room sizes indicate millimetres.`, files: inferred.map((f) => f.source!.file) });
  if (!c.north && ans.north === undefined) q.push({ kind: 'north', affects: 'compass orientation of walls and windows; gbXML', text: 'True north is not identified; plan up is assumed to be north (0°). Enter the angle, or turn the north arrow on the plan.', tip: 'Angle of true north measured clockwise from the top of the plan. 0 when plan up is north.' });
  if (preview) {
    const n = register(preview).filter((r) => r.st === 'assumed').length;
    if (n) q.push({ kind: 'assumptions', affects: 'quantities marked Assumed', text: `${n} preliminary assumption${n > 1 ? 's' : ''} applied (heights, boundaries, categories, conditioning).`, count: n });
  }
  return q;
}

export interface CategoryRow { id: string; label: string; count: number; area: number; proposed: Conditioning; fromFile?: boolean; names: string[]; shaft?: boolean }
export function categoryRows(c: Coordinated & { conditions?: Record<string, Conditioning> }, ans: Answers): CategoryRow[] {
  const rows = new Map<string, CategoryRow>();
  for (const r of c.rooms) {
    const cat = classifyName(r.name || r.number || '');
    const row = rows.get(cat.id) || { id: cat.id, label: cat.label, count: 0, area: 0, proposed: cat.conditioning, names: [], shaft: cat.shaft };
    row.count++; row.area += ringsArea([r.ring, ...(r.holes || [])]);
    const nm = (r.name || '(no name)').toUpperCase();
    if (!row.names.includes(nm) && row.names.length < 6) row.names.push(nm);
    rows.set(cat.id, row);
  }
  // conditions stated in the model file (gbXML conditionType): majority per category becomes the proposal
  if (c.conditions || c.rooms.some(r => r.conditioning)) {
    const votes = new Map<string, Map<Conditioning, number>>();
    for (const r of c.rooms) {
      const v = r.conditioning ?? c.conditions?.[r.ref.entity]; if (!v) continue;
      const id = classifyName(r.name || r.number || '').id;
      const m = votes.get(id) || new Map(); m.set(v, (m.get(v) || 0) + 1); votes.set(id, m);
    }
    for (const [id, m] of votes) { const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0]; const row = rows.get(id); if (row && best) { row.proposed = best[0]; row.fromFile = true; } }
  }
  for (const row of rows.values()) if (ans.categories[row.id]) row.proposed = ans.categories[row.id];
  const order = ALL_CATEGORIES.map((x) => x.id);
  return [...rows.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
export const categoryOptions = () => ALL_CATEGORIES.map((c) => ({ id: c.id, label: categoryById(c.id).label }));
