// Main-thread side of the FFD solver: starts ffd.worker.ts, reports progress,
// and can stop (keep the fields so far) or cancel (terminate the worker).
import type { RunOptions, RunProgress, RunResult } from './ffdrunner';

export type { RunOptions, RunProgress, RunResult };

export interface FfdRunRequest {
  wasmUrl: string;
  /** Files placed in the solver's working folder: input.ffd and the SCI files it names. */
  files: Record<string, string>;
  options: RunOptions;
}

export type FfdToWorker =
  | { type: 'run'; req: FfdRunRequest }
  | { type: 'stop' }
  | { type: 'setInletT'; id: number; T: number };

export type FfdFromWorker =
  | ({ type: 'progress' } & RunProgress)
  | ({ type: 'done' } & RunResult)
  | { type: 'error'; message: string; log: string };

export class FfdCancelled extends Error {
  constructor() { super('Run cancelled.'); this.name = 'FfdCancelled'; }
}

export class FfdError extends Error {
  log: string;
  constructor(message: string, log: string) { super(message); this.name = 'FfdError'; this.log = log; }
}

export interface FfdRun {
  result: Promise<RunResult>;
  /** Finish after the current chunk and return the fields so far. */
  stop(): void;
  /** Abort at once; result rejects with FfdCancelled. */
  cancel(): void;
  setInletT(id: number, T: number): void;
}

export function runFfd(req: FfdRunRequest, onProgress?: (p: RunProgress) => void): FfdRun {
  const worker = new Worker(new URL('./ffd.worker.ts', import.meta.url), { type: 'module' });
  let settle!: { resolve: (r: RunResult) => void; reject: (e: Error) => void };
  const result = new Promise<RunResult>((resolve, reject) => { settle = { resolve, reject }; });
  let done = false;
  const finish = () => { done = true; worker.terminate(); };

  worker.onmessage = (e: MessageEvent<FfdFromWorker>) => {
    const m = e.data;
    if (m.type === 'progress') { const { type, ...p } = m; onProgress?.(p); }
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
