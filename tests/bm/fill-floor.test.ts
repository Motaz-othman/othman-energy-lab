// Every enclosed area is a space and nothing inside the walls stays white (the engineer's rules, 2027-01-01): doors close
// with the wall, grid lines and loose lines do not cut a room, recesses belong to the room they open to.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf } from './dxf-writer';

type P = [number, number]; type Ln = [P, P, string];
const R = (x0: number, y0: number, x1: number, y1: number, l = 'A-WALL'): Ln[] => [[[x0, y0], [x1, y0], l], [[x1, y0], [x1, y1], l], [[x1, y1], [x0, y1], l], [[x0, y1], [x0, y0], l]];
const shell = [...R(-200, -200, 10200, 0), ...R(-200, 6000, 10200, 6200), ...R(-200, 0, 0, 6000), ...R(10000, 0, 10200, 6000)];
const T = (x: number, y: number, text: string) => ({ at: [x, y] as P, text, layer: 'A-AREA-IDEN' });
const rooms = (lines: Ln[], texts: ReturnType<typeof T>[]) => { const t = dxf({ units: 4, rooms: [], lines: [...shell, ...lines], texts } as any);
  const c: any = coordinate([readDxf(t, 'f.dxf', 'f.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine: 'v2' } as any)]);
  return c.rooms.map((r: any) => { let a = 0; r.ring.forEach((p: P, i: number) => { const q = r.ring[(i + 1) % r.ring.length]; a += p[0] * q[1] - q[0] * p[1]; }); return { a: Math.abs(a) / 2, name: r.name || '', text: (r.labels || []).map((l: any) => l.text).join(' ') }; }); };
const total = (r: { a: number }[]) => r.reduce((t, x) => t + x.a, 0);

describe('enclosed areas are filled', () => {
  it('a grid line through a room does not cut it', () => {
    const r = rooms([[[5000, -3000], [5000, 9000], 'A-GRID']], [T(2500, 3000, '101\\POFFICE')]);
    expect(r).toHaveLength(1); expect(r[0].a).toBeCloseTo(60, 0);
  });
  it('a loose line across a room with one label is ignored', () => {
    const r = rooms([[[5000, 0], [5000, 6000], 'A-MISC']], [T(2500, 3000, '101\\POFFICE')]);
    expect(r).toHaveLength(1); expect(r[0].a).toBeCloseTo(60, 0);
  });
  it('a wall between two rooms always separates them, also when one side has no label', () => {
    const r = rooms(R(4900, 0, 5100, 6000), [T(2500, 3000, '101\\POFFICE')]);
    expect(r).toHaveLength(2); expect(total(r)).toBeCloseTo(58.8, 0);
  });
  it('a recess without a door belongs to the room it opens to', () => {
    // a 1.5 x 1.5 m recess in the corner, open to the room through a 1.0 m gap
    const r = rooms([...R(8300, 4300, 8500, 6000), ...R(8500, 4300, 8700, 4500), ...R(9700, 4300, 10000, 4500)], [T(3000, 3000, '101\\POFFICE')]);
    expect(r).toHaveLength(1); expect(r[0].a).toBeGreaterThan(58);
  });
  it('a small enclosure without a label is kept as its own space', () => {
    const r = rooms([...R(8300, 4300, 8500, 6000), ...R(8500, 4300, 10000, 4500)], [T(3000, 3000, '101\\POFFICE')]);
    expect(r).toHaveLength(2); expect(Math.min(...r.map((x: any) => x.a))).toBeCloseTo(2.25, 1);
  });
});
