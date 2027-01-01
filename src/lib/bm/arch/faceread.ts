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
      if (q.cls !== p.cls || G.dist(p.b, q.a) > 0.15) break;
      const u = G.unit(G.sub(p.b, p.a)), v = G.unit(G.sub(q.b, q.a)), t = Math.atan2(G.cross(u, v), G.dot(u, v));
      if (G.dist(q.a, q.b) > 0.4 || G.dist(p.a, p.b) > 0.4 || Math.abs(t) > 0.45 || (sign && Math.abs(t) > 1e-3 && Math.sign(t) !== sign)) break;
      if (Math.abs(t) > 1e-3) sign = Math.sign(t);
      turn += t; j++;
    }
    const n = j - i + 1;
    if (n >= 4) {
      const th = Math.abs(turn) * n / (n - 1), s = segs[i].a, e = segs[j].b, ch = G.dist(s, e), r = ch / (2 * Math.sin(Math.min(Math.PI, th) / 2));
      if (th > 1.2 && th < 1.9 && r >= 0.5 && r <= 1.5) {
        const mid: P2 = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2], d = G.unit(G.sub(e, s)), h = Math.sqrt(Math.max(0, r * r - ch * ch / 4));
        const c: P2 = [mid[0] - d[1] * h * sign, mid[1] + d[0] * h * sign];
        out.push({ c, s, e, r, cls: segs[i].cls });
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
  const out: { a: P2; b: P2 }[] = [];
  for (const s of segs) { const L = G.dist(s.a, s.b); if (L < 0.05 || L > 0.7) continue;
    const u = G.unit(G.sub(s.b, s.a));
    for (const n of [[-u[1], u[0]], [u[1], -u[0]]] as P2[]) {
      const back = (p: P2) => { const f = from(p); return f.some((d) => G.dot(d, n) < -0.95) && !f.some((d) => G.dot(d, n) > 0.5); };
      if (!back(s.a) || !back(s.b)) continue;
      const pa = G.add(s.a, G.mul(u, 0.02)), pb = G.sub(s.b, G.mul(u, 0.02)), ta = ray(pa, n, 1.3), tb = ray(pb, n, 1.3);
      if (ta < 0.55 || ta > 1.25 || Math.abs(ta - tb) > 0.05) continue;
      out.push({ a: pa, b: G.add(pa, G.mul(n, ta)) }, { a: pb, b: G.add(pb, G.mul(n, tb)) }); } }
  return out;
}

const MAX_CLASSES = 16;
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
  const walls = local.filter((s) => used.has(s.cls)), gaps = doorwayGaps(walls), bands = [...walls, ...doors, ...gaps].map(band).filter((x): x is P2[] => !!x);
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
    // without a name: the inside of a wall, a column or a casing, unless it is as wide as a room
    if (!k2 && (area < 2 || (2 * area) / G.perimeter(ring) < 0.7)) continue;
    if (area < 0.5) continue;
    rooms.push({ ring, holes: inner.filter((x) => Math.abs(G.signedArea(x)) >= 2).map((x) => G.cleanRing(x, 2e-3, false)), columns: inner.filter((x) => Math.abs(G.signedArea(x)) < 2), names: k });
  }
  // an enclosed area without a name standing on its own, away from every named room, is a column, planter or plinth
  { const near = (a: FaceReading['rooms'][number], b: FaceReading['rooms'][number]) => { const p = bbox(a.ring), q = bbox(b.ring), m = 0.6; return p[0] - m <= q[2] && q[0] - m <= p[2] && p[1] - m <= q[3] && q[1] - m <= p[3] && (a.ring.some((v) => b.ring.some((c, k) => segDist(v, c, b.ring[(k + 1) % b.ring.length]) <= m)) || b.ring.some((v) => a.ring.some((c, k) => segDist(v, c, a.ring[(k + 1) % a.ring.length]) <= m))); };
    const keep = new Set(rooms.filter((x) => x.names)), todo = [...keep];
    while (todo.length) { const x = todo.pop()!; for (const y of rooms) if (!keep.has(y) && near(x, y)) { keep.add(y); todo.push(y); } }
    rooms.splice(0, rooms.length, ...rooms.filter((x) => keep.has(x))); }
  // doors: of the two radii of a swing the closed position, the one lying on the edge of a room, and the doorway gaps; each
  // opening once
  const rb = rooms.map((x) => bbox(x.ring)), onEdge = (p: P2) => rooms.some((x, i) => p[0] >= rb[i][0] - 0.1 && p[0] <= rb[i][2] + 0.1 && p[1] >= rb[i][1] - 0.1 && p[1] <= rb[i][3] + 0.1 && [x.ring, ...x.holes].some((q) => q.some((a, k) => segDist(p, a, q[(k + 1) % q.length]) < 0.06)));
  const at = (d: { a: P2; b: P2 }, t: number): P2 => [d.a[0] + (d.b[0] - d.a[0]) * t, d.a[1] + (d.b[1] - d.a[1]) * t], found: { a: P2; b: P2 }[] = [];
  for (const d of [...doors, ...gaps]) { if (![0.25, 0.5, 0.75].every((t) => onEdge(at(d, t))) || found.some((x) => G.dist(at(x, 0.5), at(d, 0.5)) < 0.7)) continue; found.push(d); }
  return { classes, rooms, score: pick.best, doors: found };
}

function hullOf(ps: P2[]): P2[] {
  const s = ps.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l: P2[]) => { const o: P2[] = []; for (const p of l) { while (o.length > 1 && G.cross(G.sub(o[o.length - 1], o[o.length - 2]), G.sub(p, o[o.length - 2])) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  return [...half(s), ...half(s.slice().reverse())];
}
