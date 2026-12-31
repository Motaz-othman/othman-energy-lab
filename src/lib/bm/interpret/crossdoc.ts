// Cross-document association: room schedules, door and window schedules, sections and elevations (level marks and level
// tables) linked to the plans, spaces and thermal elements they describe. Every link keeps its source reference; a
// disagreement is kept as a conflict and an entry nothing in the plans matches as unresolved, never dropped. What a
// document supplies that the plan does not (an opening's height and sill, a storey elevation) is applied to the model
// with its source; what the plan already states is never overwritten by another document.
import type { P2, RawOpening } from '../types';
import type { Coordinated } from '../coordinate';
import { floorOrder } from '../coordinate';
import * as G from '../geom';
import { tableRows } from './schedules';
import type { DocLink, OpeningScheduleEntry, ScheduleEntry } from './types';

interface T { at: P2; text: string; h: number; ref: string }
const norm = (s: string) => s.toUpperCase().replace(/[\s._-]+/g, '');
// a dimension cell in metres: 900, 0.9, 900mm, 2'-10", 2100 (heights) — anything over 20 is read as millimetres
function metres(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const ft = /^(\d+)\s*'\s*-?\s*(\d+(?:\.\d+)?)?\s*"?$/.exec(s.trim()); if (ft) return Math.round((+ft[1] * 0.3048 + (+ft[2] || 0) * 0.0254) * 1000) / 1000;
  const m = /^(\d+(?:[.,]\d+)?)\s*(mm|m)?$/i.exec(s.trim()); if (!m) return undefined;
  const v = parseFloat(m[1].replace(',', '.')); const x = m[2]?.toLowerCase() === 'mm' || (!m[2] && v > 20) ? v / 1000 : v;
  return x > 0.2 && x < 20 ? Math.round(x * 1000) / 1000 : undefined;
}

// door and window schedules in the drawing text: a header row with a mark column and a width or height column
export function extractOpeningSchedule(texts: T[]): OpeningScheduleEntry[] {
  const rows = tableRows(texts), out: OpeningScheduleEntry[] = [];
  for (let i = 0; i < rows.length; i++) {
    const hd = rows[i], cm = hd.findIndex((c) => /^(mark|tag|ref\.?|no\.?|door\s*(no\.?|mark|ref)?|window\s*(no\.?|mark|ref)?|type)$/i.test(c.text.trim()));
    const cw = hd.findIndex((c) => /^(width|w|opening\s*width)(\s*\(mm\)|\s*\(m\))?$/i.test(c.text.trim())), ch = hd.findIndex((c) => /^(height|h|opening\s*height)(\s*\(mm\)|\s*\(m\))?$/i.test(c.text.trim()));
    const cs = hd.findIndex((c) => /sill/i.test(c.text)), ct = hd.findIndex((c, k) => k !== cm && /type|description/i.test(c.text));
    if (cm < 0 || (cw < 0 && ch < 0)) continue;
    const head = hd.map((c) => c.text).join(' '), kindOf = (mark: string): 'door' | 'window' => /window|glaz/i.test(head) && !/door/i.test(head) ? 'window' : /door/i.test(head) && !/window/i.test(head) ? 'door' : /^W/i.test(mark) ? 'window' : 'door';
    const xs = hd.map((c) => c.at[0]), col = (x: number) => xs.reduce((b, v, k) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? k : b), 0), h = hd[0].h > 0 ? hd[0].h : 0.25;
    for (let j = i + 1; j < rows.length; j++) {
      const r = rows[j]; if (hd[0].at[1] - r[0].at[1] > 200 * h) break;
      const cell = (k: number) => (k < 0 ? undefined : r.find((c) => col(c.at[0]) === k)?.text.trim());
      const mark = cell(cm); if (!mark || !/^[A-Z]{0,3}[-.]?\d{1,4}[A-Z]?$/i.test(mark)) continue;
      const width = metres(cell(cw)), height = metres(cell(ch)); if (width === undefined && height === undefined) continue;
      const kind = kindOf(mark);
      out.push({ mark, kind, width, height, sill: kind === 'window' ? metres(cell(cs)) : undefined, type: cell(ct), source: 'schedule', ref: r.map((c) => c.ref).join(',') });
    }
  }
  return out.filter((e, i) => out.findIndex((x) => norm(x.mark) === norm(e.mark) && x.kind === e.kind) === i);
}

const ringArea = (r: P2[]) => Math.abs(G.signedArea(r));
const words = (s: string) => new Set(s.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1));

export interface DocInput { aiRooms?: ScheduleEntry[]; aiOpenings?: OpeningScheduleEntry[]; aiLevels?: { name: string; elevation: number; ref: string }[] }

export function linkDocuments(c0: Coordinated, x: DocInput = {}): { c: Coordinated; links: DocLink[] } {
  const links: DocLink[] = [];
  const c: Coordinated = { ...c0, openings: c0.openings.map((o) => ({ ...o })), floors: c0.floors.map((f) => ({ ...f, src: { ...f.src } })) };

  // ---- room schedules -> spaces ----
  const rooms = [...(c.schedule || []), ...(x.aiRooms || [])].filter((e, i, l) => l.findIndex((y) => norm(y.number) === norm(e.number) && y.source === e.source) === i);
  for (const e of rooms) {
    const doc = 'room-schedule' as const, src = { doc, ref: e.ref, text: [e.number, e.name, e.area ? e.area + ' m²' : ''].filter(Boolean).join(' ') };
    let hits = c.rooms.filter((r) => r.number && norm(r.number) === norm(e.number)), byName = false;
    // plans that label rooms by name only: a unique name match stands in for the number
    if (!hits.length && e.name) { const n = c.rooms.filter((r) => r.name && norm(r.name) === norm(e.name!)); if (n.length === 1) { hits = n; byName = true; } }
    if (!hits.length) { links.push({ kind: 'room', source: src, status: 'unresolved', note: `no room numbered ${e.number}${e.name ? ' or named ' + e.name : ''} on the plans` }); continue; }
    if (hits.length > 1) { links.push({ kind: 'room', source: src, target: { floorKey: hits[0].floorKey, id: hits[0].ref.entity, text: e.number }, status: 'conflict', note: `${hits.length} plan rooms carry the number ${e.number}` }); continue; }
    const r = hits[0], target = { floorKey: r.floorKey, id: r.ref.entity, text: [r.number, r.name].filter(Boolean).join(' ') }, issues: string[] = [];
    if (e.name && r.name) { const a = words(e.name), b = words(r.name); if (a.size && b.size && ![...a].some((w) => b.has(w))) issues.push(`name "${e.name}" in the schedule, "${r.name}" on the plan`); }
    if (e.area) { const A = ringArea(r.ring) - (r.holes || []).reduce((s, h) => s + ringArea(h), 0); if (Math.abs(A - e.area) / e.area > 0.1) issues.push(`area ${e.area} m² in the schedule, ${A.toFixed(1)} m² on the plan`); }
    links.push({ kind: 'room', source: src, target, status: issues.length ? 'conflict' : 'matched', note: (byName ? 'matched by name (the plan has no room numbers); ' : '') + (issues.join('; ') || (byName ? 'name and area agree' : 'number, name and area agree')) });
  }

  // ---- door and window schedules -> plan tags -> openings (thermal elements) ----
  const sched = [...(c.openingSchedule || []), ...(x.aiOpenings || [])];
  const byMark = new Map<string, OpeningScheduleEntry>(); for (const e of sched) if (!byMark.has(norm(e.mark))) byMark.set(norm(e.mark), e);
  const tagged = new Set<string>(), usedOpening = new Set<RawOpening>();
  if (byMark.size) for (const d of c.drawing) for (const [k, t] of d.texts.entries()) {
    const e = byMark.get(norm(t.text.trim())); if (!e) continue;
    tagged.add(norm(e.mark));
    const doc = e.kind === 'door' ? 'door-schedule' as const : 'window-schedule' as const, src = { doc, ref: e.ref, text: `${e.mark}${e.width ? ' ' + e.width + ' m wide' : ''}${e.height ? ', ' + e.height + ' m high' : ''}` };
    const tagRef = `${d.file}#t${k}`;
    let best: RawOpening | null = null, bd = Infinity;
    for (const o of c.openings) { if (o.floorKey !== d.floorKey) continue; const dd = G.dist(o.at, t.at); if (dd < bd && dd <= Math.max(1.2, 1.5 * o.width)) { bd = dd; best = o; } }
    if (!best) { links.push({ kind: e.kind, source: src, target: { floorKey: d.floorKey, id: tagRef, text: `tag ${t.text.trim()}` }, status: 'unresolved', note: 'tag on the plan with no door or window found within reach' }); continue; }
    const o = best, target = { floorKey: o.floorKey, id: o.ref.entity || tagRef, text: `${o.type} ${o.width.toFixed(2)} m at ${o.at.map((v) => v.toFixed(1)).join(', ')}` }, issues: string[] = [];
    if ((e.kind === 'window') !== (o.type === 'window')) issues.push(`the schedule lists a ${e.kind}, the plan shows a ${o.type}`);
    if (e.width && Math.abs(e.width - o.width) > 0.1) issues.push(`width ${e.width} m in the schedule, ${o.width.toFixed(2)} m on the plan (plan kept)`);
    const applied: string[] = [];
    if (!usedOpening.has(o) && !issues.some((s) => s.startsWith('the schedule lists'))) {
      if (o.height === undefined && e.height) { o.height = e.height; applied.push(`height ${e.height} m`); }
      if (o.type === 'window' && o.sill === undefined && e.sill !== undefined) { o.sill = e.sill; applied.push(`sill ${e.sill} m`); }
      if (applied.length) o.note = [o.note, `${applied.join(', ')} from ${doc.replace('-', ' ')} ${e.mark} (${e.ref})`].filter(Boolean).join('; ');
      usedOpening.add(o);
    }
    links.push({ kind: e.kind, source: src, target, status: issues.length ? 'conflict' : 'matched', note: issues.join('; ') || 'tag, type and width agree', ...(applied.length ? { applied: applied.join(', ') } : {}) });
  }
  for (const [k, e] of byMark) if (!tagged.has(k)) links.push({ kind: e.kind, source: { doc: e.kind === 'door' ? 'door-schedule' : 'window-schedule', ref: e.ref, text: e.mark }, status: 'unresolved', note: `mark ${e.mark} is not tagged on any plan` });

  // ---- sections, elevations and level tables -> storeys ----
  const docOf = (file: string) => (/elev/i.test(file) ? 'elevation' as const : 'section' as const);
  const levels = [...c.levelMarks.map((m) => ({ name: m.name, elevation: m.elevation, ref: `${m.ref.file}${m.ref.entity ? '#' + m.ref.entity : ''}`, doc: docOf(m.ref.file) })),
    ...(c.storeys || []).map((s) => ({ name: s.family, elevation: s.elevation, ref: s.file, doc: 'section' as const, family: true })),
    ...(x.aiLevels || []).map((l) => ({ ...l, doc: 'level-table' as const }))];
  for (const l of levels) {
    const o = floorOrder(l.name), src = { doc: l.doc, ref: l.ref, text: `${l.name} ${l.elevation >= 0 ? '+' : ''}${l.elevation} m` };
    const f = c.floors.find((fl) => ('family' in l && l.family ? fl.key.toUpperCase().includes(l.name) || fl.name.toUpperCase().includes(l.name) : false) || (o !== null && fl.order === o) || norm(fl.name) === norm(l.name));
    if (!f) { links.push({ kind: 'level', source: src, status: 'unresolved', note: 'no plan storey matches this level' }); continue; }
    const target = { floorKey: f.key, id: f.key, text: f.name };
    if (f.elevation !== undefined && Math.abs(f.elevation - l.elevation) > 0.05) { links.push({ kind: 'level', source: src, target, status: 'conflict', note: `${f.name} is at ${f.elevation} m (${f.src.elevation || 'plan'}), this document states ${l.elevation} m` }); continue; }
    let applied: string | undefined;
    if (f.elevation === undefined) { f.elevation = l.elevation; f.src.elevation = `${l.doc.replace('-', ' ')} ${l.ref}: "${l.name}"`; applied = `elevation ${l.elevation} m`; }
    links.push({ kind: 'level', source: src, target, status: 'matched', note: applied ? 'storey elevation taken from this document' : 'agrees with the storey elevation', ...(applied ? { applied } : {}) });
  }

  // findings: one summary, and every conflict with its sources (unresolved entries stay in the register)
  if (links.length) {
    const count = (k: DocLink['kind']) => { const l = links.filter((y) => y.kind === k); return l.length ? `${k}s ${l.filter((y) => y.status === 'matched').length} matched / ${l.filter((y) => y.status === 'conflict').length} conflicts / ${l.filter((y) => y.status === 'unresolved').length} unresolved` : ''; };
    c.findings = [...c.findings, { severity: 'info', code: 'documents-linked', message: `Documents linked to the plans: ${(['room', 'door', 'window', 'level'] as const).map(count).filter(Boolean).join('; ')}.`, source: { file: '(documents)', entity: '-' } },
      ...links.filter((y) => y.status === 'conflict').slice(0, 40).map((y) => ({ severity: 'warning' as const, code: 'document-conflict', message: `${y.source.doc.replace('-', ' ')} ${y.source.text} ↔ ${y.target?.text || ''}: ${y.note}.`, source: { file: y.source.ref.split('#')[0] || '(documents)', entity: y.source.ref } }))];
  }
  c.documents = { links };
  return { c, links };
}
