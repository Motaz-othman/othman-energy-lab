// OpenFOAM export consistency (2026-12-20): every rack and equipment block is exported with its own airflow and heat
// load at its own location, and the automatic check rejects a case that does not represent the browser model.
import { describe, it, expect } from 'vitest';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { openFoamCase } from '../src/lib/airflowsim/openfoam';
import { checkFoamExport } from '../src/lib/airflowsim/foamcheck';
import { CP_AIR } from '../src/lib/airflowsim/metrics';

const model = (o: Partial<HallInput>) => buildModel({ ...DEFAULT_INPUT, ...o } as HallInput, 'quick');
/** Mass flow written on a patch of 0.orig/U, kg/s. */
const mdot = (files: Record<string, string>, patch: string) => {
  const g = new RegExp(`\\n {4}${patch}\\n {4}\\{\\n[^}]*?massFlowRate constant ([\\d.eE+-]+);`).exec(files['0.orig/U']);
  return g ? +g[1] : NaN;
};
const offset = (files: Record<string, string>, patch: string) => {
  const g = new RegExp(`\\n {4}${patch}\\n {4}\\{\\n[^]*?offset ([\\d.eE+-]+);`).exec(files['0.orig/T']);
  return g ? +g[1] : NaN;
};
const rackKWx = (files: Record<string, string>, id: string) => (mdot(files, `rack_back_${id.replace('-', '_')}`) * CP_AIR * offset(files, `rack_back_${id.replace('-', '_')}`)) / 1000;

function expectConsistent(o: Partial<HallInput>) {
  const m = model(o), files = openFoamCase(m), chk = checkFoamExport(m, files);
  expect(chk.errors).toEqual([]);
  for (const r of m.racks) {
    const id = r.id.replace('-', '_');
    expect(mdot(files, `rack_front_${id}`)).toBeCloseTo(m.flow.rho * r.q, 5);
    expect(mdot(files, `rack_back_${id}`)).toBeCloseTo(m.flow.rho * r.q, 5);
    expect(rackKWx(files, r.id)).toBeCloseTo(r.airKW, 2);
  }
  expect(chk.summary.itKW).toBeCloseTo(m.racks.reduce((a, r) => a + r.airKW, 0), 1);
  expect(chk.summary.heatKW).toBeCloseTo(m.heatKW, 1);
  expect(chk.summary.supply_m3s).toBeCloseTo(m.flow.qSup, 3);
  expect(JSON.parse(files['exportCheck.json']).ok).toBe(true);
  return { m, files, chk };
}

describe('OpenFOAM export: each rack with its own airflow and load', () => {
  it('uniform loads (default hall, 40 × 10 kW)', () => {
    const { chk } = expectConsistent({});
    expect(chk.summary.itKW).toBeCloseTo(400, 1);
    expect(Object.keys(chk.summary.racksByLoad)).toEqual(['10']);
  });

  it('mixed densities (5, 10, 20 kW in different rows)', () => {
    const rackKW: Record<string, number> = {};
    for (let p = 1; p <= 10; p++) { rackKW[`R1-${String(p).padStart(2, '0')}`] = 5; rackKW[`R3-${String(p).padStart(2, '0')}`] = 20; }
    const { chk } = expectConsistent({ rackKW, qUnit: 11 });
    expect(chk.summary.itKW).toBeCloseTo(10 * 5 + 20 * 10 + 10 * 20, 1);
  });

  it('high-density first rack (the rack whose airflow the old export copied to every rack)', () => {
    const { files, m, chk } = expectConsistent({ rackKW: { 'R1-01': 30 } });
    expect(rackKWx(files, 'R1-01')).toBeCloseTo(30, 2);
    expect(rackKWx(files, 'R4-10')).toBeCloseTo(10, 2);
    expect(chk.summary.itKW).toBeCloseTo(420, 1);
    expect(mdot(files, 'rack_front_R1_01') / mdot(files, 'rack_front_R2_05')).toBeCloseTo(3, 4);
    expect(m.racks.find((r) => r.id === 'R1-01')!.q).toBeGreaterThan(m.racks[1].q);
  });

  it('high-density cluster S3: four 30 kW racks at R4-07 to R4-10, 480 kW, 33.17 m³/s', () => {
    const { files, chk } = expectConsistent({ qUnit: 12, rackKW: { 'R4-07': 30, 'R4-08': 30, 'R4-09': 30, 'R4-10': 30 } });
    expect(chk.summary.itKW).toBeCloseTo(480, 1);
    expect(chk.summary.rackFlow_m3s).toBeCloseTo(33.17, 2);
    expect(chk.summary.racksByLoad['30'].sort()).toEqual(['R4-07', 'R4-08', 'R4-09', 'R4-10']);
    for (const id of ['R4-07', 'R4-08', 'R4-09', 'R4-10']) expect(rackKWx(files, id)).toBeCloseTo(30, 2);
    expect(rackKWx(files, 'R4-06')).toBeCloseTo(10, 2);
    expect(chk.summary.supply_m3s).toBeCloseTo(36, 3);
  });

  it('additional heat sources (PDU and CDU) exported as fan-coupled blocks with their own airflow and rise', () => {
    const equip = [
      { name: 'PDU-A', kind: 'PDU' as const, x: 1.0, y: 0.4, lx: 1.0, ly: 0.8, h: 2.0, kW: 8, dT: 10 },
      { name: 'CDU-1', kind: 'CDU' as const, x: 1.0, y: 12.0, lx: 1.0, ly: 0.8, h: 2.0, kW: 15, dT: 12, facing: '+x' as const },
    ];
    const m0 = model({ equip });
    const { files, chk } = expectConsistent({ equip });
    expect(chk.summary.equip).toBe(2);
    expect(chk.summary.equipKW).toBeCloseTo(23, 1);
    expect(chk.summary.heatKW).toBeCloseTo(423, 1);
    m0.equip.forEach((e, n) => {
      expect(mdot(files, `equip_front_${n + 1}`)).toBeCloseTo(m0.flow.rho * e.q, 5);
      expect(offset(files, `equip_back_${n + 1}`)).toBeCloseTo(e.dT, 5);
    });
    expect(files['system/topoSetDict.solids']).toContain('// PDU PDU-A');
  });

  it('active fan wall units after failures: patches at the running units only, each with its airflow', () => {
    const { m, chk } = expectConsistent({ unitsOff: [0, 1] });
    expect(chk.summary.units.length).toBe(2);
    const run = m.units.filter((u) => u.running);
    chk.summary.units.forEach((u, n) => { expect(u.y0).toBeCloseTo(run[n].box.y0, 5); expect(u.q_m3s).toBeCloseTo(run[n].q, 3); });
    expect(chk.summary.supply_m3s).toBeCloseTo(20, 3);
  });
});

describe('OpenFOAM export check rejects inconsistent cases', () => {
  const m = model({ qUnit: 12, rackKW: { 'R4-07': 30, 'R4-08': 30, 'R4-09': 30, 'R4-10': 30 } });
  const files = openFoamCase(m);
  it('a rack carrying another rack\'s airflow (the old defect)', () => {
    const bad = { ...files, '0.orig/U': files['0.orig/U'].replace(/(\n {4}rack_front_R4_07\n {4}\{\n[^}]*?massFlowRate constant )([\d.]+)/, (_, a) => a + (m.flow.rho * m.racks[0].q).toFixed(6)) };
    const chk = checkFoamExport(m, bad);
    expect(chk.ok).toBe(false);
    expect(chk.errors.join(' ')).toMatch(/Rack R4-07/);
  });
  it('a group entry for all racks', () => {
    const bad = { ...files, '0.orig/U': files['0.orig/U'].replace('    rack_front_R1_01\n', '    "rack_front_.*"\n') };
    expect(checkFoamExport(m, bad).ok).toBe(false);
  });
  it('a wrong temperature rise, a missing unit and a moved unit', () => {
    expect(checkFoamExport(m, { ...files, '0.orig/T': files['0.orig/T'].replace(/offset 12;/, 'offset 4;') }).ok).toBe(false);
    expect(checkFoamExport(m, { ...files, '0.orig/U': files['0.orig/U'].replace(/\n {4}fwu_3\n {4}\{\n[^}]*\n {4}\}/, '') }).ok).toBe(false);
    expect(checkFoamExport(m, { ...files, 'system/topoSetDict.patches': files['system/topoSetDict.patches'].replace(/(name fwu_1; type faceSet; action new; source boxToFace; box \([-\d.]+ )([\d.]+)/, (_, a, y) => a + (+y + 2.2)) }).ok).toBe(false);
  });
});
