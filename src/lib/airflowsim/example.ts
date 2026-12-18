// Precomputed worked example: a genuine solver result for DEFAULT_INPUT on the Quick grid, stored as one gzip file
// (public/airflow/example-quick.bin.gz) so the phone app can open with live contours without running the solver.
// The file carries a hash of the model files + run options and of ffd.wasm; the app uses it only when both match the
// current build, so a changed solver, model or assumption can never show stale numbers (tests/example.test.ts
// fails until the file is regenerated: GEN_EXAMPLE=1 npx vitest run tests/example.test.ts).
import type { RunResult } from './ffdrunner';

export const EXAMPLE_FORMAT = 1;
export const EXAMPLE_FILE = 'example-quick.bin.gz';
const ARR = ['T', 'U', 'V', 'W', 'P', 'x', 'y', 'z', 'flags'] as const;
const MAGIC = 0x584c454f; // 'OELX'

export interface ExampleHeader {
  format: number; mode: 'quick'; input: string; modelHash: string; wasmHash: string; generated: string;
  result: Omit<RunResult, (typeof ARR)[number]>;
  lengths: number[];
}

export async function sha256(data: string | Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  const h = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Hash of everything the solver reads for a model: the case files and the run options. */
export const modelHash = (files: Record<string, string>, opts: unknown) => sha256(JSON.stringify({ files, opts }));

/** Binary layout: magic, format, header length, header JSON (padded to 8 bytes), then the field arrays as float64. */
export function encodeExample(h: Omit<ExampleHeader, 'result' | 'lengths' | 'format'>, r: RunResult): Uint8Array {
  const { T, U, V, W, P, x, y, z, flags, ...rest } = r;
  const arrs = [T, U, V, W, P, x, y, z, flags];
  const head = new TextEncoder().encode(JSON.stringify({ ...h, format: EXAMPLE_FORMAT, result: rest, lengths: arrs.map((a) => a.length) }));
  const off = Math.ceil((12 + head.length) / 8) * 8;
  const total = off + arrs.reduce((s, a) => s + a.length * 8, 0);
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, EXAMPLE_FORMAT, true); dv.setUint32(8, head.length, true);
  out.set(head, 12);
  let p = off;
  for (const a of arrs) { out.set(new Uint8Array(Float64Array.from(a).buffer), p); p += a.length * 8; }
  return out;
}

export function decodeExample(buf: ArrayBuffer): { header: ExampleHeader; result: RunResult } {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC || dv.getUint32(4, true) !== EXAMPLE_FORMAT) throw new Error('Unknown example format');
  const n = dv.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, n))) as ExampleHeader;
  let p = Math.ceil((12 + n) / 8) * 8;
  const arrs: Record<string, Float64Array> = {};
  ARR.forEach((k, i) => { const len = header.lengths[i]; arrs[k] = new Float64Array(buf.slice(p, p + len * 8)); p += len * 8; });
  return { header, result: { ...header.result, ...arrs } as unknown as RunResult };
}

/** Fetch and unpack the file (gzip via DecompressionStream); null when it is missing or the browser cannot unpack it. */
export async function fetchExample(url: string): Promise<{ header: ExampleHeader; result: RunResult } | null> {
  const r = await fetch(url);
  if (!r.ok) return null;
  let buf = await r.arrayBuffer();
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] === 0x1f && b[1] === 0x8b) {   // still gzip (not unpacked by the server's content encoding)
    if (typeof DecompressionStream === 'undefined') return null;
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return decodeExample(buf);
}
