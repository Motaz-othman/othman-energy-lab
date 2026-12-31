// Inferred divisions at a corridor junction (geometry overnight stage, 2027-01-01). Mechanism found on the Clinic first
// and second floors (1BC2/1BC3, 2CC3/2CC4): two corridors meet in an open junction with no wall between them; the solver
// must divide it with an implied cut. Single-flip local search kept whichever cut it activated first (removing it merges
// the names, adding the other alone makes an empty strip), so the division moved when unrelated corrections changed the
// separator order. The swap pass (cutSwap) exchanges it for the cheaper cut dividing the same region.
import { describe, it, expect, afterEach } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, lwpoly } from './dxf-writer';

type P = [number, number];
const poly = (pts: P[]) => lwpoly(pts, 'A-WALL');
const area = (R: P[]) => { let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
// corridor 101 (1.71 m wide) runs north from a 2.71 x 3.06 m junction; corridor 102 (1.71 m wide) runs west from it
const RAW = [
  poly([[-7120, -120], [2830, -120], [2830, 0], [-7120, 0]]), poly([[2710, 0], [2830, 0], [2830, 3180], [2710, 3180]]),
  poly([[1710, 3060], [2830, 3060], [2830, 3180], [1710, 3180]]), poly([[1710, 3060], [1830, 3060], [1830, 15120], [1710, 15120]]),
  poly([[-120, 15000], [1830, 15000], [1830, 15120], [-120, 15120]]), poly([[-120, 1710], [0, 1710], [0, 15120], [-120, 15120]]),
  poly([[-7120, 1710], [0, 1710], [0, 1830], [-7120, 1830]]), poly([[-7120, -120], [-7000, -120], [-7000, 1830], [-7120, 1830]]),
];
const TEXTS = [{ at: [850, 12000] as P, text: '101', layer: 'A-AREA-IDEN' }, { at: [850, 11500] as P, text: 'CORRIDOR', layer: 'A-AREA-IDEN' },
  { at: [-5000, 850] as P, text: '102', layer: 'A-AREA-IDEN' }, { at: [-5000, 400] as P, text: 'CORRIDOR', layer: 'A-AREA-IDEN' }];
const areas = (raw: string[]) => { const t = dxf({ units: 4, rooms: [], lines: [], raw, texts: TEXTS });
  const r: any = readDxf(t, 'c.dxf', 'c.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine: 'v2' } as any);
  const of = (n: string) => area(r.rooms.find((x: any) => x.labels.some((l: any) => l.text.split('\n')[0].trim() === n)).ring);
  return { a101: of('101'), a102: of('102'), total: r.rooms.reduce((s: number, x: any) => s + area(x.ring), 0) }; };

describe('inferred cut at a corridor junction', () => {
  afterEach(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  it('the cheaper implied cut divides the junction: corridor 102 stops at the face of corridor 101', () => {
    const r = areas(RAW);
    expect(r.a102).toBeCloseTo(7.0 * 1.71, 1);
    expect(r.a101).toBeCloseTo(1.71 * 11.94 + 2.71 * 3.06, 1);
  });
  it('the division does not depend on the order of the drawing entities', () => {
    const a = areas(RAW), b = areas([...RAW].reverse());
    expect(b.a101).toBeCloseTo(a.a101, 6); expect(b.a102).toBeCloseTo(a.a102, 6);
  });
  it('a purely internal division conserves the combined floor area (switch on and off)', () => {
    const on = areas(RAW); (globalThis as any).__BM_GEOM_OFF__ = 'cutSwap'; const off = areas(RAW);
    expect(on.total).toBeCloseTo(off.total, 6);
    expect(off.a102).not.toBeCloseTo(on.a102, 1);   // the frozen behaviour kept the costlier cut
  });
});

// an L corner of two equal corridors: the corner square can go to either; the division is uncertain and says so
describe('uncertain inferred division (divisionCheck)', () => {
  const L = [
    poly([[-120, -120], [6120, -120], [6120, 0], [-120, 0]]), poly([[6000, 0], [6120, 0], [6120, 1830], [6000, 1830]]),
    poly([[1710, 1710], [6120, 1710], [6120, 1830], [1710, 1830]]), poly([[1710, 1710], [1830, 1710], [1830, 6120], [1710, 6120]]),
    poly([[-120, 6000], [1830, 6000], [1830, 6120], [-120, 6120]]), poly([[-120, -120], [0, -120], [0, 6120], [-120, 6120]]),
  ];
  const T = [{ at: [850, 5000] as P, text: '201', layer: 'A-AREA-IDEN' }, { at: [5000, 850] as P, text: '202', layer: 'A-AREA-IDEN' }];
  const warns = (raw: string[], texts: typeof TEXTS) => { const t = dxf({ units: 4, rooms: [], lines: [], raw, texts });
    const r: any = readDxf(t, 'u.dxf', 'u.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine: 'v2' } as any);
    return r.findings.filter((f: any) => f.code === 'division-uncertain').length; };
  it('an L corner of equal corridors (two equally supported cuts) is flagged', () => { expect(warns(L, T)).toBeGreaterThan(0); });
  it('a branch whose mouth lies in line with the faces on both sides is not flagged', () => { expect(warns(RAW, TEXTS)).toBe(0); });
});
