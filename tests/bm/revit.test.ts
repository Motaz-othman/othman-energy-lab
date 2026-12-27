// Revit route: the model is read from a gbXML or IFC export (RVT is a closed format). Synthetic exports only.
import { describe, it, expect } from 'vitest';
import * as W from 'web-ifc';
import { readGbxml } from '../../src/lib/bm/gbxml';
import { readIfc } from '../../src/lib/bm/ifc';
import { ifc } from './ifc-writer';

type P3 = [number, number, number];
const loop = (pts: P3[]) => `<PolyLoop>${pts.map((p) => `<CartesianPoint>${p.map((c) => `<Coordinate>${c}</Coordinate>`).join('')}</CartesianPoint>`).join('')}</PolyLoop>`;
let sid = 0;
const surf = (type: string, spaces: string[], pts: P3[]) => `<Surface id="su${++sid}" surfaceType="${type}">${spaces.map((s) => `<AdjacentSpaceId spaceIdRef="${s}"/>`).join('')}<PlanarGeometry>${loop(pts)}</PlanarGeometry></Surface>`;
// a box space as Revit writes it: no ShellGeometry, the space is known only from the surfaces that name it (feet)
const box = (id: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => [
  surf(z0 === 0 ? 'SlabOnGrade' : 'InteriorFloor', [id], [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]]),
  surf('Roof', [id], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
  surf('ExteriorWall', [id], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
  surf('ExteriorWall', [id], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]),
  surf('ExteriorWall', [id], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]),
  surf('ExteriorWall', [id], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]),
].join('');
const gb = (spaces: string, surfaces: string) => `<?xml version="1.0" encoding="UTF-8"?>
<gbXML xmlns="http://www.gbxml.org/schema" version="0.37" lengthUnit="Feet" areaUnit="SquareFeet" volumeUnit="CubicFeet" useSIUnitsForResults="false">
<Campus id="cmp"><Location><CADModelAzimuth>0</CADModelAzimuth></Location><Building id="b1" buildingType="Office">
<BuildingStorey id="L1"><Name>Level 1</Name><Level>0</Level></BuildingStorey><BuildingStorey id="L2"><Name>Level 2</Name><Level>12</Level></BuildingStorey>
${spaces}</Building>${surfaces}</Campus></gbXML>`;

describe('gbXML from Revit (Use Room/Space Volumes, category Rooms)', () => {
  const xml = gb(
    `<Space id="sp1" conditionType="HeatedAndCooled" buildingStoreyIdRef="L1"><Name>101 Office</Name></Space>
     <Space id="sp2" conditionType="Unconditioned" buildingStoreyIdRef="L1"><Name>102 Store</Name></Space>
     <Space id="sp3" conditionType="HeatedAndCooled" buildingStoreyIdRef="L2"><Name>201 Office</Name></Space>`,
    box('sp1', 0, 0, 20, 15, 0, 10) + box('sp2', 20, 0, 30, 15, 0, 10) + box('sp3', 0, 0, 30, 15, 12, 22));
  const raw = readGbxml(xml, 'revit.xml', xml.length);
  it('reads every room from its surfaces, in metres, on its storey', () => {
    expect(raw.rooms.length).toBe(3);
    const r = (n: string) => raw.rooms.find((x) => x.number === n)!;
    const area = (x: any) => Math.abs(x.ring.reduce((s: number, p: number[], i: number, a: number[][]) => s + p[0] * a[(i + 1) % a.length][1] - a[(i + 1) % a.length][0] * p[1], 0) / 2);
    expect(area(r('101'))).toBeCloseTo(20 * 15 * 0.09290304, 4);
    expect(area(r('201'))).toBeCloseTo(30 * 15 * 0.09290304, 4);
    expect(r('101').name).toMatch(/Office/);
    expect(r('201').floorKey).toBe('L2');
    expect(raw.floors.find((f) => f.key === 'L1')!.floorToFloor).toBeCloseTo(12 * 0.3048, 6);
    expect(raw.conditions.sp2).toBe('unconditioned');
    expect(raw.findings.some((f) => f.severity === 'error')).toBe(false);
  });
  it('an export without rooms says how to export them', () => {
    const empty = gb('', '');
    const e = readGbxml(empty, 'empty.xml', empty.length);
    expect(e.rooms.length).toBe(0);
    const f = e.findings.find((x) => x.code === 'gbxml-nospaces')!;
    expect(f.severity).toBe('error');
    expect(f.message).toMatch(/Use Room\/Space Volumes/);
  });
});

describe('IFC from Revit', () => {
  it('an export without rooms (no IfcSpace) says how to export them', async () => {
    const api = new (W as any).IfcAPI();
    await api.Init();
    const raw = readIfc(W as any, api, new TextEncoder().encode(ifc([{ name: 'Level 1', elev: 0, spaces: [] }])), 'norooms.ifc');
    expect(raw.rooms.length).toBe(0);
    const f = raw.findings.find((x) => x.code === 'ifc-nospaces')!;
    expect(f.severity).toBe('error');
    expect(f.message).toMatch(/Space boundaries 1st Level/);
  }, 60000);
});
