// Models holding several buildings: storeys without rooms (another building's levels) and spaces modelled as thin
// slabs (area placeholders) must not set the room heights.
import { describe, it, expect, beforeAll } from 'vitest';
import * as W from 'web-ifc';
import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { ifc } from './ifc-writer';

// the test writer works in millimetres
const sq = (x: number, y: number, s: number): [number, number][] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([a, b]) => [a * 1000, b * 1000] as [number, number]);
let api: any;
beforeAll(async () => { api = new (W as any).IfcAPI(); await api.Init(); }, 60000);
describe('IFC storeys and thin spaces', () => {
  it('leaves out storeys without rooms and takes a thin space\'s height from its storey', () => {
    const text = ifc([
      { name: 'GROUND', elev: 0, spaces: [{ name: 'G01', long: 'Hub', pts: sq(0, 0, 10), height: 150 }, { name: 'G02', long: 'Plant', pts: sq(10, 0, 10), height: 4000 }] },
      { name: 'BOOTH GROUND', elev: 150, spaces: [] },
      { name: 'LEVEL 1', elev: 4500, spaces: [{ name: '101', long: 'Office', pts: sq(0, 0, 10), height: 3000 }] },
    ]);
    const r: any = readIfc(W as any, api, new TextEncoder().encode(text), 'm.ifc');
    expect(r.floors.map((f: any) => f.name)).toEqual(['GROUND', 'LEVEL 1']);
    expect(r.floors[0].floorToFloor).toBeCloseTo(4.5, 6);
    expect(r.findings.some((f: any) => f.code === 'ifc-empty-storeys')).toBe(true);
    expect(r.findings.some((f: any) => f.code === 'ifc-thin-space')).toBe(true);
    const p = buildProject(coordinate([r]), emptyAnswers());
    const hub = p.building.spaces.find((s) => s.number === 'G01')!, plant = p.building.spaces.find((s) => s.number === 'G02')!;
    expect(hub.top.kind === 'flat' && hub.top.z - hub.z0).toBeCloseTo(4.5, 6);
    expect(plant.top.kind === 'flat' && plant.top.z - plant.z0).toBeCloseTo(4, 6);
  });
  it('keeps every storey of an ordinary model', () => {
    const text = ifc([{ name: 'L0', elev: 0, spaces: [{ name: 'A', long: 'A', pts: sq(0, 0, 5), height: 3000 }] }, { name: 'L1', elev: 3500, spaces: [{ name: 'B', long: 'B', pts: sq(0, 0, 5), height: 3000 }] }]);
    const r: any = readIfc(W as any, api, new TextEncoder().encode(text), 'm.ifc');
    expect(r.floors.map((f: any) => f.name)).toEqual(['L0', 'L1']);
    expect(r.findings.some((f: any) => f.code === 'ifc-empty-storeys' || f.code === 'ifc-thin-space')).toBe(false);
  });
});
