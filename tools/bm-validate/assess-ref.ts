// Accuracy assessment, reference side: per IfcSpace of a public IFC model (the plan cuts' source) the external and internal
// wall length (IfcRelSpaceBoundary, as ifc-boundaries.ts), heights, the IFC windows and doors, horizontal adjacency
// (footprints facing each other across a wall) and vertical overlap with the storeys above and below. Not for blind sets.
// Usage: vite-node tools/bm-validate/assess-ref.ts <model.ifc> <plansDir> <prefix> <out.json>
import fs from 'node:fs'; import path from 'node:path'; import * as W from 'web-ifc';
import { readIfc } from '../../src/lib/bm/ifc'; import * as G from '../../src/lib/bm/geom';
const [file, plans, prefix, outFile] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
if (manifest.sets.some((x: any) => x.split === 'blind' && x.prefix === prefix)) { console.error('not for blind sets'); process.exit(2); }
const A = W as any, api = new A.IfcAPI(); await api.Init();
const bytes = new Uint8Array(fs.readFileSync(file));
const model = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: false });
const val = (x: any) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
const ids = (t: number) => { const v = api.GetLineIDsWithType(model, t); const o: number[] = []; for (let i = 0; i < v.size(); i++) o.push(v.get(i)); return o; };
// length unit of attribute coordinates
let k = 1; for (const id of ids(A.IFCSIUNIT)) { const u = api.GetLine(model, id); if (val(u.UnitType) === 'LENGTHUNIT') { const p = val(u.Prefix); k = p === 'MILLI' ? 0.001 : p === 'CENTI' ? 0.01 : 1; break; } }
const pts2 = (curveId: number): [number, number][] | null => {
  const c = api.GetLine(model, curveId); if (!c) return null;
  if (c.Points) return c.Points.map((r: any) => { const q = api.GetLine(model, val(r)).Coordinates.map(val); return [q[0] * k, q[1] * k] as [number, number]; });
  if (c.Segments) { const out: [number, number][] = []; for (const s of c.Segments) { const seg = api.GetLine(model, val(s)); const p = pts2(val(seg.ParentCurve)); if (!p) return null; out.push(...(val(seg.SameSense) === false ? p.reverse() : p)); } return out; }
  return null;
};
// plan length of a curve (polyline, composite, trimmed circle/line): boundary surfaces swept vertically from it
let angleUnit = Math.PI / 180;   // trimmed-curve parameters on circles: plane angle unit (degrees unless radians declared)
for (const id of ids(A.IFCSIUNIT)) { const u = api.GetLine(model, id); if (val(u.UnitType) === 'PLANEANGLEUNIT' && val(u.Name) === 'RADIAN') { angleUnit = 1; } }
for (const id of ids(A.IFCCONVERSIONBASEDUNIT)) { const u = api.GetLine(model, id); if (val(u.UnitType) === 'PLANEANGLEUNIT' && /DEG/i.test(String(val(u.Name)))) angleUnit = Math.PI / 180; }
const curveLen = (id: number): number | null => {
  const c = api.GetLine(model, id); if (!c) return null; const t = String(api.GetNameFromTypeCode(c.type)).toUpperCase();
  if (t === 'IFCPOLYLINE') { const P = pts2(id)!; let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L; }
  if (t === 'IFCCOMPOSITECURVE') { let L = 0; for (const sg of c.Segments) { const q = curveLen(val(api.GetLine(model, val(sg)).ParentCurve)); if (q == null) return null; L += q; } return L; }
  if (t === 'IFCTRIMMEDCURVE') {
    const basis = api.GetLine(model, val(c.BasisCurve)); const bt = String(api.GetNameFromTypeCode(basis.type)).toUpperCase();
    const par = (sel: any[]) => { for (const x of sel || []) { const v = api.GetLine?.(model, val(x)); if (x && typeof x === 'object' && 'value' in x && typeof x.value === 'number' && x.type !== 5) return x.value; } return null; };
    const p1 = (c.Trim1 || []).map((x: any) => val(x)).find((x: any) => typeof x === 'number'), p2 = (c.Trim2 || []).map((x: any) => val(x)).find((x: any) => typeof x === 'number');
    if (bt === 'IFCCIRCLE' && p1 != null && p2 != null) { const r = val(basis.Radius) * k; let d = (p2 - p1) * angleUnit; if (val(c.SenseAgreement) === false) d = -d; d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); return r * d; }
    if (bt === 'IFCLINE' && p1 != null && p2 != null) { const v = api.GetLine(model, val(basis.Dir)); return Math.abs(p2 - p1) * val(v.Magnitude) * k; }
    return null;
  }
  return null;
};
const vec = (id: any, d: number[]) => { if (id == null) return d; const l = api.GetLine(model, val(id)); const r = (l.DirectionRatios || []).map(val); return [r[0] ?? 0, r[1] ?? 0, r[2] ?? 0]; };
// per IfcSpace GlobalId: external / internal wall length (horizontal extent of each physical wall boundary)
const ref = new Map<string, { ext: number; int: number; skipped: number }>();
let skipped = 0, n = 0;
for (const id of ids(A.IFCRELSPACEBOUNDARY)) {
  const b = api.GetLine(model, id); n++;
  if (val(b.PhysicalOrVirtualBoundary) !== 'PHYSICAL' || b.RelatedBuildingElement == null || b.RelatingSpace == null) continue;
  const el = api.GetLine(model, val(b.RelatedBuildingElement)); const t = api.GetNameFromTypeCode(el.type) as string;
  if (!/^IFC(WALL|WALLSTANDARDCASE|CURTAINWALL)$/.test(t.toUpperCase())) continue;
  const sp = api.GetLine(model, val(b.RelatingSpace)); const gid = String(val(sp.GlobalId));
  const r = ref.get(gid) || ref.set(gid, { ext: 0, int: 0, skipped: 0 }).get(gid)!;
  try {
    const cg = api.GetLine(model, val(b.ConnectionGeometry)); const surf = api.GetLine(model, val(cg.SurfaceOnRelatingElement));
    if (surf.SweptCurve != null) { const prof = api.GetLine(model, val(surf.SweptCurve)); const L = prof.Curve != null ? curveLen(val(prof.Curve)) : null;
      if (L == null) { r.skipped++; skipped++; continue; }
      if (val(b.InternalOrExternalBoundary) === 'EXTERNAL') r.ext += L; else r.int += L; continue; }
    const plane = surf.BasisSurface != null ? api.GetLine(model, val(surf.BasisSurface)) : null; const pos = plane ? api.GetLine(model, val(plane.Position)) : null;
    const P = surf.OuterBoundary != null ? pts2(val(surf.OuterBoundary)) : null; if (!P || !pos) { r.skipped++; skipped++; continue; }
    const z = vec(pos.Axis, [0, 0, 1]), x0 = vec(pos.RefDirection, [1, 0, 0]);
    const dz = x0[0] * z[0] + x0[1] * z[1] + x0[2] * z[2]; const x = [x0[0] - dz * z[0], x0[1] - dz * z[1], x0[2] - dz * z[2]];
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    // horizontal extent: the plane axis with the smaller vertical component carries the length along the wall
    const hx = Math.abs(x[2]) <= Math.abs(y[2]); const nx = Math.hypot(...(hx ? x : y)) || 1;
    const along = P.map((p) => (hx ? p[0] : p[1]) * Math.hypot((hx ? x : y)[0], (hx ? x : y)[1]) / nx);
    const L = Math.max(...along) - Math.min(...along);
    if (val(b.InternalOrExternalBoundary) === 'EXTERNAL') r.ext += L; else r.int += L;
  } catch { r.skipped++; skipped++; }
}
// the plan cuts' spaces are readIfc's rooms in order (ifc-key.ts); their label positions come from the plan manifest
const raw = readIfc(A, api, bytes, path.basename(file));
const man = JSON.parse(fs.readFileSync(`${plans}/${prefix}-manifest.json`, 'utf8'));
const planFloors = man.map((m: any) => m.floorKey);
const allFloors = raw.floors.slice().sort((a: any, b: any) => a.elevation - b.elevation);
const area = (ring: any, holes: any[] = []) => Math.abs(G.signedArea(ring)) - holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);
const perim = (ring: any) => ring.reduce((s: number, p: any, i: number) => { const q = ring[(i + 1) % ring.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
type R = { i: number; floorKey: string; file: string; number: string; name: string; at: [number, number]; ring: any; holes: any[]; area: number; perimeter: number; z0: number | null; height: number | null; ext: number | null; int: number | null };
const rooms: R[] = [];
for (const m of man) {
  const rs = raw.rooms.filter((r: any) => r.floorKey === m.floorKey);
  rs.forEach((r: any, k: number) => {
    const b = ref.get(r.ref.entity); const top = r.top && typeof r.top === 'object' && 'z' in r.top ? (r.top as any).z : null;
    rooms.push({ i: rooms.length, floorKey: m.floorKey, file: m.file, number: r.number || '', name: r.name || '', at: m.labels[k].at, ring: r.ring, holes: r.holes || [], area: area(r.ring, r.holes), perimeter: perim(r.ring),
      z0: r.z0 ?? null, height: top != null && r.z0 != null ? top - r.z0 : null, ext: b && !b.skipped ? b.ext : null, int: b && !b.skipped ? b.int : null });
  });
}

// configuration-independent part of causes.ts (rules fixed before any result was seen): a space the plan cut cannot show
// (floor above the cut or > 0.5 m below the storey, overlapping other spaces by > 20 %, under 0.5 m2) is an incompatible
// reference; one with < 70 % of its boundary within 0.35 m of a drawn line has no drawn evidence
type P = [number, number];
const lineSegs = (txt: string): [P, P][] => { const L = txt.split(/\r?\n/), out: [P, P][] = [];
  for (let i = 0; i + 1 < L.length; i += 2) { if (L[i].trim() !== '0' || L[i + 1].trim() !== 'LINE') continue; const v: Record<string, number> = {};
    for (let k = i + 2; k + 1 < L.length && L[k].trim() !== '0'; k += 2) v[L[k].trim()] = Number(L[k + 1]);
    out.push([[v['10'] / 1000, v['20'] / 1000], [v['11'] / 1000, v['21'] / 1000]]); } return out; };
const segDist = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const segGrid = (segs: [P, P][], cell = 1) => { const g = new Map<string, number[]>();
  segs.forEach(([a, b], i) => { for (let x = Math.floor(Math.min(a[0], b[0]) / cell) - 1; x <= Math.floor(Math.max(a[0], b[0]) / cell) + 1; x++) for (let y = Math.floor(Math.min(a[1], b[1]) / cell) - 1; y <= Math.floor(Math.max(a[1], b[1]) / cell) + 1; y++) { const k = x + ':' + y; (g.get(k) || g.set(k, []).get(k)!).push(i); } });
  return (p: P, tol: number) => { for (const i of g.get(Math.floor(p[0] / cell) + ':' + Math.floor(p[1] / cell)) || []) if (segDist(p, segs[i][0], segs[i][1]) <= tol) return true; return false; }; };
const drawnShare = (rings: P[][], near: (p: P, t: number) => boolean) => { let n = 0, hit = 0;
  for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], L = G.dist(a, b), k = Math.max(1, Math.ceil(L / 0.1));
    for (let j = 0; j < k; j++) { const t = (j + 0.5) / k; n++; if (near([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], 0.35)) hit++; } } return n ? hit / n : 1; };
const pre: (string | null)[] = [];
for (const m of man) {
  const near = segGrid(lineSegs(fs.readFileSync(`${plans}/${m.file}`, 'latin1'))); const fl = raw.floors.find((f: any) => f.key === m.floorKey)!, cutZ = fl.elevation! + 1.0;
  const rs = rooms.filter((r) => r.floorKey === m.floorKey), polys = rs.map((r) => G.mpFromRings([r.ring, ...r.holes]));
  rs.forEach((r, i) => { const ov = rs.reduce((s, _, k) => (k === i ? s : s + G.mpArea(G.mpIntersect(polys[i], polys[k]))), 0);
    pre[r.i] = r.z0 != null && (r.z0 > cutZ || r.z0 < fl.elevation! - 0.5) ? 'incompatible: not cut by the plan' : ov > 0.2 * r.area ? 'incompatible: overlaps other spaces' : r.area < 0.5 ? 'incompatible: under 0.5 m2'
      : drawnShare([r.ring, ...r.holes], near) < 0.7 ? 'evidence: boundary not drawn' : null; });
}
// horizontal adjacency: two footprints on one storey with parallel edges facing each other within 0.6 m over >= 0.5 m
const edges = (r: R) => [r.ring, ...r.holes].flatMap((g: any) => g.map((p: any, i: number) => [p, g[(i + 1) % g.length]]));
const facing = (a: R, b: R) => {
  let L = 0;
  for (const [p, q] of edges(a)) { const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy); if (len < 0.2) continue; const ux = dx / len, uy = dy / len;
    for (const [s, t] of edges(b)) { const ex = t[0] - s[0], ey = t[1] - s[1], l2 = Math.hypot(ex, ey); if (l2 < 0.2) continue;
      if (Math.abs(ux * ey - uy * ex) / l2 > 0.05) continue;                               // parallel
      const off = Math.abs((s[0] - p[0]) * uy - (s[1] - p[1]) * ux); if (off > 0.6) continue; // within a wall thickness
      const t0 = (s[0] - p[0]) * ux + (s[1] - p[1]) * uy, t1 = (t[0] - p[0]) * ux + (t[1] - p[1]) * uy;
      L += Math.max(0, Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))); } }
  return L;
};
// drawn share of the boundary two spaces share: sampled every 0.1 m along the facing part of a's edges, a line of the
// plan within the gap (+ 0.08 m) of the sample. A merge across a boundary the drawing does not show is missing
// architectural information, not an engine error (added 2026-12-31; the whole-perimeter test hid it)
const nearOf = new Map<string, (p: P, t: number) => boolean>(); for (const m of man) nearOf.set(m.floorKey, segGrid(lineSegs(fs.readFileSync(`${plans}/${m.file}`, 'latin1'))));
const facingDrawn = (a: R, b: R) => { const near = nearOf.get(a.floorKey); if (!near) return null; let n = 0, hit = 0;
  for (const [p, q] of edges(a)) { const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy); if (len < 0.2) continue; const ux = dx / len, uy = dy / len;
    for (const [s, t] of edges(b)) { const ex = t[0] - s[0], ey = t[1] - s[1], l2 = Math.hypot(ex, ey); if (l2 < 0.2) continue;
      if (Math.abs(ux * ey - uy * ex) / l2 > 0.05) continue; const off = Math.abs((s[0] - p[0]) * uy - (s[1] - p[1]) * ux); if (off > 0.6) continue;
      const t0 = (s[0] - p[0]) * ux + (s[1] - p[1]) * uy, t1 = (t[0] - p[0]) * ux + (t[1] - p[1]) * uy, lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(len, Math.max(t0, t1));
      for (let u = lo + 0.05; u < hi; u += 0.1) { n++; if (near([p[0] + ux * u, p[1] + uy * u], off + 0.08)) hit++; } } }
  return n ? Math.round((hit / n) * 100) / 100 : null; };
// the longest stretch of a space's own boundary the drawing does not show (sampled every 0.1 m along its ring: no plan
// line within 0.15 m; doorways are under 2 m, windows carry glazing lines). A long undrawn edge (a slab opening over a
// stair with no stair or "open to below" drawn) lets the model room extend over it: missing architectural information
// (added 2026-12-31)
const undrawnRun = (a: R) => { const near = nearOf.get(a.floorKey); if (!near) return null; let best = 0;
  for (const g of [a.ring, ...a.holes] as P[][]) { const flags: boolean[] = [];
    for (let i = 0; i < g.length; i++) { const p = g[i], q = g[(i + 1) % g.length], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
      for (let u = 0.05; u < len; u += 0.1) flags.push(near([p[0] + (dx / len) * u, p[1] + (dy / len) * u], 0.15)); }
    const n = flags.length; if (!n) continue; const s0 = flags.indexOf(true); if (s0 < 0) { best = Math.max(best, n * 0.1); continue; }
    let run = 0; for (let k = 1; k <= n; k++) { if (!flags[(s0 + k) % n]) { run++; best = Math.max(best, run * 0.1); } else run = 0; } }
  return Math.round(best * 100) / 100; };
const hAdj: [number, number, number, number | null][] = []; const faced = new Array(rooms.length).fill(0);
for (const fk of planFloors) { const rs = rooms.filter((r) => r.floorKey === fk);
  for (let x = 0; x < rs.length; x++) for (let y = x + 1; y < rs.length; y++) { const L = facing(rs[x], rs[y]), L2 = facing(rs[y], rs[x]); faced[rs[x].i] += L; faced[rs[y].i] += L2; if (L >= 0.5) hAdj.push([rs[x].i, rs[y].i, Math.round(L * 100) / 100, facingDrawn(rs[x], rs[y])]); } }
// second, geometric reference for the external wall length: the part of the outline that faces no other space
const extGeo = rooms.map((r) => Math.max(0, r.perimeter + r.holes.reduce((q: number, h: any) => q + perim(h), 0) - faced[r.i]));
// vertical overlap by sampling on a 0.25 m grid: area of each footprint covered by spaces of the storey directly above / below
const box = (r: R) => { const xs = r.ring.map((p: any) => p[0]), ys = r.ring.map((p: any) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const STEP = 0.25;
// a point within WALL_TOL of a space on the other storey is over or under that storey's walls (spaces are measured to
// wall faces, and walls above and below are not always in line): covered for exposure, not attributed as a vertical pair.
// Added 2026-12-31 (stage 2 methodology): the thin strips it removes were exposures of 1-3 m2 the model never makes.
const WALL_TOL = 0.35;
const nearRing = (p: P, o: R) => [o.ring, ...o.holes].some((g: any) => g.some((q: any, k: number) => segDist(p, q, g[(k + 1) % g.length]) <= WALL_TOL));
const cover = (r: R, others: R[]) => { const b = box(r), per = new Map<number, number>(); let tot = 0, near = 0, n = 0;
  const cand = others.filter((o) => { const c = box(o); return c[0] < b[2] + WALL_TOL && c[2] > b[0] - WALL_TOL && c[1] < b[3] + WALL_TOL && c[3] > b[1] - WALL_TOL; });
  for (let x = b[0] + STEP / 2; x < b[2]; x += STEP) for (let y = b[1] + STEP / 2; y < b[3]; y += STEP) { if (!G.pointInRings([x, y], [r.ring, ...r.holes])) continue; n++;
    const o = cand.find((o) => G.pointInRings([x, y], [o.ring, ...o.holes])); if (o) { tot++; per.set(o.i, (per.get(o.i) || 0) + 1); } else if (cand.some((o) => nearRing([x, y], o))) near++; }
  const k = n ? r.area / n : 0; return { covered: (tot + near) * k, coveredStrict: tot * k, pairs: [...per].map(([j, c]) => [j, Math.round(c * k * 100) / 100]) };
};
const idx = (fk: string) => allFloors.findIndex((f: any) => f.key === fk);
const vert = rooms.map((r) => {
  const i = idx(r.floorKey), up = allFloors[i + 1]?.key, dn = allFloors[i - 1]?.key;
  // IFC roof zones (named Roof) are not rooms: they do not cover the space below (convention set after the first run
  // showed a 1564 m2 roof zone over the Clinic's upper floor; stated in the report). Voids (Open to below) are volumes:
  // the upper part of the space below, which they cover; their own roof exposure is counted on them (refined 2026-12-31:
  // the baseline excluded them too, which counted the roof of a double-height space twice)
  const room = (o: R) => !/^\s*roof\s*$/i.test(o.name);
  const above = rooms.filter((o) => o.floorKey === up && room(o)), below = rooms.filter((o) => o.floorKey === dn && room(o));
  const a = cover(r, above), b = cover(r, below);
  return { i: r.i, abovePlanned: planFloors.includes(up), belowPlanned: planFloors.includes(dn), aboveCovered: a.covered, abovePairs: a.pairs, belowCovered: b.covered, belowPairs: b.pairs,
    roofExposed: Math.max(0, r.area - a.covered), floorExposed: Math.max(0, r.area - b.covered) };
});
// an IFC opening is visible in the supplied drawing only if the plan cut drew its own body near it (windows: glazing or
// curtain-wall layers; doors: the door layer): openings above or below the cut plane exist only in the reference
const layered = (txt: string) => { const L = txt.split(/\r?\n/), out: { a: P; b: P; layer: string }[] = [];
  for (let i = 0; i + 1 < L.length; i += 2) { if (L[i].trim() !== '0' || L[i + 1].trim() !== 'LINE') continue; const v: Record<string, string> = {};
    for (let k = i + 2; k + 1 < L.length && L[k].trim() !== '0'; k += 2) v[L[k].trim()] = L[k + 1].trim();
    out.push({ a: [Number(v['10']) / 1000, Number(v['20']) / 1000], b: [Number(v['11']) / 1000, Number(v['21']) / 1000], layer: v['8'] }); } return out; };
const drawnOpen = new Map<string, { a: P; b: P; layer: string }[]>();
for (const m of man) drawnOpen.set(m.floorKey, layered(fs.readFileSync(`${plans}/${m.file}`, 'latin1')).filter((x) => /^A-(GLAZ|GLAZ-CWMG|DOOR)$/.test(x.layer)));
const visible = (o: any) => { const segs = drawnOpen.get(o.floorKey) || [], r = Math.max(0.3, (o.width || 0) / 2);
  const want = o.type === 'window' ? /^A-GLAZ/ : /^A-DOOR$/; return segs.some((x) => want.test(x.layer) && segDist(o.at, x.a, x.b) <= r); };
// curtain walls are glazing too (IfcCurtainWall, with its plates and members aggregated under it); the IfcWindow-only
// reference left them out. Plan extent along the wall's principal axis and height from the meshed geometry; storey from
// spatial containment. Added 2026-12-31 (stage 2 methodology), reported as kind 'curtain wall'.
const cw: any[] = []; {
  const parent = new Map<number, number>(); const cwIds = new Set(ids(A.IFCCURTAINWALL));
  for (const id of ids(A.IFCRELAGGREGATES)) { const r = api.GetLine(model, id); const p = val(r.RelatingObject); if (cwIds.has(p)) for (const c of r.RelatedObjects) parent.set(val(c), p); }
  const storey = new Map<number, number>();
  for (const id of ids(A.IFCRELCONTAINEDINSPATIALSTRUCTURE)) { const r = api.GetLine(model, id); for (const e of r.RelatedElements) storey.set(val(e), val(r.RelatingStructure)); }
  const pts = new Map<number, number[][]>();
  api.StreamAllMeshesWithTypes(model, [A.IFCCURTAINWALL, A.IFCPLATE, A.IFCMEMBER], (m: any) => { const owner = cwIds.has(m.expressID) ? m.expressID : parent.get(m.expressID); if (owner == null) return;
    const L = pts.get(owner) || []; pts.set(owner, L);
    for (let i = 0; i < m.geometries.size(); i++) { const pg = m.geometries.get(i), geom = api.GetGeometry(model, pg.geometryExpressID); const v = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize()), T = pg.flatTransformation;
      for (let q = 0; q + 5 < v.length; q += 6) { const x = v[q], y = v[q + 1], z = v[q + 2]; L.push([T[0] * x + T[4] * y + T[8] * z + T[12], -(T[2] * x + T[6] * y + T[10] * z + T[14]), T[1] * x + T[5] * y + T[9] * z + T[13]]); } geom.delete?.(); } });
  for (const [id, P] of pts) { if (P.length < 4) continue; const sid = storey.get(id); if (sid == null) continue; const floorKey = `${path.basename(file)}#${sid}`;
    const mx = P.reduce((t, p) => t + p[0], 0) / P.length, my = P.reduce((t, p) => t + p[1], 0) / P.length; let sxx = 0, syy = 0, sxy = 0;
    for (const p of P) { sxx += (p[0] - mx) ** 2; syy += (p[1] - my) ** 2; sxy += (p[0] - mx) * (p[1] - my); }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), d = [Math.cos(th), Math.sin(th)]; const u = P.map((p) => (p[0] - mx) * d[0] + (p[1] - my) * d[1]);
    const u0 = Math.min(...u), u1 = Math.max(...u), z0 = Math.min(...P.map((p) => p[2])), z1 = Math.max(...P.map((p) => p[2])), um = (u0 + u1) / 2;
    cw.push({ floorKey, type: 'window', kind: 'curtain wall', at: [mx + d[0] * um, my + d[1] * um], dir: d, width: u1 - u0, height: z1 - z0, sill: null }); }
}
// exterior: a probe 0.6 m to either side (perpendicular to the opening when its direction is known, else the four axis
// directions) falls outside every space of the storey, 'open to below' voids included. Interior glazing (onto an atrium,
// a glazed enclosure inside one space) is a glazed partition, not envelope glazing.
const pip = (p: P, g: P[]) => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) { const a = g[i], b = g[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const exterior = (o: any) => { const rs = rooms.filter((r) => r.floorKey === o.floorKey); const d = o.dir ? [[-o.dir[1], o.dir[0]], [o.dir[1], -o.dir[0]]] : [[0, 1], [0, -1], [1, 0], [-1, 0]];
  return d.some((v) => { const p: P = [o.at[0] + v[0] * 0.6, o.at[1] + v[1] * 0.6]; return !rs.some((r) => pip(p, r.ring) && !r.holes.some((h: P[]) => pip(p, h))); }); };
const openings = [...raw.openings, ...cw].filter((o: any) => planFloors.includes(o.floorKey)).map((o: any) => ({ floorKey: o.floorKey, type: o.type, kind: o.kind, at: o.at, dir: o.dir, width: o.width, height: o.height, sill: o.sill, visible: visible(o), exterior: exterior(o) }));
fs.writeFileSync(outFile, JSON.stringify({ prefix, model: path.basename(file), floors: allFloors.map((f: any) => ({ key: f.key, name: f.name, elevation: f.elevation, planned: planFloors.includes(f.key) })), rooms: rooms.map((r) => ({ ...r, pre: pre[r.i], extGeo: extGeo[r.i], undrawnRun: planFloors.includes(r.floorKey) ? undrawnRun(r) : null })), hAdj, vert, openings,
  boundaries: { total: n, skipped } }));
console.log(`${prefix}: ${rooms.length} spaces (${rooms.filter((r) => r.ext != null).length} with readable wall boundaries), ${hAdj.length} horizontal adjacencies, ${vert.reduce((s, v) => s + v.abovePairs.length, 0)} vertical pairs, ${openings.length} openings (${openings.filter((o: any) => o.type === 'window').length} windows; visible in the drawing: ${openings.filter((o: any) => o.type === 'window' && o.visible).length} windows, ${openings.filter((o: any) => o.type !== 'window' && o.visible).length} doors)`);
