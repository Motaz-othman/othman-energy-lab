// Solver loop shared by the browser worker and the Node tests: steps FFD through the step API, couples the
// rack faces (back = front + ΔT), checks convergence and reports progress.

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
  ffd_set_scheme(conservative: number): number;
  ffd_cg_iters(): number;
  ffd_cg_residual(): number;
  ffd_free(): void;
}

/** Rack faces to couple: front layer = area-averaged inlet temperature, back layer = that + dT. */
export interface RackCoupling { front: number; back: number; cells: number[]; areas: number[]; dT: number }
/** A boundary face: velocity array index, component, sign (+1 = flow into the room for supply, out for returns), area, and the room cell whose temperature it carries. */
export interface FluxFace { idx: number; comp: 'U' | 'V' | 'W'; sign: 1 | -1; area: number; cell: number }

export interface RunOptions {
  maxSteps: number;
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
}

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
  ms: number;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Field indices in the solver's variable table (data_structure.h). */
const FLAGP = 34, IP = 12;

export async function runSolver(
  x: FfdExports,
  o: RunOptions,
  hooks: { progress?: (p: RunProgress) => void; yieldNow?: () => Promise<void>; stopRequested?: () => boolean; pendingInlets?: () => Array<[number, number]> } = {},
): Promise<RunResult> {
  const dims: [number, number, number] = [x.ffd_dim(0), x.ffd_dim(1), x.ffd_dim(2)];
  const n = (dims[0] + 2) * (dims[1] + 2) * (dims[2] + 2);
  const field = (ptr: number) => new Float64Array(x.memory.buffer, ptr, n);   // re-made each time: memory may grow
  x.ffd_set_scheme(o.conservative === false ? 0 : 1);
  for (const [id, T] of o.inletT ?? []) x.ffd_set_inlet_T(id, T);
  const racks = o.racks ?? [];
  const coupleEvery = Math.max(1, o.coupleEvery ?? 10);
  const chunk = Math.max(coupleEvery, o.chunk ?? 50);
  const tol = o.tol ?? 0.1, window = o.window ?? 200, maxImb = o.maxImbalance ?? 0.01, heatTol = o.heatTol ?? 0.02;

  const rackTin = () => {
    const T = field(x.ffd_get_T());
    return racks.map(r => { let s = 0, a = 0; r.cells.forEach((c, m) => { s += T[c] * r.areas[m]; a += r.areas[m]; }); return s / a; });
  };
  const couple = () => {
    const tin = rackTin();
    racks.forEach((r, m) => { x.ffd_set_inlet_T(r.front, tin[m]); x.ffd_set_inlet_T(r.back, tin[m] + r.dT); });
    return tin;
  };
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

  const history: RunProgress[] = [];
  const probe = (): number[] => (racks.length ? couple() : Array.from(field(x.ffd_get_T())));
  const snaps: Array<{ steps: number; v: number[] }> = [{ steps: 0, v: probe() }];
  let converged = false, stopped = false;
  const t0 = now();

  while (x.ffd_steps() < o.maxSteps) {
    const end = Math.min(o.maxSteps, x.ffd_steps() + chunk);
    while (x.ffd_steps() < end) {
      for (const [id, T] of hooks.pendingInlets?.() ?? []) x.ffd_set_inlet_T(id, T);
      const k = Math.min(coupleEvery, end - x.ffd_steps());
      if (x.ffd_step(k) !== 0) throw new Error('FFD solver failed.');
      if (racks.length) couple();
    }
    const cur = probe();
    const steps = x.ffd_steps();
    snaps.push({ steps, v: cur });
    // reference: the latest snapshot at least `window` steps back
    let ref = snaps[0];
    for (const s of snaps) if (steps - s.steps >= window) ref = s;
    while (snaps.length > 2 && steps - snaps[1].steps >= window) snaps.shift();
    let dT = 0, maxInlet = -Infinity;
    for (let m = 0; m < cur.length; m++) {
      const d = Math.abs(cur[m] - ref.v[m]);
      if (d > dT) dT = d;
      if (racks.length && cur[m] > maxInlet) maxInlet = cur[m];
    }
    if (!Number.isFinite(dT)) throw new Error('FFD solution diverged.');
    const b = balance();
    const p: RunProgress = { steps, time: x.ffd_time(), dT, imbalance: b.imbalance, heat: b.heat, maxInlet: racks.length ? maxInlet : NaN, tin: racks.length ? cur.slice() : undefined, cg: x.ffd_cg_iters(), ms: now() - t0 };
    history.push(p);
    hooks.progress?.(p);
    const spanOk = steps - ref.steps >= window;
    const heatOk = Number.isNaN(b.heat) || Math.abs(b.heat - 1) < heatTol;
    if (spanOk && steps >= (o.minSteps ?? 0) && dT < tol && b.imbalance < maxImb && heatOk) { converged = true; break; }
    if (hooks.yieldNow) await hooks.yieldNow();
    if (hooks.stopRequested?.()) { stopped = true; break; }
  }

  return {
    dims,
    T: field(x.ffd_get_T()).slice(), U: field(x.ffd_get_U()).slice(), V: field(x.ffd_get_V()).slice(), W: field(x.ffd_get_W()).slice(),
    P: field(x.ffd_get_var(IP)).slice(),
    x: field(x.ffd_get_coord(0)).slice(), y: field(x.ffd_get_coord(1)).slice(), z: field(x.ffd_get_coord(2)).slice(),
    flags: field(x.ffd_get_var(FLAGP)).slice(),
    rackTin: racks.length ? rackTin() : [],
    steps: x.ffd_steps(), time: x.ffd_time(), converged, stopped, history, ms: now() - t0,
  };
}

/** Run options for a generated hall model (rack coupling, ports, heat load). */
export function modelRunOptions(m: {
  maxSteps: number; flow: { rho: number }; heatKW: number;
  racks: Array<{ frontId: number; backId: number; cells: number[]; areas: number[]; dT: number }>;
  equip?: Array<{ frontId: number; backId: number; cells: number[]; areas: number[]; dT: number }>;
  ports: Array<{ kind: 'supply' | 'return'; faces: FluxFace[] }>;
}): RunOptions {
  return {
    maxSteps: m.maxSteps,
    // racks first, then equipment: rackTin keeps the rack order, equipment intakes follow
    racks: [...m.racks, ...(m.equip ?? [])].map(r => ({ front: r.frontId, back: r.backId, cells: r.cells, areas: r.areas, dT: r.dT })),
    supply: m.ports.filter(p => p.kind === 'supply').flatMap(p => p.faces),
    returns: m.ports.filter(p => p.kind === 'return').flatMap(p => p.faces),
    heatLoad: (m.heatKW * 1000) / (m.flow.rho * 1006),
  };
}
