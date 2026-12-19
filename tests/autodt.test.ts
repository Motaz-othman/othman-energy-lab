// Phase 2 regression: multigrid preconditioner (default) and automatic time step without the refinement probe (Quick grid, default hall, synthetic).
// - multigrid gives the same converged solution as Jacobi CG (to the pressure tolerance) with far fewer iterations;
// - the automatic time step switches only after convergence, meets its Courant target, keeps the physical-time
//   budget and reproduces a direct run at the chosen time step;
// - a run that does not converge at the model time step does not switch (no estimate, not converged).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, DEFAULT_INPUT, GRID, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, AUTO_DT, type FfdExports, type RunOptions } from '../src/lib/airflowsim/ffdrunner';
import { summarise } from '../src/lib/airflowsim/field';

const wasm = readFileSync('public/airflow/ffd.wasm');
async function run(over: (o: RunOptions) => RunOptions, dt?: number) {
  const G0 = GRID.quick.dt;
  if (dt) GRID.quick.dt = dt;
  const m = buildModel({ ...DEFAULT_INPUT } as HallInput, 'quick');
  GRID.quick.dt = G0;
  const enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir]);
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(wasm), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as FfdExports; expect(x.ffd_init()).toBe(0);
  const r = await runSolver(x, over(modelRunOptions(m)));
  const s = summarise(m, r);
  return { r, s, srv: Math.max(...s.servers.map((v) => v.tIn)), cg: r.history.map((h) => h.cg) };
}

describe('Phase 2: multigrid and automatic time step', () => {
  it('multigrid = Jacobi CG at the model time step (same answer, fewer iterations)', async () => {
    const j = await run((o) => ({ ...o, precond: 0, autoDt: undefined }));
    const g = await run((o) => ({ ...o, precond: 1, autoDt: undefined }));
    expect(j.r.converged && g.r.converged).toBe(true);
    expect(g.r.steps).toBe(j.r.steps);
    expect(Math.abs(g.srv - j.srv)).toBeLessThan(0.01);
    expect(Math.abs(g.s.res.maxInlet - j.s.res.maxInlet)).toBeLessThan(0.01);
    expect(Math.abs(Math.min(...g.s.dP) - Math.min(...j.s.dP))).toBeLessThan(0.05);
    expect(Math.max(...g.cg)).toBeLessThan(Math.min(...j.cg.slice(5)) / 4);
  }, 120_000);

  it('automatic time step: switches after convergence, meets the Courant target, matches a direct run', async () => {
    const a = await run((o) => ({ ...o, autoDt: AUTO_DT, probe: undefined }));
    const ts = a.r.timeStep!;
    expect(a.r.converged).toBe(true);
    expect(ts.switched).toBe(true);
    expect(ts.dt0).toBe(GRID.quick.dt);
    expect(ts.dt).toBeLessThan(ts.dt0);
    expect(Math.abs(ts.c - AUTO_DT.courant)).toBeLessThan(0.15);   // 90th-percentile Courant number of the final field
    expect(ts.stage1.steps).toBeGreaterThan(0);
    expect(a.r.time).toBeGreaterThan(ts.stage1.time + 200 - 1e-6);   // a full convergence window at the new step
    expect(Number.isFinite(ts.errServer)).toBe(true);
    expect(ts.errServer).toBeGreaterThan(0);                          // smaller step: higher, less diffused peak
    expect(a.srv).toBeGreaterThan(ts.stage1.serverMax);
    // direct run from rest at the chosen step: the same converged state
    const d = await run((o) => ({ ...o, autoDt: undefined, probe: undefined, maxSteps: Math.round(800 / ts.dt) }), ts.dt);
    expect(d.r.converged).toBe(true);
    expect(Math.abs(d.srv - a.srv)).toBeLessThan(0.05);
    expect(Math.abs(Math.min(...d.s.dP) - Math.min(...a.s.dP))).toBeLessThan(0.3);
  }, 240_000);

  it('not converged at the model time step: no switch, no estimate, not converged', async () => {
    const a = await run((o) => ({ ...o, autoDt: AUTO_DT, probe: undefined, maxSteps: 60 }));
    expect(a.r.converged).toBe(false);
    expect(a.r.timeStep).toBeUndefined();
    expect(a.r.steps).toBe(60);
  }, 60_000);
});
