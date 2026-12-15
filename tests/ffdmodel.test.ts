import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, checkInput, axisFaces, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowcheck/ffdmodel';
import { runSolver, modelRunOptions, type FfdExports } from '../src/lib/airflowcheck/ffdrunner';

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

describe('grid', () => {
  it('keeps the breakpoints and splits intervals near the target size', () => {
    const f = axisFaces([1.2, 2.4], 6, 0.5);
    expect(f[0]).toBe(0);
    expect(f[f.length - 1]).toBe(6);
    expect(f).toContain(1.2);
    expect(f).toContain(2.4);
    for (let m = 1; m < f.length; m++) expect(f[m] - f[m - 1]).toBeGreaterThan(0.2);
  });

  it('default hall: about 13k cells on the Quick grid, 50-60k on Standard', () => {
    const q = buildModel(DEFAULT_INPUT, 'quick');
    expect(q.cells).toBeGreaterThan(10000);
    expect(q.cells).toBeLessThan(16000);
    expect(q.fx[q.fx.length - 1]).toBe(24);
    expect(q.fy[q.fy.length - 1]).toBe(14);
    expect(q.fz[q.fz.length - 1]).toBe(4);
    const s = buildModel(DEFAULT_INPUT, 'standard');
    expect(s.cells).toBeGreaterThan(45000);
    expect(s.cells).toBeLessThan(70000);
  });
});

describe('boundary conditions', () => {
  const m = buildModel(DEFAULT_INPUT, 'quick');

  it('fan wall: area × velocity of the running units = supplied airflow; standby off', () => {
    const run = m.units.filter(u => u.running);
    expect(run).toHaveLength(3);
    expect(sum(run.map(u => u.v * u.area))).toBeCloseTo(m.flow.qSup, 9);
    expect(m.units.filter(u => !u.running).every(u => u.v === 0 && u.inletId === -1)).toBe(true);
    const supply = m.ports.find(p => p.kind === 'supply')!;
    expect(sum(supply.faces.map(f => f.area))).toBeCloseTo(sum(run.map(u => u.area)), 9);
  });

  it('racks: each draws q = P/(ρ·cp·ΔT) through its face; the sum is Q_req', () => {
    expect(m.racks).toHaveLength(40);
    for (const r of m.racks) expect(r.v * r.faceArea).toBeCloseTo(m.flow.qRack, 9);
    expect(sum(m.racks.map(r => r.q))).toBeCloseTo(m.flow.qReq, 9);
    expect(m.flow.qReq).toBeCloseTo(400000 / (m.flow.rho * 1006 * 12), 9);
  });

  it('mass balance: rack faces draw and return the same flow; returns exist for the supply', () => {
    // front and back layers share one velocity over the same face, so each rack is a zero net source
    for (const r of m.racks) expect(sum(r.areas)).toBeCloseTo(r.faceArea, 9);
    const returns = m.ports.filter(p => p.kind === 'return');
    expect(returns.length).toBe(2);                       // one per hot aisle
    expect(sum(returns.map(p => p.area))).toBeGreaterThan(0);
  });

  it('SCI file lists every running unit and both faces of every rack as inlets', () => {
    const lines = m.files['hall.cfd'].split('\n');
    expect(lines[0]).toBe('24.000000 14.000000 4.000000');
    expect(lines[1]).toBe(`${m.nx} ${m.ny} ${m.nz}`);
    expect(+lines[7]).toBe(3 + 2 * 40);
    expect(m.files['input.ffd']).toContain('prob.tur_model CHEN');
    expect(m.files['hall.dat'].trim().split('\n')).toHaveLength(m.ny * m.nz);
  });

  it('return arrangement follows containment and plenum', () => {
    expect(buildModel({ ...DEFAULT_INPUT, containment: 'none' }).returnMode).toBe('ceiling over hot aisles');
    // returns over the hot aisles, never next to the fan wall, whatever the containment and plenum
    for (const c of ['none', 'cold', 'hot'] as const) for (const plenum of [true, false]) {
      const mm = buildModel({ ...DEFAULT_INPUT, containment: c, plenum });
      const ret = mm.ports.filter(p => p.kind === 'return');
      expect(ret).toHaveLength(2);
      for (const p of ret) { expect(p.box.z1).toBeCloseTo(mm.Lz, 9); expect(p.box.x0).toBeGreaterThan(3); }
    }
    expect(buildModel({ ...DEFAULT_INPUT, containment: 'cold' }).containment.length).toBeGreaterThan(0);
  });

  it('leakage opens a share of the containment cells', () => {
    const low = buildModel({ ...DEFAULT_INPUT, leakage: 'low' }), high = buildModel({ ...DEFAULT_INPUT, leakage: 'high' });
    expect(high.leaks.length).toBeGreaterThan(low.leaks.length);
  });

  it('reports layouts that do not fit', () => {
    expect(checkInput({ ...DEFAULT_INPUT, W: 8 })[0]).toMatch(/across the rows/);
    expect(checkInput({ ...DEFAULT_INPUT, racksPerRow: 40 })[0]).toMatch(/clear at each end/);
    expect(() => buildModel({ ...DEFAULT_INPUT, rackH: 3.9 })).toThrow();
  });
  it('turbulence model, cable trays and columns', () => {
    expect(buildModel({ ...DEFAULT_INPUT, turbulence: 'CONSTANT' }).files['input.ffd']).toContain('prob.tur_model CONSTANT');
    const base = buildModel(DEFAULT_INPUT);
    expect(base.obstructions).toHaveLength(0);
    const t = buildModel({ ...DEFAULT_INPUT, trays: true });
    expect(t.obstructions).toHaveLength(DEFAULT_INPUT.rows);
    for (const b of t.obstructions) expect(b.z0).toBeGreaterThanOrEqual(DEFAULT_INPUT.rackH - 1e-9);
    const c = buildModel({ ...DEFAULT_INPUT, columns: 6 });
    expect(c.obstructions.length).toBeGreaterThan(0);
    // columns stay clear of the racks and of the fan wall zone
    for (const b of c.obstructions) {
      expect(b.x0).toBeGreaterThanOrEqual(1.5);
      for (const r of c.racks) expect(b.x1 <= r.box.x0 || b.x0 >= r.box.x1 || b.y1 <= r.box.y0 || b.y0 >= r.box.y1).toBe(true);
    }
    // obstructions do not change the rack or fan wall flows
    expect(c.racks.map(r => r.q)).toEqual(base.racks.map(r => r.q));
    expect(c.files['hall.cfd']).toContain('Obstruction');
  });
});

describe('solver (WASM, small hall)', () => {
  const small: HallInput = { ...DEFAULT_INPUT, L: 12, W: 9, H: 3.5, rows: 2, racksPerRow: 5, pRackKW: 6, unitsRun: 2, unitsStandby: 1, qUnit: 2.5, fwTop: 2.8 };

  async function solve(inp: HallInput, steps: number) {
    const m = buildModel(inp, 'quick');
    const enc = new TextEncoder();
    const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
    const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir], { debug: false });
    const mod = await WebAssembly.compile(readFileSync('public/airflow/ffd.wasm'));
    const inst = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi.wasiImport } as any);
    wasi.initialize(inst as any);
    const x = inst.exports as unknown as FfdExports;
    expect(x.ffd_init()).toBe(0);
    const res = await runSolver(x, { ...modelRunOptions(m), maxSteps: steps });
    x.ffd_free();
    return { m, res };
  }

  it('hot-aisle containment: inlets at supply temperature, heat balance and mass balance closed', async () => {
    const { m, res } = await solve(small, 600);
    const last = res.history[res.history.length - 1];
    expect(res.rackTin).toHaveLength(10);
    expect(Math.max(...res.rackTin)).toBeLessThan(m.input.tSup + 1);
    expect(last.imbalance).toBeLessThan(0.01);
    expect(Math.abs(last.heat - 1)).toBeLessThan(0.05);
  }, 120000);
});
