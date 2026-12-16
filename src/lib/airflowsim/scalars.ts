// Post-processing fields for the Data Hall Airflow Simulation: the scalar shown in the maps (temperature, velocity
// magnitude, static pressure, temperature-rise index), its range, banded colours and streamlines from the fan wall.
// All values in SI: °C, m/s, Pa (gauge, relative to the mean room pressure) and %.
import type { FfdModel } from './ffdmodel';
import { colourN, locate, sampleVel, T_HI, T_LO, type Field } from './field';

export type ScalarKind = 'T' | 'U' | 'p' | 'RI';
export const SCALARS: Array<[ScalarKind, string]> = [['T', 'Temperature'], ['U', 'Velocity magnitude'], ['p', 'Static pressure'], ['RI', 'Temperature rise index']];

const SOLID = 1;

/** Trilinear value of a cell-centred array at a point, solid cells ignored; NaN inside solids. */
export function sampleCell(f: Field, A: ArrayLike<number>, x: number, y: number, z: number): number {
  const [i0, i1, wx] = locate(f.cx, f.nx, x), [j0, j1, wy] = locate(f.cy, f.ny, y), [k0, k1, wz] = locate(f.cz, f.nz, z);
  const IM = f.nx + 2, IJ = IM * (f.ny + 2);
  let s = 0, w = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1 ? i1 : i0, j = c & 2 ? j1 : j0, k = c & 4 ? k1 : k0;
    const ww = (c & 1 ? wx : 1 - wx) * (c & 2 ? wy : 1 - wy) * (c & 4 ? wz : 1 - wz);
    if (ww <= 0) continue;
    const idx = i + IM * j + IJ * k;
    if (f.flags[idx] === SOLID) continue;
    s += ww * A[idx]; w += ww;
  }
  return w > 1e-9 ? s / w : NaN;
}

/** Values of every air cell for one scalar (for ranges and statistics). */
function airValues(kind: ScalarKind, f: Field, m: Pick<FfdModel, 'flow' | 'input'>, pOff = 0): number[] {
  const IM = f.nx + 2, IJ = IM * (f.ny + 2), out: number[] = [];
  const pRef = kind === 'p' ? meanP(f) + pOff / m.flow.rho : 0;
  for (let k = 1; k <= f.nz; k++) for (let j = 1; j <= f.ny; j++) for (let i = 1; i <= f.nx; i++) {
    const idx = i + IM * j + IJ * k;
    if (f.flags[idx] === SOLID) continue;
    if (kind === 'T') out.push(f.T[idx]);
    else if (kind === 'RI') out.push(ri(f.T[idx], m));
    else if (kind === 'p') { if (f.P) out.push(m.flow.rho * (f.P[idx] - pRef)); }
    else out.push(Math.hypot(0.5 * (f.U[idx - 1] + f.U[idx]), 0.5 * (f.V[idx - IM] + f.V[idx]), 0.5 * (f.W[idx - IJ] + f.W[idx])));
  }
  return out;
}

const pCache = new WeakMap<Field, number>();
/** Mean kinematic pressure over the air cells (the gauge reference). */
function meanP(f: Field): number {
  const c = pCache.get(f); if (c !== undefined) return c;
  if (!f.P) return 0;
  const IM = f.nx + 2, IJ = IM * (f.ny + 2);
  let s = 0, n = 0;
  for (let k = 1; k <= f.nz; k++) for (let j = 1; j <= f.ny; j++) for (let i = 1; i <= f.nx; i++) {
    const idx = i + IM * j + IJ * k; if (f.flags[idx] === SOLID) continue; s += f.P[idx]; n++;
  }
  const v = n ? s / n : 0; pCache.set(f, v); return v;
}

/** Temperature-rise index, %: 0 at the supply temperature, 100 at supply + server ΔT. */
const ri = (t: number, m: Pick<FfdModel, 'input'>) => (100 * (t - m.input.tSup)) / m.input.dT;

/** Point sampler of a scalar (SI). */
export type PRef = 'room' | 'cold' | 'hot' | 'ceiling';
type ZoneModel = Pick<FfdModel, 'flow' | 'input'> & Partial<Pick<FfdModel, 'racks'>>;
/** Mean static pressure (Pa) of the zones relative to the room mean: cold side (in front of every rack face), hot side
 *  (behind every rack), ceiling (top cell layer). */
export function pressureZones(f: Field, m: ZoneModel): Record<PRef, number> {
  const out: Record<PRef, number> = { room: 0, cold: NaN, hot: NaN, ceiling: NaN };
  if (!f.P) return out;
  const P = f.P, ref = meanP(f), rho = m.flow.rho;
  const avg = (cells: number[], w: number[]) => { let s = 0, a = 0; cells.forEach((c, n) => { s += P[c] * w[n]; a += w[n]; }); return a > 0 ? rho * (s / a - ref) : NaN; };
  const racks = m.racks ?? [];
  if (racks.length) { out.cold = avg(racks.flatMap((r) => r.cells), racks.flatMap((r) => r.areas)); out.hot = avg(racks.flatMap((r) => r.backCells), racks.flatMap((r) => r.areas)); }
  const IM = f.nx + 2, IJ = IM * (f.ny + 2), top: number[] = [];
  for (let j = 1; j <= f.ny; j++) for (let i = 1; i <= f.nx; i++) { const idx = i + IM * j + IJ * f.nz; if (f.flags[idx] !== SOLID) top.push(idx); }
  out.ceiling = avg(top, top.map(() => 1));
  return out;
}
const pOffset = (f: Field, m: ZoneModel, ref: PRef = 'room') => (ref === 'room' ? 0 : pressureZones(f, m)[ref] || 0);

export function scalarAt(kind: ScalarKind, f: Field, m: ZoneModel, pref: PRef = 'room'): (x: number, y: number, z: number) => number {
  if (kind === 'T') return (x, y, z) => sampleCell(f, f.T, x, y, z);
  if (kind === 'RI') return (x, y, z) => ri(sampleCell(f, f.T, x, y, z), m);
  if (kind === 'p') {
    if (!f.P) return () => NaN;
    const ref = meanP(f) + pOffset(f, m, pref) / m.flow.rho, P = f.P;
    return (x, y, z) => m.flow.rho * (sampleCell(f, P, x, y, z) - ref);
  }
  return (x, y, z) => { const u = sampleVel(f, x, y, z); return u ? Math.hypot(u[0], u[1], u[2]) : NaN; };
}

const pct = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] : NaN; };
/** Round a range outward to a readable step. */
function nice(lo: number, hi: number): [number, number] {
  const span = hi - lo || Math.abs(hi) || 1, mag = 10 ** Math.floor(Math.log10(span / 5)), st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => span / k <= 8) ?? mag * 10;
  return [Math.floor(lo / st) * st, Math.ceil(hi / st) * st];
}

/** Default colour range of a scalar: the fixed 18–38 °C scale for temperature, else the 1st–99th percentile of the air cells. */
export function autoRange(kind: ScalarKind, f: Field | null, m: ZoneModel | null, pref: PRef = 'room'): [number, number] {
  if (kind === 'T') return [T_LO, T_HI];
  if (kind === 'RI') return [0, 100];
  if (!f || !m) return kind === 'U' ? [0, 2] : [-5, 5];
  const v = airValues(kind, f, m, kind === 'p' ? pOffset(f, m, pref) : 0);
  if (!v.length) return kind === 'U' ? [0, 2] : [-5, 5];
  if (kind === 'U') return nice(0, Math.max(0.1, pct(v, 0.99)));
  return nice(pct(v, 0.01), pct(v, 0.99));
}

/** RGB of a value on [lo, hi]; bands > 0 gives a stepped (banded) scale. */
export function colourOf(v: number, lo: number, hi: number, bands = 0): [number, number, number] {
  let s = (v - lo) / (hi - lo || 1);
  s = Math.min(1, Math.max(0, s));
  if (bands > 1) s = Math.min(bands - 1, Math.floor(s * bands)) / (bands - 1);
  return colourN(s);
}

/** CSS gradient of the scale, smooth or banded. */
export function cssScale(bands = 0): string {
  if (bands > 1) {
    const st: string[] = [];
    for (let n = 0; n < bands; n++) { const c = colourN(n / (bands - 1)).join(','); st.push(`rgb(${c}) ${(100 * n) / bands}%`, `rgb(${c}) ${(100 * (n + 1)) / bands}%`); }
    return `linear-gradient(90deg, ${st.join(', ')})`;
  }
  return `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((s) => `rgb(${colourN(s).join(',')}) ${s * 100}%`).join(', ')})`;
}

/** Contour levels for a range: every band edge, or about 20 readable steps when smooth. */
export function levels(lo: number, hi: number, bands = 0): number[] {
  if (!(hi > lo)) return [];
  if (bands > 1) return Array.from({ length: bands - 1 }, (_, n) => lo + ((hi - lo) * (n + 1)) / bands);
  const raw = (hi - lo) / 20, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(10));
  return out;
}

export interface Streamline { pts: Array<[number, number, number]>; t: number[] }

/** Streamlines from the running fan wall unit faces (RK2, fixed step in m), stopped at solids, outlets or slow air. */
export function streamlines(f: Field, m: Pick<FfdModel, 'units' | 'Lx' | 'Ly' | 'Lz'> & Partial<Pick<FfdModel, 'racks'>>, o: { perUnit?: number; perRack?: number; from?: 'units' | 'racks' | 'both'; step?: number; maxLen?: number } = {}): Streamline[] {
  const per = o.perUnit ?? 12, h = o.step ?? 0.12, maxN = Math.round((o.maxLen ?? 80) / h), from = o.from ?? 'units';
  const out: Streamline[] = [];
  const vel = (p: number[]) => sampleVel(f, p[0], p[1], p[2]);
  const inside = (p: number[]) => p[0] > 0.02 && p[1] > 0.02 && p[2] > 0.02 && p[0] < m.Lx - 0.02 && p[1] < m.Ly - 0.02 && p[2] < m.Lz - 0.02;
  const seeds: number[][] = [];
  if (from !== 'racks') for (const u of m.units) {
    if (!u.running) continue;
    const b = u.box, cols = Math.max(2, Math.round(Math.sqrt(per * (b.y1 - b.y0) / Math.max(0.1, b.z1 - b.z0)))), rows = Math.max(2, Math.ceil(per / cols));
    const x0 = u.side === 1 ? b.x0 - 0.06 : b.x0 + 0.06;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) seeds.push([x0, b.y0 + ((c + 0.5) / cols) * (b.y1 - b.y0), b.z0 + ((r + 0.5) / rows) * (b.z1 - b.z0)]);
  }
  // rack exhausts: points just behind the back face (the hot side), spread over the face
  if (from !== 'units') for (const r of m.racks ?? []) {
    if (!(r.q > 0)) continue;
    const n = Math.max(1, o.perRack ?? 2), b = r.box, ax = r.facing === '-x' || r.facing === '+x' ? 'x' : 'y', back = r.facing.startsWith('-') ? 1 : -1;
    for (let q = 0; q < n; q++) {
      const s = (q + 0.5) / n, z = b.z0 + (0.25 + 0.5 * s) * (b.z1 - b.z0);
      seeds.push(ax === 'x' ? [back > 0 ? b.x1 + 0.06 : b.x0 - 0.06, b.y0 + s * (b.y1 - b.y0), z] : [b.x0 + s * (b.x1 - b.x0), back > 0 ? b.y1 + 0.06 : b.y0 - 0.06, z]);
    }
  }
  for (const seed of seeds) {
    {
      let p = seed.slice();
      const pts: Array<[number, number, number]> = [[p[0], p[1], p[2]]], t: number[] = [sampleCell(f, f.T, p[0], p[1], p[2])];
      for (let n = 0; n < maxN; n++) {
        const v1 = vel(p); if (!v1) break;
        const s1 = Math.hypot(v1[0], v1[1], v1[2]); if (s1 < 0.03) break;
        const mid = p.map((q, k) => q + (0.5 * h * v1[k]) / s1);
        const v2 = vel(mid); if (!v2) break;
        const s2 = Math.hypot(v2[0], v2[1], v2[2]); if (s2 < 0.03) break;
        const nx = p.map((q, k) => q + (h * v2[k]) / s2);
        if (!inside(nx)) break;
        const tt = sampleCell(f, f.T, nx[0], nx[1], nx[2]); if (Number.isNaN(tt)) break;
        p = nx; pts.push([p[0], p[1], p[2]]); t.push(tt);
      }
      if (pts.length > 4) out.push({ pts, t });
    }
  }
  return out;
}

/** Mesh statistics for the quality block. */
export function meshStats(m: Pick<FfdModel, 'fx' | 'fy' | 'fz' | 'racks' | 'input'>) {
  const d = (f: number[]) => f.slice(1).map((v, n) => v - f[n]);
  const dx = d(m.fx), dy = d(m.fy), dz = d(m.fz);
  const all = [...dx, ...dy, ...dz];
  const mnx = Math.min(...dx), mxx = Math.max(...dx), mny = Math.min(...dy), mxy = Math.max(...dy), mnz = Math.min(...dz), mxz = Math.max(...dz);
  let ar = 1;
  const r3 = (a: number, b: number, c: number) => Math.max(a, b, c) / Math.min(a, b, c);
  for (const a of new Set(dx)) for (const b of new Set(dy)) ar = Math.max(ar, r3(a, b, mnz), r3(a, b, mxz));
  // cells across the first aisle (between the first two rows) and up the rack face
  const across = m.input.orientation === 'perpendicular' ? 'y' : 'x', faces = across === 'y' ? m.fy : m.fx;
  const rows = [...new Set(m.racks.map((r) => r.row))].sort((a, b) => a - b);
  let aisle = NaN;
  if (rows.length > 1) {
    const b0 = m.racks.find((r) => r.row === rows[0])!.box, b1 = m.racks.find((r) => r.row === rows[1])!.box;
    const lo = Math.min(b0[`${across}1` as 'x1'], b1[`${across}1` as 'x1']), hi = Math.max(b0[`${across}0` as 'x0'], b1[`${across}0` as 'x0']);
    aisle = faces.slice(1).filter((v, n) => (faces[n] + v) / 2 > lo && (faces[n] + v) / 2 < hi).length;
  }
  const rackH = m.input.rackH, up = m.fz.slice(1).filter((v, n) => (m.fz[n] + v) / 2 < rackH).length;
  return { min: Math.min(...all), max: Math.max(...all), dx: [mnx, mxx], dy: [mny, mxy], dz: [mnz, mxz], aspect: ar, aisle, rackFace: up };
}
