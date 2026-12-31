// Fixtures on an unnamed layer next to walls found by geometry (geometry overnight stage, 2027-01-01). Mechanism from the
// BFP "opaque" variants (every layer name meaningless): the fixtures layer (counters, cabinets, 61-76 % paired lines at
// 0.04-0.08 and 0.45-0.61 m) was read as a second wall layer, so counters divided rooms (TP-01 BATH 1 0.6 m2, 12/21
// rooms). With no named walls, a further layer paired less than walls is walls only if its main thickness is one of the
// first wall layer's thicknesses. A second real wall layer (paired like walls) is still taken. Switch: fixtureLayer.
import { describe, it, expect, afterEach } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, lwpoly, line } from './dxf-writer';

type P = [number, number];
const rect = (x0: number, y0: number, x1: number, y1: number, layer: string) => lwpoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as P[], layer);
// three rooms 6 x 6 m in an 18 x 6 m plan: exterior walls 100 mm on L1; the two partitions on L1 or (second test) 250 mm
// walls on L9, each with a 900 mm doorway
const part = (x: number, t: number, layer: string) => [rect(x, 0, x + t, 2500, layer), rect(x, 3400, x + t, 6000, layer)];
const base = (inner: 'L1' | 'L9') => [rect(-100, -100, 18100, 0, 'L1'), rect(-100, 6000, 18100, 6100, 'L1'), rect(-100, 0, 0, 6000, 'L1'), rect(18000, 0, 18100, 6000, 'L1'),
  ...(inner === 'L1' ? [...part(6000, 100, 'L1'), ...part(12000, 100, 'L1')] : [...part(6000, 250, 'L9'), ...part(12000, 250, 'L9')])];
// fittings in room 101 on L4: a 600 mm deep worktop with cabinet sides 40 mm apart, and single lines (a sink, a
// tap run, a hatch): about 70 % of the layer's length in pairs, at depths that are no wall thickness
const counter = [line([400, 5400], [5600, 5400], 'L4'), line([400, 6000], [5600, 6000], 'L4'),
  line([2500, 300], [2500, 2800], 'L4'), line([2540, 300], [2540, 2800], 'L4'), line([4500, 300], [4500, 2800], 'L4'), line([4545, 300], [4545, 2800], 'L4'),
  line([400, 5400], [400, 6000], 'L4'), line([400, 300], [3600, 300], 'L4'), line([1000, 1000], [2000, 2000], 'L4'), line([3000, 3500], [5000, 4200], 'L4'), line([600, 4000], [2300, 4900], 'L4')];
const texts = [{ at: [3000, 2000] as P, text: '101', layer: 'L8' }, { at: [9000, 2000] as P, text: '102', layer: 'L8' }, { at: [15000, 2000] as P, text: '103', layer: 'L8' }];
const read = (raw: string[]) => { const t = dxf({ units: 4, rooms: [], lines: [], raw, texts });
  return readDxf(t, 'o.dxf', 'o.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine: 'v2' } as any) as any; };
const roomArea = (r: any, n: string) => { const x = r.rooms.find((q: any) => q.labels.some((l: any) => l.text.split('\n')[0].trim() === n)); if (!x) return 0;
  const R = x.ring as P[]; let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
const role = (r: any, l: string) => (Array.isArray(r.arch) ? r.arch[0] : r.arch)?.layers?.find((x: any) => x.name === l)?.role;

const pair = (r: any, l: string) => (Array.isArray(r.arch) ? r.arch[0] : r.arch)?.layers?.find((x: any) => x.name === l)?.pairShare;
describe('fixtures next to walls found by geometry', () => {
  afterEach(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  it('a fixtures layer paired at non-wall depths is not read as walls; the rooms keep their full area', () => {
    const r = read([...base('L1'), ...counter]);
    expect(role(r, 'L1')).toBe('wall');
    expect(pair(r, 'L4')).toBeGreaterThan(0.6); expect(pair(r, 'L4')).toBeLessThan(0.85);
    expect(role(r, 'L4')).not.toBe('wall');
    expect(roomArea(r, '101')).toBeCloseTo(36, 0);
  });
  it('a second real wall layer of another thickness (paired like walls) is still read as walls', () => {
    const r = read([...base('L9'), ...counter]);
    expect(role(r, 'L9')).toBe('wall');
    expect(roomArea(r, '102')).toBeCloseTo(5.75 * 6, 0);
  });
});
describe('fixtures next to walls: switched off', () => {
  afterEach(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  it('with fixtureLayer off, the fixtures layer is read as walls (the frozen behaviour)', () => {
    (globalThis as any).__BM_GEOM_OFF__ = 'fixtureLayer';
    expect(role(read([...base('L1'), ...counter]), 'L4')).toBe('wall');
  });
});
