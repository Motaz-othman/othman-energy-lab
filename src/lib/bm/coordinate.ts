// Coordinates several drawings into one building: floors from plan file names (or IFC storeys / gbXML levels),
// elevations from level marks found in sections and elevations, and a plan alignment check between floors.
import type { RawImport, RawFloor, LevelMark, Conditioning } from './types';
import { registerCores } from './registration';
import { mpFromRings, mpIntersect, mpArea, mpUnion, ringsArea } from './geom';
import { storeyFromTags, levelFamily } from './arch/sheet';
import { classifySpace } from './classify';

const ORD = ['ground', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ORDN = ['g', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

// floor order from a name: basement −n, ground 0, mezzanine 0.5, first 1 …, roof 1000; null when the name has no floor
export function floorOrder(name: string): number | null {
  const s = ' ' + name.toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  let m: RegExpMatchArray | null;
  if ((m = s.match(/ (?:basement|bsmt) ?(\d)? /)) || (m = s.match(/ b(\d) /))) return -(m[1] ? +m[1] : 1);
  if (/ (lower ground|lg|lgf) /.test(s)) return -0.5;
  if (/ (upper ground|ug|ugf) /.test(s)) return 0.25;
  if (/ (ground|gf|grd|g ?floor) /.test(s)) return 0;
  if (/ (mezz|mezzanine) /.test(s)) return 0.5;
  // podium floors stand between the ground floor and level 1, which is another floor
  if ((m = s.match(/ podium (?:level |lvl |floor )?0*([1-9]\d?) /))) return 0.5 + +m[1] / 100;
  if (/ (roof|rf|terrace roof|upper roof) /.test(s)) return 1000;
  for (let i = 1; i < ORD.length; i++) if (s.includes(' ' + ORD[i] + ' ') || s.includes(' ' + ORDN[i] + ' ')) return i;
  if ((m = s.match(/ (?:level|lvl|floor|flr|l|fl) ?0*(\d{1,3}) /)) || (m = s.match(/ 0*(\d{1,2}) ?(?:f|fl|flr|floor) /))) return +m[1];
  return null;
}
export const floorName = (o: number, fallback: string) =>
  o === 0 ? 'Ground floor' : o === 1000 ? 'Roof' : o < 0 ? (o === -0.5 ? 'Lower ground floor' : `Basement ${-o}`) : o === 0.5 ? 'Mezzanine' : o === 0.25 ? 'Upper ground floor' : o > 0.5 && o < 1 ? `Podium ${Math.round((o - 0.5) * 100)}`
    : Number.isInteger(o) && o < ORD.length ? ORD[o][0].toUpperCase() + ORD[o].slice(1) + ' floor' : Number.isInteger(o) ? `Level ${o}` : fallback;

// alignments: storeys moved onto a shared origin by matching their cores (the engineer can keep them as drawn)
export interface Alignment { floorKeys: string[]; dx: number; dy: number; n: number; anchor: string }
export interface Coordinated extends RawImport { notes: string[]; createdAt?: string; alignments?: Alignment[]; uid?: string; reconciliation?: import('./interpret/reconcile').Reconciliation }   // reconciliation: how the AI-assisted reading was reconciled with the drawing-only one (kept on the device)   // uid: identity of an unsaved project (AI decision scope)

export function coordinate(parts: (RawImport & { conditions?: Record<string, Conditioning> })[]): Coordinated {
  const out: Coordinated = { createdAt: new Date().toISOString(), floors: [], rooms: [], openings: [], levelMarks: [], findings: [], drawing: [], sources: [], notes: [] };
  for (const p of parts) {
    out.floors.push(...p.floors.map(f => ({ ...f, src: { ...f.src } })));
    // Source entity IDs are local to a file.
    for (const r of p.rooms) out.rooms.push(p.conditions?.[r.ref.entity] ? { ...r, conditioning: p.conditions[r.ref.entity] } : r);
    out.openings.push(...p.openings); out.levelMarks.push(...p.levelMarks);
    out.findings.push(...p.findings); out.drawing.push(...p.drawing); out.sources.push(...p.sources);
    if (p.arch) (out.arch ||= []).push(...p.arch);
    if (p.storeys) (out.storeys ||= []).push(...p.storeys);
    if (p.schedule) (out.schedule ||= []).push(...p.schedule);
    if (p.openingSchedule) (out.openingSchedule ||= []).push(...p.openingSchedule);
    if (p.prep) (out.prep ||= []).push(...p.prep);
    if (p.maxWallHint) out.maxWallHint = Math.max(out.maxWallHint || 0, p.maxWallHint);
    if (p.north && !out.north) out.north = p.north;
    else if (p.north && out.north && Math.abs(((p.north.deg - out.north.deg) % 360 + 540) % 360 - 180) > 0.5)
      out.findings.push({ severity: 'warning', code: 'north-conflict', message: `North differs between ${out.north.ref.file} (${out.north.deg.toFixed(1)}°) and ${p.north.ref.file} (${p.north.deg.toFixed(1)}°). The first is used.`, source: p.north.ref });
  }
  // a plan sheet without a single named room, uploaded with plans whose rooms are named, is a roof or site plan: its
  // outlines are not rooms of a storey
  {
    const keys = [...new Set(out.rooms.map((r) => r.floorKey))];
    // numbered rooms, or rooms whose name is a recognised room type (a roof plant room counts; a drainage note does not)
    const named = (k: string) => out.rooms.filter((r) => r.floorKey === k && (r.number || (r.name && classifySpace(r.name).cat.id !== 'other'))).length;
    const total = keys.reduce((q, k) => q + named(k), 0);
    for (const k of keys) if (keys.length > 1 && named(k) < 2 && !out.rooms.some((r) => r.floorKey === k && r.number) && total >= 10) {
      out.rooms = out.rooms.filter((r) => r.floorKey !== k);
      out.findings.push({ severity: 'info', code: 'roof-sheet', message: `${k} has no numbered or recognisable rooms while the other plans do; it is read as a roof or site plan, not a storey.`, source: { file: k, entity: '-' } });
    }
  }
  // floors that came from plans (DXF): key = file; order from the file name, else from the level code of its room numbers
  const used = new Set(out.rooms.map((r) => r.floorKey));
  for (const key of used) {
    if (out.floors.some((f) => f.key === key)) continue;
    let o = floorOrder(key.replace(/\.[a-z0-9]+$/i, ''));
    if (o === null) {
      const st = storeyFromTags((out.arch || []).filter((a) => a.floorKey === key).flatMap((a) => (a as any).tags || []));
      if (st) { o = st.order; out.notes.push(`${key}: storey read from its room numbers (${st.family}…, ${Math.round(st.share * 100)} % of them).`); }
    }
    out.floors.push({ key, name: o === null ? key.replace(/\.[a-z0-9]+$/i, '') : floorName(o, key), order: o ?? undefined, src: {}, file: key });
  }
  // plans without a floor name: order by upload sequence after the named ones (stated, not hidden)
  const unnamed = out.floors.filter((f) => f.order === undefined);
  if (unnamed.length === out.floors.length && unnamed.every(f => f.elevation !== undefined)) {
    unnamed.sort((a, b) => a.elevation! - b.elevation!).forEach((f, i) => { f.order = i; });
    unnamed.length = 0;
  }
  if (unnamed.length) {
    const base = Math.max(-1, ...out.floors.filter((f) => f.order !== undefined && f.order < 1000).map((f) => f.order!));
    unnamed.forEach((f, i) => { f.order = base + 1 + i; });
    // one floor only: there is no order to get wrong
    if (out.floors.length > 1) out.findings.push({ severity: 'warning', code: 'floor-order', message: `Floor level could not be read from ${unnamed.map((f) => f.file).join(', ')}; ordered by upload sequence. Rename the file (e.g. "First floor.dxf") if this is wrong.` });
  }
  out.floors.sort((a, b) => (a.order! - b.order!) || ((a.elevation ?? 0) - (b.elevation ?? 0)));
  const dupe = out.floors.find((f, i) => i && f.order === out.floors[i - 1].order && f.elevation === undefined);
  if (dupe) out.findings.push({ severity: 'error', code: 'floor-duplicate', message: `Two plans read as the same floor (${dupe.name}): ${out.floors.filter((f) => f.order === dupe.order).map((f) => f.file).join(', ')}.` });

  // elevations from level marks (sections/elevations): matched by floor name
  applyLevelMarks(out.floors, out.levelMarks, out.notes);
  // storey levels read from sections, matched by the level code of each plan's room numbers (B1…, GF…, L1…)
  if (out.storeys?.length) for (const f of out.floors) {
    if (f.elevation !== undefined) continue;
    const tags = (out.arch || []).filter((a) => a.floorKey === f.key).flatMap((a) => (a as any).tags || []) as { text: string }[];
    if (tags.length < 5) continue;
    const n = new Map<string, number>(); for (const t of tags) { const k = levelFamily(t.text); n.set(k, (n.get(k) || 0) + 1); }
    const [fam, k] = [...n].sort((a, b) => b[1] - a[1])[0]; if (k < 0.6 * tags.length) continue;
    const hits = out.storeys.filter((s) => s.family === fam);
    if (!hits.length) continue;
    const vals = [...new Set(hits.map((h) => h.elevation))];
    if (vals.length > 1) out.notes.push(`Sections disagree on the level of ${f.name}: ${vals.join(', ')} m; the first is used.`);
    const h = hits.find((x) => !x.estimated) || hits[0];
    f.elevation = h.elevation; if (h.estimated) f.elevationEstimated = true; else delete f.elevationEstimated; f.src.elevation = h.estimated ? `${h.file}: estimated from the storey spacing in the section (no level mark below the ${fam}… rooms)` : `${h.file}: section level below the ${fam}… room tags`;
  }

  alignByCores(out);
  // alignment between consecutive plans: their outlines must overlap when drawn on a shared origin
  for (let i = 1; i < out.floors.length; i++) {
    const A = out.rooms.filter((r) => r.floorKey === out.floors[i - 1].key), B = out.rooms.filter((r) => r.floorKey === out.floors[i].key);
    if (!A.length || !B.length) continue;
    const ua = mpUnion(A.map((r) => mpFromRings([r.ring, ...(r.holes || [])]))), ub = mpUnion(B.map((r) => mpFromRings([r.ring, ...(r.holes || [])])));
    const ov = mpArea(mpIntersect(ua, ub)), small = Math.min(...[A, B].map((L) => L.reduce((s, r) => s + ringsArea([r.ring, ...(r.holes || [])]), 0)));
    if (ov < 0.2 * small && !(out.floors[i].order === 1000 && ov > 0))
      out.findings.push({ severity: 'warning', code: 'plans-not-aligned', floorKeys: [out.floors[i - 1].key, out.floors[i].key], message: `${out.floors[i - 1].name} and ${out.floors[i].name} overlap by ${ov.toFixed(1)} m² only. Check plan alignment before relying on exposure.` });
  }
  return out;
}

// Storeys drawn on different origins. Stairs, lifts and shafts (rooms named as such) stand in the same place on every
// storey they serve. When most cores of two consecutive storeys line up only under one common shift (and hardly at all
// as drawn), the storeys that disagree with the majority are moved onto it. Reported as a warning with the shift, so the
// engineer can check the plans; storeys whose cores line up as drawn are never moved.
type XY = [number, number];
export function translateFloor(out: Coordinated, key: string, dx: number, dy: number) {
  const m = (p: XY): XY => [p[0] + dx, p[1] + dy], mr = (r: XY[]) => r.map(m);
  for (const r of out.rooms) if (r.floorKey === key) { r.ring = mr(r.ring as XY[]); if (r.holes) r.holes = r.holes.map((h) => mr(h as XY[])); if (r.labels) r.labels = r.labels.map((l) => ({ ...l, at: m(l.at as XY) })); if (r.virtual) r.virtual = r.virtual.map((v) => ({ ...v, a: m(v.a as XY), b: m(v.b as XY) })); }
  for (const o of out.openings) if (o.floorKey === key) o.at = m(o.at as XY);
  for (const d of out.drawing || []) if (d.floorKey === key) { d.segs = d.segs.map((g) => ({ ...g, a: m(g.a as XY), b: m(g.b as XY) })); d.texts = d.texts.map((t) => ({ ...t, at: m(t.at as XY) })); }
  for (const a of out.arch || []) if (a.floorKey === key) {
    a.bodies = a.bodies.map((b) => ({ ...b, ring: mr(b.ring as XY[]) })); a.openings = a.openings.map((o) => ({ ...o, a: m(o.a as XY), b: m(o.b as XY) }));
    a.rooms = a.rooms.map((r) => ({ ...r, ring: mr(r.ring as XY[]), holes: r.holes.map((h) => mr(h as XY[])), columns: r.columns.map((c) => mr(c as XY[])), labels: r.labels.map((l) => ({ ...l, at: m(l.at as XY) })), ...(r.virtual ? { virtual: r.virtual.map((v) => ({ ...v, a: m(v.a as XY), b: m(v.b as XY) })) } : {}) }));
    a.outside = a.outside.map((l) => ({ ...l, at: m(l.at as XY) })); if (a.tags) a.tags = a.tags.map((l) => ({ ...l, at: m(l.at as XY) }));
    for (const p of out.prep || []) if (p.floorKey === key) { p.labels = p.labels.map((l) => ({ ...l, at: m(l.at as XY) })); p.extent = [p.extent[0] + dx, p.extent[1] + dy, p.extent[2] + dx, p.extent[3] + dy]; }
    if (a.crosses) a.crosses = a.crosses.map((p) => m(p as XY));
    if (a.fixtures) a.fixtures = a.fixtures.map((p) => m(p as XY)); if (a.rules) a.rules = a.rules.map((r) => ({ ...r, ring: mr(r.ring as XY[]), ...(r.holes ? { holes: r.holes.map((h) => mr(h as XY[])) } : {}) }));
    // the evidence model moves with its floor (re-solving it must give rooms where the floor now stands)
    if (a.evidence) { const e = a.evidence;
      a.evidence = { ...e, walls: e.walls.map((w) => ({ ...w, ring: mr(w.ring as XY[]) })), seps: e.seps.map((s) => ({ ...s, ring: mr(s.ring as XY[]), ...(s.line ? { line: [m(s.line[0] as XY), m(s.line[1] as XY)] as [XY, XY] } : {}) })),
        openings: e.openings.map((o) => ({ ...o, a: m(o.a as XY), b: m(o.b as XY) })), labels: e.labels.map((l) => ({ ...l, at: m(l.at as XY), ...(l.box ? { box: mr(l.box as XY[]) } : {}) })),
        labelTexts: e.labelTexts.map((t) => ({ ...t, at: m(t.at as XY) })), tags: e.tags.map((t) => ({ ...t, at: m(t.at as XY) })),
        ...(e.visual ? { visual: { ...e.visual, transform: { ...e.visual.transform, x0: e.visual.transform.x0 + dx, y1: e.visual.transform.y1 + dy } } } : {}) }; }
  }
}
export function coreShift(ca: XY[], cb: XY[]): { verdict: 'aligned' | 'shifted' | 'unknown'; d: XY; n: number; why?: string } {
  const r = registerCores(ca, cb); return { verdict: r.verdict, d: r.d, n: r.n, why: r.why };
}
function alignByCores(out: Coordinated) {
  const F = out.floors; if (F.length < 2) return;
  const cores = (key: string): XY[] => out.rooms.filter((r) => r.floorKey === key && ['stair', 'lift', 'shaft'].includes(classifySpace(r.name || '').cat.id)).map((r) => { const g = r.ring; return [g.reduce((t, p) => t + p[0], 0) / g.length, g.reduce((t, p) => t + p[1], 0) / g.length] as XY; });
  const rel = F.slice(1).map((f, i) => ({ a: i, b: i + 1, ...coreShift(cores(F[i].key), cores(f.key)) }));
  // groups of storeys aligned as drawn; the largest (then the one with most rooms) stays where it is
  const grp = F.map((_, i) => i); const find = (i: number): number => (grp[i] === i ? i : (grp[i] = find(grp[i])));
  for (const r of rel) if (r.verdict === 'aligned') grp[find(r.b)] = find(r.a);
  const size = (g: number) => F.filter((_, i) => find(i) === g).length, rooms = (g: number) => out.rooms.filter((r) => F.findIndex((f) => f.key === r.floorKey) >= 0 && find(F.findIndex((f) => f.key === r.floorKey)) === g).length;
  const anchor = [...new Set(F.map((_, i) => find(i)))].sort((x, y) => size(y) - size(x) || rooms(y) - rooms(x))[0];
  const placed = new Set(F.map((_, i) => i).filter((i) => find(i) === anchor));
  for (let pass = 0; pass < F.length; pass++) for (const r of rel) {
    if (r.verdict !== 'shifted' || placed.has(r.a) === placed.has(r.b)) continue;
    const mv = placed.has(r.a) ? r.b : r.a, [dx, dy] = placed.has(r.a) ? r.d : [-r.d[0], -r.d[1]], other = placed.has(r.a) ? r.a : r.b;
    const group = F.map((_, i) => i).filter((i) => find(i) === find(mv));
    for (const i of group) { translateFloor(out, F[i].key, dx, dy); placed.add(i); }
    const msg = `${group.map((i) => F[i].name).join(', ')} drawn on another origin: moved by ${dx.toFixed(2)}, ${dy.toFixed(2)} m so that ${r.n} of its stairs, lifts and shafts line up with ${F[other].name} (as drawn they do not). Check the plans if the storeys are meant to be offset.`;
    out.findings.push({ severity: 'warning', code: 'plans-aligned-by-cores', floorKeys: group.map((i) => F[i].key), message: msg });
    (out.alignments ||= []).push({ floorKeys: group.map((i) => F[i].key), dx, dy, n: r.n, anchor: F[other].key });
  }
}

function applyLevelMarks(floors: RawFloor[], marks: LevelMark[], notes: string[]) {
  const byOrder = new Map<number, LevelMark>();
  for (const m of marks) {
    const o = floorOrder(m.name);
    if (o === null) continue;
    const prev = byOrder.get(o);
    if (prev && Math.abs(prev.elevation - m.elevation) > 0.01) notes.push(`Level marks disagree for ${floorName(o, m.name)}: ${prev.elevation} m (${prev.ref.file}) and ${m.elevation} m (${m.ref.file}); the first is used.`);
    if (!prev) byOrder.set(o, m);
  }
  for (const f of floors) {
    if (f.order === undefined) continue;
    const m = byOrder.get(f.order);
    if (m && f.elevation !== undefined && Math.abs(f.elevation - m.elevation) > 0.01)
      notes.push(`${f.name} elevation ${f.elevation} m differs from ${m.elevation} m in ${m.ref.file}. Check both sources.`);
    if (m && f.elevation === undefined) { f.elevation = m.elevation; f.src.elevation = `${m.ref.file}: "${m.ref.note}"`; }
  }
  // Section marks can still give the immediate storey height when a plan is absent.
  for (const [i, top] of floors.entries()) {
    if (top.floorToFloor !== undefined || top.elevation === undefined || top.order === undefined) continue;
    const above = [...byOrder.entries()].filter(([o, m]) => o > top.order! && o <= (floors[i + 1]?.order ?? Infinity) && (o <= top.order! + 1 || o === 1000) && !(top.order! > 0.5 && top.order! < 1 && (o < 1 ? o > top.order! + 0.015 : m.elevation - top.elevation! > 8)) && m.elevation > top.elevation!).sort((a, b) => a[1].elevation - b[1].elevation)[0];
    if (above) { top.floorToFloor = above[1].elevation - top.elevation; top.src.floorToFloor = `${above[1].ref.file}: "${above[1].ref.note}"`; }
  }
}
