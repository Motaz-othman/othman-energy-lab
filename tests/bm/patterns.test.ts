// Patterns found in Revit-exported plan drawings, rebuilt as small synthetic drawings (no project data): structural columns
// drawn as loose lines, curtain-wall glass split at mullions and stopping short of a column, doors hung across a corridor,
// room numbers written apart from the names, lift tags in the lobby, stairs, many wall families.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { mpUnion, mpFromRings, mpArea, pointInRing } from '../../src/lib/bm/geom';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, arc } from './dxf-writer';

type P = [number, number];
type S = [P, P, string];
const L = (a: P, b: P, layer = 'A-WALL'): S => [a, b, layer];
// a wall of thickness t from a to b (axis-aligned), drawn as its two face lines and end caps
const wall = (a: P, b: P, t: number, layer = 'A-WALL'): S[] => {
  const h = t / 2;
  if (a[1] === b[1]) return [L([a[0], a[1] - h], [b[0], b[1] - h], layer), L([a[0], a[1] + h], [b[0], b[1] + h], layer), L([a[0], a[1] - h], [a[0], a[1] + h], layer), L([b[0], b[1] - h], [b[0], b[1] + h], layer)];
  return [L([a[0] - h, a[1]], [b[0] - h, b[1]], layer), L([a[0] + h, a[1]], [b[0] + h, b[1]], layer), L([a[0] - h, a[1]], [a[0] + h, a[1]], layer), L([b[0] - h, b[1]], [b[0] + h, b[1]], layer)];
};
// a closed outer shell x0..x1, y0..y1 (wall centre lines), 300 thick
const shell = (x0: number, y0: number, x1: number, y1: number, t = 300): S[] => [...wall([x0 - t / 2, y0], [x1 + t / 2, y0], t), ...wall([x0 - t / 2, y1], [x1 + t / 2, y1], t), ...wall([x0, y0 + t / 2], [x0, y1 - t / 2], t), ...wall([x1, y0 + t / 2], [x1, y1 - t / 2], t)];
const T = (at: P, text: string, layer = 'A-ROOM-IDEN') => ({ at, text, layer });

const read = (text: string, file = 'plan.dxf') => readDxf(text, file, file, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length });
const roomWith = (raw: any, label: string) => raw.rooms.filter((r: any) => (r.labels || []).some((l: any) => l.text.split('\n').includes(label)));
const own = (raw: any, ...labels: string[]) => labels.every((l) => roomWith(raw, l).length === 1) && new Set(labels.map((l) => roomWith(raw, l)[0])).size === labels.length;

describe('structural columns drawn as four loose lines', () => {
  // two rooms 5 m x 6 m; the partition at x = 5000 stops at a 600 x 600 column drawn as four separate lines (one of them
  // overrunning the corner, as exported), the wall continues on the other side
  const col: S[] = [L([4700, 2700], [5300, 2700], 'S-COLS'), L([5300, 2700], [5300, 3300], 'S-COLS'), L([5300, 3300], [4500, 3300], 'S-COLS'), L([4700, 3300], [4700, 2700], 'S-COLS')];
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 10000, 6000), ...wall([5000, 150], [5000, 2700], 200), ...wall([5000, 3300], [5000, 5850], 200), ...col],
    texts: [T([2500, 3000], 'WEST OFFICE'), T([7500, 3000], 'EAST OFFICE')] });
  const raw = read(plan);
  it('closes the column outline and keeps the rooms apart', () => {
    expect(raw.arch![0].bodies.some((b) => b.kind === 'column')).toBe(true);
    expect(own(raw, 'WEST OFFICE', 'EAST OFFICE')).toBe(true);
  });
});

describe('curtain-wall glass split at mullions, stopping short of a column', () => {
  // an atrium divided from a corridor by a glazed partition at y = 4000: glass panels with 40 mm mullion gaps, the last
  // panel stops 30 mm short of the column at the east end; the west end meets the outer wall
  const glass: S[] = [];
  for (const [x0, x1] of [[150, 2980], [3020, 5980], [6020, 8670]] as P[]) for (const dy of [-25, 25]) glass.push(L([x0, 4000 + dy], [x1, 4000 + dy], 'A-GLAZ'));
  const col: S[] = [L([8700, 3700], [9300, 3700], 'S-COLS'), L([9300, 3700], [9300, 4300], 'S-COLS'), L([9300, 4300], [8700, 4300], 'S-COLS'), L([8700, 4300], [8700, 3700], 'S-COLS')];
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 12000, 8000), ...wall([9300, 4000], [11850, 4000], 200), ...col, ...glass],
    texts: [T([5000, 6000], 'ATRIUM'), T([5000, 2000], 'CORRIDOR')] });
  const raw = read(plan);
  it('the glazed line encloses the atrium on its own', () => {
    expect(own(raw, 'ATRIUM', 'CORRIDOR')).toBe(true);
  });
});

describe('a door hung across a corridor between continuous walls', () => {
  // a 1.8 m corridor (y 0..1800) through a 12 m strip, rooms beyond its walls; a 900 door hinged on the north corridor
  // wall at x = 6000 closes across the corridor (closed position runs to the south wall), dividing LOBBY from STAFF HALL
  const plan = dxf({ rooms: [], lines: [...shell(0, -150, 12000, 1950), L([6000, 1800], [6900, 1800], 'A-DOOR')],
    raw: [arc([6000, 1800], 900, 270, 360, 'A-DOOR')],
    texts: [T([3000, 900], 'LOBBY'), T([9000, 900], 'STAFF HALL')] });
  const raw = read(plan);
  it('closes the corridor at the door', () => {
    expect(raw.arch![0].bodies.some((b) => b.layer === '(door across)')).toBe(true);
    expect(own(raw, 'LOBBY', 'STAFF HALL')).toBe(true);
  });
});

describe('room numbers written apart from the names', () => {
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 8000, 5000), ...wall([4000, 150], [4000, 4850], 200)],
    texts: [T([2000, 2700], 'GF101'), T([2000, 2300], 'PLANT ROOM'), T([6000, 2700], 'GF102'), T([6000, 2300], 'STORE')] });
  const raw = read(plan);
  it('joins each number to the name beside it and records the tags', () => {
    expect(raw.arch![0].tags!.map((t) => t.text).sort()).toEqual(['GF101', 'GF102']);
    const r = roomWith(raw, 'GF101')[0];
    expect(r.labels.some((l: any) => l.text === 'GF101\nPLANT ROOM')).toBe(true);
    expect(r.number).toBe('GF101');
    expect(r.name).toMatch(/PLANT ROOM/);
  });
});

describe('lift tags written in the lobby in front of the shafts', () => {
  // a lobby 6 m x 4 m with two 2 m x 2 m shafts to the north; the shaft tags sit in the lobby 0.6 m from the shaft walls
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 6000, 6000), ...wall([150, 4000], [5850, 4000], 200), ...wall([2000, 4100], [2000, 5850], 200), ...wall([4000, 4100], [4000, 5850], 200)],
    texts: [T([3000, 2000], 'LIFT LOBBY'), T([1000, 3300], 'LIFT 1'), T([3000, 3300], 'LIFT 2'), T([5000, 5000], 'RISER')] });
  const raw = read(plan);
  it('moves each lift tag to its shaft', () => {
    expect(own(raw, 'LIFT LOBBY', 'LIFT 1', 'LIFT 2', 'RISER')).toBe(true);
    const l1 = roomWith(raw, 'LIFT 1')[0].ring, xs = l1.map((p: P) => p[0]);
    expect(Math.max(...xs)).toBeLessThan(2.1);
  });
});

describe('stairs, handrails and casework are never walls', () => {
  // stair treads and handrails on their own layers cross the room; it must stay one room
  const treads: S[] = []; for (let x = 2000; x <= 5000; x += 250) treads.push(L([x, 1000], [x, 3000], 'A-FLOR-STRS'));
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 8000, 4000), ...treads, L([2000, 1000], [5000, 1000], 'A-FLOR-HRAL'), L([2000, 3000], [5000, 3000], 'A-FLOR-HRAL'), L([2000, 1000], [2000, 3000], 'A-CASE')],
    texts: [T([6500, 2000], 'STAIR HALL')] });
  const raw = read(plan);
  it('one room over the stair', () => {
    expect(raw.rooms.length).toBe(1);
    expect(roomWith(raw, 'STAIR HALL').length).toBe(1);
  });
});

describe('more than six wall families', () => {
  // eight rooms in a row, each partition a different thickness
  const ts = [100, 125, 150, 175, 200, 225, 250];
  const parts = ts.flatMap((t, i) => wall([(i + 1) * 3000, 150], [(i + 1) * 3000, 3850], t));
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 24000, 4000), ...parts], texts: ts.concat([0]).map((_, i) => T([i * 3000 + 1500, 2000], 'ROOM ' + String.fromCharCode(65 + i))) });
  const raw = read(plan);
  it('keeps every family and every room', () => {
    expect(raw.rooms.length).toBe(8);
    expect(own(raw, ...ts.concat([0]).map((_, i) => 'ROOM ' + String.fromCharCode(65 + i)))).toBe(true);
  });
});

describe('boolean operations on near-coincident edges', () => {
  it('unions many abutting and overlapping rectangles without failing', () => {
    const rs = [] as ReturnType<typeof mpFromRings>[];
    for (let i = 0; i < 200; i++) { const x = i * 0.1 + (i % 3) * 1e-9, y = (i % 7) * 1e-10; rs.push(mpFromRings([[[x, y], [x + 0.1 + 1e-9, y], [x + 0.1, y + 1], [x, y + 1 + 1e-9]]])); }
    const u = mpUnion(rs);
    expect(u.length).toBe(1);
    expect(mpArea(u)).toBeCloseTo(20, 3);
  });
});

describe('a wall face split at a junction (exported stub beside the long face)', () => {
  // an electrical room above a lift shaft: the 300 wall between them is two full-length face lines, plus 300 mm stubs
  // collinear with each face where a side wall meets it (as Revit exports it); each stub is as near as the opposite face
  const div: S[] = [L([150, 3300], [450, 3300]), L([3550, 3000], [3850, 3000]), L([150, 3000], [3850, 3000]), L([150, 3300], [3850, 3300])];
  const plan = dxf({ rooms: [], lines: [...shell(0, 0, 4000, 6000), ...div], texts: [T([2000, 4500], 'ELEC. ROOM'), T([2000, 1500], 'LIFT 3')] });
  const raw = read(plan);
  it('builds the whole wall, so the shaft stays apart from the room', () => {
    expect(own(raw, 'ELEC. ROOM', 'LIFT 3')).toBe(true);
    const r = roomWith(raw, 'ELEC. ROOM')[0];
    expect(Math.min(...r.ring.map((p: P) => p[1]))).toBeGreaterThan(3.2);
    // a solid wall, not a doorway closed across a 3.1 m gap
    expect(raw.arch![0].bodies.some((b) => b.kind === 'wall' && pointInRing([2.0, 3.15], b.ring))).toBe(true);
  });
});

describe('room numbers with nothing drawn between them', () => {
  const plan = dxf({ rooms: [], lines: shell(0, 0, 8000, 5000), texts: [T([2000, 2500], 'GF201'), T([2000, 2100], 'WAITING'), T([6000, 2500], 'GF202'), T([6000, 2100], 'RECEPTION')] });
  const raw = read(plan);
  it('one room, reported with both numbers', () => {
    expect(raw.rooms.length).toBe(1);
    const f = raw.findings.find((x) => x.code === 'rooms-undivided')!;
    expect(f.severity).toBe('warning');
    expect(f.message).toMatch(/GF201, GF202|GF202, GF201/);
  });
});

describe('numbers on a sheet without a room-name layer', () => {
  // a roof plan: sheet number, scale code, a level and a date on general text layers are not room numbers
  const plan = dxf({ rooms: [], lines: shell(0, 0, 8000, 5000), texts: [T([2000, 2500], 'AR601', 'A-ANNO-NOTE'), T([4000, 2500], '177.80', 'A-ANNO-NOTE'), T([6000, 2500], 'NOV.2023', 'A-ANNO-TEXT'), T([6000, 1500], 'A0', 'G-ANNO-TEXT')] });
  it('are not taken as room tags', () => { expect(read(plan).arch![0].tags!.length).toBe(0); });
  const numbered = dxf({ rooms: [], lines: [...shell(0, 0, 9000, 4000), ...wall([3000, 150], [3000, 3850], 200), ...wall([6000, 150], [6000, 3850], 200)], texts: [T([1500, 2000], '101', 'A-ANNO-TEXT'), T([4500, 2000], '102', 'A-ANNO-TEXT'), T([7500, 2000], '103', 'A-ANNO-TEXT')] });
  it('a numbering scheme on a general text layer still counts', () => { expect(read(numbered).arch![0].tags!.map((t) => t.text).sort()).toEqual(['101', '102', '103']); });
});
