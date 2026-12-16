// Scenario manager for the Data Hall Airflow Simulation: scenario types, the unit-failure worst-case candidates,
// the KPIs compared side by side and the maximum rack density search (bisection on one rack's load).
import { rackId, type HallInput } from './ffdmodel';
import type { Limits } from './metrics';

export type ScenarioType = 'normal' | 'failure' | 'load' | 'density' | 'mitigation';
export const SCEN_TYPES: Array<[ScenarioType, string]> = [
  ['normal', 'Normal operation'],
  ['failure', 'Unit failure'],
  ['load', 'Custom rack loads'],
  ['density', 'Max rack density search'],
  ['mitigation', 'Base vs mitigation'],
];

export interface SearchStep { kW: number; tMax: number; pass: boolean }
export interface SearchResult {
  rack: string; limit: number;
  /** Highest load found that passes, kW (null when even the lowest load tried fails). */
  kW: number | null;
  runs: number; history: SearchStep[];
  status: 'ok' | 'cap' | 'fails-low';
}

export interface Scenario {
  id: number; name: string; type: ScenarioType; inp: HallInput;
  /** Base scenario of a mitigation case. */
  baseId?: number;
  /** Rack searched and the result of the last search (density type). */
  rack?: string; search?: SearchResult;
  /** Units tried by the worst-case helper and the inlet found for each (failure type). */
  worst?: Array<{ unit: number; name: string; tMax: number }>;
}

/** Units per side in the model (running + standby). */
const perSide = (inp: HallInput) => inp.unitsRun + inp.unitsStandby;

/** Inputs for a new scenario of a type, starting from another scenario's inputs.
 *  Normal: every unit that is not off runs, sharing the airflow (reduced speed).
 *  Failure: as normal, with one unit off (the middle unit of the first fan wall unless units are already off);
 *  the other units take up the airflow up to their maximum. */
export function scenarioInput(type: ScenarioType, from: HallInput): HallInput {
  if (type === 'normal') return { ...from, fanControl: 'demand', unitsOff: [], unitFail: 'none' };
  if (type === 'failure') return { ...from, fanControl: 'demand', unitFail: 'none', unitsOff: from.unitsOff?.length ? from.unitsOff : [Math.floor((perSide(from) - 1) / 2)] };
  return { ...from };
}

/** Units the worst-case helper tries: both end units and the middle unit of the first fan wall. */
export function failureCandidates(inp: HallInput): number[] {
  const n = perSide(inp);
  return [...new Set([0, Math.floor((n - 1) / 2), n - 1])];
}

/** Rack ids of a hall, row by row. */
export function rackIds(inp: Pick<HallInput, 'rows' | 'racksPerRow'>): string[] {
  const out: string[] = [];
  for (let r = 0; r < inp.rows; r++) for (let p = 0; p < inp.racksPerRow; p++) out.push(rackId(r, p));
  return out;
}

/** Limit used by the density search: the pass limit of the criterion (recommended maximum, or the custom maximum). */
export const passLimit = (lim: Limits) => lim.recMax;

/**
 * Maximum load of one rack for which the hottest server inlet stays at or below the limit. Bisection on the rack load:
 * the current load first, then doubling until a load fails (or the cap), then halving the bracket to the tolerance.
 * run(inputs) returns the hottest server inlet of a full simulation, °C.
 */
export async function densitySearch(o: {
  inp: HallInput; rack: string; limit: number; run: (inp: HallInput) => Promise<number>;
  tol?: number; cap?: number; maxRuns?: number;
}): Promise<SearchResult> {
  const tol = o.tol ?? 1, cap = o.cap ?? 300, maxRuns = o.maxRuns ?? 14;
  const history: SearchStep[] = [];
  const at = (kW: number): HallInput => ({ ...o.inp, rackKW: { ...(o.inp.rackKW ?? {}), [o.rack]: +kW.toFixed(2) } });
  const test = async (kW: number) => { const tMax = await o.run(at(kW)); const pass = tMax <= o.limit; history.push({ kW, tMax, pass }); return pass; };
  const done = (kW: number | null, status: SearchResult['status']): SearchResult => ({ rack: o.rack, limit: o.limit, kW, runs: history.length, history, status });

  const k0 = o.inp.rackKW?.[o.rack] ?? o.inp.pRackKW;
  let lo: number, hi: number;
  if (await test(k0)) {
    lo = k0; hi = Math.min(cap, Math.max(k0 + 5, 2 * k0));
    while (history.length < maxRuns) {
      if (!(await test(hi))) break;
      lo = hi;
      if (hi >= cap) return done(cap, 'cap');
      hi = Math.min(cap, 2 * hi);
    }
  } else {
    hi = k0; lo = 0;
    if (!(await test(Math.min(k0 / 4, 1)))) return done(null, 'fails-low');
    lo = Math.min(k0 / 4, 1);
  }
  while (hi - lo > tol && history.length < maxRuns) {
    const mid = (lo + hi) / 2;
    if (await test(mid)) lo = mid; else hi = mid;
  }
  return done(lo, 'ok');
}

/** Key figures of a run, for the side-by-side comparison and the mitigation changes. */
export interface Kpis { maxInlet: number; maxServer: number; rciHi: number; rti: number; ar: number; heatKW: number; running: number; qEach: number; tRet: number; minDP: number }
export function kpis(rec: { sum: any; model: any }): Kpis {
  const s = rec.sum, m = rec.model;
  return {
    maxInlet: s.res.maxInlet,
    maxServer: s.servers?.length ? Math.max(...s.servers.map((x: { tIn: number }) => x.tIn)) : s.res.maxInlet,
    rciHi: s.res.rciHi, rti: s.res.rti, ar: m.flow.ar, heatKW: m.heatKW, running: m.running ?? m.units.filter((u: { running: boolean }) => u.running).length,
    qEach: m.qEach, tRet: s.tRet, minDP: s.dP?.length ? Math.min(...s.dP) : NaN,
  };
}
