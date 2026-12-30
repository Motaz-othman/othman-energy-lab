// Unseen-validation input from a public IFC: a 2D plan cut per storey (walls, columns, curtain walls, doors, windows cut at
// storey elevation + 1.0 m) plus the room number and name texts only. Room outlines are NOT written; they are the answer key.
// Usage: vite-node tools/bm-validate/ifc-plan.ts model.ifc gt.json outDir prefix
import fs from 'node:fs'; import * as W from 'web-ifc'; import * as G from '../../src/lib/bm/geom';
import { line, text } from '../../tests/bm/dxf-writer';
type P3 = [number, number, number]; type P = [number, number];
const [inp, gtf, outDir, prefix] = process.argv.slice(2);
const gt = JSON.parse(fs.readFileSync(gtf, 'utf8'));
const api = new (W as any).IfcAPI(); await api.Init();
const model = api.OpenModel(new Uint8Array(fs.readFileSync(inp)), { COORDINATE_TO_ORIGIN: false });
const A = W as any, LAYER: [number, string][] = [[A.IFCWALL, 'A-WALL'], [A.IFCWALLSTANDARDCASE, 'A-WALL'], [A.IFCCURTAINWALL, 'A-GLAZ-CWMG'], [A.IFCPLATE, 'A-GLAZ-CWMG'], [A.IFCMEMBER, 'A-GLAZ-CWMG'], [A.IFCCOLUMN, 'A-COLS'], [A.IFCDOOR, 'A-DOOR'], [A.IFCWINDOW, 'A-GLAZ']];
const tris: { layer: string; t: [P3, P3, P3] }[] = [];
for (const [type, layer] of LAYER) {
  if (type === undefined) continue;
  api.StreamAllMeshesWithTypes(model, [type], (m: any) => {
    for (let i = 0; i < m.geometries.size(); i++) {
      const pg = m.geometries.get(i), geom = api.GetGeometry(model, pg.geometryExpressID);
      const v = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize()), ix = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize()), T = pg.flatTransformation;
      const Pt = (k: number): P3 => { const x = v[k * 6], y = v[k * 6 + 1], z = v[k * 6 + 2]; return [T[0] * x + T[4] * y + T[8] * z + T[12], -(T[2] * x + T[6] * y + T[10] * z + T[14]), T[1] * x + T[5] * y + T[9] * z + T[13]]; };
      for (let t = 0; t + 2 < ix.length; t += 3) tris.push({ layer, t: [Pt(ix[t]), Pt(ix[t + 1]), Pt(ix[t + 2])] });
      geom.delete?.();
    }
  });
}
const mm = (p: P): P => [Math.round(p[0] * 1000), Math.round(p[1] * 1000)];
const cut = (z: number) => {
  const segs: [P, P, string][] = [];
  for (const { layer, t } of tris) {
    const pts: P[] = [];
    for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if ((a[2] - z) * (b[2] - z) < 0) { const s = (z - a[2]) / (b[2] - a[2]); pts.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])]); } }
    if (pts.length === 2 && Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) > 0.002) segs.push([mm(pts[0]), mm(pts[1]), layer]);
  }
  return segs;
};
// a label point inside the room: centroid when inside, else the middle of the longest horizontal chord through the centroid's y
const inside = (ring: P[], holes: P[][] = []): P => {
  const rs = [ring, ...holes], c = G.centroid(ring); if (G.pointInRings(c, rs)) return c;
  let best: P = ring[0], L = 0; const ys = ring.map((p) => p[1]); const y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let f = 0.1; f < 1; f += 0.1) { const y = y0 + f * (y1 - y0), xs: number[] = [];
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; if ((a[1] - y) * (b[1] - y) < 0) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
    xs.sort((p, q) => p - q); for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > L) { L = xs[k + 1] - xs[k]; best = [(xs[k] + xs[k + 1]) / 2, y]; } }
  return best;
};
const g = (c: number, v: string | number) => `${c}\n${v}\n`;
const manifest: any[] = [];
for (const f of gt.floors) {
  const rooms = gt.rooms.filter((r: any) => r.floorKey === f.key); if (!rooms.length) continue;
  const segs = cut(f.elevation + 1.0); const walls = segs.filter((s) => s[2] === 'A-WALL').length;
  let s = g(0, 'SECTION') + g(2, 'HEADER') + g(9, '$ACADVER') + g(1, 'AC1015') + g(9, '$INSUNITS') + g(70, 4) + g(0, 'ENDSEC') + g(0, 'SECTION') + g(2, 'ENTITIES');
  for (const [a, b, l] of segs) s += line(a, b, l);
  const labels = rooms.map((r: any) => { const at = inside(r.ring, r.holes); return { at, number: r.number, name: r.name }; });
  for (const L of labels) { const p = mm(L.at); if (L.number) s += text([p[0], p[1] + 150], L.number, 'A-AREA-IDEN', 200); if (L.name) s += text([p[0], p[1] - 150], L.name, 'A-AREA-IDEN', 200); }
  s += g(0, 'ENDSEC') + g(0, 'EOF');
  const file = `${prefix}-${String(f.name).replace(/[^A-Za-z0-9.]+/g, '_')} PLAN.dxf`;
  fs.writeFileSync(outDir + '/' + file, s);
  manifest.push({ file, floorKey: f.key, floor: f.name, rooms: rooms.length, segs: segs.length, walls, labels });
  console.log(file, 'rooms', rooms.length, 'segments', segs.length, 'wall segments', walls);
}
fs.writeFileSync(outDir + `/${prefix}-manifest.json`, JSON.stringify(manifest));
