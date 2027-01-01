// IFC reader (web-ifc, MPL-2.0, runs in the browser as WebAssembly): IfcSpace meshes → plan footprint (union of the
// downward faces at the lowest level) and a planar top; volume checked against the mesh volume. IfcWindow / IfcDoor →
// position, wall direction, OverallWidth/OverallHeight. True north from the model context. Storeys from IfcBuildingStorey.
import type { P2, P3, RawImport, RawRoom, RawOpening, RawFloor, Top } from './types';
import * as G from './geom';
import { parseLabel } from './classify';
import { dropZones } from './zonespaces';
// loops, not Math.min(...list): large meshes exceed the engine's argument limit (stack overflow)
const lo = (a: number[]) => { let m = Infinity; for (const x of a) if (x < m) m = x; return m; };
const hi = (a: number[]) => { let m = -Infinity; for (const x of a) if (x > m) m = x; return m; };

// web-ifc type codes (stable IFC schema hashes, as exported by web-ifc)
export interface IfcLib { IfcAPI: any; IFCSPACE: number; IFCWINDOW: number; IFCDOOR: number; IFCBUILDINGSTOREY: number; IFCSIUNIT: number; IFCCONVERSIONBASEDUNIT: number; IFCGEOMETRICREPRESENTATIONCONTEXT: number; IFCWALL: number; IFCWALLSTANDARDCASE: number; IFCCURTAINWALL: number; IFCRELAGGREGATES?: number; IFCRELCONTAINEDINSPATIALSTRUCTURE?: number }

interface Mesh { id: number; tris: [P3, P3, P3][] }
function meshes(api: any, model: number, types: number[]): Mesh[] {
  const out = new Map<number, Mesh>();
  api.StreamAllMeshesWithTypes(model, types, (m: any) => {
    const id = m.expressID;
    if (!out.has(id)) out.set(id, { id, tris: [] });
    const tris = out.get(id)!.tris;
    const n = m.geometries.size();
    for (let i = 0; i < n; i++) {
      const pg = m.geometries.get(i);
      const geom = api.GetGeometry(model, pg.geometryExpressID);
      const v = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
      const ix = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
      const T = pg.flatTransformation;
      const P = (k: number): P3 => {
        const x = v[k * 6], y = v[k * 6 + 1], z = v[k * 6 + 2];
        const wx = T[0] * x + T[4] * y + T[8] * z + T[12], wy = T[1] * x + T[5] * y + T[9] * z + T[13], wz = T[2] * x + T[6] * y + T[10] * z + T[14];
        return [wx, -wz, wy];           // web-ifc is Y-up; back to IFC Z-up (x east, y north, z up)
      };
      for (let t = 0; t + 2 < ix.length; t += 3) tris.push([P(ix[t]), P(ix[t + 1]), P(ix[t + 2])]);
      geom.delete?.();
    }
  });
  return [...out.values()];
}
const triN = (t: [P3, P3, P3]): P3 => {
  const u = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]], w = [t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]];
  const n: P3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const l = Math.hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l];
};
const meshVolume = (tris: [P3, P3, P3][]) => Math.abs(tris.reduce((s, [a, b, c]) => s + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0));
// world z of an IfcLocalPlacement (metres): the placement chain composed with each Axis2Placement3D's rotation
function placementZ(api: any, model: number, k: number) {
  const memo = new Map<number, number[] | null>();
  const pt = (id: any, d: number[]) => { if (id == null) return d; const l = api.GetLine(model, val(id)); const c = (l?.Coordinates || l?.DirectionRatios || []).map(val); return [c[0] ?? d[0], c[1] ?? d[1], c[2] ?? d[2]]; };
  const unit = (v: number[]) => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mat = (id: number, depth = 0): number[] | null => {   // 3x4 row-major [R | t]
    if (memo.has(id)) return memo.get(id)!;
    let out: number[] | null = null;
    try {
      const lp = api.GetLine(model, id); const ap = lp?.RelativePlacement != null ? api.GetLine(model, val(lp.RelativePlacement)) : null;
      if (ap) {
        const t = pt(ap.Location, [0, 0, 0]).map((x) => x * k), z = unit(pt(ap.Axis, [0, 0, 1]));
        let x = pt(ap.RefDirection, [1, 0, 0]); const d = x[0] * z[0] + x[1] * z[1] + x[2] * z[2]; x = unit([x[0] - d * z[0], x[1] - d * z[1], x[2] - d * z[2]]);
        const y = cross(z, x);
        const M = [x[0], y[0], z[0], t[0], x[1], y[1], z[1], t[1], x[2], y[2], z[2], t[2]];
        const P = lp.PlacementRelTo != null && depth < 32 ? mat(val(lp.PlacementRelTo), depth + 1) : null;
        out = P ? [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => P[r * 4] * M[c] + P[r * 4 + 1] * M[4 + c] + P[r * 4 + 2] * M[8 + c] + (c === 3 ? P[r * 4 + 3] : 0))) : M;
      }
    } catch { out = null; }
    memo.set(id, out); return out;
  };
  return (id: any): number | null => { if (id == null) return null; const M = mat(Number(id)); return M ? M[11] : null; };
}
const val = (x: any) => (x && typeof x === 'object' && 'value' in x ? x.value : x);

export function readIfc(W: IfcLib, api: any, data: Uint8Array, file: string): RawImport {
  const model = api.OpenModel(data, { COORDINATE_TO_ORIGIN: false });
  if (model < 0) throw new Error(`${file}: the IFC file could not be opened.`);
  const findings: RawImport['findings'] = [];
  try {
    const ids = (t: number) => { const v = api.GetLineIDsWithType(model, t); const o: number[] = []; for (let i = 0; i < v.size(); i++) o.push(v.get(i)); return o; };
    // length unit for attribute values (geometry from web-ifc is already in metres)
    // the project's length unit is the one IfcProject.UnitsInContext assigns; files may declare other length units too
    // (Revit writes millimetres for the project and an extra metre unit), so never take "the last one found"
    const lengthFactor = (u: any): number | null => {
      if (!u || val(u.UnitType) !== 'LENGTHUNIT') return null;
      if (u.Prefix !== undefined || u.Name?.value === 'METRE' || val(u.Name) === 'METRE') { const p = val(u.Prefix); return p === 'MILLI' ? 0.001 : p === 'CENTI' ? 0.01 : p === 'DECI' ? 0.1 : p === 'KILO' ? 1000 : 1; }
      const n = String(val(u.Name)).toUpperCase(); return n.includes('FOOT') || n.includes('FEET') ? 0.3048 : n.includes('INCH') ? 0.0254 : null;
    };
    let k: number | null = null;
    for (const pid of ids(W.IFCPROJECT)) {
      const pr = api.GetLine(model, pid); const ua = pr.UnitsInContext && api.GetLine(model, val(pr.UnitsInContext));
      for (const ref of ua?.Units || []) { const f = lengthFactor(api.GetLine(model, val(ref))); if (f) { k = f; break; } }
      if (k) break;
    }
    if (k == null) { // no assignment: fall back to the only declared length unit, else metres, and say so
      const all = [...ids(W.IFCSIUNIT), ...ids(W.IFCCONVERSIONBASEDUNIT)].map((id) => lengthFactor(api.GetLine(model, id))).filter((x): x is number => x != null);
      k = new Set(all).size === 1 ? all[0] : 1;
      findings.push({ severity: 'warning', code: 'ifc-unit', message: `${file}: no project length unit assigned; ${k === 1 ? 'metres' : k + ' m per unit'} assumed for door/window sizes and storey levels.`, source: { file, entity: 'IfcProject' } });
    }
    // true north
    let north: RawImport['north'];
    for (const id of ids(W.IFCGEOMETRICREPRESENTATIONCONTEXT)) {
      const c = api.GetLine(model, id);
      if (!c.TrueNorth) continue;
      const d = api.GetLine(model, val(c.TrueNorth));
      const r = (d.DirectionRatios || []).map(val);
      if (r.length >= 2 && (r[0] || r[1])) { north = { deg: G.round(G.norm360((Math.atan2(r[0], r[1]) * 180) / Math.PI), 6) % 360, ref: { file, entity: '#' + id, note: 'IfcGeometricRepresentationContext.TrueNorth' } }; break; }
    }
    // storeys
    // A storey's level is taken from its placement (site -> building -> storey), the same frame as the geometry; the
    // Elevation attribute is informative and is often measured from another datum (building vs sea level) or missing.
    const placeZ = placementZ(api, model, k);
    const floors: RawFloor[] = ids(W.IFCBUILDINGSTOREY).map((id) => {
      const s = api.GetLine(model, id), attr = val(s.Elevation) != null ? val(s.Elevation) * k : null, pz = placeZ(val(s.ObjectPlacement));
      const name = String(val(s.Name) || val(s.LongName) || 'Storey ' + id);
      if (pz != null && attr != null && Math.abs(pz - attr) > 0.05) findings.push({ severity: 'info', code: 'ifc-storey-datum', message: `${file}: storey ${name} placed at ${pz.toFixed(3)} m while its Elevation attribute says ${attr.toFixed(3)} m (another datum); the placement is used, as the geometry is in that frame.`, source: { file, entity: '#' + id } });
      return { key: `${file}#${id}`, name, elevation: pz ?? attr ?? 0, src: { elevation: `${file}: IfcBuildingStorey #${id} ${pz != null ? 'placement' : 'Elevation'}` }, file };
    });
    floors.sort((a, b) => a.elevation! - b.elevation!);
    floors.forEach((f, i) => { f.order = i; if (i + 1 < floors.length) { f.floorToFloor = floors[i + 1].elevation! - f.elevation!; f.src.floorToFloor = `${file}: storey elevations`; } });
    // spaces
    const rooms: RawRoom[] = [];
    // the model's own spatial structure: space -> storey through aggregation / containment (spaces may sit under zones or other spaces)
    const parent = new Map<number, number>();
    for (const id of W.IFCRELAGGREGATES ? ids(W.IFCRELAGGREGATES) : []) { const r = api.GetLine(model, id); const p = val(r.RelatingObject); for (const c of r.RelatedObjects || []) parent.set(val(c), p); }
    for (const id of W.IFCRELCONTAINEDINSPATIALSTRUCTURE ? ids(W.IFCRELCONTAINEDINSPATIALSTRUCTURE) : []) { const r = api.GetLine(model, id); const p = val(r.RelatingStructure); for (const c of r.RelatedElements || []) if (!parent.has(val(c))) parent.set(val(c), p); }
    const floorById = new Map(floors.map((f) => [Number(f.key.slice(f.key.lastIndexOf('#') + 1)), f]));
    const storeyOf = (id: number) => { for (let x = parent.get(id), n = 0; x != null && n < 16; x = parent.get(x), n++) { const f = floorById.get(x); if (f) return f; } return undefined; };
    let byHeight = 0; const lowTop: string[] = [];
    const spaceMeshes = meshes(api, model, [W.IFCSPACE]);
    if (!spaceMeshes.length) findings.push({ severity: 'error', code: 'ifc-nospaces', message: `${file}: this IFC has no rooms (no IfcSpace geometry). In Revit: File → Export → IFC, IFC4 Reference View or IFC2x3 Coordination View 2.0, Space boundaries 1st Level, with rooms exported (from a 3D view: tick Export rooms in 3D views). ArchiCAD: export zones.`, source: { file, entity: '-' } });
    for (const m of spaceMeshes) {
      const line = api.GetLine(model, m.id);
      const ref = { file, entity: String(val(line.GlobalId) || '#' + m.id), note: '#' + m.id };
      if (!m.tris.length) continue;
      const z0 = lo(m.tris.flat().map((p) => p[2]));
      const bottom = m.tris.filter((t) => triN(t)[2] < -0.99 && t.every((p) => Math.abs(p[2] - z0) < 0.005));
      if (!bottom.length) { findings.push({ severity: 'error', code: 'ifc-nofloor', message: `Space ${ref.entity}: no horizontal floor face.`, source: ref }); continue; }
      const fp = G.mpRings(G.mpUnion(bottom.map((t) => G.mpFromRings([G.cleanRing(t.map((p) => [p[0], p[1]] as P2), 1e-6)]))))
        .map((rs) => rs.map((r) => G.cleanRing(r, 1e-3, G.signedArea(r) > 0))).sort((a, b) => G.ringsArea(b) - G.ringsArea(a));
      if (fp.length > 1) findings.push({ severity: 'warning', code: 'ifc-multipart', message: `Space ${ref.entity}: floor in ${fp.length} parts; the largest is used.`, source: ref });
      const rings = fp[0];
      const up = m.tris.filter((t) => triN(t)[2] > 0.05);
      let top: Top | undefined, hint: string | undefined;
      if (up.length) {
        const tp = up.flat(), zs = tp.map((p) => p[2]);
        if (hi(zs) - lo(zs) < 0.002) top = { kind: 'flat', z: hi(zs) };
        else { const pl = G.fitPlane(tp); top = { kind: 'plane', a: pl.a, b: pl.b, c: pl.c }; if (pl.maxRes > 0.02) hint = `Space ${ref.entity}: the top is not one plane (up to ${pl.maxRes.toFixed(2)} m off); approximated by a single plane.`; }
      }
      // a space modelled as a thin slab (an area placeholder, e.g. 0.15 m) gives no room height: the storey gives it
      if (top && G.topZ(top, G.ringsCentroid(rings)) - z0 < 1.5) { lowTop.push(`${String(val(line.LongName) || val(line.Name) || ref.entity)} (${(G.topZ(top, G.ringsCentroid(rings)) - z0).toFixed(2)} m)`); top = undefined; }
      if (top) {
        const area = G.ringsArea(rings), ctr = G.ringsCentroid(rings);
        const prism = area * (G.topZ(top, ctr) - z0), mv = meshVolume(m.tris);
        if (mv > 0 && Math.abs(prism - mv) / mv > 0.01) hint = (hint ? hint + ' ' : '') + `Space ${ref.entity}: model volume ${mv.toFixed(2)} m³ vs analytical ${prism.toFixed(2)} m³ (${(((prism - mv) / mv) * 100).toFixed(1)} %).`;
      }
      const fl = storeyOf(m.id) || (byHeight++, [...floors].reverse().find((f) => f.elevation! <= z0 + 0.1) || floors[0]);
      if (!fl) continue;
      const L = parseLabel([String(val(line.Name) || ''), String(val(line.LongName) || '')]);
      rooms.push({ ref, floorKey: fl.key, ring: rings[0], holes: rings.slice(1), number: L.number || String(val(line.Name) || '') || undefined, name: String(val(line.LongName) || '') || L.name, z0, top, hint });
    }
    if (lowTop.length) findings.push({ severity: 'warning', code: 'ifc-thin-space', message: `${file}: ${lowTop.length} space${lowTop.length > 1 ? 's are' : ' is'} modelled less than 1.5 m tall (${lowTop.slice(0, 4).join(', ')}${lowTop.length > 4 ? ', …' : ''}); their height is taken from the storey, not from the space.`, source: { file, entity: 'IfcSpace' } });
    // storeys without any room (other buildings' levels, roof levels) are left out: a level 0.15 m above a storey is not
    // its floor above, and an empty storey adds nothing to the thermal model
    if (rooms.length) {
      const used = new Set(rooms.map((r) => r.floorKey)), empty = floors.filter((f) => !used.has(f.key));
      if (empty.length) {
        for (const e of empty) floors.splice(floors.indexOf(e), 1);
        floors.forEach((f, i) => { f.order = i; if (i + 1 < floors.length) { f.floorToFloor = floors[i + 1].elevation! - f.elevation!; f.src.floorToFloor = `${file}: storey elevations`; } else { delete f.floorToFloor; delete f.src.floorToFloor; } });
        findings.push({ severity: 'info', code: 'ifc-empty-storeys', message: `${file}: ${empty.length} storey${empty.length > 1 ? 's' : ''} without rooms left out (${empty.slice(0, 5).map((e) => e.name).join(', ')}${empty.length > 5 ? ', …' : ''}); floor-to-floor heights are taken between the storeys that hold rooms.`, source: { file, entity: 'IfcBuildingStorey' } });
      }
    }
    if (byHeight) findings.push({ severity: 'info', code: 'ifc-space-storey', message: `${file}: ${byHeight} space(s) are not linked to a storey in the model; each was given the storey at or below its floor level.`, source: { file, entity: 'IfcSpace' } });
    // top storey floor-to-floor from its spaces
    const last = floors[floors.length - 1];
    if (last && last.floorToFloor === undefined) {
      const t = rooms.filter((r) => r.floorKey === last.key && r.top?.kind === 'flat').map((r) => (r.top as { z: number }).z);
      if (t.length) { last.floorToFloor = hi(t) - last.elevation!; last.src.floorToFloor = `${file}: highest space top`; }
    }
    // openings
    const openings: RawOpening[] = [];
    for (const [type, code] of [['window', W.IFCWINDOW], ['door', W.IFCDOOR]] as const) {
      for (const m of meshes(api, model, [code])) {
        if (!m.tris.length) continue;
        const line = api.GetLine(model, m.id);
        const pts = m.tris.flat();
        const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        // principal horizontal direction of the element = wall direction
        let sxx = 0, syy = 0, sxy = 0;
        for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
        const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), dir: P2 = [Math.cos(ang), Math.sin(ang)];
        const ts = pts.map((p) => (p[0] - cx) * dir[0] + (p[1] - cy) * dir[1]), zs = pts.map((p) => p[2]);
        const ow = val(line.OverallWidth), oh = val(line.OverallHeight);
        const zmin = lo(zs);
        const fl = [...floors].reverse().find((f) => f.elevation! <= zmin + 0.1) || floors[0];
        if (!fl) continue;
        const mid = (hi(ts) + lo(ts)) / 2;
        openings.push({ ref: { file, entity: String(val(line.GlobalId) || '#' + m.id), note: String(val(line.Name) || '') }, floorKey: fl.key, type, at: [cx + dir[0] * mid, cy + dir[1] * mid], dir,
          width: ow ? ow * k : hi(ts) - lo(ts), height: oh ? oh * k : hi(zs) - zmin, sill: zmin - fl.elevation! });
      }
    }
    // original model linework: plan outlines of walls (top faces' boundary edges) per storey
    const wallM = meshes(api, model, [W.IFCWALL, W.IFCWALLSTANDARDCASE, W.IFCCURTAINWALL]);
    const drawing = floors.map((f, i) => {
      const z1 = floors[i + 1]?.elevation ?? Infinity;
      const segs: { a: P2; b: P2; ref: string; layer: string }[] = [];
      for (const m of wallM) {
        const zmin = lo(m.tris.flat().map((p) => p[2]));
        if (zmin < f.elevation! - 0.3 || zmin >= z1 - 0.3) continue;
        const zt = hi(m.tris.flat().map((p) => p[2]));
        const cnt = new Map<string, [P2, P2, number]>();
        for (const t of m.tris) {
          if (triN(t)[2] < 0.99 || t.some((p) => Math.abs(p[2] - zt) > 0.01)) continue;
          for (let e = 0; e < 3; e++) {
            const a: P2 = [t[e][0], t[e][1]], b: P2 = [t[(e + 1) % 3][0], t[(e + 1) % 3][1]];
            const key = [a, b].map((p) => p.map((x) => x.toFixed(4)).join(',')).sort().join('|');
            const c = cnt.get(key); cnt.set(key, c ? [c[0], c[1], c[2] + 1] : [a, b, 1]);
          }
        }
        for (const [, [a, b, c]] of cnt) if (c === 1) segs.push({ a, b, ref: '#' + m.id, layer: 'IfcWall' });
      }
      return { floorKey: f.key, file, segs, texts: [] };
    });
    const zones = dropZones(rooms, (k) => floors.find((f) => f.key === k)?.name || k); findings.push(...zones.findings);
    return { floors, rooms: zones.rooms, openings, north, levelMarks: [], findings, drawing, sources: [{ file, kind: 'IFC', role: 'model', bytes: data.length }] };
  } finally {
    api.CloseModel(model);
  }
}
