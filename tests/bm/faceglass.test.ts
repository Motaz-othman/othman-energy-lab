// Glazing read from a façade line class of a PDF (arch/faceglass.ts). Synthetic plans only.
import { describe, it, expect } from 'vitest';
import { glazing } from '../../src/lib/bm/arch/faceglass';
import type { ClassSeg } from '../../src/lib/bm/arch/faceread';
import type { P2 } from '../../src/lib/bm/types';

const rooms: P2[][] = [0, 5.2, 10.4].map((x) => [[x, 0], [x + 5, 0], [x + 5, 6], [x, 6]]);
const wall = (y: number): ClassSeg[] => rooms.map((r) => ({ a: [r[0][0], y] as P2, b: [r[1][0], y] as P2, cls: 'wall' }));
// glazing 3 m long in the middle of the south wall of each room, in panes of 1 m: two faces and a mullion at every pane
function facade(mullions: boolean): ClassSeg[] {
  const s: ClassSeg[] = [];
  for (const r of rooms) for (let k = 0; k < 3; k++) { const x = r[0][0] + 1 + k; for (const y of [0, -0.2]) s.push({ a: [x + 0.02, y], b: [x + 0.98, y], cls: 'glass' }); if (mullions) s.push({ a: [x + 0.02, 0], b: [x + 0.02, -0.2], cls: 'wall' }, { a: [x + 0.98, 0], b: [x + 0.98, -0.2], cls: 'wall' }); }
  return s;
}
const width = (w: { a: P2; b: P2 }) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]);

describe('façade glazing of a PDF', () => {
  it('reads one window per glazed bay with its width, on the external edge of its room', () => {
    const g = glazing([...wall(0), ...wall(6), ...facade(true)], rooms)!;
    expect(g.cls).toBe('glass'); expect(g.windows).toHaveLength(3);
    for (const w of g.windows) { expect(width(w)).toBeCloseTo(2.96, 2); expect(w.a[1]).toBeCloseTo(0, 6); }
  });
  it('an outer wall face drawn in its own class, without mullions, is not glazing', () => {
    expect(glazing([...wall(0), ...wall(6), ...facade(false)], rooms)).toBeNull();
  });
  it('a class that also runs inside the rooms is not glazing', () => {
    const inside: ClassSeg[] = [{ a: [2.5, 1], b: [2.5, 5], cls: 'glass' }];
    expect(glazing([...wall(0), ...wall(6), ...facade(true), ...inside], rooms)).toBeNull();
  });
  it('a door in the façade keeps its own width', () => {
    const g = glazing([...wall(0), ...wall(6), ...facade(true)], rooms, [{ a: [2, 0], b: [3, 0] }])!;
    expect(g.windows.map((w) => +width(w).toFixed(1)).sort()).toEqual([1, 1, 3, 3]);
  });
});
