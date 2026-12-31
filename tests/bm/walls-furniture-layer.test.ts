// Walls drawn on a layer named for furniture (geometry overnight stage, 2027-01-01). The eight failed runs of the last
// assessment were the BFP "wallfurn" variants: no wall layer by name or geometry, so no model. With no wall layer at
// all, a bounded second reading tries the furniture-named layers as walls (strongest wall pattern, then closed outlines;
// at most two) and keeps a reading only when it encloses the room labels in rooms of their own. Genuine furniture
// (outlines inside unlabelled space, no enclosure of the labels) is refused with a diagnostic. Switch: furnWalls.
import { describe, it, expect, afterEach } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, lwpoly } from './dxf-writer';

type P = [number, number];
const rect = (x0: number, y0: number, x1: number, y1: number, layer: string) => lwpoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as P[], layer);
// two rooms 4 x 3 m side by side, walls 120 mm, a 900 mm doorway between them
const walls = (layer: string) => [rect(-120, -120, 8240, 0, layer), rect(-120, 3000, 8240, 3120, layer), rect(-120, 0, 0, 3000, layer), rect(8120, 0, 8240, 3000, layer),
  rect(4000, 0, 4120, 1000, layer), rect(4000, 1900, 4120, 3000, layer)];
const texts = [{ at: [2000, 1500] as P, text: '101', layer: 'A-AREA-IDEN' }, { at: [6000, 1500] as P, text: '102', layer: 'A-AREA-IDEN' }];
const read = (raw: string[], engine: 'v1' | 'v2' = 'v2') => { const t = dxf({ units: 4, rooms: [], lines: [], raw, texts });
  return readDxf(t, 'f.dxf', 'f.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine } as any) as any; };

describe('walls on a furniture-named layer', () => {
  afterEach(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  it('with no wall layer at all, the furniture-named layer holding the walls is read as walls and says so', () => {
    const r = read(walls('A-FURN'));
    expect(r.rooms.length).toBe(2);
    expect(r.findings.some((f: any) => f.code === 'walls-misnamed-layer' && /A-FURN/.test(f.message))).toBe(true);
  });
  it('genuine furniture (desks and cabinets in no walls) is not read as walls: no rooms, an explicit diagnostic', () => {
    const furn: string[] = []; for (let i = 0; i < 12; i++) furn.push(rect(i * 1500, 0, i * 1500 + 1200, 600, 'A-FURN'), rect(i * 1500, 2000, i * 1500 + 1200, 2600, 'A-FURN'));
    const r = read(furn);
    expect(r.rooms.length).toBe(0);
    expect(r.findings.some((f: any) => f.code === 'no-walls' || f.code === 'not-a-plan')).toBe(true);
  });
  it('switched off (furnWalls) the frozen behaviour stands: no model, the no-walls error', () => {
    (globalThis as any).__BM_GEOM_OFF__ = 'furnWalls';
    const r = read(walls('A-FURN'));
    expect(r.rooms.length).toBe(0);
    expect(r.findings.some((f: any) => f.code === 'no-walls' || f.code === 'not-a-plan')).toBe(true);
  });
  it('v1 is unchanged', () => {
    const a = read(walls('A-FURN'), 'v1').rooms.length; (globalThis as any).__BM_GEOM_OFF__ = 'all';
    expect(read(walls('A-FURN'), 'v1').rooms.length).toBe(a);
  });
});
