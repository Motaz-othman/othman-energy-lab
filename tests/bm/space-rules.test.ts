// What a detected area is: a shower belongs to its bathroom, an outdoor area is no room, a small pocket between rooms
// makes no partition; outside walls follow the north angle in eight directions.
import { describe, it, expect } from 'vitest';
import { crossMarks } from '../../src/lib/bm/arch/fillspace';
import { applySpaceRules } from '../../src/lib/bm/arch/spacerules';
import { applyEdits } from '../../src/lib/bm/arch/edit';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { buildFull, rebuild } from '../../src/lib/bm/thermal/incremental';
import { buildingSummary, isOutsideWall, notApplicable, wallFacing } from '../../src/lib/bm/schedule';
import * as G from '../../src/lib/bm/geom';
import type { ArchBody, ArchFloor, ArchOpening, P2, RawImport, RawRoom } from '../../src/lib/bm/types';

const box = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const wall = (r: P2[], i: number): ArchBody => ({ id: 'B' + i, kind: 'wall', ring: r, layer: 'A-WALL', refs: [] });
const room = (id: string, ring: P2[], name?: string, number?: string): RawRoom => { const at = G.centroid(ring); return { ref: { file: 'f', entity: 'arch:' + id }, floorKey: 'f', ring, holes: [], name, number, labels: name || number ? [{ text: [number, name].filter(Boolean).join(' '), at, ref: id, kind: 'name' }] : [] }; };
const floor = (rooms: RawRoom[], walls: P2[][], openings: ArchOpening[] = [], fixtures: P2[] = []): ArchFloor => ({ floorKey: 'f', file: 'f', units: 'm', layers: [], thicknesses: [], bodies: walls.map(wall), openings, fixtures, outside: [],
  rooms: rooms.map((r) => ({ id: r.ref.entity.slice(5), ring: r.ring, holes: [], labels: r.labels || [], columns: [] })) });
const op = (type: ArchOpening['type'], a: P2, b: P2, t = 0.2, basis = 'door swing'): ArchOpening => ({ id: 'O' + a, type, a, b, width: G.dist(a, b), thickness: t, closed: true, symbols: [], basis });
const area = (rooms: RawRoom[], name: string) => { const r = rooms.find((x) => x.name === name)!; return G.ringsArea([r.ring, ...(r.holes || [])]); };
const run = (rooms: RawRoom[], walls: P2[][], o: ArchOpening[] = [], fx: P2[] = []) => applySpaceRules(rooms, [], floor(rooms, walls, o, fx));

// one walled cell 2.4 x 3.2 m with a bedroom to its right; the door of the bathroom opens into the bedroom
const shell = [box(-0.2, -0.2, 2.6, 0), box(-0.2, 3.2, 2.6, 3.4), box(-0.2, 0, 0, 3.2), box(2.4, 0, 2.6, 0.3), box(2.4, 1.2, 2.6, 3.2), box(2.6, -0.2, 7, 0), box(2.6, 3.2, 7, 3.4), box(6.8, 0, 7, 3.2)];
const bed = room('bed', box(2.6, 0, 6.8, 3.2), 'BEDROOM 01', '102'), door = op('door', [2.5, 0.3], [2.5, 1.2]);

describe('a shower belongs to its bathroom', () => {
  it('the pieces a glass door and its swing cut off are given back: one room up to the real walls', () => {
    const bath = room('b', box(0, 0, 2.4, 2.2), 'BATH 01', '101'), s1 = room('s', [[2.4, 2.3], [2.4, 3.1], [0.3, 2.7]]);
    const r = run([bath, s1, bed], shell, [door, op('window', [0, 2.2], [2.4, 2.2], 0.02, 'window block shower enclosure')]);
    expect(r.rooms).toHaveLength(2); expect(area(r.rooms, 'BATH 01')).toBeCloseTo(2.4 * 3.2, 1); expect(area(r.rooms, 'BEDROOM 01')).toBeCloseTo(4.2 * 3.2, 6);
    expect(r.arch.rooms.find((x) => x.id === 'b')!.ring).toEqual(r.rooms[0].ring);
    expect(r.arch.openings).toHaveLength(1);   // the screen is in no boundary any more
  });
  it('a bathroom known only by its fixtures takes its shower too', () => {
    const bath = room('b', box(0, 0, 2.4, 2.2)), s = room('s', box(0, 2.22, 2.4, 3.2));
    expect(run([bath, s, bed], shell, [door], [[0.4, 0.4], [1, 0.4]]).rooms).toHaveLength(2);
    expect(run([bath, s, bed], shell, [door]).rooms).toHaveLength(3);
  });
  const mid = box(0, 2, 2.4, 2.1), upper = box(0, 2.1, 2.4, 3.2);
  it('a walled shower whose only door opens into the bathroom joins; a shaft without an opening stays', () => {
    const bath = room('b', box(0, 0, 2.4, 2), 'BATH 01', '101'), s = room('s', upper);
    const split = [box(0, 2, 0.8, 2.1), box(1.6, 2, 2.4, 2.1)];
    const j = run([bath, s, bed], [...shell, ...split], [door, op('door', [0.8, 2.05], [1.6, 2.05], 0.1)]);
    expect(j.rooms).toHaveLength(2); expect(area(j.rooms, 'BATH 01')).toBeGreaterThan(2.4 * 3.1 - 0.1);
    expect(run([bath, s, bed], [...shell, mid], [door]).rooms).toHaveLength(3);
  });
  it('a labelled shaft, a named shower room and a room number of its own stay separate', () => {
    for (const [name, number] of [['SHAFT', undefined], ['STAFF SHOWER', '103'], [undefined, '103']] as const) {
      const r = run([room('b', box(0, 0, 2.4, 2.1), 'BATH 01', '101'), room('s', box(0, 2.12, 2.4, 3.2), name, number), bed], shell, [door]);
      expect(r.rooms, String(name ?? number)).toHaveLength(3);
    }
  });
});

describe('an outdoor area is no room', () => {
  // five named rooms in a row, a terrace outline along their south side with no wall on its other three sides
  const rooms = ['OFFICE', 'STORE', 'KITCHEN', 'LIVING', 'BEDROOM'].map((n, i) => room('r' + i, box(i * 4, 0, i * 4 + 3.8, 4), n, String(101 + i)));
  const walls = [box(-0.2, -0.2, 20, 0), box(-0.2, 4, 20, 4.2), ...[0, 1, 2, 3, 4, 5].map((i) => box(i * 4 - 0.2, 0, i * 4, 4))];
  it('an unnamed area closed only by loose lines is taken out; the rooms stay', () => {
    const r = run([...rooms, room('t', box(0, -5, 20, -0.2))], walls);
    expect(r.rooms).toHaveLength(5); expect(r.findings.map((f) => f.code)).toContain('outdoor-area');
  });
  it('a room with an indoor name is never taken out, whatever its walls; it is marked for the engineer', () => {
    const r = run([...rooms, room('t', box(0, -5, 20, -0.2), 'MAJLIS', '106')], walls), t = r.rooms.find((x) => x.name === 'MAJLIS')!;
    expect(r.rooms).toHaveLength(6); expect(t.maybeOutdoor?.indoorName).toBe(true);
  });
  it('a small gap in the wall does not turn a room outdoors', () => {
    const w = walls.map((b) => b), gap = [...w.slice(1), box(-0.2, -0.2, 8.5, 0), box(9.3, -0.2, 20, 0)], rs = rooms.map((r, i) => (i === 2 ? room('r2', r.ring) : r));
    const r = run(rs, gap); expect(r.rooms).toHaveLength(5); expect(r.rooms.some((x) => x.maybeOutdoor)).toBe(false);
  });
});

// two rows of rooms with a pocket of 0.9 x 1.2 m left between them
const model = (cond: Record<string, 'ac' | 'unconditioned'> = {}) => {
  const rs = [room('a', [[0, 0], [5, 0], [5, 4], [0, 4]], 'OFFICE', '1'), room('b', [[5.2, 0], [10, 0], [10, 4], [6.2, 4], [6.2, 2.8], [5.2, 2.8]], 'MEETING ROOM', '2'), room('c', [[0, 4.2], [10, 4.2], [10, 8], [0, 8]], 'LIVING', '3')];
  const raw: RawImport = { floors: [{ key: 'f', name: 'Ground', order: 0, elevation: 0, floorToFloor: 3.5, src: {}, file: 'f' }], rooms: rs, openings: [], levelMarks: [], findings: [], drawing: [], sources: [], arch: [{ ...floor(rs, []), rules: [] }] };
  const c = coordinate([raw]), a = emptyAnswers(); a.north = 0; const p0 = buildProject(c, a); for (const s of p0.building.spaces) if (cond[s.number]) a.spaces[s.id] = { conditioning: cond[s.number] };
  return { c, a };
};
const shown = (p: ReturnType<typeof buildProject>) => p.building.spaces.flatMap((s) => s.surfaces.filter((x) => x.kind === 'wall' && !isOutsideWall(x) && !notApplicable(p, x)).map((x) => s.number + ':' + x.boundary));

describe('partitions', () => {
  it('a pocket between conditioned rooms makes no partition; changing the conditioning of a room makes and removes them', () => {
    const { c, a } = model(); expect(shown(buildProject(c, a))).toEqual([]);
    const st = buildFull(c, a), id = st.project.building.spaces.find((s) => s.number === '2')!.id, b = structuredClone(a); b.spaces[id] = { conditioning: 'unconditioned' };
    const r = rebuild(st, c, b, undefined, 1), full = buildFull(c, b);
    expect(shown(full.project).length).toBeGreaterThan(2); expect(shown(r.state.project).sort()).toEqual(shown(full.project).sort());
    expect(new Set(shown(full.project).map((x) => x[0]))).toEqual(new Set(['1', '2', '3'])); expect(buildingSummary(full.project).partitions.v).toBeGreaterThan(0);
    expect(shown(rebuild(r.state, c, a, undefined, 1).state.project)).toEqual([]);   // and back
  });
  it('two unconditioned rooms have none between them', () => {
    const { c, a } = model({ 1: 'unconditioned', 2: 'unconditioned', 3: 'unconditioned' }), p = buildProject(c, a); expect(shown(p)).toEqual([]); expect(buildingSummary(p).partitions.v).toBe(0);
  });
});

describe('outside wall directions', () => {
  const at = (north: number) => { const { c, a } = model(); a.north = north; const p = buildProject(c, a), s = p.building.spaces.find((x) => x.number === '1')!; return [...new Set(wallFacing(s).values())].sort(); };
  it('one of eight, turning with the north angle', () => { expect(at(0)).toEqual(['S', 'W']); expect(at(44)).not.toEqual(at(0)); expect(at(44).every((d) => d.length === 2)).toBe(true); expect(at(90)).not.toEqual(at(44)); });
  it('a short step in a wall belongs to the wall; the total does not change', () => {
    const r = room('a', [[0, 0], [3, 0], [3, 0.15], [6, 0.15], [6, 4], [0, 4]], 'OFFICE', '1');
    const raw: RawImport = { floors: [{ key: 'f', name: 'G', order: 0, elevation: 0, floorToFloor: 3, src: {}, file: 'f' }], rooms: [r, room('b', box(-4, 0, -0.2, 4), 'STORE', '2')], openings: [], levelMarks: [], findings: [], drawing: [], sources: [], arch: [{ ...floor([r], []), rules: [] }] };
    const a = emptyAnswers(); a.north = 0; const p = buildProject(coordinate([raw]), a), s = p.building.spaces.find((x) => x.number === '1')!;
    expect([...new Set(wallFacing(s).values())].sort()).toEqual(['E', 'N', 'S']);
    const sm = buildingSummary(p); expect(sm.byDir.reduce((t, d) => t + (d.gross.v || 0), 0)).toBeCloseTo(sm.extWallGross.v!, 6);
  });
});

it('a merged card joins what the rule left open', () => {
  const r = applyEdits([room('b', box(0, 0, 2, 2), 'BATH', '1'), room('s', box(0, 2.03, 2, 3))], [{ op: 'merge', rooms: ['f|arch:b', 'f|arch:s'], t: 1 }]);
  expect(r.rooms).toHaveLength(1); expect(G.ringsArea([r.rooms[0].ring])).toBeCloseTo(6, 3);
});

describe('no white area inside an enclosed room', () => {
  // two rooms of 5 x 4 m with a 0.2 m wall between them
  const walls = [box(-0.3, -0.3, 10.5, 0), box(-0.3, 4, 10.5, 4.3), box(-0.3, 0, 0, 4), box(5, 0, 5.2, 4), box(10.2, 0, 10.5, 4)];
  const right = room('r', box(5.2, 0, 10.2, 4), 'OFFICE', '102');
  const left = (ring: P2[]) => room('l', ring, 'MEETING', '101');
  const notch: P2[] = [[0, 0], [5, 0], [5, 3.4], [4.4, 3.4], [4.4, 4], [0, 4]];
  it('a column in a corner and a column against an outside wall are counted in the room, up to the wall face', () => {
    const r = run([left([[0, 0], [2, 0], [2, 0.5], [2.6, 0.5], [2.6, 0], [5, 0], [5, 3.4], [4.4, 3.4], [4.4, 4], [0, 4]]), right], [...walls, box(2, 0, 2.6, 0.5), box(4.4, 3.4, 5, 4)]);
    expect(area(r.rooms, 'MEETING')).toBeCloseTo(20, 6); expect(r.rooms[0].ring).toHaveLength(4); expect(area(r.rooms, 'OFFICE')).toBeCloseTo(20, 6);
    expect(r.arch.rooms[0].ring).toEqual(r.rooms[0].ring); expect(r.findings.some((f) => f.code === 'white-filled')).toBe(true);
  });
  it('a small unnamed box in the corner joins the room; a shaft, a named or a numbered space does not', () => {
    const b = box(4.45, 3.45, 5, 4), box1 = [box(4.4, 3.4, 5, 3.45), box(4.4, 3.45, 4.45, 4)];
    expect(run([left(notch), right, room('b', b)], [...walls, ...box1]).rooms).toHaveLength(2);
    for (const [name, number] of [['SHAFT', undefined], ['STORE', undefined], [undefined, '103']] as const) { const r = run([left(notch), right, room('b', b, name, number)], [...walls, ...box1]); expect(r.rooms, String(name ?? number)).toHaveLength(3); expect(area(r.rooms, 'MEETING')).toBeCloseTo(20 - 0.36, 6); }
  });
  it('a crossed box is a shaft: a space of its own, also when it was read as a solid', () => {
    const c = box(4.4, 3.4, 5, 4), x = crossMarks([{ a: c[0], b: c[2] }, { a: c[1], b: c[3] }, { a: [0, 2], b: [1, 2] }, { a: [0.5, 1.5], b: [0.5, 2.5] }]);
    expect(x).toHaveLength(1);   // the axes of a round symbol are no box
    const rooms = [left(notch), right], f = { ...floor(rooms, walls), crosses: x }; f.bodies.push({ ...wall(c, 99), kind: 'column', layer: 'column (lines)' });
    const r = applySpaceRules(rooms, [], f); expect(r.rooms).toHaveLength(3); expect(area(r.rooms, 'MEETING')).toBeCloseTo(19.64, 6); expect(r.arch.rooms).toHaveLength(3);
  });
  it('an L-shaped room around another room, a recess to the outdoors and a length of wall stay', () => {
    const other = room('o', box(4, 3, 5, 4), 'TOILET', '105'), L: P2[] = [[0, 0], [5, 0], [5, 2.9], [3.9, 2.9], [3.9, 4], [0, 4]];
    expect(area(run([left(L), right, other], [...walls, box(3.9, 2.9, 5, 3), box(3.9, 3, 4, 4)]).rooms, 'MEETING')).toBeCloseTo(20 - 1.21, 6);
    const out = [box(-0.3, -0.3, 5.3, 0), box(-0.3, 0, 0, 4.3), box(5, 0, 5.3, 3), box(4, 3, 5.3, 3.3), box(4, 3.3, 4.3, 4.3), box(0, 4, 4, 4.3)];
    expect(area(run([left([[0, 0], [5, 0], [5, 3], [4, 3], [4, 4], [0, 4]])], out).rooms, 'MEETING')).toBeCloseTo(19, 6);
    expect(area(run([left([[0, 0], [5, 0], [5, 3.8], [3, 3.8], [3, 4], [0, 4]]), right], [...walls, box(3, 3.8, 5, 4)]).rooms, 'MEETING')).toBeCloseTo(19.6, 6);
  });
  it('a thin tongue of the room in the wall goes back to the wall, unless a window stands in it', () => {
    const t: P2[] = [[0, 0], [5, 0], [5, 4], [3, 4], [3, 4.15], [2, 4.15], [2, 4], [0, 4]];
    expect(area(run([left(t), right], walls).rooms, 'MEETING')).toBeCloseTo(20, 6);
    expect(area(run([left(t), right], walls, [op('window', [2, 4.2], [3, 4.2], 0.1)]).rooms, 'MEETING')).toBeCloseTo(20.15, 6);
  });
});
