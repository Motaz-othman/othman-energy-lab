// Chen zero-equation eddy viscosity (ffd/wasm/chen_patched.c): diagnostic correction of the vertical velocity
// reference (upstream uses var[Z], the z coordinate, where var[VZ] is meant). The routine is called inside each
// built binary through ffd_chen_nut(i, j, k) on a real case, after writing chosen velocities into solver memory.
//   verification/ffd/ffd_chen_orig.wasm  built without flags: the upstream routine
//   verification/ffd/ffd_chenfix.wasm    built with -DFFD_CHEN_W_FIX
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, DEFAULT_INPUT } from '../src/lib/airflowsim/ffdmodel';

type Ex = {
  memory: WebAssembly.Memory; ffd_init(): number; ffd_free(): void; ffd_dim(a: number): number;
  ffd_get_U(): number; ffd_get_V(): number; ffd_get_W(): number; ffd_get_coord(a: number): number;
  ffd_chen_nut(i: number, j: number, k: number): number; ffd_chen_which(): number;
};
const CHEN_A = 0.03874;

async function load(path: string) {
  const m = buildModel(DEFAULT_INPUT, 'quick'), enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir]);
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(readFileSync(path)), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as Ex;
  expect(x.ffd_init()).toBe(0);
  const im = x.ffd_dim(0), jm = x.ffd_dim(1), km = x.ffd_dim(2), n = (im + 2) * (jm + 2) * (km + 2);
  const arr = (p: number) => new Float64Array(x.memory.buffer, p, n);
  const IX = (i: number, j: number, k: number) => i + (im + 2) * j + (im + 2) * (jm + 2) * k;
  const [X, Y, Z] = [0, 1, 2].map((a) => arr(x.ffd_get_coord(a)));
  // mixing length exactly as the routine computes it (nearest boundary node in each direction)
  const len = (i: number, j: number, k: number) => {
    const c = IX(i, j, k);
    const lx = Math.min(X[c] - X[IX(0, j, k)], X[IX(im + 1, j, k)] - X[c]);
    const ly = Math.min(Y[c] - Y[IX(i, 0, k)], Y[IX(i, jm, k)] - Y[c]);
    const lz = Math.min(Z[c] - Z[IX(i, j, 0)], Z[IX(i, j, km + 1)] - Z[c]);
    return Math.min(lx, ly, lz);
  };
  return { x, im, jm, km, IX, U: arr(x.ffd_get_U()), V: arr(x.ffd_get_V()), W: arr(x.ffd_get_W()), Z, len };
}
// interior cells away from every wall, at low, middle and high level
const probes = (im: number, jm: number, km: number) => [[Math.floor(im / 2), Math.floor(jm / 2), 2], [Math.floor(im / 3), Math.floor(jm / 3), Math.floor(km / 2)], [Math.floor(im / 2), Math.floor(jm / 2), km - 2]];

describe('Chen eddy viscosity, corrected routine (FFD_CHEN_W_FIX)', () => {
  it('is the corrected routine', async () => {
    const s = await load('verification/ffd/ffd_chenfix.wasm');
    expect(s.x.ffd_chen_which()).toBe(1);
    s.x.ffd_free();
  });

  it('stationary air gives zero eddy viscosity at every height', async () => {
    const s = await load('verification/ffd/ffd_chenfix.wasm');
    s.U.fill(0); s.V.fill(0); s.W.fill(0);
    for (const [i, j, k] of probes(s.im, s.jm, s.km)) {
      expect(s.len(i, j, k)).toBeGreaterThan(0);
      expect(s.Z[s.IX(i, j, k)]).toBeGreaterThan(0.1);
      expect(s.x.ffd_chen_nut(i, j, k)).toBe(0);
    }
    s.x.ffd_free();
  });

  it('the velocity magnitude uses u, v and w (and not the z coordinate)', async () => {
    const s = await load('verification/ffd/ffd_chenfix.wasm');
    for (const [i, j, k] of probes(s.im, s.jm, s.km)) {
      const c = s.IX(i, j, k), l = s.len(i, j, k);
      for (const [u, v, w] of [[3, 4, 12], [0, 0, 1], [1, 0, 0], [0, -2, 0], [0.3, -0.4, 0]]) {
        s.U.fill(0); s.V.fill(0); s.W.fill(0);
        s.U[c] = u; s.V[c] = v; s.W[c] = w;
        expect(s.x.ffd_chen_nut(i, j, k)).toBeCloseTo(CHEN_A * l * Math.hypot(u, v, w), 12);
      }
    }
    s.x.ffd_free();
  });
});

describe('Chen eddy viscosity, upstream routine (preserved, no flag)', () => {
  it('is the upstream routine, and it uses the z coordinate in place of w', async () => {
    const s = await load('verification/ffd/ffd_chen_orig.wasm');
    expect(s.x.ffd_chen_which()).toBe(0);
    for (const [i, j, k] of probes(s.im, s.jm, s.km)) {
      const c = s.IX(i, j, k), l = s.len(i, j, k), z = s.Z[c];
      s.U.fill(0); s.V.fill(0); s.W.fill(0);
      expect(s.x.ffd_chen_nut(i, j, k)).toBeCloseTo(CHEN_A * l * z, 12);           // stationary air: not zero
      s.W[c] = 5;
      expect(s.x.ffd_chen_nut(i, j, k)).toBeCloseTo(CHEN_A * l * z, 12);           // w has no effect
      s.U[c] = 3; s.V[c] = 4;
      expect(s.x.ffd_chen_nut(i, j, k)).toBeCloseTo(CHEN_A * l * Math.hypot(3, 4, z), 12);
    }
    s.x.ffd_free();
  });
});
