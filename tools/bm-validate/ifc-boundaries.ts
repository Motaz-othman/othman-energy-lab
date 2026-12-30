// External walls against the model's own space boundaries (IfcRelSpaceBoundary, InternalOrExternalBoundary): the author
// marks a boundary external from the wall type, independent of our geometry. Compared per space: external wall LENGTH at
// floor level (heights follow different conventions: room height vs floor-to-floor). Not for blind sets.
// Usage: vite-node tools/bm-validate/ifc-boundaries.ts model.ifc [--detail]
import fs from 'node:fs'; import path from 'node:path'; import * as W from 'web-ifc';
import { readIfc } from '../../src/lib/bm/ifc'; import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';

const [file, ...rest] = process.argv.slice(2); const detail = rest.includes('--detail');
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
if (manifest.sets.some((x: any) => x.split === 'blind' && file.includes(String(x.source).split('/').pop()!.replace(/\.ifc.*$/, '')))) { console.error('not for blind sets'); process.exit(2); }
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
// our model of the same file (rooms from IfcSpace)
const raw = readIfc(A, api, bytes, path.basename(file));
const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 } as Answers;
for (const f of raw.floors) ans.floors[f.key] ??= { ceilingHeight: 2.7 };
const p = buildProject(coordinate([raw]), ans);
let agree = 0, cmp = 0, oursT = 0, refT = 0, fp = 0, fn = 0; const rows: string[] = [];
for (const s of p.building.spaces) {
  const r = ref.get(s.source.entity); if (!r || r.skipped) continue; cmp++;
  const low = Math.min(...s.surfaces.filter((f) => f.kind === 'wall' && f.edge).map((f) => f.edge!.z0));
  const seen = new Map<string, number>();
  for (const f of s.surfaces) if (f.kind === 'wall' && f.edge && Math.abs(f.edge.z0 - low) < 1e-3 && (f.boundary === 'exterior' || f.boundary === 'ground')) seen.set(`${f.edge.ring}:${f.edge.index}:${f.edge.t0.toFixed(3)}`, f.edge.t1 - f.edge.t0);
  const ours = [...seen.values()].reduce((q, v) => q + v, 0);
  oursT += ours; refT += r.ext;
  const ok = Math.abs(ours - r.ext) <= Math.max(0.5, 0.1 * Math.max(ours, r.ext));
  if (ok) agree++; else if (ours > r.ext) fp++; else fn++;
  if (!ok) rows.push(`${s.number} ${s.name}: ours ${ours.toFixed(2)} m, model ${r.ext.toFixed(2)} m external (internal ${r.int.toFixed(2)} m)`);
}
console.log(`${path.basename(file)}: ${n} space boundaries (${skipped} without readable geometry) | spaces compared ${cmp} | external wall length agrees (±0.5 m / 10 %) ${agree}/${cmp} = ${((100 * agree) / cmp).toFixed(1)} % | ours more ${fp}, ours less ${fn} | total external length ours ${oursT.toFixed(1)} m vs model ${refT.toFixed(1)} m`);
if (detail) rows.slice(0, 25).forEach((r) => console.log('  ' + r));
