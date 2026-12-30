// An enclosure holding several room tags, where the drawing shows where one room ends but does not close it: a screen,
// a wall stub or a column line stops short of the opposite wall (X-ray control bays, open offices beside a corridor).
// The boundary the architect implies runs on from the free end of that element to the opposite face. Candidate cuts
// are the straight continuations of the edges at each concave corner and at each island inside the enclosure. Every
// cut that leaves each part with at least one tag is compared on the evidence (a stated area beside a tag, the shape of
// the rooms it makes, the length of the element it continues), cut length only breaking ties; the best is taken,
// repeatedly, until every part has one tag. Keeping the enclosure undivided stays a candidate: when every cut would make
// an implausible room (a sliver, or areas that contradict the stated ones), none is taken. Parts keep an exact shared boundary. No cut is invented across open space without such an element:
// an undivided zone with several tags stays one zone and is reported for the engineer to confirm.
import type { P2 } from '../types';
import * as G from '../geom';

export interface Part { rings: P2[][]; tags: number[]; cuts: { a: P2; b: P2 }[] }   // cuts: the inferred lines that bound this part
export interface PartitionOpts { maxCut?: number; minArea?: number; areas?: (number | undefined)[]; maxCandidates?: number }   // areas: stated area per tag, when the drawing gives one

const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
function unit(v: P2): P2 { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }

// first crossing of the ray p + t·d (t > 0) with any edge of the rings, skipping the edges that meet at p
function castHit(p: P2, d: P2, rings: P2[][]): { t: number; ri: number } {
  let best = Infinity, hit = -1;
  for (const r of rings) for (let k = 0; k < r.length; k++) {
    const a = r[k], b = r[(k + 1) % r.length];
    if (Math.hypot(a[0] - p[0], a[1] - p[1]) < 1e-6 || Math.hypot(b[0] - p[0], b[1] - p[1]) < 1e-6) continue;
    const e = sub(b, a), den = cross(d, e); if (Math.abs(den) < 1e-12) continue;
    const w = sub(a, p), t = cross(w, e) / den, s = cross(w, d) / den;
    if (t > 1e-6 && s >= -1e-9 && s <= 1 + 1e-9 && t < best) { best = t; hit = rings.indexOf(r); }
  }
  return { t: best, ri: hit };
}
// all crossings of the ray with one ring, ascending
function crossings(p: P2, d: P2, r: P2[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < r.length; k++) {
    const a = r[k], b = r[(k + 1) % r.length], e = sub(b, a), den = cross(d, e); if (Math.abs(den) < 1e-12) continue;
    const w = sub(a, p), t = cross(w, e) / den, s = cross(w, d) / den;
    if (t > -1e-9 && s >= -1e-9 && s <= 1 + 1e-9) out.push(t);
  }
  return out.sort((x, y) => x - y);
}
// the ray continued through islands it meets (a column standing in the line of a wall): the division runs on past the
// column to the next wall. Returns the far end and the free length (the part of the line in the room), or null.
function cast(p: P2, d: P2, rings: P2[][], maxFree: number): { t: number; free: number } | null {
  let from = 0, free = 0;
  for (let hop = 0; hop < 4; hop++) {
    const q: P2 = [p[0] + d[0] * from, p[1] + d[1] * from];
    const h = castHit(q, d, rings); if (!isFinite(h.t)) return null;
    free += h.t; if (free > maxFree) return null;
    if (h.ri <= 0) return { t: from + h.t, free };
    const xs = crossings(q, d, rings[h.ri]).filter((t) => t > h.t + 1e-6);
    if (!xs.length) return null;
    from += xs[xs.length - 1];      // leave the island at its far side
  }
  return null;
}
const inside = (p: P2, rings: P2[][]) => G.pointInRing(p, rings[0]) && !rings.slice(1).some((h) => G.pointInRing(p, h));

// the start points and directions of candidate cuts: the long sides running on at each concave corner and island corner
export interface Seed { v: P2; d: P2; support: number }
export function seeds(rings: P2[][]): Seed[] {
  const out: Seed[] = [];
  rings.forEach((r, ri) => {
    const n = r.length;
    for (let k = 0; k < n; k++) {
      const v = r[k], prev = r[(k + n - 1) % n], next = r[(k + 1) % n];
      const turn = cross(sub(v, prev), sub(next, v));
      if (ri === 0 ? turn > -1e-9 : false) continue;
      const lp = Math.hypot(v[0] - prev[0], v[1] - prev[1]), ln = Math.hypot(next[0] - v[0], next[1] - v[1]);
      const ok = (l: number, other: number) => l >= 0.25 && (l >= 1.5 * other || (l >= 1 && other >= 1));
      if (ok(lp, ln)) out.push({ v, d: unit(sub(v, prev)), support: lp });
      if (ok(ln, lp)) out.push({ v, d: unit(sub(v, next)), support: ln });
    }
  });
  return out;
}
const onRings = (p: P2, rings: P2[][], tol: number) => rings.some((r) => r.some((a, k) => { const b = r[(k + 1) % r.length], e = sub(b, a), L = Math.hypot(e[0], e[1]); if (L < 1e-9) return false;
  const w = sub(p, a), t = (w[0] * e[0] + w[1] * e[1]) / (L * L); return t >= -1e-9 && t <= 1 + 1e-9 && Math.abs(cross(e, w)) / L <= tol; }));

// extra: seeds of the enclosure a part was cut from; one lying on this part's boundary (an element's corner that a previous
// cut now runs past) still starts a cut into this part
export function candidates(rings: P2[][], maxCut: number, extra: Seed[] = []): { a: P2; b: P2; L: number; support: number }[] {
  const out: { a: P2; b: P2; L: number; support: number }[] = [];
  // (a previous cut leaves its pieces 0.5 mm apart until the end: the seed may lie up to that far off this part; the ray
  // starts 3 mm in)
  for (const { v, d, support } of extra) {
    if (!onRings(v, rings, 0.002)) continue;
    const v0: P2 = [v[0] + d[0] * 0.003, v[1] + d[1] * 0.003];
    if (!inside(v0, rings)) continue;
    const h = cast(v0, d, rings, maxCut); if (!h || !(h.free > 0.2)) continue;
    const near = Math.min(castHit(v0, d, rings).t, h.t), mid: P2 = [v0[0] + d[0] * near * 0.5, v0[1] + d[1] * near * 0.5];
    if (!inside(mid, rings)) continue;
    if (out.some((c) => Math.hypot(c.a[0] - v[0], c.a[1] - v[1]) < 1e-6 && Math.abs(c.L - h.free) < 1e-6)) continue;
    out.push({ a: v, b: [v0[0] + d[0] * h.t, v0[1] + d[1] * h.t], L: h.free + 0.003, support });
  }
  rings.forEach((r, ri) => {
    const n = r.length;
    for (let k = 0; k < n; k++) {
      const v = r[k], prev = r[(k + n - 1) % n], next = r[(k + 1) % n];
      const turn = cross(sub(v, prev), sub(next, v));
      // outer ring (CCW): a concave corner turns right; island (CW): every corner points into the enclosure
      if (ri === 0 ? turn > -1e-9 : false) continue;
      // only the long sides of an element run on (never the short end face of a stub or screen); at a true L corner both do
      const lp = Math.hypot(v[0] - prev[0], v[1] - prev[1]), ln = Math.hypot(next[0] - v[0], next[1] - v[1]);
      const ok = (l: number, other: number) => l >= 0.25 && (l >= 1.5 * other || (l >= 1 && other >= 1));
      for (const [d, support] of [...(ok(lp, ln) ? [[unit(sub(v, prev)), lp] as const] : []), ...(ok(ln, lp) ? [[unit(sub(v, next)), ln] as const] : [])]) {
        const h = cast(v, d, rings, maxCut); if (!h) continue;
        const t = h.t;
        if (!(h.free > 0.2)) continue;
        const near = Math.min(castHit(v, d, rings).t, t), mid: P2 = [v[0] + d[0] * near * 0.5, v[1] + d[1] * near * 0.5];
        if (!inside(mid, rings)) continue;
        out.push({ a: v, b: [v[0] + d[0] * t, v[1] + d[1] * t], L: h.free, support });
      }
    }
  });
  return out;
}

// the part on each side of a cut, with an exact shared boundary (the thin cut band goes to the first part)
export function cutAlong(rings: P2[][], a: P2, b: P2): P2[][][] | null {
  const u = unit(sub(b, a)), nrm: P2 = [-u[1] * 0.0005, u[0] * 0.0005], ext: P2 = [u[0] * 0.002, u[1] * 0.002];
  const a2: P2 = [a[0] - ext[0], a[1] - ext[1]], b2: P2 = [b[0] + ext[0], b[1] + ext[1]];
  const band = G.mpFromRings([[[a2[0] + nrm[0], a2[1] + nrm[1]], [b2[0] + nrm[0], b2[1] + nrm[1]], [b2[0] - nrm[0], b2[1] - nrm[1]], [a2[0] - nrm[0], a2[1] - nrm[1]]]]);
  const room = G.mpFromRings(rings);
  const pieces = G.mpRings(G.mpDiff(room, band));
  if (pieces.length !== 2) return null;
  const second = G.mpFromRings(pieces[1]);
  const first = G.mpRings(G.mpDiff(room, second));
  if (first.length !== 1) return null;
  return [first[0], pieces[1]];
}
// the thin band (0.5 mm either side, 2 mm past each end) only separates the pieces while cutting: in the final parts,
// vertices on a cut are snapped back onto the exact cut line, so both parts end at the element's free end and share
// the cut itself (no 2 mm spill along the element, no 0.5 mm gap). Done once at the end, so the choice of cuts is not
// affected by it.
function snapToCuts(rings: P2[][], cuts: { a: P2; b: P2 }[]): P2[][] {
  const snap = (p: P2): P2 => {
    for (const { a, b } of cuts) {
      if (Math.hypot(p[0] - a[0], p[1] - a[1]) <= 0.0025) return a;
      if (Math.hypot(p[0] - b[0], p[1] - b[1]) <= 0.0025) return b;
    }
    for (const { a, b } of cuts) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-9) continue;
      const u = unit(sub(b, a)), w = sub(p, a), t = w[0] * u[0] + w[1] * u[1];
      if (Math.abs(cross(u, w)) <= 0.0006 && t > -0.0025 && t < L + 0.0025) return [a[0] + u[0] * t, a[1] + u[1] * t];
    }
    return p;
  };
  return rings.map((r) => G.cleanRing(r.map(snap), 1e-6, false));
}

// evidence for one cut: stated areas dominate where given; then the shape of the rooms it makes; then how clear the
// element is that it continues; length last. Below IMPLAUSIBLE the cut makes a room that cannot be right.
const IMPLAUSIBLE = -1.5;
export function scoreCut(pieces: P2[][][], split: number[][], c: { L: number; support: number }, areas: (number | undefined)[] | undefined, maxCut: number): number {
  let s = 0;
  for (let k = 0; k < 2; k++) {
    const st = split[k].map((i) => areas?.[i]).filter((x): x is number => !!x && x > 0); if (!st.length) continue;
    const want = st.reduce((t, x) => t + x, 0), A = G.ringsArea(pieces[k]), err = Math.abs(A - want) / want;
    s += 2 * (1 - Math.min(err / 0.25, 1)) - (err > 0.5 ? 2 : 0);
  }
  const compact = (rs: P2[][]) => { const A = G.ringsArea(rs), P = rs.reduce((t, r) => t + G.perimeter(r), 0); return P > 0 ? (4 * Math.PI * A) / (P * P) : 0; };
  const cmin = Math.min(compact(pieces[0]), compact(pieces[1]));
  s += cmin < 0.12 ? -2 : 0.4 * Math.min(cmin / 0.5, 1);
  s += 0.3 * Math.min(c.support / 2, 1);
  s -= 0.8 * (c.L / maxCut);
  return s;
}

export function partitionByCuts(rings: P2[][], tags: P2[], o: PartitionOpts = {}): Part[] | null {
  const maxCut = o.maxCut ?? 6, minArea = o.minArea ?? 1.5;
  let parts: Part[] = [{ rings, tags: tags.map((_, i) => i), cuts: [] }];
  const seeds0 = seeds(rings);
  for (let guard = 0; guard < 2 * tags.length; guard++) {
    const k = parts.findIndex((p) => p.tags.length > 1);
    if (k < 0) break;
    const P = parts[k];
    let best: { pieces: P2[][][]; split: number[][]; L: number; a: P2; b: P2; score: number } | null = null;
    // a bounded comparison of the plausible cuts (shortest first, at most maxCandidates), not the first that qualifies
    for (const c of candidates(P.rings, maxCut, P === parts[0] && !P.cuts.length ? [] : seeds0).sort((x, y) => x.L - y.L).slice(0, o.maxCandidates ?? 40)) {
      const pieces = cutAlong(P.rings, c.a, c.b); if (!pieces) continue;
      const split = pieces.map((rs) => P.tags.filter((i) => inside(tags[i], rs)));
      if (split.some((s) => !s.length) || split[0].length + split[1].length !== P.tags.length) continue;
      if (pieces.some((rs) => G.ringsArea(rs) < minArea)) continue;
      // length is judged on a fixed 6 m scale, whatever the candidate reach (a longer reach only adds candidates)
      const score = scoreCut(pieces, split, c, o.areas, 6);
      if (!best || score > best.score + 1e-9) best = { pieces, split, L: c.L, a: c.a, b: c.b, score };
    }
    if (best && best.score < IMPLAUSIBLE) best = null;   // keeping the enclosure undivided is better than an implausible room
    if (!best) { if (parts.every((p, i) => i === k || p.tags.length <= 1)) break; parts.push(parts.splice(k, 1)[0]); continue; }
    const cut = { a: best.a, b: best.b };
    parts.splice(k, 1, { rings: best.pieces[0], tags: best.split[0], cuts: [...P.cuts, cut] }, { rings: best.pieces[1], tags: best.split[1], cuts: [...P.cuts, cut] });
  }
  return parts.length > 1 ? parts.map((p) => ({ ...p, rings: snapToCuts(p.rings, p.cuts) })) : null;
}
