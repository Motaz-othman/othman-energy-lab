// Correction cards of the workspace: short titles for the proposals the checks and the AI made, and the geometry a change
// affects (for the preview on the plan). Pure functions: nothing here changes the model or decides a correction.
import type { P2, Project, Space } from './types';
import { CONDITIONING_LABEL } from './types';
import { ALL_CATEGORIES } from './classify';
import { pointInRing, centroid, signedArea } from './geom';

export interface Words { title: string; text: string }
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const clip = (s: string, n = 110) => { const t = (s || '').replace(/\s+/g, ' ').trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const word = (n: number) => WORD[n] || String(n);

// a geometry proposal (ai/geometry/candidates.ts labels; the investigator writes its own label)
export function describeGeometry(g: { label: string; message?: string; type?: string; change?: { edits?: { op: string }[]; alignment?: object } }, where = ''): Words {
  let m: RegExpMatchArray | null; const l = g.label || '';
  if ((m = l.match(/^add a room of ([\d.]+) m²/))) return { title: 'Add missing room', text: `Uncovered area${where ? ` at ${where}` : ''} · ${m[1]} m²` };
  if ((m = l.match(/^divide (.+) into (\d+) rooms along (\d+) wall line/))) return { title: `Split room ${m[1]}`, text: `Divide along ${word(+m[3])} existing wall${m[3] === '1' ? '' : 's'} to create ${word(+m[2])} rooms.` };
  if ((m = l.match(/^delete (.+?) \((.+)\)$/))) return { title: `Remove room ${m[1]}`, text: cap(m[2]) + '.' };
  if ((m = l.match(/^(open|close) the competing boundary \S+ \([^)]*\) at (.+?)(?: \(also changes (.+)\))?$/))) return { title: `Correct boundary of ${m[2]}`, text: `${cap(m[1])} the alternative boundary${m[3] ? `; also changes ${m[3]}` : ''}.` };
  if (g.change?.alignment) return { title: 'Storey position', text: clip(cap(l)) };
  return { title: clip(cap(l), 60), text: clip(g.message || '') };
}

const FIELD: Record<string, string> = { name: 'name', number: 'number', category: 'space category', conditioning: 'conditioning', clearHeight: 'clear height', 'merge with': 'merge' };
const show = (v: unknown, k = ''): string => (k === 'conditioning' && (CONDITIONING_LABEL as Record<string, string>)[v as string]) || (k === 'category' && ALL_CATEGORIES.find((c) => c.id === v)?.label) || (k === 'clearHeight' && typeof v === 'number' ? v.toFixed(2) + ' m' : '') || (v === undefined || v === null || v === '' ? 'not set' : typeof v === 'number' ? v.toFixed(2) : cap(String(v).replace(/[-_]/g, ' ')));
// a proposed room value (AI): which rooms, what changes, from what to what
export function describeValues(p: { targets: string[]; change: Record<string, unknown> }, rooms: Map<string, Space>): Words {
  const r = p.targets.map((id) => rooms.get(id)).filter(Boolean) as Space[], who = r.length === 1 ? r[0].number || r[0].name || 'room' : `${r.length} rooms`;
  const c = Object.entries(p.change);
  if (p.change['merge with']) return { title: `Merge ${who}`, text: `Join with ${p.change['merge with']}.` };
  const now = (k: string) => { const v = [...new Set(r.map((x) => show((x as any)[k], k)))]; return v.length === 1 ? v[0] : 'various'; };
  return { title: c.length === 1 ? `Change ${FIELD[c[0][0]] || c[0][0]} of ${who}` : `Change ${c.length} values of ${who}`, text: c.map(([k, v]) => `${c.length > 1 ? cap(FIELD[k] || k) + ': ' : ''}${now(k)} → ${show(v, k)}`).join(' · ') };
}
// every target already has the proposed values: nothing left to apply
export const valuesApplied = (p: { targets: string[]; change: Record<string, unknown> }, rooms: Map<string, Space>) =>
  p.targets.length > 0 && p.targets.every((id) => { const r = rooms.get(id) as any; return r && Object.entries(p.change).every(([k, v]) => r[k] === v); });
// a geometry proposal is part of the model when its edits, boundary decisions or storey position are in the answers
export function geometryApplied(g: { issue: string; candidate: string; change: any }, a: { edits?: any[]; overrides?: any[]; alignment?: Record<string, string> }): boolean {
  const c = g.change || {};
  if (c.edits?.length) return !!a.edits?.some((e) => e.why?.issue === g.issue && e.why?.candidate === g.candidate);
  if (c.overrides?.length) return c.overrides.every((o: any) => a.overrides?.some((x) => x.floorKey === o.floorKey && x.candidate === o.candidate && x.set === o.set));
  if (c.alignment) return Object.entries(c.alignment).every(([k, v]) => a.alignment?.[k] === v);
  return false;
}

export function nearestRoom(ring: P2[], spaces: Space[]): string {
  const c = centroid(ring); let best = '', d = Infinity;
  for (const s of spaces) { if (!s.number) continue; for (const [x, y] of s.rings[0]) { const q = Math.hypot(x - c[0], y - c[1]); if (q < d) { d = q; best = s.number; } } }
  return best;
}
// the same area proposed twice (by the independent check and by the geometry check)
export const sameArea = (a: P2[], b: P2[]) => pointInRing(centroid(a), b) || pointInRing(centroid(b), a);

export interface Affected { floorId: string; rings: P2[][]; gone: P2[][]; rooms: [number, number]; area: [number, number] }
const sig = (s: Space) => s.rings.map((r) => { const p = r.map(([x, y]) => `${Math.round(x * 50)},${Math.round(y * 50)}`); const i = p.indexOf([...p].sort()[0]); return [...p.slice(i), ...p.slice(0, i)].join(' '); }).join('|');
// what a change does to the rooms: outlines only in the changed model (rings) and only in the present one (gone), on the
// floor with the most changes
export function affectedRooms(before: Project, after: Project): Affected | null {
  const A = new Map<string, Set<string>>(), B = new Map<string, Set<string>>();
  const fill = (p: Project, m: Map<string, Set<string>>) => { for (const s of p.building.spaces) { if (!m.has(s.floorId)) m.set(s.floorId, new Set()); m.get(s.floorId)!.add(sig(s)); } };
  fill(before, B); fill(after, A);
  const by = new Map<string, { rings: P2[][]; gone: P2[][] }>(), on = (f: string) => { if (!by.has(f)) by.set(f, { rings: [], gone: [] }); return by.get(f)!; };
  for (const s of after.building.spaces) if (!B.get(s.floorId)?.has(sig(s))) on(s.floorId).rings.push(s.rings[0]);
  for (const s of before.building.spaces) if (!A.get(s.floorId)?.has(sig(s))) on(s.floorId).gone.push(s.rings[0]);
  let best: [string, { rings: P2[][]; gone: P2[][] }] | null = null;
  for (const e of by) if (!best || e[1].rings.length + e[1].gone.length > best[1].rings.length + best[1].gone.length) best = e;
  if (!best) return null;
  const sum = (p: Project) => p.building.spaces.reduce((t, s) => t + s.floorArea, 0);
  return { floorId: best[0], ...best[1], rooms: [before.building.spaces.length, after.building.spaces.length], area: [sum(before), sum(after)] };
}
export const ringSize = (r: P2[]) => Math.abs(signedArea(r));

// chat lines without the technical tail (model name and cost), which stays in the tooltip
export const plainReply = (t: string) => t.replace(/\s*·\s*(?:[\w.\-/]+,\s*)?US\$\d[\d.]*\s*$/, '');
