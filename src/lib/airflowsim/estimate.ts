// Run time estimates for the grid buttons and the countdown during a run.
// Time per solver step grows a little faster than the cell count (the pressure solver needs more iterations on
// larger grids): ms/step ≈ BASE · cells^1.1 · mode factor · machine factor (fitted 2026-12-16 to runs of 4.8k, 15k
// and 68k cells: 20, 72 and 387 ms/step). The machine factor is learnt from the
// last runs on this computer and kept in localStorage (nothing leaves the browser).
import type { GridMode } from './ffdmodel';
import type { RunProgress } from './ffdrunner';

/** ms per step per cells^1.1 on a typical laptop browser (Quick grid), from measured runs. */
const BASE = 1.8e-3;
/** Smaller time steps on finer grids need more temperature sub-steps per step. */
const MODE_F: Record<GridMode, number> = { quick: 1, standard: 1.05, fine: 1.05 };
/** Typical steps to convergence (most runs converge in 200–450 steps). */
export const TYPICAL_STEPS = 320;
const KEY = 'af-speed-v2';   // v2: new exponent, old factors no longer apply

const model = (cells: number, mode: GridMode) => BASE * Math.pow(Math.max(1, cells), 1.1) * MODE_F[mode];

/** Machine speed factor (1 = typical laptop) from earlier runs on this computer. */
export function machineFactor(): number {
  try { const f = parseFloat(localStorage.getItem(KEY) || ''); return f > 0.05 && f < 20 ? f : 1; } catch { return 1; }
}

/** Learn the machine factor from a finished run (moving average, so one odd run does not dominate). */
export function calibrate(cells: number, mode: GridMode, msPerStep: number): void {
  if (!(msPerStep > 0) || !(cells > 0)) return;
  const f = msPerStep / model(cells, mode);
  if (!(f > 0.05 && f < 20)) return;
  try {
    const old = parseFloat(localStorage.getItem(KEY) || '');
    localStorage.setItem(KEY, String(old > 0.05 && old < 20 ? 0.5 * old + 0.5 * f : f));
  } catch { /* storage blocked: keep the default */ }
}

/** Estimated milliseconds per solver step for a grid on this computer. */
export const stepMs = (cells: number, mode: GridMode, factor = machineFactor()) => model(cells, mode) * factor;

/** Typical and longest run time before a run, s. */
export function estimate(cells: number, mode: GridMode, maxSteps: number, factor = machineFactor()) {
  const ms = stepMs(cells, mode, factor);
  return { typical: (ms * Math.min(maxSteps, TYPICAL_STEPS)) / 1000, most: (ms * maxSteps) / 1000 };
}

/** Steps still needed during a run: from how fast the rack inlet change is falling towards the tolerance
 *  (exponential trend over the last ~150 steps), bounded by the step limit. */
export function remainingSteps(hist: RunProgress[], maxSteps: number, tol = 0.1, window = 200): number {
  const last = hist[hist.length - 1];
  if (!last) return Math.min(maxSteps, TYPICAL_STEPS);
  const s = last.steps, left = Math.max(0, maxSteps - s);
  if (s < window) return Math.min(left, Math.max(TYPICAL_STEPS - s, window - s + 50));
  if (last.dT < tol) return Math.min(left, 50);
  let ref: RunProgress | undefined;
  for (const p of hist) if (p.steps <= s - 100) ref = p;
  if (!ref || !(ref.dT > last.dT * 1.02)) return left;
  const tau = (s - ref.steps) / Math.log(ref.dT / last.dT);
  return Math.min(left, Math.max(50, Math.ceil(tau * Math.log(last.dT / tol) / 50) * 50));
}

/** "about 20 s", "about 3 min" */
export function fmtDur(sec: number): string {
  if (!Number.isFinite(sec)) return '–';
  if (sec < 60) return `${Math.max(5, Math.round(sec / 5) * 5)} s`;
  const m = sec / 60;
  return m < 10 ? `${(Math.round(m * 2) / 2).toLocaleString('en-US')} min` : `${Math.round(m)} min`;
}
