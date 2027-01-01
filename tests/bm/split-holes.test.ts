// Polygons with holes cut into simple rings for surfaces (build.ts splitHoles).
import { describe, it, expect } from 'vitest';
import { splitHoles } from '../../src/lib/bm/build';
import * as G from '../../src/lib/bm/geom';
import type { P2 } from '../../src/lib/bm/types';

const sq: P2[] = [[0, 0], [10, 0], [10, 10], [0, 10]], area = (l: P2[][]) => l.reduce((t, r) => t + Math.abs(G.signedArea(r)), 0);
describe('splitHoles', () => {
  it('keeps the area outside a hole', () => expect(area(splitHoles([sq, [[4, 4], [4, 6], [6, 6], [6, 4]]]))).toBeCloseTo(96, 3));
  it('ends on a sliver hole of no width instead of recursing without end', () => {
    expect(area(splitHoles([sq, [[5, 2], [5, 8], [5.0002, 8], [5.0002, 2]]]))).toBeCloseTo(100, 1);
    expect(area(splitHoles([sq, [[5, 2], [5, 8], [5, 5]]]))).toBeCloseTo(100, 3);
  });
});
