// Second reading for vector PDFs: rooms as the areas enclosed by the drawn wall faces.
// A PDF has no layers, but its lines keep their weight and colour, and a CAD plot gives each kind of object its own.
// Pairing lines into walls fails where a wall's two faces carry different finishes or the core is thicker than any wall.
// Here the line classes (weight and colour) whose lines together enclose the drawing's own room names best are chosen,
// and the exact areas between those lines are the rooms. Nothing is invented: every edge is a drawn line, or the closed
// position of a drawn door swing.
import type { P2 } from '../types';
import * as G from '../geom';
import { bbox, segDist } from './prims';
import { classifySpace } from '../classify';

export interface ClassSeg { a: P2; b: P2; cls: string }
export interface FaceName { at: P2; text: string; ref: string; known: boolean }
export interface FaceReading { classes: string[]; rooms: { ring: P2[]; holes: P2[][]; columns: P2[][]; names: number }[]; score: number; doors: { a: P2; b: P2 }[] }

// room names of a PDF: text lines stacked as one label are joined ("POWDER" over "ROOM", "BEDROOM" over "1") and placed at
// the middle of their text, not at its first letter. known: a recognised room name; the others (WMR, BOH) name a room
// only where no recognised name does
export interface FaceText { text: string; at: P2; h: number; w: number; ref: string }
export function faceNames(texts: FaceText[]): FaceName[] {
  // a sentence of a note or a parking count is not a label; a dimension printed above a name is not part of it
  const num = /^[\d.,' +-]{3,}$/, ok = (t: string) => t.length <= 36 && t.split(/\s+/).length <= 5 && !/[=:]/.test(t) && classifySpace(t).cat.id !== 'other', clean = texts.map((t) => ({ ...t, text: t.text.trim() })).filter((t) => t.text && t.h > 0 && !num.test(t.text));
  const mid = (t: FaceText): P2 => [t.at[0] + t.w / 2, t.at[1] + t.h * 0.35], used = new Set<number>(), out: FaceName[] = [];
  const order = clean.map((_, i) => i).sort((a, b) => clean[b].at[1] - clean[a].at[1] || clean[a].at[0] - clean[b].at[0]);
  for (const i of order) { if (used.has(i)) continue; used.add(i);
    let text = clean[i].text, last = clean[i], all = [clean[i]];
    for (let more = true; more && all.length < 4;) { more = false;
      for (const j of order) { const t = clean[j]; if (used.has(j) || Math.abs(t.h - last.h) > 0.15 * last.h) continue;
        const dy = last.at[1] - t.at[1]; if (dy < 0.9 * t.h || dy > 2 * t.h || Math.abs(mid(t)[0] - mid(last)[0]) > 0.5 * Math.max(t.w, last.w)) continue;
        // two complete names stay two labels unless together they name one room (LIFT + LOBBY)
        const join = text + ' ' + t.text, two = ok(text) && ok(t.text); if (!ok(join) || (two && classifySpace(join).score <= 3)) continue;
        used.add(j); text = join; last = t; all.push(t); more = true; break; } }
    const c: P2 = [all.reduce((v, t) => v + mid(t)[0], 0) / all.length, all.reduce((v, t) => v + mid(t)[1], 0) / all.length], known = ok(text);
    if (!known && (!/[A-Z]{2}/.test(text) || text.length > 24 || /\d{3}|[:=%]|\b(F\.?F\.?L|S\.?S\.?L|UP|DN|SLOPE|FHC|PL-?\d+|TYP|MM|DIA)\b/i.test(text))) continue;
    out.push({ at: c, text, ref: all.map((t) => t.ref).join(','), known }); }
  return out;
}
// how well a set of rooms encloses the names: one point per room with a name (less for names sharing one), and up to half
// a point per name for the floor area the named rooms cover
export function encloseScore(rooms: { ring: P2[]; holes?: P2[][] }[], names: P2[]): number {
  if (names.length < 3) return 0;
  const hull = Math.max(1, Math.abs(G.signedArea(hullOf(names)))); let t = 0, area = 0;
  for (const r of rooms) { const b = bbox(r.ring), k = names.filter((p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && G.pointInRing(p, r.ring) && !(r.holes || []).some((h) => G.pointInRing(p, h))).length;
    const A = G.ringsArea([r.ring, ...(r.holes || [])]); if (!k || A < 0.8) continue; t += Math.max(0.3, 1 - 0.2 * (k - 1)); area += A; }
  return t + 0.5 * names.length * Math.min(1, area / hull);
}

// textures (stone, concrete, grass, carpet): thousands of strokes, nearly all shorter than any wall edge. They bound no
// room and are most of the line work of a rendered plan
export function textureClasses(segs: Iterable<{ len: number; cls: string }>, metres: number): Set<string> {
  const m = new Map<string, { n: number; long: number }>();
  for (const s of segs) { let c = m.get(s.cls); if (!c) m.set(s.cls, (c = { n: 0, long: 0 })); c.n++; if (s.len * metres >= 0.35) c.long++; }
  return new Set([...m].filter(([, c]) => c.n > 400 && c.long <= 0.1 * c.n).map(([k]) => k));
}

// door swings: runs of short strokes of one class turning steadily through about a quarter circle of door-leaf radius.
// The two radii are the open leaf and the closed position; the open leaf ends free and encloses nothing
export function doorSwings(segs: ClassSeg[]): { c: P2; s: P2; e: P2; r: number; cls: string }[] {
  const out: { c: P2; s: P2; e: P2; r: number; cls: string }[] = [];
  let i = 0;
  while (i < segs.length) {
    let j = i, turn = 0, sign = 0;
    while (j + 1 < segs.length && j - i < 200) {
      const p = segs[j], q = segs[j + 1];
      if (q.cls !== p.cls || G.dist(p.b, q.a) > 0.3) break;
      // a dashed swing: the next dash carries on along the same curve
      if (G.dist(p.b, q.a) > 0.03) { const g = G.unit(G.sub(q.a, p.b)); if (G.dot(g, G.unit(G.sub(p.b, p.a))) < 0.85 || G.dot(g, G.unit(G.sub(q.b, q.a))) < 0.85) break; }
      const u = G.unit(G.sub(p.b, p.a)), v = G.unit(G.sub(q.b, q.a)), t = Math.atan2(G.cross(u, v), G.dot(u, v));
      if (G.dist(q.a, q.b) > 0.4 || G.dist(p.a, p.b) > 0.4 || Math.abs(t) > 0.45 || (sign && Math.abs(t) > 0.15 && Math.sign(t) !== sign)) break;
      // short strokes carry the rounding of the file's coordinates: a small turn the other way is no change of direction
      if (!sign && Math.abs(t) > 1e-3) sign = Math.sign(t);
      turn += t; j++;
    }
    const n = j - i + 1;
    if (Math.abs(turn) > 0.5) sign = Math.sign(turn);
    if (n >= 4) {
      const th = Math.abs(turn) * n / (n - 1), s = segs[i].a, e = segs[j].b, ch = G.dist(s, e), r = ch / (2 * Math.sin(Math.min(Math.PI, th) / 2));
      if (th > 1.2 && th < 1.9 && r >= 0.3 && r <= 1.5) {
        const mid: P2 = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2], d = G.unit(G.sub(e, s)), h = Math.sqrt(Math.max(0, r * r - ch * ch / 4));
        const c: P2 = [mid[0] - d[1] * h * sign, mid[1] + d[0] * h * sign];
        if (segs.slice(i, j + 1).every((q) => Math.abs(G.dist(q.a, c) - r) < 0.06 * r)) out.push({ c, s, e, r, cls: segs[i].cls });
      }
    }
    i = Math.max(j, i + 1);
  }
  return out;
}

// filled rectangles wider and deeper than any wall: masks behind furniture and symbols, not walls
function dropMasks(segs: ClassSeg[]): ClassSeg[] {
  const out: ClassSeg[] = [], meet = (p: P2, q: P2) => G.dist(p, q) < 0.01;
  for (let i = 0; i < segs.length; i++) { const [a, b, c, d] = segs.slice(i, i + 4);
    if (d && a.cls.startsWith('fill') && b.cls === a.cls && c.cls === a.cls && d.cls === a.cls && meet(a.b, b.a) && meet(b.b, c.a) && meet(c.b, d.a) && meet(d.b, a.a) && Math.min(G.dist(a.a, a.b), G.dist(b.a, b.b)) > 0.5) { i += 3; continue; }
    out.push(a); }
  return out;
}
// classes drawn like boundaries: their lines end on corners and do not run across other lines. Dimension lines, grid
// lines, stair and furniture symbols cross what they meet; wall faces, frames and glazing stop at it
export function boundaryLike(segs: ClassSeg[]): Set<string> {
  const long = segs.filter((s) => G.dist(s.a, s.b) >= 0.5), ends = new Map<number, ClassSeg[]>(), grid = new Map<number, number[]>(), key = (x: number, y: number) => Math.floor(x) * 1048576 + Math.floor(y);
  const walk = (s: ClassSeg, pad: number) => { const n = Math.ceil(G.dist(s.a, s.b) / 0.5) + 1, u = new Set<number>(); for (let k = 0; k <= n; k++) { const x = s.a[0] + ((s.b[0] - s.a[0]) * k) / n, y = s.a[1] + ((s.b[1] - s.a[1]) * k) / n; if (pad) for (const dx of [-pad, pad]) for (const dy of [-pad, pad]) u.add(key(x + dx, y + dy)); else u.add(key(x, y)); } return u; };
  long.forEach((s, i) => { for (const k of walk(s, 0.15)) { const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); } });
  // crossings are counted between pairs of classes, and the class that crosses most is taken out first: a wall crossed by
  // a dimension line is not at fault
  const ek = (p: P2) => Math.round(p[0] / 0.03) * 16777216 + Math.round(p[1] / 0.03);
  for (const s of segs) if (G.dist(s.a, s.b) >= 0.02) for (const p of [s.a, s.b]) { const k = ek(p), l = ends.get(k); if (l) l.push(s); else ends.set(k, [s]); }
  const corner = (s: ClassSeg, d: P2, p: P2) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of ends.get(ek(p) + i * 16777216 + j) || []) if (q !== s && Math.min(G.dist(q.a, p), G.dist(q.b, p)) < 0.03 && Math.abs(G.cross(d, G.unit(G.sub(q.b, q.a)))) >= 0.3) return 1; return 0; };
  const st = new Map<string, { n: number; x: Map<string, number>; ends: number }>();
  long.forEach((s, i) => { let o = st.get(s.cls); if (!o) st.set(s.cls, (o = { n: 0, x: new Map(), ends: 0 })); o.n++;
    const L = G.dist(s.a, s.b), d = G.unit(G.sub(s.b, s.a)), seen = new Set([i]);
    for (const k of walk(s, 0)) for (const j of grid.get(k) || []) { if (seen.has(j)) continue; seen.add(j);
      const q = long[j], e = G.sub(q.b, q.a), el = G.len(e), cr = G.cross(d, G.mul(e, 1 / el)); if (Math.abs(cr) < 0.3) continue;
      const w = G.sub(q.a, s.a), t = G.cross(w, G.mul(e, 1 / el)) / cr, v = G.cross(w, d) / cr;
      if (t > 0.1 && t < L - 0.1 && v > 0.1 && v < el - 0.1) o.x.set(q.cls, (o.x.get(q.cls) || 0) + 1); }
    o.ends += (corner(s, d, s.a) + corner(s, d, s.b)) / 2; });
  const left = new Map([...st].filter(([k, o]) => o.n >= 3 && (o.x.get(k) || 0) <= 0.15 * o.n && o.ends >= 0.4 * o.n));
  for (;;) { let worst = '', wv = 0.5;
    for (const [k, o] of left) { let x = 0; for (const [q, c] of o.x) if (left.has(q)) x += c; if (x / o.n > wv) { wv = x / o.n; worst = k; } }
    if (!worst) break; left.delete(worst); }
  return new Set(left.keys());
}

// doorways without a frame or swing: a wall end (a short cap with the two wall faces running back from it) facing another
// wall end or face across a gap of doorway width, with nothing drawn in between
export function doorwayGaps(segs: ClassSeg[]): { a: P2; b: P2 }[] {
  const ek = (p: P2) => Math.round(p[0] / 0.03) * 16777216 + Math.round(p[1] / 0.03), ends = new Map<number, [P2, P2][]>(), grid = new Map<number, ClassSeg[]>(), key = (x: number, y: number) => Math.floor(x) * 1048576 + Math.floor(y);
  for (const s of segs) { const L = G.dist(s.a, s.b); if (L < 0.02) continue;
    for (const [p, q] of [[s.a, s.b], [s.b, s.a]] as [P2, P2][]) { const k = ek(p), l = ends.get(k); if (l) l.push([p, q]); else ends.set(k, [[p, q]]); }
    const n = Math.ceil(L / 0.5), u = new Set<number>(); for (let k = 0; k <= n; k++) for (const d of [-0.1, 0.1]) for (const e of [-0.1, 0.1]) u.add(key(s.a[0] + ((s.b[0] - s.a[0]) * k) / n + d, s.a[1] + ((s.b[1] - s.a[1]) * k) / n + e));
    for (const k of u) { const l = grid.get(k); if (l) l.push(s); else grid.set(k, [s]); } }
  // the directions in which drawn lines leave a point
  const from = (p: P2) => { const o: P2[] = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of ends.get(ek(p) + i * 16777216 + j) || []) if (G.dist(a, p) < 0.03) o.push(G.unit(G.sub(b, a))); return o; };
  const ray = (p: P2, d: P2, max: number) => { let t = Infinity; const seen = new Set<ClassSeg>();
    for (let k = 0; k <= Math.ceil(max / 0.5); k++) for (const q of grid.get(key(p[0] + d[0] * Math.min(max, k * 0.5), p[1] + d[1] * Math.min(max, k * 0.5))) || []) { if (seen.has(q)) continue; seen.add(q);
      const e = G.sub(q.b, q.a), cr = G.cross(d, e); if (Math.abs(cr) < 0.7 * G.len(e)) continue; const w = G.sub(q.a, p), x = G.cross(w, e) / cr, v = G.cross(w, d) / cr; if (x > 0.02 && v >= -0.01 && v <= 1.01 && x < t) t = x; }
    return t; };
  // a corner from which a wall face runs on away from the gap
  const back0 = (p: P2, n: P2) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && from(p).some((d) => G.dot(d, n) > 0.95);
  const out: { a: P2; b: P2 }[] = [];
  for (const s of segs) { const L = G.dist(s.a, s.b); if (L < 0.05 || L > 1.0) continue;
    const u = G.unit(G.sub(s.b, s.a));
    for (const n of [[-u[1], u[0]], [u[1], -u[0]]] as P2[]) {
      const back = (p: P2) => { const f = from(p); return f.some((d) => G.dot(d, n) < -0.95) && !f.some((d) => G.dot(d, n) > 0.5); };
      if (!back(s.a) || !back(s.b)) continue;
      const pa = G.add(s.a, G.mul(u, 0.02)), pb = G.sub(s.b, G.mul(u, 0.02)), ta = ray(pa, n, 2.25), tb = ray(pb, n, 2.25);
      // up to 1.6 m between two wall ends (a lift door), 2.2 m in a thick structural wall (a service lift, a fire door);
      // up to 1.25 m onto the face of another wall, 1.6 m from a thick one
      const facing = back0(G.add(s.a, G.mul(n, ta)), n) && back0(G.add(s.b, G.mul(n, tb)), n);
      // less than a doorway: the packing between a window frame or a lining and the wall, column or frame beside it, which
      // may be set back from it or stand around a corner
      if (Math.min(ta, tb) < 0.4 && Math.abs(ta - tb) > 0.05) { const [p, t] = ta < tb ? [pa, ta] : [pb, tb]; out.push({ a: p, b: G.add(p, G.mul(n, t)) }); continue; }
      if (Math.min(ta, tb) === Infinity) for (const p of [s.a, s.b]) { let q0: P2 | null = null, dq = 0.3;
        const c = ek(p); for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) for (const [q] of ends.get(c + i * 16777216 + j) || []) { const w = G.sub(q, p), L1 = G.len(w); if (L1 > 0.03 && L1 < dq && G.dot(w, n) > 0.3 * L1) { dq = L1; q0 = q; } }
        if (q0) out.push({ a: p, b: q0 }); }
      if ((ta > 0.4 && ta < 0.55) || ta > (facing ? (L >= 0.4 ? 2.2 : 1.6) : L >= 0.4 ? 1.6 : 1.25) || (ta >= 0.55 && ta < 0.6 * L) || Math.abs(ta - tb) > 0.05) continue;
      out.push({ a: pa, b: G.add(pa, G.mul(n, ta)) }, { a: pb, b: G.add(pb, G.mul(n, tb)) }); } }
  // a wall face that stops and carries on in the same line within a wall thickness: the face behind a wall joining it
  for (const s of segs) { if (G.dist(s.a, s.b) < 0.5) continue;
    for (const [p, q] of [[s.a, s.b], [s.b, s.a]] as [P2, P2][]) { const d = G.unit(G.sub(q, p)), f = from(q); if (f.some((e) => G.dot(e, d) > 0.95)) continue;
      let best: P2 | null = null, bt = 0.75;
      const l = new Set<ClassSeg>(); for (const t of [0, 0.4, 0.75]) for (const c of grid.get(key(q[0] + d[0] * t, q[1] + d[1] * t)) || []) l.add(c);
      for (const c of l) { if (G.dist(c.a, c.b) < 0.5) continue; for (const [u, v] of [[c.a, c.b], [c.b, c.a]] as [P2, P2][]) { const w = G.sub(u, q), t = G.dot(w, d); if (t > 0.05 && t < bt && Math.abs(G.cross(d, w)) < 0.03 && G.dot(G.unit(G.sub(v, u)), d) > 0.99) { bt = t; best = u; } } }
      if (best && ray(q, d, bt) > bt - 0.03) out.push({ a: q, b: best }); } }
  return out;
}

const MAX_CLASSES = 16;
/** A cross from corner to corner marks a shaft, a lift or a void: the sides of its rectangle, where walls are drawn along at
 * least half of them. They close the lift doors, which are often drawn without a wall end to read. */
export function crossedShafts(segs: ClassSeg[], walls: ClassSeg[]): { a: P2; b: P2 }[] {
  const diag = new Map<number, ClassSeg[]>(), key = (p: P2) => Math.round(p[0] / 0.05) * 16777216 + Math.round(p[1] / 0.05), mid = (s: ClassSeg): P2 => [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
  for (const s of segs) { const L = G.dist(s.a, s.b); if (L < 1.3 || L > 12) continue; const k = key(mid(s)), l = diag.get(k); if (l) l.push(s); else diag.set(k, [s]); }
  const out: { a: P2; b: P2 }[] = [], seen = new Set<number>();
  for (const [k, l] of diag) for (const s of l) { if (seen.has(k)) break;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of diag.get(k + i * 16777216 + j) || []) { if (t === s || seen.has(k) || Math.abs(G.dist(t.a, t.b) - G.dist(s.a, s.b)) > 0.05 || G.dist(mid(s), mid(t)) > 0.05) continue;
      const c = [s.a, t.a, s.b, t.b], side = [G.dist(c[0], c[1]), G.dist(c[1], c[2])]; if (Math.min(...side) < 0.9) continue;
      let hit = 0, n = 0; const bb = bbox(c), by = walls.filter((w) => Math.max(w.a[0], w.b[0]) > bb[0] - 0.1 && Math.min(w.a[0], w.b[0]) < bb[2] + 0.1 && Math.max(w.a[1], w.b[1]) > bb[1] - 0.1 && Math.min(w.a[1], w.b[1]) < bb[3] + 0.1);
      c.forEach((p, q) => { const r = c[(q + 1) % 4], d = G.unit(G.sub(r, p)), m = Math.ceil(G.dist(p, r) / 0.1); for (let x = 0.5; x < m; x++) { const at: P2 = [p[0] + ((r[0] - p[0]) * x) / m, p[1] + ((r[1] - p[1]) * x) / m]; n++; if (by.some((w) => segDist(at, w.a, w.b) < 0.1 && Math.abs(G.dot(G.unit(G.sub(w.b, w.a)), d)) > 0.98)) hit++; } });
      if (hit < n / 2) continue; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) seen.add(k + x * 16777216 + y);
      c.forEach((p, q) => out.push({ a: p, b: c[(q + 1) % 4] })); } }
  return out;
}

/** Walls drawn in a line class that is otherwise clutter (hatching, furniture, dimensions): its straight lines of 0.5 m or
 * more, in the directions of the chosen walls, that run from corner to corner and join the chosen walls at two corners at
 * least. A dimension line, a stair tread or a shaft cross meets a wall between its corners or at an angle, and stays out. */
export function wallsInClutter(walls: ClassSeg[], rest: ClassSeg[]): ClassSeg[] {
  const T = 0.03, k = (p: P2) => Math.round(p[0] / T) * 16777216 + Math.round(p[1] / T), ang = (s: ClassSeg) => { const a = (Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) * 180) / Math.PI; return ((a % 180) + 180) % 180; };
  const dirs = new Float64Array(180); let all = 0;
  for (const s of walls) { const L = G.dist(s.a, s.b); dirs[Math.round(ang(s)) % 180] += L; all += L; }
  const wallEnds = new Map<number, P2[]>(); for (const s of walls) for (const p of [s.a, s.b]) { const l = wallEnds.get(k(p)); if (l) l.push(p); else wallEnds.set(k(p), [p]); }
  const meet = (p: P2): number => { const c = k(p); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = (wallEnds.get(c + i * 16777216 + j) || []).find((q) => G.dist(p, q) < T); if (q) return k(q); } return NaN; };
  const seen = new Set<string>(), cand: ClassSeg[] = [];
  for (const s of rest) { if (G.dist(s.a, s.b) < 0.5) continue; const a = ang(s), n = Math.round(a) % 180; if (Math.abs(a - Math.round(a)) > 0.5 || dirs[n] < 0.05 * all) continue;
    const x = k(s.a), y = k(s.b), id = x < y ? x + ' ' + y : y + ' ' + x; if (seen.has(id)) continue; seen.add(id); cand.push(s); }
  const at = new Map<number, number[]>(); cand.forEach((s, i) => { for (const p of [s.a, s.b]) { const l = at.get(k(p)); if (l) l.push(i); else at.set(k(p), [i]); } });
  const near = (i: number, p: P2) => { const c = k(p), o: number[] = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (const j of at.get(c + x * 16777216 + y) || []) if (j !== i && on[j] && (G.dist(cand[j].a, p) < T || G.dist(cand[j].b, p) < T)) o.push(j); return o; };
  const on = cand.map(() => true), todo = cand.map((_, i) => i);
  while (todo.length) { const i = todo.pop()!; if (!on[i]) continue; const s = cand[i], A = near(i, s.a), B = near(i, s.b);
    if ((A.length || !Number.isNaN(meet(s.a))) && (B.length || !Number.isNaN(meet(s.b)))) continue; on[i] = false; todo.push(...A, ...B); }
  const out: ClassSeg[] = [], done = new Set<number>();
  cand.forEach((_, i0) => { if (!on[i0] || done.has(i0)) return; const comp = [i0], touch = new Set<number>(); done.add(i0);
    for (let q = 0; q < comp.length; q++) { const s = cand[comp[q]]; for (const p of [s.a, s.b]) { const m = meet(p); if (!Number.isNaN(m)) { touch.add(m); continue; } for (const j of near(comp[q], p)) if (!done.has(j)) { done.add(j); comp.push(j); } } }
    if (touch.size >= 2) out.push(...comp.map((i) => cand[i])); });
  return out;
}

export function readFaces(segs: ClassSeg[], names: FaceName[], other: FaceName[] = []): FaceReading | null {
  if (names.length < 3) return null;
  // the plan: the extent of the room names, with a margin for the rooms around the outermost names
  const nb = bbox(names.map((n) => n.at)), M = 8, X0 = nb[0] - M, Y0 = nb[1] - M, W = nb[2] - nb[0] + 2 * M, H = nb[3] - nb[1] + 2 * M;
  const r = Math.max(0.05, Math.sqrt((W * H) / 3e6)), nx = Math.ceil(W / r) + 2, ny = Math.ceil(H / r) + 2;
  const inside = (s: { a: P2; b: P2 }) => Math.max(s.a[0], s.b[0]) >= X0 && Math.min(s.a[0], s.b[0]) <= X0 + W && Math.max(s.a[1], s.b[1]) >= Y0 && Math.min(s.a[1], s.b[1]) <= Y0 + H;
  const local = dropMasks(segs.filter(inside)), swings = doorSwings(local);
  const doors = swings.flatMap((d) => [{ a: d.c, b: d.s }, { a: d.c, b: d.e }]);
  const cells = (l: { a: P2; b: P2 }[]) => { const set = new Set<number>();
    for (const s of l) { const x0 = (s.a[0] - X0) / r + 1, y0 = (s.a[1] - Y0) / r + 1, x1 = (s.b[0] - X0) / r + 1, y1 = (s.b[1] - Y0) / r + 1, n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5));
      for (let k = 0; k <= n; k++) { const x = Math.floor(x0 + ((x1 - x0) * k) / n), y = Math.floor(y0 + ((y1 - y0) * k) / n); if (x >= 0 && y >= 0 && x < nx && y < ny) set.add(y * nx + x); } }
    return Int32Array.from(set); };
  const byCls = new Map<string, ClassSeg[]>();
  for (const s of local) { const l = byCls.get(s.cls); if (l) l.push(s); else byCls.set(s.cls, [s]); }
  const length = (l: ClassSeg[]) => l.reduce((t, s) => t + G.dist(s.a, s.b), 0);
  const plain = boundaryLike(local);
  const cand = [...byCls].map(([k, l]) => ({ k, len: length(l), l })).filter((c) => c.len >= 5 && plain.has(c.k)).sort((a, b) => b.len - a.len || a.k.localeCompare(b.k)).slice(0, MAX_CLASSES).map((c) => ({ k: c.k, cells: cells(c.l) }));
  if (!cand.length) return null;
  const doorCells = cells(doors), count = new Uint8Array(nx * ny), seen = new Int32Array(nx * ny), stack = new Int32Array(nx * ny);
  const mark = (c: Int32Array, d: number) => { for (let i = 0; i < c.length; i++) count[c[i]] += d; };
  mark(doorCells, 1);
  const hullA = Math.max(1, Math.abs(G.signedArea(hullOf(names.map((n) => n.at))))), seeds = names.map((n) => [Math.floor((n.at[0] - X0) / r) + 1, Math.floor((n.at[1] - Y0) / r) + 1]);
  let run = 0;
  // flood one region; returns its size in cells, or -1 when it reaches the edge of the plan (outdoors)
  const flood = (c0: number) => { let sp = 0, n = 0, out = false; stack[sp++] = c0; seen[c0] = run;
    while (sp) { const c = stack[--sp], x = c % nx, y = (c / nx) | 0; n++;
      if (x === 0 || y === 0 || x === nx - 1 || y === ny - 1) out = true;
      if (x > 0 && !count[c - 1] && seen[c - 1] !== run) { seen[c - 1] = run; stack[sp++] = c - 1; }
      if (x < nx - 1 && !count[c + 1] && seen[c + 1] !== run) { seen[c + 1] = run; stack[sp++] = c + 1; }
      if (y > 0 && !count[c - nx] && seen[c - nx] !== run) { seen[c - nx] = run; stack[sp++] = c - nx; }
      if (y < ny - 1 && !count[c + nx] && seen[c + nx] !== run) { seen[c + nx] = run; stack[sp++] = c + nx; } }
    return out ? -1 : n; };
  const free = ([x, y]: number[]) => { for (let d = 0; d <= 8; d++) for (let i = -d; i <= d; i++) for (const [p, q] of [[x + i, y - d], [x + i, y + d], [x - d, y + i], [x + d, y + i]]) { const c = q * nx + p; if (p >= 0 && q >= 0 && p < nx && q < ny && !count[c]) return c; } return -1; };
  // one point per enclosed room name region, less for names sharing one; the area the named rooms cover counts as much as
  // half the names, so a rug or a dimension line around a name does not pass for its room
  const score = () => { let t = 0, area = 0; const reg = new Map<number, number>(), at = seeds.map(free);
    run = 1; seen.fill(0);
    const size: number[] = [0], root = new Map<number, number>();
    for (const c of at) { if (c < 0) continue; if (!seen[c]) { const n = flood(c); size[run] = n; run++; } reg.set(seen[c], (reg.get(seen[c]) || 0) + 1); root.set(c, seen[c]); }
    for (const [id, k] of reg) { const A = size[id] * r * r; if (size[id] < 0 || A < 0.8) continue; t += Math.max(0.3, 1 - 0.2 * (k - 1)); area += A; }
    return t + 0.5 * names.length * Math.min(1, area / hullA); };
  const search = (start: boolean[]) => { const on = start.slice(); on.forEach((v, i) => v && mark(cand[i].cells, 1)); let best = score();
    for (let step = 0; step < 3 * cand.length; step++) { let bi = -1, bs = best + 0.05;
      for (let i = 0; i < cand.length; i++) { mark(cand[i].cells, on[i] ? -1 : 1); const s = score(); mark(cand[i].cells, on[i] ? 1 : -1); if (s > bs) { bs = s; bi = i; } }
      if (bi < 0) break; mark(cand[bi].cells, on[bi] ? -1 : 1); on[bi] = !on[bi]; best = bs; }
    on.forEach((v, i) => v && mark(cand[i].cells, -1)); return { on, best }; };
  const A = search(cand.map(() => true)), B = search(cand.map(() => false)), pick = A.best >= B.best ? A : B;
  const classes = cand.filter((_, i) => pick.on[i]).map((c) => c.k);
  if (!classes.length) return null;
  // exact areas: the chosen lines as bands (which bridges drawing gaps up to twice the half width), the enclosed areas
  // between them, grown back by the half width: the drawn faces again; free ends (an open door leaf) close up
  const w = 0.025, used = new Set(classes);
  const band = (s: { a: P2; b: P2 }): P2[] | null => { const L = G.dist(s.a, s.b); if (L < 1e-4) return null; const d = G.mul(G.unit(G.sub(s.b, s.a)), w), n: P2 = [-d[1], d[0]], a = G.sub(s.a, d), b = G.add(s.b, d); return [G.add(a, n), G.sub(a, n), G.sub(b, n), G.add(b, n)]; };
  const chosen = local.filter((s) => used.has(s.cls)), shafts = crossedShafts(local, chosen);
  const enclose = (extra: ClassSeg[]) => {
  const walls = [...chosen, ...extra], gaps = doorwayGaps(walls), bands = [...walls, ...doors, ...gaps, ...shafts].map(band).filter((x): x is P2[] => !!x);
  const polys = G.mpRings(G.mpUnion(bands.map((b) => G.mpFromRings([G.cleanRing(b, 1e-6)]))));
  const holes: { ring: P2[]; area: number; poly: number; box: number[]; isl: number[] }[] = [];
  polys.forEach((rs, pi) => rs.slice(1).forEach((h) => { const area = Math.abs(G.signedArea(h)); if (area >= 0.3) holes.push({ ring: h, area, poly: pi, box: bbox(h), isl: [] }); }));
  const hit = (p: P2, h: { ring: P2[]; box: number[] }) => p[0] >= h.box[0] && p[0] <= h.box[2] && p[1] >= h.box[1] && p[1] <= h.box[3] && G.pointInRing(p, h.ring);
  polys.forEach((rs, pi) => { let b = -1; holes.forEach((h, hi) => { if (h.poly !== pi && (b < 0 || h.area < holes[b].area) && hit(rs[0][0], h)) b = hi; }); if (b >= 0) holes[b].isl.push(pi); });
  const rooms: FaceReading['rooms'] = [];
  for (const h of holes) {
    const rings = G.mpRings(G.mpOffset(G.mpFromRings([G.cleanRing(h.ring, 1e-5), ...h.isl.map((i) => G.cleanRing(polys[i][0], 1e-5))]), w)).sort((p, q) => Math.abs(G.signedArea(q[0])) - Math.abs(G.signedArea(p[0])))[0];
    if (!rings) continue;
    const ring = G.cleanRing(rings[0], 2e-3), area = Math.abs(G.signedArea(ring)), inner = rings.slice(1);
    const inRoom = (p: P2) => G.pointInRing(p, ring) && !inner.some((x) => G.pointInRing(p, x));
    const k = names.filter((n) => inRoom(n.at)).length, k2 = k + other.filter((n) => inRoom(n.at)).length;
    // without a name: the inside of a wall, a column or a casing, unless it is as wide as a room or a door opens into it
    const wd = (2 * area) / G.perimeter(ring), door = () => doors.some((d) => { const m: P2 = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2]; return ring.some((v, i) => segDist(m, v, ring[(i + 1) % ring.length]) < 0.08); });
    if (!k2 && (area < 2 || wd < 0.7) && !(area >= 0.8 && wd >= 0.45 && door())) continue;
    if (area < 0.5) continue;
    rooms.push({ ring, holes: inner.filter((x) => Math.abs(G.signedArea(x)) >= 2).map((x) => G.cleanRing(x, 2e-3, false)), columns: inner.filter((x) => Math.abs(G.signedArea(x)) < 2), names: k });
  }
  return { rooms, gaps };
  };
  let got = enclose([]);
  // walls drawn in a clutter class count where they part rooms with names of their own, or enclose what stood open; inside a
  // room that is whole without them they are its worktops and shower screens
  const extra = wallsInClutter(chosen, local.filter((s) => !used.has(s.cls)));
  if (extra.length) {
    const inR = (p: P2, x: FaceReading['rooms'][number]) => G.pointInRing(p, x.ring) && !x.holes.some((h) => G.pointInRing(p, h)), two = enclose(extra), labels = [...names, ...other];
    const whole = got.rooms.filter((x) => { const own = labels.filter((n) => inR(n.at, x)); return own.length < 2 || two.rooms.filter((y) => own.some((n) => inR(n.at, y))).length < 2; });
    const keep = extra.filter((s) => { const m: P2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; return !whole.some((x) => inR(m, x)); });
    if (keep.length) got = keep.length === extra.length ? two : enclose(keep);
  }
  const { rooms, gaps } = got;
  // an enclosed area without a name standing on its own, away from every named room, is a column, planter or plinth
  { const near = (a: FaceReading['rooms'][number], b: FaceReading['rooms'][number]) => { const p = bbox(a.ring), q = bbox(b.ring), m = 0.6; return p[0] - m <= q[2] && q[0] - m <= p[2] && p[1] - m <= q[3] && q[1] - m <= p[3] && (a.ring.some((v) => b.ring.some((c, k) => segDist(v, c, b.ring[(k + 1) % b.ring.length]) <= m)) || b.ring.some((v) => a.ring.some((c, k) => segDist(v, c, a.ring[(k + 1) % a.ring.length]) <= m))); };
    const keep = new Set(rooms.filter((x) => x.names)), todo = [...keep];
    while (todo.length) { const x = todo.pop()!; for (const y of rooms) if (!keep.has(y) && near(x, y)) { keep.add(y); todo.push(y); } }
    rooms.splice(0, rooms.length, ...rooms.filter((x) => keep.has(x))); }
  // an unnamed shape that fills a hole of a room is a large column standing in it
  { const solid = new Set<FaceReading['rooms'][number]>();
    for (const x of rooms) { if (x.names || other.some((n) => G.pointInRing(n.at, x.ring))) continue; const A = Math.abs(G.signedArea(x.ring));
      if (A < 6 && !shafts.some((d) => x.ring.some((v) => segDist(v, d.a, d.b) < 0.05)) && rooms.some((y) => y !== x && y.holes.some((h) => Math.abs(G.signedArea(h)) < 1.3 * A && G.pointInRing(G.centroid(x.ring), h)))) solid.add(x); }
    if (solid.size) rooms.splice(0, rooms.length, ...rooms.filter((x) => !solid.has(x))); }
  // doors: of the two radii of a swing the closed position, the one lying on the edge of a room, and the doorway gaps; each
  // opening once
  const rb = rooms.map((x) => bbox(x.ring)), onEdge = (p: P2) => rooms.some((x, i) => p[0] >= rb[i][0] - 0.1 && p[0] <= rb[i][2] + 0.1 && p[1] >= rb[i][1] - 0.1 && p[1] <= rb[i][3] + 0.1 && [x.ring, ...x.holes].some((q) => q.some((a, k) => segDist(p, a, q[(k + 1) % q.length]) < 0.06)));
  const at = (d: { a: P2; b: P2 }, t: number): P2 => [d.a[0] + (d.b[0] - d.a[0]) * t, d.a[1] + (d.b[1] - d.a[1]) * t], found: { a: P2; b: P2 }[] = [];
  for (const d of [...doors, ...gaps]) { if (G.dist(d.a, d.b) < 0.5 || ![0.25, 0.5, 0.75].every((t) => onEdge(at(d, t))) || found.some((x) => G.dist(at(x, 0.5), at(d, 0.5)) < 0.7)) continue; found.push(d); }
  return { classes, rooms, score: pick.best, doors: found };
}

function hullOf(ps: P2[]): P2[] {
  const s = ps.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l: P2[]) => { const o: P2[] = []; for (const p of l) { while (o.length > 1 && G.cross(G.sub(o[o.length - 1], o[o.length - 2]), G.sub(p, o[o.length - 2])) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  return [...half(s), ...half(s.slice().reverse())];
}
