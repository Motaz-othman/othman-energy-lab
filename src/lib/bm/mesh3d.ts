// Geometry for the 3D view, independent of three.js: surfaces merged into one buffer per colour group (a few draw
// calls instead of one per surface), a triangle → surface map for picking, one line buffer for the outlines and one
// buffer per opening type. Built in slices so the view can draw progressively and stay responsive on large models.
import type { Project, Space, Surface } from './types';
import { openingPolygon } from './gbxml';

export type Tri2 = (pts: [number, number][]) => number[][];
export interface Bucket { key: string; boundary: string; faint: boolean; pos: number[]; surf: number[] }
export interface MeshSet { buckets: Map<string, Bucket>; lines: number[]; openings: Map<string, number[]>; surfaces: { space: string; surface: string }[]; box: [number, number, number, number, number, number] }

// planar polygon → triangles in its own plane (Newell normal, then a 2D triangulation)
export function triangulate3(verts: number[][], tri2: Tri2): number[][] {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < verts.length; i++) { const a = verts[i], b = verts[(i + 1) % verts.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
  const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
  const ref = Math.abs(nz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let ux = ref[1] * nz - ref[2] * ny, uy = ref[2] * nx - ref[0] * nz, uz = ref[0] * ny - ref[1] * nx; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  return tri2(verts.map((p) => [p[0] * ux + p[1] * uy + p[2] * uz, p[0] * vx + p[1] * vy + p[2] * vz] as [number, number]));
}

export const isFaint = (x: Surface) => x.boundary === 'interior' || x.kind === 'floor' || x.kind === 'ceiling';

export function emptyMesh(): MeshSet { return { buckets: new Map(), lines: [], openings: new Map(), surfaces: [], box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }; }

// adds the given spaces to the mesh set; call repeatedly with slices of the space list
export function addSpaces(m: MeshSet, project: Project, spaces: Space[], tri2: Tri2) {
  const floors = new Map(project.building.floors.map((f) => [f.id, f]));
  for (const sp of spaces) {
    const fl = floors.get(sp.floorId);
    for (const x of sp.surfaces) {
      const faint = isFaint(x), key = x.boundary + (faint ? ':f' : '');
      let b = m.buckets.get(key); if (!b) m.buckets.set(key, (b = { key, boundary: x.boundary, faint, pos: [], surf: [] }));
      const idx = m.surfaces.push({ space: sp.id, surface: x.id }) - 1;
      for (const t of triangulate3(x.vertices, tri2)) { for (const k of t) b.pos.push(x.vertices[k][0], x.vertices[k][1], x.vertices[k][2]); b.surf.push(idx); }
      if (!faint) for (let i = 0; i < x.vertices.length; i++) { const a = x.vertices[i], c = x.vertices[(i + 1) % x.vertices.length]; m.lines.push(a[0], a[1], a[2], c[0], c[1], c[2]); }
      for (const v of x.vertices) { const bx = m.box; if (v[0] < bx[0]) bx[0] = v[0]; if (v[1] < bx[1]) bx[1] = v[1]; if (v[2] < bx[2]) bx[2] = v[2]; if (v[0] > bx[3]) bx[3] = v[0]; if (v[1] > bx[4]) bx[4] = v[1]; if (v[2] > bx[5]) bx[5] = v[2]; }
      if (x.kind === 'wall' && x.edge && fl) for (const o of x.openings) {
        const q = openingPolygon(x, o, fl.elevation);
        let arr = m.openings.get(o.type); if (!arr) m.openings.set(o.type, (arr = []));
        for (const t of triangulate3(q, tri2)) for (const k of t) arr.push(q[k][0], q[k][1], q[k][2]);
      }
    }
  }
}

// one call for tests and small models
export function buildMesh(project: Project, tri2: Tri2, filter?: (s: Space) => boolean): MeshSet {
  const m = emptyMesh(); addSpaces(m, project, project.building.spaces.filter((s) => !filter || filter(s)), tri2); return m;
}
