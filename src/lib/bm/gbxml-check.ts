// Independent geometry and reference check of a written gbXML file. It reads only the XML text (never the model the
// exporter used), so an exporter error cannot hide itself. Tolerances are fixed engineering values and are never relaxed
// to let a file pass: 1 mm for planarity, containment and closure, 0.5 % (or 0.01 m³) for space volume.
import { parseXml, kids, kid, all, txt, type XNode } from './xml';
// loops, not Math.min(...list): large meshes exceed the engine's argument limit (stack overflow)
const lo = (a: number[]) => { let m = Infinity; for (const x of a) if (x < m) m = x; return m; };
const hi = (a: number[]) => { let m = -Infinity; for (const x of a) if (x > m) m = x; return m; };

type V = [number, number, number];
export interface GbxmlCheck { ok: boolean; errors: string[]; stats: { spaces: number; surfaces: number; openings: number; constructions: number } }

const TOL = 0.001;
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
// Newell vector: direction = normal, length = 2 × area (exact for planar polygons, robust for slightly warped ones)
function newell(p: V[]): V {
  const n: V = [0, 0, 0];
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
  return n;
}
const loopOf = (pl: XNode | undefined): V[] => kids(pl, 'CartesianPoint').map((cp) => kids(cp, 'Coordinate').map((c) => Number(txt(c))) as V);
// project onto the polygon's plane: 2D coordinates in an orthonormal basis (u, w) of the plane through p[0]
function basis(n: V): [V, V] {
  const k = len(n), z: V = [n[0] / k, n[1] / k, n[2] / k];
  const ref: V = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = cross(ref, z), lu = len(u); const uu: V = [u[0] / lu, u[1] / lu, u[2] / lu];
  return [uu, cross(z, uu)];
}
const to2 = (p: V[], o: V, [u, w]: [V, V]) => p.map((q) => { const d = sub(q, o); return [dot(d, u), dot(d, w)] as [number, number]; });
function onSegment(p: [number, number], a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= TOL;
}
function insideOrOn(p: [number, number], r: [number, number][]) {
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (onSegment(p, r[j], r[i])) return true;
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; }
  return c;
}
// convex overlap by separating axes, with the 1 mm tolerance (touching edges are not an overlap)
function convexOverlap(a: [number, number][], b: [number, number][]) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]; const ax = [q[1] - p[1], p[0] - q[0]]; const L = Math.hypot(ax[0], ax[1]); if (!L) continue;
    const pr = (s: [number, number][]) => s.map((v) => (v[0] * ax[0] + v[1] * ax[1]) / L);
    const A = pr(a), B = pr(b);
    if (hi(A) <= lo(B) + TOL || hi(B) <= lo(A) + TOL) return false;
  }
  return true;
}
const ONE_SIDED = new Set(['ExteriorWall', 'Roof', 'SlabOnGrade', 'UndergroundWall', 'UndergroundSlab', 'ExposedFloor', 'RaisedFloor', 'UndergroundCeiling']);

export function checkGbxml(xml: string): GbxmlCheck {
  const errors: string[] = [];
  const err = (m: string) => { if (errors.length < 200) errors.push(m); };
  let root: XNode; try { root = parseXml(xml); } catch (e) { return { ok: false, errors: ['Not well-formed XML: ' + (e as Error).message], stats: { spaces: 0, surfaces: 0, openings: 0, constructions: 0 } }; }
  const gb = kid(root, 'gbXML'), campus = kid(gb, 'Campus'), bld = kid(campus, 'Building');
  if (!gb || !campus || !bld) return { ok: false, errors: ['Missing gbXML/Campus/Building.'], stats: { spaces: 0, surfaces: 0, openings: 0, constructions: 0 } };
  const ids = new Map<string, string>();
  for (const n of all(gb, 'Space').concat(all(gb, 'Surface'), all(gb, 'Opening'), all(gb, 'Construction'), all(gb, 'BuildingStorey')))
    if (n.attrs.id) { if (ids.has(n.attrs.id)) err(`Duplicate id ${n.attrs.id}.`); ids.set(n.attrs.id, n.tag); }
  const ref = (id: string | undefined, tag: string, where: string) => { if (!id || ids.get(id) !== tag) err(`${where}: reference "${id}" is not a ${tag}.`); };
  const spaces = kids(bld, 'Space'), surfaces = kids(campus, 'Surface');
  let nOpen = 0;
  // surfaces: references, planarity, openings inside their parent and not overlapping
  for (const s of surfaces) {
    const sid = s.attrs.id, where = `Surface ${sid}`;
    ref(s.attrs.constructionIdRef, 'Construction', where);
    const adj = kids(s, 'AdjacentSpaceId').map((a) => a.attrs.spaceIdRef);
    adj.forEach((a) => ref(a, 'Space', where));
    if (!adj.length || adj.length > 2) err(`${where}: ${adj.length} adjacent spaces.`);
    if (ONE_SIDED.has(s.attrs.surfaceType) && adj.length !== 1) err(`${where}: ${s.attrs.surfaceType} must have exactly one adjacent space.`);
    if (adj.length === 2 && adj[0] === adj[1]) err(`${where}: adjacent to the same space twice.`);
    const poly = loopOf(kid(kid(s, 'PlanarGeometry'), 'PolyLoop'));
    if (poly.length < 3 || poly.some((v) => v.length !== 3 || v.some((c) => !Number.isFinite(c)))) { err(`${where}: invalid polygon.`); continue; }
    const n = newell(poly), area = len(n) / 2;
    if (area < 1e-6) { err(`${where}: zero area.`); continue; }
    const nz: V = [n[0] / (2 * area), n[1] / (2 * area), n[2] / (2 * area)];
    const off = hi(poly.map((v) => Math.abs(dot(sub(v, poly[0]), nz))));
    if (off > TOL) err(`${where}: not planar (${(off * 1000).toFixed(1)} mm out of plane).`);
    const B = basis(n), p2 = to2(poly, poly[0], B);
    const opens: [number, number][][] = [];
    for (const o of kids(s, 'Opening')) {
      nOpen++;
      const op = loopOf(kid(kid(o, 'PlanarGeometry'), 'PolyLoop')), ow = `Opening ${o.attrs.id} in ${sid}`;
      if (op.length < 3) { err(`${ow}: invalid polygon.`); continue; }
      const d = hi(op.map((v) => Math.abs(dot(sub(v, poly[0]), nz))));
      if (d > TOL) { err(`${ow}: ${(d * 1000).toFixed(1)} mm off the surface plane.`); continue; }
      const o2 = to2(op, poly[0], B);
      if (!o2.every((q) => insideOrOn(q, p2))) err(`${ow}: extends outside its surface.`);
      if (len(newell(op)) / 2 >= area - 1e-6) err(`${ow}: as large as its surface.`);
      for (const q of opens) if (convexOverlap(q, o2)) err(`${ow}: overlaps another opening.`);
      opens.push(o2);
    }
  }
  // spaces: storey reference, closed shell (area vectors sum to zero), outward normals, volume agreement
  for (const sp of spaces) {
    const where = `Space ${sp.attrs.id}`;
    ref(sp.attrs.buildingStoreyIdRef, 'BuildingStorey', where);
    for (const b of kids(sp, 'SpaceBoundary')) ref(b.attrs.surfaceIdRef, 'Surface', where);
    const shell = kids(kid(kid(sp, 'ShellGeometry'), 'ClosedShell'), 'PolyLoop').map(loopOf);
    if (!shell.length) { err(`${where}: no closed shell.`); continue; }
    const sum: V = [0, 0, 0]; let vol = 0, total = 0;
    for (const q of shell) { const n = newell(q); sum[0] += n[0] / 2; sum[1] += n[1] / 2; sum[2] += n[2] / 2; total += len(n) / 2; vol += dot(q[0], n) / 6; }
    // an open shell leaves a net area vector of the size of the gap; 1 mm × the shell's extent is the closure tolerance
    const ext = hi(shell.flat().map((v) => len(sub(v, shell[0][0]))));
    if (len(sum) > TOL * Math.max(1, ext)) err(`${where}: shell not closed (net area ${len(sum).toFixed(4)} m²).`);
    if (vol <= 0) err(`${where}: shell faces point inwards (volume ${vol.toFixed(3)} m³).`);
    const stated = Number(txt(kid(sp, 'Volume')));
    if (Number.isFinite(stated) && stated > 0 && Math.abs(stated - vol) > Math.max(0.01, 0.005 * stated)) err(`${where}: stated volume ${stated} m³ but the shell encloses ${vol.toFixed(3)} m³.`);
    const a = Number(txt(kid(sp, 'Area'))); if (!(a > 0)) err(`${where}: area missing or zero.`);
    if (total <= 0) err(`${where}: empty shell.`);
  }
  if (surfaces.length < 4) err(`Only ${surfaces.length} surfaces; a building needs at least 4.`);
  return { ok: errors.length === 0, errors, stats: { spaces: spaces.length, surfaces: surfaces.length, openings: nOpen, constructions: kids(gb, 'Construction').length } };
}
