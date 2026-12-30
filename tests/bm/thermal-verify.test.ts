import { describe, it, expect, beforeAll } from 'vitest';
import * as W from 'web-ifc';
import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { verifyThermal } from '../../src/lib/bm/thermal/verify';
import { IFC_MODEL, ifc } from './ifc-writer';

let api: any;
beforeAll(async () => { api = new (W as any).IfcAPI(); await api.Init(); }, 60000);
const build = (text: string) => {
  const raw = readIfc(W as any, api, new TextEncoder().encode(text), 'm.ifc');
  const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior' };
  for (const f of raw.floors) ans.floors[f.key] = { ceilingHeight: 2.8 };
  return buildProject(coordinate([raw]), ans);
};
const failed = (r: ReturnType<typeof verifyThermal>) => r.checks.filter((c) => c.violations.length).map((c) => c.name + ': ' + c.violations.slice(0, 3).map((v) => v.what).join(', '));

describe('thermal invariants', () => {
  it('synthetic model (sloped roof, touching spaces, openings): every check holds', () => {
    const r = verifyThermal(build(IFC_MODEL));
    expect(failed(r)).toEqual([]);
    expect(r.checks.find((c) => c.name === 'reciprocity')!.examined).toBeGreaterThan(0);
  });
  it('double-height hall beside two stacked rooms: both sides of the partition cut at the same levels', () => {
    // hall A 7 m high on level 0; B (level 0) and C (level 1) against its east wall; D (level 1) beside C only, so C's
    // side of the partition has a break from its own neighbour that the hall's side must share
    const P = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const r = verifyThermal(build(ifc([
      { name: 'L0', elev: 0, spaces: [{ name: 'A', long: 'Hall', pts: P(0, 0, 6000, 8000), height: 7000 }, { name: 'B', long: 'Office', pts: P(6200, 0, 10000, 8000), height: 3300 }] },
      { name: 'L1', elev: 3500, spaces: [{ name: 'C', long: 'Office', pts: P(6200, 0, 10000, 5000), height: 2500 }, { name: 'D', long: 'Store', pts: P(6200, 5200, 10000, 8000), height: 3000 }] },
    ])));
    expect(failed(r)).toEqual([]);
  });
});
