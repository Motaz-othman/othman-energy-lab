import { describe, it, expect } from 'vitest';
import { labelPoint, anchorsFor, placeLabels } from '../../src/lib/bm/labels';
import { pointInRings } from '../../src/lib/bm/geom';
import type { P2 } from '../../src/lib/bm/types';

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
describe('room labels', () => {
  it('label point lies inside L and U shaped rooms', () => {
    const L: P2[] = [[0, 0], [10, 0], [10, 1], [1, 1], [1, 10], [0, 10]];
    const U: P2[] = [[0, 0], [9, 0], [9, 9], [6, 9], [6, 3], [3, 3], [3, 9], [0, 9]];
    for (const r of [L, U]) expect(pointInRings(labelPoint([r]), [r])).toBe(true);
  });
  it('labels never overlap; zooming in shows more; the selected room is always labelled', () => {
    // a 20 x 20 grid of 3 m rooms
    const spaces = [] as any[];
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) spaces.push({ id: `r${i}-${j}`, number: String(100 + i * 20 + j), rings: [rect(i * 3, j * 3, i * 3 + 3, j * 3 + 3)], floorArea: 9 });
    const A = anchorsFor(spaces), all: [number, number, number, number] = [0, 0, 60, 60];
    const far = placeLabels(A, all, 0.2), near = placeLabels(A, [0, 0, 15, 15], 0.02);
    expect(far.length).toBeLessThan(spaces.length);
    const zoomedSet = placeLabels(A, all, 0.02);
    expect(zoomedSet.length).toBeGreaterThan(far.length);
    expect(near.length).toBeGreaterThan(0);
    const fs = 11 * 0.2, h = fs * 1.15;
    for (let i = 0; i < far.length; i++) for (let j = i + 1; j < far.length; j++) {
      const a = far[i], b = far[j], wa = fs * 0.6 * a.text.length + 3 * 0.2, wb = fs * 0.6 * b.text.length + 3 * 0.2;
      expect(Math.abs(a.at[0] - b.at[0]) >= (wa + wb) / 2 - 1e-9 || Math.abs(a.at[1] - b.at[1]) >= h - 1e-9).toBe(true);
    }
    const pinned = placeLabels(A, all, 0.5, { pinned: ['r7-7'] });
    expect(pinned[0].id).toBe('r7-7');
  });
  it('a room too small for its number at this zoom is not labelled until zoomed in', () => {
    const A = anchorsFor([{ id: 'c', number: 'B-0142', rings: [rect(0, 0, 0.8, 0.8)], floorArea: 0.64 }]);
    expect(placeLabels(A, [-5, -5, 5, 5], 0.05)).toHaveLength(0);
    expect(placeLabels(A, [-1, -1, 1, 1], 0.005)).toHaveLength(1);
  });
  it('5,000 rooms are placed quickly', () => {
    const spaces = [] as any[];
    for (let i = 0; i < 100; i++) for (let j = 0; j < 50; j++) spaces.push({ id: `r${i}-${j}`, number: String(i * 50 + j), rings: [rect(i * 4, j * 4, i * 4 + 4, j * 4 + 4)], floorArea: 16 });
    const A = anchorsFor(spaces), t0 = performance.now();
    for (let n = 0; n < 10; n++) placeLabels(A, [0, 0, 400, 200], 0.4);
    expect((performance.now() - t0) / 10).toBeLessThan(30);
  });
});
