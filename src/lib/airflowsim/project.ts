// Project file, version 2 (2026-12-20): the whole project in one file - project information, every scenario with
// its own inputs, mesh and analysis settings (analysis level, grid), assessment margins (Level 2, engineering.ts),
// the results with their calculation settings and the solver and model versions they were computed with, and the
// export history. Results are saved as a compact summary; the full result fields are optional (they make the file
// large: about 0.5 MB per Quick run, 2 MB per Standard run). Version 1 files (one scenario's inputs) still open.
//
// Result status on opening:
//   current      the scenario's inputs, the solver build and the model are the same as when the result was computed
//   outdated     the inputs changed afterwards, or the result comes from another solver build or model version;
//                its summary is kept for reference, it is not shown as a result of the current inputs
//   unavailable  no result saved for the scenario (not run, or the saved entry could not be read)
// A current result saved without fields keeps its summary; the fields (maps, views) need a new run.
import { DEFAULT_INPUT, type GridMode, type HallInput } from './ffdmodel';
import type { RunResult } from './ffdrunner';
import { SCEN_TYPES, type Scenario, type ScenarioType } from './scenarios';
import { sanitizeInput } from './exports';

export const PROJECT_APP = 'oenergylab-airflow-simulation';
export const PROJECT_VERSION = 2;

/** Solver build and model version a result was computed with (SHA-256, hex; null when not known). */
export interface BuildInfo { solver: string | null; model: string | null }

/** Key figures of a result: enough to report and compare it without the fields. */
export interface ResultSummary {
  verdict: string; maxServer: number; maxInlet: number; worstRack: string | null; minInlet: number;
  rciHi: number; rciLo: number; rti: number; recircWorst: number; recircAvg: number; bypass: number;
  minDP: number | null; lowDP: number; tRet: number; heatKW: number; airflowRatio: number;
  heatBalance: number; imbalance: number; observations: string[];
}

/** How the result was calculated. */
export interface CalcSettings {
  grid: GridMode; cellSize: number | null; cells: number | null; dims: [number, number, number];
  steps: number; time: number; converged: boolean; stopped: boolean; wall_s: number | null;
}

export interface SavedResult {
  scenario: number;
  /** Inputs the result was computed with (may differ from the scenario's current inputs: then outdated). */
  input: HallInput;
  /** When it was computed, ISO time (null for results from before version 2). */
  at: string | null;
  /** Precomputed worked example (marked so in the reports). */
  example?: { generated?: string; build?: string };
  summary: ResultSummary;
  calc: CalcSettings;
  build: BuildInfo;
  /** Full result (fields and convergence history); absent when saved without fields. */
  fields?: EncodedRun;
}

export interface ExportRecord {
  at: string; kind: string; file: string; scenario: number | null; scenarioName: string;
  grid: GridMode | null;
  /** Short hash of the scenario inputs at export time (tells whether an export still matches the inputs). */
  inputKey: string;
  /** OpenFOAM: the export consistency check totals. */
  check?: { ok: boolean; racks: number; itKW: number; equipKW: number; supply_m3s: number };
}

export interface ProjectInfo { project: string; docNo: string; rev: string; by: string; date: string; history: Array<{ rev: string; date: string; desc: string; by: string }>; [k: string]: unknown }

export interface ProjectSettings {
  units: 'SI' | 'IP'; inputLevel: string; grid: GridMode; allowFine: boolean; flowBasis: string;
  active: number; compare: number[];
  view?: { view: string; field: string; zCut: number };
  /** Analysis level open when saved (1 screening, 2 engineering assessment, 3 OpenFOAM Handover). Missing: 1. */
  level?: 1 | 2 | 3;
  /** The engineer chose the grid (a level change then keeps it). Missing (files before levels): true, the saved grid is kept. */
  gridChosen?: boolean;
}

export interface ProjectV2 {
  app: typeof PROJECT_APP; version: 2; saved: string;
  generator: { solver: string | null; fields: boolean };
  info: ProjectInfo;
  settings: ProjectSettings;
  /** Assessment settings. `margins`: engineering assessment margins (engineering.ts Margins; null = defaults). Numbers are kept
   *  as found; the assessment ignores any value outside its range (marginsOf). */
  analysis: { margins: Record<string, number> | null; [k: string]: unknown };
  scenarios: Scenario[];
  results: SavedResult[];
  exports: ExportRecord[];
}

/* ---------- full result fields: float64 arrays as base64 (exact values) ---------- */
const ARR = ['T', 'U', 'V', 'W', 'P', 'x', 'y', 'z', 'flags'] as const;
export interface EncodedRun { arrays: Record<(typeof ARR)[number], string>; rest: Omit<RunResult, (typeof ARR)[number]> }

function b64(a: Float64Array): string {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}
function unb64(s: string): Float64Array {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  if (u.length % 8) throw new Error('field length');
  return new Float64Array(u.buffer);
}
export function encodeRun(r: RunResult): EncodedRun {
  const { T, U, V, W, P, x, y, z, flags, ...rest } = r;
  const arrays = { T, U, V, W, P, x, y, z, flags };
  return { arrays: Object.fromEntries(ARR.map((k) => [k, b64(arrays[k])])) as EncodedRun['arrays'], rest: JSON.parse(JSON.stringify(rest)) };
}
/** Decode and check the sizes against the grid dimensions; throws on a damaged entry. */
export function decodeRun(e: EncodedRun): RunResult {
  const a = Object.fromEntries(ARR.map((k) => [k, unb64(e.arrays[k])])) as Record<(typeof ARR)[number], Float64Array>;
  const n = a.T.length;
  if (!n || (['U', 'V', 'W', 'P', 'flags'] as const).some((k) => a[k].length !== n)) throw new Error('result fields of different sizes');
  if (!Array.isArray(e.rest?.dims) || !Array.isArray(e.rest?.rackTin)) throw new Error('result header incomplete');
  return { ...(e.rest as RunResult), ...a };
}

/* ---------- writing ---------- */
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A result as the application holds it (run record). */
export interface RunRecord {
  inp: HallInput; mode: GridMode; result: RunResult; wall?: number; at?: string | null;
  example?: { generated?: string; build?: string };
  sum: any; model: any; build?: BuildInfo;
}

export function summaryOf(r: RunRecord): ResultSummary {
  const s = r.sum, m = r.model, res = s.res;
  const dP = (s.dP ?? []).filter((x: number) => Number.isFinite(x));
  const tins = (s.racks ?? []).map((x: { tIn: number }) => x.tIn);
  return {
    verdict: String(res.verdict ?? ''), maxServer: s.servers?.length ? Math.max(...s.servers.map((x: { tIn: number }) => x.tIn)) : res.maxInlet,
    maxInlet: res.maxInlet, worstRack: res.worst?.id ?? null, minInlet: tins.length ? Math.min(...tins) : NaN,
    rciHi: res.rciHi, rciLo: res.rciLo, rti: res.rti, recircWorst: res.recircWorst, recircAvg: res.recircAvg, bypass: res.bypass,
    minDP: dP.length ? Math.min(...dP) : null, lowDP: (s.lowDP ?? []).length, tRet: s.tRet, heatKW: m.heatKW, airflowRatio: m.flow?.ar,
    heatBalance: s.heat, imbalance: s.imbalance, observations: (s.hints ?? []).map((h: { text: string }) => h.text),
  };
}
export function calcOf(r: RunRecord, grid: { h: number } | undefined): CalcSettings {
  const x = r.result;
  return { grid: r.mode, cellSize: grid?.h ?? null, cells: r.model?.cells ?? null, dims: x.dims, steps: x.steps, time: x.time, converged: !!x.converged, stopped: !!x.stopped, wall_s: num(r.wall) != null ? +(r.wall! / 1000).toFixed(1) : null };
}


export interface WriteState {
  info: ProjectInfo; settings: ProjectSettings; analysis?: ProjectV2['analysis'];
  scenarios: Scenario[];
  /** Per scenario: its result for the current inputs, an earlier (outdated) run, or a summary kept from a file. */
  results: Array<{ scenario: number; rec?: RunRecord; saved?: SavedResult; current: boolean }>;
  exports: ExportRecord[];
  solver: string | null;
  grids: Record<GridMode, { h: number }>;
}

/** Project file text. With fields: the full fields of the current results only; outdated results are summaries. */
export function writeProject(st: WriteState, opts: { fields: boolean }): string {
  const results: SavedResult[] = [];
  for (const e of st.results) {
    if (e.saved) { const { fields: _f, ...s } = e.saved; results.push(s); continue; }
    const r = e.rec; if (!r) continue;
    const withFields = opts.fields && e.current;
    results.push({
      scenario: e.scenario, input: r.inp, at: r.at ?? null, ...(r.example ? { example: r.example } : {}),
      summary: summaryOf(r), calc: calcOf(r, st.grids[r.mode]), build: r.build ?? { solver: st.solver, model: null },
      ...(withFields ? { fields: encodeRun(r.result) } : {}),
    });
  }
  const p: ProjectV2 = {
    app: PROJECT_APP, version: 2, saved: new Date().toISOString(), generator: { solver: st.solver, fields: opts.fields },
    info: st.info, settings: st.settings, analysis: st.analysis ?? { margins: null },
    scenarios: st.scenarios.map(({ id, name, type, inp, baseId, rack, search, worst }) => ({ id, name, type, inp, ...(baseId != null ? { baseId } : {}), ...(rack ? { rack } : {}), ...(search ? { search } : {}), ...(worst ? { worst } : {}) })),
    results, exports: st.exports,
  };
  // with fields the file is written compactly; a summary file is indented for reading
  return JSON.stringify(p, null, opts.fields ? undefined : 2);
}

/* ---------- reading ---------- */
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const TYPES = new Set(SCEN_TYPES.map(([k]) => k));
const GRIDS: GridMode[] = ['quick', 'standard', 'fine'];

export type OpenedProject = { version: 1; input: HallInput; mode: GridMode } | { version: 2; project: ProjectV2; dropped: string[] };

/** Read a project file of either version. Unknown or damaged parts are dropped and listed, never guessed. */
/** Most scenarios in one project. */
export const MAX_SCENARIOS = 200;
export function readProjectFile(text: string): OpenedProject {
  let o: any;
  try { o = JSON.parse(text); } catch { throw new Error('Not a JSON file.'); }
  if (!o || o.app !== PROJECT_APP) throw new Error('Not a Data Hall Airflow Simulation project file.');
  if (o.version == null || o.version === 1) {
    if (typeof o.input !== 'object') throw new Error('Not a Data Hall Airflow Simulation project file.');
    const mode: GridMode = GRIDS.includes(o.mode) ? o.mode : 'quick';
    return { version: 1, input: sanitizeInput(o.input), mode };
  }
  if (o.version !== 2) throw new Error(`This project file was saved by a newer version of the tool (file version ${o.version}).`);
  const dropped: string[] = [];
  if (!Array.isArray(o.scenarios) || !o.scenarios.length) throw new Error('The project file has no scenarios.');
  // list sizes this tool never writes (a damaged or foreign file): refused before anything is drawn from them
  for (const [list, max, what] of [[o.scenarios, MAX_SCENARIOS, 'scenarios'], [o.info?.history, 200, 'revision history entries'], [o.exports, 1000, 'export history entries'], [o.results, MAX_SCENARIOS * 3, 'results']] as const)
    if (Array.isArray(list) && list.length > max) throw new Error(`The project file has ${list.length.toLocaleString('en-US')} ${what}; the tool opens up to ${max}. The file is damaged or was not written by this tool.`);
  const ids = new Set<number>();
  const scenarios: Scenario[] = [];
  for (const s of o.scenarios) {
    if (!s || !Number.isInteger(s.id) || ids.has(s.id) || typeof s.inp !== 'object') { dropped.push(`scenario ${str(s?.name, 40) || '?'} (damaged entry)`); continue; }
    ids.add(s.id);
    const type: ScenarioType = TYPES.has(s.type) ? s.type : 'normal';
    scenarios.push({ id: s.id, name: str(s.name, 60) || `Scenario ${s.id}`, type, inp: sanitizeInput(s.inp),
      ...(Number.isInteger(s.baseId) ? { baseId: s.baseId } : {}), ...(typeof s.rack === 'string' ? { rack: s.rack } : {}),
      ...(s.search && typeof s.search === 'object' ? { search: s.search } : {}), ...(Array.isArray(s.worst) ? { worst: s.worst } : {}) });
  }
  if (!scenarios.length) throw new Error('The project file has no readable scenarios.');
  const st = o.settings ?? {};
  const active = ids.has(st.active) ? st.active : scenarios[0].id;
  const settings: ProjectSettings = {
    units: st.units === 'IP' ? 'IP' : 'SI', inputLevel: ['quick', 'detailed', 'advanced'].includes(st.inputLevel) ? st.inputLevel : 'quick',
    grid: GRIDS.includes(st.grid) ? st.grid : 'quick', allowFine: !!st.allowFine, flowBasis: st.flowBasis === 'kw' ? 'kw' : 'dT',
    active, compare: Array.isArray(st.compare) ? st.compare.filter((x: unknown) => ids.has(x as number)).slice(-3) : [],
    ...(st.view && typeof st.view === 'object' ? { view: { view: str(st.view.view, 20) || 'plan', field: str(st.view.field, 10) || 'T', zCut: num(st.view.zCut) ?? 1.2 } } : {}),
    level: st.level === 2 || st.level === 3 ? st.level : 1, gridChosen: typeof st.gridChosen === 'boolean' ? st.gridChosen : true,
  };
  const inf = o.info ?? {};
  const info: ProjectInfo = { ...Object.fromEntries(Object.entries(inf).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, str(v, 400)])),
    project: str(inf.project), docNo: str(inf.docNo), rev: str(inf.rev, 20) || 'A', by: str(inf.by), date: str(inf.date, 20),
    history: Array.isArray(inf.history) ? inf.history.map((h: any) => ({ rev: str(h?.rev, 20), date: str(h?.date, 20), desc: str(h?.desc, 400), by: str(h?.by) })) : [] };
  const results: SavedResult[] = [];
  for (const r of Array.isArray(o.results) ? o.results : []) {
    if (!r || !ids.has(r.scenario) || typeof r.input !== 'object' || typeof r.summary !== 'object' || typeof r.calc !== 'object') { dropped.push('a result entry (damaged or for a missing scenario)'); continue; }
    const c = r.calc;
    results.push({ scenario: r.scenario, input: sanitizeInput(r.input), at: typeof r.at === 'string' ? r.at : null, ...(r.example && typeof r.example === 'object' ? { example: r.example } : {}),
      summary: r.summary, calc: { ...c, grid: GRIDS.includes(c.grid) ? c.grid : 'quick' },
      build: { solver: typeof r.build?.solver === 'string' ? r.build.solver : null, model: typeof r.build?.model === 'string' ? r.build.model : null },
      ...(r.fields && typeof r.fields === 'object' && r.fields.arrays && r.fields.rest ? { fields: r.fields } : {}) });
  }
  const exports: ExportRecord[] = (Array.isArray(o.exports) ? o.exports : []).filter((e: any) => e && typeof e.kind === 'string' && typeof e.at === 'string')
    .map((e: any) => ({ at: str(e.at, 40), kind: str(e.kind, 30), file: str(e.file), scenario: Number.isInteger(e.scenario) ? e.scenario : null, scenarioName: str(e.scenarioName, 60), grid: GRIDS.includes(e.grid) ? e.grid : null, inputKey: str(e.inputKey, 40),
      ...(e.check && typeof e.check === 'object' ? { check: { ok: !!e.check.ok, racks: num(e.check.racks) ?? 0, itKW: num(e.check.itKW) ?? 0, equipKW: num(e.check.equipKW) ?? 0, supply_m3s: num(e.check.supply_m3s) ?? 0 } } : {}) }));
  const an = o.analysis && typeof o.analysis === 'object' ? o.analysis : {};
  const margins = an.margins && typeof an.margins === 'object' ? Object.fromEntries(Object.entries(an.margins).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number> : null;
  return { version: 2, dropped, project: { app: PROJECT_APP, version: 2, saved: str(o.saved, 40), generator: { solver: typeof o.generator?.solver === 'string' ? o.generator.solver : null, fields: !!o.generator?.fields },
    info, settings, analysis: { ...an, margins }, scenarios, results, exports } };
}

/* ---------- status ---------- */
export type ResultState = 'current' | 'outdated' | 'unavailable';
export interface ResultStatus { state: ResultState; reason: string; fields: boolean }

/** Status of a saved result against the scenario's current inputs and the running solver build and model. */
export function resultStatus(r: SavedResult | undefined, scenarioInput: HallInput, now: { solver: string | null; model: string | null }): ResultStatus {
  if (!r) return { state: 'unavailable', reason: 'No result saved for this scenario.', fields: false };
  const fields = !!r.fields;
  // Current only when the inputs match and both identifiers are known on both sides and equal; anything unknown is outdated.
  if (JSON.stringify(r.input) !== JSON.stringify(scenarioInput)) return { state: 'outdated', reason: 'The inputs changed after this result was computed.', fields };
  if (!r.build?.solver || !r.build?.model) return { state: 'outdated', reason: 'Solver build or model version not recorded with this result.', fields };
  if (!now?.solver) return { state: 'outdated', reason: 'The current solver build could not be established, so the result cannot be confirmed as current.', fields };
  if (!now?.model) return { state: 'outdated', reason: 'The current model version could not be established for these inputs, so the result cannot be confirmed as current.', fields };
  if (r.build.solver !== now.solver) return { state: 'outdated', reason: 'Computed with another solver build.', fields };
  if (r.build.model !== now.model) return { state: 'outdated', reason: 'Computed with another model version.', fields };
  return { state: 'current', reason: fields ? 'Same inputs, solver build and model.' : 'Same inputs, solver build and model; saved without fields, run again to view the maps.', fields };
}

/** Everything material a saved project holds, as one comparable string: project information, scenarios (names, types,
 *  inputs, failure helper and density search), calculation settings, assessment settings and export history.
 *  Results are left out (they follow from the inputs and carry their own status); so are the view, the active
 *  scenario and the comparison selection. Used to detect unsaved changes. */
export function projectSignature(s: { info: ProjectInfo; scenarios: any[]; settings: { units: any; inputLevel: any; grid: any; allowFine: any; flowBasis: any }; analysis: any; exports: ExportRecord[] }): string {
  const sc = s.scenarios.map(({ rec: _r, saved: _v, ...x }) => x);
  const { units, inputLevel, grid, allowFine, flowBasis } = s.settings;
  return JSON.stringify({ info: s.info, scenarios: sc, settings: { units, inputLevel, grid, allowFine: !!allowFine, flowBasis }, analysis: s.analysis ?? { margins: null }, exports: s.exports });
}

/** Short, stable hash of a scenario's inputs and grid (FNV-1a, hex): marks whether an export still matches. */
export function inputKey(inp: HallInput, mode: GridMode): string {
  const s = JSON.stringify(inp) + '|' + mode;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Default project information, as a new project starts. */
export const emptyInfo = (): ProjectInfo => ({ project: '', docNo: '', rev: 'A', by: '', date: new Date().toISOString().slice(0, 10), history: [] });
export { DEFAULT_INPUT };
