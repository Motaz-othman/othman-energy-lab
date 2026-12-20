// Temporary OpenFOAM export restriction (2026-12-20): halls with different rack loads or extra heat sources are not exported.
import { describe, it, expect } from 'vitest';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { openFoamCase, foamExportRestriction } from '../src/lib/airflowsim/openfoam';
const model = (o: Partial<HallInput>) => buildModel({ ...DEFAULT_INPUT, ...o } as HallInput, 'quick');
describe('OpenFOAM export restriction', () => {
  it('uniform loads export as before', () => { const m = model({}); expect(foamExportRestriction(m)).toBeNull(); expect(openFoamCase(m)['0.orig/U']).toContain('rack_front_'); });
  it('uniform high density and failed units export as before', () => { expect(foamExportRestriction(model({ pRackKW: 20, qUnit: 20 }))).toBeNull(); expect(foamExportRestriction(model({ unitsOff: [0, 1] }))).toBeNull(); });
  it('a high-density cluster is refused', () => { const m = model({ qUnit: 12, rackKW: { 'R4-07': 30, 'R4-08': 30, 'R4-09': 30, 'R4-10': 30 } }); expect(foamExportRestriction(m)).toMatch(/4 rack\(s\) have a different load/); expect(() => openFoamCase(m)).toThrow(/does not yet support/); });
  it('a high-density first rack is refused', () => { expect(foamExportRestriction(model({ rackKW: { 'R1-01': 30 } }))).toMatch(/39 rack\(s\)/); });
  it('additional heat sources are refused', () => { const m = model({ equip: [{ name: 'PDU-A', kind: 'PDU', x: 1.0, y: 0.4, lx: 1.0, ly: 0.8, h: 2.0, kW: 8 }] }); expect(foamExportRestriction(m)).toMatch(/PDU-A/); });
});
