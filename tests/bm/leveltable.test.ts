// Floor levels printed on plan sheets (interpret/leveltable.ts). Synthetic texts only.
import { describe, it, expect } from 'vitest';
import { sheetLevels } from '../../src/lib/bm/interpret/leveltable';
import { coordinate, floorOrder, floorName } from '../../src/lib/bm/coordinate';
import { resolveFloors } from '../../src/lib/bm/build';

const schedule = (turned: boolean) => { const rows: [string, string, string][] = [['FLOOR', 'FFL', 'SSL'], ['5TH FLOOR', '+20.000M', '+19.925M'], ['6TH FLOOR', '+23.800M', '+23.725M'], ['7TH FLOOR', '+27.600M', '+27.525M']];
  return rows.flatMap((r, i) => r.map((str, c) => (turned ? { str, x: 200 + 24 * i, y: 100 + 80 * c + (i ? 6 : 0) } : { str, x: 100 + 80 * c + (i ? 6 : 0), y: 900 - 24 * i }))); };

describe('levels printed on a plan', () => {
  it('reads the FFL column of a schedule, upright or turned with the sheet', () => {
    for (const t of [false, true]) { const m = sheetLevels(schedule(t), 'a.pdf', 'Level 5 to 7');
      expect(m.map((x) => x.elevation)).toEqual([20, 23.8, 27.6]); expect(m.map((x) => floorOrder(x.name))).toEqual([5, 6, 7]); }
  });
  it('without a schedule takes the finished level printed most often, not the structural one', () => {
    const at = (str: string, x: number, y: number) => ({ str, x, y });
    const m = sheetLevels([at('F.F.L', 10, 10), at('+4.200', 2, 8), at('F.F.L', 300, 10), at('+4.200', 292, 8), at('F.F.L', 500, 10), at('+4.050', 492, 8), at('S.S.L', 10, 60), at('+4.100', 2, 58)], 'a.pdf', 'First floor plan');
    expect(m).toHaveLength(1); expect(m[0].elevation).toBe(4.2);
  });
  it('gives nothing when the sheet prints no level or names no floor', () => {
    expect(sheetLevels([{ str: 'BEDROOM', x: 0, y: 0 }], 'a.pdf', 'First floor')).toEqual([]);
    expect(sheetLevels([{ str: 'F.F.L', x: 10, y: 10 }, { str: '+4.200', x: 2, y: 8 }], 'a.pdf', 'plan')).toEqual([]);
  });
  it('a podium level is not the level of the same number', () => {
    expect(floorOrder('ARC-103-PODIUM LEVEL 1 OVERALL')).toBeCloseTo(0.51); expect(floorName(0.51, '')).toBe('Podium 1');
    expect(floorOrder('ARC-108-LEVEL 1 - AMENITIES')).toBe(1);
  });
});

describe('podium storeys', () => {
  const build = (names: [string, number][]) => { const room = (k: string) => ({ ref: { file: k, entity: 'a' }, floorKey: k, ring: [[0, 0], [5, 0], [5, 5], [0, 5]], name: 'STORE' });
    const c = coordinate([{ floors: [], rooms: names.map(([k]) => room(k)), openings: [], findings: [], drawing: [], sources: [], levelMarks: names.map(([name, elevation]) => ({ name, elevation, ref: { file: name, entity: 'level mark', note: '' } })) } as any]);
    return resolveFloors(c.floors, { floors: {} } as any).floors; };
  it('storey heights follow the printed levels', () => {
    const f = build([['GROUND', 0], ['PODIUM LEVEL 1', 8], ['PODIUM LEVEL 2', 11.5], ['LEVEL 1', 15]]);
    expect(f.map((x) => x.floorToFloor)).toEqual([8, 3.5, 3.5, 3.6]); expect(f.map((x) => x.st.floorToFloor).slice(0, 3)).toEqual(['extracted', 'extracted', 'extracted']);
  });
  it('podium plans left out of the upload do not make one tall storey', () => {
    const f = build([['GROUND', 0], ['PODIUM LEVEL 1', 8], ['LEVEL 1', 26]]);
    expect(f[1].floorToFloor).toBe(3.6); expect(f[1].st.floorToFloor).toBe('assumed'); expect(f[1].missingAbove).toBe(true);
  });
});
