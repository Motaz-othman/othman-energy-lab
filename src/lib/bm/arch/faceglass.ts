// Glazing of a vector PDF read by its faces (arch/faceread.ts). A PDF has no layers, but a façade is often drawn in a line
// class of its own: lines that run along the outer skin of the rooms and nowhere inside them, divided by mullions. When
// one class shows that clearly its lines are the glazing, and the lengths of the external room edges behind them are the
// windows. When none does, nothing is read and the floor says so.
import * as G from '../geom';
import type { P2 } from '../types';
import { bbox, segDist } from './prims';
import type { ClassSeg } from './faceread';

type Span = { a: P2; b: P2 };
const SKIN = 0.45;

/** The outer outline of the rooms, with the walls between them filled. */
function skinOf(rings: P2[][]): { rings: P2[][]; edges: Span[] } {
  const u = G.mpOffset(G.mpOffset(G.mpUnion(rings.map((r) => G.mpFromRings([r]))), 0.35), -0.35);
  const outer = G.mpRings(u).map((r) => r[0]).filter((r) => Math.abs(G.signedArea(r)) > 20);
  return { rings: outer, edges: outer.flatMap((r) => r.map((a, i) => ({ a, b: r[(i + 1) % r.length] }))).filter((e) => G.dist(e.a, e.b) > 0.3) };
}

export function glazing(segs: ClassSeg[], rooms: P2[][], doors: Span[] = []): { cls: string; windows: Span[] } | null {
  if (!rooms.length) return null;
  const skin = skinOf(rooms); if (!skin.edges.length) return null;
  const all = bbox(skin.rings.flat()), round = skin.edges.reduce((t, e) => t + G.dist(e.a, e.b), 0);
  const eb = skin.edges.map((e) => ({ ...e, u: G.unit(G.sub(e.b, e.a)), box: bbox([e.a, e.b]) }));
  const along = (s: Span, m: P2, u: P2): 0 | 1 | 2 => { let on: 0 | 1 = 0;
    for (const e of eb) { if (m[0] < e.box[0] - SKIN || m[0] > e.box[2] + SKIN || m[1] < e.box[1] - SKIN || m[1] > e.box[3] + SKIN || segDist(m, e.a, e.b) > SKIN) continue; if (Math.abs(G.cross(u, e.u)) < 0.05) return 2; on = 1; }
    return on; };
  const st = new Map<string, { skin: number; inside: number; outside: number; n: number; lines: ClassSeg[] }>(), cross: ClassSeg[] = [];
  for (const s of segs) { const L = G.dist(s.a, s.b); if (L < 0.02) continue;
    const m: P2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; if (m[0] < all[0] - 3 || m[0] > all[2] + 3 || m[1] < all[1] - 3 || m[1] > all[3] + 3) continue;
    let c = st.get(s.cls); if (!c) st.set(s.cls, (c = { skin: 0, inside: 0, outside: 0, n: 0, lines: [] }));
    const w = along(s, m, G.unit(G.sub(s.b, s.a)));
    if (w === 2) { c.skin += L; if (L >= 0.25) { c.n++; c.lines.push(s); } }
    else if (w === 1) { if (L < 0.4) cross.push(s); }
    else if (skin.rings.some((r) => G.pointInRing(m, r))) c.inside += L; else c.outside += L; }
  // the classes of the skin: nothing of them inside, little outside, pieces no longer than a glazing module or a pane run
  const ok = [...st].filter(([, c]) => c.skin >= 0.2 * round && c.inside <= 0.12 * c.skin && c.outside <= 0.6 * c.skin && c.n >= 8).sort((a, b) => b[1].skin - a[1].skin);
  for (const [cls, c] of ok) {
    // mullions: short strokes across the glazing line, at least one every 3.5 m on average; a plain outer wall face has none
    let len = 0, mul = 0;
    for (const s of c.lines) { const L = G.dist(s.a, s.b), u = G.unit(G.sub(s.b, s.a)), at: number[] = []; len += L;
      for (const x of cross) { if (Math.abs(G.dot(G.unit(G.sub(x.b, x.a)), u)) > 0.1 || Math.min(segDist(x.a, s.a, s.b), segDist(x.b, s.a, s.b)) > 0.06) continue; const t = G.dot(G.sub(x.a, s.a), u); if (!at.some((v) => Math.abs(v - t) < 0.15)) at.push(t); }
      mul += at.length; }
    if (mul < len / 3.5) continue;
    const windows: Span[] = [];
    for (const r of rooms) { const ccw = G.signedArea(r) > 0;
      r.forEach((p, i) => { const q = r[(i + 1) % r.length], L = G.dist(p, q); if (L < 0.3) return;
        const u = G.unit(G.sub(q, p)), out: P2 = ccw ? [u[1], -u[0]] : [-u[1], u[0]], iv: [number, number][] = [];
        for (const s of c.lines) { if (Math.abs(G.cross(G.unit(G.sub(s.b, s.a)), u)) > 0.05) continue; const d = G.dot(G.sub(s.a, p), out); if (d < -0.3 || d > SKIN) continue;
          const t = [G.dot(G.sub(s.a, p), u), G.dot(G.sub(s.b, p), u)].sort((x, y) => x - y), x0 = Math.max(0, t[0]), x1 = Math.min(L, t[1]); if (x1 - x0 > 0.1) iv.push([x0, x1]); }
        iv.sort((x, y) => x[0] - y[0]); const run: [number, number][] = [];
        for (const [x0, x1] of iv) { const last = run[run.length - 1]; if (last && x0 - last[1] <= 0.15) last[1] = Math.max(last[1], x1); else run.push([x0, x1]); }
        // a door in the façade keeps its own width
        const cut = doors.flatMap((d): [number, number][] => { if (Math.abs(G.dot(G.sub(d.a, p), out)) > SKIN || Math.abs(G.dot(G.sub(d.b, p), out)) > SKIN) return []; const t = [G.dot(G.sub(d.a, p), u), G.dot(G.sub(d.b, p), u)].sort((x, y) => x - y); return t[1] > 0 && t[0] < L ? [[t[0], t[1]]] : []; });
        for (const v of run) { let parts: [number, number][] = [v]; for (const k of cut) parts = parts.flatMap(([x0, x1]): [number, number][] => (k[1] <= x0 || k[0] >= x1 ? [[x0, x1]] : [[x0, k[0]], [k[1], x1]]));
          for (const [x0, x1] of parts) if (x1 - x0 >= 0.3) windows.push({ a: G.add(p, G.mul(u, x0)), b: G.add(p, G.mul(u, x1)) }); } }); }
    if (windows.length) return { cls, windows };
  }
  return null;
}
