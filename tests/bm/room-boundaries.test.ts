// Room boundary corrections (accuracy stage, 2026-12-31), causes established on the Clinic reference drawing:
// (1) an opening through a pier drawn as three leaves left three parallel gaps; the side tests found the cavities between
//     leaves instead of the two spaces, so the gaps stayed closed and the bays of one room became unnamed rooms;
// (2) a cavity between two wall leaves (about 0.4 m wide, too long for the area rule) became an unnamed room.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf } from './dxf-writer';

type P = [number, number];
const W = 'A-WALL', L = (a: P, b: P): [P, P, string] => [a, b, W];
const R = (x0: number, y0: number, x1: number, y1: number): [P, P, string][] => [L([x0, y0], [x1, y0]), L([x1, y0], [x1, y1]), L([x1, y1], [x0, y1]), L([x0, y1], [x0, y0])];
const shell = [...R(-200, -200, 10200, 0), ...R(-200, 6000, 10200, 6200), ...R(-200, 0, 0, 6000), ...R(10000, 0, 10200, 6000)];
const build = (text: string, n: string) => {
  const c = coordinate([readDxf(text, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2' } as any)]);
  const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { [n]: { elevation: 0, floorToFloor: 3, ceilingHeight: 3 } } } as Answers;
  return buildProject(c, a);
};

describe('room boundaries', () => {
  it('a 4 m opening through a pier line drawn as three leaves joins the bay to its room', () => {
    // three 50 mm leaves 50 mm apart at x = 4.9-5.15 m, each with the same 4 m gap (y 1-5 m); one label, west of them
    const leaves = [4900, 5000, 5100].flatMap((x) => [...R(x, 0, x + 50, 1000), ...R(x, 5000, x + 50, 6000)]);
    const p = build(dxf({ units: 4, rooms: [], lines: [...shell, ...leaves], texts: [{ at: [2500, 3000], text: '101\\PWAITING', layer: 'A-AREA-IDEN' }] }), 'bay.dxf');
    expect(p.building.spaces).toHaveLength(1);
    expect(p.building.spaces[0].floorArea).toBeGreaterThan(58);
  });
  it('a 0.4 m cavity between two wall leaves is not a room', () => {
    const p = build(dxf({ units: 4, rooms: [], lines: [...shell, ...R(0, 2900, 10000, 3000), ...R(0, 3400, 10000, 3500)],
      texts: [{ at: [5000, 1500], text: '101\\POFFICE', layer: 'A-AREA-IDEN' }, { at: [5000, 4700], text: '102\\POFFICE', layer: 'A-AREA-IDEN' }] }), 'cav.dxf');
    expect(p.building.spaces).toHaveLength(2);
    expect(p.building.spaces.every((s) => s.floorArea > 20)).toBe(true);
  });
});
