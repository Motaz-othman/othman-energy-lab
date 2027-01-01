// A window set in the outer leaf of an external wall drawn as two leaves (geometry stage, 2027-01-01).
// Mechanism established on the Clinic second floor (2C02, 2B18) and first floor (1B02): the inner leaf has a wider gap
// with no symbol; it was closed as "a gap in an external wall" (evidence for a boundary), so the room stopped at the inner
// face and lost the reveal up to the window. The reveal correction reads that gap as the mouth of the window's reveal.
// The v1 engine (the fallback) is unchanged.
import { describe, it, expect, afterEach } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, lwpoly } from './dxf-writer';

type P = [number, number];
const rect = (x0: number, y0: number, x1: number, y1: number, layer = 'A-WALL') => lwpoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as P[], layer);
// room 101: 4.0 x 3.0 m inside (mm). North wall: inner leaf 124 mm with a 2.0 m gap against an outer leaf 200 mm with a
// 1.0 m window (two glass lines) centred on the inner gap (the leaves touch, as on the Clinic sheet)
const plan = () => dxf({
  units: 4, rooms: [], lines: [
    [[1500, 3200], [2500, 3200], 'A-GLAZ'], [[1500, 3250], [2500, 3250], 'A-GLAZ'],
  ],
  raw: [
    rect(-124, -124, 4124, 0), rect(-124, 0, 0, 3324), rect(4000, 0, 4124, 3324),
    rect(0, 3000, 1000, 3124), rect(3000, 3000, 4000, 3124),
    rect(0, 3124, 1500, 3324), rect(2500, 3124, 4000, 3324),
  ],
  texts: [{ at: [2000, 1500], text: '101\\POFFICE', layer: 'A-AREA-IDEN' }],
});
const room = (engine: 'v1' | 'v2') => { const t = plan(); const c: any = coordinate([readDxf(t, 'rev.dxf', 'rev.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine } as any)]);
  return c.rooms.find((r: any) => r.labels.some((l: any) => l.text.includes('101'))); };
const area = (r: any) => { const R = r.ring as P[]; let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };

describe('window in the outer leaf of a two-leaf external wall', () => {
  afterEach(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  it('v2: the room runs through the inner-leaf gap up to the window', () => {
    const r = room('v2'); expect(r).toBeTruthy();
    expect(area(r)).toBeGreaterThan(12.2);   // 12.0 m2 inside the inner leaf, plus the reveal
  });
  it('v2 with the correction switched off: the room stops at the inner leaf (the frozen behaviour)', () => {
    (globalThis as any).__BM_GEOM_OFF__ = 'reveal,fillFloor';
    const r = room('v2'); expect(r).toBeTruthy();
    expect(area(r)).toBeLessThan(12.1);
  });
  it('v1 is not affected by the correction', () => {
    const a = area(room('v1'));
    (globalThis as any).__BM_GEOM_OFF__ = 'all';
    expect(area(room('v1'))).toBeCloseTo(a, 6);
  });
});
