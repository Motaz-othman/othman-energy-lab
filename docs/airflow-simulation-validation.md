# Data Hall Airflow Simulation: validation status

**Status (2026-12-18): not validated.** The tool must not be called "validated" anywhere until the comparison
below is done and its errors are published here. The page keeps its screening disclaimer:
"Screening model – verify detailed design with full CFD." `src/lib/airflowsim/validation.ts` keeps
`VALIDATION = null`, so no "± x K, from validation" band is shown.

| Item | Status |
|---|---|
| Numerical verification (time step, grid, convergence) | done for the default hall, see "Numerical verification 2026-12-18" |
| OpenFOAM execution of the exported case | **pending**: export checked by automated tests only, never run (no OpenFOAM installation) |
| Experimental validation | **pending**: no comparison with measurements yet (cases listed below) |

## What has been checked

| Check | Result |
|---|---|
| FFD build vs native build (LBNL `ForcedConvection` example, 10 × 10 × 10 cells, 1,000 steps) | `result.plt` identical (upstream scheme) |
| Energy balance, default hall (3 × 10 m³/s, airflow ratio 1.09), all three containment options (Quick grid, Chen) | return air carries 100.00 % (hot aisle), 99.99 % (cold aisle) and 99.95 % (none) of the IT load; all converged; mass imbalance 1e-7. Checked automatically on every run (pass/fail at 2 %) |
| Heat conservation of the temperature step | before 2026-12-15 the temperature step advected, then diffused implicitly with the Chen eddy diffusivity; that split step left a 2.5 % surplus at steady state and the no-containment run did not converge. Advection and diffusion now run together in explicit conservative sub-steps; the per-cell heat residual sums to −0.05 % |
| Default hall results (Quick, medium leakage) | max server intake: hot aisle 21.33 °C, cold aisle 28.00 °C, none 29.60 °C; RTI 91.7 % for all three; bypass 9.2 %, 24.0 %, 28.1 % |
| Leakage levels, hot-aisle containment (Quick) | max server intake 20.26 / 21.33 / 22.23 °C for low / medium / high (containment panels 2 / 5 / 10 % open, blanking-panel recirculation 2 / 5 / 10 % of rack exhaust) |
| Grid check, default hall, hot-aisle containment (2026-12-15, modified solver, new defaults) | max rack inlet 21.33 °C (Quick, 0.5 m, 12,144 cells, 300 steps) vs 21.66 °C (Fine, 0.2 m, about 170,000 cells, 250 steps, 336 s): change 0.33 K, inside the 1 K warning limit. Min inlet 20.63 vs 20.68 °C; RTI 91.7 % on both; bypass 9.2 vs 10.3 %; energy balance 100.00 vs 99.95 %; both converged |
| Default hall since 2026-12-17 (fan wall units at real size: 2.2 m wide, discharge 0.1–3.6 m, side by side in the middle of the wall; 1.26 m/s at the face on the grid; Quick 4,950 cells) | max server intake: hot aisle 20.64 °C, cold aisle 30.00 °C, none 33.38 °C; RTI 91.7 % for all three; bypass 8.3 %, 27.1 %, 30.7 %; energy balance 100.00 / 100.01 / 100.00 %; converged in 200 / 300 / 350 steps. Rack pressure, hot aisle: ratio 1.09 −1.97 to +0.77 Pa (25 of 40 racks negative); 1.25 +2.48 to +5.68 Pa; 1.42 +6.87 to +11.11 Pa. Before this change the units were stretched over the whole wall (3.3 m each, 0.3–3.0 m): the rows below are for that version |
| Grid check, real-size units, default hall, hot aisle (2026-12-17) | max rack inlet Quick 20.64 °C (4,950 cells, 200 steps) · Standard 21.40 °C (25,432 cells, 250 steps, 47 s) · Fine 22.53 °C (70,686 cells, 350 steps); all converged, energy balance 100.00 %. Quick → Fine change 1.89 K, over the 1 K limit: **not grid-independent**; the hottest racks are at the far end of the rows and get hotter as the grid is refined. Rack pressure Quick −1.97 to +0.77 Pa (25 negative) · Standard −3.57 to −1.50 (all 40) · Fine −4.62 to −1.89 (all 40). Airflow ratio 1.25: Quick all positive, Standard −1.63 to +0.67 Pa (19 negative); 1.42: Standard +0.40 to +3.20 Pa (none negative). The Quick grid is optimistic for real-size units; with the stretched units (before) the Quick → Fine change was 0.85 K |
| Default hall since 2026-12-16 (sized to the layout, 10.2 × 13.2 m, Quick 4,752 cells, medium leakage) | max server intake: hot aisle 22.28 °C, cold aisle 29.32 °C, none 32.82 °C; RTI 91.7 % for all three; bypass 9.7 %, 27.2 %, 31.1 %; energy balance 100.00 / 100.00 / 99.98 %; all converged in 250–350 steps. The rows above are for the earlier 24 × 14 m default. |
| Grid check, new default hall, hot-aisle containment (2026-12-16) | max rack inlet 22.28 °C (Quick, 0.5 m, 4,752 cells, 250 steps) vs 21.43 °C (Fine, 0.2 m, 68,340 cells, 300 steps, 116 s in Node): change 0.85 K, inside the 1 K limit; the largest change at a single rack is 1.52 K, so the tool's grid check shows CHECK for this layout and advises using the Fine result. Min inlet 20.63 vs 20.67 °C; RTI 91.7 % on both; bypass 9.7 vs 10.1 %; energy balance 100.00 % on both; both converged. Rack pressure difference −3.3 to −0.2 Pa (Quick) vs −5.2 to −2.1 Pa (Fine): same sign at all 40 racks, values shift by about 2 Pa, so read it as a trend |
| Rack pressure difference (cold side − hot side), new default hall | hot aisle −3.27 to −0.19 Pa, cold aisle −9.48 to −3.22 Pa at airflow ratio 1.09 (server fans raise the hot side above the room); on the earlier 24 × 14 m hall the hot-aisle difference turned positive at an airflow ratio of about 1.25 (+0.4 to +1 Pa) and +2.6 to +3.1 Pa at 1.42. Coarse-grid pressure: a trend, not a setpoint |
| Rack pressure vs airflow ratio, new default hall, hot aisle (Quick) | ratio 1.09: −3.3 to −0.2 Pa, all 40 racks negative; 1.25: −1.4 to +2.1 Pa, 10 negative; 1.42: +0.2 to +4.2 Pa, none negative. Max inlet 22.3 / 20.6 / 20.6 °C |
| Two fan walls (separate case) | 6 rows × 30 racks, 6 running units per side at 11 m³/s, hall 24 × 18 m, 15,246 cells, airflow ratio 1.07: max inlet 23.39 °C, converged. The same load from one fan wall (12 × 22 m³/s) gives 26.07 °C |
| Unit failure (N+1), default hall | one unit off, standby started: max inlet 21.89 °C; no standby: airflow ratio 0.73, max inlet 32.15 °C |
| Fan wall reach (long-row note) | no published fan wall reach limit found (ASHRAE, vendor literature). Nearest published figure: practical CRAC air throw 10 / 14 / 18 m (minimal / average / maximum), Uptime Institute, "Data Center Cooling: CRAC/CRAH redundancy, capacity, and selection metrics". The tool's ~20 m note is a model-confidence note, not a design limit |
| Unit tests | rack flows, fan wall flows, mass balance of the generated model, metrics against hand calculations, export formats |

These are consistency checks, not a validation against measurements.

**Solver version.** The tool runs a modified FFD: the pressure projection is solved to convergence and the
temperature transport is replaced by coupled advection-diffusion in conservative sub-steps, which closes the
energy balance (see `ffd/README.md`, "Corrected steps"). Since 2026-12-18 it also uses an incremental
pressure projection with fixed-pressure returns, a corrected inlet/outlet search in the semi-Lagrangian advection
(`ffd/wasm/advection_patched.c`) and porous panels for leakage (see "Numerical verification 2026-12-18" below
and `ffd/README.md`, "Numerical corrections of 2026-12-18"). Every check above, and any future validation, applies
to this modified version, not to the original FFD program. The original licence and credit are unchanged.

## Numerical verification 2026-12-18

An external review of commit 28d4200 reported (1) a containment leakage area that changed with the grid,
(2) rack pressure differences that changed with the time step, (3) a convergence test based on rack temperatures
and global balances only, and (4) a large Quick → Fine spread. This section records the investigation, the
changes (solver details in `ffd/README.md`, "Numerical corrections of 2026-12-18") and the repeated studies.
All runs: default hall (10.2 × 13.2 × 4 m, 40 racks × 10 kW, hot-aisle containment, medium leakage, airflow
ratio 1.09). Scripts: `tests/numerics.test.ts` (regression) and the diagnostic runs described below.

### Root causes

| Finding | Cause | Evidence |
|---|---|---|
| Leakage area depends on the grid | leakage = one-cell holes at a regular share of panel cells; both the open area and the panel area on the grid change with cell size; each hole a bare cell with no orifice loss | open area 4.56 / 3.55 / 3.45 m² (Quick / Standard / Fine), 21 / 52 / 88 holes |
| Rack Δp depends on dt (−2.1 Pa at 1.0 s, −6.0 Pa at 0.1 s; grew as 1/dt) | (a) upstream semi-Lagrangian trace snaps to an inlet/outlet node whenever it is the next node, so the face between two cells in front of facing racks took the rack-face velocity every step: a two-step oscillation (+0.39 / −0.41 m/s) whose amplitude does not shrink with dt, also in the upstream scheme; (b) non-incremental projection: any per-step momentum loss that does not shrink with dt is restored by a pressure ∝ 1/dt | splitting p = p₁ + S/dt from runs at 0.2 and 0.1 s: S ≈ 0.5 Pa·s over the hot aisle; summed projection source Σ\|V·div u*\| 147 m³/s at 1.0 s and 61 m³/s at 0.1 s (should fall with dt); step-by-step trace of the cold-aisle face |
| Convergence declared on rack temperatures and global balances | runner criteria: rack inlet change < 0.1 K over 200 steps (200 s at Quick, 60 s at Fine), mass < 1 %, energy < 2 % | code review |
| Quick → Fine spread 3.7 K at the server inlets | see the grid study below; part of the old spread came from the grid-dependent leakage and the oscillating aisle flow | |

A check during the fix: with porous panels the eddy diffusivity first carried heat through the panels and raised
the rack inlets by 3.6 K; panels are now adiabatic (heat crosses them only with the leakage air). The advection
patch alone leaves the temperatures unchanged (Quick 20.645 °C before and after) and changes only the pressure.

### Changes

1. Semi-Lagrangian trace snaps to an inlet/outlet node only when the departure point lies beyond it.
2. Incremental pressure-correction projection (u* = ũ − dt ∇pⁿ, solve for δp).
3. Returns as fixed-pressure boundaries of the projection; `mass_conservation()` no longer rescales them.
4. Containment leakage as porous panels: open area = φ × physical panel area on every grid; loss
   K = (1/(C_d φ_eff) − 1)², C_d 0.61, φ_eff = φ A_phys/A_grid; closed along the panel; adiabatic.
5. Blanking-panel recirculation is a separate Advanced input ("Blanking gaps"), no longer tied to the
   containment leakage (files without it keep the old coupling).
6. Convergence assessed by group over 200 s of air time (the same on every grid and step): thermal (rack and
   server inlet change < 0.1 K), pressure (rack Δp min and mean change < 0.1 Pa + 5 %), momentum (RMS velocity
   field change < 5 %), conservation (largest local continuity residual < 1e-3 of the supply, mass imbalance
   < 1 %, energy balance within 2 %). "Converged" requires all four. Results, reports and the Excel export list
   each group; a run saved by an earlier version is shown as not assessed.
7. Rack pressure in the assessment passes only when the pressure group converged and both aisles have at
   least 4 cells across; otherwise CHECK ("aisle under-resolved" or "Δp not converged").
8. (Final review) The server inlet monitor reads every server's own inlet: the same sampling of the temperature
   field as the reported server inlets (`servers.ts`), compared server by server over the window. Before, it
   used the hottest rack-average inlet plus the fixed blanking rise, which cannot see a change in the vertical
   profile. The refactored sampling gives the same server inlets as before to 1e-14 K (checked on all grids).
9. (Final review) A required monitor that returns NaN or ±Infinity fails its criterion. Before, a non-finite
   server or rack-Δp change was skipped and could let the run be declared converged. Required means: requested
   by the run (server probes, rack pressure sampling, heat load); rack inlet change, velocity change, local
   continuity and mass imbalance are always required. Regression test: a run with NaN or infinite monitors is
   never converged.
10. (Final review) Cold-side and hot-side static pressure at matching elevations for every rack (bottom, middle
    and top third of the rack face; first cell in front of and behind the rack, same sampling as the server
    inlets). The reference is the return openings, which the solver holds at p = 0, so all readings are gauge
    pressures against the return air path (checked: |p| < 0.5 Pa in the return cells). They are shown under
    "Rack static pressures" in the assessment (5 racks with the lowest Δp), in report appendix A.7 and in the
    Excel scenario sheet (all racks).

### Effective leakage area per grid (medium, 5 %)

| Grid | Physical panel area | Panel area on the grid | Open area before | Open area after | K (per panel) |
|---|---|---|---|---|---|
| Quick | 62.4 m² | 80.5 m² | 4.56 m² (21 holes) | 3.12 m² | 1,010–4,170 |
| Standard | 62.4 m² | 72.0 m² | 3.55 m² (52 holes) | 3.12 m² | 1,010–2,321 |
| Fine | 62.4 m² | 68.8 m² | 3.45 m² (88 holes) | 3.12 m² | 1,010–1,825 |

Leakage levels after the change (Quick, converged): low 1.25 m² open, max rack inlet 20.25 °C; medium 3.12 m²,
20.63 °C; high 6.24 m², 22.89 °C. At airflow ratio 1.09 the net panel flow is cold → hot (the 9 % excess supply,
about 2.4 m³/s, crosses the containment). How hot air reaches the inlets at high leakage has not been broken down further.

### Time-step study (Quick, fixed 300 s of air time)

| dt | Rack max before | Rack max after | Server max after | Min Δp before | Min Δp after | Mean Δp after | Racks with Δp < 0 after | Two-step Δp oscillation after |
|---|---|---|---|---|---|---|---|---|
| 1.0 s (default) | 20.646 °C | 20.632 °C | 20.632 °C | −2.086 Pa | −0.581 Pa | +0.366 Pa | 11 / 40 | 0.003 Pa |
| 0.5 s | 20.646 | 21.081 | 21.374 | −2.876 | −2.411 | −1.005 | 34 / 40 | 0.000 |
| 0.3 s | 20.645 | 21.230 | 21.553 | −3.653 | −3.508 | −1.669 | 40 / 40 | 0.000 |
| 0.2 s | – | 21.302 | 21.632 | −4.513 | −4.256 | −2.069 | 40 / 40 | 0.000 |
| 0.1 s | 20.642 | 21.359 | 21.729 | −5.967 | −4.873 | −2.468 | 40 / 40 | 0.000 |
| 0.05 s | – | 21.395 | 21.781 | – | −5.294 | −2.761 | 40 / 40 | – |

The 0.05 s row was obtained independently by the reviewer (−5.294 Pa, 21.781 °C) and reproduced here exactly
(6,000 steps, 191 s run time). Rows "before" are commit 28d4200.

Before: the two-step oscillation reached 1.0 Pa at 0.1 s and the pressure grew without bound as 1/dt. After: no
oscillation, the projection source vanishes at steady state (1.2e-8 m³/s), and Δp converges as dt → 0, but
slowly: successive differences 1.83, 1.10, 0.75, 0.62, 0.42 Pa. From 0.2, 0.1 and 0.05 s the observed order is
about 0.55, and the extrapolated limit on this grid is about −6.2 Pa (minimum) and 21.84 °C (server maximum).
That makes the 0.05 s result still about 0.9 Pa from the limit, so the extrapolation is indicative only.

The remaining dependence is the steady-state numerical diffusion of semi-Lagrangian advection. It depends on
the Courant number C = u dt/Δx (≈ u Δx (1 − C)/2 for C < 1): a spatial discretisation error controlled by dt,
not a time-integration error. It shrinks with the grid; the tool's grids keep C roughly constant (Quick 1.0 s
at 0.5 m, Standard 0.5 s at 0.3 m, Fine 0.3 s at 0.2 m). No correction factor is applied.

#### Pressure uncertainty: production settings versus small time steps

The two sensitivities are different and are reported separately.

- **Production-setting sensitivity** (the step the tool actually uses). On Quick, the minimum rack Δp at the
  default 1.0 s is −0.58 Pa against −5.29 Pa at 0.05 s: a difference of **4.71 Pa**, and about 5.6 Pa against
  the extrapolated limit. The default step also finds a negative Δp at only 11 of 40 racks, against 40 of 40 at
  0.3 s and below. The temperatures move much less: the server maximum moves by 1.15 K (20.63 → 21.78 °C).
  The error has a consistent sign: larger steps give **less negative** Δp and cooler inlets. In other words,
  the production Quick setting understates the recirculation risk. On Standard (0.5 s) and Fine (0.3 s) no
  small-step runs were made. Taking the Quick step series as a guide, the shift from 0.5 s and 0.3 s to 0.05 s
  is 2.9 Pa and 1.8 Pa. The production comparison below agrees: Standard and Fine differ from each other by
  1.0 Pa and from Quick by 2.4–3.4 Pa.
- **Small-time-step sensitivity** (how well the solution has settled once dt is small). Between 0.1 and 0.05 s
  the minimum Δp still moves by 0.42 Pa and the server maximum by 0.05 K. The estimated remaining distance to
  the dt → 0 limit is about 0.9 Pa and 0.06 K.

For design use, then, the rack pressure difference at production settings is a **trend indicator** only.
Its sign is reliable only where it is clearly negative on Standard or Fine. A PASS on Quick, or a small positive
margin (below about 3 Pa) on Standard or Fine, does not show that the cold side is above the hot side. Inlet
temperatures spread over 1.35 K (server maximum) and 0.87 K (rack maximum) between the production settings of
Quick and Fine on this hall (below). Once the step is small, they change by less than 0.1 K.

### Three-grid verification at a constant step (0.3 s)

Constant dt 0.3 s as requested by the review (Courant number then rises as the grid is refined), and Standard
also at its default 0.5 s (about the same Courant number as Quick at 1.0 s). Every run converged in every group
(thermal, pressure, momentum, conservation); energy balance 99.99–100.00 %.

| Grid | Cells | Cells across cold / hot aisle | Air time | Rack max before | Rack max after | Server max before | Server max after | Min Δp before | Min Δp after | Mean Δp after |
|---|---|---|---|---|---|---|---|---|---|---|
| Quick 0.5 m, 0.3 s | 4,950 | 2 / 3 | 270 s | 20.645 °C | 21.230 °C | 20.653 °C | 21.553 °C | −3.653 Pa | −3.508 Pa | −1.669 Pa |
| Standard 0.3 m, 0.3 s | 25,432 | 4 / 4 | 255 s | 21.149 | 21.352 | 21.954 | 21.646 | −3.893 | −3.672 | −2.282 |
| Fine 0.2 m, 0.3 s | 70,686 | 6 / 6 | 255 s | 22.559 | 21.501 | 24.381 | 21.984 | −4.711 | −3.967 | −2.588 |
| Standard 0.3 m, 0.5 s | 25,432 | 4 / 4 | 250 s | – | 21.262 | – | 21.547 | – | −2.987 | −1.792 |

"Before" values are those of the review (commit 28d4200). The Quick → Fine spread of the server inlet fell from
3.73 K to 0.43 K and that of the rack inlet from 1.91 K to 0.27 K; the minimum rack Δp spreads over 0.46 Pa
(was 1.06 Pa); all 40 racks have a negative Δp on every grid. The large old spread came mainly from the leakage
holes (open area and hole velocity both grid-dependent) and the oscillating aisle flow, which grew with
refinement at the hottest racks.

The differences do not shrink monotonically (server inlet: +0.09 K Quick → Standard, +0.34 K Standard → Fine),
so the solution is not shown to be in the asymptotic range and no Richardson extrapolation is claimed; the Fine
result is not assumed to be exact. At 0.3 s the Courant number changes with the grid, which mixes the
dt-dependence above into the comparison: Standard at 0.5 s gives a rack Δp 0.7 Pa less negative than at 0.3 s.
At this constant step the temperatures agree within about 0.5 K across the three grids on this hall, and the
minimum rack Δp within 0.5 Pa. This comparison holds the step fixed, so it does not describe the production
settings (next table). The time-step sensitivity above comes on top of it.

**Extra-fine grid (0.15 m, 0.3 s): run in progress; the result will be added here.**

### Comparison at the production settings (Quick 1.0 s, Standard 0.5 s, Fine 0.3 s)

The default step of each grid, as a user runs it. Each run used the default step cap and stopped when all four
groups had converged (server monitor per server, final-review version). These are the numbers a user sees, so
this spread is the relevant grid-plus-step uncertainty of a single run.

| Grid, default step | Cells | Cells across cold / hot aisle | Steps / air time at convergence | Rack max | Server max | Min Δp | Mean Δp | Racks with Δp < 0 | Largest server change over the window |
|---|---|---|---|---|---|---|---|---|---|
| Quick 0.5 m, 1.0 s | 4,950 | 2 / 3 | 250 / 250 s | 20.632 °C | 20.632 °C | −0.581 Pa | +0.366 Pa | 11 / 40 | 1.6e-6 K |
| Standard 0.3 m, 0.5 s | 25,432 | 4 / 4 | 500 / 250 s | 21.262 | 21.547 | −2.987 | −1.792 | 40 / 40 | 0.060 K |
| Fine 0.2 m, 0.3 s | 70,686 | 6 / 6 | 850 / 255 s | 21.501 | 21.984 | −3.967 | −2.588 | 40 / 40 | 0.084 K |

All three runs converged in all four groups, energy balance 99.99–100.00 %. The Fine result is the same as in
the constant-step study, because 0.3 s is its default.

The server inlet maximum spreads over **1.35 K** (20.63 → 21.98 °C) and the minimum rack Δp over **3.39 Pa**
(−0.58 → −3.97 Pa). The number of racks with a negative Δp goes from 11 on Quick to 40 on Standard and Fine.
On Quick at 1.0 s every server inlet is the supply temperature plus the blanking rise (20.00 + 0.63 °C): the
coarse grid with its large step shows no recirculation at the rack fronts at all. Most of the Quick → Standard
change comes from the step, not the grid: Quick at 0.3 s already gives 21.55 °C and −3.51 Pa (table above).
Quick at its default step therefore suits a first layout check of temperatures only. Pressure, and a margin
smaller than about 1.5 K to a temperature limit, need Standard or Fine.

### Convergence assessment (Quick, default step)

Converged in 300 s of air time: rack inlet change 0.009 K, server inlet 0.006 K, rack Δp change 4e-5 Pa, velocity
field change 0.16 %, largest local continuity residual 1.3e-8 of the supply, mass imbalance 6e-7, energy balance
3e-6. A run stopped at 120 s (shorter than the window) is reported as not converged by every group.

With the per-server monitor (final review) the same run converges at 250 s: the largest change of any single
server inlet is 1.6e-6 K and the rack Δp change is 7.6e-4 Pa. Standard (0.5 s) converges at 250 s with a server
change of 0.060 K. A run whose server or pressure monitors return NaN or Infinity is not converged
(`tests/numerics.test.ts`).

### Limitations (updated)

- The rack pressure difference is sampled in the first cell in front of and behind each rack. With fewer than
  4 cells across an aisle (Quick: 2 across the 1.2 m cold aisle) it is shown as CHECK; read it as a trend.
- Semi-Lagrangian advection keeps a Courant-number dependent numerical diffusion. At production settings the
  minimum rack Δp moves by up to 4.7 Pa with the step (Quick 1.0 s against 0.05 s) and by 3.4 Pa between the
  grids. The error makes Δp less negative, so it understates the recirculation risk. Rack Δp is a trend
  indicator (see "Pressure uncertainty").
- Rack gaps (missing blanking panels, cable openings) are a fixed recirculation share, not driven by the local
  pressure difference; a pressure-driven, bidirectional method is proposed below and not implemented.
- Panels are porous zones one cell thick: momentum diffusion across a panel is not suppressed (only heat
  diffusion is), and the leakage is spread uniformly over each panel rather than at real gaps (door edges,
  cable cut-outs).
- The OpenFOAM export has been checked for consistency (automated tests of patch names, zones, field entries,
  mesh-preparation order) but not executed: no OpenFOAM installation was available. `tests/openfoam.run.test.ts`
  runs it where OpenFOAM v2112+ is installed (`OPENFOAM_RUN=1`). **OpenFOAM execution remains pending.**
- **Experimental validation remains pending** (cases below).

### Proposed method: pressure-driven rack-gap leakage (not implemented)

Status: proposal for review. Nothing below is in the solver yet.

**Today.** Two leakage paths are modelled, and they are kept separate:

- *Containment leakage* (panels, doors, roof joints). This is pressure-driven: porous panels with an orifice loss
  sized from the physical open area (see "Changes", item 4).
- *Rack gaps* (missing blanking panels, gaps beside and under the equipment, cable openings). These are a fixed
  share f of the server airflow that recirculates inside the rack (Advanced input "Blanking gaps"). The server
  intake is raised by f/(1 − f) × ΔT_server, whatever the local pressure difference. With f = 5 %, ΔT = 12 K the
  rise is 0.63 K on every rack, including racks where the cold side is above the hot side, where the real flow
  through a gap would run cold → hot (bypass) and would not heat the intake.

**Why change it.** The new cold- and hot-side readings at matching elevations ("Rack static pressures") show
that the sign of the difference changes along the rack height. Default hall, Quick grid, converged: rack R2-03
has −1.07 Pa (bottom third), −0.80 Pa (middle) and +0.12 Pa (top). Averaged over all racks the difference rises
from +0.11 Pa at the bottom to +0.80 Pa at the top. A single fixed share cannot represent hot air entering low
on the rack while cold air leaves high on the same rack.

**Proposed physics.**

1. *Openings.* Each rack has a gap area A_gap (m²), given as a share of the rack face (for example good 0.5 %,
   typical 2 %, poor 5 %) or as a number of open rack units (each 0.0445 m × the rack's inner width). The area
   is spread over the same height bands used for the server inlets (uniform by default, or at the open
   rack-unit positions when given). Discharge coefficient C_d = 0.61, the same as the containment leakage.
2. *Driving pressure.* For band k: Δp_k = p_cold,k − p_hot,k. These are the band-averaged static pressures of
   the first fluid cell in front of and behind the rack, at the same elevation, from the same field and with the
   same reference as the diagnostics. The solver is Boussinesq: the buoyancy of the warmer hot-aisle air acts in
   the momentum equation, so the stack component of the difference is already part of p at equal heights. No
   separate hydrostatic term is added. (Order of magnitude: ρ g ΔT/T ≈ 0.48 Pa per metre for a 12 K difference.)
3. *Flow law, both directions.* Q_k = sign(Δp_k) · C_d · A_k · √(2 |Δp_k| / ρ). For |Δp_k| below
   Δp_0 = 0.05 Pa the law is replaced by the linear branch Q_k = C_d A_k √(2 Δp_0/ρ) · Δp_k / Δp_0. This keeps
   the derivative finite at zero, so the coupling cannot oscillate on a sign change.
   - Q_k > 0 (cold → hot): cold air bypasses the servers. It leaves the front face at the local front
     temperature, enters the back face with no heat added, and dilutes the exhaust.
   - Q_k < 0 (hot → cold): exhaust air re-enters at the front face of band k at the local back temperature. The
     intake of the servers in that band becomes the flow-weighted mix of the front air and the re-entering
     exhaust.
4. *Coupling.* The gap flow is applied with the existing rack coupling (every 10 steps) as an additional face
   velocity on the rack front and back cells of each band: the front outflow and the back inflow change by the
   same Q_k, so mass is conserved through the rack. Δp_k is under-relaxed (factor 0.3 between couplings), and the
   convergence monitors get one more item: the change of total gap flow over the window, below 1 % of the rack
   airflow.
5. *Energy.* The heat a rack adds stays its IT load. Gap flow only moves air between the faces, so the global
   energy balance check stays unchanged and still has to close within 2 %.
6. *Interaction with the existing inputs.* When pressure-driven gaps are switched on, the fixed internal
   recirculation share is switched off, so the same gap is not counted twice. Containment leakage stays as it is.

**Order of magnitude (default rack: 0.6 × 2.2 m face, 10 kW, ΔT 12 K, 0.69 m³/s).** With 2 % gap area
(0.026 m²) spread over the height, a uniform −3 Pa gives 0.036 m³/s hot → cold, 5.2 % of the rack airflow. At
−0.6 Pa it gives 2.3 %; at +1 Pa it gives 2.9 % bypass and no intake heating. Today's medium share (5 %) is of
the same order but has no sign and no height dependence.

**Verification before release.**

1. Unit tests of the flow law, including both branches, the sign change, and continuity at Δp_0.
2. With A_gap = 0 the result is identical to a run with no blanking recirculation.
3. A rack with a prescribed uniform Δp reproduces the orifice flow, and a reversed Δp reverses it.
4. Mass and energy balances close; no oscillation of Q_k at steady state (the same test as the rack Δp
   oscillation test).
5. Time-step and grid study as in this section. The flow follows √Δp, so the Δp sensitivity reported here
   enters the leakage directly (a factor 2 in Δp is a factor 1.4 in flow). This is the main open risk and has to
   be quantified before the feature is offered.
6. A comparison with published measurements of blanking-panel effects, when a suitable data set with
   documented gap areas and pressure readings is found.

**Limits of the method.** The vertical resolution is limited by the cells across the rack height (Quick has about 6
cells over 2.2 m). Jets through individual gaps and leakage inside the rack between servers are not resolved,
and the server fans' response to back pressure is ignored: rack airflow stays fixed.

### Planned experimental case: fan-wall free cooling

J. Lan, Z. Zhang, X. Liang, H. Wu, G. Wang, R. Mao, "Experimental and numerical investigation on thermal
performance of data center via fan-wall free cooling technology", Applied Thermal Engineering 228, 120467,
2023, DOI 10.1016/j.applthermaleng.2023.120467.

A published study that combines measurements and CFD for fan-wall cooling, the configuration this tool models. The full text was not accessible when this section was written (publisher
access), so its geometry, boundary values and measured data have not been read. To do: obtain the article;
extract hall geometry, fan-wall unit size and airflow, rack loads and flows, containment and sensor positions;
build the case; compare rack inlet temperatures (and pressures, if reported) on the Standard and Fine grids;
record the errors here. Until then the tool stays "not validated".

## Planned validation cases and why they are not done yet

### 1. Wibron, Ljung and Lundström (2018), SimScale "Airflow in a Data Center"

E. Wibron, A.-L. Ljung, T. S. Lundström, "Computational Fluid Dynamics Modeling and Validating Experiments
of Airflow in a Data Center", Energies 11(3), 644, 2018. SimScale validation case:
https://www.simscale.com/docs/validation-cases/validation-case-airflow-in-a-data-center/

Available in text: room 5.084 × 6.484 × 3.150 m, hard floor, partial hot-aisle containment (door at the row
end), 4 CRAC units (front-face return, top supply; face velocities 0.59–0.62 m/s at 19.7–20.0 °C), 10 racks
600 mm wide (face velocities 0.26–0.47 m/s, loads 0–5,326 W), rack temperature sensors 1.09 m above the door
edge. Missing from the text: CRAC and rack positions and sizes (only in the layout figure; SimScale also
measured them from the isometric image), CRAC and rack face areas (so no airflow in m³/s), probe-line
coordinates, and every measured value (front and back rack temperatures and velocity profiles are figures only;
the paper states only that the CFD front temperatures fall inside the ± 1 °C sensor error).

Also, the room is small for this tool's grids: 0.5 m (Quick) gives about 10 × 13 cells and one cell per rack
width. A fair test needs the Fine grid or a validation-only grid of about 0.1 m.

To do: digitise Figure 2 (layout) and Figures 6–7 (measurements), or obtain the data from the authors; add a
validation-only "CRAC units on walls" supply option (supply on the unit top, return on the unit front) to the
model generator; run it on the Fine grid with Chen and constant eddy viscosity; tabulate rack front and back
temperatures against the measurements.

### 2. Kuzay et al. (2022), retrofitted data center dataset

M. Kuzay et al., "Numerical and experimental dataset for a retrofitted data center", Data in Brief 45, 108587,
2022 (PMC9508504); research paper: "Retrofitting of an air-cooled data center for energy efficiency", Case
Studies in Thermal Engineering 36, 102228, 2022. Data and OpenFOAM cases: Zenodo, DOI 10.5281/zenodo.7035829.

Available in the article: four racks with one in-row cooling unit, 2 kW scenario (server loads and flows per
slot), exhaust temperatures measured by 11 sensors at the top of the rear door of rack 3; OpenFOAM error vs
measurement 0.56 °C mean / 1.1 °C max (previous design) and 0.47 / 1.6 °C (retrofitted). Room geometry, unit
airflow and supply temperature are only in the Zenodo archives (layout.csv, the OpenFOAM case).

This is an in-row, 2 kW enclosure, far from a fan wall hall, and it measures exhaust rather than inlet
temperatures. It can still test the solver and rack model once the geometry is read from the archive.

To do: download the Zenodo archive, read the geometry and boundary values from the OpenFOAM case, build the
case with the "CRAC on walls" option and compare the rack 3 exhaust temperatures.

## Known issue to resolve before validation

Without containment, and with cold-aisle containment, the default hall gives rack inlets of 31–55 °C and does
not converge in 800 Quick steps. In these cases the supply air short-circuits to the ceiling returns beside the
fan wall, and the result looks too pessimistic. With constant eddy viscosity the no-containment case gives
22.5–43 °C, still not converged. The UI flags these runs as "not converged". The validation cases above should
show whether the cause is the coarse grid, the turbulence model or the return arrangement. Until then, the
hot-aisle results are the ones the energy and grid checks support.

## Turbulence model choice

Chen zero-equation (FFD `CHEN`) stays the default until the comparison above is done. The advanced input lets
users run the constant eddy-viscosity model (`CONSTANT`) for comparison. The choice and its error will be
recorded here.
