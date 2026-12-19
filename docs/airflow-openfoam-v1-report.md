# OpenFOAM verification, case V1 (normal operation): investigation report

Written 2026-12-19/20 on branch `airflow-engineering`. Development document, nothing here is published.
The acceptance criteria are those of `airflow-openfoam-verification-plan.md` section 6, unchanged. No correction,
calibration factor or change to the browser solver or to the exporter has been made during this investigation;
the only exporter change (fix 1, mass flow rates, commit 2b11da2) was made before it.

All runs: synthetic default hall (40 racks, 400 kW, three 10 m³/s fan wall units, hot aisles enclosed, leakage
5 %), OpenFOAM v2606 (openfoam.com) on GitHub-hosted Ubuntu 24.04 runners, `buoyantSimpleFoam`, Boussinesq
air. Workflow `.github/workflows/openfoam-verify.yml`, scripts in `verification/openfoam/`. Runs 50531508150
(round 1) and 50532496302 (round 2); artifacts hold every log, field and comparison.

## 1. Summary

| | Finding |
|---|---|
| Original gap | OpenFOAM on the browser's own Quick grid: peak inlet 31.48 °C against 21.63 °C (9.84 K), worst-rack recirculation 41.9 % against 9.8 % (32.1 points). |
| Cause | **The OpenFOAM reference on the browser's grid is not mesh-resolved at the containment panels.** Each porous panel and end door is one cell thick. On a collocated finite-volume grid a one-cell porous zone passes only about 40 % of the leakage its own pressure difference implies; refined to two cells across, it passes the same leakage as the browser. Shown on two independent grids (Quick and Standard). |
| Not the cause | The exporter's geometry and boundary values (identical in both models, section 3), numerical diffusion (OpenFOAM first-order upwind lowers the peak by only 1.9 K, towards the browser), and the turbulence model on the coarse mesh (SST and k-ε give the same 31.5 °C). |
| After refinement | Peak gap closed by 88 % (k-ε 2×), 91 % (k-ε 4×) and 97 % (SST 2×); recirculation gap by 81 %, 83 % and 98 %. Remaining on the finest mesh (k-ε 4×): peak +0.93 K, recirculation +5.5 points, the far-end rack of row 4 1.5 K warmer than in the browser, a 2–3.7 Pa pressure difference at the fan-wall end of the aisles, and the recirculation verdict (browser PASS, OpenFOAM CHECK). |
| Numerical convergence | Not formally met by any run (residual or 0.05 K drift requirement missed). The k-ε 2× and 4× runs are practically steady (drift 0.005 and 0.11 K); SST oscillates. Section 2. |
| Mesh sensitivity | OpenFOAM k-ε, Quick 2× → 4×: peak −0.28 K, recirculation −0.6 points, panel leakage +2 %. Inside the plan's 0.5 K rule: the k-ε reference is approaching mesh independence (one step; not proven). SST and the Standard grid have one refinement only. Section 6. |
| Engineering agreement | Thermal verdict agrees on every resolved mesh (all inlets 4.8 K or more below 27 °C). The recirculation verdict differs on the Quick grid (k-ε 15.3 % against 9.8 %) and agrees on the Standard grid (both CHECK). No refined difference would change an early-stage design decision; one moderate item (recirculation at aisle ends) needs investigation. Section 8. |
| Formal outcome | V1 is **not counted** under the plan: no run meets every convergence requirement. Read informally, the finest resolved reference is a "disagree" on A8 (recirculation) with A4, A6 and A7 also missed. |

## 2. Convergence (plan section 6 requirements)

Requirements: residual controls met (p_rgh, U, k, ε/ω 1e-4; h 1e-5), peak and every rack inlet changing by
less than 0.05 K over the last 500 iterations, A9 met.

| Run | Cells | Final initial residuals (p_rgh / h / k) | Residual controls | Rack-inlet drift, last 500 it. | A9 heat / mass | Status |
|---|---|---|---|---|---|---|
| k-ε, Quick (base) | 4,410 | 4.6e-3 / 1.6e-4 / 1.2e-3 | no (flat from it. 1000) | 0.21 K (R3-10 swings 0.39 K around a stable mean) | 0.998 / 2e-6 | not converged: periodic |
| SST, Quick | 4,410 | 2.2e-2 / 1.9e-3 / 4.4e-3 | no | 1.46 K | 1.000 / 5e-6 | not converged: periodic |
| k-ε upwind, Quick | 4,410 | 1.0e-4 / 7.5e-6 / 5.5e-5 | **yes** (it. 611) | 2.2 K (includes start-up) | 0.998 / 1e-7 | residuals met, drift not met |
| k-ε, Quick 2× | 35,280 | 1.9e-4 / 3.4e-6 / 7.2e-5 | no (p_rgh 1.9e-4) | **0.005 K** | 0.998 / 2e-7 | practically steady; p_rgh 2× above its control |
| SST, Quick 2× | 35,280 | 7.3e-3 / 8.0e-5 / 1.3e-3 | no | 0.19 K | 0.998 / 1e-5 | not converged: periodic |
| k-ε, Standard | 22,552 | 1.8e-3 / 2.5e-4 / 5.5e-4 | no | 0.33 K | 0.999 / 2e-6 | not converged |
| k-ε, Standard 2× | 180,416 | 1.0e-4 / 6.2e-6 / 3.7e-5 | **yes** (it. 4462) | 0.14 K | 0.998 / 3e-8 | residuals met, drift not met |
| k-ε, Quick 4× | 282,240 | 1.2e-4 / 5.7e-6 / 4.5e-5 | no (p_rgh 1.2e-4, still falling: 2.2e-4 at it. 5000) | 0.11 K | 0.998 / <1e-7 | practically steady; residuals and drift slightly outside |

- The residual stagnation on the coarse meshes is a periodic oscillation, not divergence: mass and heat close
  to 0.2 % in every run, and the rack inlets swing around a stable mean. Steady SIMPLE has no steady fixed point
  to reach there; this is itself a symptom of the under-resolved panels (the oscillation disappears with
  refinement for k-ε).
- Because the steady solution oscillates, every comparison uses fields averaged over the second half of the
  iterations (`fieldAverage`, from iteration 3000). This is an averaging of the reported solution, not a change
  to the criteria; the drift figures above are on the instantaneous rack-face averages.
- Laminar steady runs diverge within 3 iterations and are not meaningful for this flow; not used.
- **Strictly, no run meets all three requirements.** The k-ε 2× run is closest (drift 100× below the limit,
  p_rgh residual 1.9e-4 against 1e-4). Transient (`buoyantPimpleFoam`) runs would settle whether SST's
  oscillation is physical unsteadiness; not run (no additional scenarios at this stage).

## 3. Physical model equivalence

| Item | Browser | OpenFOAM export | Equivalent? |
|---|---|---|---|
| Hall | 10.2 × 13.2 × 4 m | same, `blockMesh` on the browser grid lines | yes |
| Grid | Quick 18 × 25 × 11 (Standard 34 × 44 × 17), staggered | same cells, collocated | numerics differ (by design) |
| Racks | 40 solid boxes 0.6 × 1.4 × 2.2 m (snapped) | same boxes removed from the mesh (`subsetMesh`) | yes |
| Rack airflow | 0.691 m³/s each, front sink and back source | mass flow 0.828 kg/s each (fix 1), same faces | yes |
| Rack heat / ΔT | 10 kW, back = front average + 12 K | `outletMappedUniformInlet`, back = front average + 12 K | yes |
| Fan wall units | 3 × 10 m³/s, 20 °C, 23.76 m² (1.26 m/s) | 3 mass-flow patches 7.92 m² each, 20 °C | yes |
| Returns | 2 × 7.2 m² hot-aisle ceiling, p = 0 | 2 patches, same boxes, fixed p_rgh | yes |
| Containment panels | porous faces, K per face = K/2, quadratic loss, faces along a panel closed | Darcy-Forchheimer cell zones, f = K/L across, d = 1e8 along | resistance equal (ΔP = ½ρKU² for both); representation differs (section 5) |
| Leakage | φ 5 %, C_d 0.61, open area 3.12 m²; K 1010 (panels over rack backs), 3713 / 4170 (end doors) | same K values | yes |
| Blanking gaps | 5 % internal recirculation, +0.63 K at the server inlet, applied in `summarise()` | same post-processing applied to the OpenFOAM field | yes |
| Heat through panels | **none**: panel faces carry no turbulent heat diffusion (browser README, 2026-12-18 item 4) | turbulent diffusion through the porous cells (α_t up to 0.04 kg/m·s) | **no**: physical-model difference, quantified in section 5 |
| Buoyancy / air | Boussinesq, β 0.00334 1/K, ρ 1.1988 kg/m³, ν 1.5e-5 m²/s | Boussinesq, ρ₀ 1.1988, β = 1/T_ref, μ 1.81e-5, Pr 0.71 | yes |
| Turbulence | Chen zero-equation (algebraic eddy viscosity) | k-ε and k-ω SST (both retained) | models differ (by design) |
| Time | transient FFD run to steady state | steady SIMPLE, second-half averaged | differs (section 2) |
| Sampling | rack inlet = front-face average; server inlet per position; recirculation = (T_in − T_sup)/(T_in + ΔT − T_sup), worst rack; bypass from return temperature | OpenFOAM cell centres mapped to the browser cells (exact on the browser grid, averaged per browser cell on refined meshes); **the browser's own `summarise()` and `engineeringAssessment()` applied to both fields** | yes, identical definitions |

### Discretisation schemes

| | Momentum | Temperature | Turbulence quantities |
|---|---|---|---|
| Browser | semi-Lagrangian trace (first-order interpolation) | first-order upwind fluxes on the projected face velocities, coupled with diffusion in conservative sub-steps | none transported (algebraic) |
| OpenFOAM | `bounded Gauss linearUpwind` (second order) | `bounded Gauss linearUpwind` on h | `bounded Gauss upwind` |

The browser scheme is the more diffusive. Numerical diffusion smears temperature gradients and would *reduce*
a concentrated hot-air recirculation path, not create one. Test: OpenFOAM switched to first-order upwind for U
and h on the same coarse mesh lowered the peak from 31.48 to 29.57 °C and the recirculation from 41.9 to 37.6 %.
Numerical diffusion therefore accounts for at most about 2 K of the 9.8 K, in the direction of agreement, and is
not the cause.

### Mesh refinement preserves the model

Refinement uses `refineMesh` on the `blockMesh` mesh before any zone or patch is selected, and every selection is
a box in metres on the original grid lines, so the refined mesh selects exactly the same geometry:

| | Quick | Quick 2× | ratio | Quick 4× |
|---|---|---|---|---|
| cells | 4,410 | 35,280 | 8 | 282,240 |
| solid (rack) cells removed | 540 | 4,320 | 8 | 34,560 (×64) |
| panel zone cells (1,2,5,6 / 3,4,7,8) | 50 / 55 | 400 / 440 | 8 | 3,200 / 3,520 (×64) |
| fan wall unit faces (1 / 2,3) | 50 / 40 | 200 / 160 | 4 | 800 / 640 (×16) |
| return faces | 30 | 120 | 4 | 480 (×16) |
| rack face faces | 6 | 24 | 4 | 96 (×16) |
| `constant/fvOptions` (K, f, d, zone boxes) | | identical file | | identical file |

Opening areas, rack and panel volumes, panel thickness L, the coefficient f = K/L and hence the panel pressure
drop ½ρKU², and the boundary mass flows are the same on every mesh.

## 4. Hotspot R3-10

Figure: `tests/tmp/v1_sections.png` (generated by `verification/openfoam/plots.mjs`; local file, not committed):
temperature on a fixed 20–35 °C scale with in-plane velocity, at z = 0.18 / 0.92 / 2.02 m and in a vertical
section through R3-10, for the browser, OpenFOAM on the browser grid, and OpenFOAM on the 2× mesh.

- **OpenFOAM, browser grid:** hot cells fill the one-cell end doors and the strip just outside the door
  at x = 9.3–9.9 m (+12 to +20 K) and feed the end of the central cold aisle; R3-10's front profile reads 22.5 °C
  at 0.18 m and 29.2–30.9 °C between 0.55 and 1.28 m. The rack back = front + 12 K coupling makes this
  self-reinforcing.
- **Browser:** no hot strip; R3-10 front 20.3–21.0 °C over the height.
- **OpenFOAM, 2× mesh:** the hot strip is gone; the maps match the browser's pattern; R3-10 is about 21 °C.

### Flow through each leakage path (m³/s, OpenFOAM time-averaged)

Cold → hot is supply air leaking into the hot aisle (bypass); hot → cold is exhaust leaking out (recirculation).

| Panel | Browser c→h / h→c | OF Quick c→h / h→c | OF Quick 2× k-ε | OF Quick 2× SST |
|---|---|---|---|---|
| 1 over rack backs | 0.664 / 0 | 0.244 / 0.023 | 0.604 / 0 | 0.62 net |
| 2 over rack backs | 0.504 / 0 | 0.170 / 0.021 | 0.464 / 0 | 0.41 net |
| 5 over rack backs | 0.533 / 0 | 0.257 / 0.004 | 0.532 / 0 | 0.50 net |
| 6 over rack backs | 0.482 / 0 | 0.148 / 0.002 | 0.514 / 0 | 0.53 net |
| 3 end door (fan-wall end) | 0.164 / 0 | 0.146 / 0.035 | 0.193 / 0.018 | |
| 4 end door (far end) | 0.078 / 0.084 | 0.058 / 0.071 | 0.109 / 0.060 | |
| 7 end door (fan-wall end) | 0.088 / 0.034 | 0.093 / 0.051 | 0.119 / 0.080 | |
| 8 end door (far end) | 0.066 / 0.072 | 0.084 / 0.063 | 0.080 / 0.071 | |
| **Total** | **2.579 / 0.190** | **1.200 / 0.270** | **2.578** (was 2.615) | **2.557** (was 2.573) |
| Standard grid total | 2.720 / 0.337 | 1.180 / 0.395 (Standard) | 2.658 / 0.315 (Standard 2×; was 2.690) | |

Correction (closure report, 2026-12-20): on refined meshes the earlier mapping kept the last refined cell per browser
cell; the cold → hot totals above are recomputed by averaging every refined cell (k-ε 4×: 2.573, was 2.666). The
per-panel refined values in this table are from the earlier mapping (the totals moved by 0.016–0.093 m³/s).

Turbulent heat diffusion through the porous panels in OpenFOAM (not present in the browser by design): 14.6 kW
(k-ε Quick), 4.4 kW (SST Quick), 23.9 kW (k-ε 2×), 11.0 kW (SST 2×), 27.3 kW (k-ε Standard 2×) of 400 kW.

### Local pressure differentials

Panels over the rack backs, hot minus cold side (Pa), and the flow each panel should pass at that difference
(√(2ΔP/ρK) × area) against what it passes:

| Panel | Browser ΔP | OF Quick ΔP | OF Quick: passes / implied | OF 2× ΔP | OF 2×: passes / implied |
|---|---|---|---|---|---|
| 1 | −2.62 | −1.37 | 0.22 / 0.51 | −3.11 | 0.60 / 0.77 |
| 2 | −1.54 | −1.33 | 0.15 / 0.50 | −2.39 | 0.46 / 0.67 |
| 5 | −1.78 | −1.76 | 0.25 / 0.58 | −2.73 | 0.53 / 0.72 |
| 6 | −1.50 | −0.96 | 0.15 / 0.43 | −2.52 | 0.51 / 0.69 |

(ΔP is taken between the cell centres on either side of the zone, so "implied" is approximate; the ratio is
the indicator: about 0.4 on the one-cell zone, about 0.75 on the two-cell zone.)

Rack front-to-back pressure (A7): mean −2.07 Pa browser against −2.92 (Quick), −2.16 (2× k-ε), −2.10 (2× SST);
no sign change anywhere. The remaining misses are the first rack of each row at the fan-wall end (R1-01, R2-01,
R3-01), where OpenFOAM gives 2.0–3.7 Pa more on every mesh and both turbulence models (e.g. R2-01: browser −4.26,
OpenFOAM −6.58 k-ε 2×, −6.65 SST 2×). This is where the 1.26 m/s fan-wall discharge enters the cold aisles; it is
mesh-insensitive and is a model difference in how the supply jet's momentum reaches the aisle end, not a
leakage effect.

## 5. Controlled diagnostics (one change at a time)

| Run | Change from base | Cells | Peak OF (browser) | Peak gap | Recirc OF (browser) | Bypass OF (browser) | A1 max / within 1 K | Panel c→h total |
|---|---|---|---|---|---|---|---|---|
| base | – (k-ε, browser Quick grid) | 4,410 | 31.48 (21.63) | 9.84 K | 41.9 (9.8) % | 19.0 (8.4) % | 7.35 K / 50 % | 1.20 (2.58) |
| upwind | first-order U and h | 4,410 | 29.57 | 7.93 K | 37.6 % | 18.6 % | 5.94 K / 53 % | |
| sst | k-ω SST | 4,410 | 31.60 | 9.97 K | 43.5 % | 19.2 % | 7.94 K / 50 % | 1.15 |
| low leakage | φ 2 % (both models) | 4,410 | 30.81 (20.24) | 10.6 K | | | | |
| no containment | panels removed (both) | 4,410 | 38.20 (38.04) | 0.16 K | 53.7 (55.3) % | | 11.78 K / – | none |
| refine | mesh 2× | 35,280 | 22.85 | 1.22 K | 15.9 % | 12.4 % | 1.61 K / 93 % | 2.62 |
| sst-refine | mesh 2× + SST | 35,280 | 21.89 | 0.26 K | 10.4 % | 12.3 % | 0.73 K / 100 % | 2.57 |
| std | browser Standard grid | 22,552 | 33.85 (21.79) | 12.06 K | 42.3 (10.7) % | 20.7 (8.9) % | 7.84 K / 43 % | 1.18 (2.72) |
| std-refine | Standard grid 2× | 180,416 | 24.22 (21.79) | 2.43 K | 17.4 (10.7) % | 12.9 (8.9) % | 1.76 K / 88 % | 2.69 (2.72) |
| refine2 | mesh 4× | 282,240 | 22.57 | 0.93 K | 15.3 % | 12.9 % | 1.52 K / 95 % | 2.67 |

Reading:

- **Without containment the two models agree on the peak within 0.16 K** (38.20 against 38.04 °C) on the same
  coarse grid. The gap appears only when porous panels are present: the panels are the source.
- **Exporter and boundary conditions:** ruled out by section 3 (same geometry, flows, heat, K) and by the
  no-containment agreement, which uses every export path except the panels.
- **Containment representation / resolution:** the coarse-mesh panels pass 40–45 % of the browser's leakage on
  both the Quick (0.57 m) and Standard (0.30 m) grids. Halving the cells across the panel restores it on both
  (2.62 and 2.69 against 2.58 and 2.72). The defect follows the number of cells across the panel, not the cell
  size: a one-cell porous zone in a collocated solver (momentum interpolation across a single resistive cell)
  under-resolves the pressure jump.
- **Numerical diffusion:** ruled out as the cause (upwind moves 1.9 K towards agreement).
- **Turbulence model:** no effect on the coarse mesh; on the 2× mesh it moves the peak by 0.96 K and
  recirculation by 5.5 points. It is the largest remaining OpenFOAM-side uncertainty.

### How much of the original gap is resolved

Original gap (k-ε, browser Quick grid): 9.84 K peak, 32.1 points recirculation.

| Step | Peak gap | Closed | Recirc gap | Closed |
|---|---|---|---|---|
| Turbulence model only (SST, same mesh) | 9.97 K | −1 % (none) | 33.7 pts | −5 % (none) |
| Mesh refinement only (k-ε, 2×) | 1.22 K | 88 % | 6.1 pts | 81 % |
| Mesh 2× + SST | 0.26 K | 97 % | 0.6 pts | 98 % |
| Mesh 4× (k-ε) | 0.93 K | 91 % | 5.5 pts | 83 % |
| Standard grid: refinement only (k-ε, 2×) | 2.43 K of 12.06 | 80 % | 6.7 of 31.6 pts | 79 % |

Refinement is what resolves the discrepancy. The turbulence model matters only once the panels are resolved,
and then it spans about 1 K and 5.5 points. **Both k-ε and SST are retained.** SST is not preferred because it
agrees more closely with the browser; it also did not converge to a steady state on either mesh, while k-ε 2×
did (practically).

## 6. Mesh sensitivity of OpenFOAM itself

This section compares OpenFOAM with OpenFOAM only.

| OpenFOAM, k-ε | Cells | Peak | Change | Recirc | Change | Panel c→h | Plan rule (> 0.5 K = resolution-limited) |
|---|---|---|---|---|---|---|---|
| Quick | 4,410 | 31.48 °C | | 41.9 % | | 1.20 | |
| Quick 2× | 35,280 | 22.85 °C | −8.63 K | 15.9 % | −26.0 pts | 2.62 | resolution-limited |
| Quick 4× | 282,240 | 22.57 °C | −0.28 K | 15.3 % | −0.6 pts | 2.67 | **not resolution-limited** (0.28 K < 0.5 K) |

| OpenFOAM, k-ε, Standard grid | Cells | Peak | Change |
|---|---|---|---|
| Standard | 22,552 | 33.85 °C | |
| Standard 2× | 180,416 | 24.22 °C | −9.63 K (resolution-limited) |

Other quantities, 2× → 4× (k-ε): A1 largest rack difference 1.61 → 1.52 K, bypass 12.4 → 12.9 %, mean rack
pressure −2.16 → −2.19 Pa, panel leakage 2.62 → 2.67 m³/s, panel heat diffusion 23.9 → 19.5 kW. The hottest rack
is R4-10 on both meshes (22.27 → 22.17 °C); R3-10 is 21.25 → 21.19 °C. The residual stagnation of the coarse mesh
is gone on both refined meshes.

**Is OpenFOAM approaching a stable reference?** For k-ε on the Quick hierarchy, yes, by the plan's own test: the
second refinement moves the peak by 0.28 K (rule: 0.5 K) and the recirculation by 0.6 points, while the first
moved them by 8.6 K and 26 points. This is one step, so it shows approach, not independence; no Richardson
extrapolation is meaningful because the first step was far outside the asymptotic range. Not established: SST
at 4× (not run), and the Standard grid beyond 2×.

**Separately, the difference against the browser** on the finest mesh is 0.93 K (peak) and 5.5 points
(recirculation). It is about three times larger than the last mesh change, so it is a model difference, not a
mesh effect of the reference.

The Standard-2× and Quick-2× meshes are not a nested sequence (the Standard grid snaps the racks and panels to
different lines), so their 1.4 K difference is partly geometry and is not used as a refinement step.

## 7. Results against the acceptance criteria A1–A9 (unchanged)

Browser Quick grid in every case except the two Standard runs. ✓ met, ✗ missed.

| Criterion | base | sst | refine (k-ε 2×) | sst-refine | refine2 (k-ε 4×) | std | std-refine |
|---|---|---|---|---|---|---|---|
| A1 rack inlets (90 % ≤ 1 K, all ≤ 2 K) | ✗ 50 %, 7.35 | ✗ 50 %, 7.94 | ✓ 93 %, 1.61 | ✓ 100 %, 0.73 | ✓ 95 %, 1.52 | ✗ 43 %, 7.84 | ✗ 88 %, 1.76 |
| A2 server inlets (90 % ≤ 1 K, all ≤ 2.5 K) | ✗ 54 %, 10.2 | ✗ 54 %, 10.3 | ✓ 94 %, 2.21 | ✓ 99 %, 1.23 | ✓ 93 %, 1.91 | ✗ 53 %, 12.3 | ✗ 85 %, 3.43 |
| A3 peak ≤ 1 K | ✗ 9.84 | ✗ 9.97 | ✗ 1.22 | ✓ 0.26 | ✓ 0.93 | ✗ 12.06 | ✗ 2.43 |
| A4 hotspot | ✓ R3-10 | ✓ R3-10 | ✗ R4-10 | ✗ R4-10 | ✗ R4-10 | ✓ R4-01 | ✗ R4-10 |
| A5 returns / panel direction | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| A6 recirc / bypass ≤ 5 pts | ✗ 32.1 / 10.6 | ✗ 33.7 / 10.8 | ✗ 6.1 / 4.0 | ✓ 0.6 / 3.9 | ✗ 5.5 / 4.5 | ✗ 31.6 / 11.8 | ✗ 6.7 / 4.0 |
| A7 rack ΔP (1 Pa or 30 %, same sign) | ✗ 29/40 | ✗ | ✗ 35/40 | ✗ 36/40 | ✗ 34/40 | ✗ | ✗ 20/40 |
| A8 verdict | ✗ critical: thermal, recirculation | ✗ critical: thermal, recirculation | ✗ critical: recirculation | ✗ critical: recirculation | ✗ critical: recirculation | ✗ critical: thermal | ✓ same |
| A9 conservation | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Convergence requirement | ✗ | ✗ | ✗ (near) | ✗ | ✗ (near) | ✗ | ✗ (drift) |
| Grid sensitivity rule | resolution-limited | resolution-limited | resolution-limited | not tested (no SST 4×) | **not resolution-limited** (0.28 K < 0.5 K) | resolution-limited | resolution-limited |

Formal outcome under the plan: **V1 is not counted** (no run meets the convergence requirement, and the one mesh-resolved run (k-ε 4×) would be "disagree" on A8 and miss A4, A6 and A7).

The three kinds of agreement are separate:

| | Coarse OpenFOAM (Quick / Standard) | OpenFOAM 2× k-ε / SST | OpenFOAM 4× k-ε | OpenFOAM Standard 2× k-ε |
|---|---|---|---|---|
| **Panel airflow** (cold → hot leakage, % of browser) | 47 % / 43 % | 101 % / 100 % | 103 % | 99 % |
| **Overall thermal** (A1, A2, A3; A6) | all missed | k-ε: A1, A2 met, A3, A6 missed; SST: all met | A1, A2, A3 met; A6 missed by 0.5 pts | A1, A2, A3, A6 missed (1.76 K, 85 %, 2.43 K, 6.7 pts) |
| **Engineering verdict** (A8) | thermal (and on Quick recirculation) PASS → CHECK | recirculation PASS → CHECK (15.9 % / 10.4 % against 9.8 %); thermal agrees | recirculation PASS → CHECK (15.3 % against 9.8 %); thermal agrees | **all items agree** (recirculation CHECK in both: 17.4 % and 10.7 %) |

Panel airflow agreement is reached on every resolved mesh. Overall thermal agreement is reached on the Quick
hierarchy (k-ε 4× and SST 2× meet A1–A3) but not on the Standard 2× mesh. Verdict agreement is reached only on
the Standard 2× mesh, where the browser itself is above the 10 % recirculation threshold.

## 8. Engineering significance (separate from the formal criteria)

This assessment does not change any criterion; it states whether each difference could change an early-stage
design decision for this hall.

Reference for "material": the default hall's recommended inlet maximum is 27 °C with a 2 K thermal margin; the
browser's peak is 21.6 °C and every resolved OpenFOAM peak is 21.9–24.2 °C.

**Direction of the remaining differences.** On every resolved mesh the browser is on the *low* side of both
OpenFOAM models: peak 0.26 K (SST 2×) to 0.93 K (k-ε 4×) lower on the Quick grid and 2.43 K lower on the Standard
grid; worst-rack recirculation 0.6 to 5.5 points lower (6.7 on the Standard grid). The browser is therefore
slightly non-conservative for this case, mainly at the far ends of the aisles. This is the main engineering
finding of V1 after the reference defect is removed.

**Critical (could cause a wrong design decision):**
- *None among the resolved results.* No resolved run changes the thermal verdict, and all inlets keep at least
  2.7 K of margin to 27 °C in every model (the largest is OpenFOAM Standard 2×, 24.22 °C).
- *Coarse-mesh OpenFOAM (31.5–33.9 °C, 42 % recirculation)* would have been critical: taken at face value it says
  the enclosed hall is marginal. It is a defect of the reference (section 9), removed by refinement on two grids.

**Moderate (needs investigation before relying on the tool near limits):**
- *Recirculation at the aisle ends, k-ε:* 15.3 % (4×) and 17.4 % (Standard 2×) against 9.8 % and 10.7 %, outside
  A6 by 0.5 and 1.7 points. On the Quick grid this flips the recirculation verdict from PASS (browser) to CHECK
  (OpenFOAM). At this load it changes no thermal decision, but the recirculation item exists to flag containment
  leakage, and the browser under-reports it at the aisle ends by up to about 5 points. It would matter in a hall
  with a smaller thermal margin.
- *Far end of row 4, k-ε 4×:* R4-10 at 22.17 °C against 20.66 °C in the browser (1.5 K, the largest rack
  difference, inside A1's 2 K). Row 4 holds OpenFOAM's five hottest racks in every refined run (Standard 2×:
  R4-10 22.52 °C), against rows 2–3 in the browser. Consistent with the recirculation item: OpenFOAM puts more
  exhaust into the wall-side cold aisle at the far end.
- *Turbulence-model spread on the resolved Quick mesh:* k-ε 22.85 °C / 15.9 % against SST 21.89 °C / 10.4 %
  (both 2×). This is the uncertainty of the reference itself, about 1 K and 5.5 points, the same size as the
  remaining browser difference. Both models are retained.
- *Standard grid 2×:* peak 2.43 K above the browser, larger than on the Quick hierarchy, with only one
  refinement level. Not yet explained.
- *Rack pressure at the fan-wall end (R1-01, R2-01, R3-01):* OpenFOAM 2.0–3.7 Pa higher on every mesh and both
  turbulence models; no sign change. It is relevant to the provisional 25 Pa item only for designs near that
  threshold (this hall: about 2–8 Pa).

**Minor (unlikely to influence early-stage design):**
- *Recirculation 9.8 % (browser) against 10.4 % (SST 2×).* 0.6 points against a 5-point tolerance (A6 met). It
  is a formal critical A8 item only because the 10 % margin lies between the two values. Physically the two
  results are the same: the worst rack draws about a tenth of its air from the exhaust, and its inlet is
  21.3–21.4 °C, 5.6 K below the recommended maximum. A designer would take the same decision on either.
  **Not material.** It shows that a hard threshold turns a sub-tolerance difference into a verdict change. The
  plan requires a review of the screening rule after any critical A8 (section 10, item 3); no rule is changed now.
  (The k-ε difference, 15.3 % against 9.8 %, is not in this category: see Moderate.)
- *Hotspot R3-10 (browser) against R4-10 (OpenFOAM, all refined runs).* Both are the last rack of a row at the
  far end of the hall from the fan wall, on adjacent cold aisles. The browser's top five racks lie within 0.43 K
  of each other (rows 2 and 3, central cold aisle) and OpenFOAM SST 2×'s within 0.46 K. In every refined OpenFOAM
  run the five hottest are all in row 4 (wall-side cold aisle), so the ranking difference is systematic, not
  noise, although the temperatures involved are small. R3-10 itself agrees closely (browser 21.30 °C, OpenFOAM 4× 21.19 °C,
  SST 2× 20.93 °C). A4 misses because R4-10 is 0.64 K below the browser's peak (the rule allows 0.5 K). The design
  conclusion, that the far aisle ends are warmest with a large margin, is the same in both models. **Not material
  for the location alone** at this load. The temperature at R4-10 under k-ε is the moderate item above.
- *Bypass 12.3–12.9 % against 8.4–8.9 %:* within A6 and no verdict effect.
- *Panel airflow:* within 3 % on every resolved mesh.

## 9. Root cause, evidence and remaining uncertainty

**Root cause of the original 9.9 K / 32-point discrepancy:** the OpenFOAM reference was solved on the browser's
grid, on which each containment panel and end door is a single porous cell. In OpenFOAM's collocated
finite-volume formulation that under-resolves the panel's pressure jump: the panels pass about 40 % of the
leakage their pressure difference implies, the hot aisles over-pressurise their end doors, hot air collects in
the door cells and just outside them, and the end of the central cold aisle draws it in. Because the rack back is
front + 12 K, the recirculation reinforces itself.

**Evidence:**
1. With the panels removed, the two models agree on the peak within 0.16 K on the same grid.
2. Coarse OpenFOAM panel leakage is 1.20 / 1.18 m³/s against 2.58 / 2.72 (Quick / Standard); refined
   two cells across, 2.62 / 2.69. Same result on two independent grids.
3. The per-panel ratio of passed to implied flow rises from about 0.4 to about 0.75 with refinement.
4. Refinement preserves geometry, K, areas and boundary values exactly (section 3), so the change is numerical.
5. Neither the turbulence model nor the convection scheme reproduces the effect on the coarse mesh.
6. The hot strip outside the end doors (figure) disappears with refinement.

**Not the cause:** exporter geometry and boundary values; mass conservation (fixed earlier by fix 1, imbalance
now 1e-5 or less); numerical diffusion; turbulence model on the coarse mesh.

**Remaining uncertainty:**
- OpenFOAM mesh convergence: one refinement step (k-ε 2× → 4×) is inside the plan's 0.5 K rule (−0.28 K peak, −0.6 points recirculation, +2 % panel leakage). That is evidence of approach to mesh independence for k-ε, not proof: there is one step only, the earlier step (−8.6 K) was far outside the asymptotic range so no Richardson extrapolation is meaningful, SST was not run at 4×, and the Standard grid has only one refinement. If the next step is no larger than the last, the k-ε mesh-converged peak lies at about 22.3–22.6 °C.
- Turbulence model: about 1 K and 5.5 points between k-ε and SST on the same resolved mesh. Neither is
  validated for this flow, and neither should be chosen by agreement with the browser.
- Formal convergence: SST oscillates on both meshes; no run meets all three convergence requirements.
- Heat through panels: OpenFOAM diffuses 11–27 kW of turbulent heat through the porous panels, which the browser
  excludes by design. The refined meshes agree despite it, but it is a physical-model difference that a baffle
  representation would remove.
- Standard grid 2×: a 2.43 K peak gap remains (k-ε). It is not a nested refinement of the Quick mesh, so the
  difference between them mixes geometry snapping and resolution.
- Fan-wall-end pressure: a 2–3.7 Pa model difference at the R*-01 racks, unexplained, mesh-insensitive.
- This is code-to-code verification only. No experimental validation exists.

## 10. Recommended corrective action (proposed, not implemented)

No change to the browser solver is recommended on this evidence. Once the reference is resolved, the browser's
results lie slightly below both turbulence models, by less than the spread between them (peak 0.26–0.93 K against
a 0.96 K model spread). The direction is consistent, though, so the browser's recirculation at the aisle ends
is the item to watch in V2–V9. Any change would follow a confirmed pattern there, never a calibration to V1.

Proposed, for review:
1. **OpenFOAM export (stays restricted until reviewed):** export containment with at least two cells across
   each panel, by refining the panel region (`refineMesh` with a cell set, or a global `refineMesh` for small
   halls), or represent panels as zero-thickness porous baffles (`porousBafflePressure`), which also removes the
   turbulent heat path through the panel. Either is an exporter change that affects only the export; it would be
   numbered fix 2, and V1 re-run.
2. **Verification procedure:** treat OpenFOAM on the browser's own grid as resolution-limited for any contained
   case and always run the refined reference. Report k-ε and SST together as the reference band. Add a transient
   (`buoyantPimpleFoam`) run for SST to settle whether its oscillation is physical. This needs a dated amendment
   to the plan (procedure only, the criteria stay).
3. **Screening-rule review (as the plan requires after a critical A8):** document that the recirculation verdict
   can change between models for values within a point of the 10 % threshold. Any change to the rule's
   presentation would be a separate, reviewed proposal; the threshold itself is not proposed to change.
4. **Investigate the fan-wall-end pressure difference** with the existing V1 fields before V2 (no new runs
   needed at first).
5. **Workflow safeguards (no effect on results):** stop the solver before the job limit, reconstruct the
   latest fields and upload the processor folders, so a timed-out run can resume from its last write.

## 11. Recommendation on the remaining scenarios

**Recommendation: proceed to V2–V9 after two short V1 closure steps and a dated procedure amendment. Do not
proceed on the current V1 status alone.**

Why the evidence is sufficient to continue:
- The 9.9 K / 32-point discrepancy is explained and is located in the reference (one-cell porous panels), not
  in the browser solver or the exporter's physics. The explanation holds on two independent grids.
- The resolved k-ε reference is approaching mesh independence by the plan's own rule (2× → 4×: −0.28 K).
- After resolution, no difference changes a thermal decision for this hall.

Why not yet without conditions:
- No run meets the formal convergence requirement, so V1 is not counted under the plan.
- A moderate, consistent difference remains: the browser under-reports recirculation at the aisle ends against
  k-ε (up to 5.5 points on the Quick grid and 6.7 on the Standard grid). V2–V9 include cases with smaller margins,
  such as a failed unit, higher density and low leakage, where this difference could matter. Those cases are
  the right test of it, but only with a reference that is trustworthy.

Proposed sequence (each step for your approval; nothing started):
1. **V1 closure, two runs of the same case (no new scenario):**
   - continue the k-ε 4× run from its saved iteration 6000 until the residual and drift requirements are met
     (p_rgh was still falling, 2.2e-4 → 1.2e-4);
   - SST at 4×, so that both turbulence models have a mesh-sensitivity step.
   Then re-state the V1 outcome under the unchanged criteria.
2. **Plan amendment (procedure only, criteria unchanged):** the reference for contained cases is a refined mesh
   with at least two cells across every panel (the Quick grid refined 2× and 4×, the 0.5 K rule applied between
   them); k-ε and SST are both reported; fields are averaged over the second half; workflow safeguards
   (section 10, item 5) are added.
3. **Then V2–V9** under the amended procedure, recording for each case the recirculation and aisle-end
   differences identified here.
4. Exporter fix 2 (section 10, item 1) and the screening-rule review (item 3) as separate reviewed proposals.
   The export restriction stays in place until then.
