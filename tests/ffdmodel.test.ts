import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, checkInput, axisFaces, resolveInput, layout, DEFAULT_INPUT, LEAK_FRACTION, LEAK_CD, BLANK_FRACTION, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, type FfdExports } from '../src/lib/airflowsim/ffdrunner';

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

  it('default hall (sized to the layout, 10.2 × 13.2 m): about 6k cells on Quick, 20-30k on Standard', () => {
    const q = buildModel(DEFAULT_INPUT, 'quick');
    expect(q.cells).toBeGreaterThan(4000);
    expect(q.cells).toBeLessThan(9000);
    expect(q.fx[q.fx.length - 1]).toBeCloseTo(10.2, 9);
    expect(q.fy[q.fy.length - 1]).toBeCloseTo(13.2, 9);
    expect(q.fz[q.fz.length - 1]).toBe(4);
    const s = buildModel(DEFAULT_INPUT, 'standard');
    expect(s.cells).toBeGreaterThan(15000);
    expect(s.cells).toBeLessThan(40000);
  });
});

describe('hall size, limits, fan walls', () => {
  it('auto size: fan wall clearance + rows + end clearance; across: aisles and rows + 2 × end clearance', () => {
    // perpendicular rows: 10 racks × 0.6 = 6 m along x; across: 1.2 + 4 × (1.2 + 1.2) = 10.8 m
    const r = resolveInput(DEFAULT_INPUT);
    expect(r.L).toBeCloseTo(3 + 6 + 1.2, 9);
    expect(r.W).toBeCloseTo(10.8 + 2 * 1.2, 9);
    const g = layout(DEFAULT_INPUT);
    expect(g.a0).toBeCloseTo(3, 9);                        // rows start 3 m from the fan wall
    expect(g.reach).toBeCloseTo(9, 9);                     // farthest rack end from the fan wall
    // grows with the rows and racks, rounded up to 0.1 m
    const big = resolveInput({ ...DEFAULT_INPUT, rows: 30, racksPerRow: 40 });
    expect(big.L).toBeCloseTo(3 + 24 + 1.2, 9);
    expect(big.W).toBeCloseTo(1.2 + 30 * 2.4 + 2.4, 9);
    expect(checkInput({ ...DEFAULT_INPUT, rows: 30, racksPerRow: 40 })).toEqual([]);
    expect(checkInput({ ...DEFAULT_INPUT, rows: 31 })[0]).toMatch(/exceed the 30 rows/);
    expect(checkInput({ ...DEFAULT_INPUT, racksPerRow: 41 })[0]).toMatch(/exceed the 40/);
    // parallel rows: across the rows along x from the fan wall
    const par = resolveInput({ ...DEFAULT_INPUT, orientation: 'parallel' });
    expect(par.L).toBeCloseTo(3 + 10.8 + 1.2, 9);
    expect(par.W).toBeCloseTo(4 * 2.2 + 1, 9);           // rows need 6 + 2.4 m; the 4 units of 2.2 m + 0.5 m each end need more
    // manual size is kept
    expect(resolveInput({ ...DEFAULT_INPUT, autoSize: false, L: 24, W: 14 }).L).toBe(24);
  });

  it('two fan walls: units on both walls, same airflow per unit, rows centred, reach halved', () => {
    const inp: HallInput = { ...DEFAULT_INPUT, fanWalls: 2, racksPerRow: 30 };
    const m = buildModel(inp);
    expect(m.sides).toBe(2);
    expect(m.Lx).toBeCloseTo(3 + 18 + 3, 9);
    const a = m.units.filter(u => u.side === 0), b = m.units.filter(u => u.side === 1);
    expect(a).toHaveLength(4); expect(b).toHaveLength(4);
    expect(b.every(u => u.box.x0 === m.Lx)).toBe(true);
    expect(m.running).toBe(6);
    expect(m.flow.qSup).toBeCloseTo(60, 9);
    const supply = m.ports.find(p => p.kind === 'supply')!;
    const east = supply.faces.filter(f => f.sign === -1);
    expect(sum(east.map(f => f.area))).toBeCloseTo(sum(b.filter(u => u.running).map(u => u.area)), 9);
    expect(m.reach).toBeCloseTo(m.Lx / 2, 9);
    expect(m.files['hall.cfd']).toContain(`${m.nx + 1} `);
    // cold-aisle containment: both aisle ends stay open (no end doors on the cold aisles)
    const cold1 = buildModel({ ...DEFAULT_INPUT, containment: 'cold' }), cold2 = buildModel({ ...inp, racksPerRow: 10, containment: 'cold' });
    expect(cold2.containment.length).toBeLessThan(cold1.containment.length);
  });

  it('unit failure: one running unit off, with or without the standby unit started', () => {
    const f1 = buildModel({ ...DEFAULT_INPUT, unitFail: 'standby' });
    expect(f1.units.filter(u => u.failed)).toHaveLength(1);
    expect(f1.running).toBe(3); expect(f1.standby).toBe(0);
    expect(f1.units[1].failed).toBe(true);                 // the middle running unit
    expect(f1.units[3].running).toBe(true);                // the standby unit started
    const f2 = buildModel({ ...DEFAULT_INPUT, unitFail: 'nostandby' });
    expect(f2.running).toBe(2); expect(f2.standby).toBe(1);
    expect(f2.flow.qSup).toBeCloseTo(20, 9);
    expect(f2.assumptions.join(' ')).toMatch(/FWU-2 off, no standby unit started/);
  });

  it('every rack has the hot-side cells behind its back face', () => {
    const m = buildModel(DEFAULT_INPUT);
    for (const r of m.racks) { expect(r.backCells).toHaveLength(r.cells.length); expect(r.backCells.some(c => r.cells.includes(c))).toBe(false); }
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
    expect(lines[0]).toBe('10.200000 13.200000 4.000000');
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
      for (const p of ret) { expect(p.box.z1).toBeCloseTo(mm.Lz, 9); expect(p.box.x0).toBeGreaterThanOrEqual(2.5); }
    }
    expect(buildModel({ ...DEFAULT_INPUT, containment: 'cold' }).containment.length).toBeGreaterThan(0);
  });

  it('leakage: porous panels whose open area is the same on every grid (2026-12-18)', () => {
    const g = (['quick', 'standard', 'fine'] as const).map(mode => buildModel(DEFAULT_INPUT, mode));
    for (const m of g) {
      expect(m.leaks).toHaveLength(0);                                   // no opened cells any more
      expect(m.leakage.aOpen).toBeCloseTo(LEAK_FRACTION.medium * m.leakage.aPhys, 9);
      expect(m.leakage.aOpen).toBeCloseTo(g[0].leakage.aOpen, 9);         // grid-independent open area
      expect(m.leakPanels).toHaveLength(m.containment.length);
    }
    // the panel area on the grid differs between grids; the loss coefficient absorbs it
    expect(new Set(g.map(m => m.leakage.aGrid.toFixed(2))).size).toBeGreaterThan(1);
    // per panel: K = (1 / (Cd * phi * A_phys / A_grid) - 1)^2 >= the value for phi alone
    const k0 = (1 / (LEAK_CD * LEAK_FRACTION.medium) - 1) ** 2;
    for (const m of g) for (const pn of m.leakPanels) expect(pn.K).toBeGreaterThanOrEqual(k0 - 1e-9);
    const low = buildModel({ ...DEFAULT_INPUT, leakage: 'low' }), high = buildModel({ ...DEFAULT_INPUT, leakage: 'high' });
    expect(high.leakage.aOpen).toBeGreaterThan(low.leakage.aOpen);
    expect(Math.max(...high.leakPanels.map(p => p.K))).toBeLessThan(Math.min(...low.leakPanels.map(p => p.K)));
  });

  it('panel face resistances: across = K/2 per face over the centre distance, along = closed, no faces without a panel', () => {
    const m = buildModel(DEFAULT_INPUT);
    const open = m.resist.filter(r => r[2] > 0), closed = m.resist.filter(r => r[2] < 0);
    expect(open.length).toBeGreaterThan(0); expect(closed.length).toBeGreaterThan(0);
    const Ks = m.leakPanels.map(p => p.K), kMin = Math.min(...Ks) / 2 / (2 * 0.7), kMax = Math.max(...Ks) / 2 / (2 * 0.15);
    for (const [, , k] of open) { expect(k).toBeGreaterThan(kMin); expect(k).toBeLessThan(kMax); }
    expect(new Set(m.resist.map(r => r[0] + ':' + r[1])).size).toBe(m.resist.length);   // each face once
    expect(buildModel({ ...DEFAULT_INPUT, containment: 'none' }).resist).toHaveLength(0);
  });

  it('blanking-panel recirculation is set independently of the containment leakage', () => {
    expect(buildModel({ ...DEFAULT_INPUT, leakage: 'high' }).blankLeak).toBe(BLANK_FRACTION.high);   // old files: follows leakage
    const m = buildModel({ ...DEFAULT_INPUT, leakage: 'high', blanking: 'low' });
    expect(m.blankLeak).toBe(BLANK_FRACTION.low);
    expect(m.leakage.phi).toBe(LEAK_FRACTION.high);
  });

  it('reports the fewest cells across the cold and hot aisles', () => {
    const q = buildModel(DEFAULT_INPUT, 'quick').aisleCells, f = buildModel(DEFAULT_INPUT, 'fine').aisleCells;
    expect(q.cold).toBeGreaterThanOrEqual(1); expect(f.cold).toBeGreaterThan(q.cold); expect(f.hot).toBeGreaterThan(q.hot);
  });

  it('fan wall units at their real size, side by side in the middle of the wall', () => {
    const m = buildModel(DEFAULT_INPUT);
    const w = m.units.map(u => u.box.y1 - u.box.y0);
    for (const x of w) expect(x).toBeGreaterThan(1.9);            // about 2.2 m on the grid (cells snap)
    for (const x of w) expect(x).toBeLessThan(2.6);
    const y0 = m.units[0].box.y0, y1 = m.units[m.units.length - 1].box.y1;
    expect((y0 + y1) / 2).toBeCloseTo(m.Ly / 2, 0);                // centred on the wall
    expect(y0).toBeGreaterThan(1);                                  // solid wall beside the units
    const run = m.units.find(u => u.running)!;
    expect(run.v * run.area).toBeCloseTo(10, 6);                    // airflow kept
    expect(run.box.z0).toBeCloseTo(0, 0); expect(run.box.z1).toBeGreaterThan(3.3);
    // wide halls no longer stretch the units: same width at 30 rows
    const big = buildModel({ ...DEFAULT_INPUT, rows: 30 }, 'quick');
    expect(big.units[0].box.y1 - big.units[0].box.y0).toBeLessThan(2.6);
    // older files (no unit width) keep the shared wall width
    const old = buildModel({ ...DEFAULT_INPUT, unitW: null }, 'quick');
    expect(old.units[0].box.y1 - old.units[0].box.y0).toBeGreaterThan(3);
    expect(buildModel(DEFAULT_INPUT).assumptions.join(' ')).toMatch(/2.2 m wide, discharging from 0.1 to 3.6 m/);
  });
  it('reports layouts that do not fit', () => {
    expect(checkInput({ ...DEFAULT_INPUT, autoSize: false, W: 9 })[0]).toMatch(/across the rows/);
    expect(checkInput({ ...DEFAULT_INPUT, autoSize: false, W: 8 })[0]).toMatch(/4 units .* do not fit the 8 m fan wall/);
    expect(checkInput({ ...DEFAULT_INPUT, autoSize: false, racksPerRow: 40 })[0]).toMatch(/clear at each end/);
    expect(checkInput({ ...DEFAULT_INPUT, W: 8, racksPerRow: 40 })).toEqual([]);     // sized to the layout: always fits
    expect(() => buildModel({ ...DEFAULT_INPUT, rackH: 3.9 })).toThrow();
  });
  it('turbulence model, cable trays and columns', () => {
    expect(buildModel({ ...DEFAULT_INPUT, turbulence: 'CONSTANT' }).files['input.ffd']).toContain('prob.tur_model CONSTANT');
    const base = buildModel(DEFAULT_INPUT);
    expect(base.obstructions).toHaveLength(0);
    const t = buildModel({ ...DEFAULT_INPUT, trays: true });
    expect(t.obstructions).toHaveLength(DEFAULT_INPUT.rows);
    for (const b of t.obstructions) expect(b.z0).toBeGreaterThanOrEqual(DEFAULT_INPUT.rackH - 1e-9);
    const c = buildModel({ ...DEFAULT_INPUT, autoSize: false, L: 24, W: 14, columns: 6 });
    const cb = buildModel({ ...DEFAULT_INPUT, autoSize: false, L: 24, W: 14 });
    expect(c.obstructions.length).toBeGreaterThan(0);
    // columns stay clear of the racks and of the fan wall zone
    for (const b of c.obstructions) {
      expect(b.x0).toBeGreaterThanOrEqual(1.5);
      for (const r of c.racks) expect(b.x1 <= r.box.x0 || b.x0 >= r.box.x1 || b.y1 <= r.box.y0 || b.y0 >= r.box.y1).toBe(true);
    }
    // obstructions do not change the rack or fan wall flows
    expect(c.racks.map(r => r.q)).toEqual(cb.racks.map(r => r.q));
    expect(c.files['hall.cfd']).toContain('Obstruction');
  });
});

describe('solver (WASM, small hall)', () => {
  const small: HallInput = { ...DEFAULT_INPUT, autoSize: false, L: 12, W: 9, H: 3.5, rows: 2, racksPerRow: 5, pRackKW: 6, unitsRun: 2, unitsStandby: 1, qUnit: 2.5, fwTop: 2.8 };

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

  it('per-rack loads, hybrid share and an equipment block keep the heat balance closed', async () => {
    const { m, res } = await solve({ ...small, rackKW: { 'R1-01': 12, 'R2-05': 0 }, airPct: 80, equip: [{ kind: 'PDU', x: 1.0, y: 0.4, lx: 1.0, ly: 0.8, h: 1.8, kW: 3 }] }, 600);
    const last = res.history[res.history.length - 1];
    expect(m.heatKW).toBeCloseTo((60 + 6 - 6) * 0.8 + 3, 9);
    expect(res.rackTin).toHaveLength(11);
    expect(last.imbalance).toBeLessThan(0.01);
    expect(Math.abs(last.heat - 1)).toBeLessThan(0.05);
  }, 120000);
});
