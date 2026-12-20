# OpenFOAM verification, case V1: closure report

Written 2026-12-20 on branch `airflow-engineering`. Development document, nothing here is published or merged.
It follows `airflow-openfoam-v1-report.md` (the investigation report) and supersedes it where the two differ.
The acceptance criteria are those of `airflow-openfoam-verification-plan.md` section 6, unchanged. No calibration
factor, threshold change or exporter change has been made. The production solver (`public/airflow/ffd.wasm`) is
unchanged; the Chen correction exists only in a diagnostic build (`verification/ffd/ffd_chenfix.wasm`).

Runs: 50531508150 (round 1), 50532496302 (round 2), 50537114040 (closure: k-ε 4× continued from iteration 6000,
SST 4×). Synthetic default hall only.

## 1. Summary

| | Finding |
|---|---|
| Formal V1 outcome | **Not counted.** SST 4× (12000 iterations) oscillates irregularly (drift 0.285 K) and is not converged either. No OpenFOAM run meets every convergence requirement (residual controls, 0.05 K drift, A9). The k-ε 4× run meets the residual controls (iteration 6328) but drifts 0.115 K at the far end of row 4: a documented plateau (a slow 650–700-iteration oscillation of 0.13 K). |
| Reading against the criteria (informal) | Finest k-ε reference (4×, instantaneous): A1 ✓ A2 ✓ A3 ✗ (1.01 K, limit 1 K) A4 ✗ A5 ✓ A6 ✗ A7 ✗ **A8 critical (recirculation: browser PASS, OpenFOAM CHECK)** A9 ✓. |
| Mesh sensitivity | k-ε Quick 2× → 4×: peak −0.21 K (instantaneous; −0.28 K time-averaged). SST 2× → 4×: peak −0.18 K (time-averaged), worst recirculation 10.4 → 8.7 %. Both inside the 0.5 K rule after one further step; mesh independence is approached, not proven. The two turbulence models still differ by 0.9 K in peak and 7 points in recirculation at 4×. |
| Chen correction (diagnostic build) | Mathematically justified and retained. Moves the airflow distribution towards OpenFOAM (row-4 fan-wall feed, jet spreading, A7) and the thermal results away from it (peak gap 1.01 → 1.38 K against k-ε 4×). On the Standard grid it creates a new critical A8 disagreement (browser PASS, OpenFOAM CHECK). |
| Why row 4 stays near 20.7 °C in the browser | Every inflow to row 4's cold aisle arrives at 20.0–20.3 °C in the browser, whichever path supplies it. In OpenFOAM the replacement air is warm: a back-feed of 1.6–2.5 m³/s from the far end at 21.5–21.7 °C (k-ε) and air from above at 20.8–20.9 °C. Section 10. |
| Leading thermal cause (not yet proven) | **Different treatment of turbulent heat diffusion through the containment.** OpenFOAM's porous zones are fluid cells 0.47–0.6 m thick with full turbulent diffusivity (ν_t 0.020–0.028 m²/s, k-ε 4×), an equivalent panel conductance of 40–72 W/m²K; the browser panels are adiabatic. About 20 kW crosses the containment this way in OpenFOAM k-ε 4×, and the three zones next to row 4 deliver about 6.9 kW, matching the 6.4–7.2 kW entering row 4's aisle. Section 11. |
| Separate momentum difference | The browser drives air **out** of row 4's far end; OpenFOAM drives it **in**. This is a supply-split and circulation difference at the far end (section 7), not a consequence of heat diffusion, and the Chen correction does not reverse it on the Quick grid. |
| Proposal | One controlled OpenFOAM diagnostic: the turbulent thermal diffusivity in each porous zone limited to its open fraction (from the exporter's own K), airflow resistance, leakage area and advection unchanged, with native face fluxes and an exhaust tracer retained. Section 15. **Not run; awaiting approval.** |

## 2. Closure runs and convergence

| Run | Cells | Iterations | Residual controls | Drift, last 500 it. | A9 | Status |
|---|---|---|---|---|---|---|
| k-ε Quick 4×, continued from 6000 | 282,240 | 6000 → 6328 (stopped by residual controls) | **met** at 6328 (p_rgh 9.99e-5) | 0.115 K (R4-09) | 0.998 / <1e-7 | plateau: residuals met, drift not met |
| SST Quick 4× | 282,240 | 0 → 12000 (end time, 66 min; budget not reached) | no (p_rgh 5.6e-3, k 1.3e-3, ω 9.8e-4, h 5.4e-5) | 0.285 K | 0.998 / 5e-7 | not converged: irregular oscillation |

k-ε 4× plateau: R4-09 21.09–21.23 °C and R4-10 21.70–21.83 °C oscillate with a period of about 650–700 iterations;
R3-10 is steady to 0.001 K. SST 4× oscillates without a clear period (iterations 6000–12000): R4-10 20.29–20.78 °C
(0.49 K), R4-09 0.50 K, R4-01 0.64 K, R3-10 0.23 K. Both turbulence models are unsteady only at the aisle ends of
row 4. The k-ε oscillation is confined to the far end of row 4, where the back-feed of section 7
enters. Continuing a steady solver will not remove it; a transient (`buoyantPimpleFoam`) assessment of that region
is the appropriate test, not a relaxation of the drift requirement.

Instantaneous k-ε 4× results at 6328 (the converged-residual state) against the earlier 3000–6000 mean: peak 22.64
against 22.57 °C, worst recirculation 15.7 against 15.3 %. A3 moves from 0.93 K (pass) to 1.01 K (fail); this is
within the plateau amplitude and is reported as found.

## 3. Mesh sensitivity and gap closure

| Mesh, k-ε | Peak °C | Worst recirc. % | Panel cold → hot total m³/s (corrected mapping) |
|---|---|---|---|
| Quick | 31.48 | 41.9 | 1.200 |
| Quick 2× | 22.85 | 15.9 | 2.578 |
| Quick 4× (mean / instantaneous) | 22.57 / 22.64 | 15.3 / 15.7 | 2.573 |
| Standard | 33.85 | – | 1.180 |
| Standard 2× | 24.22 | 17.4 | 2.658 |
| Browser Quick / Standard | 21.63 / 21.79 | 9.8 / 10.7 | 2.579 / 2.720 |

| Mesh, SST | Peak °C | Worst recirc. % | Panel cold → hot |
|---|---|---|---|
| Quick | 31.60 | – | – |
| Quick 2× | 21.89 | 10.4 | 2.557 |
| Quick 4× (mean, it. 6000–12000) | 21.71 (instantaneous 21.98) | 8.7 (instantaneous 9.3) | 2.551 |

Correction: the panel totals of the investigation report (2.615, 2.573, 2.666, 2.690) came from a mapping that kept
the last refined cell per browser cell. Averaging every refined cell gives the values above. No conclusion changes.

Share of the original gap (9.84 K peak, 32.1 points recirculation) closed: k-ε 2× 88 % / 81 %, k-ε 4× 91 % / 83 %,
SST 2× 97 % / 98 %, Standard 2× 80 % / 79 %, SST on the coarse mesh 0 % / 0 %. Panel airflow agreement (2 %),
overall thermal agreement (peak within 0.3–1.0 K on Quick, 2.4 K on Standard) and verdict agreement (A8 critical on
Quick) are separate statements and are not interchangeable.

## 4. A1–A9, original and corrected browser (criteria unchanged)

| Pair | A1 max / ≤1 K | A2 | A3 peak gap K | A4 | A5 | A6 recirc. / bypass % (B vs OF) | A7 max Pa | A8 | A9 |
|---|---|---|---|---|---|---|---|---|---|
| k-ε 4× / orig | ✓ 1.58 / 95 % | ✓ | ✗ 1.01 | ✗ | ✓ | ✗ 9.8 vs 15.7 / 8.4 vs 12.9 | ✗ 2.98 | ✗ critical | ✓ |
| k-ε 4× / fix | ✓ 1.51 / 95 % | ✓ | ✗ 1.38 | ✓* | ✓ | ✗ 6.8 vs 15.7 / 8.3 vs 12.9 | ✗ 2.79 | ✗ critical | ✓ |
| SST 2× / orig | ✓ 0.73 / 100 % | ✓ | ✓ 0.26 | ✗ | ✓ | ✓ 9.8 vs 10.4 / 8.4 vs 12.3 | ✗ 2.55 | ✗ critical | ✓ |
| SST 2× / fix | ✓ 0.65 / 100 % | ✓ | ✓ 0.63 | ✓* | ✓ | ✓ 6.8 vs 10.4 / 8.3 vs 12.3 | ✗ 2.21 | ✗ critical | ✓ |
| Std 2× / orig | ✗ 1.76 / 88 % | ✗ 3.43 | ✗ 2.43 | ✗ | ✓ | ✗ 10.7 vs 17.4 / 8.9 vs 12.9 | ✗ 3.05 | ✓ same | ✓ |
| Std 2× / fix | ✓ 1.66 / 90 % | ✗ 3.53 | ✗ 2.57 | ✓* | ✓ | ✗ 8.9 vs 17.4 / 8.7 vs 12.9 | ✗ 2.92 | ✗ **critical (new)** | ✓ |
| SST 4× / orig | ✓ 0.52 / 100 % | ✓ | ✓ 0.07 | ✗ | ✓ | ✓ 9.8 vs 8.7 / 8.4 vs 13.4 | ✗ 3.25 | ✓ same | ✓ |
| SST 4× / fix | ✓ 0.41 / 100 % | ✓ | ✓ 0.45 | ✓* | ✓ | ✗ 6.8 vs 8.7 / 8.3 vs 13.4 (bypass 5.1 points) | ✗ 3.06 | ✓ same | ✓ |

\* A4 passes through its second clause only (the browser's temperature at OpenFOAM's hotspot R4-10 is within 0.5 K
of the browser peak), because the corrected field is flatter. The browser's hottest rack is R2-10, not R4-10. This is
not improved hotspot location.

Against SST 4× (time-averaged; instantaneous peak gap 0.34 K, recirculation 9.3 %) the original browser meets
every criterion except A4 and A7, and A8 agrees: OpenFOAM SST's recirculation drops below the CHECK threshold at
4×. Against k-ε 4× the same browser result is a critical A8 disagreement. The verdict on recirculation therefore
depends on the turbulence model of the reference; both are retained and neither is preferred. A6 against SST 4×
turns on 0.1 point of bypass (5.0 against 5.1 points, limit 5).

Formal outcome of every pair: "not comparable" (OpenFOAM convergence requirement not met). A8 is recorded as a
critical disagreement in every pair where the criteria require it.

## 5. Engineering significance (separate from the formal results)

| Item | Class | Reason |
|---|---|---|
| Thermal verdict (every server inlet at least 2.8 K below 27 °C in every model and resolved mesh) | none | Same decision |
| Recirculation verdict on the Quick grid and, with the Chen correction, on the Standard grid (browser PASS, OpenFOAM CHECK) | **moderate** | A CHECK prompts a design review of aisle ends; a PASS does not. In V1 no rack approaches a limit, so no design decision changes; under reduced cooling (section 14, Q5) the same bias could produce a false PASS. |
| Hotspot location (browser R3-10 or R2-10, OpenFOAM R4-10) | moderate | Would direct attention to the wrong aisle end; all candidates are within 1.6 K |
| 9.8 % (browser) against 10.4 % (SST 2×) | minor | Below the verdict threshold difference; does not change a decision on its own |
| Fan-wall pressure (+2–3.7 Pa at R1-01, R2-01, R3-01, temperatures within 0.25 K) | minor | Rack airflow is fixed in both models; a symptom of the jet distribution, not a thermal driver |
| Formal non-convergence (0.115 K plateau) | minor for V1 | Plateau amplitude 0.13 K; affects A3 at the 0.01 K level only |

## 6. Fan wall discharge (identical in both models)

| | Browser | OpenFOAM |
|---|---|---|
| Running units | FWU-1–3, 10 m³/s each, area 7.96–7.99 m² (Standard 7.5–7.8 m², bottom at 0.1 m) | same boxes, 7.92 m² (Standard 7.70 m²) |
| Profile, direction | uniform, normal to the wall | uniform (`flowRateInletVelocity`), normal |
| Velocity / momentum flux per unit | 1.263 m/s, 15.2–15.3 N (Standard 1.299 m/s) | 1.263 m/s, 15.1 N, within 1 % |
| Standby FWU-4 | wall | wall |
| Inlet turbulence | none transported | k from 5 % intensity, ε from 0.1 m mixing length |

Jet at x = 2.25 m, flow beyond the running span (y > 10.8 m): browser 5.51 (orig) / 4.54 (fix) m³/s against
OpenFOAM 3.3–3.4 (Quick); Standard 4.39 / 3.09 against 1.65. Lateral spread σ 3.61 / 3.45 m against 3.15 m.

## 7. Local airflow distribution and the far-end circulation

Fan-wall feed into each cold aisle (x = 3 m plane, z ≤ 2.2 m, m³/s; cvbox, identical surfaces):

| | Row 1 aisle | Central aisle | Row 4 aisle | Central aisle, far-end net inflow | Row 4 aisle, far-end net flow |
|---|---|---|---|---|---|
| Browser Quick orig | 5.18 | 6.44 | 4.89 | **+2.08** (in) | **−0.53** (out) |
| Browser Quick fix | 4.91 | 6.64 | 4.28 | +1.58 (in) | −0.86 (out) |
| OpenFOAM k-ε 4× | 5.13 | 7.55 | 4.14 | +0.14 | **+1.57** (in) |
| OpenFOAM SST 2× | 4.69 | 7.03 | 4.02 | +0.01 | +1.93 (in) |
| OpenFOAM SST 4× | | | 3.66 | | +2.74 (in) |
| Browser Standard orig / fix | | | 4.83 / 3.96 | | −0.82 / −0.18 (out) |
| OpenFOAM Standard 2× | | | 3.06 | | +2.39 (in) |
| Browser Fine orig / fix | | | 4.75 / 3.75 | | −0.95 / −0.34 (out) |

The two models circulate in opposite directions around the far end of the hall:

- **Browser:** the row-4 aisle is overfed from the fan wall and spills out of its far end; the air passes along the
  end passage and re-enters the underfed central aisle from its far end (1.6–2.1 m³/s at 20.4–20.7 °C).
- **OpenFOAM:** the central aisle is fed entirely from the fan wall. The row-1 aisle's surplus (1.6 m³/s net out of
  its far end) runs along the end passage past hot-aisle doors 4 and 8 and into row 4's far end at 21.9 °C
  (k-ε 4×; 21.0 °C SST 2×). The end passage is about 0.8 Pa above the far third of row 4's aisle in OpenFOAM,
  against 0.25 Pa in the browser.

Evidence on the cause (existing results only):

- It is a momentum and supply-split difference: the jet spreads more laterally in the browser (σ 3.45–3.61 against
  3.15 m), feeding row 4 at low level (fan-end region inflow from y < 10.8: 4.52 browser against 3.12 m³/s
  k-ε 4×) instead of from above (0.50 against 1.87 m³/s).
- The Chen correction moves the fan-end split towards OpenFOAM (3.37 from the side, 1.42 from above), but the
  far-end net outflow grows (0.53 → 0.86 m³/s) because more air descends into the aisle's far third from above.
  Correcting heat diffusion would not be expected to change this; buoyancy is not the driver either (SST has half
  the row-4 heat of k-ε, yet a larger back-feed).
- Resolution: the corrected browser's far-end net outflow is 0.86 (Quick), 0.18 (Standard) and 0.34 m³/s (Fine);
  the original's 0.53, 0.82 and 0.95. Refinement does not reverse the direction in either build. The far-end
  difference is therefore not a browser resolution effect.

## 8. Geometry consistency

| Item | Quick export | Standard export | Effect |
|---|---|---|---|
| End doors | 0.5–0.6 m, x 2.5–3.0 and 9.0–9.6 | 0.3 m, x 2.7–3.0 and 9.0–9.3 | geometry (grid snapping), same in both models of a grid |
| Passage to the end wall | 0.6 m | 0.9 m | geometry |
| Door K | 3713 / 4170 | 2321 | geometry: the same physical leakage area on a different mesh door area |
| Leakage area | 3.12 m² | 3.12 m² | preserved |
| FWU bottom | 0 | 0.1 m | geometry; raises the jet slightly |
| Row-1 aisle width | 2.2 m | 2.4 m | geometry |

Between the two models of one grid, the geometry is identical (same boxes, same K, same areas); the Standard-
against-Quick difference (2.43 against 0.93–1.01 K) combines the geometry differences above with the solver
differences, and the Standard 2× OpenFOAM reference is one refinement level only.

## 9. Chen eddy-viscosity correction (diagnostic build)

**Change.** `chen_zero_equ_model.c` takes the third velocity component from `var[Z]` (the z coordinate) instead of
`var[VZ]`; the same line is in the upstream source. Diagnostic build `ffd/wasm/chen_patched.c` with
`-DFFD_CHEN_W_FIX` (vendored source untouched; `ffd/build.mjs` uses the patched copy, which without the flag is
byte-for-byte the original behaviour). Nothing else changed.

**Proof it is compiled and executed.** Production `public/airflow/ffd.wasm` and the original diagnostic build give
bit-identical fields on three test scenarios; the corrected build differs. `ffd_chen_which()` reports the variant.
Unit tests (`tests/chen.test.ts`, 4 tests, pass): stationary air gives ν_t = 0; ν_t = a·l·√(u²+v²+w²) for
several vectors in the corrected build; the original build ignores w and uses z.

| | Quick orig → fix | Standard orig → fix | Fine orig → fix |
|---|---|---|---|
| Peak rack °C | 21.30 (R3-10) → 20.87 (R2-10) | 21.43 (R3-10) → 21.17 (R2-10) | 21.63 (R2-10) → 21.42 (R2-10) |
| Peak server °C | 21.63 → 21.26 | 21.79 → 21.65 | 22.15 (R2-10) → 22.20 (**R4-01**) |
| Worst recirc. / bypass % | 9.8 / 8.4 → 6.8 / 8.3 | 10.7 / 8.9 → 8.9 / 8.7 | 11.9 / 9.2 → 10.6 / 9.0 |
| Recirculation verdict | pass → pass | **check → pass** | check → check |
| ν_t fan zone / aisles / hall m²/s | 0.063 / 0.044 / 0.065 → 0.024 / 0.022 / 0.026 | 0.060 / 0.043 / 0.063 → 0.022 / 0.021 / 0.024 | 0.060 / 0.045 / 0.064 → 0.023 / 0.022 / 0.025 |
| Rack ΔP mean (range) Pa | −2.07 (−4.26…−0.76) → −1.90 (−4.45…−0.61) | −2.99 (−5.30…−1.72) → −2.76 (−5.42…−1.58) | −3.46 (−5.99…−2.17) → −3.31 (−6.35…−2.09) |
| Heat / imbalance | 1.000 / 4e-7 both | 1.000 / 7e-7 both | 1.000 / 1.0001, 3e-7 both |
| Steps / runtime (one core) | 1550 / 33 s → 1600 / 22 s | 2100 / 261 s → 2250 / 180 s | 2850 / 1218 s → 3050 / 1009 s |
| Row 4 rack inlets °C | 20.66–20.73 → 20.71–20.77 | 20.75–20.97 → 20.74–21.02 | 20.79–21.12 → 20.78–21.22 |
| Jet beyond span / σ | 5.51 / 3.61 → 4.54 / 3.45 | 4.39 / 3.39 → 3.09 / 3.12 | 4.14 / 3.35 → 2.70 / 3.05 |

There is no Fine OpenFOAM reference, so the Fine runs are reported browser-only (no A1–A9 pair). Browser grid
sensitivity: peak server inlet Quick → Fine +0.52 K (original) and +0.94 K (corrected), above the plan's 0.5 K rule:
the browser peak is itself resolution-limited on the Quick grid. With the correction on the Fine grid the hottest
server moves to row 4 (R4-01), the side OpenFOAM identifies.

Improvements: airflow split and jet spread towards OpenFOAM; A1 maximum and A7 lower in every pair; Standard A1 now
passes. Regressions: peak and recirculation gaps grow in every pair; a new critical A8 on Standard. The correction
also lowers turbulent heat diffusion about 2.6×, because the browser's temperature equation uses the same ν_t.

**Wall distance (reviewed separately, not corrected).** The y upper bound uses the last cell centre
(`y[IX(i,jmax,k)]`, 12.9 m on Quick) where x and z use the wall nodes (`imax+1`, `kmax+1`). On Quick, l differs in
391 cells and is zero along the whole j = jmax layer (198 cells, ν_t = 0) against the y = 13.2 m wall, which is the
outer wall of row 4's aisle. Judged a typo. Not combined with the w correction; a separate diagnostic if approved.

## 10. Row 4 cold aisle: local mass and energy balance

Control volume x 3–9 m, y 10.8–13.2 m, z 0–2.2 m; identical faces in every model (`verification/openfoam/cv4.ts`).
Rack demand 6.91 m³/s in all models. Inflow / outflow m³/s, mass-weighted inflow temperature, heat carried in.

| Model | Fan-wall end | Far end | Top | Rack-face T | Heat in | Mass / energy residual |
|---|---|---|---|---|---|---|
| Browser Quick orig | 4.89 / 0, 20.07 °C | 0.18 / 0.71 | 2.54 / 0, 20.01 °C | 20.05 °C | 0.45 kW | 0 / 0 |
| Browser Quick fix | 4.28 / 0, 20.07 °C | 0.18 / 1.03 | 3.53 / 0.04, 20.12 °C | 20.11 °C | 0.97 kW | 0 / 0 |
| OpenFOAM k-ε 4× | 4.14 / 0, 20.35 °C | 1.58 / 0.01, 21.67 °C | 1.61 / 0.56, 20.80 °C | 20.78 °C | 7.24 kW | −2.3 % / −0.85 kW |
| OpenFOAM SST 2× | 4.02 / 0, 20.16 °C | 1.96 / 0.03, 20.69 °C | 1.63 / 0.96, 20.24 °C | 20.39 °C | 3.54 kW | −4.1 % / −0.66 kW |
| Browser Standard orig | 4.83 / 0, 20.21 °C | 0.22 / 1.04 | 3.07 / 0.07, 20.07 °C | 20.16 °C | 1.48 kW | 1.6 % / 0.05 kW |
| Browser Standard fix | 3.96 / 0, 20.22 °C | 0.59 / 0.77 | 3.59 / 0.32, 20.20 °C | 20.24 °C | 2.12 kW | 2.1 % / 0.12 kW |
| OpenFOAM Standard 2× | 3.06 / 0, 20.36 °C | 2.46 / 0.06, 21.53 °C | 1.29 / 0.31, 20.92 °C | 21.08 °C | 9.29 kW | −6.9 % / −1.95 kW |
| Browser Fine orig | 4.75 / 0, 20.26 °C | 0.25 / 1.20 | 3.26 / 0.15, 20.11 °C | 20.22 °C | 2.05 kW | 0 / 0.00 kW |
| Browser Fine fix | 3.75 / 0, 20.30 °C | 0.62 / 0.96, 20.42 °C | 4.01 / 0.51, 20.24 °C | 20.32 °C | 2.89 kW | 0.1 % / −0.03 kW |
| OpenFOAM SST 4× | 3.66 / 0, 20.18 °C | 2.90 / 0.17, 20.60 °C | 1.52 / 1.20, 20.15 °C | 20.36 °C | 3.24 kW | −2.8 % / −0.10 kW |

- Containment leakage reaching the aisle: the aisle has no containment surface of its own. Hot → cold leakage through
  the adjacent zones (panel 6, doors 7 and 8) is 0.11–0.20 m³/s in every model (browser 0.106, OpenFOAM k-ε 4× 0.145
  m³/s) and cannot explain the difference.
- Rack-gap airflow: none in either flow field. Blanking is a uniform +0.63 K applied after the solve, identical in both.
- Diffusion across the control-volume faces is negligible in both models (≤ 0.06 kW): the heat reaches the aisle by
  advection, but the advected air was warmed upstream (section 11).
- OpenFOAM residuals are an interpolation limit: the closure artifacts hold no polyMesh, so the refined-cell
  pairs either side of each plane are averaged instead of using the solver's face fluxes. Section 15 removes this.
- Reverse flow in the far third of the aisle: browser 6/72 (orig), 8/72 (fix) cells on Quick, 71/504 and 99/504 on
  Standard, 207/1440 and 278/1440 on Fine; OpenFOAM 66 % (k-ε 4×), 75 % (SST 2×), 80 % (Standard 2×) of refined cells. The browser does not capture
  the far-end back-feed.

## 11. Thermal model equivalence

The thermal models are **not equivalent**. Mechanism by mechanism:

| Mechanism | Browser | OpenFOAM | Same? |
|---|---|---|---|
| Advective heat through leakage openings | leakage air crosses the zero-thickness panel face at the resistance-limited velocity and carries its upwind temperature | leakage air crosses the porous zone (superficial velocity) and carries h, `linearUpwind` | yes in principle; leakage flows agree within 0.04 m³/s per zone |
| Turbulent heat diffusion through the containment | **none**: diffusion coefficient set to zero on every face with a resistance (`ffd_wasm.c`, temperature step) | **full**: α_t = ρ ν_t / Pr_t in every porous cell; ν_t inside the zones 0.020–0.028 m²/s (k-ε 4×), 0.008–0.013 (SST 4×), higher than the hall mean (0.016 / 0.007) | **no** |
| Equivalent conductance of a panel zone | 0 W/m²K | ρ c_p ν_t / L = 40–72 W/m²K (k-ε 4×), 19–32 W/m²K (SST 4×); L = 0.47–0.6 m | **no** |
| Heat crossing the containment by diffusion | 0 | 19.7 kW (k-ε 4×; 23.9 k-ε 2×, 11.0 SST 2×, 7.7 SST 4×, 27.3 Standard 2×) of 400 kW | **no** |
| Molecular heat diffusion | not included in the Chen temperature coefficient (ν_t only) | α = μ/(ρ Pr) = 2.1e-5 m²/s, Pr 0.71 | differs, negligible (ν_t/α ≈ 1,000) |
| Solid panel conduction | not represented (adiabatic) | not represented (the zone is fluid) | same (absent in both). A real single-sheet panel is of order 2–6 W/m²K including surface films (estimate, not measured), i.e. about 10–30× below OpenFOAM's zone conductance and above the browser's zero |
| Turbulent Prandtl number | effectively 1: `prob.Prt 0.9` is read but not used; the temperature coefficient is ν_t | 1.000 (measured: α_t / (ρ ν_t) = 1.000 in every cell) | yes |
| Effective thermal diffusivity in the open hall | ν_t: 0.065 (orig) / 0.026 (fix) m²/s hall mean | ν_t: 0.016 (k-ε 4×), 0.006 (SST 2×) | differs (turbulence models) |
| Rack and wall boundaries | adiabatic walls; rack back = front average + 12 K; FWU 20 °C | same | yes |

Why it matters for row 4 (OpenFOAM k-ε 4×, diffusive / convective kW per zone): door 8 2.23 / +0.32 feeds the
far-end back-feed (3.2 kW carried in), panel 6 2.13 / −2.03 feeds the air above the aisle (1.55 kW), door 7 2.56 /
+0.03 feeds the fan-wall-end inflow (1.73 kW). The 6.9 kW diffused through these three zones matches the 6.4–7.2 kW
entering the aisle. SST, with half k-ε's eddy viscosity, puts half the heat into the aisle (3.5 kW). OpenFOAM's
row-4 temperature therefore follows its own turbulent diffusivity inside a zone that physically is a 95 % solid
sheet. This is the leading explanation; it is a correlation until the controlled run of section 15 isolates it.

## 12. Recirculation: three different quantities

| Quantity | Definition | Browser Quick orig / fix | OF k-ε 4× | OF SST 2× | Browser Std orig / fix | OF Std 2× |
|---|---|---|---|---|---|---|
| Temperature-derived index, worst server | (T_in − T_sup)/(T_in + ΔT − T_sup), `metrics.ts`, used in the verdict | 9.8 / 6.8 % | 15.7 % | 10.4 % | 10.7 / 8.9 % | 17.4 % |
| Temperature-derived index, rack mean | same, 40 rack inlets | 5.5 / 5.4 % | 7.3 % | 6.0 % | 6.0 / 5.8 % | 8.6 % |
| of which the blanking assumption | fixed +0.63 K at every server inlet (5 % rack-internal recirculation) | 5.0 % | 5.0 % | 5.0 % | 5.0 % | 5.0 % |
| of which room-level | remainder | 0.5 / 0.4 % | 2.3 % | 1.0 % | 1.0 / 0.8 % | 3.6 % |
| Actual reverse airflow through the containment | hot → cold leakage, all 8 zones, m³/s (% of 27.6 m³/s rack flow) | 0.190 / 0.156 (0.7 / 0.6 %) | 0.252 (0.9 %) | 0.215 (0.8 %) | 0.337 / 0.299 (1.2 / 1.1 %) | 0.315 (1.1 %) |
| Reverse flow at aisle ends (SST 4×: +2.74; hot → cold leakage 0.234) | net far-end inflow into row 4's aisle, m³/s | −0.53 / −0.86 (outflow) | +1.57 | +1.93 | −0.82 / −0.18 | +2.39 |
| Exhaust-air re-entry | share of rack-inlet air that left a rack exhaust (tracer) | not measured | not measured | | | |

The temperature-derived index is not a measure of airflow. In the browser the room-level index (0.4–1.0 %) matches
the actual hot → cold leakage (0.6–1.2 %): heat reaches the inlets with exhaust air. In OpenFOAM k-ε the room-level
index (2.3–3.6 %) is 2.5–3.2× the actual leakage (0.9–1.1 %): most of the inlet heating there arrives without
exhaust air mass, consistent with diffusion through the porous zones. SST, with half the zone diffusivity, is at
1.3× (1.0 against 0.8 %). Exhaust-air re-entry needs a passive tracer; section
15 adds one to OpenFOAM. A browser tracer would need a diagnostic build (FFD's species slot Xi1); not done.

## 13. Sampling and thermal boundary conditions

- Same sampling in both models: area-weighted first fluid cell in front of each rack, plus the 0.63 K blanking rise
  (`summarise()` applied to both fields).
- OpenFOAM's own rack-face patch averages differ from the mapped first cells by +0.07 K on average (k-ε 4×; up to
  +0.33 K at R4-01, +0.14 K at R4-10); R4-10 is the hottest rack by either method. Sampling does not suppress the
  row-4 rise.
- Thermal boundary conditions are equivalent (section 11, last row). They do not suppress local increases.

## 14. The five questions

1. **Standard 2.43 K against Quick 0.93–1.01 K.** The Standard reference is one refinement level (2×) only, and the
   Standard export has different snapped geometry (0.3 m end doors with K 2321, 0.9 m end passage, FWU raised 0.1 m).
   OpenFOAM's far-end back-feed into row 4 is larger on Standard (2.46 m³/s at 21.5 °C, 9.3 kW into the aisle),
   while the browser's row-4 inlets barely change. Not separable further without a Standard 4× reference.
2. **Where the recirculation underprediction is concentrated.** Row 4's far end (R4-07 to R4-10) and R4-01: up to
   +1.58 K (k-ε 4×) and +1.76 K (Standard 2×). Row 3 within 0.3 K.
3. **Why refined OpenFOAM makes row 4 hottest.** It is fed partly from the far end with air warmed in the end
   passage next to doors 4 and 8, and from above with air warmed next to panel 6; both by turbulent diffusion through
   porous zones (section 11) and by the opposite far-end circulation (section 7).
4. **Fan-wall pressure.** +2–3.7 Pa at R1-01, R2-01, R3-01 with temperatures within 0.25 K. No direct thermal effect
   (rack airflow is fixed); it is a symptom of the jet distribution.
5. **False PASS under reduced cooling.** Possible. The browser does not reproduce the far-end back-feed or warm
   replacement air; with less supply, OpenFOAM's back-feed would grow, and the browser would keep reporting near-
   supply inlets at row 4. The FWU failure comparison (section 16) tests this directly.

## 15. Controlled diagnostic proposal (approved and run 2026-12-20: results in `airflow-openfoam-v1-panel-diagnostic.md`)

As run, the zone names are `panel_1`–`panel_8` (read from the exported fvOptions), an SST zero-diffusion job (P6)
was added for symmetry, and the 4× job is P7. The code below is the proposal as approved.

### Purpose
Establish whether the remaining thermal disagreement originates from turbulent heat diffusion through the solid part
of the containment representation, by removing only that mechanism in OpenFOAM.

### Physical justification
A containment panel in V1 is 95 % solid (5 % open area, C_d 0.61). In OpenFOAM it is a fluid slab 0.47–0.6 m thick
in which k-ε generates turbulence (ν_t 0.020–0.028 m²/s, above the hall mean), so heat diffuses through the full
slab as if it were open air. Through the solid part, the physical heat path is conduction through a thin sheet,
which neither model represents and which is an order of magnitude smaller (section 11). Through the open part, heat
crosses with the leakage air, which both models carry by advection.

### Implementation (verification-only; exporter and browser unchanged)
A new `verification/openfoam/variant.sh` option, `panelalpha`, adding one `coded` function object to `controlDict`:

```
panelAlphat
{
    type            coded;
    libs            (utilityFunctionObjects);
    name            panelAlphat;
    codeExecute
    #{
        volScalarField& at = mesh().lookupObjectRef<volScalarField>("alphat");
        // open fraction of each zone's mesh cross-section, from the exporter's own K:
        // phi = 1 / (Cd (sqrt(K) + 1)), Cd 0.61
        const wordList  zones({"panel_1","panel_2","door_3","door_4","panel_5","panel_6","door_7","door_8"});
        const scalarList phi ({0.0500, 0.0500, 0.0265, 0.0265, 0.0500, 0.0500, 0.0250, 0.0250});
        forAll(zones, z) { for (const label c : mesh().cellZones()[zones[z]]) at[c] *= phi[z]; }
        at.correctBoundaryConditions();
        Info<< "panelAlphat: zone alphat scaled" << endl;
    #};
}
```

- `buoyantSimpleFoam` recomputes α_t from ν_t in `turbulence->correct()` at the end of each iteration; function
  objects execute at the start of the next iteration, before the energy equation. The scaling therefore applies to
  every energy solve, and only there.
- Momentum, k and ε are untouched: the Darcy–Forchheimer coefficients, the leakage area, ν_t and the advection
  scheme stay as exported. The airflow resistance is therefore preserved exactly; any change in flow comes only
  through buoyancy and is reported.
- Molecular conductivity of air stays (physical, negligible).
- The factor is the open fraction implied by the exporter's existing K values (5 % for panels; 2.5–2.65 % for the
  end doors, whose mesh area exceeds the physical door). No thermal property is chosen or adjusted.
- Bracket (same run set, one extra job): factor 0 (zones adiabatic, as the browser). Both are geometric limits,
  not fits; neither is selected for agreement. Real panel conduction would lie between them and is not added
  (it would require material data; not chosen).

### Native fluxes and exhaust tracer (for this and all later OpenFOAM runs)
A `fluxes` variant option, used in every job:
- Upload `constant/polyMesh` with the final time directory (about 100 MB uncompressed at 4×), so control-volume
  balances use the solver's own face mass flux `phi` instead of interpolated cell pairs.
- At each write, a `coded` function object writes the discretised convective energy flux
  `fvc::flux(phi, he, "div(phi,h)")` and the diffusive flux `fvc::interpolate(alphaEff)*fvc::snGrad(he)*magSf`
  as surface fields. A new offline script sums them over any set of mesh faces (the row-4 planes are mesh face
  planes at every refinement level). Mass and energy residuals then reflect the solver, not the post-processing.
- A passive exhaust tracer s solved in the same function object with the same face diffusivity as the energy
  equation (including the `panelalpha` scaling): s = 1 at the rack backs, 0 at the FWUs, zero-gradient at outlets
  and walls. Mean s on each rack front is the exhaust-air re-entry, reported beside the temperature-derived index.

### Runs (one manual workflow dispatch; parallel jobs)
| Job | Mesh / model | Start | Change |
|---|---|---|---|
| P0 | Quick, k-ε | from zero, 50 iterations | smoke test: scaling logged, flux and tracer fields written |
| P1 | Quick 2×, k-ε | round-2 fields at 6000, +1000 it. | baseline with native fluxes and tracer |
| P2 | Quick 2×, k-ε | same start | `panelalpha` (open fraction) |
| P3 | Quick 2×, k-ε | same start | bracket: factor 0 |
| P4 / P5 | Quick 2×, SST | round-2 fields at 6000 | baseline / `panelalpha` |
| P6 (conditional) | Quick 4×, k-ε | closure fields at 6328 | `panelalpha`, only if P2 changes any rack inlet by more than 0.5 K (mesh rule) |

All runs use the existing convergence requirements, the solver time budget and restart safeguards; the comparison
uses the unchanged A1–A9 criteria and is reported with both browser builds (original and Chen-corrected).

### What the result will mean
- Row-4 inlets fall towards the browser and the far-end inflow temperature drops towards supply: the containment
  diffusion is the thermal cause.
- They do not: the cause lies elsewhere (the far-end circulation of section 7, or sampling at the mesh level).
- Either way, the far-end flow direction is evaluated separately; it is not expected to follow from the thermal
  change.

## 16. Next verification priority after this diagnostic: FWU failure comparison

Unchanged from the earlier proposal: constant total airflow (30 m³/s; {1,2,3}, {2,3,4}, {1,3,4} separated,
{1,2,4} adjacent gap) to isolate the spatial distribution, then reduced capacity without standby (20 m³/s; {2,3},
{1,3}, {1,2}). Quick 2× k-ε and SST references, 4× where the mesh rule requires it.

## 17. Recommendation

Do not proceed to V2–V9 yet. V1 is not formally counted, and the two open mechanisms (containment heat diffusion,
far-end circulation) both act at aisle ends, which is exactly where the failure scenarios move the hotspots. The
controlled diagnostic of section 15 is one dispatch of parallel jobs, mostly restarted from existing fields, and
decides whether the OpenFOAM reference itself needs a more physical containment representation before it is used
to judge the browser.

## Appendix A. Rack inlets with matching IDs (°C, including the blanking rise)

See `tests/tmp/cc/racktable2.md` for all 40 racks (local). Row 4:

| Rack | Browser Quick orig | Browser Quick fix | OF k-ε 4× | OF SST 2× | Browser Std orig | Browser Std fix | OF k-ε Std 2× |
|---|---|---|---|---|---|---|---|
| R4-01 | 20.73 | 20.76 | 21.41 | 21.02 | 20.97 | 21.02 | 22.02 |
| R4-02 | 20.71 | 20.77 | 21.11 | 20.89 | 20.85 | 20.97 | 21.25 |
| R4-03 | 20.70 | 20.76 | 20.93 | 20.76 | 20.80 | 20.96 | 21.05 |
| R4-04 | 20.69 | 20.75 | 20.87 | 20.72 | 20.77 | 20.92 | 20.92 |
| R4-05 | 20.68 | 20.73 | 20.99 | 20.79 | 20.76 | 20.87 | 21.38 |
| R4-06 | 20.67 | 20.72 | 21.16 | 20.84 | 20.75 | 20.82 | 21.64 |
| R4-07 | 20.67 | 20.71 | 21.40 | 20.93 | 20.75 | 20.78 | 21.90 |
| R4-08 | 20.67 | 20.72 | 21.55 | 21.12 | 20.75 | 20.75 | 22.11 |
| R4-09 | 20.66 | 20.73 | 21.74 | 21.33 | 20.75 | 20.74 | 22.24 |
| R4-10 | 20.66 | 20.73 | 22.24 | 21.39 | 20.76 | 20.86 | 22.52 |
| R3-10 | 21.30 | 20.86 | 21.20 | 20.93 | 21.43 | 20.97 | 21.15 |
| R2-10 | 21.05 | 20.87 | 21.36 | 20.86 | 21.42 | 21.17 | 21.58 |
