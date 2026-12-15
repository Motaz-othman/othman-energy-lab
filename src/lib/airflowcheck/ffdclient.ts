// Main-thread side of the FFD solver: starts ffd.worker.ts, reports progress,
// and can stop (keep the fields so far) or cancel (terminate the worker).

export interface FfdRunRequest {
  wasmUrl: string;
  /** Files placed in the solver's working folder: input.ffd and the SCI files it names. */
  files: Record<string, string>;
  maxSteps: number;
  /** Steps between convergence checks and progress messages (default 100). */
  chunk?: number;
  /** Converged when max |ΔT| over one chunk is below this, in K (default 0.1). */
  tol?: number;
  minSteps?: number;
  /** Inlet temperatures to set before the first step: [inlet id, T °C]. */
  inletT?: Array<[number, number]>;
}

export interface FfdProgress { steps: number; time: number; dTmax: number; ms: number }

export interface FfdResult {
  /** Interior cells per axis; arrays include one ghost layer: (nx+2)(ny+2)(nz+2), index i + (nx+2)(j + (ny+2)k). */
  dims: [number, number, number];
  T: Float64Array; U: Float64Array; V: Float64Array; W: Float64Array;
  x: Float64Array; y: Float64Array; z: Float64Array;
  steps: number; time: number;
  converged: boolean; stopped: boolean;
  history: Array<{ steps: number; dTmax: number }>;
  ms: number;
}

export type FfdToWorker =
  | { type: 'run'; req: FfdRunRequest }
  | { type: 'stop' }
  | { type: 'setInletT'; id: number; T: number };

export type FfdFromWorker =
  | ({ type: 'progress' } & FfdProgress)
  | ({ type: 'done' } & FfdResult)
  | { type: 'error'; message: string; log: string };

export class FfdCancelled extends Error {
  constructor() { super('Run cancelled.'); this.name = 'FfdCancelled'; }
}

export class FfdError extends Error {
  log: string;
  constructor(message: string, log: string) { super(message); this.name = 'FfdError'; this.log = log; }
}

export interface FfdRun {
  result: Promise<FfdResult>;
  /** Finish after the current chunk and return the fields so far. */
  stop(): void;
  /** Abort at once; result rejects with FfdCancelled. */
  cancel(): void;
  setInletT(id: number, T: number): void;
}

export function runFfd(req: FfdRunRequest, onProgress?: (p: FfdProgress) => void): FfdRun {
  const worker = new Worker(new URL('./ffd.worker.ts', import.meta.url), { type: 'module' });
  let settle: { resolve: (r: FfdResult) => void; reject: (e: Error) => void };
  const result = new Promise<FfdResult>((resolve, reject) => { settle = { resolve, reject }; });
  let done = false;
  const finish = () => { done = true; worker.terminate(); };

  worker.onmessage = (e: MessageEvent<FfdFromWorker>) => {
    const m = e.data;
    if (m.type === 'progress') onProgress?.(m);
    else if (m.type === 'done') { finish(); const { type, ...r } = m; settle.resolve(r); }
    else { finish(); settle.reject(new FfdError(m.message, m.log)); }
  };
  worker.onerror = e => { if (!done) { finish(); settle.reject(new FfdError(e.message || 'Solver worker failed.', '')); } };
  worker.postMessage({ type: 'run', req } satisfies FfdToWorker);

  return {
    result,
    stop: () => { if (!done) worker.postMessage({ type: 'stop' } satisfies FfdToWorker); },
    cancel: () => { if (!done) { finish(); settle.reject(new FfdCancelled()); } },
    setInletT: (id, T) => { if (!done) worker.postMessage({ type: 'setInletT', id, T } satisfies FfdToWorker); },
  };
}
