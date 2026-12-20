import { describe, it, expect } from 'vitest';
import { buildModel, DEFAULT_INPUT } from '../src/lib/airflowsim/ffdmodel';
import { openFoamCase, foamPatches } from '../src/lib/airflowsim/openfoam';
import { stl, csv, projectJson, readProject } from '../src/lib/airflowsim/exports';

const m = buildModel({ ...DEFAULT_INPUT, columns: 6, trays: true }, 'quick');

describe('OpenFOAM case', () => {
  const c = openFoamCase(m);
  it('has the files of a buoyantSimpleFoam case', () => {
    for (const f of ['system/blockMeshDict', 'system/topoSetDict.solids', 'system/topoSetDict.patches', 'system/createPatchDict', 'system/controlDict',
      'system/fvSchemes', 'system/fvSolution', 'constant/g', 'constant/thermophysicalProperties', 'constant/turbulenceProperties',
      '0.orig/U', '0.orig/T', '0.orig/p', '0.orig/p_rgh', '0.orig/k', '0.orig/epsilon', '0.orig/nut', '0.orig/alphat', 'system/T.outletPatch', 'constant/fvOptions', 'Allrun', 'README.md']) expect(c[f], f).toBeTruthy();
    expect(Object.keys(c).some(k => k.startsWith('0/')), 'fields only in 0.orig').toBe(false);
    for (const [n, t] of Object.entries(c)) expect(t, n).not.toMatch(/undefined|NaN|Infinity/);
    expect(c['system/controlDict']).toContain('application     buoyantSimpleFoam;');
    expect(c['constant/turbulenceProperties']).toContain('kEpsilon');
    expect(c['README.md']).toContain('starting point for a detailed CFD investigation');
  });
  it('blockMesh reproduces the browser grid: one grading section per cell, fractions summing to 1', () => {
    const g = c['system/blockMeshDict'];
    expect(g).toContain(`(${m.nx} ${m.ny} ${m.nz})`);
    const lines = g.split('\n').filter(l => /^\s+\(\(/.test(l));
    expect(lines).toHaveLength(3);
    lines.forEach((l, a) => {
      const fr = [...l.matchAll(/\(([\d.e-]+) 1 1\)/g)].map(x => +x[1]);
      expect(fr).toHaveLength([m.nx, m.ny, m.nz][a]);
      expect(fr.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 4);
    });
  });
  it('patches: running units, returns, a front and a back per rack, on the right faces', () => {
    const P = foamPatches(m);
    const ret = m.ports.filter(p => p.kind === 'return').length;
    expect(P).toHaveLength(m.input.unitsRun + ret + 2 * m.racks.length);
    for (const r of m.racks) {
      const fr = P.find(p => p.name === `rack_front_${r.id.replace('-', '_')}`)!, bk = P.find(p => p.name === `rack_back_${r.id.replace('-', '_')}`)!;
      const ax = r.facing[1] as 'x' | 'y', plane = r.facing[0] === '-' ? r.box[`${ax}0`] : r.box[`${ax}1`];
      expect((fr.box[`${ax}0`] + fr.box[`${ax}1`]) / 2).toBeCloseTo(plane, 9);
      expect(bk.front).toBe(fr.name);
      expect(fr.q).toBeCloseTo(m.flow.qRack, 9);
    }
    // every patch is named in createPatch and gets a T boundary condition
    for (const p of P) expect(c['system/createPatchDict']).toContain(`name ${p.name};`);
    for (const p of P.filter(p => p.kind === 'rackBack')) { expect(c['0.orig/T']).toContain(p.name); expect(c['system/T.outletPatch']).toContain(`outletPatch ${p.front};`); }
    // supplied airflow: units × flow rate = Q_sup
    expect(P.filter(p => p.kind === 'fwu').reduce((s, p) => s + p.q, 0)).toBeCloseTo(m.flow.qSup, 9);
  });
});

describe('OpenFOAM case: mesh preparation, leakage and version (2026-12-18)', () => {
  const c = openFoamCase(m), A = c['Allrun'];
  it('boundary fields are restored only after subsetMesh and createPatch', () => {
    const at = (t: string) => A.indexOf(t);
    expect(at('rm -rf 0')).toBeGreaterThan(-1);
    expect(at('rm -rf 0')).toBeLessThan(at('runApplication blockMesh'));
    expect(at('restore0Dir')).toBeGreaterThan(at('runApplication createPatch -overwrite'));
    expect(at('restore0Dir')).toBeLessThan(at('runApplication buoyantSimpleFoam'));
  });
  it('stops on releases other than openfoam.com v2112 or newer', () => {
    expect(A).toContain('WM_PROJECT_VERSION');
    expect(A).toMatch(/-ge 2112/);
  });
  it('every field covers every patch group (by name pattern)', () => {
    for (const f of ['U', 'T', 'p_rgh', 'k', 'epsilon']) {
      const t = c[`0.orig/${f}`];
      expect(t, f).toContain('walls');
      for (const g of ['fwu_', 'return_', 'rack_front_']) expect(t.includes(`"${g}.*"`) || t.includes(g) || t.includes(g.replace('rack_', '(rack|equip)_')), `${f} ${g}`).toBe(true);
    }
  });
  it('rack back temperature: outlets form in 0.orig/T, single-outlet fallback chosen by Allrun', () => {
    expect(c['0.orig/T']).toMatch(/outlets \{ rack_front_\S+ \{ fraction 1; offset [\d.]+; timeDelay 0; \} \}/);
    expect(A).toContain('cp system/T.outletPatch 0/T');
  });
  it('containment panels are porous zones with the browser loss coefficient, not solid or holed', () => {
    expect(c['system/topoSetDict.solids']).not.toContain('} // containment');
    expect(c['system/topoSetDict.solids']).not.toContain('leakage opening');
    const z = c['system/topoSetDict.patches'], fv = c['constant/fvOptions'];
    m.leakPanels.forEach((pn, n) => {
      expect(z).toContain(`name panel_${n + 1}; type cellZoneSet;`);
      expect(fv).toContain(`cellZone        panel_${n + 1};`);
      const L = [pn.box.x1 - pn.box.x0, pn.box.y1 - pn.box.y0, pn.box.z1 - pn.box.z0][pn.axis];
      const blk = fv.split(`panel_${n + 1}\n{`)[1].split('\n}\n')[0];
      const f = blk.match(/f   \(([^)]+)\)/)![1].split(' ').map(Number);
      expect(f[pn.axis]).toBeCloseTo(pn.K / L, 3);
    });
    expect(m.leakPanels.length).toBe(m.containment.length);
  });
  it('writes residuals and reports whether the residual controls were met', () => {
    expect(c['system/controlDict']).toContain('type            solverInfo;');
    expect(A).toContain('SIMPLE solution converged');
  });
});

describe('STL, CSV and project file', () => {
  it('STL: 12 facets per box, one solid per group', () => {
    const s = stl(m);
    const boxes = 1 + m.racks.length + m.units.length + m.ports.filter(p => p.kind === 'return').length + m.containment.length + m.obstructions.length;
    expect(s.match(/facet normal/g)!.length).toBe(12 * boxes);
    expect(s).toContain('solid room'); expect(s).toContain('solid rack_R1_01'); expect(s).not.toMatch(/NaN/);
  });
  it('CSV lists inputs, every rack and every OpenFOAM patch', () => {
    const t = csv(m, m.racks.map(() => 20.5));
    for (const r of m.racks) expect(t).toContain(`${r.id},rack`);
    expect(t).toContain('rack_back_R4_10');
    expect(t).toContain('pRackKW,10');
  });
  it('project file round trip; foreign and bad values rejected', () => {
    const inp = { ...DEFAULT_INPUT, rows: 6, containment: 'cold' as const, fwWidth: 10, trays: true };
    expect(readProject(projectJson(inp, 'standard'))).toEqual({ input: inp, mode: 'standard' });
    expect(() => readProject('{"a":1}')).toThrow(/project file/);
    expect(() => readProject('not json')).toThrow();
    const bad = readProject(JSON.stringify({ app: 'oenergylab-airflow-simulation', input: { rows: 'x', cls: 'A9', L: 30, evil: 1 } }));
    expect(bad.input.rows).toBe(DEFAULT_INPUT.rows); expect(bad.input.cls).toBe('A1'); expect(bad.input.L).toBe(30);
    expect('evil' in bad.input).toBe(false); expect(bad.mode).toBe('quick');
  });
});
