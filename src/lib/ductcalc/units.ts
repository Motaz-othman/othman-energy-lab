// SI <-> I-P conversions. The engine works in SI; these convert for display and input.

export type System = 'SI' | 'IP';
export type Qty = 'Q' | 'V' | 'S' | 'D' | 'L' | 'T' | 'Z' | 'P' | 'eps' | 'rho';

interface Unit { label: string; toSI: (x: number) => number; fromSI: (x: number) => number }
const lin = (label: string, k: number): Unit => ({ label, toSI: (x) => x * k, fromSI: (x) => x / k });

export const IN_WG = 249.0889;        // Pa per inch of water (60 °F)
export const FT = 0.3048, IN = 0.0254;
export const CFM = 0.00047194745;     // m³/s per ft³/min

/** Units for each quantity; SI airflow can be shown in L/s or m³/h. */
export const UNITS: Record<System, Record<Qty, Unit>> = {
  SI: {
    Q: lin('L/s', 1e-3), V: lin('m/s', 1), S: lin('Pa/m', 1), D: lin('mm', 1e-3), L: lin('m', 1),
    T: lin('°C', 1), Z: lin('m', 1), P: lin('Pa', 1), eps: lin('mm', 1e-3), rho: lin('kg/m³', 1),
  },
  IP: {
    Q: lin('cfm', CFM), V: lin('fpm', FT / 60), S: lin('in. wg/100 ft', IN_WG / (100 * FT)), D: lin('in', IN), L: lin('ft', FT),
    T: { label: '°F', toSI: (f) => ((f - 32) * 5) / 9, fromSI: (c) => (c * 9) / 5 + 32 },
    Z: lin('ft', FT), P: lin('in. wg', IN_WG), eps: lin('ft', FT), rho: lin('lb/ft³', 16.018463),
  },
};
export const Q_M3H = lin('m³/h', 1 / 3600);

/** Unit for a quantity in a system; SI airflow in m³/h when qM3h is set. */
export function unit(sys: System, q: Qty, qM3h = false): Unit {
  return sys === 'SI' && q === 'Q' && qM3h ? Q_M3H : UNITS[sys][q];
}
export const toSI = (sys: System, q: Qty, x: number, qM3h = false): number => unit(sys, q, qM3h).toSI(x);
export const fromSI = (sys: System, q: Qty, x: number, qM3h = false): number => unit(sys, q, qM3h).fromSI(x);
