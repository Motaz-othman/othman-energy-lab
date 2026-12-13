// Duct calculator defaults, kept in one place so they can be tuned against reference cases.
// All engine values are SI: m, m/s, m³/s, Pa, Pa/m, kg/m³, Pa·s, °C.

export const CONFIG = {
  // standard air: 20 °C at sea level (about 1.204 kg/m³)
  tempC: 20,
  altitudeM: 0,
  // ideal gas constant of dry air, J/(kg·K)
  R: 287.055,
  // barometric pressure: p = 101.325 (1 − 2.25577e−5 Z)^5.2559 kPa (ASHRAE Fundamentals, Psychrometrics)
  p0kPa: 101.325,
  altK: 2.25577e-5,
  altExp: 5.2559,
  // Sutherland's law for the dynamic viscosity of air
  mu0: 1.716e-5,   // Pa·s at T0
  T0: 273.15,      // K
  S: 110.4,        // K
  // flow regime: f = 64/Re below this Reynolds number, Colebrook above
  laminarRe: 2300,
  // default duct material (see materials.ts)
  material: 'galv',
  // aspect ratio above which a rectangular duct is flagged
  maxAspect: 4,
  // rounding step for the second rectangular side
  roundStepSI: 0.05,     // 50 mm
  roundStepIP: 0.0508,   // 2 in
  // solver: relative tolerance and search ranges
  tol: 1e-6,
  Dmin: 0.005, Dmax: 20,   // m
  Vmin: 1e-4, Vmax: 500,   // m/s
} as const;
