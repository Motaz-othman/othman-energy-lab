// SI <-> I-P for the Data Hall Airflow Simulation. The engine and the solver work in SI; these convert at the edges.
import { FT, CFM } from '../ductcalc/units';

export type System = 'SI' | 'IP';
export type Qty = 'L' | 'T' | 'dT' | 'Q' | 'V' | 'P';

interface Unit { label: string; toSI: (x: number) => number; fromSI: (x: number) => number }
const lin = (label: string, k: number): Unit => ({ label, toSI: (x) => x * k, fromSI: (x) => x / k });

export const UNITS: Record<System, Record<Qty, Unit>> = {
  SI: { L: lin('m', 1), T: lin('°C', 1), dT: lin('K', 1), Q: lin('m³/s', 1), V: lin('m/s', 1), P: lin('kW', 1) },
  IP: {
    L: lin('ft', FT), Q: lin('cfm', CFM), V: lin('fpm', FT / 60), P: lin('kW', 1), dT: lin('°F', 5 / 9),
    T: { label: '°F', toSI: (f) => ((f - 32) * 5) / 9, fromSI: (c) => (c * 9) / 5 + 32 },
  },
};
export const unit = (sys: System, q: Qty): Unit => UNITS[sys][q];
export const toSI = (sys: System, q: Qty, x: number): number => UNITS[sys][q].toSI(x);
export const fromSI = (sys: System, q: Qty, x: number): number => UNITS[sys][q].fromSI(x);
