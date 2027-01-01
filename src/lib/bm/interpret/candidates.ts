// Boundary candidates from line work the classic reader discards: these are the walls and partitions v1 could never
// reconsider. Each is built from drawn lines only (exact geometry) and carries the evidence for and against it; the
// topology solver decides whether it bounds rooms, weighed with the room labels, stated areas and the AI's reading.
//  - single lines on a wall layer with no partner at a wall thickness (partitions drawn as one line, the second face lost)
//  - parallel line pairs at one of the drawing's wall thicknesses on layers not read as walls
//  - room separation / area boundary lines (drawn deliberately to divide spaces)
import type { P2, ArchBody } from '../types';
import * as G from '../geom';
import { type Prims, type PSeg, bbox, Grid, inOrOn, joinCollinear, findPairs } from '../arch/prims';
import type { Conventions, WallCand } from './types';
import { geomOn } from '../arch/geomflags';

const CAP = 4000;
const band = (a: P2, b: P2, t: number): P2[] => { const d = G.unit(G.sub(b, a)), n: P2 = [-d[1] * t, d[0] * t]; return [G.add(a, n), G.add(b, n), G.sub(b, n), G.sub(a, n)]; };

export function lineCandidates(P: Prims, conv: Conventions, bodies: ArchBody[]): WallCand[] {
  const roleOf = new Map(conv.layers.map((l) => [l.name, l] as const));
  const role = (l: string) => roleOf.get(l)?.role || 'other';
  const grid = new Grid<number>(2); bodies.forEach((b, i) => grid.add(bbox(b.ring), i));
  // a line lying in or on a wall body (a face, a hatch line inside it) adds nothing
  const onBody = (s: PSeg) => { const pts: P2[] = [s.a, s.b, [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]];
    const near = [...grid.near(bbox([s.a, s.b]))];
    return pts.filter((p) => near.some((j) => bodies[j].kind !== 'closure' && inOrOn(p, bodies[j].ring, 0.012))).length >= 2; };
  const out: WallCand[] = [];
  const push = (c: WallCand) => out.push(c);
  const tMin = conv.modes.length ? Math.min(...conv.modes.map((m) => m.t)) : 0.1;

  // grid lines are never boundaries, whatever layer role they were given
  const axis = (l: string) => geomOn('fillFloor') && /(^|[^a-z])(axis|axes|grid|grids|gridlines?)([^a-z]|$)/i.test(l);
  // 1 unpaired lines on wall layers
  const single = joinCollinear(P.segs.filter((s) => role(s.layer) === 'wall' && !axis(s.layer))).filter((s) => G.dist(s.a, s.b) >= 0.8 && !onBody(s))
    .sort((x, y) => G.dist(y.a, y.b) - G.dist(x.a, x.b));
  single.forEach((s, k) => {
    const L = G.dist(s.a, s.b), c: WallCand = { id: 'LW' + (k + 1), kind: 'partition-line', ring: band(s.a, s.b, Math.max(0.015, Math.min(0.05, tMin / 2))), layer: s.layer, refs: [s.ref],
      ev: [{ source: 'vector', note: `single ${L.toFixed(1)} m line on wall layer ${s.layer} (no second face at a wall thickness)`, weight: -0.8, ref: s.ref }], status: k < CAP ? 'candidate' : 'rejected' };
    if (k >= CAP) c.why = 'over the per-floor limit of line candidates';
    push(c);
  });
  // 2 paired lines at a wall thickness on layers not read as walls (layer 0, generic line layers)
  const fits = (d: number) => conv.modes.some((m) => Math.abs(d - m.t) <= Math.max(0.015, m.t * 0.06));
  const other = P.segs.map((s, i) => (role(s.layer) === 'other' && !axis(s.layer) && !conv.separationLayers.includes(s.layer) && G.dist(s.a, s.b) >= 0.5 ? i : -1)).filter((i) => i >= 0);
  if (other.length && other.length <= 30000 && conv.modes.length) {
    let k = 0;
    for (const p of findPairs(P.segs, other, Math.max(0.6, conv.tMax * 1.2))) {
      if (!fits(p.d) || p.len < 0.5) continue;
      const sa = P.segs[p.i], sb = P.segs[p.j], u = G.unit(G.sub(sa.b, sa.a)), n: P2 = [-u[1], u[0]];
      const sd = Math.sign(G.dot(G.sub(sb.a, sa.a), n)) * p.d, a0 = G.add(sa.a, G.mul(u, p.t0)), a1 = G.add(sa.a, G.mul(u, p.t1));
      const ring: P2[] = [a0, a1, G.add(a1, G.mul(n, sd)), G.add(a0, G.mul(n, sd))];
      const mid: P2 = G.centroid(ring); if ([...grid.near(bbox(ring))].some((j) => bodies[j].kind !== 'closure' && G.pointInRing(mid, bodies[j].ring))) continue;
      const share = roleOf.get(sa.layer)?.pairShare || 0;
      // running from one wall or column to another (a low wall or glazed front seen in elevation, drawn on a layer of its
      // own): considered from the start, several together may be what closes a room
      const meets = (x: P2, y: P2) => { const c: P2 = [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2]; return [x, c, y].some((q) => [...grid.near([q[0] - 0.03, q[1] - 0.03, q[0] + 0.03, q[1] + 0.03])].some((j) => bodies[j].kind !== 'closure' && inOrOn(q, bodies[j].ring, 0.03))); };
      const spans = geomOn('fillFloor') && p.len >= 1 && meets(ring[0], ring[3]) && meets(ring[1], ring[2]), x3 = G.mul(u, spans ? 0.03 : 0);
      const wide: P2[] = [G.sub(ring[0], x3), G.add(ring[1], x3), G.add(ring[2], x3), G.sub(ring[3], x3)];
      push({ id: 'PW' + ++k, ...(spans ? { tryOn: true } : {}), kind: 'paired-lines', ring: wide, layer: sa.layer, refs: [sa.ref, sb.ref], thickness: p.d,
        ev: [{ source: 'vector', note: `two parallel lines ${p.d.toFixed(3)} m apart (a wall thickness of this drawing) on layer ${sa.layer}, not a wall layer`, weight: share >= 0.3 ? 0 : -0.5, ref: sa.ref }],
        status: k <= CAP ? 'candidate' : 'rejected', ...(k > CAP ? { why: 'over the per-floor limit of line candidates' } : {}) });
    }
  }
  // 3 room separation lines
  let k = 0;
  for (const s of joinCollinear(P.segs.filter((s) => conv.separationLayers.includes(s.layer) && !axis(s.layer)))) {
    if (G.dist(s.a, s.b) < 0.3) continue;
    const red = onBody(s);
    push({ id: 'SL' + ++k, kind: 'partition-line', ring: band(s.a, s.b, 0.01), layer: s.layer, refs: [s.ref],
      ev: [{ source: 'convention', note: `room separation line on layer ${s.layer}`, weight: 1.5, ref: s.ref }],
      status: red || k > CAP ? 'rejected' : 'candidate', ...(red ? { why: 'lies on a wall' } : k > CAP ? { why: 'over the per-floor limit of line candidates' } : {}) });
  }
  // 4 the slab edge, where a façade is not drawn (corner glazing left out of the plan): evidence against a boundary on its
  // own, so it is used only where a named room would otherwise be open to the outside. Carried 0.25 m past its ends
  if (geomOn('fillFloor')) { let m = 0;
    for (const s of joinCollinear(P.segs.filter((s) => role(s.layer) === 'other' && /otln|outline|slab.?edge|floor.?edge/i.test(s.layer)))) {
      const L = G.dist(s.a, s.b); const mid: P2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      if (L < 2 || L > 40 || [...grid.near(bbox([mid, mid]))].some((j) => bodies[j].kind !== 'closure' && inOrOn(mid, bodies[j].ring, 0.012)) || ++m > 400) continue;
      const e = G.mul(G.unit(G.sub(s.b, s.a)), 0.25);
      push({ id: 'FE' + m, tryOn: true, kind: 'partition-line', ring: band(G.sub(s.a, e), G.add(s.b, e), 0.02), layer: s.layer, refs: [s.ref],
        ev: [{ source: 'vector', note: `floor edge on layer ${s.layer}: no wall or glazing is drawn here`, weight: -1.6, ref: s.ref }], status: 'candidate' });
    } }
  return out;
}
