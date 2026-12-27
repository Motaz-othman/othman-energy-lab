// Open questions: only what the drawings do not state and what changes the engineering model. They never block the
// workspace: the model is built at once and each question says which quantities wait for it. Ordered by what depends
// on them (heights and boundaries first). An answer is recorded as a confirmed statement and the model recalculates.
import type { Coordinated } from './coordinate';
import type { Project, Conditioning } from './types';
import { resolveFloors, type Answers } from './build';
import { ringsArea } from './geom';
import { classifyName, categoryById, CATEGORIES, UNCLASSIFIED } from './classify';

export type QKind = 'units' | 'floors' | 'north' | 'below' | 'above' | 'gaps' | 'openings' | 'conditioning';
export interface Question { kind: QKind; text: string; affects: string; tip?: string; floors?: { key: string; name: string; what: string[] }[]; files?: string[]; count?: number; area?: number }

const listN = (l: [number, string][]) => { const x = l.filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`); return x.length > 1 ? x.slice(0, -1).join(", ") + " and " + x[x.length - 1] : x[0] || "0 openings"; };
export function essentialQuestions(c: Coordinated, ans: Answers, preview?: Project): Question[] {
  const q: Question[] = [];
  const inferred = c.findings.filter((f) => f.code === 'units-inferred');
  if (inferred.length && !ans.unitsConfirmed)
    q.push({ kind: 'units', affects: 'all dimensions', text: `Drawing units are not stated in ${inferred.map((f) => f.source?.file).join(', ')}. Room sizes indicate millimetres.`, files: inferred.map((f) => f.source!.file) });
  const { missing } = resolveFloors(c.floors, ans);
  if (missing.length) q.push({ kind: 'floors', affects: missing.some((m) => m.what.includes('floorToFloor')) ? 'wall areas, envelope and volumes; gbXML' : 'air volumes', text: missing.length === c.floors.length ? 'Floor levels and heights are not in the drawings.' : 'Some floor heights are missing.', tip: 'Floor-to-floor sets wall areas and the analytical volume; the clear ceiling height sets the air volume. Upload a section with level marks (e.g. "FFL +4.000") to read them instead.', floors: missing });
  if (!c.north && ans.north === undefined) q.push({ kind: 'north', affects: 'orientation of walls and windows; gbXML', text: 'True north is not identified.', tip: 'Angle of true north measured clockwise from the top of the plan. 0 when plan up is north.' });
  if (!ans.below) q.push({ kind: 'below', affects: 'ground slab; gbXML', text: c.floors.length > 1 ? `Below the lowest floor (${c.floors[0].name}):` : 'Below the floor:' });
  if (!ans.above) q.push({ kind: 'above', affects: 'roof; gbXML', text: c.floors.length > 1 ? 'Above the top floor:' : 'Above the floor:' });
  if (preview && !ans.gaps) {
    const f = preview.findings.find((x) => x.code === 'unidentified-areas');
    if (f) q.push({ kind: 'gaps', affects: 'boundaries of the walls facing them; gbXML', text: `${f.message.replace(/\.$/, '')}. Their condition:`, tip: 'Enclosed areas between rooms with no room boundary (e.g. corridors or cores not drawn). Shown hatched in the plan view.' });
  }
  const noHeight = c.openings.filter((o) => o.height === undefined);
  if (noHeight.length && !ans.openings?.windowHeight && !ans.openings?.doorHeight)
    q.push({ kind: 'openings', affects: 'opening areas and net wall areas (defaults applied meanwhile)', text: `${listN([[noHeight.filter((o) => o.type === 'window').length, 'window'], [noHeight.filter((o) => o.type === 'door').length, 'door'], [noHeight.filter((o) => o.type === 'passage').length, 'open passage']])} ${noHeight.length === 1 ? 'has' : 'have'} no height in the drawings.`, tip: 'Applied to openings without a height attribute. Windows: head = sill + height.', count: noHeight.length });
  if (preview) {
    const asm = preview.building.spaces.filter((s) => s.st.conditioning === 'assumed');
    if (asm.length) q.push({ kind: 'conditioning', affects: 'conditioned area and volume (proposals applied meanwhile)', text: `Conditioning of ${asm.length} room${asm.length > 1 ? 's' : ''} is proposed from room names.`, tip: 'Shafts, lift wells and voids are excluded from conditioned area and volume; their walls stay as internal partitions. Individual rooms can be changed in the room schedule.', count: asm.length });
  }
  return q;
}

export interface CategoryRow { id: string; label: string; count: number; area: number; proposed: Conditioning; fromFile?: boolean; names: string[]; shaft?: boolean }
export function categoryRows(c: Coordinated & { conditions?: Record<string, Conditioning> }, ans: Answers): CategoryRow[] {
  const rows = new Map<string, CategoryRow>();
  for (const r of c.rooms) {
    const cat = classifyName((r.name || '') + ' ' + (r.number || ''));
    const row = rows.get(cat.id) || { id: cat.id, label: cat.label, count: 0, area: 0, proposed: cat.conditioning, names: [], shaft: cat.shaft };
    row.count++; row.area += ringsArea([r.ring, ...(r.holes || [])]);
    const nm = (r.name || '(no name)').toUpperCase();
    if (!row.names.includes(nm) && row.names.length < 6) row.names.push(nm);
    rows.set(cat.id, row);
  }
  // conditions stated in the model file (gbXML conditionType): majority per category becomes the proposal
  if (c.conditions) {
    const votes = new Map<string, Map<Conditioning, number>>();
    for (const r of c.rooms) {
      const v = c.conditions[r.ref.entity]; if (!v) continue;
      const id = classifyName((r.name || '') + ' ' + (r.number || '')).id;
      const m = votes.get(id) || new Map(); m.set(v, (m.get(v) || 0) + 1); votes.set(id, m);
    }
    for (const [id, m] of votes) { const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0]; const row = rows.get(id); if (row && best) { row.proposed = best[0]; row.fromFile = true; } }
  }
  for (const row of rows.values()) if (ans.categories[row.id]) row.proposed = ans.categories[row.id];
  const order = [...CATEGORIES.map((x) => x.id), UNCLASSIFIED.id];
  return [...rows.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
export const categoryOptions = () => [...CATEGORIES, UNCLASSIFIED].map((c) => ({ id: c.id, label: categoryById(c.id).label }));
