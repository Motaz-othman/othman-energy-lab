// Numerical assessment of a run, shared by the results sheet, the report and the Excel export: convergence by
// group (thermal, pressure, momentum, conservation) and whether the grid resolves the aisles well enough for the
// rack pressure difference. A run passes numerically only when every group has met its criterion.
import type { RunResult, ConvergenceGroup } from './ffdrunner';

/** Fewest grid cells across an aisle for the rack pressure difference to be read as more than a trend. The
 *  front and back sampling cells of the rack Δp lie in the first cell of each aisle; with fewer cells the aisle
 *  flow, and with it the Δp, changes strongly with the grid (see docs/airflow-simulation-validation.md). */
export const MIN_AISLE_CELLS = 4;

export type GroupKey = 'thermal' | 'pressure' | 'momentum' | 'conservation';
export const GROUP_LABEL: Record<GroupKey, string> = { thermal: 'Thermal', pressure: 'Pressure', momentum: 'Momentum', conservation: 'Conservation' };

export interface NumericalAssessment {
  /** Convergence by group; ok null = not monitored (run from a version before 2026-12-18). */
  groups: Array<{ key: GroupKey; label: string; ok: boolean | null; items: ConvergenceGroup['items'] }>;
  /** Every group met its criterion. */
  converged: boolean;
  /** Run made before the separate monitors existed: only the rack inlet change and the global balances were checked. */
  legacy: boolean;
  /** Fewest cells across a cold / hot aisle, and whether both reach MIN_AISLE_CELLS. */
  aisleCells: { cold: number; hot: number } | null;
  resolved: boolean;
  /** Rack Δp may be read as a result: pressure group converged and the aisles resolved. */
  pressureOk: boolean;
  /** Groups not met, by label. */
  failed: string[];
}

export function numericalAssessment(m: { aisleCells?: { cold: number; hot: number } }, r: Pick<RunResult, 'converged' | 'assessment'>): NumericalAssessment {
  const a = r.assessment;
  const keys: GroupKey[] = ['thermal', 'pressure', 'momentum', 'conservation'];
  const groups = keys.map((key) => ({ key, label: GROUP_LABEL[key], ok: a ? (a[key].items.length ? a[key].ok : null) : null, items: a ? a[key].items : [] }));
  const legacy = !a;
  const converged = !legacy && r.converged && groups.every((g) => g.ok !== false);
  const ac = m.aisleCells ?? null;
  const fin = (v: number) => Number.isFinite(v);
  const resolved = !ac || ((!fin(ac.cold) || ac.cold >= MIN_AISLE_CELLS) && (!fin(ac.hot) || ac.hot >= MIN_AISLE_CELLS));
  const pg = groups.find((g) => g.key === 'pressure')!;
  return { groups, converged, legacy, aisleCells: ac, resolved, pressureOk: !legacy && pg.ok !== false && resolved, failed: groups.filter((g) => g.ok === false).map((g) => g.label) };
}

/** Fewest cells across an aisle, as text (for reports). */
export const aisleText = (n: NumericalAssessment) => {
  const ac = n.aisleCells;
  if (!ac) return 'not available';
  const p = (v: number) => (Number.isFinite(v) ? String(v) : '–');
  return `cold aisle ${p(ac.cold)}, hot aisle ${p(ac.hot)} cells (minimum ${MIN_AISLE_CELLS} for the rack pressure)`;
};
