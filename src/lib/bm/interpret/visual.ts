// The AI's reading of the rendered sheet (and of targeted high-resolution crops of it) as independent evidence in the
// shared model. It can:
//  - support a drawn candidate it sees as a wall;
//  - introduce a boundary candidate where vector detection found none. The candidate is reconstructed from the drawn lines
//    lying along the wall the AI sees (exact drawing geometry, never the AI's pixels); if the drawing has no lines there,
//    the claim is kept as a rejected candidate with the reason, for the engineer and the investigator;
//  - challenge vector evidence: a candidate on a line the AI reads as not bounding rooms (furniture, counters, dimension
//    work), or lying inside a space the AI reads as one room with no wall seen there, gets evidence against it. A
//    challenged wall is no longer fixed: the solver decides it with all its evidence;
//  - read pairs of labels as one open space or as separated (weighs the solver's choice).
import type { P2, ArchLayer } from '../types';
import * as G from '../geom';
import type { Prims } from '../arch/prims';
import type { AiVisual, Conventions, FloorEvidence, TLabel, WallCand } from './types';
import { visualId } from './trace';

type Line = { a: P2; b: P2; c: number; tol: number; ids: string[] };
const segDist = (p: P2, a: P2, b: P2) => { const ab = G.sub(b, a), L2 = G.dot(ab, ab); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), ab) / L2)) : 0; return G.dist(p, G.add(a, G.mul(ab, t))); };
const parallel = (u: P2, v: P2, deg = 10) => Math.abs(G.cross(u, v)) <= Math.sin((deg * Math.PI) / 180);
const band = (a: P2, b: P2, h: number): P2[] => { const d = G.unit(G.sub(b, a)), n: P2 = [-d[1] * h, d[0] * h]; return [G.add(a, n), G.add(b, n), G.sub(b, n), G.sub(a, n)]; };

export interface VisualOut { pairs: FloorEvidence['pairs']; added: WallCand[]; challenged: string[]; supported: string[] }

export function visualEvidence(readings: AiVisual[], walls: WallCand[], P: Prims, conv: Conventions, labels: TLabel[], identity: (s: string) => string | undefined, axisOf: (r: P2[]) => { a: P2; b: P2; L: number } | null): VisualOut {
  const out: VisualOut = { pairs: [], added: [], challenged: [], supported: [] };
  if (!readings.length) return out;
  const seen: Line[] = [], notWalls: Line[] = [], boxes: { box: [number, number, number, number]; c: number; id: string }[] = [];
  for (const [ri, v] of readings.entries()) {
    const T = v.transform, toPlan = (q: [number, number]): P2 => [q[0] / T.s + T.x0, T.y1 - q[1] / T.s], tol = Math.max(0.25, 6 / T.s);
    v.walls.forEach((w, i) => { const a = toPlan(w.a), b = toPlan(w.b); if (G.dist(a, b) > 0.3) seen.push({ a, b, c: Math.min(1, Math.max(0, w.confidence)), tol, ids: [w.id || visualId(ri, 'w', i)] }); });
    (v.notWalls || []).forEach((w, i) => { const a = toPlan(w.a), b = toPlan(w.b); if (G.dist(a, b) > 0.3) notWalls.push({ a, b, c: Math.min(1, Math.max(0, w.confidence)), tol, ids: [w.id || visualId(ri, 'n', i)] }); });
    v.rooms.forEach((r, i) => { const p0 = toPlan([r.box[0], r.box[3]]), p1 = toPlan([r.box[2], r.box[1]]); boxes.push({ box: [Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])], c: r.confidence, id: r.id || visualId(ri, 'r', i) }); });
    for (const [list, separate] of [[v.open, false], [v.separate, true]] as const)
      list.forEach((p, i) => { const a = identity(p.labels[0]), b = identity(p.labels[1]); if (!a || !b || a === b) return;
        const id = p.id || visualId(ri, separate ? 's' : 'o', i);
        // the same pair read again (sheet and close-up): one observation, its strongest reading
        const w = Math.min(1, Math.max(0, p.confidence)) * 1.2, k = out.pairs.findIndex((x) => x.separate === separate && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
        if (k < 0) out.pairs.push({ a, b, separate, w, source: 'ai-visual', stmt: [id] }); else { out.pairs[k].w = Math.max(out.pairs[k].w, w); out.pairs[k].stmt = [...(out.pairs[k].stmt || []), id]; } });
  }
  // how much of a line the AI sees lies on a set of lines (5 samples)
  const hits = (ax: { a: P2; b: P2 }, list: Line[], extra = 0) => { const u = G.unit(G.sub(ax.b, ax.a)); let n = 0, c = 0; const ids = new Set<string>();
    for (let k = 1; k <= 5; k++) { const p = G.add(ax.a, G.mul(G.sub(ax.b, ax.a), k / 6));
      for (const w of list) { if (!parallel(u, G.unit(G.sub(w.b, w.a)), 15)) continue; if (segDist(p, w.a, w.b) <= w.tol + extra) { n++; c = Math.max(c, w.c); w.ids.forEach((x) => ids.add(x)); break; } } }
    return { n, c, ids: [...ids] }; };

  // ---- support and challenge of the drawn candidates ----
  const cands = walls.filter((w) => w.kind !== 'column' && w.status === 'candidate').map((w) => ({ w, ax: axisOf(w.ring) })).filter((x): x is { w: WallCand; ax: NonNullable<ReturnType<typeof axisOf>> } => !!x.ax && x.ax.L >= 0.5);
  const inside = (p: P2, b: number[], m = 0) => p[0] >= b[0] + m && p[0] <= b[2] - m && p[1] >= b[1] + m && p[1] <= b[3] - m;
  for (const { w, ax } of cands) {
    const s = hits(ax, seen, (w.thickness || 0) / 2);
    if (s.n >= 3) { w.ev.push({ source: 'ai-visual', note: 'drawn as a wall on the rendered sheet (AI reading)', weight: 1.5 * s.c, stmt: s.ids }); out.supported.push(w.id); continue; }
    const nw = hits(ax, notWalls, (w.thickness || 0) / 2);
    if (nw.n >= 3) { w.ev.push({ source: 'ai-visual', note: 'read on the rendered sheet as line work that does not bound rooms', weight: -1.5 * nw.c, stmt: nw.ids }); out.challenged.push(w.id); continue; }
    // inside one room the AI placed (its box holds this room's label only), and no wall seen along it
    if (seen.length >= 5 && ax.L >= 1) for (const bx of boxes) {
      const m = 0.1 * Math.min(bx.box[2] - bx.box[0], bx.box[3] - bx.box[1]);
      if (!inside(ax.a, bx.box, m) || !inside(ax.b, bx.box, m)) continue;
      if (new Set(labels.filter((l) => inside(l.at, bx.box)).map((l) => l.text)).size !== 1) continue;
      w.ev.push({ source: 'ai-visual', note: 'inside a space the AI reads as one room, with no wall seen there', weight: -0.75 * Math.min(1, Math.max(0, bx.c)), stmt: [bx.id] }); out.challenged.push(w.id); break;
    }
  }

  // ---- walls the AI sees where no candidate lies: reconstructed from the drawn lines along them ----
  const role = new Map<string, ArchLayer['role']>(conv.layers.map((l) => [l.name, l.role]));
  const grid = new Map<string, number[]>(), key = (x: number, y: number) => Math.floor(x) + ',' + Math.floor(y);
  P.segs.forEach((s, i) => { if (role.get(s.layer) === 'annotation' || G.dist(s.a, s.b) < 0.2) return;
    const x0 = Math.floor(Math.min(s.a[0], s.b[0])), x1 = Math.floor(Math.max(s.a[0], s.b[0])), y0 = Math.floor(Math.min(s.a[1], s.b[1])), y1 = Math.floor(Math.max(s.a[1], s.b[1]));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 2000) return;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + ',' + y; (grid.get(k) || grid.set(k, []).get(k)!).push(i); } });
  const tMin = conv.modes.length ? Math.min(...conv.modes.map((m) => m.t)) : 0.05, tMax = Math.max(conv.tMax || 0.3, tMin);
  // one wall seen in the sheet and again in a close-up is one observation: sightings that run along each other (parallel,
  // overlapping, within their tolerance) are merged, with their strongest confidence and all their statement ids
  const clusters: Line[] = [];
  for (const v of [...seen].sort((p, q) => G.dist(q.a, q.b) - G.dist(p.a, p.b))) {
    const u = G.unit(G.sub(v.b, v.a));
    const k = clusters.find((c) => parallel(u, G.unit(G.sub(c.b, c.a)), 15) && segDist(v.a, c.a, c.b) <= Math.max(c.tol, v.tol) && segDist(v.b, c.a, c.b) <= Math.max(c.tol, v.tol));
    if (k) { k.c = Math.max(k.c, v.c); k.ids = [...k.ids, ...v.ids]; } else clusters.push({ ...v, ids: [...v.ids] });
  }
  let n = 0;
  for (const v of clusters) {
    const L = G.dist(v.a, v.b), u = G.unit(G.sub(v.b, v.a)), nrm: P2 = [-u[1], u[0]];
    // already a candidate along most of it
    let covered = 0; for (let k = 0; k <= 5; k++) { const p = G.add(v.a, G.mul(u, (L * k) / 5)); if (cands.some(({ w, ax }) => parallel(u, G.unit(G.sub(ax.b, ax.a)), 15) && segDist(p, ax.a, ax.b) <= v.tol + (w.thickness || 0) / 2)) covered++; }
    if (covered >= 4) continue;
    // drawn lines parallel to it within its tolerance (plus half the thickest wall: a wall drawn as two faces)
    const reach = v.tol + tMax / 2, ids = new Set<number>();
    for (let k = 0; k <= Math.ceil(L); k++) { const p = G.add(v.a, G.mul(u, Math.min(L, k))); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of grid.get(key(p[0] + dx, p[1] + dy)) || []) ids.add(i); }
    const sup: { t0: number; t1: number; off: number; ref: string; layer: string }[] = [];
    for (const i of ids) { const s = P.segs[i], d = G.unit(G.sub(s.b, s.a)); if (!parallel(u, d)) continue;
      const m = G.mul(G.add(s.a, s.b), 0.5), off = G.dot(G.sub(m, v.a), nrm); if (Math.abs(off) > reach) continue;
      let t0 = G.dot(G.sub(s.a, v.a), u), t1 = G.dot(G.sub(s.b, v.a), u); if (t0 > t1) [t0, t1] = [t1, t0];
      t0 = Math.max(t0, -0.3); t1 = Math.min(t1, L + 0.3); if (t1 - t0 > 0.1) sup.push({ t0, t1, off, ref: s.ref, layer: s.layer }); }
    // the share of its length the drawing covers
    const iv = sup.map((s) => [Math.max(0, s.t0), Math.min(L, s.t1)] as [number, number]).filter((x) => x[1] > x[0]).sort((p, q) => p[0] - q[0]);
    let cov = 0, end = -1, lo = Infinity, hi = -Infinity; for (const [a, b] of iv) { if (b > end) { cov += b - Math.max(a, end); end = b; } }
    for (const s of sup) { lo = Math.min(lo, s.t0); hi = Math.max(hi, s.t1); }
    const share = L ? cov / L : 0, id = 'VW' + ++n, refs = [...new Set(sup.map((s) => s.ref))].slice(0, 20);
    const aiEv = { source: 'ai-visual' as const, note: `seen as a wall on the rendered sheet where vector detection found none${v.ids.length > 1 ? ` (${v.ids.length} sightings of one wall, counted once)` : ''}`, weight: 1 + 1.5 * v.c, stmt: v.ids };
    if (share < 0.6 || !Number.isFinite(lo)) {
      out.added.push({ id, kind: 'partition-line', ring: band(v.a, v.b, 0.025), layer: '(AI reading)', refs, ev: [aiEv, { source: 'vector', note: `drawn along only ${Math.round(share * 100)} % of its length`, weight: -2 }], status: 'rejected', why: `seen on the rendered sheet but drawn along only ${Math.round(share * 100)} % of its length: not reconstructed` });
      continue;
    }
    // exact geometry from the drawing: two faces at a wall thickness make a wall body, one line a partition line
    const offs = sup.map((s) => s.off).sort((p, q) => p - q), oA = offs[0], oB = offs[offs.length - 1], t = oB - oA;
    const a = G.add(v.a, G.mul(u, lo)), b = G.add(v.a, G.mul(u, hi));
    const layers = [...new Set(sup.map((s) => s.layer))], roles = layers.map((l) => role.get(l) || 'other');
    const roleEv = roles.some((r) => r === 'wall' || r === 'glazing') ? { source: 'vector' as const, note: `drawn on a wall or glazing layer (${layers.slice(0, 3).join(', ')})`, weight: 1 }
      : roles.every((r) => r === 'furniture') ? { source: 'vector' as const, note: `drawn on furniture layers only (${layers.slice(0, 3).join(', ')})`, weight: -1 }
      : { source: 'vector' as const, note: `drawn on ${layers.slice(0, 3).join(', ')}`, weight: 0 };
    if (t >= tMin * 0.6 && t <= tMax * 1.2) {
      const mid = (oA + oB) / 2;
      out.added.push({ id, kind: 'paired-lines', ring: band(G.add(a, G.mul(nrm, mid)), G.add(b, G.mul(nrm, mid)), t / 2), layer: layers[0], refs, thickness: Math.round(t * 1000) / 1000, ev: [aiEv, roleEv, { source: 'vector', note: `two drawn faces ${t.toFixed(2)} m apart along ${Math.round(share * 100)} % of it`, weight: 1 }], status: 'candidate' });
    } else {
      const mid = sup.reduce((s, x) => s + x.off * (x.t1 - x.t0), 0) / sup.reduce((s, x) => s + (x.t1 - x.t0), 0);
      out.added.push({ id, kind: 'partition-line', ring: band(G.add(a, G.mul(nrm, mid)), G.add(b, G.mul(nrm, mid)), 0.025), layer: layers[0], refs, ev: [aiEv, roleEv], status: 'candidate' });
    }
  }
  return out;
}
