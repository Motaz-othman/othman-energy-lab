import { describe, expect, it } from 'vitest';
import { affectedRooms, clip, describeGeometry, describeValues, geometryApplied, nearestRoom, plainReply, sameArea, valuesApplied } from '../../src/lib/bm/corrections';

const sq = (x: number, y: number, w = 4, h = 4) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [number, number][];
const room = (id: string, number: string, r: any, o: any = {}) => ({ id, number, name: '', floorId: 'F1', rings: [r], floorArea: 16, category: 'office', conditioning: 'ac', clearHeight: 3, ...o }) as any;
const model = (...spaces: any[]) => ({ building: { spaces } }) as any;

describe('correction cards', () => {
  it('words the geometry proposals', () => {
    expect(describeGeometry({ label: 'add a room of 1.5 m²' }, 'A12')).toEqual({ title: 'Add missing room', text: 'Uncovered area at A12 · 1.5 m²' });
    expect(describeGeometry({ label: 'divide A3 into 3 rooms along 2 wall lines' })).toEqual({ title: 'Split room A3', text: 'Divide along two existing walls to create three rooms.' });
    expect(describeGeometry({ label: 'something else', message: 'why' })).toEqual({ title: 'Something else', text: 'why' });
  });
  it('words a room value with the present and the proposed value', () => {
    const m = new Map([['a', room('a', 'A1', sq(0, 0))]]);
    expect(describeValues({ targets: ['a'], change: { clearHeight: 2.7 } }, m)).toEqual({ title: 'Change clear height of A1', text: '3.00 m → 2.70 m' });
    expect(describeValues({ targets: ['a'], change: { conditioning: 'ventilated' } }, m).text).toBe('Air-conditioned → Ventilation only');
  });
  it('knows when nothing is left to apply', () => {
    const m = new Map([['a', room('a', 'A1', sq(0, 0))]]);
    expect(valuesApplied({ targets: ['a'], change: { conditioning: 'ac' } }, m)).toBe(true);
    expect(valuesApplied({ targets: ['a'], change: { conditioning: 'excluded' } }, m)).toBe(false);
    expect(valuesApplied({ targets: ['gone'], change: { conditioning: 'ac' } }, m)).toBe(false);
    expect(geometryApplied({ issue: 'i', candidate: 'c', change: { edits: [{ op: 'delete', room: 'f|1' }] } }, { edits: [] })).toBe(false);
  });
  it('finds the room beside an area and the same area proposed twice', () => {
    expect(nearestRoom(sq(4, 0), [room('a', 'A1', sq(0, 0)), room('b', 'B1', sq(30, 0))])).toBe('A1');
    expect(sameArea(sq(0, 0), sq(0.1, 0))).toBe(true); expect(sameArea(sq(0, 0), sq(9, 0))).toBe(false);
  });
  it('reports only the outlines a change alters, whatever corner a ring starts at', () => {
    const a = room('a', 'A1', sq(0, 0)), b = room('b', 'B1', sq(4, 0)), r = sq(0, 0);
    const d = affectedRooms(model(a), model(room('a', 'A1', [...r.slice(2), ...r.slice(0, 2)]), b))!;
    expect(d.rings).toHaveLength(1); expect(d.gone).toHaveLength(0); expect(d.rooms).toEqual([1, 2]); expect(d.area).toEqual([16, 32]);
    expect(affectedRooms(model(a), model(a))).toBeNull();
  });
  it('shortens text on a word and removes the cost tail', () => {
    expect(clip('one two three', 9)).toBe('one two…');
    expect(plainReply('Done. · some-model, US$0.0012')).toBe('Done.');
  });
});
