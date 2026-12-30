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
  it('a corner used by one cut still starts the next cut in the piece it now bounds', () => {
    // 8 x 10 enclosure with a neighbouring room taking its top-left 4 x 4: three tags need both continuations of that
    // room's corner (its bottom face and its right face); after the first cut the corner lies on the cut, not at a corner
    const ring: P2[] = [[0, 0], [8, 0], [8, 10], [4, 10], [4, 6], [0, 6]];
    const parts = partitionByCuts([ring], [[6, 8], [2, 3], [6, 3]])!;
    expect(parts).toHaveLength(3);
    expect(parts.map((p) => +G.ringsArea(p.rings).toFixed(2)).sort((x, y) => x - y)).toEqual([16, 24, 24]);
  });
  it('a plain rectangle with two tags is not divided', () => {
    expect(partitionByCuts([[[0, 0], [10, 0], [10, 6], [0, 6]]], [[2, 3], [8, 3]])).toBeNull();
  });
  it('a cut that would leave a part without a tag is refused', () => {
    const parts = partitionByCuts([stub], [[2.5, 4], [2.5, 1]]);
    expect(parts).toBeNull();
  });
});

// brief section 4: the cut is chosen on the evidence, not on length alone; the undivided enclosure stays a candidate
describe('evidence-based partitioning', () => {
  // 10 x 6; stub 1 hangs from the north wall at x = 2 down to y = 1 (continuation 1 m); stub 2 rises from the south
  // wall at x = 6 up to y = 4 (continuation 2 m). Tag A at x = 1, tag B at x = 8.
  const ring: P2[] = [[0, 0], [5.95, 0], [5.95, 4], [6.05, 4], [6.05, 0], [10, 0], [10, 6], [2.05, 6], [2.05, 1], [1.95, 1], [1.95, 6], [0, 6]];
  const tags: P2[] = [[1, 3], [8, 3]];
  const xs = (parts: any) => parts.map((p: any) => Math.round(G.ringsArea(p.rings)));
  it('without other evidence the shorter continuation divides', () => {
    const parts = partitionByCuts([ring], tags)!; expect(xs(parts).sort((a: number, b: number) => a - b)).toEqual([12, 47]);
  });
  it('a longer cut that matches the stated areas wins over a shorter one that makes the wrong rooms', () => {
    const parts = partitionByCuts([ring], tags, { areas: [36, 24] })!;
    const byTag = parts.map((p: any) => [p.tags[0], Math.round(G.ringsArea(p.rings))]).sort();
    expect(byTag).toEqual([[0, 35], [1, 24]]);
  });
  it('a cut that would leave a tagged sliver is not taken: the enclosure stays undivided', () => {
    // a stub from the west wall at y = 5.6 to x = 9: its continuation would leave a 0.35 m strip holding a tag
    const r2: P2[] = [[0, 0], [10, 0], [10, 6], [0, 6], [0, 5.65], [9, 5.65], [9, 5.55], [0, 5.55]];
    expect(partitionByCuts([r2], [[5, 5.8], [5, 2]])).toBeNull();
  });
});

describe('division through a column', () => {
  it('a wall stub whose line meets a column continues past the column to the far wall', () => {
    const ring: P2[] = [[0, 0], [10, 0], [10, 6], [5.05, 6], [5.05, 4.5], [4.95, 4.5], [4.95, 6], [0, 6]];
    const column: P2[] = [[4.8, 2.8], [4.8, 3.2], [5.2, 3.2], [5.2, 2.8]];   // island, clockwise
    const p = partitionByCuts([ring, column], [[2, 3], [8, 3]]);
    expect(p).not.toBeNull();
    const a = p!.map((x) => G.ringsArea(x.rings)).sort((x, y) => x - y);
    expect(a[0]).toBeGreaterThan(28); expect(a[1]).toBeLessThan(31.5);
    expect(a[0] + a[1]).toBeCloseTo(60 - 0.15 - 0.16, 1);
  });
});
