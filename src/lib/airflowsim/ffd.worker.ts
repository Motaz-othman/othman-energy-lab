/// <reference lib="webworker" />
// Runs the FFD solver (public/airflow/ffd.wasm) off the main thread with the shared loop in ffdrunner.ts.
// Protocol: see ffdclient.ts. Between chunks of steps the worker yields, so 'stop' (finish with the current
// fields) and 'setInletT' messages are handled; 'cancel' is done by terminating the worker.
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { runSolver, type FfdExports } from './ffdrunner';
import type { FfdRunRequest, FfdFromWorker, FfdToWorker } from './ffdclient';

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
  let res;
  try {
    res = await runSolver(x, req.options, {
      progress: p => post({ type: 'progress', ...p }),
      yieldNow,
      stopRequested: () => stopRequested,
      pendingInlets: () => pendingInlets.splice(0),
    });
  } catch (err: any) {
    post({ type: 'error', message: String(err?.message ?? err), log: log() });
    return;
  }
  x.ffd_free();
  post({ type: 'done', ...res }, [res.T.buffer, res.P.buffer, res.U.buffer, res.V.buffer, res.W.buffer, res.x.buffer, res.y.buffer, res.z.buffer, res.flags.buffer]);
}
