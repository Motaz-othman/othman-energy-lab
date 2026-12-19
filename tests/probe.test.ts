// Phase 3 regression: time-step refinement (default hall, synthetic).
// - defaults: every grid refines (automatic time step, trigger 0 = always), the first 30 s at the refined step recorded;
// - default: refined, identical to the automatic time step alone;
// - conditional trigger (option for studies): below it the converged screening result is returned unchanged;
// - stopped during the first 30 s or later in the refined stage: the screening result is returned, the refinement
//   marked incomplete, numerical item CHECK, overall never PASS.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, DEFAULT_INPUT, type HallInput, type GridMode } from '../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, AUTO_DT, PROBE, type FfdExports, type RunOptions, type RunProgress } from '../src/lib/airflowsim/ffdrunner';
import { summarise } from '../src/lib/airflowsim/field';
import { engineeringAssessment } from '../src/lib/airflowsim/engineering';

const wasm = readFileSync('public/airflow/ffd.wasm');
async function run(over: (o: RunOptions) => RunOptions, stopWhen?: (p: RunProgress) => boolean) {
  const m = buildModel({ ...DEFAULT_INPUT } as HallInput, 'quick'), enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir]);
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(wasm), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as FfdExports; expect(x.ffd_init()).toBe(0);
  let stop = false;
  const r = await runSolver(x, over(modelRunOptions(m)), { progress: (p) => { if (stopWhen?.(p)) stop = true; }, stopRequested: () => stop });
  const s = summarise(m, r), e = engineeringAssessment(m, r, s);
  return { m, r, s, e, srv: Math.max(...s.servers.map((v) => v.tIn)), num: e.items.find((i) => i.key === 'numerical')! };
}
const hash = (a: Float64Array) => { let h = 0; for (let k = 0; k < a.length; k += 7) h = (h * 31 + Math.round(a[k] * 1e6)) | 0; return h; };

describe('Phase 3: time-step refinement', () => {
  it('defaults: every grid refines (trigger 0)', () => {
    expect(PROBE.trigger).toBe(0);
    for (const g of ['quick', 'standard', 'fine'] as GridMode[]) {
      const o = modelRunOptions(buildModel({ ...DEFAULT_INPUT } as HallInput, g));
      expect(o.autoDt).toEqual(AUTO_DT); expect(o.probe).toMatchObject(PROBE); expect(o.probe!.zones).toHaveLength(4);
    }
  });

  it('conditional trigger (option): below it the screening result is returned unchanged', async () => {
    const base = await run((o) => ({ ...o, autoDt: undefined, probe: undefined }));
    const k = await run((o) => ({ ...o, probe: { ...o.probe!, trigger: 50 } }));
    const p = k.r.timeStep!.probe!;
    expect(k.r.converged).toBe(true);
    expect(k.r.steps).toBe(base.r.steps);
    expect(hash(k.r.T)).toBe(hash(base.r.T));
    expect(k.r.history.length).toBe(base.r.history.length);
    expect(k.r.timeStep!.switched).toBe(false);
    expect(k.r.timeStep!.dt).toBe(k.r.timeStep!.dt0);
    expect(p.refined).toBe(false); expect(p.complete).toBe(true);
    expect(p.time).toBeGreaterThanOrEqual(PROBE.air - 1e-6);
    expect(p.dt).toBeLessThan(k.r.timeStep!.dt0);
    expect(Number.isFinite(p.dServer) && Number.isFinite(p.dRack)).toBe(true);
    expect(p.localServer).toBeGreaterThanOrEqual(Math.abs(p.dServer) - 1e-9);
    expect(k.num.status).toBe('pass');
    expect(k.num.finding).toMatch(/time-step check/);
    expect(k.num.uncertainty).toMatch(/screening result kept/);
  }, 120_000);

  it('default: refined, same result as the automatic time step alone', async () => {
    const a = await run((o) => ({ ...o, probe: undefined }));
    const k = await run((o) => o);
    const p = k.r.timeStep!.probe!;
    expect(p.refined).toBe(true); expect(p.complete).toBe(true);
    expect(Number.isFinite(p.dServer) && p.localServer >= Math.abs(p.dServer) - 1e-9).toBe(true);
    expect(k.r.converged && k.r.timeStep!.switched).toBe(true);
    expect(k.r.steps).toBe(a.r.steps);
    expect(hash(k.r.T)).toBe(hash(a.r.T));
    expect(k.num.finding).toMatch(/refined at/);
  }, 120_000);

  it('stopped in the first 30 s at the refined step: screening result, refinement incomplete, numerical CHECK', async () => {
    const base = await run((o) => ({ ...o, autoDt: undefined, probe: undefined }));
    const k = await run((o) => o, (p) => p.dt != null && p.dt < 1);
    const p = k.r.timeStep!.probe!;
    expect(k.r.stopped).toBe(true);
    expect(k.r.converged).toBe(true);
    expect(hash(k.r.T)).toBe(hash(base.r.T));
    expect(p.complete).toBe(false);
    expect(k.num.status).toBe('check');
    expect(k.e.overall).not.toBe('pass');
  }, 120_000);

  it('stopped later in the refined stage: still the screening result, refinement incomplete, never PASS', async () => {
    const base = await run((o) => ({ ...o, autoDt: undefined, probe: undefined }));
    let t0 = NaN;
    const k = await run((o) => o, (p) => { if (p.dt != null && p.dt < 1 && !Number.isFinite(t0)) t0 = p.time; return Number.isFinite(t0) && p.time - t0 >= 60; });
    const p = k.r.timeStep!.probe!;
    expect(k.r.stopped).toBe(true);
    expect(p.refined).toBe(true); expect(p.complete).toBe(false);
    expect(hash(k.r.T)).toBe(hash(base.r.T));
    expect(k.r.timeStep!.switched).toBe(false);
    expect(k.num.status).toBe('check'); expect(k.num.finding).toMatch(/refinement not completed/);
    expect(k.e.overall).not.toBe('pass');
  }, 120_000);
});
