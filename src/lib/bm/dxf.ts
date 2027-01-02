// DXF reader (ASCII DXF, any AutoCAD release). Reads exact source coordinates; nothing is estimated.
// Rooms: closed polylines on room/space/area layers (LWPOLYLINE, POLYLINE; arcs from bulges split into chords within arcTol).
// Labels: TEXT/MTEXT inside the room boundary. Openings: window/door block references (width from the block extents × scale,
// height/sill from attributes when present) or closed rectangles on window/door layers. North: a north-arrow block's rotation.
// Level marks (FFL +3.500 etc.) from sections and elevations. Units: $INSUNITS.
import type { P2, RawImport, RawOpening, RawRoom, SourceRef, LevelMark, DrawingLayer } from './types';
import { bulgePoints, arcPoints, cleanRing, pointInRing, signedArea, selfIntersects, distToSeg } from './geom';
import { parseLabel, isRoomNo } from './classify';
import { detectRooms, type PArc, type PIns } from './arch/detect';
import { extractSchedule } from './interpret/schedules';
import { extractOpeningSchedule } from './interpret/crossdoc';
import { sheetKind, sectionStoreys } from './arch/sheet';

type Pair = [number, string];
interface Ent { type: string; layer: string; handle: string; g: Pair[]; children?: Ent[] }
interface Block { name: string; base: P2; ents: Ent[] }

// room-boundary layers: room/space/area/zone as a word of the layer's own name (a bound-xref prefix "…$0$" is ignored), so
// BATHROOM TILING or a project name does not qualify; name, number and tag layers carry annotation, not outlines
export const ROOM_LAYER = /(?:^|[^a-z])(rooms?|spaces?|areas?|zones?)(?:[^a-z]|$)|rm[-_ ]?bnd|a-area|^rm$/i;
const NOT_ROOM_LAYER = /(hatch|grid|furn|dim|text|anno|title|gross|site|plot|name|number|num\b|tag|label|\bno\b|tiling|tile|finish)/i;
const layerBase = (l: string) => l.replace(/^.*\$0\$/, '');
const isRoomLayer = (l: string) => { const b = layerBase(l); return ROOM_LAYER.test(b) && !NOT_ROOM_LAYER.test(b); };
// room tag block attributes (name lines, number, department/zone)
const ROOM_TAG_NAME = /^(ROOM_?NAME\d*|RM_?NAME\d*|SPACE_?NAME\d*|NAME\d*)$/;
const ROOM_TAG_NO = /^(ROOM_?(NO|NUM|NUMBER)|RM_?(NO|NUM)|SPACE_?(NO|NUM|NUMBER)|NUMBER|NO|NUM)$/;
const ROOM_TAG_ZONE = /^(ZONE_?(NO|CODE)?|DEPT|DEPARTMENT)$/;
const WIN = /(win|wdw|glaz|glass|window|curtain)/i;
const DOOR = /(door|^dr[-_ ]|[-_ ]dr$|^dr$|dor\b)/i;
const NORTH = /(north|n[-_ ]?arrow|^n$|northpoint)/i;
const LEVEL_TXT = /(?:^|\b)(FFL|SSL|TOS|FL|LVL|LEVEL|EL|ELEV|T\.?O\.?S\.?|F\.?F\.?L\.?)?\s*[:=]?\s*([+±-]?\s?\d{1,3}[.,]\d{2,3})\s*(m)?\b/i;

const UNIT_SCALE: Record<number, [number, string]> = { 1: [0.0254, 'inches'], 2: [0.3048, 'feet'], 4: [0.001, 'millimetres'], 5: [0.01, 'centimetres'], 6: [1, 'metres'], 14: [0.1, 'decimetres'] };

// DXF read line by line from the bytes (no whole-file string, no line array), so files of several hundred MB fit in a
// browser tab; only what the reader uses is kept: the HEADER, BLOCKS and ENTITIES sections, and in BLOCKS and ENTITIES
// only the entity types read below (dimensions, hatches, splines, viewports, tables and objects are skipped)
const KEEP_SEC = new Set(['HEADER', 'BLOCKS', 'ENTITIES']);
const KEEP_ENT = new Set(['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE', 'VERTEX', 'SEQEND', 'INSERT', 'ATTRIB', 'TEXT', 'MTEXT', 'BLOCK', 'ENDBLK']);
const utf8 = new TextDecoder('utf-8');
function lineAt(b: Uint8Array, s: number, e: number): string {
  if (e > s && b[e - 1] === 13) e--;   // CRLF; spaces are kept (MTEXT chunks join on them)
  let ascii = true; for (let k = s; k < e; k++) if (b[k] > 127) { ascii = false; break; }
  if (!ascii) return utf8.decode(b.subarray(s, e));
  let out = ''; for (let k = s; k < e; k += 8192) out += String.fromCharCode.apply(null, b.subarray(k, Math.min(e, k + 8192)) as unknown as number[]);
  return out;
}
function readSections(src: string | Uint8Array): Record<string, Pair[]> {
  const b = typeof src === 'string' ? new TextEncoder().encode(src) : src;
  const out: Record<string, Pair[]> = {};
  let p = 0;
  const n = b.length;
  const eol = () => { const e = b.indexOf(10, p); return e < 0 ? n : e; };
  let sec: string | null = null, cur: Pair[] | null = null, keepEnt = true, pendingSection = false;
  while (p < n) {
    // group code: parsed from the bytes (a non-numeric line is a stray blank line and is skipped)
    let e = eol(), k = p, c = 0, dig = 0, neg = false;
    while (k < e && (b[k] === 32 || b[k] === 9)) k++;
    if (b[k] === 45) { neg = true; k++; }
    while (k < e && b[k] >= 48 && b[k] <= 57) { c = c * 10 + b[k] - 48; k++; dig++; }
    p = e + 1;
    if (!dig) continue;
    if (neg) c = -c;
    if (p > n) break;
    e = eol();
    const want = c === 0 || (c === 2 && pendingSection) || (cur !== null && keepEnt);
    const v = want ? lineAt(b, p, e) : '';
    p = e + 1;
    if (c === 0) {
      const t = v.trim();
      if (t === 'SECTION') { pendingSection = true; sec = null; cur = null; continue; }
      if (t === 'ENDSEC') { sec = null; cur = null; continue; }
      if (t === 'EOF') break;
      keepEnt = sec === 'HEADER' || KEEP_ENT.has(t);
    } else if (c === 2 && pendingSection) { pendingSection = false; sec = v.trim(); cur = KEEP_SEC.has(sec) ? (out[sec] = []) : null; keepEnt = true; continue; }
    if (cur && keepEnt) cur.push([c, v]);
  }
  return out;
}
const num = (g: Pair[], code: number, d = 0) => { const p = g.find((x) => x[0] === code); return p ? parseFloat(p[1]) : d; };
const str = (g: Pair[], code: number, d = '') => { const p = g.find((x) => x[0] === code); return p ? p[1].trim() : d; };

// split a section's pairs into entities (each starts at a 0-code)
function entities(ps: Pair[]): Ent[] {
  const out: Ent[] = [];
  let cur: Ent | null = null;
  for (const [c, v] of ps) {
    if (c === 0) { if (cur) out.push(cur); cur = { type: v.trim(), layer: '', handle: '', g: [] }; continue; }
    if (!cur) continue;
    if (c === 8 && !cur.layer) cur.layer = v.trim();
    if (c === 5 && !cur.handle) cur.handle = v.trim();
    cur.g.push([c, v]);
  }
  if (cur) out.push(cur);
  // group POLYLINE → VERTEX… SEQEND and INSERT → ATTRIB… SEQEND
  const grouped: Ent[] = [];
  for (let i = 0; i < out.length; i++) {
    const e = out[i];
    if (e.type === 'POLYLINE' || (e.type === 'INSERT' && str(e.g, 66) === '1')) {
      e.children = [];
      while (i + 1 < out.length && out[i + 1].type !== 'SEQEND' && (out[i + 1].type === 'VERTEX' || out[i + 1].type === 'ATTRIB')) e.children.push(out[++i]);
      if (i + 1 < out.length && out[i + 1].type === 'SEQEND') i++;
    }
    grouped.push(e);
  }
  return grouped;
}

function headerVars(ps: Pair[]): Record<string, Pair[]> {
  const v: Record<string, Pair[]> = {};
  let k = '';
  for (const p of ps) { if (p[0] === 9) { k = p[1].trim(); v[k] = []; } else if (k) v[k].push(p); }
  return v;
}
function blocks(ps: Pair[]): Map<string, Block> {
  const m = new Map<string, Block>();
  const ents = entities(ps);
  let cur: Block | null = null;
  for (const e of ents) {
    if (e.type === 'BLOCK') { cur = { name: str(e.g, 2), base: [num(e.g, 10), num(e.g, 20)], ents: [] }; continue; }
    if (e.type === 'ENDBLK') { if (cur) m.set(cur.name.toUpperCase(), cur); cur = null; continue; }
    if (cur) cur.ents.push(e);
  }
  return m;
}

// 2D affine transform [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f
type T = [number, number, number, number, number, number];
const I: T = [1, 0, 0, 1, 0, 0];
const ap = (t: T, p: P2): P2 => [t[0] * p[0] + t[2] * p[1] + t[4], t[1] * p[0] + t[3] * p[1] + t[5]];
const compose = (t: T, u: T): T => [t[0] * u[0] + t[2] * u[1], t[1] * u[0] + t[3] * u[1], t[0] * u[2] + t[2] * u[3], t[1] * u[2] + t[3] * u[3], t[0] * u[4] + t[2] * u[5] + t[4], t[1] * u[4] + t[3] * u[5] + t[5]];
function insertT(e: Ent, b: Block): T {
  const sx = num(e.g, 41, 1) || 1, sy = num(e.g, 42, 1) || 1, r = (num(e.g, 50, 0) * Math.PI) / 180;
  const ext = num(e.g, 230, 1) < 0 ? -1 : 1;                       // mirrored insertion (negative extrusion)
  const cs = Math.cos(r), sn = Math.sin(r);
  const toBase: T = [1, 0, 0, 1, -b.base[0], -b.base[1]];
  const sr: T = [cs * sx, sn * sx, -sn * sy, cs * sy, num(e.g, 10), num(e.g, 20)];
  const t = compose(sr, toBase);
  return ext < 0 ? compose([-1, 0, 0, 1, 0, 0], t) : t;
}

interface Poly { pts: P2[]; closed: boolean; layer: string; handle: string; path: string }
interface Text { at: P2; text: string; h: number; layer: string; handle: string }
interface Ins { name: string; layer: string; handle: string; t: T; attrs: Record<string, string>; rot: number; block?: Block }

function polyFromEnt(e: Ent, t: T, tol: number): Poly | null {
  if (e.type === 'LWPOLYLINE') {
    const v: { p: P2; b: number }[] = [];
    for (const [c, val] of e.g) {
      if (c === 10) v.push({ p: [parseFloat(val), 0], b: 0 });
      else if (c === 20 && v.length) v[v.length - 1].p[1] = parseFloat(val);
      else if (c === 42 && v.length) v[v.length - 1].b = parseFloat(val);
    }
    const closed = (num(e.g, 70) & 1) === 1;
    return { pts: expand(v, closed, tol).map((p) => ap(t, p)), closed, layer: e.layer, handle: e.handle, path: '' };
  }
  if (e.type === 'POLYLINE') {
    const flags = num(e.g, 70);
    if (flags & (16 | 64)) return null;                               // polygon meshes / polyface meshes
    const v = (e.children || []).filter((c) => c.type === 'VERTEX').map((c) => ({ p: [num(c.g, 10), num(c.g, 20)] as P2, b: num(c.g, 42) }));
    const closed = (flags & 1) === 1;
    return { pts: expand(v, closed, tol).map((p) => ap(t, p)), closed, layer: e.layer, handle: e.handle, path: '' };
  }
  return null;
}
function expand(v: { p: P2; b: number }[], closed: boolean, tol: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < v.length; i++) {
    out.push(v[i].p);
    const nxt = i + 1 < v.length ? v[i + 1] : closed ? v[0] : null;
    if (nxt && v[i].b) out.push(...bulgePoints(v[i].p, nxt.p, v[i].b, tol));
  }
  return out;
}

export interface DxfResult extends RawImport { unitsStated: boolean; unitName: string; scale: number }

export function readDxf(text: string | Uint8Array, file: string, floorKey: string, opts: { arcTol: number; bytes: number; scale?: number; wallPref?: [number, number]; engine?: 'v1' | 'v2' | 'v2-parity'; ai?: import('./interpret/types').FloorAi; prep?: boolean; debug?: (what: string, data: unknown) => void }): DxfResult {
  const findings: RawImport['findings'] = [];
  const head = typeof text === 'string' ? text.slice(0, 18) : String.fromCharCode(...text.subarray(0, 18));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error(`${file}: binary DXF is not read. Save it as ASCII DXF (any release).`);
  const secs = readSections(text);
  if (!Object.keys(secs).length) throw new Error(`${file}: not a DXF file (no SECTION found).`);
  const hdr = headerVars(secs.HEADER || []);
  const blk = blocks(secs.BLOCKS || []);
  const ents = entities(secs.ENTITIES || []);
  const insUnits = hdr.$INSUNITS ? num(hdr.$INSUNITS, 70) : 0;
  const unitsStated = !!UNIT_SCALE[insUnits];
  let [scale, unitName] = UNIT_SCALE[insUnits] || [0, 'unitless'];
  const forced = opts.scale !== undefined;
  if (forced) { scale = opts.scale!; unitName = 'stated by user'; }

  // tolerance for arc chords in drawing units (resolved after units are known); first pass assumes mm when unitless
  const polys: Poly[] = [], texts: Text[] = [], inserts: Ins[] = [], segs: { a: P2; b: P2; ref: string; layer: string }[] = [], arcs: PArc[] = [];
  const walk = (list: Ent[], t: T, path: string, layerOverride: string | null, depth: number, tolDU: number) => {
    for (const e of list) {
      const layer = e.layer === '0' && layerOverride ? layerOverride : e.layer;
      const ref = path + e.handle;
      if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
        const p = polyFromEnt(e, t, tolDU);
        if (p) { p.layer = layer; p.path = path; polys.push(p); const n = p.pts.length; for (let i = 0; i < (p.closed ? n : n - 1); i++) segs.push({ a: p.pts[i], b: p.pts[(i + 1) % n], ref, layer }); }
      } else if (e.type === 'LINE') {
        segs.push({ a: ap(t, [num(e.g, 10), num(e.g, 20)]), b: ap(t, [num(e.g, 11), num(e.g, 21)]), ref, layer });
      } else if (e.type === 'ARC' || e.type === 'CIRCLE') {
        const c: P2 = [num(e.g, 10), num(e.g, 20)], r = num(e.g, 40);
        const a0 = e.type === 'ARC' ? (num(e.g, 50) * Math.PI) / 180 : 0;
        let a1 = e.type === 'ARC' ? (num(e.g, 51) * Math.PI) / 180 : 2 * Math.PI;
        if (a1 <= a0) a1 += 2 * Math.PI;
        const pts = arcPoints(c, r, a0, a1 - a0, tolDU).map((p) => ap(t, p));
        for (let i = 0; i + 1 < pts.length; i++) segs.push({ a: pts[i], b: pts[i + 1], ref, layer });
        if (e.type === 'ARC') {   // world centre, radius and angles (mirrored inserts reverse the sweep)
          const det = t[0] * t[3] - t[1] * t[2], w0 = ap(t, [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)]), w1 = ap(t, [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)]), wc = ap(t, c);
          let b0 = Math.atan2(w0[1] - wc[1], w0[0] - wc[0]), b1 = Math.atan2(w1[1] - wc[1], w1[0] - wc[0]);
          if (det < 0) [b0, b1] = [b1, b0];
          if (b1 <= b0) b1 += 2 * Math.PI;
          arcs.push({ c: wc, r: r * Math.sqrt(Math.abs(det)), a0: b0, a1: b1, layer, ref });
        }
        if (e.type === 'CIRCLE') polys.push({ pts: pts.slice(0, -1), closed: true, layer, handle: e.handle, path });
      } else if (e.type === 'TEXT' || e.type === 'MTEXT' || e.type === 'ATTRIB') {
        if (e.type === 'ATTRIB' && (num(e.g, 70) & 1)) continue;   // invisible attribute
        const align = (e.type === 'TEXT' && (num(e.g, 72) || num(e.g, 73))) || (e.type === 'ATTRIB' && (num(e.g, 72) || num(e.g, 74)));
        const at = ap(t, align ? [num(e.g, 11), num(e.g, 21)] : [num(e.g, 10), num(e.g, 20)]);
        let s = e.g.filter((x) => x[0] === 3).map((x) => x[1]).join('') + str(e.g, 1);
        if (e.type === 'MTEXT') s = s.replace(/\\P/g, '\n').replace(/\{\\[^;]*;|\}|\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '');
        texts.push({ at, text: s.trim(), h: num(e.g, 40), layer, handle: e.handle });
      } else if (e.type === 'INSERT' && depth < 6) {
        const b = blk.get(str(e.g, 2).toUpperCase());
        const attrs: Record<string, string> = {};
        for (const a of e.children || []) if (a.type === 'ATTRIB') attrs[str(a.g, 2).toUpperCase()] = str(a.g, 1);
        // visible attributes are text in the drawing; their positions are already in the insert's parent coordinates.
        // A room tag (attributes such as ROOM_NAME, ROOM_NAME2, ROOM_NO, ZONE_NO) becomes one label: number (zone-number)
        // and the name lines top to bottom; other tag fields (floor code etc.) are not part of the room name.
        const at = (e.children || []).filter((a) => a.type === 'ATTRIB' && !(num(a.g, 70) & 1));
        const tagOf = (a: Ent) => str(a.g, 2).toUpperCase().replace(/\s+/g, '_');
        const nameA = at.filter((a) => ROOM_TAG_NAME.test(tagOf(a)) && str(a.g, 1).trim());
        const noA = at.find((a) => ROOM_TAG_NO.test(tagOf(a)) && str(a.g, 1).trim()), zoneA = at.find((a) => ROOM_TAG_ZONE.test(tagOf(a)) && str(a.g, 1).trim());
        if (nameA.length || noA) {
          const pos = (a: Ent) => ap(t, (num(a.g, 72) || num(a.g, 74)) ? [num(a.g, 11), num(a.g, 21)] : [num(a.g, 10), num(a.g, 20)]);
          const names = nameA.map((a) => ({ a, p: pos(a) })).sort((x, y) => y.p[1] - x.p[1] || x.p[0] - y.p[0]);
          const no = noA ? (zoneA ? `${str(zoneA.g, 1).trim()}-${str(noA.g, 1).trim()}` : str(noA.g, 1).trim()) : '';
          const first = names[0]?.a || noA!;
          texts.push({ at: pos(first), text: [no, names.map((n) => str(n.a.g, 1).trim()).join(' ')].filter(Boolean).join('\n'), h: num(first.g, 40), layer, handle: path + e.handle });
        } else if (at.length) walk(at, t, path + e.handle + ':', layer, depth, tolDU);
        const tt = b ? compose(t, insertT(e, b)) : t;
        inserts.push({ name: str(e.g, 2), layer, handle: path + e.handle, t: tt, attrs, rot: num(e.g, 50) + (Math.atan2(t[1], t[0]) * 180) / Math.PI, block: b });
        if (b && !/^\*?(MODEL|PAPER)_SPACE/i.test(b.name)) walk(b.ents, tt, path + e.handle + '/', layer, depth + 1, tolDU);
      }
    }
  };
  walk(ents, I, '', null, 0, unitsStated || forced ? opts.arcTol / scale : opts.arcTol / 0.001);

  // ---- room boundaries ----
  // shapes inside annotation blocks (blocks with attributes: room tags, labels) are never room outlines
  const tagPaths = inserts.filter((i) => Object.keys(i.attrs).length).map((i) => i.handle + '/');
  const inTag = (p: Poly) => !!p.path && tagPaths.some((t) => p.path!.startsWith(t));
  const roomPolys = polys.filter((p) => p.closed && isRoomLayer(p.layer) && !inTag(p) && p.pts.length >= 3);
  if (!unitsStated && !forced) {
    const areas = roomPolys.map((p) => Math.abs(signedArea(p.pts))).sort((a, b) => a - b);
    const med = areas.length ? areas[Math.floor(areas.length / 2)] : 0;
    if (med >= 1e5) { scale = 0.001; unitName = 'millimetres (inferred)'; }
    else if (med >= 0.5 && med < 5e3) { scale = 1; unitName = 'metres (inferred)'; }
    else { scale = 0.001; unitName = 'millimetres (assumed)'; }
    findings.push({ severity: 'warning', code: 'units-inferred', message: `${file}: drawing units are not stated ($INSUNITS). Room sizes indicate ${unitName.replace(/ \(.*/, '')}.`, source: { file, entity: 'HEADER' } });
  }
  if (!unitsStated && !forced && !roomPolys.length && segs.length) {
    // no room outlines to judge units by: the drawing extent decides (a plan is metres to a few hundred metres across)
    const xs = segs.flatMap((q) => [q.a[0], q.b[0]]), ys = segs.flatMap((q) => [q.a[1], q.b[1]]);
    const E = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (E < 600) { scale = 1; unitName = 'metres (inferred)'; } else { scale = 0.001; unitName = 'millimetres (inferred)'; }
    const f0 = findings.find((x) => x.code === 'units-inferred'); if (f0) f0.message = `${file}: drawing units are not stated ($INSUNITS). The drawing extent indicates ${unitName.replace(/ \(.*/, '')}.`;
  }
  const S = (p: P2): P2 => [p[0] * scale, p[1] * scale];

  const rooms: RawRoom[] = [];
  for (const p of roomPolys) {
    const ring = cleanRing(p.pts.map(S), 1e-3);
    const ref: SourceRef = { file, entity: (p.path || '') + p.handle, layer: p.layer };
    if (ring.length < 3 || Math.abs(signedArea(ring)) < 0.2) continue;
    if (selfIntersects(ring)) { findings.push({ severity: 'error', code: 'self-intersect', message: `Room boundary ${ref.entity} on layer ${p.layer} crosses itself.`, source: ref }); continue; }
    rooms.push({ ref, floorKey, ring });
  }
  // outlines far too small to be rooms (median under 2 m²) are annotation frames, not room boundaries: the walls decide
  if (rooms.length >= 5) {
    const ar = rooms.map((r) => Math.abs(signedArea(r.ring))).sort((a, b) => a - b), med = ar[Math.floor(ar.length / 2)];
    if (med < 2) {
      const lay = [...new Set(rooms.map((r) => layerBase(r.ref.layer || '')))].slice(0, 3).join(', ');
      findings.push({ severity: 'warning', code: 'room-outlines-too-small', message: `${file}: ${rooms.length} closed outlines on room layers (${lay}) have a median area of ${med.toFixed(2)} m², too small for rooms. They were treated as annotation and rooms were taken from the walls.`, source: { file, entity: 'ROOM LAYERS' } });
      rooms.length = 0;
    }
  }
  const openPolys = polys.filter((p) => !p.closed && isRoomLayer(p.layer) && !inTag(p));
  for (const p of openPolys) {
    const pts = p.pts.map(S);
    const gap = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
    const ref: SourceRef = { file, entity: (p.path || '') + p.handle, layer: p.layer };
    if (pts.length >= 3 && gap <= 0.05) {   // drawn closed but not flagged closed: a minor, evidenced gap
      rooms.push({ ref, floorKey, ring: cleanRing(pts, 1e-3) });
      findings.push({ severity: 'info', code: 'closed-gap', message: `Room boundary ${ref.entity} was not flagged closed; its end points are ${(gap * 1000).toFixed(0)} mm apart and were joined.`, source: ref });
    } else if (pts.length >= 3) {
      findings.push({ severity: 'error', code: 'open-boundary', message: `Room boundary ${ref.entity} on layer ${p.layer} is open (gap ${(gap).toFixed(2)} m). It was not used.`, source: ref });
    }
  }

  // ---- no room outlines: detect rooms from walls, openings and labels ----
  // room schedules and area tables in this drawing's text (Stage F): evidence for the rooms of every plan they name
  const tt = texts.map((t) => ({ at: S(t.at), text: t.text, h: t.h * scale, ref: t.handle }));
  const schedule = extractSchedule(tt), openingSchedule = extractOpeningSchedule(tt);
  let detected: ReturnType<typeof detectRooms> | null = null;
  let storeys: { family: string; elevation: number; file: string; estimated?: boolean }[] = [];
  if (!rooms.length && segs.length && !/(section|elevation|\bsect\b|\belev\b)/i.test(file)) {
    const T = (p: P2): P2 => [p[0] * scale, p[1] * scale];
    const ins: PIns[] = inserts.map((i) => { const bb = i.block ? blockBBox(i.block, blk) : null; return { name: i.name, layer: i.layer, ref: i.handle, box: bb ? ([[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]] as P2[]).map((p) => T(ap(i.t, p))) : undefined }; });
    detected = detectRooms({
      segs: segs.map((q) => ({ a: T(q.a), b: T(q.b), ref: q.ref, layer: q.layer })),
      polys: polys.map((p) => ({ pts: p.pts.map(T), closed: p.closed, layer: p.layer, ref: (p.path || '') + p.handle })),
      arcs: arcs.map((a) => ({ ...a, c: T(a.c), r: a.r * scale })),
      texts: texts.map((t) => ({ at: T(t.at), text: t.text, h: t.h * scale, layer: t.layer, ref: t.handle })), inserts: ins,
    }, file, floorKey, { pref: opts.wallPref || [0.05, 0.6], arcTol: opts.arcTol, units: unitName, engine: opts.engine || (globalThis as { __BM_ENGINE__?: 'v1' | 'v2' | 'v2-parity' }).__BM_ENGINE__, debug: opts.debug, ai: opts.ai, schedule, prep: opts.prep });
    // a section drawn without "section" in its file name: its storeys' rooms are not a floor plan
    const sk = sheetKind((detected.arch as any).tags || []);
    if (sk.kind === 'section') {
      findings.push({ severity: 'info', code: 'section-sheet', message: `${file} is a section (${sk.why}); it is used for level marks only, not as a floor plan.`, source: { file, entity: '-' } });
      detected = { ...detected, rooms: [] };
      const marks: { y: number; value: number }[] = [];
      for (const t of texts) { const m = t.text.replace(/\n/g, ' ').match(LEVEL_TXT); if (!m || !m[1] && !/[+±]/.test(m[2])) continue; const v = parseFloat(m[2].replace(/[±\s]/g, '').replace(',', '.')); if (Number.isFinite(v) && Math.abs(v) < 300) marks.push({ y: t.at[1] * scale, value: v }); }
      storeys = sectionStoreys(sk.bands, marks).map((x) => ({ ...x, file }));
    } else {
      if (detected.rooms.length || detected.arch.layers.some((l) => l.role === 'wall')) findings.push(...detected.findings);
      else if (schedule.length >= 3) findings.push({ severity: 'info', code: 'schedule-sheet', message: `${file}: a room schedule (${schedule.length} rooms with areas); used as evidence for the rooms it names, not as a plan.`, source: { file, entity: '-' } });
      else if (openingSchedule.length >= 3) findings.push({ severity: 'info', code: 'schedule-sheet', message: `${file}: a door/window schedule (${openingSchedule.length} marks); linked to the openings tagged on the plans, not read as a plan.`, source: { file, entity: '-' } });
      // a floor plan whose walls were not recognised (doors, glazing or room numbers drawn, no wall layer by name, geometry
      // or AI): its errors are reported, never an empty model without a word; any other sheet is noted as not a plan
      else if (detected.arch.layers.some((l) => (l.role === 'door' || l.role === 'glazing') && l.length > 1) || texts.filter((t) => isRoomNo(String(t.text || '').split(/\r?\n|\\P/)[0])).length >= 3) findings.push(...detected.findings.filter((x) => x.severity !== 'info'));
      else findings.push({ severity: 'info', code: 'not-a-plan', message: `${file}: no walls, rooms or schedules recognised; not used as a floor plan.`, source: { file, entity: '-' } });
      rooms.push(...detected.rooms);
    }
  }

  // ---- labels ----
  const labelTexts = texts.filter((t) => t.text && !/^(dim|grid|title)/i.test(t.layer));
  for (const r of rooms) {
    if (r.labels) continue;   // detected rooms: named by the detector
    const own = labelTexts.filter((t) => pointInRing(S(t.at), r.ring));
    // a text belongs to the smallest room containing it
    const mine = own.filter((t) => !rooms.some((o) => o !== r && Math.abs(signedArea(o.ring)) < Math.abs(signedArea(r.ring)) && pointInRing(S(t.at), o.ring)));
    const L = parseLabel(mine.sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]).map((t) => t.text));
    r.number = L.number; r.name = L.name;
    if (mine.length) r.labelRef = { file, entity: mine.map((t) => t.handle).join(','), layer: mine[0].layer };
    // ceiling height tag inside the room (e.g. "CH 2.70", "C.H.=2700")
    const ch = mine.map((t) => t.text.match(/\bC\.?\s?H\.?\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i)).find(Boolean);
    if (ch) { const v = parseFloat(ch[1].replace(',', '.')); r.clearHeight = v > 20 ? v / 1000 : v; }
  }

  // ---- openings ----
  const openings: RawOpening[] = [];
  for (const ins of inserts) {
    const isWin = WIN.test(ins.name) || WIN.test(ins.layer), isDoor = !isWin && (DOOR.test(ins.name) || DOOR.test(ins.layer));
    if (!isWin && !isDoor) continue;
    const b = ins.block;
    if (!b) continue;
    const bb = blockBBox(b, blk);
    if (!bb) continue;
    const ax: P2 = [ins.t[0], ins.t[1]], sx = Math.hypot(ax[0], ax[1]);
    const ay: P2 = [ins.t[2], ins.t[3]], sy = Math.hypot(ay[0], ay[1]);
    const wx = (bb[2] - bb[0]) * sx, wy = (bb[3] - bb[1]) * sy;
    // windows: centre of the block extents (the frame sits in the wall); doors: along the wall at the extents' centre,
    // across the wall at the insertion line (the swing arc lies on one side and is not part of the wall)
    const ctr = ap(ins.t, [(bb[0] + bb[2]) / 2, isDoor ? Math.max(bb[1], Math.min(bb[3], 0)) : (bb[1] + bb[3]) / 2]);
    const a = ins.attrs;
    const pick = (...k: string[]) => { for (const key of k) if (a[key] && !Number.isNaN(parseFloat(a[key]))) return parseFloat(a[key]); return undefined; };
    let width = pick('WIDTH', 'W', 'OPENING_WIDTH');
    let height = pick('HEIGHT', 'H', 'OPENING_HEIGHT');
    let sill = pick('SILL', 'SILL_HEIGHT', 'SH');
    const toM = (v?: number) => (v === undefined ? undefined : v > 20 ? v / 1000 : v);   // attributes in mm or m
    width = toM(width); height = toM(height); sill = toM(sill);
    // doors: the leaf swing makes the block about square; the opening width is the larger extent along the wall (local X)
    const dirX: P2 = [ax[0] / (sx || 1), ax[1] / (sx || 1)], dirY: P2 = [ay[0] / (sy || 1), ay[1] / (sy || 1)];
    const alongX = wx >= wy || isDoor;
    openings.push({
      ref: { file, entity: ins.handle, layer: ins.layer, note: ins.name }, floorKey, type: isWin ? 'window' : 'door',
      at: S(ctr), dir: alongX ? dirX : dirY, width: width ?? (alongX ? wx : wy) * scale, height, sill,
    });
  }
  for (const p of polys) {
    if (!p.closed || p.path) continue;
    const isWin = WIN.test(p.layer), isDoor = !isWin && DOOR.test(p.layer);
    if ((!isWin && !isDoor) || p.pts.length !== 4) continue;
    const q = p.pts.map(S), e1 = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), e2 = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]);
    const long = e1 >= e2 ? [q[0], q[1]] : [q[1], q[2]];
    const d: P2 = [(long[1][0] - long[0][0]) / Math.max(e1, e2), (long[1][1] - long[0][1]) / Math.max(e1, e2)];
    openings.push({ ref: { file, entity: p.handle, layer: p.layer }, floorKey, type: isWin ? 'window' : 'door', at: [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2], dir: d, width: Math.max(e1, e2) });
  }

  // detected openings replace block-based ones at the same place (a door block in a detected gap is that gap)
  if (detected) {
    const det = detected.openings;
    const keep = openings.filter((op) => !det.some((d) => Math.hypot(d.at[0] - op.at[0], d.at[1] - op.at[1]) < Math.max(0.4, d.width / 2)));
    // a door or screen inside a shower that is part of its bathroom is in no boundary
    const inner = (detected.arch.rules || []).filter((r) => r.kind === 'shower').map((r) => r.ring), rs = detected.rooms;
    const loose = (p: P2) => inner.some((g) => pointInRing(p, g) || g.some((q, i) => distToSeg(p, q, g[(i + 1) % g.length]) < 0.15)) && rs.some((r) => pointInRing(p, r.ring) && !r.ring.some((q, i) => distToSeg(p, q, r.ring[(i + 1) % r.ring.length]) < 0.1));
    openings.length = 0; openings.push(...det, ...keep.filter((o) => !loose(o.at)));
  }

  // ---- north ----
  let north: RawImport['north'];
  const na = inserts.find((i) => NORTH.test(i.name));
  if (na) north = { deg: ((-na.rot % 360) + 360) % 360, ref: { file, entity: na.handle, note: `north arrow block ${na.name}` } };

  // ---- level marks (sections / elevations) ----
  const levelMarks: LevelMark[] = [];
  for (const t of texts) {
    const m = t.text.replace(/\n/g, ' ').match(LEVEL_TXT);
    if (!m || !m[1] && !/[+±]/.test(m[2])) continue;
    const v = parseFloat(m[2].replace(/[±\s]/g, '').replace(',', '.'));
    if (Number.isNaN(v) || Math.abs(v) > 300) continue;
    const name = t.text.replace(/\n/g, ' ').replace(m[0], '').replace(/[:=]/g, ' ').replace(/\s+/g, ' ').trim();
    levelMarks.push({ name, elevation: v, ref: { file, entity: t.handle, layer: t.layer, note: t.text.replace(/\n/g, ' ') } });
  }

  const role = rooms.length ? 'plan' : levelMarks.length ? 'section/elevation' : 'other';
  if (!rooms.length && role === 'plan') findings.push({ severity: 'error', code: 'no-rooms', message: `${file}: no closed room boundaries found.`, source: { file, entity: '-' } });
  // separate plan areas in one file: several floors drawn side by side cannot be aligned without a stated reference
  if (rooms.length > 1) {
    const cl = clusters(rooms.map((r) => r.ring), 5);
    if (cl > 1) findings.push({ severity: 'error', code: 'multi-plan', message: `${file}: rooms form ${cl} separate groups more than 5 m apart. If these are different floors, upload one floor per DXF so the plans align.`, source: { file, entity: '-' } });
  }
  const drawing: DrawingLayer = { floorKey, file, segs: segs.map((s) => ({ a: S(s.a), b: S(s.b), ref: s.ref, layer: s.layer })), texts: texts.slice(0, 4000).map((t) => ({ at: S(t.at), text: t.text, h: t.h * scale })) };
  return {
    floors: [], rooms, openings, north, levelMarks, findings, drawing: role === 'plan' ? [drawing] : [],
    sources: [{ file, kind: 'DXF', role, bytes: opts.bytes }], unitsStated, unitName, scale,
    arch: detected && detected.rooms.length ? [detected.arch] : undefined, maxWallHint: detected?.rooms.length ? detected.maxWall : undefined,
    storeys: storeys.length ? storeys : undefined,
    ...(schedule.length ? { schedule } : {}), ...(openingSchedule.length ? { openingSchedule } : {}), ...(detected?.prep ? { prep: [detected.prep] } : {}),
  };
}

function blockBBox(b: Block, all: Map<string, Block>, depth = 0): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const addP = (p: P2) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
  for (const e of b.ents) {
    if (e.type === 'LINE') { addP([num(e.g, 10), num(e.g, 20)]); addP([num(e.g, 11), num(e.g, 21)]); }
    else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') { const p = polyFromEnt(e, I, 1e9); p?.pts.forEach(addP); }
    else if (e.type === 'ARC') {
      // door swings: include the arc's actual extent
      const c: P2 = [num(e.g, 10), num(e.g, 20)], r = num(e.g, 40); let a0 = (num(e.g, 50) * Math.PI) / 180, a1 = (num(e.g, 51) * Math.PI) / 180;
      if (a1 <= a0) a1 += 2 * Math.PI;
      arcPoints(c, r, a0, a1 - a0, r / 100).forEach(addP);
    } else if (e.type === 'INSERT' && depth < 4) {
      const nb = all.get(str(e.g, 2).toUpperCase()); if (!nb) continue;
      const bb = blockBBox(nb, all, depth + 1); if (!bb) continue;
      const t = insertT(e, nb);
      [[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]].forEach((p) => addP(ap(t, p as P2)));
    }
  }
  if (!Number.isFinite(x0)) return null;
  return [x0, y0, x1, y1];   // block coordinates (the insert transform applies the base point)
}

function clusters(rings: P2[][], gap: number): number {
  const bb = rings.map((r) => [Math.min(...r.map((p) => p[0])) - gap / 2, Math.min(...r.map((p) => p[1])) - gap / 2, Math.max(...r.map((p) => p[0])) + gap / 2, Math.max(...r.map((p) => p[1])) + gap / 2]);
  const parent = rings.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < bb.length; i++) for (let j = i + 1; j < bb.length; j++) {
    const a = bb[i], b = bb[j];
    if (a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]) parent[find(i)] = find(j);
  }
  return new Set(parent.map((_, i) => find(i))).size;
}
