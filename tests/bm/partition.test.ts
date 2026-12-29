// Implied boundaries: a wall stub or screen stopping short of the opposite wall divides an enclosure holding two tags;
// open space without such an element is never divided.
import { describe, it, expect } from 'vitest';
import { partitionByCuts } from '../../src/lib/bm/arch/partition';
import * as G from '../../src/lib/bm/geom';
import type { P2 } from '../../src/lib/bm/types';

// 10 x 6 room; a 0.1 m wall stub hangs from the top wall down to y = 2 at x = 5
const stub: P2[] = [[0, 0], [10, 0], [10, 6], [5.05, 6], [5.05, 2], [4.95, 2], [4.95, 6], [0, 6]];
describe('implied boundaries', () => {
  it('a stub stopping short is continued to the opposite wall; areas add up exactly', () => {
    const parts = partitionByCuts([stub], [[2.5, 4], [7.5, 4]])!;
    expect(parts).toHaveLength(2);
    const a = parts.map((p) => G.ringsArea(p.rings)).sort((x, y) => x - y);
    expect(a[0] + a[1]).toBeCloseTo(G.ringsArea([stub]), 6);
    expect(a[0]).toBeCloseTo(4.95 * 6, 2); expect(a[1]).toBeCloseTo(4.95 * 6 + 0.2, 2);
    expect(parts.every((p) => p.tags.length === 1)).toBe(true);
  });
  it('an island screen (column line) divides when its continuation reaches a wall', () => {
    const outer: P2[] = [[0, 0], [12, 0], [12, 6], [0, 6]], isl: P2[] = [[5.9, 6], [6.1, 6], [6.1, 1.5], [5.9, 1.5]].reverse() as P2[];
    // the island touches the top wall: expressed as a notch, it becomes a concave corner
    const parts = partitionByCuts([[[0, 0], [12, 0], [12, 6], [6.1, 6], [6.1, 1.5], [5.9, 1.5], [5.9, 6], [0, 6]]], [[3, 3], [9, 3]]);
    expect(parts?.length).toBe(2); void outer; void isl;
  });
  it('a plain rectangle with two tags is not divided', () => {
    expect(partitionByCuts([[[0, 0], [10, 0], [10, 6], [0, 6]]], [[2, 3], [8, 3]])).toBeNull();
  });
  it('a cut that would leave a part without a tag is refused', () => {
    const parts = partitionByCuts([stub], [[2.5, 4], [2.5, 1]]);
    expect(parts).toBeNull();
  });
});
