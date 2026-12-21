// Engineering assessment of a run (Level 2), transferred from the verification branch airflow-engineering
// (2026-12-20, decision D1): the seven-item assessment logic only, on the PRODUCTION solver, which is unchanged.
// Items: cooling capacity, airflow sufficiency, thermal compliance, airflow distribution, recirculation and bypass,
// equipment failure, convergence and conservation; each assessed on its own so that acceptable temperatures can
// never hide another deficiency. Assessing more items does not make the simulated values more accurate.
//
// Not transferred (the production solver cannot support them): the time-step refinement and its error estimate
// (item 7 is therefore "Convergence & conservation" and states that the time-step sensitivity is not assessed), and
// the enclosed hot-aisle pressure coupling (the production model refuses that configuration).
//
// Status:  pass         requirement met with the engineering margin below, run numerically reliable
//          check        potential risk, insufficient margin or numerical uncertainty
//          fail         an engineering requirement is violated
//          inconclusive the run is not numerically reliable (not converged, balances off, earlier solver version)
//                       and the result is not a clear failure
//          na           not assessed (input not entered, or not applicable to this scenario)
// Overall: the worst assessed item, in the order fail > inconclusive > check > pass; CHECK at least when the cooling
// capacity is not assessed (no unit capacity entered), so a missing capacity can never end in an overall PASS.
//
// The margins and thresholds are PRELIMINARY SCREENING POLICIES (engineering margins agreed 2026-12-18), not numerical
// uncertainty values. They are project assessment settings (project file: analysis.margins) and change the
// assessment only, never the simulation.
import { limitsOf, type HallResults, type RackResult } from './metrics';
import { numericalAssessment, type NumericalAssessment } from './assessment';
import type { FfdModel, HallInput } from './ffdmodel';
import type { RunResult } from './ffdrunner';

/** Screening margins and thresholds (preliminary policies). */
export interface Margins {
  /** Thermal: PASS needs every inlet at least this far inside the recommended range, K. */
  thermal: number;
  /** Airflow: PASS needs running supply / required airflow of at least 1 + this (fraction). */
  airflow: number;
  /** Capacity: PASS needs the load at or below (1 − this) × the running capacity (fraction). */
  capacity: number;
  /** Recirculation: CHECK when the worst rack draws more than this share of exhaust air (fraction). */
  recirc: number;
  /** Bypass: CHECK when more than this share of the supply returns without passing a rack (fraction). */
  bypass: number;
}
export const DEFAULT_MARGINS: Margins = { thermal: 2.0, airflow: 0.05, capacity: 0.1, recirc: 0.1, bypass: 0.2 };
/** Energy and mass balance tolerance for a reliable run (same as the balance checks of the results). */
export const BALANCE_TOL = 0.02;
/** Accepted range of each margin (same units as Margins: K, or fractions). */
export const MARGIN_RANGE: Record<keyof Margins, [number, number]> = { thermal: [0, 10], airflow: [0, 0.5], capacity: [0, 0.5], recirc: [0, 1], bypass: [0, 1] };
const okNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
/** Margins from a saved project setting: each value inside its range is kept, anything else falls back to the default. */
export function marginsOf(o: Partial<Record<keyof Margins, unknown>> | null | undefined): Margins {
  const out = { ...DEFAULT_MARGINS };
  if (o && typeof o === 'object') for (const k of Object.keys(out) as (keyof Margins)[]) { const [lo, hi] = MARGIN_RANGE[k]; if (okNum(o[k], lo, hi)) out[k] = o[k] as number; }
  return out;
}
/** Margins worth saving: null when every value is the default. */
export function marginsToSave(m: Margins): Margins | null {
  return (Object.keys(DEFAULT_MARGINS) as (keyof Margins)[]).every((k) => m[k] === DEFAULT_MARGINS[k]) ? null : { ...m };
}

export type EngStatus = 'pass' | 'check' | 'fail' | 'inconclusive' | 'na';
export type EngKey = 'capacity' | 'airflow' | 'thermal' | 'distribution' | 'recirculation' | 'failure' | 'numerical';
export const ENG_LABEL: Record<EngKey, string> = {
  capacity: 'Cooling capacity', airflow: 'Airflow sufficiency', thermal: 'Thermal compliance', distribution: 'Airflow distribution',
  recirculation: 'Recirculation and bypass', failure: 'Equipment failure', numerical: 'Convergence & conservation',
};
export const STATUS_TEXT: Record<EngStatus, string> = { pass: 'PASS', check: 'CHECK', fail: 'FAIL', inconclusive: 'INCONCLUSIVE', na: 'NOT ASSESSED' };

/** One assessed item: short finding for the table, and for CHECK / FAIL / INCONCLUSIVE the observed deficiency,
 *  the affected location, the engineering consequence, the recommended investigation and the relevant uncertainty. */
export interface EngItem {
  key: EngKey; label: string; status: EngStatus; finding: string;
  deficiency?: string; location?: string; consequence?: string; action?: string; uncertainty?: string;
  /** conditional engineering observation (text only; does not change the status) */
  observation?: string;
}
export interface EngAssessment { items: EngItem[]; overall: EngStatus; reliable: boolean; numerical: NumericalAssessment; margins: Margins }

const RANK: Record<EngStatus, number> = { na: -1, pass: 0, check: 1, inconclusive: 2, fail: 3 };
export const worstStatus = (s: EngStatus[]): EngStatus => s.reduce<EngStatus>((w, x) => (RANK[x] > RANK[w] ? x : w), 'pass');

/** Affected racks grouped by row: "row 3: R3-08 to R3-10; row 2: R2-10". */
export function rackGroups(ids: string[], max = 3): string {
  const byRow = new Map<number, number[]>();
  for (const id of ids) { const m = /^R(\d+)-(\d+)$/.exec(id); if (!m) continue; const r = +m[1]; byRow.set(r, [...(byRow.get(r) ?? []), +m[2]]); }
  const rows = [...byRow.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  const id = (r: number, p: number) => `R${r}-${String(p).padStart(2, '0')}`;
  const txt = rows.slice(0, max).map(([r, ps]) => { ps.sort((a, b) => a - b); return ps.length === 1 ? `row ${r}: ${id(r, ps[0])}` : `row ${r}: ${ps.length} racks, ${id(r, ps[0])} to ${id(r, ps[ps.length - 1])}`; });
  return txt.join('; ') + (rows.length > max ? `; and ${rows.length - max} more row(s)` : '');
}

type Sum = { racks: RackResult[]; servers?: Array<{ rack: string; n: number; tIn: number }>; dP: number[]; lowDP: string[]; res: HallResults; farEndHot: boolean };
type Model = Pick<FfdModel, 'flow' | 'heatKW' | 'running' | 'standby' | 'units' | 'qEach' | 'capped' | 'aisleCells' | 'racks'> & { input: HallInput };

/** Observation for a failure scenario in Match demand control without a unit maximum: the remaining units are raised to
 *  the calculated duty with no limit, so the result assumes they can deliver it. Text only; no status or threshold changes. */
export const DUTY_NOTE = 'Required airflow assumes the remaining fan wall units can deliver the calculated duty. Confirm against the equipment selection and operating limits.';
export function dutyObservation(m: Pick<FfdModel, 'units'> & { input: HallInput }): string | null {
  if (m.input.fanControl !== 'demand' || m.input.qMax != null || !m.units.some((u) => u.failed)) return null;
  return DUTY_NOTE;
}

export function engineeringAssessment(m: Model, r: Pick<RunResult, 'converged' | 'assessment' | 'history'>, s: Sum, mg: Margins = DEFAULT_MARGINS): EngAssessment {
  const inp = m.input, lim = limitsOf(inp), na = numericalAssessment(m, r);
  const hl = r.history[r.history.length - 1];
  const balOk = !!hl && Math.abs(hl.heat - 1) <= BALANCE_TOL && hl.imbalance <= BALANCE_TOL;
  const reliable = na.converged && balOk;
  const notRel = 'The run is not numerically reliable (see Convergence & conservation): the values may change on a converged run.';
  const f1 = (v: number) => v.toFixed(1), f2 = (v: number) => v.toFixed(2);
  const items: EngItem[] = [];

  /* 1. cooling capacity: from the inputs; the solver supplies air at the set temperature whatever the capacity,
        so the temperatures can never show a capacity shortfall */
  const cap = inp.capKW != null && inp.capKW > 0 ? m.running * inp.capKW : null, load = m.heatKW;
  if (cap == null) items.push({ key: 'capacity', label: ENG_LABEL.capacity, status: 'na', finding: 'Unit capacity not entered',
    consequence: 'The simulation supplies air at the set temperature regardless of capacity: the temperatures do not show a capacity shortfall.', action: 'Enter the cooling capacity per unit to assess it.' });
  else {
    const use = load / cap, st: EngStatus = use > 1 + 1e-9 ? 'fail' : use > 1 - mg.capacity ? 'check' : 'pass';
    items.push({ key: 'capacity', label: ENG_LABEL.capacity, status: st, finding: `Load ${(100 * use).toFixed(0)} % of capacity (${load.toFixed(0)} / ${cap.toFixed(0)} kW)`,
      ...(st === 'pass' ? {} : {
        deficiency: st === 'fail' ? `Heat load exceeds the capacity of the ${m.running} running units by ${(load - cap).toFixed(0)} kW.` : `Less than ${(100 * mg.capacity).toFixed(0)} % capacity margin (${(100 * (1 - use)).toFixed(0)} %).`,
        location: 'Fan wall (all running units)',
        consequence: st === 'fail' ? 'The units cannot hold the supply temperature: the supply air, and every rack inlet, will be warmer than simulated.' : 'Little margin for load growth, fouling or high ambient conditions.',
        action: st === 'fail' ? 'Add running units or select units with more capacity; reassess the redundancy.' : 'Confirm the unit capacity at the design conditions.' }) });
  }

  /* 2. airflow sufficiency: running supply against the rack and equipment demand; standby units are the redundancy */
  const ar = m.flow.ar, qs = m.flow.qSup, qr = m.flow.qReq;
  const arSt: EngStatus = ar < 1 - 1e-9 ? 'fail' : ar < 1 + mg.airflow ? 'check' : 'pass';
  const withSb = inp.fanControl !== 'demand' && m.standby > 0 ? ((m.running + m.standby) * m.qEach) / qr : NaN;
  items.push({ key: 'airflow', label: ENG_LABEL.airflow, status: arSt, finding: `Supply / required ${f2(ar)}${m.capped ? ' (unit maximum)' : ''}`,
    ...(arSt === 'pass' ? {} : {
      deficiency: arSt === 'fail' ? `Running units supply ${f2(qs)} m³/s against ${f2(qr)} m³/s required (${(100 * (1 - ar)).toFixed(0)} % short).` : `Supply margin over the demand ${(100 * (ar - 1)).toFixed(1)} %, below the ${(100 * mg.airflow).toFixed(0)} % airflow margin.`,
      location: 'Fan wall (all running units)',
      consequence: arSt === 'fail' ? 'Racks draw exhaust air back to their inlets; inlet temperatures and hot-aisle pressure rise.' : 'No margin for leakage, filter loading or uneven distribution.',
      action: arSt === 'fail' ? (Number.isFinite(withSb) ? `Increase the airflow per unit or the running units. Starting the standby unit(s) gives a ratio of ${f2(withSb)} but leaves no redundancy.` : 'Increase the airflow per unit or the number of running units.') + (m.capped ? ' The entered unit maximum limits the airflow.' : '') : 'Confirm the unit airflow at the design external static pressure.' }) });

  /* 3. thermal compliance: server and rack inlets against the high and low limits, with the margin */
  const S = s.servers ?? [];
  const pts = [...S.map((x) => ({ where: `${x.rack} #${x.n}`, rack: x.rack, t: x.tIn })), ...s.racks.map((k) => ({ where: k.id, rack: k.id, t: k.tIn }))];
  const hi = pts.reduce((a, p) => (p.t > a.t ? p : a), pts[0]), lo = pts.reduce((a, p) => (p.t < a.t ? p : a), pts[0]);
  const racksWhere = (pred: (t: number) => boolean) => [...new Set(pts.filter((p) => pred(p.t)).map((p) => p.rack))];
  const overAll = racksWhere((t) => t > lim.allMax), underAll = racksWhere((t) => t < lim.allMin);
  const overRec = racksWhere((t) => t > lim.recMax), underRec = racksWhere((t) => t < lim.recMin);
  const nearHi = racksWhere((t) => t > lim.recMax - mg.thermal), nearLo = racksWhere((t) => t < lim.recMin + mg.thermal);
  const exceed = Math.max(hi.t - lim.allMax, lim.allMin - lo.t);
  let th: EngItem;
  if (overAll.length || underAll.length) {
    const high = overAll.length > 0, st: EngStatus = reliable || exceed > mg.thermal ? 'fail' : 'inconclusive';
    th = { key: 'thermal', label: ENG_LABEL.thermal, status: st, finding: high ? `${f1(hi.t)} °C at ${hi.where}, above allowable` : `${f1(lo.t)} °C at ${lo.where}, below allowable`,
      deficiency: high ? `Inlets above the allowable maximum at ${overAll.length} rack(s); peak ${f1(hi.t)} °C at ${hi.where}.` : `Inlets below the allowable minimum at ${underAll.length} rack(s); lowest ${f1(lo.t)} °C.`,
      location: rackGroups(high ? overAll : underAll),
      consequence: high ? 'IT equipment outside its allowable inlet range: throttling, alarms or shutdown.' : 'Supply air too cold for the equipment class; condensation risk at low dew-point margin.',
      action: high ? 'Investigate the airflow and containment around the affected rows with detailed CFD; check supply airflow and temperature.' : 'Raise the supply air temperature into the recommended range.',
      uncertainty: reliable ? undefined : notRel };
  } else if (overRec.length || underRec.length) {
    th = { key: 'thermal', label: ENG_LABEL.thermal, status: reliable ? 'check' : 'inconclusive', finding: overRec.length ? `${f1(hi.t)} °C at ${hi.where}, above recommended` : `${f1(lo.t)} °C at ${lo.where}, below recommended`,
      deficiency: `Inlets outside the recommended range (within allowable) at ${(overRec.length || underRec.length)} rack(s).`, location: rackGroups(overRec.length ? overRec : underRec),
      consequence: 'Operation in the allowable range only: reduced reliability margin and higher server fan power.', action: 'Review the supply temperature, airflow and containment for the affected rows.', uncertainty: reliable ? undefined : notRel };
  } else if (nearHi.length || nearLo.length) {
    th = { key: 'thermal', label: ENG_LABEL.thermal, status: reliable ? 'check' : 'inconclusive', finding: nearHi.length ? `${f1(hi.t)} °C at ${hi.where}: ${f1(lim.recMax - hi.t)} K margin, below ${f1(mg.thermal)} K` : `${f1(lo.t)} °C at ${lo.where}: ${f1(lo.t - lim.recMin)} K margin, below ${f1(mg.thermal)} K`,
      deficiency: `Less than ${f1(mg.thermal)} K margin to the recommended limit at ${(nearHi.length || nearLo.length)} rack(s).`, location: rackGroups(nearHi.length ? nearHi : nearLo),
      consequence: 'A small change in load, airflow or supply temperature takes these racks outside the recommended range.', action: 'Confirm on the Standard or Fine grid; consider more margin in the supply temperature or airflow.', uncertainty: reliable ? 'Screening model: inlet temperatures differ by grid and time step (see the validation document).' : notRel };
  } else {
    th = { key: 'thermal', label: ENG_LABEL.thermal, status: reliable ? 'pass' : 'inconclusive', finding: `Peak ${f1(hi.t)} °C at ${hi.where}; margin ${f1(Math.min(lim.recMax - hi.t, lo.t - lim.recMin))} K`, ...(reliable ? {} : { uncertainty: notRel }) };
  }
  items.push(th);

  /* 4. airflow distribution: cold-to-hot pressure difference at the racks (contained halls); far-end temperature rise */
  const cont = inp.containment !== 'none';
  if (cont) {
    const low = s.lowDP, minDP = s.dP.length ? Math.min(...s.dP) : NaN;
    const unres = !na.resolved, pNot = na.groups.find((g) => g.key === 'pressure')?.ok === false;
    const unc = [unres ? `fewer than 4 grid cells across an aisle: read the rack pressure difference as a trend` : '', pNot ? 'rack pressure not settled' : '', 'rack pressure is sensitive to the time step (see the validation document)'].filter(Boolean).join('; ');
    const st: EngStatus = low.length ? 'check' : !reliable ? 'inconclusive' : unres || pNot ? 'check' : 'pass';
    items.push({ key: 'distribution', label: ENG_LABEL.distribution, status: st, finding: low.length ? `Negative Δp at ${low.length} / ${s.racks.length} racks, min ${f1(minDP)} Pa` : `Δp positive at all racks, min ${f1(minDP)} Pa`,
      ...(st === 'pass' ? {} : {
        deficiency: low.length ? `Hot side at or above the cold side at ${low.length} rack(s).` : !reliable ? 'Rack pressure differences not reliable.' : 'Rack pressure difference not resolved: read it as a trend.', location: low.length ? rackGroups(low) : undefined,
        consequence: low.length ? 'Hot air can leak back to the cold side through rack and containment openings; the margin shrinks as load or leakage grows.' : undefined,
        action: low.length ? 'Investigate a positive cold-to-hot pressure control setpoint, slightly more supply air and sealing of rack and containment openings; confirm on a finer grid.' : !reliable ? 'Rerun until converged.' : 'Confirm the rack pressure difference on a finer grid.',
        uncertainty: unc }) });
  } else {
    const far = s.farEndHot && s.res.maxInlet > lim.recMax;
    items.push({ key: 'distribution', label: ENG_LABEL.distribution, status: far ? (reliable ? 'check' : 'inconclusive') : reliable ? 'pass' : 'inconclusive', finding: far ? 'Inlets rise toward the row ends' : 'No far-end rise above recommended',
      ...(far ? { deficiency: 'Supply air does not reach the far end of the rows.', location: rackGroups(s.racks.filter((k) => k.tIn > lim.recMax).map((k) => k.id)), consequence: 'Far-end racks leave the recommended range first as the load increases.', action: 'Investigate aisle containment or end-of-row doors.' } : {}) });
  }

  /* 5. recirculation and bypass (containment effectiveness) */
  const rw = s.res.recircWorst, bp = s.res.bypass;
  const recRacks = s.racks.filter((k) => (k.tIn - inp.tSup) / (k.tIn + inp.dT - inp.tSup) > mg.recirc).map((k) => k.id);
  const rcSt: EngStatus = rw > mg.recirc || bp > mg.bypass ? (reliable ? 'check' : 'inconclusive') : reliable ? 'pass' : 'inconclusive';
  items.push({ key: 'recirculation', label: ENG_LABEL.recirculation, status: rcSt, finding: `Recirculation ${(100 * rw).toFixed(0)} % max · bypass ${(100 * bp).toFixed(0)} %`,
    ...(rcSt === 'pass' ? {} : {
      deficiency: [rw > mg.recirc ? `Up to ${(100 * rw).toFixed(0)} % exhaust air at the rack inlets (${recRacks.length} rack(s) above ${(100 * mg.recirc).toFixed(0)} %).` : '', bp > mg.bypass ? `${(100 * bp).toFixed(0)} % of the supply returns without passing a rack.` : ''].filter(Boolean).join(' ') || 'Not reliable.',
      location: recRacks.length ? rackGroups(recRacks) : undefined,
      consequence: rw > mg.recirc ? 'Hot air reaches the rack inlets: containment or blanking is not effective.' : 'Supply air wasted: higher fan energy and lower return temperature.',
      action: cont ? 'Investigate containment leakage, end doors, blanking panels and cable openings.' : 'Investigate aisle containment, blanking panels and end-of-row doors.',
      uncertainty: reliable ? 'Recirculation and bypass come from temperatures and include the assumed blanking leakage.' : notRel }) });

  /* 6. equipment failure: only for a scenario with failed units; the result of that scenario */
  const failed = m.units.filter((u) => u.failed).map((u) => u.name);
  if (!failed.length) items.push({ key: 'failure', label: ENG_LABEL.failure, status: 'na', finding: `No failed unit · ${m.standby} standby`, action: 'Add a unit failure scenario to assess the redundancy.' });
  else {
    const dep = items.filter((x) => ['capacity', 'airflow', 'thermal'].includes(x.key));
    let st = worstStatus(dep.map((x) => x.status));
    if (st === 'pass' && m.standby === 0) st = 'check';
    const bad = dep.filter((x) => x.status !== 'pass' && x.status !== 'na').map((x) => x.label.toLowerCase());
    const duty = dutyObservation(m);
    items.push({ key: 'failure', label: ENG_LABEL.failure, status: st, finding: `${failed.join(', ')} failed · ${m.standby} standby left`, ...(duty ? { observation: duty } : {}),
      ...(st === 'pass' ? {} : {
        deficiency: bad.length ? `With ${failed.join(', ')} failed: ${bad.join(', ')} not met.` : 'Redundancy used up: no standby unit left.',
        location: failed.join(', '), consequence: st === 'fail' ? 'The hall does not survive this failure.' : 'A further failure is not covered.',
        action: st === 'fail' ? 'Add redundancy (standby units or capacity) or limit the load; assess the critical failure with the worst-case helper.' : 'Confirm the redundancy strategy.' }) });
  }

  /* 7. convergence & conservation: convergence by group and the conservation balances. The production solver has no
        time-step refinement, so the time-step sensitivity is NOT assessed (stated in the finding and the uncertainty). */
  const TS_NOTE = 'Time-step sensitivity not assessed: this solver does not refine the time step. Convergence and conservation show that the equations were solved to tolerance; they do not measure the discretisation error, and they are neither physical validation nor proof of grid or time-step independence.';
  items.push({ key: 'numerical', label: ENG_LABEL.numerical, status: reliable ? 'pass' : 'inconclusive', uncertainty: TS_NOTE,
    finding: reliable ? 'Converged; balances within 2\u00a0%; time-step sensitivity not assessed; numerical check only, not physical validation' : na.legacy ? 'Earlier solver version' : !na.converged ? (na.failed.length ? `${na.failed.join(', ')} not converged` : 'Not converged') : 'Balance outside 2 %',
    ...(reliable ? {} : { deficiency: 'Convergence or conservation criteria not met.', consequence: 'Results may change on a converged run; a PASS cannot be given.', action: 'Rerun with more steps or a finer grid; investigate oscillation.' }) });

  let overall = worstStatus(items.map((x) => x.status));
  if (overall === 'pass' && items.some((x) => x.key === 'capacity' && x.status === 'na')) overall = 'check';
  return { items, overall, reliable, numerical: na, margins: mg };
}

/** Limitations that affect the engineering decision, shown under the assessment: items not assessed, an unreliable
 *  numerical result, and the standing limits of a convergence check on the production solver. */
export function limitations(a: EngAssessment, belowGrid = false): string[] {
  const out = a.items.filter((x) => x.status === 'na').map((x) => `${x.label} not assessed: ${x.finding.charAt(0).toLowerCase()}${x.finding.slice(1)}.`);
  if (a.items.some((x) => x.key === 'capacity' && x.status === 'na')) out[0] += ' Overall cannot be PASS without it.';
  if (!a.reliable) out.push('Convergence or conservation criteria not met: the results may change; no item can be relied on as PASS.');
  if (belowGrid) out.push('Run on a grid coarser than recommended: local temperatures and pressures are less certain.');
  out.push('Convergence & conservation is a numerical check only: not physical validation, and not grid or time-step independence.');
  out.push('Screening model on the production solver: confirm critical decisions with detailed CFD (Level 3).');
  return out;
}
