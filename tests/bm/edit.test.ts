// Drawing corrections (merge, split, vertex move/insert/remove, delete), replayed from the stored list on every build.
import { describe, it, expect } from 'vitest';
import { applyEdits, wallBetween, type Edit } from '../../src/lib/bm/arch/edit';
import type { RawRoom, P2 } from '../../src/lib/bm/types';
import * as G from '../../src/lib/bm/geom';

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const room = (id: string, ring: P2[], name?: string): RawRoom => ({ ref: { file: 'f', entity: id }, floorKey: 'F', ring, name,
  labels: name ? [{ text: name, at: G.centroid(ring), ref: 'T' + id, kind: 'name' }] : [] });
const area = (r: RawRoom) => Math.abs(G.signedArea(r.ring)) - (r.holes || []).reduce((a, h) => a + Math.abs(G.signedArea(h)), 0);
const merge = (a: string, b: string): Edit => ({ t: 1, op: 'merge', rooms: ['f|' + a, 'f|' + b] });

describe('merge', () => {
  it('joins rooms that touch', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 3)), room('B', rect(4, 0, 7, 3))], [merge('A', 'B')]);
    expect(r.applied).toBe(1); expect(r.rooms).toHaveLength(1);
    expect(area(r.rooms[0])).toBeCloseTo(21, 6);
  });
  it('joins rooms on either side of a 200 mm wall, taking in the wall between them only', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 3)), room('B', rect(4.2, 0, 7.2, 3))], [merge('A', 'B')]);
    expect(r.skipped).toEqual([]); expect(r.rooms).toHaveLength(1);
    expect(area(r.rooms[0])).toBeCloseTo(12 + 9 + 0.2 * 3, 6);          // the removed partition becomes floor
    expect(r.rooms[0].ring).toHaveLength(4);                             // one rectangle: no notch, no bulge
  });
  it('rooms of different depth: only the shared part of the wall is taken in', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 5)), room('B', rect(4.15, 1, 7, 3))], [merge('A', 'B')]);
    expect(r.rooms).toHaveLength(1);
    expect(area(r.rooms[0])).toBeCloseTo(20 + 2.85 * 2 + 0.15 * 2, 6);
  });
  it('angled wall (30°) of 250 mm', () => {
    const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
    const rot = (r: P2[]) => r.map(([x, y]) => [x * c - y * s, x * s + y * c] as P2);
    const r = applyEdits([room('A', rot(rect(0, 0, 4, 3))), room('B', rot(rect(4.25, 0, 7, 3)))], [merge('A', 'B')]);
    expect(r.rooms).toHaveLength(1);
    expect(area(r.rooms[0])).toBeCloseTo(12 + 2.75 * 3 + 0.25 * 3, 4);
  });
  it('rooms further apart than the partition limit are not merged, and the reason is reported', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 3)), room('B', rect(5, 0, 8, 3))], [merge('A', 'B')], 0.75);
    expect(r.applied).toBe(0); expect(r.rooms).toHaveLength(2);
    expect(r.skipped[0]).toMatch(/not next to each other/);
    expect(r.findings.some((f) => f.code === 'edit-skipped')).toBe(true);
  });
  it('rooms side by side but not facing (diagonal corner) are not bridged', () => {
    expect(wallBetween(rect(0, 0, 4, 3), rect(4.2, 3.2, 7, 6), 0.75)).toEqual([]);
  });
  it('names of both rooms are kept on the merged room', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 3), 'KITCHEN'), room('B', rect(4.2, 0, 7.2, 3), 'DINING')], [merge('A', 'B')]);
    expect(r.rooms[0].name).toMatch(/KITCHEN/); expect(r.rooms[0].name).toMatch(/DINING/);
  });
});

describe('split, vertices, delete and undo', () => {
  const base = () => [room('A', rect(0, 0, 6, 4))];
  it('split by a line across the room gives two rooms with the full area', () => {
    const r = applyEdits(base(), [{ t: 1, op: 'split', room: 'f|A', a: [3, -0.1], b: [3, 4.1] }]);
    expect(r.rooms).toHaveLength(2);
    expect(r.rooms.map(area).reduce((a, b) => a + b, 0)).toBeCloseTo(24, 6);
    expect(r.rooms.map((x) => x.ref.entity).sort()).toEqual(['A~1', 'A~2']);
  });
  it('a line that does not cross the room is refused', () => {
    const r = applyEdits(base(), [{ t: 1, op: 'split', room: 'f|A', a: [1, 1], b: [2, 2] }]);
    expect(r.applied).toBe(0); expect(r.rooms).toHaveLength(1);
  });
  it('vertex move, insert and remove recalculate the outline; a self-crossing result is refused', () => {
    const moved = applyEdits(base(), [{ t: 1, op: 'move', room: 'f|A', ring: 0, i: 2, to: [7, 4], anchor: [6, 4] }]);
    expect(area(moved.rooms[0])).toBeCloseTo(26, 6);
    const ins = applyEdits(base(), [{ t: 1, op: 'insert', room: 'f|A', ring: 0, i: 1, at: [6.5, 2], anchor: [6, 0], next: [6, 4] }]);
    expect(ins.rooms[0].ring).toHaveLength(5); expect(area(ins.rooms[0])).toBeCloseTo(25, 6);
    const rem = applyEdits(base(), [{ t: 1, op: 'remove', room: 'f|A', ring: 0, i: 2, anchor: [6, 4] }]);
    expect(rem.rooms[0].ring).toHaveLength(3); expect(area(rem.rooms[0])).toBeCloseTo(12, 6);
    const bad = applyEdits(base(), [{ t: 1, op: 'move', room: 'f|A', ring: 0, i: 2, to: [3, -2], anchor: [6, 4] }]);
    expect(bad.applied).toBe(0); expect(bad.skipped[0]).toMatch(/cross itself/);
  });
  it('a stored correction whose vertex no longer exists is skipped, never applied to another point', () => {
    const r = applyEdits(base(), [{ t: 1, op: 'move', room: 'f|A', ring: 0, i: 2, to: [7, 4], anchor: [9, 9] }]);
    expect(r.applied).toBe(0); expect(r.skipped[0]).toMatch(/vertex changed/);
  });
  it('delete removes the room; undo (the list without its last entry) restores it', () => {
    const edits: Edit[] = [{ t: 1, op: 'split', room: 'f|A', a: [3, -0.1], b: [3, 4.1] }, { t: 2, op: 'delete', room: 'f|A~2' }];
    expect(applyEdits(base(), edits).rooms).toHaveLength(1);
    expect(applyEdits(base(), edits.slice(0, -1)).rooms).toHaveLength(2);
    expect(applyEdits(base(), []).rooms).toHaveLength(1);
  });
  it('replay is deterministic', () => {
    const edits: Edit[] = [{ t: 1, op: 'split', room: 'f|A', a: [3, -0.1], b: [3, 4.1] }, merge('A~1', 'A~2')];
    const a = applyEdits(base(), edits), b = applyEdits(base(), edits);
    expect(a.rooms).toEqual(b.rooms); expect(area(a.rooms[0])).toBeCloseTo(24, 6);
  });
});

describe('add (uncovered floor area made a room)', () => {
  const add = (ring: P2[], k = 'X'): Edit => ({ t: 1, op: 'add', room: 'F|added-' + k, floorKey: 'F', ring });
  it('adds a room over area no room covers', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 3)), room('B', rect(6, 0, 9, 3))], [add(rect(4, 0, 6, 3))]);
    expect(r.applied).toBe(1); expect(r.rooms).toHaveLength(3);
    const n = r.rooms.find((x) => x.ref.entity === 'added-X')!; expect(n.ref.file).toBe('F'); expect(area(n)).toBeCloseTo(6, 6); expect(n.name).toBeUndefined();
  });
  it('refuses an area that overlaps rooms, a sliver, and a repeat', () => {
    const r = applyEdits([room('A', rect(0, 0, 4, 3))], [add(rect(2, 0, 6, 3), 'a'), add(rect(5, 0, 5.2, 1), 'b'), add(rect(4, 0, 6, 3), 'c'), add(rect(4, 0, 6, 3), 'c')]);
    expect(r.applied).toBe(1); expect(r.skipped).toEqual(['add: the area overlaps rooms already there', 'add: the outline is not a valid room', 'add: room already added']);
  });
});
