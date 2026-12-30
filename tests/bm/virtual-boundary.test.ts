// Virtual boundaries preserved to gbXML (brief section 5). A 10 x 6 m room, 3 m storey; a 0.1 m wall stub hangs from
// the north wall down to y = 2 at x = 5; two room tags. The detector divides the enclosure along the stub's continuation:
// the 2 m from the stub end to the south wall is a functional division with no wall. It must carry no opaque area and
// no fictitious resistance (an Air opening over the whole interval), the 4 m physical stub stays an interior wall, and
// schedules, Excel and gbXML agree. Combined floor area 59.6 m², volume 178.8 m³ (flat 3 m model).
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate, translateFloor } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { checkGbxml } from '../../src/lib/bm/gbxml-check';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { STUB_PLAN as PLAN } from './fixture-stub';

const make = () => {
  const c = coordinate([readDxf(PLAN, 'stub.dxf', 'stub.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: PLAN.length })]);
  const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { 'stub.dxf': { elevation: 0, floorToFloor: 3, ceilingHeight: 3 } } } as Answers;
  return { c, a, p: buildProject(c, a) };
};
const walls = (p: any) => p.building.spaces.flatMap((s: any) => s.surfaces.filter((f: any) => f.kind === 'wall'));
const plan = (f: any) => Math.hypot(f.vertices[1][0] - f.vertices[0][0], f.vertices[1][1] - f.vertices[0][1]);

describe('virtual division from a wall stub (mandatory fixture)', () => {
  it('two rooms, 59.6 m² and 178.8 m³ combined', () => {
    const { p } = make();
    expect(p.building.spaces).toHaveLength(2);
    expect(p.building.spaces.reduce((t, s) => t + s.floorArea, 0)).toBeCloseTo(59.6, 3);
    expect(p.building.spaces.reduce((t, s) => t + s.enclosedVolume, 0)).toBeCloseTo(178.8, 2);
  });
  it('the 2 m open interval has zero opaque area on both sides; the 4 m stub stays a physical interior wall', () => {
    const { p } = make();
    const inner = walls(p).filter((f: any) => f.boundary === 'interior');
    const virt = inner.filter((f: any) => f.origin === 'virtual-division');
    expect(virt).toHaveLength(2);                                                  // one per side
    expect(new Set(virt.map((f: any) => f.physicalId)).size).toBe(1);            // shared interface
    for (const f of virt) {
      expect(plan(f)).toBeCloseTo(2, 2);
      expect(f.netArea).toBeCloseTo(0, 6);
      expect(f.openings).toEqual([]);
      expect(f.evidence).toMatchObject({ origin: 'virtual-division', inferred: true });
      expect(f.evidence.sourceRefs.length).toBeGreaterThan(0);
    }
    // physical totals count each shared interface once: the stub's two long faces (4 m each) are one 12 m² wall
    const phys = new Map<string, any>(); for (const f of inner) if (f.origin !== 'virtual-division') phys.set(f.physicalId, f);
    const stubFaces = [...phys.values()].filter((f: any) => Math.abs(plan(f) - 4) < 0.02);
    expect(stubFaces.length).toBeGreaterThanOrEqual(1);
    for (const f of stubFaces) expect(f.netArea).toBeCloseTo(12, 2);
    const opaqueInterior = [...new Map(inner.map((f: any) => [f.physicalId, f])).values()].reduce((t: number, f: any) => t + f.netArea, 0);
    expect(opaqueInterior).toBeLessThan(12 + 0.1 * 3 + 0.01);                     // stub faces and its 0.1 m end, nothing across the opening
  });
  it('gbXML: the open interval is an Air opening filling its surface; read-back and the independent check pass', () => {
    const { p } = make();
    const xml = exportGbxml(p).xml;
    expect(checkGbxml(xml).errors).toEqual([]);
    expect(verifyRoundTrip(p, xml).ok).toBe(true);
    // one Air surface (the shared interface, exported once), with both rooms adjacent and no construction
    const air = [...xml.matchAll(/<Surface id="[^"]*" surfaceType="Air"( constructionIdRef)?[^>]*>[\s\S]*?<\/Surface>/g)];
    expect(air).toHaveLength(1); expect(air[0][0]).toContain(`constructionIdRef="con-Air"`); expect(xml).toMatch(/<Construction id="con-Air"><Name>Air boundary<\/Name>/); expect(xml).not.toMatch(/con-Air"[^>]*>[^<]*<U-value/);
    expect([...air[0][0].matchAll(/AdjacentSpaceId/g)]).toHaveLength(2);
    expect(air[0][0]).not.toContain('<Opening');
    expect(exportGbxml(p).notes.map((n: any) => n.item)).toContain('Virtual divisions');
    // read-back: interior wall and air boundary areas agree separately
    const rows = verifyRoundTrip(p, xml).rows;
    expect(rows.find((r: any) => r.check === 'Air boundaries (m²)')).toMatchObject({ model: expect.closeTo(6, 2) });
  });
  it('the division survives a floor translation (as in an alignment)', () => {
    const { c, a } = make();
    const moved = structuredClone(c); translateFloor(moved, 'stub.dxf', 36.8, -4.2);
    const virt = walls(buildProject(moved, a)).filter((f: any) => f.origin === 'virtual-division');
    expect(virt).toHaveLength(2); for (const f of virt) expect(f.netArea).toBeCloseTo(0, 6);
  });
});
