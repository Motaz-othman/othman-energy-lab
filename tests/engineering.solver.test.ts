// Engineering assessment end to end on the solver (Quick grid, synthetic halls; Phase 0 audit cases): the false PASS
// paths found in the audit must not give PASS, and failures must be reported where they occur.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, type FfdExports } from '../src/lib/airflowsim/ffdrunner';
import { summarise } from '../src/lib/airflowsim/field';
import { engineeringAssessment, type EngKey } from '../src/lib/airflowsim/engineering';

const wasm = readFileSync('public/airflow/ffd.wasm');
async function assess(over: Partial<HallInput>, maxSteps?: number) {
  const inp = { ...DEFAULT_INPUT, ...over } as HallInput, m = buildModel(inp, 'quick'), enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir]);
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(wasm), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as FfdExports; expect(x.ffd_init()).toBe(0);
  const r = await runSolver(x, { ...modelRunOptions(m), ...(maxSteps ? { maxSteps } : {}) });
  const e = engineeringAssessment(m, r, summarise(m, r));
  return { e, st: (k: EngKey) => e.items.find((i) => i.key === k)!.status };
}

describe('engineering assessment on solver results (Quick)', () => {
  it('default hall with an adequate unit capacity: capacity and airflow PASS, thermal PASS, not a false FAIL', async () => {
    const { e, st } = await assess({ capKW: 200 });
    expect(st('capacity')).toBe('pass'); expect(st('airflow')).toBe('pass'); expect(st('thermal')).toBe('pass'); expect(st('numerical')).toBe('pass');
    expect(['pass', 'check']).toContain(e.overall);   // distribution may be CHECK (rack Δp, time-step sensitive)
  }, 120_000);
  it('C1 capacity below the load: FAIL although the temperatures pass', async () => {
    const { e, st } = await assess({ capKW: 100 });
    expect(st('thermal')).toBe('pass'); expect(st('capacity')).toBe('fail'); expect(e.overall).toBe('fail');
  }, 120_000);
  it('C2 capacity not entered: NOT ASSESSED, overall never PASS', async () => {
    const { e, st } = await assess({});
    expect(st('capacity')).toBe('na'); expect(e.overall).not.toBe('pass');
  }, 120_000);
  it('A1 running supply 8 % short with a standby unit: airflow FAIL', async () => {
    const { e, st } = await assess({ qUnit: 8.5 });
    expect(st('airflow')).toBe('fail'); expect(e.overall).toBe('fail');
  }, 120_000);
  it('T3 supply 14 C: inlets below the allowable minimum FAIL', async () => {
    const { st } = await assess({ tSup: 14 });
    expect(st('thermal')).toBe('fail');
  }, 120_000);
  it('N1 run stopped after 40 steps: INCONCLUSIVE, no PASS on field-based items', async () => {
    const { e, st } = await assess({ capKW: 200 }, 40);
    expect(st('numerical')).toBe('inconclusive'); expect(st('thermal')).toBe('inconclusive'); expect(e.overall).toBe('inconclusive');
  }, 120_000);
  it('F1 one running unit failed, standby takes over: failure CHECK (redundancy used up)', async () => {
    const { st } = await assess({ unitsOff: [1] });
    expect(st('failure')).toBe('check'); expect(st('airflow')).toBe('pass');
  }, 120_000);
  it('F2 two adjacent units failed: airflow, thermal and failure FAIL with the affected rows located', async () => {
    const { e, st } = await assess({ unitsOff: [0, 1] });
    expect(st('airflow')).toBe('fail'); expect(st('thermal')).toBe('fail'); expect(st('failure')).toBe('fail');
    expect(e.items.find((i) => i.key === 'thermal')!.location).toMatch(/row \d/);
  }, 120_000);
});
