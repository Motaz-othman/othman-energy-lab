// Numerical regression tests for the 2026-12-18 corrections (see docs/airflow-simulation-validation.md,
// "Numerical verification 2026-12-18"): no two-step oscillation at the rack faces, a projection whose source
// vanishes at steady state, rack pressure that does not scale with 1/dt, and convergence assessed by group.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, DEFAULT_INPUT, GRID, type GridMode } from '../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, type FfdExports } from '../src/lib/airflowsim/ffdrunner';
import { rackDP, serverInlets, rackPressureBands } from '../src/lib/airflowsim/field';
import { numericalAssessment } from '../src/lib/airflowsim/assessment';

const wasm = readFileSync('public/airflow/ffd.wasm');
type X = FfdExports & { ffd_proj_src(): number };

async function run(dt: number, tEnd: number, mode: GridMode = 'quick', over: Record<string, unknown> = {}) {
  const G0 = { ...GRID[mode] }; GRID[mode].dt = dt;
  const m = buildModel(DEFAULT_INPUT, mode); Object.assign(GRID[mode], G0);
  const enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir]);
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(wasm), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as X;
  expect(x.ffd_init()).toBe(0);
  const res = await runSolver(x, { ...modelRunOptions(m), maxSteps: Math.round(tEnd / dt), ...over });
  return { m, res, x };
}
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

describe('numerics (Quick grid, default hall)', () => {
  it('no two-step oscillation: the rack pressure is the same on consecutive steps at steady state', async () => {
    const { m, res, x } = await run(0.3, 300, 'quick', { window: 1e9, windowTime: 1e9 });
    const n = res.P.length, P0 = res.P.slice();
    x.ffd_step(1);
    const P1 = new Float64Array(x.memory.buffer, x.ffd_get_var(12), n).slice();
    const a = rackDP(m, { P: P0 }), b = rackDP(m, { P: P1 });
    expect(Math.max(...a.map((v, i) => Math.abs(v - b[i])))).toBeLessThan(0.01);   // was up to 0.36 Pa at dt 0.3 s
    // the projection source V div(u*) vanishes at steady state (was 61-147 m3/s summed over the cells)
    const src = new Float64Array(x.memory.buffer, x.ffd_proj_src(), n);
    let s = 0; for (let c = 0; c < n; c++) if (res.flags[c] < 0) s += Math.abs(src[c]);
    expect(s / m.flow.qSup).toBeLessThan(1e-3);
    x.ffd_free();
  }, 600000);

  it('rack pressure does not scale with 1/dt: halving dt from 0.2 to 0.1 s moves the mean rack Δp by less than 1 Pa', async () => {
    const a = await run(0.2, 300, 'quick', { window: 1e9, windowTime: 1e9 }), b = await run(0.1, 300, 'quick', { window: 1e9, windowTime: 1e9 });
    const da = mean(rackDP(a.m, a.res)), db = mean(rackDP(b.m, b.res));
    // a 1/dt pressure (before 2026-12-18) moved it by 2.4 Pa between these steps and kept growing
    expect(Math.abs(db - da)).toBeLessThan(1);
    // temperatures are dt-insensitive
    expect(Math.abs(Math.max(...a.res.rackTin) - Math.max(...b.res.rackTin))).toBeLessThan(0.3);
    a.x.ffd_free(); b.x.ffd_free();
  }, 900000);

  it('convergence is assessed by group, and a run stopped early is not reported as converged', async () => {
    const full = await run(GRID.quick.dt, GRID.quick.maxSteps * GRID.quick.dt);
    const a = full.res.assessment!;
    expect(Object.keys(a)).toEqual(expect.arrayContaining(['thermal', 'pressure', 'momentum', 'conservation']));
    expect(full.res.converged).toBe(a.thermal.ok && a.pressure.ok && a.momentum.ok && a.conservation.ok);
    expect(full.res.converged).toBe(true);
    expect(a.conservation.items.map(i => i.name)).toEqual(expect.arrayContaining(['Local continuity', 'Mass imbalance', 'Energy balance']));
    const na = numericalAssessment(full.m, full.res);
    expect(na.converged).toBe(true); expect(na.legacy).toBe(false);
    // the server monitor reads every server's own inlet (not the rack average plus a fixed rise)
    const last = full.res.history.at(-1)!, srv = serverInlets(full.m, full.res.T);
    expect(last.serverMax).toBeCloseTo(Math.max(...srv.map(v => v.tIn)), 9);
    expect(a.thermal.items.map(i => i.name)).toContain('Server inlet change');
    // cold- and hot-side static pressure at the same elevations, gauge vs the returns (held at p = 0)
    const pb = rackPressureBands(full.m, full.res.P), dp = rackDP(full.m, full.res);
    expect(pb).toHaveLength(full.m.racks.length);
    pb.forEach((r, i) => {
      expect(r.bands).toHaveLength(3);
      r.bands.forEach(b => expect(b.dp).toBeCloseTo(b.cold - b.hot, 12));
      expect(Math.abs(mean(r.bands.map(b => b.dp)) - dp[i])).toBeLessThan(0.3);
    });
    const ret = modelRunOptions(full.m).returns.map(f => full.res.P[f.cell] * full.m.flow.rho);
    expect(Math.max(...ret.map(Math.abs))).toBeLessThan(0.5);
    full.x.ffd_free();
    // 120 s of air time is shorter than the 200 s window: no group may claim convergence of the run
    const short = await run(GRID.quick.dt, 120);
    expect(short.res.converged).toBe(false);
    expect(numericalAssessment(short.m, short.res).converged).toBe(false);
    short.x.ffd_free();
  }, 900000);

  it('a required measurement that is NaN or Infinity can never satisfy its convergence criterion', async () => {
    // same run as above (converges in 300 s), but the server and rack-pressure monitors return NaN / Infinity
    const base = buildModel(DEFAULT_INPUT, 'quick'), o = modelRunOptions(base);
    const bad = await run(GRID.quick.dt, 400, 'quick', {
      servers: o.servers!.map(p => ({ cells: p.cells, w: p.w.map(() => NaN) })),
      dpRacks: o.dpRacks!.map(r => ({ ...r, areas: r.areas.map(() => 0) })),
    });
    const a = bad.res.assessment!;
    expect(bad.res.converged).toBe(false);
    expect(a.thermal.ok).toBe(false); expect(a.pressure.ok).toBe(false);
    expect(a.thermal.items.find(i => i.name === 'Server inlet change')!.ok).toBe(false);
    expect(a.momentum.ok && a.conservation.ok).toBe(true);
    bad.x.ffd_free();
    const inf = await run(GRID.quick.dt, 400, 'quick', { servers: o.servers!.map(p => ({ cells: p.cells, w: p.w.map(() => Infinity) })) });
    expect(inf.res.converged).toBe(false); expect(inf.res.assessment!.thermal.ok).toBe(false);
    inf.x.ffd_free();
  }, 900000);

  it('a result without group monitors (earlier solver version) never passes the numerical assessment', () => {
    const m = buildModel(DEFAULT_INPUT, 'quick');
    const na = numericalAssessment(m, { converged: true, assessment: undefined });
    expect(na.legacy).toBe(true); expect(na.converged).toBe(false); expect(na.pressureOk).toBe(false);
  });
});
