// Data Hall Airflow Simulation: boundary-condition flows and the results metrics derived from the CFD field.
// SI inside: m, m³/s, W, °C, K. Air properties reuse the duct calculator (ideal gas, standard atmosphere).
import { air, pressurePa } from '../ductcalc/air';

export const CP_AIR = 1006;   // J/(kg·K), dry air

/** ASHRAE thermal guideline classes: recommended and allowable rack inlet ranges (°C). */
export const CLASSES = {
  A1: { recMin: 18, recMax: 27, allMin: 15, allMax: 32 },
  A2: { recMin: 18, recMax: 27, allMin: 10, allMax: 35 },
} as const;
export type AshraeClass = keyof typeof CLASSES | 'Custom';
/** Inlet limits used for the verdict, RCI and charts, °C, with a name for reports. */
export interface Limits { recMin: number; recMax: number; allMin: number; allMax: number; name: string; band: boolean }
/** Limits for a class; Custom: the entered maximum server inlet, and an optional recommended band inside it. */
export function limitsOf(o: { cls: AshraeClass; customMax?: number | null; customRecMin?: number | null; customRecMax?: number | null }): Limits {
  if (o.cls !== 'Custom') return { ...CLASSES[o.cls], name: `ASHRAE ${o.cls}`, band: true };
  const allMax = o.customMax ?? 27, band = o.customRecMax != null && o.customRecMax < allMax;
  const recMax = band ? o.customRecMax! : allMax, recMin = o.customRecMin ?? 18, allMin = Math.min(15, recMin);
  return { recMin, recMax, allMin, allMax, band, name: `Custom: maximum server inlet ${allMax.toFixed(1)} °C${band ? `, recommended ${recMin.toFixed(0)}–${recMax.toFixed(1)} °C` : ''}` };
}
const L = (c: AshraeClass | Limits): Limits => (typeof c === 'string' ? limitsOf({ cls: c }) : c);

/** Air density (kg/m³) at the supply temperature (°C) and site altitude (m), dry air. */
export const supplyDensity = (tSupC: number, altM = 0): number => air(tSupC, altM).rho;

/** Typical relative humidity of data hall supply air used when none is entered, %. */
export const RH_DEFAULT = 50;
/** Saturation vapour pressure over water, Pa (Magnus form, Alduchov and Eskridge 1996). */
export const pSat = (tC: number): number => 610.94 * Math.exp((17.625 * tC) / (tC + 243.04));
/** Moist air density (kg/m³) at temperature tC, site altitude altM (standard atmosphere) and relative humidity rh (%):
 *  ρ = (p − p_v) / (R_d T) + p_v / (R_v T), R_d = 287.058, R_v = 461.495 J/(kg·K). */
export function moistDensity(tC: number, altM = 0, rh = RH_DEFAULT): number {
  const T = tC + 273.15, p = pressurePa(altM), pv = Math.min(p, Math.max(0, rh / 100) * pSat(tC));
  return (p - pv) / (287.058 * T) + pv / (461.495 * T);
}

/** Airflow drawn by one rack (m³/s): q = P / (ρ · cp · ΔT). */
export function rackFlow(pRackW: number, dTserverK: number, rho: number, cp = CP_AIR): number {
  if (!(pRackW >= 0)) throw new Error('Rack load must be zero or more.');
  if (!(dTserverK > 0)) throw new Error('Server air temperature rise must be positive.');
  return pRackW / (rho * cp * dTserverK);
}

export interface FlowCheck {
  qRack: number;      // m³/s per rack
  qReq: number;       // m³/s, all racks
  qSup: number;       // m³/s, running fan wall units
  ar: number;         // airflow ratio Q_sup / Q_req
  rho: number;        // kg/m³
}
/** Airflow needed by the racks and supplied by the running fan wall units. */
export function flowCheck(o: { racks: number; pRackW: number; dTserverK: number; unitsRunning: number; qUnit: number; tSupC: number; altM?: number; rh?: number; tRhoC?: number | null }): FlowCheck {
  const rho = moistDensity(o.tRhoC ?? o.tSupC, o.altM ?? 0, o.rh ?? RH_DEFAULT);
  const qRack = rackFlow(o.pRackW, o.dTserverK, rho), qReq = qRack * o.racks, qSup = o.unitsRunning * o.qUnit;
  return { qRack, qReq, qSup, ar: qReq > 0 ? qSup / qReq : Infinity, rho };
}

/** Return Temperature Index (%): 100 % = balanced; below = bypass; above = recirculation. */
export const rti = (tRet: number, tSup: number, dTserver: number): number => ((tRet - tSup) / dTserver) * 100;

/** Rack Cooling Index, high side (%), Herrlin: 1 − Σ(over-temperature above the recommended max) / (allowable band × n). */
export function rciHi(inlets: number[], recMax: number, allMax: number): number {
  if (!inlets.length) return 100;
  if (!(allMax > recMax)) return (100 * inlets.filter((t) => t <= allMax).length) / inlets.length;   // no band: share within the maximum
  const over = inlets.reduce((s, t) => s + Math.max(0, t - recMax), 0);
  return Math.min(100, (1 - over / ((allMax - recMax) * inlets.length)) * 100);
}
/** Rack Cooling Index, low side (%). */
export function rciLo(inlets: number[], recMin: number, allMin: number): number {
  if (!inlets.length) return 100;
  if (!(recMin > allMin)) return (100 * inlets.filter((t) => t >= allMin).length) / inlets.length;
  const under = inlets.reduce((s, t) => s + Math.max(0, recMin - t), 0);
  return Math.min(100, (1 - under / ((recMin - allMin) * inlets.length)) * 100);
}
/** RCI label: 100 % ideal, ≥ 96 % good, ≥ 91 % acceptable, below poor (Herrlin). */
export const rciRating = (r: number): 'ideal' | 'good' | 'acceptable' | 'poor' => (r >= 100 ? 'ideal' : r >= 96 ? 'good' : r >= 91 ? 'acceptable' : 'poor');

/** Recirculation fraction at one rack inlet: r = (T_in − T_sup) / (T_out − T_sup), T_out = T_in + ΔT. */
export function recirculation(tIn: number, tSup: number, dTserver: number): number {
  const r = (tIn - tSup) / (tIn + dTserver - tSup);
  return Math.min(1, Math.max(0, r));
}
/** Bypass fraction from the return temperature (Tozer, Kurkjian and Salim 2009): the share of supply air that
 *  reaches the return without passing a rack, b = (T_out − T_ret) / (T_out − T_sup), with T_out the flow-averaged
 *  rack exhaust temperature (all racks draw the same airflow here, so the mean of T_in + ΔT). Clipped to 0–1.
 *  The form 1 − (T_ret − T_sup)·Q_sup / (ΔT·Q_req) is identically zero whenever the model conserves energy,
 *  so it cannot show bypass from a simulated field. */
export function bypass(tRet: number, tSup: number, tOutAvg: number): number {
  if (!(tOutAvg - tSup > 1e-9)) return 0;
  return Math.min(1, Math.max(0, (tOutAvg - tRet) / (tOutAvg - tSup)));
}

export type Verdict = 'pass' | 'warning' | 'fail';
/** Pass: all inlets in the recommended range. Warning: some outside it but within allowable. Fail: any outside
 *  allowable, or less airflow than the racks need with no standby unit to make it up. */
export function verdict(inlets: number[], cls: AshraeClass | Limits, ar: number, standby: number): Verdict {
  const c = L(cls);
  if (inlets.some((t) => t > c.allMax || t < c.allMin) || (ar < 1 && standby === 0)) return 'fail';
  if (inlets.some((t) => t > c.recMax || t < c.recMin) || ar < 1) return 'warning';
  return 'pass';
}

/** Fan power saving (fraction) from slowing the fans until the airflow ratio is `target` (fan law: P ∝ Q³). */
export const fanSaving = (ar: number, target = 1.1): number => (ar > target ? 1 - (target / ar) ** 3 : 0);

export interface RackResult { id: string; row: number; pos: number; tIn: number }
export interface HallResults {
  maxInlet: number; worst: RackResult | null; rciHi: number; rciLo: number; rti: number;
  bypass: number; recircAvg: number; recircWorst: number; verdict: Verdict;
}
/** All results metrics from the simulated rack inlet temperatures and return temperature. */
export function hallResults(o: { racks: RackResult[]; tRet: number; tSup: number; dTserver: number; flow: FlowCheck; cls: AshraeClass | Limits; standby: number; tOutAvg?: number }): HallResults {
  const c = L(o.cls), t = o.racks.map((r) => r.tIn);
  const worst = o.racks.reduce<RackResult | null>((w, r) => (!w || r.tIn > w.tIn ? r : w), null);
  const rec = t.map((x) => recirculation(x, o.tSup, o.dTserver));
  return {
    maxInlet: worst ? worst.tIn : NaN, worst,
    rciHi: rciHi(t, c.recMax, c.allMax), rciLo: rciLo(t, c.recMin, c.allMin),
    rti: rti(o.tRet, o.tSup, o.dTserver),
    bypass: bypass(o.tRet, o.tSup, o.tOutAvg ?? (t.length ? t.reduce((s, x) => s + x, 0) / t.length + o.dTserver : NaN)),
    recircAvg: rec.length ? rec.reduce((s, x) => s + x, 0) / rec.length : 0,
    recircWorst: rec.length ? Math.max(...rec) : 0,
    verdict: verdict(t, o.cls, o.flow.ar, o.standby),
  };
}

export type Containment = 'none' | 'cold' | 'hot';
export interface Hint { id: string; text: string }
/** Short, rule-based hints from the results. */
export function hints(o: { res: HallResults; flow: FlowCheck; containment: Containment; endDoors: boolean; farEndHot: boolean; cls: AshraeClass | Limits; tSup?: number; lowDP?: string[]; minDP?: number; nRacks?: number; reach?: number; sides?: 1 | 2 }): Hint[] {
  const h: Hint[] = [], c = L(o.cls);
  if (o.farEndHot && o.res.maxInlet > c.recMax) h.push({ id: 'far', text: o.containment === 'none' ? 'Racks far from the fan wall run hot: add aisle containment or end-of-row doors.' : o.endDoors ? 'Racks far from the fan wall run hot: check containment gaps and the airflow reaching the far end.' : 'Racks far from the fan wall run hot: add end-of-row doors to stop hot air wrapping around the row ends.' });
  /* One hint per cause.
     - Over-supply (airflow ratio above 1.10) is a fan speed matter, but slowing the fans is only suggested
       when the cold side stays clearly above the hot side (more than 1 Pa at every rack, with containment).
     - Hot side above cold side at some racks (containment): hot air leaks back; the fix is a little more
       supply air or fan control on cold-to-hot pressure, plus sealing. It is merged with the inlet-rise hint.
     - Gaps and blanking panels: inlets more than 2 K above supply at ratio >= 1.0, or RTI below 85 % not
       explained by over-supply. */
  const rise = o.tSup === undefined ? NaN : o.res.maxInlet - o.tSup;
  const low = o.lowDP ?? [], nLow = low.length;
  const where = nLow === (o.nRacks ?? -1) ? `all ${nLow} racks` : nLow > 4 ? `${nLow} racks (${low.slice(0, 3).join(', ')} …)` : low.join(', ');
  const dpTxt = `the hot side is at higher pressure than the cold side at ${where}${Number.isFinite(o.minDP) ? ` (down to ${o.minDP!.toFixed(1)} Pa)` : ''}`;
  const pressureOk = o.containment === 'none' || (Number.isFinite(o.minDP) && o.minDP! > 1);
  const overSupply = o.flow.ar > 1.1;
  if (overSupply && pressureOk) h.push({ id: 'fans', text: `Fan wall supplies ${Math.round((o.flow.ar - 1) * 100)} % more air than the racks need: reduce fan speed (about ${Math.round(fanSaving(o.flow.ar) * 100)} % fan power saving by the fan laws, at an airflow ratio of 1.10)${o.containment === 'none' ? '' : ', keeping the cold side above the hot side'}.` });
  const sealTxt = o.containment === 'none' ? 'Fit blanking panels and seal cable cut-outs; aisle containment stops hot air wrapping over and around the rows.' : 'Seal cable cut-outs, fit blanking panels and close containment gaps.';
  const moreAir = 'Supply a little more air than the racks draw, or control the fan wall on cold-to-hot pressure (a small positive setpoint of a few pascals)';
  if (o.flow.ar >= 1 && rise > 2) h.push({ id: 'seal', text: nLow
    ? `Rack inlets reach ${rise.toFixed(1)} K above the supply temperature: ${dpTxt}, so hot air leaks back. ${moreAir}, and ${sealTxt.charAt(0).toLowerCase() + sealTxt.slice(1)}`
    : `Rack inlets reach ${rise.toFixed(1)} K above the supply temperature although the fans supply enough air: hot air is recirculating. ${sealTxt}` });
  else if (nLow && o.flow.ar >= 1) h.push({ id: 'reach', text: `Inlets are fine, but ${dpTxt}: hot air can leak back if the load or the leakage grows. ${moreAir}.` });
  else if (!overSupply && o.flow.ar >= 1 && o.res.rti < 85) h.push({ id: 'seal', text: `RTI ${o.res.rti.toFixed(0)} %: cold air is bypassing the racks through gaps. Seal cable cut-outs and close containment gaps.` });
  if (o.res.rti > 105) h.push({ id: 'recirc', text: `RTI ${o.res.rti.toFixed(0)} %: hot air is recirculating or the airflow is too low. Check the fan wall airflow and containment.` });
  if (o.flow.ar < 1) h.push({ id: 'short', text: `Airflow ratio ${o.flow.ar.toFixed(2)}: the running fan wall units supply less air than the racks draw.` });
  if ((o.reach ?? 0) > 20) h.push({ id: 'long', text: `Racks up to ${o.reach!.toFixed(0)} m from ${o.sides === 2 ? 'the nearest fan wall' : 'the fan wall'}: beyond about 20 m the screening model is less certain. Confirm with full CFD.` });
  if (o.containment === 'hot') h.push({ id: 'hotplenum', text: 'Hot-aisle containment with a fan wall: the whole room is the cold air plenum, so keep it sealed from the hot side.' });
  return h;
}
