// 3D view geometry: merged buffers, picking map and a 5,000-room model (time and memory of the mesh build)
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildMesh, emptyMesh, addSpaces } from '../../src/lib/bm/mesh3d';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, rect } from './dxf-writer';
import { SIMPLE } from './fixtures';

const tri2 = (p: [number, number][]) => THREE.ShapeUtils.triangulateShape(p.map(([x, y]) => new THREE.Vector2(x, y)), []);
const project = (files: Record<string, string>) => {
  const c = coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
  const floors = Object.fromEntries(Object.keys(files).map((f, i) => [f, { elevation: i * 3.5, floorToFloor: 3.5, ceilingHeight: 2.7 }]));
  return buildProject(c, { ...emptyAnswers(), floors, below: 'ground', above: 'exterior' });
};

describe('3D geometry', () => {
  it('every surface is in exactly one buffer and every triangle picks its own surface', () => {
    const p = project({ 'Ground floor.dxf': SIMPLE }), m = buildMesh(p, tri2);
    const n = p.building.spaces.reduce((a, s) => a + s.surfaces.length, 0);
    expect(m.surfaces).toHaveLength(n);
    const tris = [...m.buckets.values()].reduce((a, b) => a + b.surf.length, 0);
    expect(tris).toBeGreaterThanOrEqual(n);
    for (const b of m.buckets.values()) {
      expect(b.pos.length).toBe(b.surf.length * 9);
      // triangle area total per surface equals the surface's gross area
      const area = new Map<number, number>();
      for (let t = 0; t < b.surf.length; t++) {
        const q = b.pos.slice(t * 9, t * 9 + 9), A = new THREE.Vector3(q[0], q[1], q[2]), B = new THREE.Vector3(q[3], q[4], q[5]), C = new THREE.Vector3(q[6], q[7], q[8]);
        area.set(b.surf[t], (area.get(b.surf[t]) || 0) + B.sub(A).cross(C.sub(A)).length() / 2);
      }
      for (const [idx, a] of area) {
        const ref = m.surfaces[idx], s = p.building.spaces.find((x) => x.id === ref.space)!.surfaces.find((x) => x.id === ref.surface)!;
        expect(a).toBeCloseTo(s.grossArea, 6);
      }
    }
    expect([...m.openings.values()].reduce((a, x) => a + x.length, 0)).toBeGreaterThan(0);
  });
  it('a 5,000-room, five-floor model: a few draw groups per slice, mesh built in slices quickly', () => {
    const files: Record<string, string> = {};
    for (let f = 0; f < 5; f++) {
      const rooms = [] as any[];
      for (let i = 0; i < 40; i++) for (let j = 0; j < 25; j++) rooms.push({ pts: rect(i * 4000 + 100, j * 4000 + 100, i * 4000 + 3900, j * 4000 + 3900), label: [`${f}${String(i * 25 + j).padStart(3, '0')}`, 'OFFICE'] });
      files[`L${f}.dxf`] = dxf({ units: 4, rooms });
    }
    const t0 = performance.now(), p = project(files), tb = performance.now() - t0;
    expect(p.building.spaces.length).toBe(5000);
    const spaces = p.building.spaces, t1 = performance.now(); let draws = 0, firstSlice = 0;
    for (let i = 0; i < spaces.length; i += 300) {
      const m = emptyMesh(); const ts = performance.now();
      addSpaces(m, p, spaces.slice(i, i + 300), tri2);
      if (i === 0) firstSlice = performance.now() - ts;
      draws += m.buckets.size + (m.lines.length ? 1 : 0) + m.openings.size;
    }
    const tm = performance.now() - t1;
    console.log('5000 rooms:', JSON.stringify({ buildMs: Math.round(tb), meshMs: Math.round(tm), firstSliceMs: Math.round(firstSlice), drawGroups: draws, surfaces: spaces.reduce((a, s) => a + s.surfaces.length, 0) }));
    expect(draws).toBeLessThan(200);                 // was one mesh + one edge object per surface (~60,000)
    expect(firstSlice).toBeLessThan(1000);
  }, 300000);
});
