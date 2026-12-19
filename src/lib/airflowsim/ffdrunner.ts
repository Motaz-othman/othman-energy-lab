// Solver loop shared by the browser worker and the Node tests: steps FFD through the step API, couples the
// rack faces (back = front + ΔT), checks convergence and reports progress.

import { serverProbes, serverRise, gapSpec } from './servers';
import type { FfdModel } from './ffdmodel';
import { limitsOf } from './metrics';

export interface FfdExports {
  memory: WebAssembly.Memory;
  ffd_init(): number;
  ffd_step(n: number): number;
  ffd_get_T(): number; ffd_get_U(): number; ffd_get_V(): number; ffd_get_W(): number;
  ffd_get_coord(axis: number): number;
  ffd_get_var(n: number): number;
  ffd_dim(axis: number): number;
  ffd_time(): number;
  ffd_steps(): number;
  ffd_set_inlet_T(id: number, T: number): number;
  ffd_set_heat(idx: number, watts: number): number;
  /** Face resistance k = K / (2 dX), 1/m (axis 0/1/2 = u/v/w face at that index); k < 0 closes the face. */
  ffd_set_resist?(axis: number, idx: number, k: number): number;
  ffd_set_inlet_band?(id: number, zlo: number, zhi: number, factor: number, T: number): number;
  /** Rack gaps coupled into the pressure solve (scheme 2): band definition (front, back inlet ids, height range)
   *  returns the band index; set = linearisation (conductance per kinematic Pa, gap flow m³/s); q = current gap
   *  flow; dp = kinematic pressure difference front - back; qs = server flow of the front (0) or back (1) face. */
  ffd_gap_band?(front: number, back: number, zlo: number, zhi: number): number;
  ffd_gap_set?(band: number, G: number, q: number): number;
  ffd_gap_q?(band: number): number;
  ffd_gap_dp?(band: number): number;
  ffd_gap_qs?(band: number, side: number): number;
  /** 0 upstream FFD, 1 conservative, 2 conservative with fixed-pressure returns. */
  ffd_set_scheme(scheme: number): number;
  ffd_cg_iters(): number;
  ffd_cg_residual(): number;
  /** Pressure preconditioner: 0 Jacobi, 1 aggregation multigrid (Phase 2). */
  ffd_set_precond?(mode: number): number;
  /** Set the time step between steps (dt > 0); returns the time step in use. ffd_set_dt(0) only reads it. */
  ffd_set_dt?(dt: number): number;
  /** Courant number dt (|u|/dx + |v|/dy + |w|/dz) of the current field over the fluid cells: q = 0 maximum, 1..99 percentile. */
  ffd_courant?(q: number): number;
  ffd_free(): void;
}

/** Rack faces to couple: front layer = area-averaged inlet temperature, back layer = that + dT. */
export interface RackCoupling { front: number; back: number; cells: number[]; areas: number[]; dT: number }
/** A boundary face: velocity array index, component, sign (+1 = flow into the room for supply, out for returns), area, and the room cell whose temperature it carries. */
export interface FluxFace { idx: number; comp: 'U' | 'V' | 'W'; sign: 1 | -1; area: number; cell: number }

/** Pressure-driven rack gaps (see docs, "Pressure-driven rack gaps"): one entry per rack. Each band is a height
 *  range of the rack face with its server airflow qs (m³/s, the face cells whose centre lies in [zlo, zhi)), its gap
 *  area (m²) and the sampling of the first fluid cell in front (fc, weights fw) and behind (bc, same weights). */
export interface GapSpec {
  cd: number; dp0: number; relax: number;
  /** Gap flow solved with the pressure (implicit, needed when the racks are the room's only outlet); otherwise the
   *  explicit relaxed coupling. Needs the fixed-pressure returns (scheme 2) and a build with ffd_gap_band. */
  implicit?: boolean;
  racks: Array<{ front: number; back: number; dT: number; q: number; bands: Array<{ zlo: number; zhi: number; qs: number; area: number; fc: number[]; fw: number[]; bc: number[] }> }>;
}
/** Gap flow of one band at the last coupling: q > 0 cold → hot (bypass), q < 0 hot → cold (recirculation), m³/s. */
export interface GapBand { zlo: number; zhi: number; dp: number; q: number; qs: number; area: number; tf: number; th: number }
export interface GapResult { tIn: number; q: number; bands: GapBand[] }

export interface RunOptions {
  maxSteps: number;
  /** Pressure-driven rack gaps; without it the rack faces keep their fixed flow. */
  gaps?: GapSpec;
  /** Steps between rack couplings (default 10). */
  coupleEvery?: number;
  /** Steps between progress messages and convergence checks (default 50). */
  chunk?: number;
  /** Converged when every rack inlet temperature changed less than tol K over `window` steps, the mass
   *  imbalance is below maxImbalance and the heat carried out by the returns is within heatTol of the load. */
  tol?: number;
  window?: number;
  maxImbalance?: number;
  heatTol?: number;
  minSteps?: number;
  racks?: RackCoupling[];
  supply?: FluxFace[];
  returns?: FluxFace[];
  /** IT load as ρ·cp-normalised heat, m³·K/s (= W / (ρ·cp)); enables the heat-balance check. */
  heatLoad?: number;
  inletT?: Array<[number, number]>;
  /** Converged projection and conservative upwind temperature advection (default true); false = upstream FFD. */
  conservative?: boolean;
  /** Porous-panel face resistances [axis, face index, k] (containment leakage); needs the conservative scheme. */
  resist?: Array<[number, number, number]>;
  /** Returns as fixed-pressure boundaries in the projection (conservative scheme only). Without it the returns are
   *  zero-gradient outlets rescaled to the supply flow every step, which leaves a pressure part that scales with 1/dt. */
  pressureOutlets?: boolean;
  /** Convergence window in physical time, s (replaces `window` steps when set): every monitor is compared with its
   *  value this long ago, so the criterion does not change with the time step. */
  windowTime?: number;
  /** Rack pressure monitor: front and back sampling cells with area weights (racks only); air density for Pa. */
  dpRacks?: Array<{ front: number[]; back: number[]; areas: number[] }>;
  rho?: number;
  /** Server inlet monitor: each server's inlet as a weighted sum of temperature cells (see field.ts serverProbes),
   *  plus the intake rise from rack-internal recirculation, K. Without probes there is no server monitor. */
  servers?: Array<{ cells: number[]; w: number[] }>;
  serverRise?: number;
  /** Pressure criterion: rack Δp (minimum and mean) changed less than dpTol Pa + dpRel × |Δp| over the window. */
  dpTol?: number; dpRel?: number;
  /** Momentum criterion: RMS change of the velocity field over the window / RMS velocity below velTol. */
  velTol?: number;
  /** Conservation criterion: largest local continuity residual (net cell outflow / supply airflow) below contTol. */
  contTol?: number;
  /** Automatic time step: after convergence at the model time step the step is reduced so that the q-th percentile
   *  Courant number of the converged field equals `courant`, the convergence window restarts and the run converges
   *  again. The two converged states give an estimate of the remaining time-step error (first order in dt). */
  autoDt?: { courant: number; pct: number; minRatio?: number };
  /** Time-step refinement (with autoDt): after convergence at the model time step, run `air` s of air time at the
   *  automatic time step and refine (converge again at that step) if any server or rack inlet (the peak included)
   *  moved by `trigger` K or more (trigger 0: always, the default); otherwise the converged screening result is
   *  returned unchanged. `zones` = [allowable
   *  minimum, recommended minimum, recommended maximum, allowable maximum] °C for the thermal-zone count.
   *  `diagnostic` (studies only) always refines and keeps the field at the end of the probe. */
  probe?: { air: number; trigger: number; zones?: number[]; diagnostic?: boolean };
  /** Pressure preconditioner when the build supports it: 0 Jacobi (earlier default), 1 aggregation multigrid. */
  precond?: number;
}

/** Automatic time step: the two stages and the time-step error estimate (first order: e(dt) = (S2 − S1) dt / (dt0 − dt)). */
export interface TimeStepInfo {
  dt0: number; dt: number;
  /** Courant number (percentile pct and maximum) of the converged field at dt0 and at dt. */
  pct: number; c0: number; c0max: number; c: number; cmax: number;
  /** Converged at dt0: steps, time, largest server inlet °C, minimum rack Δp Pa. */
  stage1: { steps: number; time: number; serverMax: number; dpMin: number };
  /** Estimated time-step error of the final result (limit dt → 0 minus result): server inlet K, minimum rack Δp Pa. */
  errServer: number; errDp: number;
  /** false: the result is at the model time step (it already meets the Courant target, or the probe kept the
   *  screening result); no estimate. */
  switched: boolean;
  /** Refinement probe, when requested and the model time step is above the Courant target. */
  probe?: ProbeInfo;
}

/** Refinement probe: response of the converged screening field to `air` s at the automatic time step `dt`. */
export interface ProbeInfo {
  dt: number; air: number; trigger: number;
  /** Air time actually run, s, and its computing time, ms. */
  time: number; ms: number;
  /** Change of the largest server inlet and of the largest rack inlet, K (signed). */
  dServer: number; dRack: number;
  /** Largest change of any single server or rack inlet, K. */
  localServer: number; localRack: number;
  /** Servers and racks whose thermal zone (below allowable, below recommended, recommended, allowable, above allowable) changed. */
  zones: number;
  /** Refinement triggered; complete = the probe and (when triggered) the refined run finished and converged. */
  refined: boolean; complete: boolean;
}

/** One group of convergence criteria: met or not, with the monitored value(s) against the limit. */
export interface ConvergenceGroup { ok: boolean; items: Array<{ name: string; value: number; limit: number; unit: string; ok: boolean }> }
/** Convergence assessed separately: thermal (rack and server inlets), pressure (rack Δp), momentum (velocity field), conservation (local and global mass, energy). */
export interface ConvergenceAssessment { thermal: ConvergenceGroup; pressure: ConvergenceGroup; momentum: ConvergenceGroup; conservation: ConvergenceGroup; window: number }

export interface RunProgress {
  steps: number; time: number;
  /** Largest change of a rack inlet temperature over the convergence window, K. */
  dT: number;
  /** |Q_supply − Q_return| / Q_supply. */
  imbalance: number;
  /** Heat leaving through the returns / IT load (1 = balanced); NaN without a load. */
  heat: number;
  maxInlet: number;
  /** Every rack inlet temperature at this step (monitor points), °C. */
  tin?: number[];
  cg: number;
  ms: number;
  /** Largest server inlet temperature (rack front + internal recirculation), °C, and its change over the window, K. */
  serverMax?: number; dServer?: number;
  /** Rack Δp minimum and mean, Pa, and their largest change over the window, Pa. */
  dpMin?: number; dpMean?: number; dDp?: number;
  /** RMS change of the velocity field over the window / RMS velocity. */
  dU?: number;
  /** Largest and RMS local continuity residual: net outflow of a fluid cell / supply airflow. */
  contMax?: number; contRms?: number;
  /** Relative residual of the pressure solve in the last step. */
  cgRes?: number;
  /** Time step in use, s, and the step limit (both change when the automatic time step switches). */
  dt?: number; maxSteps?: number;
}

export interface RunResult {
  dims: [number, number, number];
  T: Float64Array; U: Float64Array; V: Float64Array; W: Float64Array;
  /** Kinematic pressure p/ρ from the projection, m²/s² (multiply by ρ for Pa). */
  P: Float64Array;
  x: Float64Array; y: Float64Array; z: Float64Array;
  flags: Float64Array;
  rackTin: number[];
  steps: number; time: number;
  converged: boolean; stopped: boolean;
  history: RunProgress[];
  /** Convergence by group at the end of the run (thermal, pressure, momentum, conservation). */
  assessment?: ConvergenceAssessment;
  /** Pressure-driven rack gaps at the end of the run (racks in model order), when enabled. */
  gaps?: GapResult[];
  /** Automatic time step (when requested and supported by the solver build). */
  timeStep?: TimeStepInfo;
  /** Studies only (probe.diagnostic): the screening state and the state at the end of the probe. */
  diag?: { screen?: Omit<RunResult, 'diag' | 'converged' | 'stopped' | 'timeStep' | 'ms'>; probe?: Omit<RunResult, 'diag' | 'converged' | 'stopped' | 'timeStep' | 'ms'> };
  ms: number;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Field indices in the solver's variable table (data_structure.h). */
const FLAGP = 34, IP = 12, GX = 29, GY = 30, GZ = 31;

export async function runSolver(
  x: FfdExports,
  o: RunOptions,
  hooks: { progress?: (p: RunProgress) => void; yieldNow?: () => Promise<void>; stopRequested?: () => boolean; pendingInlets?: () => Array<[number, number]> } = {},
): Promise<RunResult> {
  const dims: [number, number, number] = [x.ffd_dim(0), x.ffd_dim(1), x.ffd_dim(2)];
  const n = (dims[0] + 2) * (dims[1] + 2) * (dims[2] + 2);
  const field = (ptr: number) => new Float64Array(x.memory.buffer, ptr, n);   // re-made each time: memory may grow
  if (x.ffd_set_scheme(o.conservative === false ? 0 : o.pressureOutlets ? 2 : 1) !== (o.conservative === false ? 0 : o.pressureOutlets ? 2 : 1))
    throw new Error('This solver build does not support fixed-pressure returns; reload the page.');
  for (const [id, T] of o.inletT ?? []) x.ffd_set_inlet_T(id, T);
  if (o.precond != null) x.ffd_set_precond?.(o.precond);
  if (o.resist?.length) {
    if (!x.ffd_set_resist || o.conservative === false) throw new Error('This solver build cannot model the containment leakage (porous panels); reload the page.');
    for (const [ax, idx, k] of o.resist) if (x.ffd_set_resist(ax, idx, k) !== 0) throw new Error('Containment leakage: a panel face is outside the grid.');
  }
  const racks = o.racks ?? [];
  const coupleEvery = Math.max(1, o.coupleEvery ?? 10);
  const chunk = Math.max(coupleEvery, o.chunk ?? 50);
  const tol = o.tol ?? 0.1, window = o.window ?? 200, maxImb = o.maxImbalance ?? 0.01, heatTol = o.heatTol ?? 0.02;

  const rackTin = () => {
    const T = field(x.ffd_get_T());
    return racks.map(r => { let s = 0, a = 0; r.cells.forEach((c, m) => { s += T[c] * r.areas[m]; a += r.areas[m]; }); return s / a; });
  };
  /* pressure-driven rack gaps: orifice flow per band from the local cold-to-hot pressure difference, both ways */
  const G = o.gaps;
  if (G && !x.ffd_set_inlet_band) throw new Error('This solver build cannot model pressure-driven rack gaps; reload the page.');
  const gapQ = G ? G.racks.map(r => r.bands.map(() => 0)) : [];
  let gapRes: GapResult[] = [];
  const gapLaw = (dp: number, a: number) => {
    if (!(a > 0) || !Number.isFinite(dp)) return 0;
    const k = G!.cd * a * Math.sqrt(2 / (o.rho ?? 1.2));
    return Math.abs(dp) >= G!.dp0 ? Math.sign(dp) * k * Math.sqrt(Math.abs(dp)) : (k * Math.sqrt(G!.dp0) * dp) / G!.dp0;
  };
  /** dq/d(dp) of the orifice law, m³/s per Pa */
  const gapSlope = (dp: number, a: number) => {
    if (!(a > 0) || !Number.isFinite(dp)) return 0;
    const k = G!.cd * a * Math.sqrt(2 / (o.rho ?? 1.2));
    return Math.abs(dp) >= G!.dp0 ? k / (2 * Math.sqrt(Math.abs(dp))) : k / Math.sqrt(G!.dp0);
  };
  const IMPL = !!(G?.implicit);
  if (IMPL && (!x.ffd_gap_band || !o.pressureOutlets || o.conservative === false))
    throw new Error('This solver build cannot couple the rack gaps with the pressure; reload the page.');
  const gapId = IMPL ? G!.racks.map(r => r.bands.map(b => x.ffd_gap_band!(r.front, r.back, b.zlo, b.zhi))) : [];
  if (gapId.some(a => a.some(v => v < 0))) throw new Error('Rack gap bands could not be defined on this grid.');
  const coupleGaps = (first: boolean) => {
    const T = field(x.ffd_get_T()), P = field(x.ffd_get_var(IP)), rho = o.rho ?? 1.2;
    const samp = (cells: number[], w: number[], F: Float64Array) => { let v = 0; cells.forEach((c, q) => { v += w[q] * F[c]; }); return v; };
    gapRes = G!.racks.map((r, m) => {
      const bands: GapBand[] = r.bands.map((b, k) => {
        let dp: number, q: number;
        if (IMPL) {
          // re-linearise the orifice law at the current pressure; the solver carries q between couplings
          const id = gapId[m][k], qsF = x.ffd_gap_qs!(id, 0);
          dp = first ? 0 : x.ffd_gap_dp!(id) * rho;
          q = gapLaw(dp, b.area);
          let slope = gapSlope(dp, b.area) * rho;
          if (q < -qsF) { q = -qsF; slope = 0; }                       // recirculation cannot exceed the server flow of the band
          gapQ[m][k] = q;
          return { zlo: b.zlo, zhi: b.zhi, dp, q, qs: b.qs, area: b.area, tf: samp(b.fc, b.fw, T), th: samp(b.bc, b.fw, T), _id: id, _g: slope } as GapBand;
        }
        dp = (samp(b.fc, b.fw, P) - samp(b.bc, b.fw, P)) * rho;
        const target = gapLaw(dp, b.area);
        q = first ? 0 : gapQ[m][k] + G!.relax * (target - gapQ[m][k]);
        if (q < -b.qs) q = -b.qs;                                    // recirculation cannot exceed the server flow of the band
        gapQ[m][k] = q;
        return { zlo: b.zlo, zhi: b.zhi, dp, q, qs: b.qs, area: b.area, tf: samp(b.fc, b.fw, T), th: samp(b.bc, b.fw, T) };
      });
      // server intake: room air plus recirculated hot air (hot -> cold bands); exhaust = intake + server rise
      let qs = 0, h = 0;
      for (const b of bands) { const rc = Math.max(0, -b.q); qs += b.qs; h += (b.qs - rc) * b.tf + rc * b.th; }
      const tIn = qs > 0 ? h / qs : bands[0]?.tf ?? NaN, tEx = tIn + r.dT;
      for (const b of bands) {
        if (!(b.qs > 0)) continue;
        const net = b.qs + b.q;                                      // face flow of the band, front out = back in
        const tb = b.q >= 0 ? (b.qs * tEx + b.q * b.tf) / net : net > 1e-12 ? (b.qs * tEx + b.q * b.th) / net : tEx;
        x.ffd_set_inlet_band!(r.front, b.zlo, b.zhi, net / b.qs, tIn);
        x.ffd_set_inlet_band!(r.back, b.zlo, b.zhi, net / b.qs, tb);
        if (IMPL) { const e = b as GapBand & { _id: number; _g: number }; x.ffd_gap_set!(e._id, e._g, b.q); delete (e as Partial<typeof e>)._id; delete (e as Partial<typeof e>)._g; }
      }
      return { tIn, q: bands.reduce((a, b) => a + b.q, 0), bands };
    });
  };
  const couple = () => {
    const tin = rackTin();
    racks.forEach((r, m) => { if (G && m < G.racks.length) return; x.ffd_set_inlet_T(r.front, tin[m]); x.ffd_set_inlet_T(r.back, tin[m] + r.dT); });
    if (G) coupleGaps(false);
    return tin;
  };
  if (G) coupleGaps(true);
  const gapTotal = () => gapRes.reduce((a, r) => a + r.bands.reduce((s, b) => s + Math.abs(b.q), 0), 0);
  const gapRef = G ? G.racks.reduce((a, r) => a + r.q, 0) : 0;
  const flux = (faces: FluxFace[] | undefined) => {
    let q = 0, qt = 0;
    if (!faces?.length) return { q, qt };
    const U = field(x.ffd_get_U()), V = field(x.ffd_get_V()), W = field(x.ffd_get_W()), T = field(x.ffd_get_T());
    for (const f of faces) {
      const v = (f.comp === 'U' ? U : f.comp === 'V' ? V : W)[f.idx] * f.sign * f.area;
      q += v; qt += v * T[f.cell];
    }
    return { q, qt };
  };
  const balance = () => {
    const s = flux(o.supply), r = flux(o.returns);
    return {
      imbalance: s.q > 0 ? Math.abs(s.q - r.q) / s.q : 0,
      heat: o.heatLoad && o.heatLoad > 0 ? (r.qt - s.qt) / o.heatLoad : NaN,
    };
  };

  /* monitors: geometry read once */
  const IM = dims[0] + 2, IJ = IM * (dims[1] + 2);
  const gx = field(x.ffd_get_var(GX)).slice(), gy = field(x.ffd_get_var(GY)).slice(), gz = field(x.ffd_get_var(GZ)).slice();
  const flg = field(x.ffd_get_var(FLAGP)).slice();
  const fluid: number[] = [];
  for (let k = 1; k <= dims[2]; k++) for (let j = 1; j <= dims[1]; j++) for (let i = 1; i <= dims[0]; i++) { const c = i + IM * j + IJ * k; if (flg[c] < 0) fluid.push(c); }
  const vs: number[] = [];                       // velocity sample: up to 6000 fluid cells spread over the domain
  for (let m = 0, st = Math.max(1, fluid.length / 6000); m < fluid.length; m += st) vs.push(fluid[Math.floor(m)]);
  const velSample = () => {
    const U = field(x.ffd_get_U()), V = field(x.ffd_get_V()), W = field(x.ffd_get_W()), out = new Float32Array(vs.length * 3);
    vs.forEach((c, m) => { out[3 * m] = (U[c] + U[c - 1]) / 2; out[3 * m + 1] = (V[c] + V[c - IM]) / 2; out[3 * m + 2] = (W[c] + W[c - IJ]) / 2; });
    return out;
  };
  const continuity = (qRef: number) => {
    const U = field(x.ffd_get_U()), V = field(x.ffd_get_V()), W = field(x.ffd_get_W());
    let mx = 0, s2 = 0;
    for (const c of fluid) {
      const ax = (gy[c] - gy[c - IM]) * (gz[c] - gz[c - IJ]), ay = (gx[c] - gx[c - 1]) * (gz[c] - gz[c - IJ]), az = (gx[c] - gx[c - 1]) * (gy[c] - gy[c - IM]);
      const r = Math.abs((U[c] - U[c - 1]) * ax + (V[c] - V[c - IM]) * ay + (W[c] - W[c - IJ]) * az) / qRef;
      if (r > mx) mx = r; s2 += r * r;
    }
    return { max: mx, rms: Math.sqrt(s2 / Math.max(1, fluid.length)) };
  };
  const rho = o.rho ?? 1.2, rise = o.serverRise ?? 0;
  const rackDp = () => {
    if (!o.dpRacks?.length) return [] as number[];
    const P = field(x.ffd_get_var(IP));
    return o.dpRacks.map(r => { let s = 0, a = 0; r.front.forEach((c, n) => { s += (P[c] - P[r.back[n]]) * r.areas[n]; a += r.areas[n]; }); return (s / a) * rho; });
  };
  // which monitors are required: those the run options ask for
  const needServer = !!o.servers?.length, needDp = !!o.dpRacks?.length, needHeat = !!(o.heatLoad && o.heatLoad > 0);
  const gapTol = 0.01;   // rack gap flow: total change over the window below 1 % of the rack airflow
  const dpTol = o.dpTol ?? 0.1, dpRel = o.dpRel ?? 0.05, velTol = o.velTol ?? 0.05, contTol = o.contTol ?? 1e-3;
  const stats = (dp: number[]) => (dp.length ? { min: Math.min(...dp), mean: dp.reduce((a, b) => a + b, 0) / dp.length } : { min: NaN, mean: NaN });

  const history: RunProgress[] = [];
  const probe = (): number[] => (racks.length ? couple() : Array.from(field(x.ffd_get_T())));
  const serverT = (): number[] => {
    if (!o.servers?.length) return [];
    const T = field(x.ffd_get_T());
    return o.servers.map(p => { let t = 0; p.cells.forEach((c, q) => { t += p.w[q] * T[c]; }); return t; });
  };
  type Snap = { steps: number; time: number; v: number[]; vel: Float32Array; dp: { min: number; mean: number }; srv: number[]; gap: number };
  const snap = (steps: number, time: number, v: number[]): Snap => ({ steps, time, v, vel: velSample(), dp: stats(rackDp()), srv: serverT(), gap: gapTotal() });
  const snaps: Snap[] = [snap(0, x.ffd_time(), probe())];
  const age = (a: Snap, b: Snap) => (o.windowTime ? b.time - a.time + 1e-9 >= o.windowTime : b.steps - a.steps >= window);
  let last: { thermalOk: boolean; dpOk: boolean; velOk: boolean; consOk: boolean; dServer: number; dDp: number; dU: number; cont: number; imb: number; heat: number; dT: number; dGap: number } | null = null;
  let converged = false, stopped = false;
  const t0 = now();
  const A = o.autoDt && x.ffd_set_dt && x.ffd_courant ? o.autoDt : undefined;
  let maxSteps = o.maxSteps, timeStep: TimeStepInfo | undefined;
  /* refinement probe: screening result kept aside, probe start state */
  const PR = A && o.probe ? o.probe : undefined;
  type Base = Omit<RunResult, 'converged' | 'stopped' | 'timeStep' | 'diag' | 'ms'>;
  let screen: Base | undefined, probeState: Base | undefined, keepScreen = false;
  let p0: { time: number; ms: number; srv: number[]; rack: number[]; serverMax: number; maxInlet: number } | undefined;
  const collect = (): Base => ({
    dims,
    T: field(x.ffd_get_T()).slice(), U: field(x.ffd_get_U()).slice(), V: field(x.ffd_get_V()).slice(), W: field(x.ffd_get_W()).slice(),
    P: field(x.ffd_get_var(IP)).slice(),
    x: field(x.ffd_get_coord(0)).slice(), y: field(x.ffd_get_coord(1)).slice(), z: field(x.ffd_get_coord(2)).slice(),
    flags: field(x.ffd_get_var(FLAGP)).slice(),
    rackTin: racks.length ? rackTin() : [],
    steps: x.ffd_steps(), time: x.ffd_time(), history: history.slice(),
    assessment: assess(),
    ...(G ? { gaps: gapRes.map(g => ({ ...g, bands: g.bands.map(b => ({ ...b })) })) } : {}),
  });

  while (x.ffd_steps() < maxSteps) {
    const end = Math.min(maxSteps, x.ffd_steps() + chunk);
    while (x.ffd_steps() < end) {
      for (const [id, T] of hooks.pendingInlets?.() ?? []) x.ffd_set_inlet_T(id, T);
      const k = Math.min(coupleEvery, end - x.ffd_steps());
      if (x.ffd_step(k) !== 0) throw new Error('FFD solver failed.');
      if (racks.length) couple();
    }
    const cur = probe();
    const steps = x.ffd_steps();
    const now_ = snap(steps, x.ffd_time(), cur);
    snaps.push(now_);
    // reference: the latest snapshot at least one window back (physical time when windowTime is set)
    let ref = snaps[0];
    for (const s of snaps) if (age(s, now_)) ref = s;
    while (snaps.length > 2 && age(snaps[1], now_)) snaps.shift();
    let dT = 0, maxInlet = -Infinity;
    for (let m = 0; m < cur.length; m++) {
      const d = Math.abs(cur[m] - ref.v[m]);
      if (d > dT) dT = d;
      if (racks.length && cur[m] > maxInlet) maxInlet = cur[m];
    }
    if (!Number.isFinite(dT)) throw new Error('FFD solution diverged.');
    const b = balance();
    // server inlet: rack front + rise (racks only; equipment intakes excluded)
    // server inlets: every server's own sampling of the temperature field (not the rack average)
    const serverMax = now_.srv.length ? Math.max(...now_.srv) + rise : NaN;
    let dServer = now_.srv.length && ref.srv.length === now_.srv.length ? 0 : NaN;
    for (let m = 0; m < now_.srv.length && Number.isFinite(dServer); m++) dServer = Math.max(dServer, Math.abs(now_.srv[m] - ref.srv[m]));
    if (now_.srv.some(v => !Number.isFinite(v))) dServer = NaN;
    const dDp = Math.max(Math.abs(now_.dp.min - ref.dp.min), Math.abs(now_.dp.mean - ref.dp.mean));
    const dGap = G ? Math.abs(now_.gap - ref.gap) / Math.max(1e-12, gapRef) : NaN;
    let du2 = 0, u2 = 0;
    for (let m = 0; m < now_.vel.length; m++) { const d = now_.vel[m] - ref.vel[m]; du2 += d * d; u2 += now_.vel[m] * now_.vel[m]; }
    const dU = u2 > 0 ? Math.sqrt(du2 / u2) : 0;
    const qRef = Math.max(1e-9, flux(o.supply).q || 1);
    const cont = continuity(qRef);
    const p: RunProgress = {
      steps, time: x.ffd_time(), dT, imbalance: b.imbalance, heat: b.heat, maxInlet: racks.length ? maxInlet : NaN, tin: racks.length ? cur.slice() : undefined, cg: x.ffd_cg_iters(), ms: now() - t0,
      serverMax, dServer, dpMin: now_.dp.min, dpMean: now_.dp.mean, dDp, dU, contMax: cont.max, contRms: cont.rms, cgRes: x.ffd_cg_residual(),
      ...(x.ffd_set_dt ? { dt: x.ffd_set_dt(0) } : {}), maxSteps,
    };
    history.push(p);
    hooks.progress?.(p);
    if (PR && p0 && timeStep && !timeStep.probe && now_.time - p0.time + 1e-9 >= PR.air) {
      // end of the probe: response of the peak inlets, local inlets and thermal zones to the smaller time step
      const zone = (t: number) => (PR.zones ?? []).reduce((z, lim) => z + (t > lim ? 1 : 0), 0);
      const srv = now_.srv.map(v => v + rise), rk = cur.map(v => v + rise);
      const big = (a: number[], b: number[]) => a.reduce((mx, v, m) => Math.max(mx, Math.abs(v - b[m])), 0);
      const zones = srv.filter((v, m) => zone(v) !== zone(p0!.srv[m])).length + rk.filter((v, m) => zone(v) !== zone(p0!.rack[m])).length;
      const dServer = serverMax - p0.serverMax, dRack = maxInlet - p0.maxInlet;
      const localServer = big(srv, p0.srv), localRack = big(rk, p0.rack);
      // |change of the maximum| <= largest local change, so the local test also covers the peak inlets
      const refined = Math.max(Math.abs(dServer), Math.abs(dRack), localServer, localRack) >= PR.trigger;
      timeStep.probe = { dt: timeStep.dt, air: PR.air, trigger: PR.trigger, time: now_.time - p0.time, ms: p.ms - p0.ms, dServer, dRack,
        localServer, localRack, zones, refined, complete: !refined };
      if (PR.diagnostic) probeState = collect();
      else if (!refined) { keepScreen = true; break; }
    }
    const spanOk = age(ref, now_);
    // every required measurement must be finite to pass (NaN < x is false; the checks below also reject ±Infinity)
    const below = (v: number, lim: number) => Number.isFinite(v) && v < lim;
    const heatOk = !needHeat || below(Math.abs(b.heat - 1), heatTol);
    const thermalOk = below(dT, tol) && (!needServer || below(dServer, tol));
    const dpOk = (!needDp || below(dDp, dpTol + dpRel * Math.max(Math.abs(now_.dp.min), Math.abs(now_.dp.mean)))) && (!G || below(dGap, gapTol));
    const velOk = below(dU, velTol);
    const consOk = below(b.imbalance, maxImb) && heatOk && below(cont.max, contTol);
    last = { thermalOk, dpOk, velOk, consOk, dServer, dDp, dU, cont: cont.max, imb: b.imbalance, heat: b.heat, dT, dGap };
    if (spanOk && steps >= (o.minSteps ?? 0) && thermalOk && dpOk && velOk && consOk) {
      if (A && !timeStep) {
        // stage 2: time step from the Courant number of the converged field, then converge again over a fresh window
        const dt0 = x.ffd_set_dt!(0), c0 = x.ffd_courant!(A.pct), c0max = x.ffd_courant!(0);
        const raw = c0 > 0 ? (dt0 * A.courant) / c0 : dt0;
        const dt = +Math.max(dt0 * (A.minRatio ?? 0.05), Math.min(dt0, raw)).toPrecision(2);
        const stage1 = { steps, time: x.ffd_time(), serverMax, dpMin: now_.dp.min };
        timeStep = { dt0, dt: dt0, pct: A.pct, c0, c0max, c: c0, cmax: c0max, stage1, errServer: NaN, errDp: NaN, switched: false };
        if (dt < 0.8 * dt0) {
          if (PR) {
            screen = collect();
            p0 = { time: now_.time, ms: p.ms, srv: now_.srv.map(v => v + rise), rack: cur.map(v => v + rise), serverMax, maxInlet };
          }
          x.ffd_set_dt!(dt);
          timeStep.dt = dt; timeStep.switched = true;
          maxSteps = steps + Math.ceil(((o.maxSteps - steps) * dt0) / dt);   // the same physical-time budget
          snaps.length = 0; snaps.push(now_);
          continue;
        }
      }
      converged = true; break;
    }
    if (hooks.yieldNow) await hooks.yieldNow();
    if (hooks.stopRequested?.()) { stopped = true; break; }
  }

  if (screen && timeStep && (keepScreen || !converged)) {
    // probe below the trigger: the converged screening result stands. Probe or refinement stopped / not converged:
    // the screening result is returned with the probe marked incomplete (numerical item CHECK).
    if (!timeStep.probe) timeStep.probe = { dt: timeStep.dt, air: PR!.air, trigger: PR!.trigger, time: x.ffd_time() - p0!.time, ms: now() - t0 - p0!.ms,
      dServer: NaN, dRack: NaN, localServer: NaN, localRack: NaN, zones: 0, refined: false, complete: false };
    else if (!keepScreen) timeStep.probe.complete = false;
    timeStep.dt = timeStep.dt0; timeStep.switched = false;
    return { ...screen, converged: true, stopped, timeStep, ...(PR?.diagnostic ? { diag: { screen, probe: probeState } } : {}), ms: now() - t0 };
  }
  if (timeStep) {
    timeStep.c = x.ffd_courant!(timeStep.pct); timeStep.cmax = x.ffd_courant!(0);
    if (timeStep.probe?.refined && converged) timeStep.probe.complete = true;
    const h = history.at(-1);
    if (timeStep.switched && converged && h) {
      const k = timeStep.dt / (timeStep.dt0 - timeStep.dt);
      timeStep.errServer = ((h.serverMax ?? NaN) - timeStep.stage1.serverMax) * k;
      timeStep.errDp = ((h.dpMin ?? NaN) - timeStep.stage1.dpMin) * k;
    }
  }
  return { ...collect(), converged, stopped, ms: now() - t0, ...(timeStep ? { timeStep } : {}), ...(PR?.diagnostic ? { diag: { screen, probe: probeState } } : {}) };

  function assess(): ConvergenceAssessment | undefined {
    if (!last) return undefined;
    const L = last, it = (name: string, value: number, limit: number, unit: string, ok: boolean) => ({ name, value, limit, unit, ok });
    const ok = (v: number, lim: number) => Number.isFinite(v) && v < lim;
    const dpLim = dpTol + dpRel * Math.max(Math.abs(history.at(-1)?.dpMin ?? 0), Math.abs(history.at(-1)?.dpMean ?? 0));
    const thermal = [it('Rack inlet change', L.dT, tol, 'K', ok(L.dT, tol)), ...(needServer ? [it('Server inlet change', L.dServer, tol, 'K', ok(L.dServer, tol))] : [])];
    const pressure = [...(needDp ? [it('Rack Δp change', L.dDp, dpLim, 'Pa', ok(L.dDp, dpLim))] : []), ...(G ? [it('Rack gap flow change', L.dGap, gapTol, '', ok(L.dGap, gapTol))] : [])];
    const momentum = [it('Velocity field change', L.dU, velTol, '', ok(L.dU, velTol))];
    const conservation = [it('Local continuity', L.cont, contTol, '', ok(L.cont, contTol)), it('Mass imbalance', L.imb, maxImb, '', ok(L.imb, maxImb)),
      ...(needHeat ? [it('Energy balance', Math.abs(L.heat - 1), heatTol, '', ok(Math.abs(L.heat - 1), heatTol))] : [])];
    const g = (items: ConvergenceGroup['items']) => ({ ok: items.every(i => i.ok), items });
    const span = snaps.length > 1 ? snaps[snaps.length - 1].time - snaps[0].time : 0;
    return { thermal: g(thermal), pressure: g(pressure), momentum: g(momentum), conservation: g(conservation), window: o.windowTime ?? span };
  }
}

/** Convergence window for the hall models, s of physical time (the same on every grid and time step). */
export const WINDOW_TIME = 200;
/** Automatic time step target: 90th-percentile Courant number 1 in the converged field (Phase 2). */
export const AUTO_DT = { courant: 1, pct: 90 };
/** Sealed hot-aisle containment with closed end doors: the rack faces and their gaps are the only path from the room
 *  to the returns, so the gap flow must be solved with the pressure (implicit coupling). */
const enclosed = (m: { input?: FfdModel['input']; sealed?: boolean }) => !!m.input && !!m.sealed && m.input.containment === 'hot' && !!m.input.endDoors;
/** Time-step refinement (Phase 3 policy): every run converges at the model step (screening), then at the AUTO_DT
 *  step, and the refined result is reported. trigger 0 = always refine; the response of the inlets over the first
 *  30 s at the refined step is recorded for information. A run stopped before the refined stage converges reports the
 *  screening result with the numerical item CHECK. A conditional trigger (refine only above trigger K) was evaluated
 *  and not adopted: it refined 84 to 97 % of the cases and saved little (docs/airflow-engineering-phase0-1.md,
 *  Phase 3); it stays available as an option for studies. */
export const PROBE = { air: 30, trigger: 0 };
/** Grids on which the time-step refinement runs by default: all. */
export const PROBE_GRIDS: readonly string[] = ['quick', 'standard', 'fine'];

/** Run options for a generated hall model (rack coupling, ports, heat load). */
export function modelRunOptions(m: {
  maxSteps: number; flow: { rho: number }; heatKW: number;
  racks: Array<{ frontId: number; backId: number; cells: number[]; areas: number[]; backCells?: number[]; dT: number }>;
  blankLeak?: number; input?: FfdModel['input'];
  nx?: number; ny?: number; fz?: number[];
  gap?: FfdModel['gap']; sealed?: boolean;
  equip?: Array<{ frontId: number; backId: number; cells: number[]; areas: number[]; dT: number }>;
  ports: Array<{ kind: 'supply' | 'return'; faces: FluxFace[] }>;
  resist?: Array<[number, number, number]>;
  mode?: string;
}): RunOptions {
  const lim = m.input ? limitsOf(m.input) : undefined;
  const probe = m.mode && PROBE_GRIDS.includes(m.mode)
    ? { autoDt: AUTO_DT, probe: { ...PROBE, ...(lim ? { zones: [lim.allMin, lim.recMin, lim.recMax, lim.allMax] } : {}) } } : {};
  return {
    maxSteps: m.maxSteps,
    // racks first, then equipment: rackTin keeps the rack order, equipment intakes follow
    racks: [...m.racks, ...(m.equip ?? [])].map(r => ({ front: r.frontId, back: r.backId, cells: r.cells, areas: r.areas, dT: r.dT })),
    supply: m.ports.filter(p => p.kind === 'supply').flatMap(p => p.faces),
    returns: m.ports.filter(p => p.kind === 'return').flatMap(p => p.faces),
    heatLoad: (m.heatKW * 1000) / (m.flow.rho * 1006),
    resist: m.resist,
    pressureOutlets: true,
    windowTime: WINDOW_TIME,
    precond: 1,   // aggregation multigrid preconditioner (Phase 2); same solution as Jacobi CG within the CG tolerance
    ...probe,
    rho: m.flow.rho,
    dpRacks: m.racks.every(r => r.backCells?.length) ? m.racks.map(r => ({ front: r.cells, back: r.backCells!, areas: r.areas })) : undefined,
    servers: m.input && m.nx && m.ny && m.fz ? serverProbes({ racks: m.racks as FfdModel['racks'], nx: m.nx, ny: m.ny, fz: m.fz, input: m.input }).map(p => ({ cells: p.cells, w: p.w })) : undefined,
    serverRise: m.input ? serverRise({ input: m.input, blankLeak: m.blankLeak }) : 0,
    gaps: m.gap && m.input && m.nx && m.ny && m.fz ? { ...gapSpec({ racks: m.racks as FfdModel['racks'], nx: m.nx, ny: m.ny, fz: m.fz, input: m.input, gap: m.gap })!,
      // the racks are the room's only outlet (sealed hot aisles with closed end doors): gap flow solved with the pressure
      ...(enclosed(m) ? { implicit: true } : {}) } : undefined,
  };
}
