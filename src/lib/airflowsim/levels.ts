// Analysis levels (2026-12-20): one workflow, the engineer decides how far to go. Any level opens directly; changing
// level never runs the solver, never changes an input and never replaces a grid the engineer has chosen.
//   1  Preliminary screening     quickly identify major cooling and airflow risks
//   2  Engineering assessment    the seven-item assessment (engineering.ts) on the production solver
//   3  OpenFOAM Handover         prepare the model for external detailed CFD (export readiness and history only)
// Pure functions: grid recommendation, the analysis record of a scenario, export history matching and readiness.
import type { FfdModel, GridMode, HallInput } from './ffdmodel';
import { foamExportRestriction, openFoamCase } from './openfoam';
import { inputKey, type ExportRecord } from './project';
import { limitsOf } from './metrics';
import { numericalAssessment } from './assessment';

export type Level = 1 | 2 | 3;
export const LEVELS: Level[] = [1, 2, 3];
export const LEVEL_NAME: Record<Level, string> = { 1: 'Preliminary screening', 2: 'Engineering assessment', 3: 'OpenFOAM Handover' };
export const LEVEL_SHORT: Record<Level, string> = { 1: 'Screening', 2: 'Assessment', 3: 'Handover' };
export const isLevel = (v: unknown): v is Level => v === 1 || v === 2 || v === 3;

/** Recommended grid per level. Level 3 exports the browser model's own grid, so it carries the Level 2 recommendation. */
export const RECOMMENDED_GRID: Record<Level, GridMode> = { 1: 'quick', 2: 'standard', 3: 'standard' };
const RANK: Record<GridMode, number> = { quick: 0, standard: 1, fine: 2 };
/** The grid is coarser than recommended for this level. */
export const belowRecommendation = (level: Level, grid: GridMode) => RANK[grid] < RANK[RECOMMENDED_GRID[level]];
/** Grid after a change of level: the recommendation only while the engineer has not chosen a grid (initial default);
 *  an existing selection is never replaced. */
export const gridForLevel = (level: Level, grid: GridMode, chosen: boolean): GridMode => (chosen ? grid : RECOMMENDED_GRID[level]);

/** Runs of these inputs, newest first (runs is newest first already; the order is kept). */
export function runsOf<R extends { inp: HallInput; mode: GridMode }>(runs: R[], inp: HallInput): R[] {
  const k = JSON.stringify(inp);
  return runs.filter((r) => JSON.stringify(r.inp) === k);
}
/** Run shown for a level: Level 1 the newest run of these inputs on any grid; Levels 2 and 3 the newest run on the
 *  recommended grid or finer, else the newest run (then marked below the recommendation). */
export function runForLevel<R extends { inp: HallInput; mode: GridMode }>(runs: R[], inp: HallInput, level: Level): { run: R | null; below: boolean } {
  const own = runsOf(runs, inp);
  if (!own.length) return { run: null, below: false };
  if (level === 1) return { run: own[0], below: false };
  const ok = own.find((r) => !belowRecommendation(level, r.mode));
  return ok ? { run: ok, below: false } : { run: own[0], below: true };
}

/** OpenFOAM exports of one scenario, newest first, each marked whether it still matches the scenario's inputs. */
export function foamExports(log: ExportRecord[], scenario: number, inp: HallInput): Array<ExportRecord & { matches: boolean }> {
  return log.filter((e) => e.kind === 'openfoam' && e.scenario === scenario).map((e) => ({ ...e, matches: e.inputKey === inputKey(inp, e.grid) })).reverse();
}

export type Readiness = { state: 'ready' | 'note' | 'blocked' | 'invalid'; text: string };
/** Export readiness of a model: the existing restriction and the automatic consistency check of the exporter (the
 *  case is generated and checked, not written). Input errors come first. */
export function readiness(model: FfdModel | null, problems: string[]): Readiness {
  if (problems.length || !model) return { state: 'invalid', text: `${problems.length || 1} input error${problems.length > 1 ? 's' : ''}` };
  const why = foamExportRestriction(model);
  if (why) return { state: 'blocked', text: 'Not supported: fully enclosed hot aisles' };
  try { openFoamCase(model); } catch { return { state: 'blocked', text: 'Consistency check fails' }; }
  if (model.gap) return { state: 'note', text: 'Ready with note: rack-gap flow not represented' };
  return { state: 'ready', text: 'Ready · check passes' };
}

/** Level 1 screening statuses of one run: the three checks the Preliminary screening panel shows, and the overall
 *  status (the worst of them). Same rules as the panel, which reads them from here, so the record cannot disagree. */
export type ScreenCls = 'ok' | 'warn' | 'bad' | 'na';
export type ScreenItem = { s: string; c: ScreenCls };
export type Screening = { thermal: ScreenItem; pressure: ScreenItem; numerical: ScreenItem; overall: ScreenItem };
const SCREEN_TOL = 0.02;
const SEV: Record<ScreenCls, number> = { na: -1, ok: 0, warn: 1, bad: 2 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function screening(rec: { inp: HallInput; model: any; result: any; sum: any }): Screening {
  const { inp, model, result, sum } = rec, c = limitsOf(inp);
  const S: { tIn: number }[] = sum.servers ?? [], K: { tIn: number }[] = sum.racks;
  const thermal: ScreenItem = S.some((x) => x.tIn > c.allMax) || K.some((k) => k.tIn > c.allMax) ? { s: 'FAIL', c: 'bad' }
    : model.flow.ar < 1 && model.standby === 0 ? { s: 'FAIL', c: 'bad' }
      : S.some((x) => x.tIn > c.recMax) || K.some((k) => k.tIn > c.recMax) ? { s: 'ABOVE REC.', c: 'warn' } : { s: 'PASS', c: 'ok' };
  const na = numericalAssessment(model, result), cont = inp.containment !== 'none';
  const pressure: ScreenItem = !cont ? { s: 'N/A', c: 'na' } : (sum.lowDP?.length ?? 0) > 0 || !na.pressureOk ? { s: 'CHECK', c: 'warn' } : { s: 'PASS', c: 'ok' };
  const hl = result.history?.[result.history.length - 1];
  const balOk = !!hl && Math.abs(hl.heat - 1) <= SCREEN_TOL && hl.imbalance <= SCREEN_TOL;
  const numerical: ScreenItem = na.converged && balOk ? { s: 'PASS', c: 'ok' } : { s: 'CHECK', c: 'warn' };
  const worst = [thermal, pressure, numerical].reduce((a, x) => (SEV[x.c] > SEV[a.c] ? x : a), { s: '', c: 'na' as ScreenCls });
  const overall: ScreenItem = worst.c === 'bad' ? { s: 'FAIL', c: 'bad' } : worst.c === 'warn' ? { s: 'CHECK', c: 'warn' } : { s: 'PASS', c: 'ok' };
  return { thermal, pressure, numerical, overall };
}
/** Short text of the three screening checks, for the analysis record. */
export const screeningText = (x: Screening) => `Thermal ${x.thermal.s} · Pressure ${x.pressure.s} · Numerical ${x.numerical.s}`;
