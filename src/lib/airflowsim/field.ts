// Reading the solved FFD field: interpolation for the maps, rack inlet and return temperatures, and the
// results summary (all KPIs, verdict and hints come from here, i.e. from the simulation).
import type { FfdModel } from './ffdmodel';
import { serverCount, serverProbes, serverRise } from './servers';
export { serverProbes, serverRise, type ServerProbe } from './servers';
import type { RunResult, GapResult } from './ffdrunner';
import { CLASSES, limitsOf, hallResults, hints, verdict, UNEVEN_SHARE, type HallResults, type Hint, type RackResult, type Verdict } from './metrics';

/** Colour scale of all maps, °C. */
export const T_LO = 18, T_HI = 38;
const STOPS: Array<[number, [number, number, number]]> = [
  [0, [32, 84, 168]],      // blue
  [0.25, [24, 150, 160]],  // teal
  [0.5, [64, 168, 72]],    // green
  [0.75, [240, 196, 40]],  // yellow
  [1, [196, 36, 36]],      // red
];
/** RGB of a temperature on the 18–38 °C scale (clamped). */
export function colour(t: number): [number, number, number] {
  return colourN((t - T_LO) / (T_HI - T_LO));
}
/** RGB at a position 0…1 of the colour scale (clamped). */
export function colourN(s0: number): [number, number, number] {
  const s = Math.min(1, Math.max(0, s0));
  for (let n = 1; n < STOPS.length; n++) {
    const [s1, c1] = STOPS[n];
    if (s <= s1) {
      const [s0, c0] = STOPS[n - 1], w = (s - s0) / (s1 - s0);
      return [0, 1, 2].map(k => Math.round(c0[k] + (c1[k] - c0[k]) * w)) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}
export const CSS_GRADIENT = `linear-gradient(90deg, ${STOPS.map(([s, c]) => `rgb(${c.join(',')}) ${s * 100}%`).join(', ')})`;

const SOLID = 1;

export interface Field {
  nx: number; ny: number; nz: number;
  /** Cell-centre coordinates, index 1..n (index 0 and n+1 unused). */
  cx: Float64Array; cy: Float64Array; cz: Float64Array;
  T: Float64Array; U: Float64Array; V: Float64Array; W: Float64Array; flags: Float64Array;
  /** Kinematic pressure (Pa = ρ·P), when the run returned it. */
  P?: Float64Array;
}

const centres = (f: number[]) => {
  const c = new Float64Array(f.length + 1);
  for (let i = 1; i < f.length; i++) c[i] = (f[i - 1] + f[i]) / 2;
  return c;
};

export function makeField(m: Pick<FfdModel, 'nx' | 'ny' | 'nz' | 'fx' | 'fy' | 'fz'>, r: Pick<RunResult, 'T' | 'U' | 'V' | 'W' | 'flags'> & { P?: Float64Array }): Field {
  return { nx: m.nx, ny: m.ny, nz: m.nz, cx: centres(m.fx), cy: centres(m.fy), cz: centres(m.fz), T: r.T, U: r.U, V: r.V, W: r.W, flags: r.flags, P: r.P };
}

/** Bracketing cell centres along one axis: [lower index, upper index, weight of the upper]. Clamped to 1..n. */
export function locate(c: Float64Array, n: number, v: number): [number, number, number] {
  if (v <= c[1]) return [1, 1, 0];
  if (v >= c[n]) return [n, n, 0];
  let lo = 1, hi = n;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid] <= v) lo = mid; else hi = mid; }
  return [lo, hi, (v - c[lo]) / (c[hi] - c[lo])];
}

/** Trilinear temperature at a point, ignoring solid cells (racks, containment panels); NaN inside solids. */
export function sampleT(f: Field, x: number, y: number, z: number): number {
  const [i0, i1, wx] = locate(f.cx, f.nx, x), [j0, j1, wy] = locate(f.cy, f.ny, y), [k0, k1, wz] = locate(f.cz, f.nz, z);
  const IM = f.nx + 2, IJ = IM * (f.ny + 2);
  let s = 0, w = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1 ? i1 : i0, j = c & 2 ? j1 : j0, k = c & 4 ? k1 : k0;
    const ww = (c & 1 ? wx : 1 - wx) * (c & 2 ? wy : 1 - wy) * (c & 4 ? wz : 1 - wz);
    if (ww <= 0) continue;
    const idx = i + IM * j + IJ * k;
    if (f.flags[idx] === SOLID) continue;
    s += ww * f.T[idx]; w += ww;
  }
  return w > 1e-9 ? s / w : NaN;
}

/** Trilinear air velocity [u, v, w] (m/s) at a point from the cell-centre averages of the face velocities;
 *  solid cells ignored, null inside solids. */
export function sampleVel(f: Field, x: number, y: number, z: number): [number, number, number] | null {
  const [i0, i1, wx] = locate(f.cx, f.nx, x), [j0, j1, wy] = locate(f.cy, f.ny, y), [k0, k1, wz] = locate(f.cz, f.nz, z);
  const IM = f.nx + 2, IJ = IM * (f.ny + 2);
  let u = 0, v = 0, w = 0, s = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1 ? i1 : i0, j = c & 2 ? j1 : j0, k = c & 4 ? k1 : k0;
    const ww = (c & 1 ? wx : 1 - wx) * (c & 2 ? wy : 1 - wy) * (c & 4 ? wz : 1 - wz);
    if (ww <= 0) continue;
    const idx = i + IM * j + IJ * k;
    if (f.flags[idx] === SOLID) continue;
    u += ww * 0.5 * (f.U[idx - 1] + f.U[idx]);
    v += ww * 0.5 * (f.V[idx - IM] + f.V[idx]);
    w += ww * 0.5 * (f.W[idx - IJ] + f.W[idx]);
    s += ww;
  }
  return s > 1e-9 ? [u / s, v / s, w / s] : null;
}

/** Flow-weighted return air temperature over the return faces, °C. */
export function returnTemp(m: Pick<FfdModel, 'ports'>, r: Pick<RunResult, 'T' | 'U' | 'V' | 'W'>): number {
  let q = 0, qt = 0;
  for (const p of m.ports) if (p.kind === 'return') for (const f of p.faces) {
    const v = Math.max(0, (f.comp === 'U' ? r.U : f.comp === 'V' ? r.V : r.W)[f.idx] * f.sign) * f.area;
    q += v; qt += v * r.T[f.cell];
  }
  return q > 0 ? qt / q : NaN;
}

export interface Summary {
  racks: RackResult[];
  /** Pressure difference cold side → hot side at each rack, Pa (area average over the rack face); NaN when not computed. */
  dP: number[];
  /** Racks where the cold side is not above the hot side (dP below DP_MIN), with containment only. */
  lowDP: string[];
  tRet: number;
  res: HallResults;
  hints: Hint[];
  /** Racks of the row with the hottest inlet, in order along the row. */
  worstRow: RackResult[];
  farEndHot: boolean;
  /** Heat carried out by the returns / IT load at the end of the run. */
  heat: number;
  imbalance: number;
  /** Rack-level and server-level assessments; res.verdict is the worse of the two. */
  rackVerdict?: Verdict;
  serverVerdict?: Verdict;
  /** Server inlets: every rack split into equal-height servers (n = 1 at the bottom). */
  servers: ServerResult[];
}

export interface ServerResult { rack: string; rackIdx: number; n: number; z0: number; z1: number; tIn: number; kW: number; q: number }

/** Server inlet temperatures (servers numbered from the bottom), from the sampling weights plus the blanking rise.
 *  With pressure-driven rack gaps the intake of a server is the air in front of it mixed with the hot air that
 *  recirculates through the gaps of its height band (no fixed rise then). */
export function serverInlets(m: Pick<FfdModel, 'racks' | 'nx' | 'ny' | 'fz' | 'input' | 'blankLeak'>, T: ArrayLike<number>, gaps?: GapResult[]): ServerResult[] {
  const N = serverCount(m.input), rise = serverRise(m);
  return serverProbes(m).map((p) => {
    const r = m.racks[p.rackIdx];
    let t = 0;
    p.cells.forEach((c, q) => { t += p.w[q] * T[c]; });
    const zc = (p.z0 + p.z1) / 2, b = gaps?.[p.rackIdx]?.bands.find((x) => zc >= x.zlo && zc < x.zhi);
    if (b && b.qs > 0 && b.q < 0) t = ((b.qs + b.q) * t - b.q * b.th) / b.qs;
    return { rack: r.id, rackIdx: p.rackIdx, n: p.n, z0: p.z0, z1: p.z1, tIn: t + rise, kW: r.kW / N, q: r.q / N };
  });
}

/** Pressure-driven rack gaps, summed: bypass (cold → hot) and recirculation (hot → cold) as m³/s and as a share of
 *  the rack airflow, the opening area as a share of the rack face, and the rack with the largest recirculation. */
export function gapSummary(m: Pick<FfdModel, 'racks' | 'gap'>, r: Pick<RunResult, 'gaps'>) {
  if (!m.gap || !r.gaps?.length) return null;
  let qs = 0, by = 0, rc = 0, worst = { id: '', pct: 0 };
  const racks = r.gaps.map((g, n) => {
    const b = g.bands.reduce((a, x) => a + Math.max(0, x.q), 0), c = g.bands.reduce((a, x) => a + Math.max(0, -x.q), 0), q = m.racks[n].q;
    qs += q; by += b; rc += c;
    if (q > 0 && c / q > worst.pct) worst = { id: m.racks[n].id, pct: c / q };
    return { id: m.racks[n].id, bypass: b, recirc: c, q, bands: g.bands };
  });
  return { openShare: m.gap.share, level: m.gap.level, bypass: by, recirc: rc, qRacks: qs, bypassShare: qs > 0 ? by / qs : 0, recircShare: qs > 0 ? rc / qs : 0, worst, racks };
}

/** Static pressure on both sides of a rack over one height band, Pa (gauge, see rackPressureBands). */
export interface RackPressureBand { z0: number; z1: number; cold: number; hot: number; dp: number }

/** Bands used for the cold- and hot-side static pressure readings (bottom, middle, top of the rack face). */
export const PRESSURE_BANDS = 3;

/** Cold-side and hot-side static pressure of every rack at the same elevations: the first cell in front of the
 *  rack and the matching cell behind it, averaged over equal-height bands of the rack face (same sampling as the
 *  server inlets). Pressure reference: the return openings, held at p = 0 by the solver, so every reading is a
 *  gauge pressure relative to the return air path. */
export function rackPressureBands(m: Pick<FfdModel, 'racks' | 'nx' | 'ny' | 'fz' | 'input' | 'flow'>, P: ArrayLike<number>, bands = PRESSURE_BANDS) {
  const probes = serverProbes(m, bands);
  return m.racks.map((r, idx) => {
    const back = new Map<number, number>();
    r.cells.forEach((c, n) => back.set(c, r.backCells?.[n] ?? c));
    const rows: RackPressureBand[] = probes.filter((p) => p.rackIdx === idx).map((p) => {
      let pc = 0, ph = 0;
      p.cells.forEach((c, q) => { pc += p.w[q] * P[c]; ph += p.w[q] * P[back.get(c) ?? c]; });
      return { z0: p.z0, z1: p.z1, cold: pc * m.flow.rho, hot: ph * m.flow.rho, dp: (pc - ph) * m.flow.rho };
    });
    return { rack: r.id, rackIdx: idx, bands: rows };
  });
}

/** Cold-to-hot pressure difference below which a rack is reported (Pa): the cold side must stay above the hot side. */
export const DP_MIN = 0;

/** Area-averaged pressure difference, cold side (in front) minus hot side (behind), for each rack, Pa. */
export function rackDP(m: Pick<FfdModel, 'racks' | 'flow'>, r: Partial<Pick<RunResult, 'P'>>): number[] {
  if (!r.P) return m.racks.map(() => NaN);
  const P = r.P;
  return m.racks.map(k => {
    let s = 0, a = 0;
    k.cells.forEach((c, n) => { s += (P[c] - P[k.backCells?.[n] ?? c]) * k.areas[n]; a += k.areas[n]; });
    return (s / a) * m.flow.rho;
  });
}

/** True when the racks in the far 40 % of the hall (from the nearest fan wall) run more than 1 K hotter than the rest. */
export function farEndHot(m: Pick<FfdModel, 'Lx' | 'racks'> & { sides?: 1 | 2 }, tIn: number[]): boolean {
  const far: number[] = [], near: number[] = [];
  const two = m.sides === 2, lim = two ? 0.3 * m.Lx : 0.6 * m.Lx;
  m.racks.forEach((r, n) => { const x = (r.box.x0 + r.box.x1) / 2, d = two ? Math.min(x, m.Lx - x) : x; (d > lim ? far : near).push(tIn[n]); });
  if (!far.length || !near.length) return false;
  const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  return avg(far) > avg(near) + 1;
}

/** True when the running fan wall units are off-centre relative to the rack load along the wall (UNEVEN_SHARE). */
export function unevenSupply(m: Pick<FfdModel, 'units' | 'racks'>): boolean {
  const run = m.units.filter(u => u.running), qs = run.reduce((a, u) => a + u.q, 0), ql = m.racks.reduce((a, r) => a + r.q, 0);
  if (!(qs > 0) || !(ql > 0)) return false;
  const ys = run.reduce((a, u) => a + u.q * (u.box.y0 + u.box.y1) / 2, 0) / qs, yl = m.racks.reduce((a, r) => a + r.q * (r.box.y0 + r.box.y1) / 2, 0) / ql;
  const w = Math.max(...m.racks.map(r => r.box.y1)) - Math.min(...m.racks.map(r => r.box.y0));
  return w > 0 && Math.abs(ys - yl) > UNEVEN_SHARE * w;
}

export function summarise(m: FfdModel, r: RunResult): Summary {
  const inp = m.input;
  // server intake = air in front of the rack + internal recirculation through blanking-panel gaps
  const rise = (m.blankLeak ?? 0) / (1 - (m.blankLeak ?? 0)) * inp.dT;
  const front = r.rackTin.slice(0, m.racks.length);   // equipment intakes follow the racks
  // with pressure-driven rack gaps the rack intake is the coupled mix (front air + recirculated hot air)
  const tIn = r.gaps?.length ? m.racks.map((_, n) => r.gaps![n]?.tIn ?? front[n]) : front.map(t => t + rise);
  const racks: RackResult[] = m.racks.map((k, n) => ({ id: k.id, row: k.row, pos: k.pos, tIn: tIn[n] }));
  const tRet = returnTemp(m, r);
  const res = hallResults({ racks, tRet, tSup: inp.tSup, dTserver: inp.dT, flow: m.flow, cls: limitsOf(inp), standby: m.standby ?? inp.unitsStandby,
    tOutAvg: (() => { const qs = m.racks.reduce((a, k) => a + k.q, 0), base = r.gaps?.length ? tIn : front; return qs > 0 ? m.racks.reduce((a, k, n) => a + k.q * (base[n] + k.dT), 0) / qs : NaN; })() });
  const far = farEndHot(m, tIn);
  const dP = rackDP(m, r);
  const lowDP = inp.containment === 'none' ? [] : m.racks.filter((_, n) => dP[n] < DP_MIN).map(k => k.id);
  const h = hints({ res, flow: m.flow, containment: inp.containment, endDoors: inp.endDoors, farEndHot: far, cls: limitsOf(inp), tSup: inp.tSup, lowDP, minDP: inp.containment === 'none' ? NaN : Math.min(...dP), nRacks: m.racks.length, reach: m.reach, sides: m.sides,
    unitsOff: m.units.filter(u => u.failed).map(u => u.name), unevenSupply: unevenSupply(m) });
  const worstRow = res.worst ? racks.filter(k => k.row === res.worst!.row).sort((a, b) => a.pos - b.pos) : [];
  const last = r.history[r.history.length - 1];
  const servers = r.T ? serverInlets(m, r.T, r.gaps) : [];
  // overall status: the worse of the rack-level and the server-level assessment (same limits, same airflow rule)
  const rackVerdict = res.verdict, standby = m.standby ?? inp.unitsStandby;
  const serverVerdict = servers.length ? verdict(servers.map(x => x.tIn), limitsOf(inp), m.flow.ar, standby) : rackVerdict;
  const rank: Record<Verdict, number> = { pass: 0, warning: 1, fail: 2 };
  const overall = rank[serverVerdict] > rank[rackVerdict] ? serverVerdict : rackVerdict;
  return { racks, dP, lowDP, tRet, res: { ...res, verdict: overall }, hints: h, worstRow, farEndHot: far, heat: last?.heat ?? NaN, imbalance: last?.imbalance ?? NaN, servers, rackVerdict, serverVerdict };
}

export const classLimits = (cls: keyof typeof CLASSES) => CLASSES[cls];
