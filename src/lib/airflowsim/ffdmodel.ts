// Data hall model generator: turns the tool inputs into FFD input files (input.ffd + SCI hall.cfd + hall.dat)
// and the bookkeeping the worker and the results need (rack faces, ports, geometry for drawing).
// SI inside. Model frame: x is normal to the fan wall (fan wall at x = 0), y runs along the fan wall, z is up.
//
// Rack model (after Han, Tian, VanGilder, Zuo, Faulkner 2021, Energy and Buildings 230, 110599): each rack is a
// solid block whose front face draws air from the room at the rack airflow and whose back face blows the same
// airflow back at T_front + ΔT. In FFD both faces are one layer of fixed-velocity cells ("inlet" cells inside the
// domain); the flow runs from front to back, so the front layer removes air from the cold side and the back layer
// returns it on the hot side with no net mass source. The worker sets the front layer to the area-averaged inlet
// temperature and the back layer to that plus ΔT as it steps. Temperature is advected with the wrapper's
// conservative upwind scheme (ffd_set_scheme(1), see ffd/wasm/ffd_wasm.c), so the room receives the full rack heat.
import { flowCheck, rackFlow, type AshraeClass, type Containment, type FlowCheck } from './metrics';

export type GridMode = 'quick' | 'standard' | 'fine';
export type Orientation = 'perpendicular' | 'parallel';
export type FanWallSide = 'x0' | 'y0';
/** Rack-gap level (missing blanking panels, cable openings). */
export type Leakage = 'low' | 'medium' | 'high';
/** Containment leakage: 'sealed' = no intentional leakage, impermeable panels. */
export type ContLeakage = 'sealed' | Leakage;

export interface HallInput {
  L: number; W: number; H: number;          // hall length (x), width (y), ceiling height, m
  plenum: boolean;                           // ceiling return plenum
  rows: number; racksPerRow: number;
  rackW: number; rackD: number; rackH: number;
  pRackKW: number; dT: number;               // kW per rack, server air temperature rise K
  orientation: Orientation;
  coldAisle: number; hotAisle: number;       // m
  fanWall: FanWallSide;                      // x0: wall at x = 0 (across the width); y0: wall at y = 0 (along the length)
  unitsRun: number; unitsStandby: number; qUnit: number; tSup: number;
  fwBottom: number; fwTop: number;           // fan wall supply band, m above floor
  fwWidth: number | null;                    // null = full wall width
  containment: Containment;
  /** Containment leakage (open share of the panel, roof and door area). */
  leakage: ContLeakage;
  /** Rack-internal recirculation through missing blanking panels and cable gaps; absent (files saved before
   *  2026-12-18) = the containment leakage level, as before. */
  blanking?: Leakage;
  /** Rack gaps: 'fixed' = a fixed share of the server airflow recirculates inside the rack (default);
   *  'pressure' = orifice flow through the gap area, driven by the local cold-to-hot pressure difference in each
   *  height band, both ways (bypass or recirculation). */
  rackGaps?: 'fixed' | 'pressure';
  endDoors: boolean;
  cls: AshraeClass;
  /** Custom criterion (cls 'Custom'): maximum server inlet, and an optional recommended band, °C. */
  customMax?: number | null; customRecMin?: number | null; customRecMax?: number | null;
  altitude: number;
  /** Turbulence model (default CHEN, the zero-equation model; CONSTANT = constant eddy viscosity). */
  turbulence?: 'CHEN' | 'CONSTANT';
  /** Overhead cable tray above each row (0.6 m wide, 0.3 m above the racks). */
  trays?: boolean;
  /** Building columns (0.6 × 0.6 m) on a square grid of this spacing, m; 0 or absent = none. Kept clear of the rows and aisles. */
  columns?: number;
  /** Fan walls on one side (default) or on two opposite sides; units running / standby are per side. */
  fanWalls?: 1 | 2;
  /** Unit failure scenario on the first fan wall: none, one running unit off with a standby unit started, or off with no standby started. */
  unitFail?: 'none' | 'standby' | 'nostandby';
  /** Hall length and width follow the layout (fan wall clearance, rows, aisles, end clearance); L and W are then outputs. */
  autoSize?: boolean;
  /** Auto-size clearances, m: from each fan wall to the rows, and at the other row ends and sides. */
  fwClear?: number; endClear?: number;
  /** Width of one fan wall unit, m: the units stand side by side at this width in the middle of the wall, the rest of the
   *  wall is solid. Absent / null (files saved before 2026-12-17): the units share fwWidth (or the whole wall). */
  unitW?: number | null;
  /** Fan wall airflow control: 'fixed' = each running unit at qUnit (standby units off); 'demand' = every unit that is
   *  not switched off runs, sharing the rack demand × margin equally, each capped at qMax. */
  fanControl?: 'fixed' | 'demand';
  /** Maximum airflow of one unit, m³/s; cooling capacity of one unit, kW; airflow margin over the rack demand (demand control). */
  qMax?: number | null; capKW?: number | null; margin?: number;
  /** Units switched off (failed), by index: side × (units per side) + position along the wall. */
  unitsOff?: number[];
  /** Screening margins of the engineering assessment (preliminary policies, engineering.ts); unset = default
   *  (2 K, 5 %, 10 %, 10 %, 20 %). They change the assessment only, never the simulation. */
  engThermalK?: number | null; engAirflowPct?: number | null; engCapacityPct?: number | null; engRecircPct?: number | null; engBypassPct?: number | null;
  /** Load of single racks, kW, by rack id (e.g. "R2-05"); racks not listed carry pRackKW. */
  rackKW?: Record<string, number>;
  /** Air-cooled share of the rack load, % (hybrid racks; the rest goes to liquid cooling and is not in the room). Default 100. */
  airPct?: number;
  /** Other heat sources in the room (PDU, CDU, other), modelled like racks: fan-cooled, intake face and exhaust face. */
  equip?: EquipInput[];
  /** Servers per rack (default 10), or rack units per server (then servers = 42 U / that, rounded down). */
  servers?: number; ruPerServer?: number | null;
  /** Relative humidity for the air density, % (default 50, typical supply air). */
  rh?: number;
  /** Air temperature for the density, °C (default: the supply temperature). */
  tRho?: number | null;
}

export const DEFAULT_INPUT: HallInput = {
  L: 10.2, W: 13.2, H: 4, plenum: true, autoSize: true, fwClear: 3, endClear: 1.2, fanWalls: 1, unitFail: 'none', unitW: 2.2,
  rows: 4, racksPerRow: 10, rackW: 0.6, rackD: 1.2, rackH: 2.2,
  pRackKW: 10, dT: 12, orientation: 'perpendicular', coldAisle: 1.2, hotAisle: 1.2,
  fanWall: 'x0', unitsRun: 3, unitsStandby: 1, qUnit: 10, tSup: 20, fwBottom: 0.1, fwTop: 3.6, fwWidth: null,
  containment: 'hot', leakage: 'medium', endDoors: true, cls: 'A1', altitude: 0, qMax: null, capKW: null,
};

/** Target cell size (horizontal, vertical) in m, time step in s and step cap for each grid mode. */
export const GRID: Record<GridMode, { h: number; hz: number; dt: number; maxSteps: number }> = {
  quick: { h: 0.5, hz: 0.4, dt: 1.0, maxSteps: 800 },
  standard: { h: 0.3, hz: 0.25, dt: 0.5, maxSteps: 1600 },
  fine: { h: 0.2, hz: 0.2, dt: 0.3, maxSteps: 2600 },
};

/** Open fraction of the containment surfaces (panels, roofs, doors) for each leakage level. */
export const LEAK_FRACTION: Record<ContLeakage, number> = { sealed: 0, low: 0.02, medium: 0.05, high: 0.1 };
/** Discharge coefficient of the leakage openings (sharp-edged gaps). */
export const LEAK_CD = 0.61;
/** Containment leakage as modelled: open fraction, discharge coefficient, physical / grid / open panel area (m²), range of the panel loss coefficient. */
export interface LeakageSummary { phi: number; cd: number; aPhys: number; aGrid: number; aOpen: number; kMin: number; kMax: number; panels: number }

/** Share of the server airflow that recirculates inside the rack, from exhaust back to intake, through missing
 *  blanking panels and cable gaps (same leakage level). The server intake is then
 *  T_front + f/(1 − f)·ΔT; the room still receives the rack airflow at T_front + ΔT (energy conserved). */
export const BLANK_FRACTION: Record<Leakage, number> = { low: 0.02, medium: 0.05, high: 0.1 };
/** Rack-gap level when not set: follows the containment leakage; sealed containment says nothing about the racks,
 *  so it falls back to the default level. */
export const blankingOf = (inp: Pick<HallInput, 'blanking' | 'leakage'>): Leakage => inp.blanking ?? (inp.leakage === 'sealed' ? 'medium' : inp.leakage);
/** Pressure-driven rack gaps: open area as a share of the rack face (opening area, not airflow). */
export const GAP_AREA: Record<Leakage, number> = { low: 0.005, medium: 0.02, high: 0.05 };
/** Discharge coefficient of the rack gaps and the linear branch below this pressure difference, Pa. */
export const GAP_CD = 0.61, GAP_DP0 = 0.05;

/** Equipment block in the model frame: x from the (first) fan wall, y along it; lx, ly, h its size, m. */
export interface EquipInput {
  name?: string; kind: 'PDU' | 'CDU' | 'Other';
  x: number; y: number; lx: number; ly: number; h: number;
  /** Heat released to the room air, kW, and the air temperature rise through the block, K (default 10). */
  kW: number; dT?: number;
  /** Intake on the face toward the fan wall ('-x', default) or away from it ('+x'). */
  facing?: '-x' | '+x';
}

export { serverCount } from './servers';

export const rackId = (r: number, p: number) => `R${r + 1}-${String(p + 1).padStart(2, '0')}`;

export interface ModelEquip {
  name: string; kind: EquipInput['kind']; kW: number; dT: number;
  frontId: number; backId: number; cells: number[]; areas: number[]; backCells: number[];
  q: number; v: number; faceArea: number; box: Box;
}

export interface Box { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

export interface ModelRack {
  id: string; row: number; pos: number;
  /** Inlet ids (SCI order) of the front and back cell layers. */
  frontId: number; backId: number;
  /** Field indices of the room cells just in front of the rack face, and their face areas (for the area average). */
  cells: number[]; areas: number[];
  /** Field indices of the room cells just behind the rack back face (hot side), same order and areas as cells. */
  backCells: number[];
  /** Rack load, kW (all), air-cooled part, kW, and the air temperature rise used for the coupling, K. */
  kW: number; airKW: number; dT: number;
  q: number; v: number; faceArea: number;
  facing: '-x' | '+x' | '-y' | '+y';
  box: Box;
}

export interface PortFace { idx: number; comp: 'U' | 'V' | 'W'; sign: 1 | -1; area: number; cell: number }

export interface ModelPort { name: string; kind: 'supply' | 'return'; faces: PortFace[]; area: number; box: Box }

export interface ModelUnit { name: string; running: boolean; q: number; v: number; area: number; box: Box; inletId: number; side: 0 | 1; failed?: boolean }

export interface FfdModel {
  /** Notes that do not stop the run (capacity, airflow cap). */
  warnings: string[];
  /** Airflow of each running unit, m³/s. */
  qEach: number;
  input: HallInput;
  mode: GridMode;
  flow: FlowCheck;
  /** Model frame size: X normal to the fan wall, Y along it. */
  Lx: number; Ly: number; Lz: number;
  nx: number; ny: number; nz: number; cells: number;
  /** Cell face coordinates per axis (n + 1 values). */
  fx: number[]; fy: number[]; fz: number[];
  dt: number; maxSteps: number;
  units: ModelUnit[];
  racks: ModelRack[];
  /** Equipment heat sources (PDU, CDU, other). */
  equip: ModelEquip[];
  /** Heat released to the room air, kW (racks air-cooled part + equipment). */
  heatKW: number;
  ports: ModelPort[];
  containment: Box[];
  /** Containment cells left open for leakage, as boxes (for drawing). Empty since 2026-12-18: leakage is a panel resistance. */
  leaks: Box[];
  /** Containment leakage: the open area and the panel loss coefficients. */
  leakage: LeakageSummary;
  /** Panel face resistances for the solver: [axis, face index, k = K_f / (2 dX) in 1/m, or -1 = closed]. */
  resist: Array<[number, number, number]>;
  /** Each porous containment panel: extent, normal axis (0 x, 1 y, 2 z) and loss coefficient on the face velocity. */
  leakPanels: Array<{ box: Box; axis: 0 | 1 | 2; K: number }>;
  /** Fewest grid cells across a cold and across a hot aisle (between the rack faces). */
  aisleCells: { cold: number; hot: number };
  /** Columns and cable trays, as boxes (for drawing). */
  obstructions: Box[];
  returnMode: 'hot-aisle ceiling' | 'ceiling over hot aisles';
  /** Rack-internal recirculation fraction (blanking-panel leakage); 0 with pressure-driven rack gaps. */
  blankLeak: number;
  /** Pressure-driven rack gaps: open area as a share of each rack face, discharge coefficient, linear branch, Pa. */
  gap?: { share: number; cd: number; dp0: number; level: Leakage };
  /** Requested airflow per running unit and whether the entered unit maximum limits it, m³/s. */
  qWant: number; capped: boolean;
  /** Containment panels impermeable (sealed). */
  sealed: boolean;
  /** Largest distance from a rack to the nearest fan wall, m. */
  reach: number;
  /** Number of fan walls (1 or 2). */
  sides: 1 | 2;
  /** Running and standby units after the failure scenario (all sides). */
  running: number; standby: number;
  files: Record<string, string>;
  assumptions: string[];
}

/* ---------------------------------------------------------------- grid */

/** Face coordinates along one axis: breakpoints merged when closer than 0.4·h, intervals split near h. */
export function axisFaces(points: number[], length: number, h: number): number[] {
  const tol = 0.4 * h;
  const pts = [...new Set(points.map(p => Math.min(length, Math.max(0, +p.toFixed(6)))).concat([0, length]))].sort((a, b) => a - b);
  const kept: number[] = [0];
  for (const p of pts) {
    if (p <= 0) continue;
    const last = kept[kept.length - 1];
    if (p - last >= tol) kept.push(p);
    else if (p === length && last !== 0) kept[kept.length - 1] = length;
  }
  if (kept[kept.length - 1] !== length) kept.push(length);
  const faces: number[] = [0];
  for (let m = 1; m < kept.length; m++) {
    const a = kept[m - 1], b = kept[m], n = Math.max(1, Math.round((b - a) / h));
    for (let s = 1; s <= n; s++) faces.push(s === n ? b : a + ((b - a) * s) / n);
  }
  return faces;
}

/** Nearest face index to coordinate c. */
const snap = (f: number[], c: number): number => {
  let best = 0;
  for (let m = 1; m < f.length; m++) if (Math.abs(f[m] - c) < Math.abs(f[best] - c)) best = m;
  return best;
};

/** Cell index range [first, last] (1-based) covering [c0, c1] after snapping; empty if last < first. */
const cellRange = (f: number[], c0: number, c1: number): [number, number] => [snap(f, c0) + 1, snap(f, c1)];

/* ------------------------------------------------------------- layout */

interface RowLayout { r: number; b0: number; b1: number; facing: -1 | 1 }
interface AisleLayout { kind: 'cold' | 'hot'; b0: number; b1: number; rows: number[]; outer: boolean }

/** Width of the rows and aisles across the rows, m. */
const segments = (inp: HallInput) => {
  const segs: Array<{ kind: 'cold' | 'hot' | 'row'; w: number; r?: number }> = [{ kind: 'cold', w: inp.coldAisle }];
  for (let r = 0; r < inp.rows; r++) {
    segs.push({ kind: 'row', w: inp.rackD, r });
    segs.push(r % 2 === 0 ? { kind: 'hot', w: inp.hotAisle } : { kind: 'cold', w: inp.coldAisle });
  }
  return segs;
};
const up1 = (v: number) => Math.ceil(v * 10 - 1e-9) / 10;

/** The input with the hall size filled in when it follows the layout (autoSize): the fan wall clearance in
 *  front of each fan wall, the end clearance at the other row ends and sides. Model frame: x normal to the fan wall. */
export function resolveInput(inp: HallInput): HallInput {
  if (!inp.autoSize) return inp;
  const sides = inp.fanWalls === 2 ? 2 : 1, fc = inp.fwClear ?? 3, ec = inp.endClear ?? 1.2;
  const rowLen = inp.racksPerRow * inp.rackW, total = segments(inp).reduce((s, g) => s + g.w, 0);
  const alongX = inp.orientation === 'perpendicular';
  const xNeed = (alongX ? rowLen : total) + fc + (sides === 2 ? fc : ec);
  const yNeed = (alongX ? total : rowLen) + 2 * ec;
  // the wall must also hold the units side by side, with at least 0.5 m of solid wall at each end
  const wallNeed = inp.unitW ? (inp.unitsRun + inp.unitsStandby) * inp.unitW + 1 : 0;
  const Lx = up1(xNeed), Ly = up1(Math.max(yNeed, wallNeed));
  return { ...inp, L: inp.fanWall === 'x0' ? Lx : Ly, W: inp.fanWall === 'x0' ? Ly : Lx };
}

/** Row and aisle positions across the rows (b axis) and along them (a axis). */
export function layout(input: HallInput) {
  const inp = resolveInput(input);
  const Lx = inp.fanWall === 'x0' ? inp.L : inp.W;
  const Ly = inp.fanWall === 'x0' ? inp.W : inp.L;
  const sides = inp.fanWalls === 2 ? 2 : 1;
  const alongX = inp.orientation === 'perpendicular';   // rows run along x (away from the fan wall)
  const aSpan = alongX ? Lx : Ly, bSpan = alongX ? Ly : Lx;
  const rowLen = inp.racksPerRow * inp.rackW;
  const segs = segments(inp);
  const total = segs.reduce((s, g) => s + g.w, 0);
  // auto-sized single-sided halls keep the fan wall clearance in front of the fan wall; otherwise centred
  const fc = inp.fwClear ?? 3, front = inp.autoSize && sides === 1;
  const b0 = front && !alongX ? fc : (bSpan - total) / 2, a0 = front && alongX ? fc : (aSpan - rowLen) / 2;
  const rows: RowLayout[] = [], aisles: AisleLayout[] = [];
  let b = b0;
  segs.forEach((g, n) => {
    if (g.kind === 'row') rows.push({ r: g.r!, b0: b, b1: b + g.w, facing: g.r! % 2 === 0 ? -1 : 1 });
    else aisles.push({ kind: g.kind, b0: b, b1: b + g.w, rows: [], outer: n === 0 || n === segs.length - 1 });
    b += g.w;
  });
  // rows on each side of every aisle
  for (const a of aisles) for (const r of rows) if (Math.abs(r.b1 - a.b0) < 1e-9 || Math.abs(r.b0 - a.b1) < 1e-9) a.rows.push(r.r);
  // largest distance from a rack to the nearest fan wall (x = 0, and x = Lx with two fan walls)
  const x0 = alongX ? a0 : rows.length ? rows[0].b0 : b0, x1 = alongX ? a0 + rowLen : rows.length ? rows[rows.length - 1].b1 : b0 + total;
  const dist = (x: number) => (sides === 2 ? Math.min(x, Lx - x) : x);
  const reach = sides === 2 && x0 < Lx / 2 && x1 > Lx / 2 ? Lx / 2 : Math.max(dist(x0), dist(x1));
  return { Lx, Ly, alongX, aSpan, bSpan, rowLen, a0, a1: a0 + rowLen, b0, total, rows, aisles, sides, reach };
}

/** Problems that stop the model being built (empty when fine). */
export function checkInput(input: HallInput): string[] {
  const inp = resolveInput(input);
  const e: string[] = [];
  const pos = (v: number, name: string) => { if (!(v > 0)) e.push(`${name} must be more than zero.`); };
  pos(inp.L, 'Hall length'); pos(inp.W, 'Hall width'); pos(inp.H, 'Ceiling height');
  pos(inp.rackW, 'Rack width'); pos(inp.rackD, 'Rack depth'); pos(inp.rackH, 'Rack height');
  pos(inp.dT, 'Server ΔT'); pos(inp.qUnit, 'Airflow per unit'); pos(inp.coldAisle, 'Cold aisle width'); pos(inp.hotAisle, 'Hot aisle width');
  if (!(inp.rows >= 1 && inp.rows <= 30 && Number.isInteger(inp.rows))) e.push('Rows: a whole number from 1 to 30.');
  if (!(inp.racksPerRow >= 1 && inp.racksPerRow <= 40 && Number.isInteger(inp.racksPerRow))) e.push('Racks per row: a whole number from 1 to 40.');
  if (!(inp.unitsRun >= 1 && Number.isInteger(inp.unitsRun))) e.push('At least one running fan wall unit.');
  if ((inp.unitFail ?? 'none') !== 'none' && inp.unitsRun * (inp.fanWalls === 2 ? 2 : 1) < 2) e.push('A unit failure needs at least two running units.');
  for (const [id, k] of Object.entries(inp.rackKW ?? {})) if (!(k >= 0 && k <= 300)) e.push(`Load of rack ${id}: 0 to 300 kW.`);
  if (inp.airPct != null && !(inp.airPct >= 0 && inp.airPct <= 100)) e.push('Air-cooled share: 0 to 100 %.');
  (inp.equip ?? []).forEach((q, n) => { const nm = q.name || `${q.kind}-${n + 1}`; if (!(q.lx > 0 && q.ly > 0 && q.h > 0)) e.push(`${nm}: size must be more than zero.`); if (!(q.kW >= 0)) e.push(`${nm}: heat must be zero or more.`); if (q.dT != null && !(q.dT > 0)) e.push(`${nm}: air ΔT must be more than zero.`); });
  if (inp.servers != null && !(inp.servers >= 1 && inp.servers <= 60)) e.push('Servers per rack: 1 to 60.');
  if (inp.ruPerServer != null && !(inp.ruPerServer >= 1 && inp.ruPerServer <= 42)) e.push('Rack units per server: 1 to 42.');
  if ((inp.unitsOff ?? []).length >= (inp.unitsRun + inp.unitsStandby) * (inp.fanWalls === 2 ? 2 : 1)) e.push('At least one fan wall unit must stay on.');
  if (inp.qMax != null && !(inp.qMax > 0)) e.push('Maximum airflow per unit must be more than zero.');
  if (inp.fanControl === 'demand' && !((inp.margin ?? 1) >= 0.8 && (inp.margin ?? 1) <= 2)) e.push('Airflow margin: 0.8 to 2.');
  if (inp.autoSize && !((inp.fwClear ?? 3) >= 0.5 && (inp.endClear ?? 1.2) >= 0.6)) e.push('Clearances: at least 0.5 m at the fan wall and 0.6 m at the row ends.');
  if (!(inp.unitsStandby >= 0 && Number.isInteger(inp.unitsStandby))) e.push('Standby units: a whole number, zero or more.');
  if (!(inp.pRackKW >= 0)) e.push('Load per rack must be zero or more.');
  if (inp.cls === 'Custom' && !((inp.customMax ?? 27) > 15 && (inp.customMax ?? 27) < 60)) e.push('Custom maximum server inlet: 15 to 60 °C.');
  if (inp.rh != null && !(inp.rh >= 0 && inp.rh <= 100)) e.push('Relative humidity: 0 to 100 %.');
  if (inp.engThermalK != null && !(inp.engThermalK >= 0 && inp.engThermalK <= 10)) e.push('Thermal margin: 0 to 10 K.');
  if (inp.engAirflowPct != null && !(inp.engAirflowPct >= 0 && inp.engAirflowPct <= 50)) e.push('Airflow margin: 0 to 50 %.');
  if (inp.engCapacityPct != null && !(inp.engCapacityPct >= 0 && inp.engCapacityPct <= 50)) e.push('Capacity margin: 0 to 50 %.');
  if (inp.engRecircPct != null && !(inp.engRecircPct >= 0 && inp.engRecircPct <= 100)) e.push('Recirculation threshold: 0 to 100 %.');
  if (inp.engBypassPct != null && !(inp.engBypassPct >= 0 && inp.engBypassPct <= 100)) e.push('Bypass threshold: 0 to 100 %.');
  if (inp.rackH >= inp.H - 0.2) e.push('Racks must be at least 0.2 m lower than the ceiling.');
  if (!(inp.fwTop > inp.fwBottom && inp.fwBottom >= 0 && inp.fwTop <= inp.H)) e.push('Fan wall unit discharge must lie between the floor and the ceiling.');
  if (inp.unitW != null && !(inp.unitW >= 0.5 && inp.unitW <= 6)) e.push('Unit width: 0.5 to 6 m.');
  if (e.length) return e;
  if (inp.unitW) {
    const n = inp.unitsRun + inp.unitsStandby, wall = inp.fanWall === 'x0' ? inp.W : inp.L;
    if (n * inp.unitW > wall) e.push(`The ${n} fan wall units (${n} × ${inp.unitW.toFixed(2)} m = ${(n * inp.unitW).toFixed(1)} m) do not fit the ${wall.toFixed(1)} m fan wall. Use fewer, narrower units or a wider hall.`);
  }
  if (e.length) return e;
  const g = layout(inp);
  if (g.b0 < 0) e.push(`The rows and aisles need ${g.total.toFixed(1)} m across the rows; the hall has ${g.bSpan.toFixed(1)} m. Switch on "Size hall to layout" or enlarge the hall.`);
  if (g.a0 < 0.6) e.push(`The rows (${g.rowLen.toFixed(1)} m long) need at least 0.6 m clear at each end; the hall has ${g.aSpan.toFixed(1)} m. Switch on "Size hall to layout" or enlarge the hall.`);
  if (e.length) return e;
  // sealed hot-aisle containment with end doors encloses the hot aisles completely: the room's only outlet is then
  // through the racks. With fixed rack flows (fixed rack-gap model) the supply would have to equal the rack airflow
  // exactly and the room pressure is set by nothing in the model (undetermined; verified, it drifts without bound).
  // With pressure-driven rack gaps the gap flow is solved together with the pressure (implicit coupling), the excess
  // or shortfall of supply goes through the rack gaps and the room pressure follows from the orifice law.
  // zero effective leakage with an imposed supply that differs from the rack airflow has no solution: rejected
  if (inp.containment === 'hot' && inp.leakage === 'sealed' && inp.endDoors && inp.rackGaps === 'pressure' && !(GAP_AREA[blankingOf(inp)] > 0)) e.push('Fully sealed hot aisles with closed end doors and no rack-gap area leave the room without an outlet for any difference between supply and rack airflow. Choose a rack-gap level, a containment leakage level, or open end doors.');
  if (inp.containment === 'hot' && inp.leakage === 'sealed' && inp.endDoors && inp.rackGaps !== 'pressure') e.push('Fully sealed hot aisles with closed end doors leave the racks as the only path out of the room, so the room pressure depends on the flow through the rack gaps. Set Rack gaps to Pressure to model this, choose a low containment leakage level, or model the aisle without end doors.');
  return e;
}

/* -------------------------------------------------------------- model */

const f6 = (v: number) => v.toFixed(6);

/** Units of one fan wall after the failure scenario (side 0 only): running flags in order along the wall. */
export function unitStates(inp: HallInput, side: 0 | 1): Array<{ running: boolean; failed: boolean }> {
  const n = inp.unitsRun + inp.unitsStandby, demand = inp.fanControl === 'demand', off = new Set(inp.unitsOff ?? []);
  const st = Array.from({ length: n }, (_, u) => ({ running: demand || u < inp.unitsRun, failed: false }));
  if (off.size) {
    let lost = 0;
    st.forEach((x, u) => { if (off.has(side * n + u)) { if (x.running) lost++; x.running = false; x.failed = true; } });
    // fixed control: a standby unit starts for each running unit switched off (N+1 behaviour)
    if (!demand) for (let u = inp.unitsRun; u < n && lost > 0; u++) if (!st[u].failed) { st[u].running = true; lost--; }
    return st;
  }
  const fail = side === 0 ? inp.unitFail ?? 'none' : 'none';
  if (fail !== 'none') {
    const f = Math.floor((inp.unitsRun - 1) / 2);
    st[f] = { running: false, failed: true };
    if (fail === 'standby' && inp.unitsStandby > 0) st[inp.unitsRun].running = true;
  }
  return st;
}

/** Supply and rack airflow of a resolved input: running units, airflow per unit (requested and delivered, when a
 *  unit maximum is entered), rack and equipment demand. Shared by the model and the input checks. */
export function hallAirflow(inp: HallInput, sides: number) {
  const states = [unitStates(inp, 0), unitStates(inp, 1)].slice(0, sides);
  const nRunning = states.flat().filter(u => u.running).length, nStandby = states.flat().filter(u => !u.running && !u.failed).length;
  const fc = flowCheck({ racks: inp.rows * inp.racksPerRow, pRackW: inp.pRackKW * 1000, dTserverK: inp.dT, unitsRunning: nRunning, qUnit: inp.qUnit, tSupC: inp.tSup, altM: inp.altitude, rh: inp.rh, tRhoC: inp.tRho });
  const airF = Math.max(0, Math.min(100, inp.airPct ?? 100)) / 100, rho = fc.rho;
  const kwOf = (id: string) => inp.rackKW?.[id] ?? inp.pRackKW;
  let rackKWsum = 0, qRacks = 0;
  for (let r = 0; r < inp.rows; r++) for (let p = 0; p < inp.racksPerRow; p++) { const k = kwOf(rackId(r, p)); rackKWsum += k; qRacks += rackFlow(k * airF * 1000, inp.dT, rho); }
  const eqs = inp.equip ?? [], eqKW = eqs.reduce((a, e) => a + e.kW, 0), qEq = eqs.reduce((a, e) => a + rackFlow(e.kW * 1000, e.dT ?? 10, rho), 0);
  const nR = inp.rows * inp.racksPerRow;
  fc.qReq = qRacks + qEq; fc.qRack = nR ? qRacks / nR : 0;
  const warnings: string[] = [];
  const qMax = inp.qMax ?? Infinity, want = inp.fanControl === 'demand' ? ((inp.margin ?? 1) * fc.qReq) / Math.max(1, nRunning) : inp.qUnit;
  const qEach = Math.min(qMax, want);
  if (want > qMax + 1e-9) warnings.push(`Unit maximum airflow applies: requested ${want.toFixed(2)} m³/s per running unit, delivered ${qMax.toFixed(2)} m³/s.`);
  // ratio rounded to 1e-9 so that "match demand" at margin 1.0 reads exactly 1 (no false shortage from rounding)
  const flow: FlowCheck = { ...fc, qSup: nRunning * qEach, ar: fc.qReq > 0 ? Math.round(((nRunning * qEach) / fc.qReq) * 1e9) / 1e9 : Infinity };
  const heatKW = rackKWsum * airF + eqKW;
  if (inp.capKW != null && inp.capKW > 0 && heatKW > nRunning * inp.capKW + 1e-9) warnings.push(`Cooling load ${heatKW.toFixed(0)} kW exceeds the ${nRunning} running units' capacity (${nRunning} × ${inp.capKW.toFixed(0)} = ${(nRunning * inp.capKW).toFixed(0)} kW).`);
  const qRackOnly = qRacks;
  return { states, nRunning, nStandby, fc, airF, rho, kwOf, rackKWsum, qRacks: qRackOnly, eqs, eqKW, qEq, nR, warnings, qMax, want, qEach, capped: want > qMax + 1e-9, flow, heatKW };
}

export function buildModel(input: HallInput, mode: GridMode = 'quick'): FfdModel {
  const errs = checkInput(input);
  if (errs.length) throw new Error(errs.join(' '));
  const inp = resolveInput(input);
  const G = GRID[mode];
  const lay = layout(inp);
  const { Lx, Ly, alongX, sides } = lay;
  const Lz = inp.H;
  const { states, nRunning, nStandby, fc, airF, rho, kwOf, rackKWsum, qRacks, eqs, eqKW, nR, warnings, qMax, want, qEach, flow, heatKW } = hallAirflow(inp, sides);
  const nUnits = inp.unitsRun + inp.unitsStandby;
  // fan wall units at their real width, side by side in the middle of the wall (older files: shared wall width)
  const fwW = inp.unitW ? Math.min(Ly, nUnits * inp.unitW) : Math.min(Ly, inp.fwWidth ?? Ly), fwY0 = (Ly - fwW) / 2;

  // return arrangement
  // returns always in the ceiling above the hot aisles (contained or not), never next to the fan wall, so supply air
  // cannot short-circuit from the fan wall to the return
  const returnMode: FfdModel['returnMode'] = inp.containment === 'hot' ? 'hot-aisle ceiling' : 'ceiling over hot aisles';

  // breakpoints: map row-frame (a, b) to x, y
  const ax: number[] = [lay.a0, lay.a1], bx: number[] = [];
  for (let p = 0; p <= inp.racksPerRow; p++) ax.push(lay.a0 + p * inp.rackW);
  for (const r of lay.rows) bx.push(r.b0, r.b1);
  for (const a of lay.aisles) bx.push(a.b0, a.b1);
  const px = alongX ? ax : bx, py = alongX ? bx : ax;
  py.push(fwY0, fwY0 + fwW);
  for (let u = 0; u <= nUnits; u++) py.push(fwY0 + (u * fwW) / nUnits);
  // building columns on a grid, clear of the racks and aisles (with 0.9 m clearance at the row ends) and the fan wall zone
  const colBoxes: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  const sp = inp.columns ?? 0;
  if (sp >= 3) {
    const fa0 = lay.a0 - 0.9, fa1 = lay.a1 + 0.9, fb0 = lay.b0, fb1 = lay.b0 + lay.total;
    const fx0 = alongX ? fa0 : fb0, fx1 = alongX ? fa1 : fb1, fy0 = alongX ? fb0 : fa0, fy1 = alongX ? fb1 : fa1;
    for (let cx = sp; cx < Lx - 0.5; cx += sp) for (let cy = sp; cy < Ly - 0.5; cy += sp) {
      const b = { x0: cx - 0.3, x1: cx + 0.3, y0: cy - 0.3, y1: cy + 0.3 };
      if (b.x0 < 2 || (sides === 2 && b.x1 > Lx - 2)) continue;
      if (b.x1 > fx0 && b.x0 < fx1 && b.y1 > fy0 && b.y0 < fy1) continue;
      colBoxes.push(b); px.push(b.x0, b.x1); py.push(b.y0, b.y1);
    }
  }
  eqs.forEach((e, n) => {
    const nm = e.name || `${e.kind}-${n + 1}`;
    if (!(e.x > 0 && e.y >= 0 && e.x + e.lx < Lx && e.y + e.ly <= Ly && e.h < Lz)) throw new Error(`${nm} is outside the hall or touches the wall at its intake or exhaust (hall ${Lx.toFixed(1)} × ${Ly.toFixed(1)} m in the model frame).`);
    px.push(e.x, e.x + e.lx); py.push(e.y, e.y + e.ly);
  });
  const fx = axisFaces(px, Lx, G.h), fy = axisFaces(py, Ly, G.h);
  const fz = axisFaces([inp.fwBottom, inp.fwTop, inp.rackH, Math.min(inp.H, inp.rackH + G.hz), ...eqs.map((e) => e.h)], Lz, G.hz);
  const nx = fx.length - 1, ny = fy.length - 1, nz = fz.length - 1;
  const IMAX = nx + 2, IJMAX = (nx + 2) * (ny + 2);
  const IX = (i: number, j: number, k: number) => i + IMAX * j + IJMAX * k;
  const dx = (i: number) => fx[i] - fx[i - 1], dy = (j: number) => fy[j] - fy[j - 1], dz = (k: number) => fz[k] - fz[k - 1];
  const boxOf = (i0: number, i1: number, j0: number, j1: number, k0: number, k1: number): Box =>
    ({ x0: fx[i0 - 1], x1: fx[i1], y0: fy[j0 - 1], y1: fy[j1], z0: fz[k0 - 1], z1: fz[k1] });

  // row-frame index ranges -> model (i, j)
  const aR = (c0: number, c1: number) => cellRange(alongX ? fx : fy, c0, c1);
  const bR = (c0: number, c1: number) => cellRange(alongX ? fy : fx, c0, c1);
  const ij = (aRange: [number, number], bRange: [number, number]) =>
    alongX ? { i: aRange, j: bRange } : { i: bRange, j: aRange };
  const kRack = cellRange(fz, 0, inp.rackH)[1];

  const inletLines: string[] = [], outletLines: string[] = [];
  let inletCount = 0;
  const addInlet = (name: string, line: string) => { inletLines.push(name, line); return inletCount++; };

  /* fan wall units: inlets on the x = 0 boundary (and x = Lx with two fan walls); standby and failed units stay wall */
  const kFw = cellRange(fz, inp.fwBottom, inp.fwTop);
  const units: ModelUnit[] = [];
  const supplyFaces: PortFace[] = [];
  for (let side = 0 as 0 | 1; side < sides; side = (side + 1) as 0 | 1) for (let u = 0; u < nUnits; u++) {
    const { running, failed } = states[side][u];
    const jr = cellRange(fy, fwY0 + (u * fwW) / nUnits, fwY0 + ((u + 1) * fwW) / nUnits);
    let area = 0;
    for (let j = jr[0]; j <= jr[1]; j++) for (let k = kFw[0]; k <= kFw[1]; k++) area += dy(j) * dz(k);
    const v = running ? qEach / area : 0;
    const name = sides === 2 ? `FWU-${side === 0 ? 'A' : 'B'}${u + 1}` : `FWU-${u + 1}`;
    let inletId = -1;
    if (running) {
      const iB = side === 0 ? 1 : nx + 1;
      inletId = addInlet(name, `${iB} ${jr[0]} ${kFw[0]} 0 ${jr[1] - jr[0] + 1} ${kFw[1] - kFw[0] + 1} ${f6(inp.tSup)} 0.000000 ${f6(side === 0 ? v : -v)} 0.000000 0.000000`);
      for (let j = jr[0]; j <= jr[1]; j++) for (let k = kFw[0]; k <= kFw[1]; k++)
        supplyFaces.push(side === 0
          ? { idx: IX(0, j, k), comp: 'U', sign: 1, area: dy(j) * dz(k), cell: IX(0, j, k) }
          : { idx: IX(nx, j, k), comp: 'U', sign: -1, area: dy(j) * dz(k), cell: IX(nx + 1, j, k) });
    }
    const xw = side === 0 ? 0 : Lx;
    units.push({ name, running, failed, side, q: running ? qEach : 0, v, area, inletId, box: { x0: xw, x1: xw, y0: fy[jr[0] - 1], y1: fy[jr[1]], z0: fz[kFw[0] - 1], z1: fz[kFw[1]] } });
  }

  /* racks */
  const racks: ModelRack[] = [];
  const solid = new Uint8Array((nx + 2) * (ny + 2) * (nz + 2));     // 1 = rack core, 2 = containment, 3 = obstruction
  const keep = new Set<number>();                                   // rack face cells and the cells in front: never blocked
  for (const row of lay.rows) {
    const br = bR(row.b0, row.b1);
    if (br[1] - br[0] < 1) throw new Error('Rack depth is less than two grid cells; choose a finer grid.');
    const frontB = row.facing < 0 ? br[0] : br[1], backB = row.facing < 0 ? br[1] : br[0];
    const upB = frontB + row.facing;                                  // room cells in front of the rack
    const dirSign = -row.facing;                                      // flow runs front -> back
    for (let p = 0; p < inp.racksPerRow; p++) {
      const ar = aR(lay.a0 + p * inp.rackW, lay.a0 + (p + 1) * inp.rackW);
      let faceArea = 0;
      const cells: number[] = [], areas: number[] = [], backCells: number[] = [];
      const behind = backB - row.facing;                                // room cells behind the rack (hot side)
      for (let a = ar[0]; a <= ar[1]; a++) for (let k = 1; k <= kRack; k++) {
        const A = (alongX ? dx(a) : dy(a)) * dz(k);
        faceArea += A;
        cells.push(alongX ? IX(a, upB, k) : IX(upB, a, k));
        backCells.push(alongX ? IX(a, behind, k) : IX(behind, a, k));
        for (const bb of [upB, frontB, backB, backB - row.facing]) keep.add(alongX ? IX(a, bb, k) : IX(bb, a, k));
        areas.push(A);
      }
      const id = rackId(row.r, p), kW = kwOf(id), airKW = kW * airF;
      const q = rackFlow(airKW * 1000, inp.dT, rho), v = (q / faceArea) * dirSign, dTr = q > 0 ? inp.dT : 0;
      const vel = alongX ? `0.000000 ${f6(v)} 0.000000` : `${f6(v)} 0.000000 0.000000`;
      const plane = (bIdx: number) => alongX
        ? `${ar[0]} ${bIdx} 1 ${ar[1] - ar[0] + 1} 0 ${kRack}`
        : `${bIdx} ${ar[0]} 1 0 ${ar[1] - ar[0] + 1} ${kRack}`;
      const T0 = inp.tSup;
      const frontId = addInlet(`${id} front`, `${plane(frontB)} ${f6(T0)} 0.000000 ${vel}`);
      const backId = addInlet(`${id} back`, `${plane(backB)} ${f6(T0 + dTr)} 0.000000 ${vel}`);
      for (let bb = Math.min(frontB, backB) + 1; bb < Math.max(frontB, backB); bb++)
        for (let a = ar[0]; a <= ar[1]; a++) for (let k = 1; k <= kRack; k++) solid[alongX ? IX(a, bb, k) : IX(bb, a, k)] = 1;
      const ijr = ij(ar, br);
      racks.push({
        id, row: row.r, pos: p, frontId, backId, cells, areas, backCells, kW, airKW, dT: dTr, q, v: Math.abs(v), faceArea,
        facing: (alongX ? (row.facing < 0 ? '-y' : '+y') : (row.facing < 0 ? '-x' : '+x')),
        box: boxOf(ijr.i[0], ijr.i[1], ijr.j[0], ijr.j[1], 1, kRack),
      });
    }
  }

  /* equipment: fan-cooled blocks, coupled like racks (intake face = area-averaged room air, exhaust = that + ΔT) */
  const equip: ModelEquip[] = [];
  eqs.forEach((e, n) => {
    const name = e.name || `${e.kind}-${n + 1}`;
    const ir = cellRange(fx, e.x, e.x + e.lx), jr = cellRange(fy, e.y, e.y + e.ly), kTop = cellRange(fz, 0, e.h)[1];
    if (ir[1] - ir[0] < 1 || jr[1] < jr[0] || kTop < 1) throw new Error(`${name} is less than two grid cells deep; make it larger or choose a finer grid.`);
    const fwd = (e.facing ?? '-x') === '-x', frontI = fwd ? ir[0] : ir[1], backI = fwd ? ir[1] : ir[0];
    const upI = frontI + (fwd ? -1 : 1), behind = backI + (fwd ? 1 : -1);
    if (upI < 1 || upI > nx || behind < 1 || behind > nx) throw new Error(`${name} touches a wall; leave space for its intake and exhaust.`);
    for (let i = Math.min(upI, behind); i <= Math.max(upI, behind); i++) for (let j = jr[0]; j <= jr[1]; j++) for (let k = 1; k <= kTop; k++)
      if (solid[IX(i, j, k)] || (i >= ir[0] && i <= ir[1] && keep.has(IX(i, j, k)))) throw new Error(`${name} overlaps a rack or the space in front of or behind a rack.`);
    const cells: number[] = [], areas: number[] = [], backCells: number[] = [];
    let faceArea = 0;
    for (let j = jr[0]; j <= jr[1]; j++) for (let k = 1; k <= kTop; k++) {
      const A = dy(j) * dz(k); faceArea += A; areas.push(A);
      cells.push(IX(upI, j, k)); backCells.push(IX(behind, j, k));
      for (const ii of [upI, frontI, backI, behind]) keep.add(IX(ii, j, k));
    }
    const dTe = e.dT ?? 10, q = rackFlow(e.kW * 1000, dTe, rho), v = (q / faceArea) * (fwd ? 1 : -1), dTc = q > 0 ? dTe : 0;
    const vel = `${f6(v)} 0.000000 0.000000`, plane = (i: number) => `${i} ${jr[0]} 1 0 ${jr[1] - jr[0] + 1} ${kTop}`;
    const frontId = addInlet(`${name} intake`, `${plane(frontI)} ${f6(inp.tSup)} 0.000000 ${vel}`);
    const backId = addInlet(`${name} exhaust`, `${plane(backI)} ${f6(inp.tSup + dTc)} 0.000000 ${vel}`);
    for (let i = ir[0] + 1; i < ir[1]; i++) for (let j = jr[0]; j <= jr[1]; j++) for (let k = 1; k <= kTop; k++) solid[IX(i, j, k)] = 4;
    equip.push({ name, kind: e.kind, kW: e.kW, dT: dTc, frontId, backId, cells, areas, backCells, q, v: Math.abs(v), faceArea, box: boxOf(ir[0], ir[1], jr[0], jr[1], 1, kTop) });
  });

  /* containment: porous panels one cell thick. The leakage is a quadratic pressure loss through each panel,
     sized from the physical panel area so that the open (leakage) area does not depend on the grid. */
  const containment: Box[] = [];
  const cont = new Uint8Array(solid.length);
  const panels: Array<{ cells: number[]; axis: 0 | 1 | 2; aPhys: number; box: Box }> = [];
  const rowLen = lay.a1 - lay.a0;
  const mark = (ar: [number, number], bRange: [number, number], k0: number, k1: number, normal: 'a' | 'b' | 'z', aPhys: number) => {
    if (ar[1] < ar[0] || bRange[1] < bRange[0] || k1 < k0) return;
    const r = ij(ar, bRange), cells: number[] = [];
    for (let i = r.i[0]; i <= r.i[1]; i++) for (let j = r.j[0]; j <= r.j[1]; j++) for (let k = k0; k <= k1; k++) {
      if (solid[IX(i, j, k)]) continue;
      cont[IX(i, j, k)] = 1; cells.push(IX(i, j, k));
    }
    const axis = normal === 'z' ? 2 : (normal === 'a') === alongX ? 0 : 1;
    const box = boxOf(r.i[0], r.i[1], r.j[0], r.j[1], k0, k1);
    panels.push({ cells, axis, aPhys, box });
    containment.push(box);
  };
  const rowA = aR(lay.a0, lay.a1);
  const aOut: [number, number][] = [[rowA[0] - 1, rowA[0] - 1], [rowA[1] + 1, rowA[1] + 1]];
  const rowById = new Map(lay.rows.map(r => [r.r, r]));
  if (inp.containment === 'hot') {
    for (const a of lay.aisles.filter(x => x.kind === 'hot')) {
      const ab = bR(a.b0, a.b1);
      let lo = ab[0], hi = ab[1];
      for (const rid of a.rows) {
        const row = rowById.get(rid)!, br = bR(row.b0, row.b1);
        const back = row.facing < 0 ? br[1] : br[0];
        mark(rowA, [back, back], kRack + 1, nz, 'b', rowLen * (Lz - inp.rackH));   // panel above the rack backs
        lo = Math.min(lo, back); hi = Math.max(hi, back);
      }
      if (a.rows.length === 1) {                                     // lone row: close the far side
        const row = rowById.get(a.rows[0])!;
        const far = row.facing < 0 ? ab[1] : ab[0];
        mark(rowA, [far, far], 1, nz, 'b', rowLen * Lz);
        lo = Math.min(lo, far); hi = Math.max(hi, far);
      }
      if (inp.endDoors) for (const o of aOut) mark(o, [lo, hi], 1, nz, 'a', (a.b1 - a.b0) * Lz);
    }
  } else if (inp.containment === 'cold') {
    const kRoof = kRack + 1;
    for (const a of lay.aisles.filter(x => x.kind === 'cold')) {
      const ab = bR(a.b0, a.b1);
      let lo = ab[0], hi = ab[1];
      if (a.rows.length === 1) {                                     // outer aisle: side panel on the open side
        const row = rowById.get(a.rows[0])!;
        const side = row.facing < 0 ? ab[0] : ab[1];
        mark(rowA, [side, side], 1, kRoof, 'b', rowLen * inp.rackH);
      }
      for (const rid of a.rows) {
        const row = rowById.get(rid)!, br = bR(row.b0, row.b1);
        const front = row.facing < 0 ? br[0] : br[1];
        lo = Math.min(lo, front); hi = Math.max(hi, front);
      }
      mark(rowA, [ab[0], ab[1]], kRoof, kRoof, 'z', rowLen * (a.b1 - a.b0));   // roof at rack top
      // doors: perpendicular rows keep the end facing the fan wall open (it is the supply inlet); with two fan walls both ends stay open
      if (inp.endDoors && alongX && sides === 1) mark(aOut[1], [lo, hi], 1, kRoof, 'a', (a.b1 - a.b0) * inp.rackH);
    }
  }
  // leakage: each panel has the open fraction phi of its physical area (low / medium / high). On the grid the panel's
  // face area differs from the physical one, so the grid porosity is phi_eff = phi * A_phys / A_grid: the open area
  // phi * A_phys, and with it the flow at a given pressure difference, is the same on every grid. Loss coefficient on the
  // panel face velocity: K = (1 / (Cd phi_eff) - 1)^2 (sharp-edged openings, Cd = LEAK_CD), split K/2 on each of the
  // two faces a flow crosses; faces between two panel cells (along the panel) are closed.
  const fLeak = inp.containment === 'none' ? 0 : LEAK_FRACTION[inp.leakage];
  const blanking = blankingOf(inp), gapMode = inp.rackGaps === 'pressure', fBlank = gapMode ? 0 : BLANK_FRACTION[blanking];
  // sealed containment: no intentional leakage, the panels are impermeable solid blocks (adiabatic, like the racks)
  const sealed = inp.containment !== 'none' && inp.leakage === 'sealed';
  if (sealed) for (const pn of panels) for (const c of pn.cells) solid[c] = 2;
  const Kc = new Float64Array(solid.length);
  const leakPanels: Array<{ box: Box; axis: 0 | 1 | 2; K: number }> = [];
  const leakage: LeakageSummary = { phi: fLeak, cd: LEAK_CD, aPhys: 0, aGrid: 0, aOpen: 0, kMin: Infinity, kMax: 0, panels: panels.length };
  const cA = [(i: number, j: number, k: number) => dy(j) * dz(k), (i: number, j: number, k: number) => dx(i) * dz(k), (i: number, j: number, k: number) => dx(i) * dy(j)];
  for (const pn of panels) {
    if (!pn.cells.length || fLeak <= 0) continue;
    let aGrid = 0;
    for (const c of pn.cells) { const k = Math.floor(c / IJMAX), j = Math.floor((c % IJMAX) / IMAX), i = c % IMAX; aGrid += cA[pn.axis](i, j, k); }
    const phiEff = Math.min(1, (fLeak * pn.aPhys) / aGrid), K = (1 / (LEAK_CD * phiEff) - 1) ** 2;
    for (const c of pn.cells) Kc[c] = K;
    leakPanels.push({ box: pn.box, axis: pn.axis, K });
    leakage.aPhys += pn.aPhys; leakage.aGrid += aGrid; leakage.aOpen += fLeak * pn.aPhys;
    leakage.kMin = Math.min(leakage.kMin, K); leakage.kMax = Math.max(leakage.kMax, K);
  }
  if (!Number.isFinite(leakage.kMin)) leakage.kMin = 0;
  const ctr = (f: number[], n: number) => (f[n - 1] + f[n]) / 2;
  const resist: Array<[number, number, number]> = [];
  const nDim = [nx, ny, nz];
  for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) {
    const c = IX(i, j, k);
    if (!(Kc[c] > 0)) continue;
    const at = [i, j, k];
    for (let ax = 0; ax < 3; ax++) for (const d of [-1, 1]) {
      const q = at.slice(); q[ax] += d;
      if (q[ax] < 1 || q[ax] > nDim[ax]) continue;                      // wall
      const nb = IX(q[0], q[1], q[2]);
      if (solid[nb]) continue;                                            // rack or block: the face is closed anyway
      const lo = d < 0 ? q : at;                                          // the face is stored at the lower cell
      const face = IX(lo[0], lo[1], lo[2]), f = [fx, fy, fz][ax];
      if (Kc[nb] > 0) { if (d > 0) resist.push([ax, face, -1]); continue; }   // along the panel: closed (each face once)
      const dist = ctr(f, lo[ax] + 1) - ctr(f, lo[ax]);
      resist.push([ax, face, Kc[c] / 2 / (2 * dist)]);
    }
  }
  const leaks: Box[] = [];
  const aisleCells = { cold: Infinity, hot: Infinity };
  for (const a of lay.aisles) { if (!a.rows.length) continue; const ab = bR(a.b0, a.b1); aisleCells[a.kind] = Math.min(aisleCells[a.kind], ab[1] - ab[0] + 1); }
  if (!Number.isFinite(aisleCells.cold)) aisleCells.cold = NaN;
  if (!Number.isFinite(aisleCells.hot)) aisleCells.hot = NaN;

  /* returns */
  const ports: ModelPort[] = [{ name: 'Fan wall supply', kind: 'supply', faces: supplyFaces, area: supplyFaces.reduce((s, f) => s + f.area, 0), box: { x0: 0, x1: sides === 2 ? Lx : 0, y0: fwY0, y1: fwY0 + fwW, z0: inp.fwBottom, z1: inp.fwTop } }];
  const addOutlet = (name: string, i0: number, i1: number, j0: number, j1: number, k0: number, k1: number, plane: 'x0' | 'top') => {
    const faces: PortFace[] = [];
    if (plane === 'top') {
      outletLines.push(name, `${i0} ${j0} ${nz + 1} ${i1 - i0 + 1} ${j1 - j0 + 1} 0 ${f6(inp.tSup)} 0.000000 0.000000 0.000000 0.000000`);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) faces.push({ idx: IX(i, j, nz), comp: 'W', sign: 1, area: dx(i) * dy(j), cell: IX(i, j, nz) });
    } else {
      outletLines.push(name, `1 ${j0} ${k0} 0 ${j1 - j0 + 1} ${k1 - k0 + 1} ${f6(inp.tSup)} 0.000000 0.000000 0.000000 0.000000`);
      for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) faces.push({ idx: IX(0, j, k), comp: 'U', sign: -1, area: dy(j) * dz(k), cell: IX(1, j, k) });
    }
    ports.push({ name, kind: 'return', faces, area: faces.reduce((s, f) => s + f.area, 0), box: plane === 'top' ? boxOf(i0, i1, j0, j1, nz, nz) : boxOf(1, 1, j0, j1, k0, k1) });
  };
  lay.aisles.filter(a => a.kind === 'hot').forEach((a, n) => {
    const ab = bR(a.b0, a.b1), r = ij(rowA, ab);
    addOutlet(`Return HA-${n + 1}`, r.i[0], r.i[1], r.j[0], r.j[1], nz, nz, 'top');
  });

  /* obstructions: columns (floor to ceiling) and cable trays (one cell layer 0.3 m above the racks), only in free room cells */
  const obstructions: Box[] = [];
  const free = (c: number) => !solid[c] && !keep.has(c) && !cont[c];
  for (const b of colBoxes) {
    const ir = cellRange(fx, b.x0, b.x1), jr = cellRange(fy, b.y0, b.y1);
    if (ir[1] < ir[0] || jr[1] < jr[0]) continue;
    for (let i = ir[0]; i <= ir[1]; i++) for (let j = jr[0]; j <= jr[1]; j++) for (let k = 1; k <= nz; k++) if (free(IX(i, j, k))) solid[IX(i, j, k)] = 3;
    obstructions.push(boxOf(ir[0], ir[1], jr[0], jr[1], 1, nz));
  }
  if (inp.trays && inp.H - inp.rackH > 0.6) {
    const zc = inp.rackH + 0.35;
    let kt = 1; while (kt < nz && fz[kt] <= zc) kt++;
    for (const row of lay.rows) {
      const mid = (row.b0 + row.b1) / 2, bf = alongX ? fy : fx;
      let br2 = bR(mid - 0.3, mid + 0.3);
      if (br2[1] < br2[0]) { let c = 1; while (c < bf.length - 1 && bf[c] <= mid) c++; br2 = [c, c]; }   // thinner than a cell: the cell under the row centre
      const r = ij(rowA, br2);
      if (r.i[1] < r.i[0] || r.j[1] < r.j[0]) continue;
      for (let i = r.i[0]; i <= r.i[1]; i++) for (let j = r.j[0]; j <= r.j[1]; j++) if (free(IX(i, j, kt))) solid[IX(i, j, kt)] = 3;
      obstructions.push(boxOf(r.i[0], r.i[1], r.j[0], r.j[1], kt, kt));
    }
  }

  /* solid blocks: runs along i of equal marks */
  const blockLines: string[] = [];
  for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) {
    let i = 1;
    while (i <= nx) {
      const s = solid[IX(i, j, k)];
      if (!s) { i++; continue; }
      let e = i;
      while (e + 1 <= nx && solid[IX(e + 1, j, k)] === s) e++;
      // a block that starts at i = 1 or j = 1 or k = 1 is extended into the wall by the reader; harmless (wall is solid)
      blockLines.push(s === 1 ? 'Rack' : s === 2 ? 'Containment' : s === 4 ? 'Equipment' : 'Obstruction', `${i} ${j} ${k} ${e - i + 1} 1 1 0 0.000000`);
      i = e + 1;
    }
  }

  const walls = [
    'West Wall', `1 1 1 0 ${ny} ${nz} 0 0.000000`,
    'East Wall', `${nx + 1} 1 1 0 ${ny} ${nz} 0 0.000000`,
    'South Wall', `1 1 1 ${nx} 0 ${nz} 0 0.000000`,
    'North Wall', `1 ${ny + 1} 1 ${nx} 0 ${nz} 0 0.000000`,
    'Floor', `1 1 1 ${nx} ${ny} 0 0 0.000000`,
    'Ceiling', `1 1 ${nz + 1} ${nx} ${ny} 0 0 0.000000`,
  ];

  const sizes = (f: number[]) => f.slice(1).map((v, m) => f6(v - f[m])).join(' ');
  const nIn = inletLines.length / 2, nOut = outletLines.length / 2, nBlk = blockLines.length / 2, nWall = walls.length / 2;
  const big = (v: number) => Array(12).fill(f6(v)).join(' ');
  const cfd = [
    `${f6(Lx)} ${f6(Ly)} ${f6(Lz)}`, `${nx} ${ny} ${nz}`, sizes(fx), sizes(fy), sizes(fz),
    '0 0 0 0 0 0', String(nIn + nOut + nBlk + nWall),
    String(nIn), ...inletLines, String(nOut), ...outletLines, String(nBlk), ...blockLines, String(nWall), ...walls,
    '0', '100', '0.010000', '1',
    `0.000000 0.000000 0.000000 0.000000 ${f6(inp.tSup)} 0.000000 0.000000 0.000000 0.000000 0.000000 0.000000 0.000000`,
    big(-1e10), big(1e10), Array(11).fill(f6(1e10)).join(' '),
    '1.000000 0.700000 0.700000 0.700000 0.700000 0.700000 0.700000 0.700000 0.700000 0.700000 0.700000 0.700000',
    '1 1 1', '1 1 1', '0', '1', '1 1 1 1 1 1 1 1 1 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0', '0 1',
    `${f6(flow.rho)} 0.000015 0.025900 0.000000 0.000000 -9.810000 0.003400 ${f6(inp.tSup)} 1006.000000`,
    `0.000000 ${f6(G.dt)} ${G.maxSteps}`,
    '1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 0.710000 0.900000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.000000 1.300000',
  ].join('\n') + '\n';

  const tRef = inp.tSup + inp.dT / 2;
  const ffd = [
    'inpu.parameter_file_format SCI', 'inpu.parameter_file_name hall.cfd', 'inpu.block_file_name hall.dat',
    `geom.Lx ${f6(Lx)}`, `geom.Ly ${f6(Ly)}`, `geom.Lz ${f6(Lz)}`, `geom.imax ${nx}`, `geom.jmax ${ny}`, `geom.kmax ${nz}`,
    'geom.index 0', 'inpu.read_old_ffd_file 0', `geom.dx ${G.h}`, `geom.dy ${G.h}`, `geom.dz ${G.hz}`, 'geom.uniform 0',
    'outp.version RUN',
    'prob.nu 0.000015', `prob.rho ${f6(flow.rho)}`, 'prob.gravx 0', 'prob.gravy 0', 'prob.gravz -9.81',
    'prob.cond 0.0259', 'prob.Cp 1006.0', `prob.beta ${f6(1 / (273.15 + tRef))}`, 'prob.diff 0.00001',
    'prob.coeff_h 0.0004', 'prob.force 1.0', 'prob.source 1.0', 'prob.movie 0',
    `prob.tur_model ${inp.turbulence ?? 'CHEN'}`, 'prob.chen_a 0.03874', 'prob.Prt 0.9', `prob.Temp_Buoyancy ${f6(tRef)}`,
    `mytime.t_steady ${f6(G.dt * G.maxSteps)}`,
    'bc.nb_Xi 0', 'bc.C 0',
    'solv.solver GS', 'solv.check_residual 0', 'solv.advection_solver SEMI', 'solv.interpolation BILINEAR', 'solv.cosimulation 0',
    'sensor.nb_sensor 0',
    `init.T ${f6(inp.tSup)}`, 'init.u 0.0', 'init.v 0.0', 'init.w 0.0',
  ].join('\n') + '\n';

  // block file: all zeros (solids are given as blocks in hall.cfd)
  const zeroLine = Array(nx).fill('0').join(' ');
  const dat = Array(ny * nz).fill(zeroLine).join('\n') + '\n';

  const assumptions = [
    'Steady airflow found by running the transient Fast Fluid Dynamics solver until the rack inlet temperatures settle.',
    (inp.turbulence ?? 'CHEN') === 'CHEN' ? 'Turbulence: Chen zero-equation model (prob.tur_model CHEN).' : 'Turbulence: constant eddy viscosity (prob.tur_model CONSTANT), for comparison with the Chen model.',
    `Buoyancy on (Boussinesq), reference temperature T_supply + ΔT/2 = ${(inp.tSup + inp.dT / 2).toFixed(1)} °C, β = 1/T_ref.`,
    `Grid: ${mode} (${G.h} m horizontal, ${G.hz} m vertical target), non-uniform, aligned with racks, aisles and the fan wall.`,
    'Rack model after Han et al. (2021): the front face draws the rack airflow, the back face returns it at T_in + ΔT; racks are solid inside.',
    inp.rackKW && Object.keys(inp.rackKW).length ? `Rack loads set per rack (${Object.keys(inp.rackKW).length} rack(s) differ from ${inp.pRackKW} kW); the rack airflow follows each rack's air-cooled load at the same server ΔT.` : '',
    airF < 1 ? `Hybrid racks: ${(airF * 100).toFixed(0)} % of the rack load is air-cooled and released to the room; the other ${(100 - airF * 100).toFixed(0)} % goes to liquid cooling and is not modelled here.` : '',
    equip.length ? `Equipment heat sources (${equip.map((q) => `${q.name} ${q.kW} kW`).join(', ')}): fan-cooled blocks coupled like racks, air rise ${[...new Set(equip.map((q) => q.dT))].join(' / ')} K.` : '',
    'Temperature advection: conservative first-order upwind scheme on the solver face velocities (replaces the semi-Lagrangian step for temperature only, so the rack heat is conserved); velocities use the solver\'s semi-Lagrangian scheme.',
    sides === 2 ? `Fan walls on two opposite sides: ${inp.unitsRun} running and ${inp.unitsStandby} standby unit(s) per side at ${qEach.toFixed(2)} m³/s each, uniform velocity over each unit face; standby unit(s) off and treated as wall.`
      : `Fan wall: ${nRunning} running unit(s) at ${qEach.toFixed(2)} m³/s each, uniform velocity over each unit face; units that are off are treated as wall.`,
    inp.fanControl === 'demand' ? `Airflow control: match demand. Every unit that is not off runs; the rack airflow × ${(inp.margin ?? 1).toFixed(2)} is shared equally${Number.isFinite(qMax) ? `, each capped at ${qMax.toFixed(2)} m³/s` : ''}.` : '',
    inp.capKW ? `Cooling capacity ${inp.capKW.toFixed(0)} kW per unit: ${(nRunning * inp.capKW).toFixed(0)} kW running against a ${heatKW.toFixed(0)} kW load.` : '',
    inp.unitW ? `Fan wall unit size: ${inp.unitW} m wide, discharging from ${inp.fwBottom} to ${inp.fwTop} m above the floor (${(units.find(u => u.running)?.v ?? 0).toFixed(2)} m/s at the unit face); units side by side in the middle of the wall, the rest of the wall solid.` : 'Fan wall units share the supply opening width (project saved before unit sizes were added).',
    (inp.unitsOff ?? []).length ? `Units off (failed): ${units.filter(u => u.failed).map(u => u.name).join(', ')}; ${nRunning} unit(s) running.` : (inp.unitFail ?? 'none') === 'none' ? '' : `Unit failure scenario: ${units.find(u => u.failed)?.name} off${inp.unitFail === 'standby' && inp.unitsStandby > 0 ? `, standby unit ${units[inp.unitsRun]?.name ?? ''} started` : ', no standby unit started'}; ${nRunning} unit(s) running.`,
    inp.autoSize ? `Hall sized to the layout: ${(inp.fwClear ?? 3).toFixed(1)} m clear in front of ${sides === 2 ? 'each fan wall' : 'the fan wall'}, ${(inp.endClear ?? 1.2).toFixed(1)} m at the other row ends and sides (${Lx.toFixed(1)} × ${Ly.toFixed(1)} m).` : '',
    returnMode === 'hot-aisle ceiling' ? 'Return: through the ceiling above each contained hot aisle (to the return plenum or duct).'
      : `Return: ceiling grilles above each hot aisle, over the length of the rows (${inp.plenum ? 'to the return plenum' : 'ducted back to the fan wall'}); never next to the fan wall.`,
    gapMode ? `Rack gaps (pressure-driven, ${blanking}): open area ${(GAP_AREA[blanking] * 100).toFixed(1)} % of each rack face (opening area, not airflow), split over the bottom, middle and top third. The flow through each part follows the local cold-to-hot pressure difference (orifice, C_d ${GAP_CD}), cold to hot as bypass or hot to cold as recirculation into the server intake. Replaces the fixed internal recirculation share.${sealed && inp.containment === 'hot' && inp.endDoors ? ' The hot aisles are fully enclosed (sealed, end doors closed), so the rack faces and their gaps are the only path from the room to the returns: the gap flow is solved together with the pressure, and the room pressure follows from the supply surplus or shortfall through the gaps.' : ''}`
      : `Rack-internal recirculation (blanking panels, ${blanking}): ${Math.round(fBlank * 100)} % of the server airflow recirculates inside each rack, raising the server intake by ${(fBlank / (1 - fBlank) * inp.dT).toFixed(2)} K above the air in front of the rack. A fixed share, not driven by the local pressure difference; set independently of the containment leakage.`,
    inp.containment === 'none' ? 'No containment.' : sealed ? 'Containment sealed: no intentional leakage; panels, roof and doors are impermeable solid blocks, one cell thick, adiabatic.' : `Containment leakage (${inp.leakage}): ${Math.round(fLeak * 100)} % of the physical panel, roof and door area open (${leakage.aOpen.toFixed(2)} m² of ${leakage.aPhys.toFixed(1)} m²), as a pressure loss through porous panels one grid cell thick, K = ${leakage.kMin.toFixed(0)}${leakage.kMax - leakage.kMin > 0.5 ? `–${leakage.kMax.toFixed(0)}` : ''} on the panel face velocity (openings with Cd ${LEAK_CD}). The open area is kept the same on every grid.`,
    inp.containment === 'cold' ? (alongX ? (sides === 2 ? 'Cold-aisle containment: both aisle ends face a fan wall and stay open as supply inlets.' : 'Cold-aisle containment: the aisle end facing the fan wall stays open as the supply inlet.') : 'Cold-aisle containment in the parallel layout: the aisle ends stay open as the supply inlets.') : '',
    `Air density ${flow.rho.toFixed(3)} kg/m³: moist air at ${(inp.tRho ?? inp.tSup).toFixed(1)} °C, ${(inp.rh ?? 50).toFixed(0)} % RH and ${inp.altitude.toFixed(0)} m site elevation (standard atmosphere).`,
    'Walls, floor and ceiling adiabatic; no heat gains other than the racks.',
    obstructions.length ? `Obstructions: ${colBoxes.length ? `${colBoxes.length} column(s) 0.6 × 0.6 m` : ''}${colBoxes.length && inp.trays ? ' and ' : ''}${inp.trays ? 'a cable tray 0.6 m wide over each row, one grid cell thick' : ''} as solid blocks.` : '',
    'Return plenum or duct above the ceiling is outside the model: returns are fixed-pressure openings in the ceiling, so plenum depth does not enter the result.',
  ].filter(Boolean);

  return {
    input: inp, mode, flow, warnings, qEach, equip, heatKW, Lx, Ly, Lz, nx, ny, nz, cells: nx * ny * nz, fx, fy, fz,
    dt: G.dt, maxSteps: G.maxSteps, units, racks, ports, containment, leaks, leakage, leakPanels, resist, aisleCells, obstructions, returnMode, blankLeak: fBlank,
    ...(gapMode ? { gap: { share: GAP_AREA[blanking], cd: GAP_CD, dp0: GAP_DP0, level: blanking } } : {}), qWant: want, capped: want > qMax + 1e-9, sealed,
    reach: lay.reach, sides, running: nRunning, standby: nStandby,
    files: { 'input.ffd': ffd, 'hall.cfd': cfd, 'hall.dat': dat },
    assumptions,
  };
}

/** Cell count for a grid mode without building the files (for the run button). */
export function cellCount(inp: HallInput, mode: GridMode): number {
  try { return buildModel(inp, mode).cells; } catch { return 0; }
}
