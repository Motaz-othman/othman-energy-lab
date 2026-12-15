/// <reference lib="webworker" />
// Runs the FFD solver (public/airflow/ffd.wasm) off the main thread.
// Protocol: see ffdclient.ts. Steps run in chunks; between chunks the worker yields,
// so 'stop' (finish with the current fields) and 'setInletT' messages are handled.
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import type { FfdRunRequest, FfdFromWorker, FfdToWorker } from './ffdclient';

interface FfdExports {
  memory: WebAssembly.Memory;
  ffd_init(): number;
  ffd_step(n: number): number;
  ffd_get_T(): number; ffd_get_U(): number; ffd_get_V(): number; ffd_get_W(): number;
  ffd_get_coord(axis: number): number;
  ffd_dim(axis: number): number;
  ffd_time(): number;
  ffd_steps(): number;
  ffd_set_inlet_T(id: number, T: number): number;
  ffd_free(): void;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let modulePromise: Promise<WebAssembly.Module> | null = null;
let stopRequested = false;
const pendingInlets: Array<[number, number]> = [];

const post = (m: FfdFromWorker, transfer: Transferable[] = []) => ctx.postMessage(m, transfer);
const yieldNow = () => new Promise<void>(r => setTimeout(r, 0));

ctx.onmessage = (e: MessageEvent<FfdToWorker>) => {
  const m = e.data;
  if (m.type === 'run') run(m.req).catch(err => post({ type: 'error', message: String(err?.message ?? err), log: '' }));
  else if (m.type === 'stop') stopRequested = true;
  else if (m.type === 'setInletT') pendingInlets.push([m.id, m.T]);
};

async function run(req: FfdRunRequest) {
  stopRequested = false;
  pendingInlets.length = 0;
  if (!modulePromise) {
    modulePromise = fetch(req.wasmUrl)
      .then(r => { if (!r.ok) throw new Error(`Could not load the solver (${r.status}).`); return r.arrayBuffer(); })
      .then(b => WebAssembly.compile(b));
    modulePromise.catch(() => { modulePromise = null; });
  }
  const mod = await modulePromise;

  const enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(
    Object.entries(req.files).map(([name, text]) => [name, new File(enc.encode(text))]),
  ));
  const out: string[] = [];
  const wasi = new WASI([], [], [
    new OpenFile(new File([])),
    ConsoleStdout.lineBuffered(l => out.push(l)),
    ConsoleStdout.lineBuffered(l => out.push(l)),
    dir,
  ], { debug: false });
  const inst = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi.wasiImport });
  wasi.initialize(inst as any);
  const x = inst.exports as unknown as FfdExports;

  const log = () => {
    const f = dir.dir.contents.get('ffd.log') as File | undefined;
    return (f ? new TextDecoder().decode(f.data) : '') + out.join('\n');
  };

  if (x.ffd_init() !== 0) { post({ type: 'error', message: 'FFD could not read the model.', log: log() }); return; }
  const dims: [number, number, number] = [x.ffd_dim(0), x.ffd_dim(1), x.ffd_dim(2)];
  const n = (dims[0] + 2) * (dims[1] + 2) * (dims[2] + 2);
  const field = (ptr: number) => new Float64Array(x.memory.buffer, ptr, n);
  for (const [id, T] of req.inletT ?? []) x.ffd_set_inlet_T(id, T);

  const chunk = req.chunk ?? 100;
  const tol = req.tol ?? 0.1;
  const history: Array<{ steps: number; dTmax: number }> = [];
  let prev = field(x.ffd_get_T()).slice();
  let converged = false;
  const t0 = performance.now();

  while (x.ffd_steps() < req.maxSteps) {
    while (pendingInlets.length) { const [id, T] = pendingInlets.shift()!; x.ffd_set_inlet_T(id, T); }
    const nStep = Math.min(chunk, req.maxSteps - x.ffd_steps());
    if (x.ffd_step(nStep) !== 0) { post({ type: 'error', message: 'FFD solver failed.', log: log() }); return; }
    const T = field(x.ffd_get_T());
    let dTmax = 0;
    for (let i = 0; i < n; i++) { const d = Math.abs(T[i] - prev[i]); if (d > dTmax) dTmax = d; }
    if (!Number.isFinite(dTmax)) { post({ type: 'error', message: 'FFD solution diverged.', log: log() }); return; }
    prev = T.slice();
    history.push({ steps: x.ffd_steps(), dTmax });
    post({ type: 'progress', steps: x.ffd_steps(), time: x.ffd_time(), dTmax, ms: performance.now() - t0 });
    if (x.ffd_steps() >= (req.minSteps ?? 0) && dTmax < tol) { converged = true; break; }
    await yieldNow();
    if (stopRequested) break;
  }

  const res = {
    type: 'done' as const,
    dims,
    T: field(x.ffd_get_T()).slice(),
    U: field(x.ffd_get_U()).slice(),
    V: field(x.ffd_get_V()).slice(),
    W: field(x.ffd_get_W()).slice(),
    x: field(x.ffd_get_coord(0)).slice(),
    y: field(x.ffd_get_coord(1)).slice(),
    z: field(x.ffd_get_coord(2)).slice(),
    steps: x.ffd_steps(),
    time: x.ffd_time(),
    converged,
    stopped: stopRequested,
    history,
    ms: performance.now() - t0,
  };
  x.ffd_free();
  post(res, [res.T.buffer, res.U.buffer, res.V.buffer, res.W.buffer, res.x.buffer, res.y.buffer, res.z.buffer]);
}
