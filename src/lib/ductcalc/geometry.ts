// Duct geometry: round area, rectangular and flat-oval equivalent diameters (ASHRAE Fundamentals, Duct Design).
import { brentLog } from './roots';

/** Area of a round duct, m². */
export const areaRound = (D: number): number => (Math.PI * D * D) / 4;

/** Diameter of a round duct with area A, m. */
export const diameterForArea = (A: number): number => Math.sqrt((4 * A) / Math.PI);

/** Equivalent diameter of a rectangular duct a × b (Huebscher): De = 1.30 (ab)^0.625 / (a+b)^0.25.
 *  A round duct of diameter De has the same friction loss as the rectangle at the same airflow. */
export function deRect(a: number, b: number): number {
  if (!(a > 0 && b > 0)) throw new Error('Both rectangular sides must be positive.');
  return (1.3 * Math.pow(a * b, 0.625)) / Math.pow(a + b, 0.25);
}

/** The second side b of a rectangle with one side a and equivalent diameter De. */
export function sideForDe(De: number, a: number): number {
  if (!(De > 0 && a > 0)) throw new Error('The diameter and the fixed side must be positive.');
  // De(a, b) rises from 0 (b → 0) without limit (b → ∞), so there is always one solution
  return brentLog((b) => deRect(a, b) - De, De * 1e-6, De * 1e6, 1e-12);
}

/** Aspect ratio (long side / short side). */
export const aspect = (a: number, b: number): number => Math.max(a, b) / Math.min(a, b);

/** Flat-oval duct with major axis A and minor axis a (A ≥ a): area, perimeter and equivalent diameter
 *  De = 1.55 AR^0.625 / P^0.25, AR = π a²/4 + a (A − a), P = π a + 2 (A − a). */
export function flatOval(A: number, a: number): { area: number; perimeter: number; De: number } {
  if (!(A > 0 && a > 0)) throw new Error('Both flat-oval axes must be positive.');
  if (a > A) [A, a] = [a, A];
  const area = (Math.PI * a * a) / 4 + a * (A - a), perimeter = Math.PI * a + 2 * (A - a);
  return { area, perimeter, De: (1.55 * Math.pow(area, 0.625)) / Math.pow(perimeter, 0.25) };
}

/** Round up to the next multiple of step (with a small allowance for floating-point noise). */
export const roundUp = (x: number, step: number): number => Math.ceil(x / step - 1e-9) * step;
