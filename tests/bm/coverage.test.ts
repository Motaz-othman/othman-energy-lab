// Brief section 6: independent footprint and missing-space detection. The footprint comes from walls only, so a room
// that is missing from the model leaves unexplained floor area of its own size.
import { describe, it, expect } from 'vitest';
import { floorCoverage } from '../../src/lib/bm/arch/footprint';
import type { ArchFloor, ArchBody, ArchOpening, P2, RoomLabel } from '../../src/lib/bm/types';

const T = 0.2;
function wall(a: P2, b: P2, id: string): ArchBody {
  const h = T / 2, horiz = a[1] === b[1];
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const ring: P2[] = horiz ? [[x0 - h, y0 - h], [x1 + h, y0 - h], [x1 + h, y0 + h], [x0 - h, y0 + h]] : [[x0 - h, y0 - h], [x0 + h, y0 - h], [x0 + h, y1 + h], [x0 - h, y1 + h]];
  return { id, kind: 'wall', ring, thickness: T, layer: 'A-WALL', refs: [id] };
}
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const inner = (x0: number, y0: number, x1: number, y1: number) => [rect(x0 + T / 2, y0 + T / 2, x1 - T / 2, y1 - T / 2)];
const label = (text: string, at: P2): RoomLabel => ({ text, at, ref: 'L' + text, kind: 'name' });

// a 30 × 12 m block: three rooms south (y 0–5), a corridor (5–7), three rooms north (7–12), and a 10 × 5 m wing east
function plan() {
  const segs: [P2, P2][] = [
    [[0, 0], [30, 0]], [[30, 0], [30, 12]], [[30, 12], [0, 12]], [[0, 12], [0, 0]],
    [[0, 5], [30, 5]], [[0, 7], [30, 7]],
    [[10, 0], [10, 5]], [[20, 0], [20, 5]], [[10, 7], [10, 12]], [[20, 7], [20, 12]],
    [[30, 0], [40, 0]], [[40, 0], [40, 5]], [[40, 5], [30, 5]],
  ];
  const bodies = segs.map((s, i) => wall(s[0], s[1], 'W' + i));
  const spaces = [
    { id: 'S1', rings: inner(0, 0, 10, 5) }, { id: 'S2', rings: inner(10, 0, 20, 5) }, { id: 'S3', rings: inner(20, 0, 30, 5) },
    { id: 'C', rings: inner(0, 5, 30, 7) },
    { id: 'N1', rings: inner(0, 7, 10, 12) }, { id: 'N2', rings: inner(10, 7, 20, 12) }, { id: 'N3', rings: inner(20, 7, 30, 12) },
    { id: 'E', rings: inner(30, 0, 40, 5) },
  ];
  const labels = [label('OFFICE 1', [5, 2.5]), label('OFFICE 2', [15, 2.5]), label('CORRIDOR', [15, 6]), label('STORE', [35, 2.5])];
  const arch: ArchFloor = { floorKey: 'F0', file: 't.dxf', units: 'm', layers: [], thicknesses: [], bodies, openings: [], rooms: [{ id: 'r', ring: rect(0, 0, 1, 1), holes: [], labels, columns: [] }], outside: [] };
  return { arch, spaces };
}
const area = (id: string) => { const s = plan().spaces.find((x) => x.id === id)!.rings[0]; return (s[1][0] - s[0][0]) * (s[2][1] - s[1][1]); };
const without = (...ids: string[]) => { const { arch, spaces } = plan(); return floorCoverage(arch, spaces.filter((s) => !ids.includes(s.id)))!; };

describe('independent footprint and coverage', () => {
  it('a complete plan has no unexplained area; the footprint is the outer wall outline', () => {
    const c = without();
    expect(c.footprintArea).toBeCloseTo(30.2 * 12.2 + 10 * 5.2, 1);
    expect(c.uncoveredArea).toBeLessThan(0.01);
    expect(c.roomArea + c.wallArea).toBeCloseTo(c.footprintArea, 1);
    expect(c.duplicates).toEqual([]); expect(c.outside).toEqual([]);
  });
  it.each([['corner room', 'S1'], ['perimeter room', 'N2'], ['wing', 'E'], ['corridor', 'C']])('a missing %s is unexplained area of its own size', (_, id) => {
    const c = without(id);
    expect(c.uncoveredArea).toBeCloseTo(area(id), 1);
    expect(c.pieces.filter((p) => p.kind === 'uncovered')).toHaveLength(1);
    expect(c.uncoveredPct).toBeCloseTo((100 * area(id)) / c.footprintArea, 2);
  });
  it('labels inside a missing room are reported with it', () => {
    const p = without('S2').pieces[0];
    expect(p.labels.map((l) => l.text)).toEqual(['OFFICE 2']);
    expect(p.why).toMatch(/OFFICE 2/);
  });
  it('several missing rooms are reported one by one, largest first', () => {
    const c = without('C', 'S3');
    expect(c.pieces.map((p) => Math.round(p.area))).toEqual([Math.round(area('C')), Math.round(area('S3'))].sort((a, b) => b - a));
  });
  it('duplicated rooms are reported, overlap counted once', () => {
    const { arch, spaces } = plan();
    const c = floorCoverage(arch, [...spaces, { id: 'S1b', rings: spaces[0].rings }])!;
    expect(c.duplicates).toEqual([{ a: 'S1', b: 'S1b', area: expect.closeTo(area('S1'), 1) }]);
    expect(c.uncoveredArea).toBeLessThan(0.01);
    expect(c.roomArea).toBeCloseTo(without().roomArea, 3);
  });
  it('a room drawn outside the building is reported', () => {
    const { arch, spaces } = plan();
    const c = floorCoverage(arch, [...spaces, { id: 'X', rings: [rect(50, 0, 55, 4)] }])!;
    expect(c.outside).toEqual([{ id: 'X', area: expect.closeTo(20, 3) }]);
  });
  it('a labelled courtyard and a labelled shaft are exclusions, not unexplained area', () => {
    const { arch, spaces } = plan();
    arch.rooms[0].labels.push(label('COURTYARD', [15, 9.5]), label('RISER', [25, 9.5]));
    const c = floorCoverage(arch, spaces.filter((s) => s.id !== 'N2' && s.id !== 'N3'))!;
    expect(c.uncoveredArea).toBeLessThan(0.01);
    expect(c.pieces.map((p) => p.kind).sort()).toEqual(['courtyard', 'shaft']);
    expect(c.exclusionArea).toBeCloseTo(area('N2') + area('N3'), 1);
  });
  it('a small unlabelled enclosure is a void, a large one is unexplained', () => {
    const { arch, spaces } = plan();
    arch.bodies.push(wall([1, 1], [2, 1], 'a'), wall([2, 1], [2, 2], 'b'), wall([2, 2], [1, 2], 'c'), wall([1, 2], [1, 1], 'd'));
    const s1 = spaces[0]; s1.rings = [s1.rings[0], rect(0.9, 0.9, 2.1, 2.1).reverse()];
    const c = floorCoverage(arch, spaces)!;
    expect(c.pieces.map((p) => p.kind)).toEqual(['void']);
    expect(c.uncoveredArea).toBeLessThan(0.01);
  });
  it('an opening in the outer wall does not open the footprint', () => {
    const { arch, spaces } = plan();
    const i = arch.bodies.findIndex((b) => b.id === 'W0');
    arch.bodies.splice(i, 1, wall([0, 0], [4, 0], 'W0a'), wall([5, 0], [30, 0], 'W0b'));
    const door: ArchOpening = { id: 'O1', type: 'door', a: [4.1, 0], b: [4.9, 0], width: 0.8, thickness: T, closed: false, symbols: [], basis: 'swing' };
    const open = floorCoverage(arch, spaces.filter((s) => s.id !== 'S1'))!;
    expect(open.uncoveredArea).toBeLessThan(0.01);   // without the door the missing room leaks to the outside unseen
    expect(open.footprintArea).toBeLessThan(without().footprintArea - area('S1') + 0.5);
    arch.openings.push(door);
    const c = floorCoverage(arch, spaces.filter((s) => s.id !== 'S1'))!;
    expect(c.footprintArea).toBeCloseTo(without().footprintArea, 1);
    expect(c.uncoveredArea).toBeCloseTo(area('S1'), 1);
  });
});
