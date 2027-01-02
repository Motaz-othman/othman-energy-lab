// Local recalculation after edits must give exactly the model a full build gives (thermal/incremental.ts).
import { describe, it, expect } from 'vitest';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { buildFull, rebuild } from '../../src/lib/bm/thermal/incremental';
import * as G from '../../src/lib/bm/geom';
import type { Project, RawImport } from '../../src/lib/bm/types';

// storeys of square rooms on a grid with gaps (courtyards and voids that edits open and close), unnumbered rooms
// (automatic numbers) and windows on one facade
function building(F: number, n: number) {
  const raw: RawImport = { floors: [], rooms: [], openings: [], levelMarks: [], findings: [], drawing: [], sources: [] };
  for (let f = 0; f < F; f++) {
    const key = 'syn#F' + f;
    raw.floors.push({ key, name: 'L' + f, order: f, elevation: 3.5 * f, floorToFloor: 3.5, src: {}, file: 'syn' });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if ((i * 7 + j * 3 + f) % 11 === 0) continue;
      const x = i * 4.2, y = j * 4.2;
      raw.rooms.push({ ref: { file: 'syn', entity: `R${f}.${i}.${j}` }, floorKey: key, ring: [[x, y], [x + 4, y], [x + 4, y + 4], [x, y + 4]], number: (i + 2 * j) % 6 ? `${f}${i}.${j}` : '', name: (i + j) % 5 ? 'Office' : 'Store' });
      if (i === 0) raw.openings.push({ ref: { file: 'syn', entity: `W${f}.${j}` }, floorKey: key, type: 'window', at: [x - 0.1, y + 2], width: 1.2 });
    }
  }
  const c = coordinate([raw]);
  const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 };
  for (const fl of c.floors) ans.floors[fl.key] = { ceilingHeight: 2.7, floorToFloor: 3.5 };
  return { c, ans };
}
const norm = (p: Project) => new Map(p.building.spaces.map((s) => [s.id, JSON.stringify([s.number, s.floorArea.toFixed(6),
  s.surfaces.map((f) => [f.id, f.physicalId, f.kind, f.boundary, f.adjacentSpaceId, f.grossArea.toFixed(6), f.netArea.toFixed(6), f.azimuth, f.openings.map((o) => [o.id, o.area.toFixed(6)])]).sort()])]));

describe('incremental thermal recalculation', () => {
  it('random edits (heights, conditioning, vertex moves, splits, deletions): every space and envelope equals a full build', () => {
    const { c, ans } = building(3, 8);
    let st = buildFull(c, ans), seed = 11, local = 0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let it = 0; it < 40; it++) {
      const sp = st.project.building.spaces; const t = sp[Math.floor(rnd() * sp.length)]; const key = t.source.file + '|' + t.source.entity;
      const a: Answers = structuredClone(st.ans); a.edits ||= []; const kind = Math.floor(rnd() * 5);
      if (kind === 0) a.spaces[t.id] = { ...a.spaces[t.id], clearHeight: 2.4 + rnd() };
      else if (kind === 1) a.spaces[t.id] = { ...a.spaces[t.id], conditioning: rnd() < 0.5 ? 'unconditioned' : 'ac' };
      else if (kind === 2) { const r = t.rings[0], i = Math.floor(rnd() * r.length); a.edits.push({ t: it, op: 'move', room: key, ring: 0, i, to: [r[i][0] + (rnd() - 0.5) * 0.6, r[i][1] + (rnd() - 0.5) * 0.6] }); }
      else if (kind === 3) { const xs = t.rings[0].map((p) => p[0]), ys = t.rings[0].map((p) => p[1]), x = (Math.min(...xs) + Math.max(...xs)) / 2; a.edits.push({ t: it, op: 'split', room: key, a: [x, Math.min(...ys) - 0.5], b: [x, Math.max(...ys) + 0.5] }); }
      else a.edits.push({ t: it, op: 'delete', room: key });
      const r = rebuild(st, c, a), f = buildFull(c, a);
      if (!r.full) local++;
      const A = norm(r.state.project), B = norm(f.project);
      expect([...A.keys()].sort()).toEqual([...B.keys()].sort());
      for (const [id, v] of B) expect(A.get(id), `edit ${it}, space ${id}`).toBe(v);
      for (const [fid, u] of f.union) { const v = r.state.union.get(fid) || []; expect(G.mpArea(G.mpDiff(u, v)) + G.mpArea(G.mpDiff(v, u))).toBe(0); }
      st = r.state;
    }
    expect(local).toBeGreaterThan(30);   // the edits were recalculated locally, not by falling back to a full build
  }, 120000);

  it('reports the corrections as a full build does: applied by count, one that cannot be applied with its reason', () => {
    const { c, ans } = building(3, 8), st = buildFull(c, ans), t = st.project.building.spaces.find((s) => s.floorArea > 15)!, room = t.source.file + '|' + t.source.entity;
    const [x, y] = t.rings[0].reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1])], [Infinity, Infinity]);
    const a: Answers = structuredClone(ans); a.edits = [{ op: 'split', room, a: [x + 2, y], b: [x + 2, y + 4], t: 5 }];
    const r = rebuild(st, c, a);
    expect(r.reason).toBeUndefined(); expect(r.state.project.corrections).toEqual({ count: 1, firstAt: 5, lastAt: 5 });
    const b: Answers = structuredClone(a); b.edits!.push({ op: 'delete', room: 'syn|none', t: 6 });
    const q = rebuild(r.state, c, b);
    expect(q.state.project.corrections?.count).toBe(1); expect(q.state.project.findings.some((f) => f.code === 'edit-skipped')).toBe(true);
    const back = rebuild(r.state, c, ans);
    expect(back.state.project.corrections).toBeUndefined();
  });
  it('a build leaves the imported rooms as they were (vertex snapping works on copies)', () => {
    const { c, ans } = building(1, 3);
    c.rooms[1].ring[0] = [c.rooms[1].ring[0][0] + 0.005, c.rooms[1].ring[0][1]];   // within the snap tolerance of a neighbour's vertex
    const before = JSON.stringify(c.rooms.map((r) => r.ring));
    buildProject(c, ans);
    expect(JSON.stringify(c.rooms.map((r) => r.ring))).toBe(before);
  });

  it('a wall in the height gap between two storey bands is judged against the storey below, not the lowest one', () => {
    // a hall 4.5 m high (from the model) on the ground floor, band 0–3.5 m, beside an office of the storey height; the first
    // floor starts at 5 m. The hall's wall above the office (3.5–4.5 m) lies in the gap between the bands: it is judged
    // against the ground floor (the office's footprint, inside the building), not against the basement (outdoors there)
    const P = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const raw: RawImport = { floors: [], rooms: [], openings: [], levelMarks: [], findings: [], drawing: [], sources: [] };
    raw.floors.push({ key: 'g#B', name: 'B1', order: -1, elevation: -3, floorToFloor: 3, src: {}, file: 'g' });
    raw.floors.push({ key: 'g#0', name: 'L0', order: 0, elevation: 0, floorToFloor: 3.5, src: {}, file: 'g' });
    raw.floors.push({ key: 'g#1', name: 'L1', order: 1, elevation: 5, floorToFloor: 3.5, src: {}, file: 'g' });
    raw.rooms.push({ ref: { file: 'g', entity: 'B' }, floorKey: 'g#B', ring: P(20, 0, 24, 4), number: 'B01', name: 'Plant' });
    raw.rooms.push({ ref: { file: 'g', entity: 'H' }, floorKey: 'g#0', ring: P(0, 0, 6, 8), number: '001', name: 'Hall', z0: 0, top: { kind: 'flat', z: 4.5 } });
    raw.rooms.push({ ref: { file: 'g', entity: 'L' }, floorKey: 'g#0', ring: P(6.2, 0, 10, 8), number: '002', name: 'Office' });
    raw.rooms.push({ ref: { file: 'g', entity: 'U' }, floorKey: 'g#1', ring: P(0, 0, 10, 8), number: '101', name: 'Office' });
    const c = coordinate([raw]);
    const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 };
    ans.floors['g#B'] = { elevation: -3, floorToFloor: 3 }; ans.floors['g#0'] = { elevation: 0, floorToFloor: 3.5 }; ans.floors['g#1'] = { elevation: 5, floorToFloor: 3.5 };
    const p = buildProject(c, ans);
    const hall = p.building.spaces.find((s) => s.number === '001')!;
    const high = hall.surfaces.filter((f) => f.kind === 'wall' && f.azimuth === 90 && f.vertices.every((v) => v[2] >= 3.5 - 1e-6));
    expect(high.length).toBeGreaterThan(0);
    for (const w of high) expect(w.boundary).not.toBe('exterior');
  });
});
