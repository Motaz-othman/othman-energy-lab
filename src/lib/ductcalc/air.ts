// Air properties against temperature and altitude (dry air).
import { CONFIG } from './config';

export interface Air { tempC: number; altitudeM: number; pPa: number; rho: number; mu: number }

/** Barometric pressure at altitude Z (m), Pa: 101.325 (1 − 2.25577e−5 Z)^5.2559 kPa. */
export function pressurePa(altitudeM: number): number {
  const k = 1 - CONFIG.altK * altitudeM;
  if (!(k > 0)) throw new Error('Elevation is outside the range of the standard atmosphere.');
  return CONFIG.p0kPa * 1000 * Math.pow(k, CONFIG.altExp);
}

/** Density from the ideal gas law, kg/m³. */
export function density(tempC: number, pPa: number): number {
  const T = tempC + 273.15;
  if (!(T > 0)) throw new Error('Temperature is below absolute zero.');
  return pPa / (CONFIG.R * T);
}

/** Dynamic viscosity from Sutherland's law, Pa·s. */
export function viscosity(tempC: number): number {
  const T = tempC + 273.15;
  if (!(T > 0)) throw new Error('Temperature is below absolute zero.');
  return CONFIG.mu0 * Math.pow(T / CONFIG.T0, 1.5) * (CONFIG.T0 + CONFIG.S) / (T + CONFIG.S);
}

/** Air at a temperature (°C) and altitude (m). */
export function air(tempC: number = CONFIG.tempC, altitudeM: number = CONFIG.altitudeM): Air {
  if (!isFinite(tempC) || !isFinite(altitudeM)) throw new Error('Enter the air temperature and elevation.');
  if (tempC < -60 || tempC > 200) throw new Error('Air temperature must be between −60 and 200 °C (−76 and 392 °F).');
  if (altitudeM < -500 || altitudeM > 6000) throw new Error('Elevation must be between −500 and 6,000 m (−1,640 and 19,685 ft).');
  const pPa = pressurePa(altitudeM);
  return { tempC, altitudeM, pPa, rho: density(tempC, pPa), mu: viscosity(tempC) };
}
