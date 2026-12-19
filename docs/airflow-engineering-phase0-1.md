# Airflow Simulator engineering enhancement: Phases 0 to 5

Branch `airflow-engineering` (from production `d6c474b`). Development branch only: nothing here is merged or
published. Screening disclaimer unchanged: the tool is a screening model; verify detailed design with full CFD.
Numerical verification, independent CFD comparison and experimental validation are kept separate; no experimental
validation is claimed.

## Phase 0: audit, profiling and baseline

### Reference hardware and software

| Item | Value |
|---|---|
| CPU | Intel Core Ultra 5 135H (14 cores, 18 threads), laptop, mains power |
| Memory | 32 GB |
| Runtime | Node.js 20.20 (V8, the same WebAssembly engine as Chrome); one thread |
| Solver build | `public/airflow/ffd.wasm` as in production (`-O3 -msimd128`, single-threaded) |
| Browser check | Chrome headless shell 159: the default Quick run takes about 6 s in the page (4 s in Node; the page adds field transfer and drawing) |

### Where the time goes (CPU profile, 100 racks, Standard grid, 63,612 cells)

Profiled with an unstripped, non-inlined copy of the same solver (scratch build, not committed).

| Routine | Share of run time | What it does |
|---|---|---|
| `w_project_cg` | **72 %** | Pressure projection: Jacobi-preconditioned conjugate gradients, relative residual 1e-4, up to 400 iterations |
| `Gauss_Seidel` | 14 % | Implicit diffusion of velocity and temperature |
| `w_temp_step_fv` | 5 % | Finite-volume temperature step |
| `coef_diff` | 4 % | Diffusion coefficients |
| Advection (trace_*), boundaries, turbulence | about 3 % together | |

The pressure solve needs 150 to 290 CG iterations every step, also at steady state, because the incremental scheme
solves for the pressure correction from zero each step and the tolerance is relative. **The pressure solver is the
single largest optimisation target**; multigrid (as a preconditioner for CG) is the standard remedy for this matrix.
The build already uses WebAssembly SIMD (`-msimd128`), so SIMD alone is not a new lever.

### Run time against the development targets

Every default run converges at the earliest possible point: the convergence criterion compares the monitors over a
200 s window of simulated time, so a run cannot finish before about 250 s of simulated time (250 Quick steps of
1.0 s, 500 Standard steps of 0.5 s). Run time is therefore (250 s / time step) × cost per step.

| Hall (synthetic) | Cells Quick / Standard | Quick: measured | Target | Standard: measured | Target |
|---|---|---|---|---|---|
| 40 racks (default) | 7,020 / 31,464 | **4 s** (175 CG it./step) | 15 s | **75 s** (283 CG it./step) | 60 s |
| 100 racks (5 × 20, two fan walls) | 13,702 / 63,612 | **9 s** | 30 s | **131 s** (450 steps, 257 CG it./step) | 3 min |
| 300 racks (10 × 30, two fan walls) | 30,888 / 146,452 | **31 s** | 2 min | about **10 min** (1.22 s/step) | 10 min |
| 504 racks (14 × 36, two fan walls) | 45,500 / 225,036 | **45 s** | 3 min | about **20 min** (2.42 s/step) | 15 min |

Standard times for 300 and 504 racks are estimates: 40 timed steps × 500 steps (the runs stop at the same simulated
time). The first steps need fewer CG iterations than later ones (171 and 297 against about 250 to 290 later), so
the estimates are more likely low than high. All other figures are complete runs to convergence.

Quick meets every target with room to spare. Standard misses the 40-rack target by 25 % (75 s against 60 s),
meets the 100-rack target (131 s against 3 min), is at the 300-rack target (about 10 min) and misses the 504-rack
target (about 20 min against 15 min). The cost per cell grows with the hall (2.3 to 4.8 µs per cell and step on
Quick and Standard at 40 racks, 8 to 11 µs at 300 to 504 racks on Standard): more CG iterations on the larger grids, and
memory traffic once the fields no longer fit the cache (not separated further). The speed of Quick rests on its 1.0 s time step, which is also the main source of its
pressure error (see the next table): faster *and* more accurate needs a cheaper pressure solve, not a larger step.

### Numerical baseline (from the published validation document)

| Quantity, default hall | Quick 1.0 s (production) | Quick 0.025 s | Quick dt → 0 (estimate) | Standard 0.5 s | Fine 0.3 s |
|---|---|---|---|---|---|
| Server inlet maximum | 20.63 °C | 21.81 °C | 21.85 °C | 21.55 °C | 21.98 °C |
| Minimum rack Δp | −0.58 Pa | −5.55 Pa | −5.9 ± 0.3 Pa | −2.99 Pa | −3.97 Pa |
| Racks with negative Δp | 11 / 40 | 40 / 40 | – | 40 / 40 | 40 / 40 |

Temperatures: the production settings spread over 1.35 K, which is small against the design margins. Pressure: the
sign is the same everywhere, but the extent (11 versus 40 racks) and size (−0.6 versus −4 to −6 Pa) of the
negative cold-to-hot difference depend on the time step. Under the engineering principle of the brief this is a
"−4 versus −0.6 Pa, same sign" case: it does not reverse the finding, but it changes how many racks are flagged,
so it is a Phase 2 item (time-step sensitivity), not a reporting item.

### Audit of the current assessment (18 synthetic cases, Quick grid: 17 run, 1 stopped by the input check)

Each case had its expected engineering outcome written down before it was run. "Current" is what the results
panel shows today (copy of its logic), and the report's overall verdict.

| Case | Configuration | Expected | Current panel (thermal / pressure / numerical), overall | Finding |
|---|---|---|---|---|
| B0 | Default hall (40 racks x 10 kW, hot aisle, 3+1 units x 10 m3/s, 20 C) | PASS on all items (ample margin) | PASS / CHECK / PASS, pass | Correct. Default Quick result flags negative Δp (time-step sensitive, see above). |
| C1 | Cooling capacity below the load: 3 running x 100 kW = 300 kW vs 400 kW IT | FAIL cooling capacity (temperatures may look fine: fixed supply temperature) | PASS / CHECK / PASS, pass | **False PASS.** 300 kW capacity for 400 kW load; temperatures unaffected (fixed supply temperature). |
| C2 | Capacity not entered (default) | Cooling capacity NOT ASSESSED; must not read as PASS | PASS / CHECK / PASS, pass | No capacity statement at all; the overall verdict reads Pass. |
| A1 | Running supply below demand, 1 standby: 3 x 8.5 m3/s (ratio ~0.92) | FAIL airflow sufficiency (standby is the redundancy, not part of the duty) | PASS / CHECK / PASS, warning | **False PASS.** Supply 8 % short; panel PASS because a standby unit exists (report verdict: warning). |
| A2 | Running supply below demand, no standby: 3 x 8.5 m3/s, 0 standby | FAIL airflow sufficiency | FAIL / CHECK / PASS, fail | Correct (FAIL). |
| T0 | Supply 25.8 C: peak inlet about 0.6 K below the 27 C recommended limit | CHECK thermal (less than the engineering margin to the limit); currently PASS | PASS / CHECK / PASS, pass | **PASS without margin.** Peak server inlet 26.97 °C against 27 °C. |
| T1 | Elevated supply 26 C (max inlet near 27 C recommended limit) | CHECK thermal (insufficient margin to the recommended limit) | ABOVE REC. / CHECK / PASS, warning | Correct. |
| T2 | Supply 28 C | CHECK/ABOVE REC. thermal; FAIL if any inlet > 32 C | ABOVE REC. / CHECK / PASS, warning | Correct. |
| T3 | Supply 14 C (below the A1 allowable minimum 15 C) | FAIL thermal (inlets below allowable minimum) | PASS / CHECK / PASS, fail | **False PASS.** All inlets 14.6 °C, below the 15 °C allowable minimum; the report verdict says Fail, the panel PASS. |
| N1 | Run stopped after 40 steps (not converged) | INCONCLUSIVE: thermal and pressure results must not show PASS | PASS / CHECK / CHECK, pass | **False PASS.** Run stopped after 40 steps: thermal PASS and overall Pass beside "Numerical CHECK". |
| F1 | One running unit failed, standby starts (N+1 holds) | Failure: PASS/CHECK by temperature; redundancy used up (no standby left) | PASS / CHECK / PASS, pass | Correct, but no statement that the redundancy is used up. |
| F2 | Two adjacent units failed (fixed control): 2 running | FAIL airflow sufficiency and failure assessment | FAIL / CHECK / PASS, fail | Correct (FAIL). |
| F3 | Two distributed units failed (end units 0 and 3): 2 running | FAIL airflow sufficiency and failure assessment | FAIL / CHECK / PASS, fail | Correct (FAIL). |
| D1 | One 60 kW rack (R2-05) among 10 kW racks, units 3 x 11 m3/s | Hotspot at R2-05 / its cold aisle identified; CHECK or FAIL there | PASS / CHECK / PASS, pass | **Expectation not met.** The 60 kW rack does not show as a temperature hotspot (its inlet stays cold); it shows only as negative Δp around it. Investigate in Phase 3. |
| R1 | No containment, ratio ~1.08 | Recirculation CHECK if significant; thermal by temperature | FAIL / N/A / PASS, fail | Correct (FAIL); recirculation (52 %) has no status of its own. |
| R2 | No containment, running supply below demand (3 x 8.5, 1 standby) | FAIL airflow; significant recirculation | FAIL / N/A / PASS, fail | Correct (FAIL). |
| L1 | Cold-aisle containment, high leakage | Containment effectiveness CHECK if recirculation/bypass significant | FAIL / CHECK / CHECK, fail | FAIL while not converged (exceedance 4 K, robust); recirculation has no status. |
| S1 | Sealed hot aisle with closed end doors | INCONCLUSIVE (unsupported) | input error, no run | Stopped before the run (input check): safe, but no assessment status. |

**Confirmed false PASS paths**

1. **Cooling capacity below the load (C1)**: PASS, because the solver holds the supply temperature whatever the capacity.
2. **Running airflow below demand with a standby unit (A1)**: the panel shows PASS; only the report verdict says warning.
3. **Inlets below the allowable minimum (T3)**: the panel checks only the upper limits and shows PASS; the report says Fail.
4. **Run not converged (N1)**: thermal PASS and overall Pass next to a numerical CHECK.

Also: PASS with no margin (T0, 0.03 K under the limit); redundancy used up after a failure not stated (F1);
recirculation of 48 to 52 % has no status of its own (R1, L1); a concentrated 60 kW rack is not detected as a
temperature hotspot (D1, expectation not met: to investigate, not to adjust).

## Phase 1: failure detection and false PASS prevention

### Existing limitations

1. Cooling capacity is checked only as a pre-run warning. The solver supplies air at the set temperature whatever
   the capacity, so temperatures can never reveal a capacity shortfall, and the verdict ignores it.
2. Airflow below demand only fails when there is no standby unit; with a standby unit the panel shows PASS.
3. The panel checks only the upper temperature limits; inlets below the allowable minimum show PASS (while the
   report verdict says Fail: the two disagree).
4. A run that has not converged still shows a thermal PASS and an overall Pass.
5. PASS needs no margin: an inlet 0.1 K under the recommended limit passes.
6. Recirculation, bypass and failure scenarios have no status of their own.

### Approach and changes implemented

`src/lib/airflowsim/engineering.ts` assesses seven items independently and returns, for every CHECK / FAIL /
INCONCLUSIVE, the observed deficiency, the affected location (rows and racks), the engineering consequence, the
recommended investigation and the relevant uncertainty. The results panel, the report and the Excel export all call
the same function with the same margins, so the three always agree (checked in the browser: identical statuses in
the panel, the PDF report and the workbook for the default hall, a changed margin and a capacity shortfall).

| Item | Basis | FAIL | CHECK | INCONCLUSIVE | NOT ASSESSED |
|---|---|---|---|---|---|
| Cooling capacity | Load (IT air share + equipment) vs running units × capacity | load > capacity | load above (1 − capacity margin) × capacity | – | capacity not entered |
| Airflow sufficiency | Running supply / required | ratio < 1.00 (standby is redundancy, not duty) | ratio below 1 + airflow margin | – | – |
| Thermal compliance | Every server and rack inlet, upper **and lower** limits | any inlet outside allowable | outside recommended, or closer to it than the thermal margin | run not reliable and the exceedance is within the thermal margin | – |
| Airflow distribution | Rack cold-to-hot Δp (contained), far-end rise (open) | – | negative Δp at any rack; aisles under-resolved; far-end rise | run not reliable | – |
| Recirculation and bypass | Worst rack recirculation, bypass | – (only through another requirement) | above the recirculation or bypass threshold | run not reliable | – |
| Equipment failure | Scenario with failed units: capacity, airflow, thermal after the failure | any of those FAIL | any CHECK, or no standby left | – | no failed unit in the scenario |
| Numerical reliability | Convergence groups and energy / mass balance (2 %) | – | – | not converged, balance off, earlier version | – |

**Overall** = the worst assessed item (FAIL > INCONCLUSIVE > CHECK > PASS), and at least CHECK when the unit
cooling capacity is not entered. A missing capacity never stops the simulation. A non-converged run can never give
PASS, and acceptable temperatures can never hide a capacity or airflow deficiency.

**Screening margins: preliminary screening policies** (defaults agreed 2026-12-18; Advanced settings, Operating
conditions). They are engineering screening policies, not numerical uncertainty values, and they change the
assessment only: changing one re-assesses the existing result without a rerun. In particular the 2 K thermal margin
is a screening policy chosen by engineering judgement. It is not derived from an uncertainty analysis and is not
claimed to cover the numerical (mesh, time step, convergence) and physical (turbulence and boundary modelling, server
and leakage data, real operating conditions) uncertainties of a result. Known numerical errors are reported
separately (numerical reliability item, time-step check) and are not assumed to be absorbed by the margin.

| Policy | Default | Range |
|---|---|---|
| Thermal margin | 2 K | 0–10 K |
| Airflow margin | 5 % | 0–50 % |
| Cooling capacity margin | 10 % | 0–50 % |
| Recirculation threshold | 10 % | 0–100 % |
| Bypass threshold | 20 % | 0–100 % |

The margins are saved in the project file; files without them use the defaults. No correction factor, artificial
leakage or solver change.

Interface: the three assessment rows are replaced by seven compact rows in the same table (item and its short finding
on the left, status on the right; on phones item and status only). The detail sections keep their form: thermal,
airflow distribution (formerly "pressure differential") and numerical reliability as before, plus a one-line section
for a FAIL in capacity, airflow or equipment failure. The report adds an "Engineering assessment" table per scenario
and, in the full report, the deficiency, location, consequence, investigation and uncertainty of every item that is
not PASS; the Excel scenario sheets carry the same rows. "Verdict" in the scenario comparisons is now the overall
assessment. The inlet-only verdict rows in Calculation details were removed (they disagreed with the margin rule).

Manual unit failure selection and the existing worst-case helper (both end units and the middle unit) stay as they
are; no automatic search over failure combinations.

### Before and after (same 17 runs, final margins)

| Case | Current panel (thermal), overall | Capacity | Airflow | Thermal | Distribution | Recirc./bypass | Failure | Numerical | **Proposed overall** |
|---|---|---|---|---|---|---|---|---|---|
| B0 | PASS, pass | – | P | P | C | P | – | P | **CHECK** |
| C1 | PASS, pass | **F** | P | P | C | P | – | P | **FAIL** |
| C2 | PASS, pass | – | P | P | C | P | – | P | **CHECK** |
| A1 | PASS, warning | – | **F** | C | C | C | – | P | **FAIL** |
| A2 | FAIL, fail | – | **F** | C | C | C | – | P | **FAIL** |
| T0 | PASS, pass | – | P | C | C | P | – | P | **CHECK** |
| T1 | ABOVE REC., warning | – | P | C | C | P | – | P | **CHECK** |
| T2 | ABOVE REC., warning | – | P | C | C | P | – | P | **CHECK** |
| T3 | PASS, fail | – | P | **F** | C | P | – | P | **FAIL** |
| N1 | PASS, pass | – | P | I | C | I | – | I | **INCONCLUSIVE** |
| F1 | PASS, pass | – | P | P | C | P | C | P | **CHECK** |
| F2 | FAIL, fail | – | **F** | **F** | C | C | **F** | P | **FAIL** |
| F3 | FAIL, fail | – | **F** | **F** | C | C | **F** | P | **FAIL** |
| D1 | PASS, pass | – | P | P | C | P | – | P | **CHECK** |
| R1 | FAIL, fail | – | P | **F** | C | C | – | P | **FAIL** |
| R2 | FAIL, fail | – | **F** | **F** | C | C | – | P | **FAIL** |
| L1 | FAIL, fail | – | P | **F** | C | I | – | I | **FAIL** |

P = PASS, C = CHECK, **F** = FAIL, I = INCONCLUSIVE, – = not assessed. All four confirmed false PASS cases
(C1, A1, T3, N1) and the no-margin case (T0) no longer give PASS. No case that was FAIL before is less severe
now. The default hall (B0) reads CHECK overall: no unit capacity entered, and negative rack Δp on Quick (already
shown today as "Pressure CHECK").

### Regression tests

- `tests/engineering.test.ts` (26 tests, synthetic results): every false PASS path (C1, A1, T3, T0, N1); threshold
  boundaries for all five margins, on both sides of each limit (thermal high and low side, airflow 0.999 / 1.000 /
  1.05, capacity 90 % and 100 %, recirculation and bypass at and just above the threshold); missing capacity
  (overall CHECK, does not lift FAIL or INCONCLUSIVE); margins set in the inputs; out-of-range margins; margins not
  part of the simulation input and saved in the project file; non-convergence with gross and marginal exceedance;
  failure scenarios.
- `tests/engineering.solver.test.ts` (8 tests, solver on the Quick grid): default hall, C1, C2, A1, T3, N1, F1
  (one unit failed, redundancy used up), F2 (adjacent failures, located by row).
- Full suite: **171 passed, 2 skipped** (16 files; 137 before Phase 1). Production build passes. Browser: panel,
  report and Excel identical in three states; no clipped text at 1366 px or 390 px; no console errors.

### Remaining limitations

- A concentrated high-density rack (case D1, one 60 kW rack) does not show as a temperature hotspot: with the room
  as the cold plenum its inlet stays cold. Its effect shows as negative Δp around it (distribution CHECK). Whether
  that is physically right, or the model under-predicts local starvation, needs an independent CFD comparison
  (Phase 3 / Phase 5).
- The sealed hot aisle with closed end doors is still stopped before the run (Phase 2 item: coupled pressure
  solution).
- The default Quick result shows the distribution CHECK (negative Δp at 11 racks) that comes with the time-step
  sensitivity above; Phase 2 addresses the cause.

## Phase 2: pressure solver, time step and refinement policy

Status: multigrid **implemented and enabled** (development branch). Automatic time step **implemented as an option,
not enabled**. Refinement policy **proposed, not implemented**: for review. Nothing is merged or published.
(Superseded by Phase 3: every run is now refined; the probe proposed here was implemented, evaluated and not adopted.)

### Changes implemented

- **Multigrid preconditioner** for the pressure CG (`ffd/wasm/ffd_wasm.c`): unsmoothed 2×2×2 aggregation, Galerkin
  coarse operators, symmetric V-cycle (forward Gauss-Seidel before, backward after, 20 symmetric sweeps on the
  coarsest level of at most 512 cells). Same matrix, same tolerance (relative residual 1e-4) and same iteration
  limit as before; only the preconditioner changes. Jacobi stays available (`precond: 0`). Default in
  `modelRunOptions`: multigrid.
- **Automatic time step** (`ffdrunner.ts`, option `autoDt`, constant `AUTO_DT`, off by default): after convergence
  at the model time step the step is set so that the 90th-percentile Courant number of the converged field is 1;
  the convergence window restarts and the run converges again over a full window. The same physical-time budget
  applies. A run that does not converge at the model step does not switch. The result reports both steps, the
  Courant numbers and a two-level time-step indicator (see below); the report and the solver log show the steps.
- **Numerical reliability item**: when the automatic step was used, the indicator is shown, and it gives CHECK
  if it exceeds the thermal margin. It is an indicator, not a bound (see "Time-step error indicator").
- Profiling exports (no effect on the results): `ffd_proj_ms`, `ffd_cg_total`, `ffd_courant`, `ffd_set_dt`,
  `ffd_set_precond`, `ffd_set_mg`.

### Multigrid: accuracy and performance (solo runs, nothing else running)

Reference hardware as in Phase 0 (Node 20, single thread). "Pressure" = wall time of the pressure projection.

| Case | Jacobi CG: total / pressure / CG iter. per step | Multigrid: total / pressure / CG iter. per step | Total run time saved |
|---|---|---|---|
| 40 racks, Quick | 4.3 s / 2.7 s / 175 | 2.5 s / 1.0 s / 17 | 42 % |
| 504 racks, Quick | 40.9 s / 27.7 s / 237 | 24.1 s / 10.6 s / 27 | 41 % |
| 40 racks, Standard | 70.2 s / 52.4 s / 272 | 27.6 s / 10.7 s / 18 | 61 % |
| 100 racks, Standard | 111 s / 76.2 s / 213 | 57.3 s / 20.9 s / 16 | 49 % |
| 40 racks, Fine | 646 s / 528 s / 359 | 194 s / 76.7 s / 21 | 70 % |

Results are the same to the CG tolerance: in every case the same number of steps to convergence, peak server and
rack inlet within 0.01 K, minimum rack Δp within 0.01 Pa, the same negative-Δp racks (139 of 504 vs 140 once) and
the same engineering verdicts (all 18 matrix runs and all 5 solo pairs). The fields are not bit-identical (different
rounding inside CG). After multigrid the pressure solve is 36 to 44 % of the run time (was 63 to 82 %).

### Time step: accuracy against the dt → 0 limit (40-rack default hall, normal operation)

Largest server inlet, °C. The limit is estimated from successive halvings (Richardson, observed order).

| Grid | Model dt | C90 = 2 | C90 = 1 | Further halvings | Estimated limit | Error at model dt |
|---|---|---|---|---|---|---|
| Quick (h 0.5 m) | 20.63 (1.0 s) | 21.47 | 21.63 | 21.73 (0.1 s), 21.78 (0.05 s), 21.81 (0.025 s) | 21.85 | 1.2 K |
| Standard (h 0.3 m) | 21.55 (0.5 s) | 21.66 | 21.79 | 21.81 (0.125 s), 21.87 (0.0625 s) | 21.93 | 0.4 K |
| Fine (h 0.2 m) | 21.98 (0.3 s) | 22.03 | 22.15 | 22.10 (0.15 s), 22.20 (0.075 s) | about 22.3 | about 0.3 K |

The automatic step costs time. Same 40-rack hall, solo: Quick 2.5 s (multigrid, model step) against 11.7 s
(multigrid, automatic step) and 21.1 s (Jacobi, automatic step); Standard 27.6 s against 113 s.

### Before and after matrix (40 racks; Quick, Standard, Fine; normal, two FWUs failed, 60 kW rack)

Before = production (Jacobi, model step). After = multigrid + automatic step (C90 = 1). Runs made three at a time,
so the times are relative (solo times above). All runs: all four convergence groups met (thermal, pressure,
momentum, conservation); mass imbalance < 0.01 %; energy balance within 0.06 %.

| Grid · scenario | Run time before → after | Pressure time · CG/step | dt min / max / mean (s) | Rack / server max (°C) | Δp min / mean (Pa) | Recirc / bypass (%) | Verdict change |
|---|---|---|---|---|---|---|---|
| Quick · normal | 5.3 → 23 s | 3.3 → 8.0 s · 175 → 14 | 1 → 0.2 / 1 / 0.33 | 20.63 / 20.63 → 21.30 / 21.63 | -0.58 / 0.37 → -4.26 / -2.07 | 5.0 / 7.9 → 9.8 / 8.4 | none |
| Quick · FWU failure | 9.3 → 21 s | 5.9 → 8.7 s · 187 → 17 | 1 → 0.22 / 1 / 0.41 | 30.31 / 35.42 → 30.68 / 35.46 | -11.9 / -11.0 → -15.1 / -13.8 | 46.2 / 0 → 47.1 / 0 | none (FAIL) |
| Quick · high density | 5.5 → 19 s | 3.2 → 6.6 s · 166 → 12 | 1 → 0.17 / 1 / 0.29 | 20.82 / 20.98 → 21.29 / 21.68 | -3.43 / -0.71 → -7.95 / -3.84 | 6.4 / 5.9 → 9.7 / 6.5 | none |
| Standard · normal | 98 → 163 s | 69 → 58 s · 272 → 14 | 0.5 → 0.14 / 0.5 / 0.23 | 21.26 / 21.55 → 21.43 / 21.79 | -2.99 / -1.79 → -5.30 / -2.99 | 9.5 / 8.5 → 10.7 / 8.9 | recirculation PASS → CHECK |
| Standard · FWU failure | 155 → 215 s | 111 → 87 s · 285 → 17 | 0.5 → 0.15 / 0.5 / 0.26 | 30.25 / 35.47 → 30.30 / 35.56 | -11.8 / -10.6 → -15.4 / -13.5 | 46.1 / 0 → 46.2 / 0 | none (FAIL) |
| Standard · high density | 125 → 294 s | 86 → 110 s · 249 → 15 | 0.5 → 0.12 / 0.5 / 0.20 | 21.43 / 21.69 → 21.61 / 21.97 | -6.10 / -3.17 → -9.46 / -4.88 | 10.7 / 6.7 → 11.8 / 7.2 | none |
| Fine · normal | 908 → 1340 s | 731 → 507 s · 359 → 18 | 0.3 → 0.11 / 0.3 / 0.17 | 21.50 / 21.98 → 21.63 / 22.15 | -3.97 / -2.59 → -5.99 / -3.46 | 11.1 / 9.0 → 11.9 / 9.2 | none |
| Fine · FWU failure | 1886 → 1449 s | 1544 → 578 s · 373 → 22 | 0.3 → 0.11 / 0.3 / 0.18 | 30.31 / 35.51 → 30.44 / 35.66 | -11.8 / -10.9 → -15.6 / -13.3 | 46.2 / 0 → 46.5 / 0 | none (FAIL) |
| Fine · high density | 975 → 827 s | 720 → 307 s · 228 → 17 | 0.3 → 0.09 / 0.3 / 0.15 | 21.67 / 22.19 → 21.83 / 22.41 | -7.82 / -4.22 → -10.7 / -5.49 | 12.2 / 7.2 → 13.3 / 7.5 | none |

Engineering assessment in the 40-rack hall: one verdict changes (Standard, normal: recirculation 9.5 → 10.7 %,
across the 10 % threshold: a numerical difference at a threshold, CHECK either way overall). The Δp values move
by several Pa; the distribution verdict (CHECK, negative Δp) does not change. Overall verdict: unchanged in all 9.

### Large halls: the screening misses the temperature rise (504 racks, 27.6 × 37.2 m)

| 504 racks, peak server inlet °C | Quick dt 1 s | dt 0.5 | dt 0.25 | C90 = 2 | C90 = 1 | C90 = 0.5 | Limit (est.) |
|---|---|---|---|---|---|---|---|
| Normal | 20.63 | 21.06 | 22.27 | 22.15 | 23.23 | 23.67 | about 24.0 |
| One FWU failed | 24.10 | | | 27.14 | 28.34 | 29.01 | about 29.9 |
| Two FWUs failed | 27.87 | | | | 31.33 | | |
| 4 × 60 kW mid-hall | 20.63 | | | | 21.31 | | |
| 3 × 50 kW hall end | 21.04 | | | 24.97 | 26.02 | | |
| Standard grid, normal | 21.01 (dt 0.5) | | | | 22.29 (dt 0.082) | | |

Cause, by test:
- **Not insufficient simulated time**: the Quick run forced to 800 s of air time stays at 20.63 °C throughout.
- **Not mesh resolution**: Standard at dt 0.5 gives 21.01 °C, the same as Quick at dt 0.5 (21.06 °C). At small
  steps the mesh does matter (C90 = 1: Quick 23.23, Standard 22.29 °C).
- **Time step (numerical diffusion)**: the fan walls of the large hall drive faster air (C90 at dt 1 s: 7.1 against
  5.0 in the 40-rack hall; up to 7.6 with failed units). At these Courant numbers the semi-Lagrangian step smears
  the recirculation at the rows near the fan walls (rows 2–3 and 12–13) to nothing. The hotspot appears only at
  smaller steps.
- **Not hall size alone**: 100, 250, 300 and 408-rack halls showed shifts of 0.01 to 0.13 K.

Engineering consequence: the screening gives **false PASS on the thermal item** (one FWU failed: 24.1 °C, PASS,
against 28.3 °C, above the recommended limit; hall-end cluster: 21.0 against 26.0 °C) and could give CHECK where
the refined result is FAIL near the allowable limit (two FWUs failed: 27.9 against 31.3 °C, 0.7 K below 32 °C).
Even C90 = 1 leaves about 0.75 K (normal) to 1.5 K (FWU failure) in the 504-rack hall.

### Time-step error indicator: why it under-reads

The two-level indicator e = (S2 − S1)·dt2 / (dt1 − dt2) assumes first-order convergence and both levels in the
asymptotic range. Observed order: Quick 40 racks p ≈ 0.8–0.9 below 0.2 s; Standard p ≈ 0.3 to 0.95; Fine p ≈ 0.1
(slow); 504 racks: the change grows when dt is halved from 1 to 0.5 to 0.25 s (pre-asymptotic: the recirculation
first appears). From the model step it reads 0.42 K where about 0.75 K remains (504 racks), 0.11 against about
0.3 K (Fine). From C90 = 2 and 1 it reads 1.08 against about 0.75 K (normal) but 1.2 against about 1.5 K (FWU
failure). **Conclusion: indicator only; not a bound and not a refinement criterion.**

### Quick refinement rules (development cases, then hold-out cases)

Reference: always refine (C90 = 1). "Needs refinement": any of the seven verdicts differs between screening and
reference. "Missed critical": a reported verdict less severe than the reference where the reference is CHECK or
FAIL. Time saved: against always refining, from the same runs. Probe: after the screening converges, 30 s of air
time at the refined step; shift of the largest server inlet and of the largest rack inlet.

Development (23 cases: 16 × 40 racks covering capacity, airflow, temperatures, failures, density, open hall,
leakage; 100, 300 and five 504-rack halls):

| Rule | Need | Refined | Unnecessary | Missed critical | Changed verdicts | Time saved |
|---|---|---|---|---|---|---|
| R0 never refine | 8 | 0 | 0 | 8 (8 false PASS) | 8 cases | 80 % |
| R1 always refine | 8 | 23 | 15 | 0 | 0 | 0 % |
| R2 proximity: thermal margin < 2 × margin, recirc > 6 %, bypass > 12 % | 8 | 22 | 15 | 1 (S220 recirculation) | 1 | 1 % |
| R3 size > 100 racks or R2 | 8 | 22 | 15 | 1 | 1 | 1 % |
| **R4 probe shift ≥ 0.2 K** | 8 | 18 | 10 | **0** | 0 | 9 % |
| R5 R4 or size > 100 racks | 8 | 19 | 11 | 0 | 0 | 4 % |

R2 triggers almost always: with 20 °C supply the margin to the lower recommended limit is about 2.6 K in every case.
It relies on the predicted temperature and still misses a case. Size alone is not a reliable indicator (see above).

Hold-out (14 cases defined before any rule was derived: 40 to 504 racks, hot, cold and no containment, failures,
clusters, high leakage, supply 23 to 25.5 °C; 13 evaluated, V13 did not converge at screening and is INCONCLUSIVE
under every rule):

| Rule | Need | Refined | Unnecessary | Missed critical | Changed verdicts | Time saved |
|---|---|---|---|---|---|---|
| R0 never refine | 2 | 0 | 0 | 2 (V12, V14: thermal and recirculation false PASS) | 2 | 79 % |
| R1 always refine | 2 | 13 | 11 | 0 | 0 | 0 % |
| R2 / R3 | 2 | 13 | 11 | 0 | 0 | 0 % |
| **R4 probe shift ≥ 0.2 K** | 2 | 9 | 7 | **0** | 0 | 29 % |

Smallest probe shift among cases that needed refinement: 0.62 K (threshold 0.2 K). Probe cost: about 45 % of the
screening time. "Unnecessary" refinements are numerically real (0.3 to 2.7 K shifts) but did not change a verdict.

### Recommendation (for review; production defaults not changed)

- **All modes**: keep multigrid (done; regression suite passes).
- **Quick**: screening at the model step (multigrid), then the 30 s probe at the C90 = 1 step; full refinement at
  C90 = 1 if the largest server or rack inlet moves by 0.2 K or more. No new user input. Expected solo cost:
  40 racks 3.6 s without refinement, 11.7 s with; 504 racks about 39 s without, 166 s with (target 3 min).
- **Standard and Fine**: the model step is adequate in the 40-rack hall (0.3 to 0.4 K, one threshold verdict),
  not in the 504-rack hall (recirculation PASS → CHECK on Standard). Recommend the same probe and conditional
  refinement. Large-hall refinement on Standard is far over the time target (504 racks: 79 min under load).
- The time-step indicator is shown for information only.

### Regressions and limitations (reported openly)

- The automatic step makes runs slower (Quick 40 racks: 2.5 → 11.7 s with multigrid). It is not enabled.
- Quick, C90 = 1, large halls: about 0.75 to 1.5 K remains. Large halls also show about 1 K mesh dependence
  between Quick and Standard at small steps. These residual errors are reported, not assumed to be covered by the
  2 K thermal margin, which is a screening policy (see "Screening margins").
- The probe follows the largest server and rack inlets; it does not follow recirculation directly. Thresholds are
  derived from 23 cases and checked on 13; more cases (other hall shapes, raised floor) are needed before relying on it.
- Standard and Fine probe behaviour is inferred from the 40 and 504-rack runs, not tested with the probe itself.

### Regression tests

- `tests/autodt.test.ts` (new, 3 tests): multigrid equals Jacobi CG (same steps, inlets within 0.01 K, Δp within
  0.05 Pa, at least 4 × fewer iterations); automatic step switches only after convergence, meets C90 = 1 within
  0.15, runs a full window and matches a direct run at the chosen step (0.05 K); a run not converged at the model
  step does not switch.
- `tests/engineering.test.ts` (+4): time-step indicator within the margin PASS, above it CHECK (both signs, custom
  margin), boundary equal to the margin PASS, no switch or no estimate unchanged, not converged INCONCLUSIVE.
- Worked example regenerated (multigrid). Full suite: **178 passed, 2 skipped**. Production build passes. Browser:
  panel, report and Excel identical; time step shown as before; no clipping; no console errors.

## Phase 3: time-step refinement policy (implemented)

Status: **implemented** (development branch): every run in every grid mode is refined. Nothing is merged or
published.

### Final policy by mode

| Mode | Policy | Reason |
|---|---|---|
| Quick | converge at the model step (1 s), then at the automatic step (C90 = 1), report the refined result | 13 of 36 development and 2 of 13 hold-out cases change a verdict between the two; a conditional trigger refined 34 / 36 and 9 / 13 cases and saved little |
| Standard | same | 5 of 33 development and 1 of 6 hold-out cases change a verdict; the shifts are smaller (0.23 to 0.34 K for the cases that need it), so a fixed trigger has little margin (0.3 K already misses 4 false PASS) |
| Fine | same | 1 of 8 cases changes a verdict (V04: the refined run shows a time-step error above the margin); a trigger at 0.2 K refines 6 / 8 |

No new input. A run stopped (by the user or the step limit) before the refined stage converges reports the converged
screening result with the numerical item CHECK ("time-step refinement not completed"); the overall result cannot be
PASS. This is shown in the panel (time step line), the report (solver table: "Time-step refinement" row; numerical
item) and the Excel export (same engineering rows). The response of the inlets over the first 30 s at the refined step
is recorded and reported as information (a sensitivity check, not an error bound).

The conditional trigger stays in the code as an option for studies (`probe.trigger` > 0); it is not used by default.

### Why the conditional probe was not adopted

Phase 2 proposed a 30 s probe at the refined step, refining only when the peak inlets moved 0.2 K or more. Phase 3
implemented it (with a local-inlet safeguard), selected the rule on development cases only, evaluated it unchanged on
hold-out cases, and extended the study to Standard and Fine. It gave zero observed false PASS in every set, but:

- it refined 84 to 97 % of the cases in the larger sets (Quick development 34 / 36, Standard development 32 / 33)
  and 67 to 83 % in the small ones;
- for a refined case it costs the same as always refining (the probe is the start of the refined stage); it saves
  time only for the kept cases (2 of 36 on Quick development);
- on Standard the cases that need refinement shift by only 0.23 to 0.34 K: the margin to a fixed 0.2 K trigger is
  small and depends on the grid.

Always refining is simpler, has no threshold to justify per grid, and is equally reliable in these data.

### Case accounting (30 → 23 → 37 development cases)

The Phase 2 tables say "Development (23 cases)": 16 of the 30 Quick screening cases plus 7 larger halls (100, 300 and
five 504-rack halls). The 16 were hand-picked, one or two per family, to keep the study time down; the selection was
made before the probe results but was not documented. Not probed in Phase 2: C1, A2, T1, T2, F3, R2, R3, L1, M1, S230,
S245, S255, O240, O250. Phase 3 runs all 30 + 7 = 37 (36 evaluated, L1 excluded, below). Five of the fourteen needed
refinement (T1, T2, S230, S245, S255); a 0.2 K trigger catches all of them, a 0.5 K trigger misses T2 (0.48 K).

Hold-out: 14 cases defined before any rule was derived (V01 to V14). Standard: the 30 development cases, r100, r300,
r500 and 7 hold-out cases (V01, V02, V04, V05, V09, V10, V11). Fine: B0, F2, D1, R1, S240, T0 and V04, V10.

### Exclusions (all kept in the accounting)

Each was investigated individually. All three are the same family: cold-aisle containment with an undersized cooling
or airflow limit, the cold aisle at strongly negative pressure and a genuinely unsteady flow.

| Case | Mode | Observation | Reported |
|---|---|---|---|
| L1 (cold containment, high leakage, 200 kW unit capacity) | Quick | cold aisle −9 Pa; per-server inlets swing 2 to 6 K per convergence window while the peak stays at 36.2 °C; 800 steps | numerical INCONCLUSIVE, thermal FAIL, overall FAIL |
| V13 (180 racks, cold containment, high leakage, 400 kW) | Quick | −16 Pa; peak still rising 0.5 K over the last 150 s at the step limit | INCONCLUSIVE, thermal FAIL (37.9 °C), FAIL |
| V04 (cold containment, 25 °C supply, 200 kW) | Standard | converged on Quick and Fine; on Standard the peak swings 40.7 to 41.2 °C, −14.5 Pa, to the step limit | INCONCLUSIVE, thermal FAIL, FAIL |

None of them can give a PASS; no refinement rule changes their result.

### Rule evaluation (development first, hold-out unchanged)

"Need": any of the seven verdicts differs between screening and refined result. "Missed critical": a reported
verdict less severe than the refined one where that is CHECK or FAIL. Time saved: against always refining, from the
same runs (parallel timings, see below). Local inlet: any single server or rack inlet moved by the trigger.

| Set | Cases | Need | Never refine: false PASS | Peak 0.2 K: refined / missed | Peak 0.3 K: missed | Peak 0.5 K: missed | 0.2 K + local: refined / missed / saved |
|---|---|---|---|---|---|---|---|
| Quick development | 36 | 13 | 13 | 30 / 0 | 0 | 1 (T2) | 34 / 0 / 3 % |
| Quick hold-out | 13 | 2 | 2 (V12, V14) | 9 / 0 | 0 | 0 | 9 / 0 / 27 % |
| Standard development | 33 | 5 | 5 | 26 / 0 | 4 | 4 | 32 / 0 / 6 % |
| Standard hold-out | 6 | 1 | 0 (screening more severe) | 4 / 0 | 0 | 0 | 5 / 0 / 16 % |
| Fine | 8 | 1 | 1 (V04 numerical) | 3 / 0 | 0 | 0 | 6 / 0 / 8 % |

Safeguards evaluated on the development sets: a thermal-zone change adds nothing beyond the local-inlet test (every
zone change came with a local shift of 0.2 K or more); a recirculation, bypass or thermal verdict change at the end of
the 30 s is unreliable (S220 and S230 on Quick are still PASS at the end of the probe and CHECK after refinement).
The rule (0.2 K, local inlets) was fixed on Quick development data and not changed afterwards; no fresh cases were
therefore needed. It is superseded by always refining.

### Runtime

Isolated (one run at a time, nothing else running). The machine was about twice as slow as during the Phase 2
measurements (the committed Phase 2 code, timed again the same way: default hall 5.0 s screening, 26.7 s refined,
against 2.5 s and 11.7 s then; same steps and iterations), so compare within the table:

| Case | Screening only | Conditional (0.2 K, local) | Always refined | Direct run from rest at the refined step |
|---|---|---|---|---|
| Quick, 40 racks (B0) | 5.1 s | 26.6 s (refined) | 26.7 s | 22.5 s |
| Quick, 40 racks, 14 °C supply (T3) | 5.0 s | 27.4 s (refined) | 27.8 s | 28.0 s |
| Quick, 100 racks | 11.4 s | 20.4 s (kept) | 58.3 s | 51.7 s |
| Quick, 300 racks | 38.5 s | 58.9 s (kept) | 180.1 s | 130.1 s |
| Quick, 504 racks | 55 s | 396.6 s (refined) | 390.4 s | 337.5 s |
| Quick, 504 racks, one unit failed | 85 s | 355.6 s (refined) | 354.1 s | 298.6 s |
| Standard, 40 racks (B0) | 69 s | 255 s (refined) | 261 s | 206 s |
| Standard, 100 racks | 132 s | 601 s (refined) | 591 s | 511 s |

The direct run at the refined step is 0 to 28 % faster than screening plus refinement, but its step is only known
from a converged screening field, and an interrupted direct run has no converged result to fall back on; not adopted.
Refined Quick runs of 504-rack halls take about 6 minutes, above the 3-minute target.

Parallel timings (17 study runs at once) are reported separately and are not runtimes: the probe cost 0.25 to 0.99
of the screening time (median about 0.5) and refined runs took 3 to 9 times the screening time.

### Engineering effect (examples, refined against screening)

Quick, default 40-rack hall: peak server inlet 20.63 → 21.63 °C, worst recirculation 5.0 → 9.8 %. 504 racks: peak
20.63 → 23.23 °C, recirculation 5 → 17 % (PASS → CHECK). Supply 24 °C (S240): thermal PASS → CHECK, recirculation
PASS → CHECK. The largest change of the peak inlet in the Quick sets was 5.0 K (r500e).

### Regression tests

- `tests/probe.test.ts` (new, 5 tests): every grid refines by default; the default equals the automatic time step
  alone (same steps, same field); the conditional option below its trigger returns the screening result unchanged;
  stopped in the first 30 s or later in the refined stage: screening result, refinement incomplete, numerical CHECK,
  overall not PASS.
- `tests/engineering.test.ts` (+4): refinement outcome in the numerical item (kept, refined, not completed,
  not converged).
- `tests/autodt.test.ts`: runs without the refinement where the test checks the automatic step alone.
- Worked example regenerated. Full suite: **187 passed, 2 skipped**. Production build passes. Browser (production
  build, default hall, Quick): full run 29 s, refined, panel, report and Excel identical (numerical PASS, time-step
  error 0.25 K); stopped during the refined stage: screening result, "time-step refinement not completed", numerical
  CHECK, overall CHECK in all three; stopped during screening: INCONCLUSIVE; no console errors.

### Limitations

- The refined step (C90 = 1) still leaves an error: about 0.75 to 1.5 K in the 504-rack halls on Quick (Phase 2).
  It is reported as the time-step indicator, not assumed covered by the 2 K screening margin.
- All cases are synthetic, rectangular halls with fan walls; raised floor and return plenums are not covered.
- Refinement makes every run slower: about 4 to 5 times the screening time for refined 40-rack halls (Quick 5 → 27 s,
  Standard 69 → 261 s on this machine), up to 7 times for 504 racks on Quick. Fine was not timed in isolation (8
  parallel cases only).

## Phase 4: enclosed hot aisles (rack gaps solved with the pressure)

Status: **implemented** (development branch). Nothing is merged or published.

### The problem

Sealed hot-aisle containment with closed end doors encloses the hot aisles completely: the rack faces are the only
path from the room to the returns. With fixed rack airflows the cold region has a fixed inflow (supply) and a fixed
outflow (racks) and no pressure reference, so the pressure solve has no solution unless the two match exactly, and
the room pressure is undetermined (verified earlier: it drifts without bound). The input check therefore stopped this
configuration.

### Change implemented

- **Coupled solve** (`ffd/wasm/ffd_wasm.c`, scheme 2 only). Each rack has three height bands (bottom, middle, top
  third). The gap flow q of a band adds to the server flow of its front face (out of the room) and its back face (into
  the hot aisle), distributed like the server flow. The orifice law q = C_d A √(2 Δp / ρ) (linear below 0.05 Pa, as
  before) is linearised at each rack coupling, q = q_c + G (Δp − Δp_c), and the change of q within each projection is
  solved together with the pressure increment: the pressure matrix gains the symmetric rank-1 term (G / Δt) s sᵀ per
  band, where s is the pressure difference between the fluid cells in front of and behind the band (weighted by
  the server flux of each face cell). The cold region and the hot aisles are coupled through the racks, so the room
  pressure is defined. After each solve the face velocities take the new flow, so mass is conserved in every step,
  not only at convergence. The multigrid preconditioner takes the diagonal of the rank-1 terms; the CG still uses
  the full matrix (same tolerance).
- **Where it is used**: only for sealed hot aisles with closed end doors and Rack gaps = Pressure
  (`modelRunOptions`, `gaps.implicit`). Open configurations keep the explicit, relaxed coupling (unchanged results;
  see the comparison below).
- **Input check**: the configuration is accepted with Rack gaps = Pressure. With Rack gaps = Fixed the message now
  directs the user to that option (or a low leakage level, or open end doors). No automatic switch.
- **Assessment** (enclosed hot aisles only). The supply keeps its imposed airflow, so the aisle differential pressure
  (room to hot aisle across the racks) is whatever the surplus or shortfall needs to pass the rack gaps. When the
  largest absolute aisle differential pressure exceeds **25 Pa** (about 0.1 in. w.c.; provisional warning threshold
  set by engineering judgement, not a fan rating):
  - airflow distribution: **CHECK** ("aisle differential pressure reaches X Pa");
  - airflow sufficiency: **INCONCLUSIVE**, "airflow feasibility not established" (an airflow FAIL stays FAIL), so the
    overall result cannot be PASS;
  - both texts state that the aisle differential pressure is not the fan wall external static pressure (filters,
    coils, return path), which is not modelled, and that the fan response to pressure is not modelled.
  Below 25 Pa the items are assessed as before; the distribution finding also gives the largest |Δp|, and the
  airflow finding states the value with "below the provisional 25 Pa threshold (not a fan check: fan delivery against
  it is not confirmed)". Staying below the threshold is not confirmation that the selected fans deliver the required
  airflow: the threshold is an engineering screening judgement, the fan curve is not modelled, and the aisle
  differential pressure must be added to the design external static pressure when the fans are selected.
- **Incompatible configuration rejected**: an enclosed hot aisle with no rack-gap area (zero effective leakage) has
  no solution when supply and rack airflow differ; the input check stops it. (Every pressure-driven gap level has at
  least 0.5 % open area, so this is a guard, not a reachable state through the interface; with Rack gaps = Fixed the
  enclosed case is stopped as before.)
- **OpenFOAM export**: refused for enclosed hot aisles with an explanation (fixed rack airflows without gap flow have
  no consistent outlet); the README states the same if the case is generated by other means.
- Model description: one sentence when the hot aisles are enclosed.

### Verification (synthetic cases; Quick unless stated)

| Check | Result |
|---|---|
| New build, no bands defined: identical to the previous build (40-rack hall, pressure gaps, explicit) | same temperature hash |
| Zero gap area: implicit = explicit | identical temperature field (max difference 0) |
| Open hall, implicit vs explicit, model step | peak 20.41 / 20.41 °C; recirculation 2.2 / 2.3 %; total gap flow 0.556 / 0.555 m³/s; band Δp within 0.02 Pa |
| Open hall, implicit vs explicit, automatic step (C90 = 1) | peak 21.21 / 21.21 °C; recirculation 6.1 / 6.1 %; bypass 10.7 / 10.7 %; Δp within 0.001 Pa |
| Enclosed, balanced supply (demand control, margin 1.00: 27.64 m³/s) | net gap flow 0.000 m³/s; band Δp −1.2 to +1.0 Pa (bottom bands hot to cold, top bands cold to hot, net zero); recirculation 2.5 % |
| Enclosed, 10 % supply surplus (30.0 against 27.64 m³/s) | gap flow 2.3612 m³/s cold to hot = surplus; room +6.5 to +9.6 Pa; mass imbalance 4 × 10⁻⁷; heat balance 1.000; inlets at supply |
| Enclosed, supply shortfall (25.5 against 27.64 m³/s) | gap flow −2.1388 m³/s (hot to cold) = shortfall; room −5.6 to −7.7 Pa; recirculation 8.1 %; peak 21.09 °C; airflow FAIL |
| Gap area, surplus: low (0.5 %) / medium (2 %) / high (5 %) | gap flow 2.361 m³/s in all three; aisle Δp +127 to +130 / +6.5 to +9.6 / −0.1 to +2.8 Pa (about 1 / A², orifice law); low: airflow INCONCLUSIVE |
| Gap area, shortfall (reversed direction): low / medium / high | gap flow −2.139 m³/s in all three; Δp −107 to −105 / −7.7 to −5.6 / −2.2 to −0.1 Pa; recirculation 7.8 / 8.1 / 10.1 %; airflow FAIL (supply short) |
| Time step (automatic step, about 0.2 s) | surplus: peak 20.00 °C unchanged, gap total unchanged (fixed by mass balance), Δp 4.4 to 10.7 Pa; shortfall: recirculation 8.6 %, peak 21.20 °C (+0.11 K) |
| Grid (Standard) | surplus: peak 20.00 °C, Δp 5.6 to 10.2 Pa; shortfall: peak 21.14 °C, recirculation 8.2 % |
| 100 racks, enclosed, surplus | gap flow 6.910 m³/s = surplus (76.006 − 69.097); converged in 22 s under load; 12 CG iterations per step |
| Large surplus through small gaps (45 % surplus, low blanking) | converged, exact mass balance, Δp about 3,530 Pa: correct for a fixed-flow supply, physically meaningless; airflow INCONCLUSIVE, distribution CHECK, overall INCONCLUSIVE |
| Oscillation | all runs converged under the existing gap-flow criterion (total gap flow change below 1 % of the rack airflow over the window) |

### Limitations

- Fixed-airflow supply: the aisle pressure follows from the supply surplus or shortfall through the gaps; fan curves
  are not modelled (hence INCONCLUSIVE above 25 Pa). The 25 Pa threshold is provisional.
- The timings above are with the model time step; with the Phase 3 refinement every run is also refined.
- The gap model itself is unchanged (three bands per rack, orifice law, C_d and open-area levels as before); bypass
  and recirculation through the gaps remain sensitive to the time step in open configurations (UI warning kept).
- Not reproduced by the OpenFOAM export.

### Regression tests

- `tests/sealedgaps.test.ts`: the input check accepts the enclosed case with pressure-driven gaps and directs to it
  otherwise; implicit coupling only where needed; surplus case (gap flow = surplus within 0.1 %, all bands cold to
  hot, mass and energy); shortfall case (gap flow = shortfall, recirculation, inlets above supply); gap area sets the
  aisle pressure, not the gap flow; balanced supply gives no net gap flow; zero-area identity and open-hall agreement
  of implicit and explicit coupling; OpenFOAM README note.
- `tests/engineering.test.ts` (+1): enclosed hot aisles above 25 Pa (both signs): distribution CHECK, airflow
  INCONCLUSIVE, overall INCONCLUSIVE, aisle Δp distinguished from external static pressure; an airflow FAIL stays
  FAIL; below 25 Pa unchanged (PASS possible); no threshold when not enclosed.
- Worked example regenerated for the new solver build: fields, rack inlets, steps and assessment identical to
  Phase 3 (only the build hash and wall-clock timings differ). Full suite: **192 passed, 2 skipped**. Production build
  passes. Browser (production build, loaded project files): sealed with fixed gaps: Run disabled with the message;
  sealed with medium gaps: runs (25 s), largest |Δp| 9.6 Pa, overall CHECK; sealed with low gaps: 130 Pa, airflow
  INCONCLUSIVE, distribution CHECK, overall INCONCLUSIVE, external static pressure distinction in panel, report and
  Excel; OpenFOAM export refused with the explanation; no console errors.

## Phase 5: performance (first round) and optimisation proposal

Requested after review of Phases 3 and 4 (2026-12-19):
- find the runtime bottlenecks before changing the numerical method;
- assess adaptive time stepping, initialisation, convergence acceleration, WebAssembly optimisation and parallel
  execution.

Targets, all on the refined solver:

| Run | Target |
|---|---|
| Quick, 40 racks | 15 s |
| Quick, 100 racks | 45 s |
| Quick, 504 racks | 180 s |
| Standard, 40 racks | 120 s |

Constraints: no empirical factors and no weakened safeguards.

### Measurement method

- **Pinning.** The reference laptop (Core Ultra 5 135H) mixes performance and efficiency cores. Unpinned
  single-thread timings varied by up to 2× depending on the core. Every timing below is therefore pinned to one
  performance core at high priority.
- **Pairing.** Baseline and candidate ran at the same time on two different performance cores, with the same case
  and the same input.
- **Earlier timings.** The Phase 3 timings were unpinned and are not directly comparable with these (Quick 40 racks:
  26.7 s unpinned, 21.0 s pinned for the same code).
- **Fields.** Compared by SHA-256 of T, U, V, W and p after 200 steps. Results compared through the full
  engineering digest.

### Where the time goes (profile of the refined solver)

| Function | Quick 40 racks | Quick 504 racks (per step) | Role |
|---|---|---|---|
| `Gauss_Seidel` (upstream) | 40 % | 16 %¹ | implicit diffusion of u, v, w: always 20 sweep pairs, about 120 sweeps per step |
| `w_mg_gs`, `w_mg_vcycle` | 22 % | 26 % | multigrid preconditioner of the pressure solve |
| `w_project_cg` | 15 % | 24 % | conjugate-gradient pressure solve (13 to 19 iterations per step) |
| `coef_diff`, `nu_t_chen_zero_equ` | 7 % | 12 % | diffusion coefficients and turbulence model (4 × per step) |
| `ffd_set_inlet_T` | < 1 % | up to 55 %² | per-rack boundary update: scanned every boundary cell on every call |

¹ Profiled after the tolerance change below. ² Under memory contention from a parallel run. Normally about 2 %, but
the cost grows with racks × boundary cells.

**Step counts are set by the safeguards, not by the solver.** A Quick 40-rack run takes:
- 250 screening steps of 1 s, of which the 200 s convergence window is the main part;
- 1300 refined steps of 0.2 s: 260 s of simulated time, again mainly the 200 s fresh window.

Both windows are convergence safeguards and were not shortened.

### Options assessed

| Option | Assessment | Adopted |
|---|---|---|
| Diffusion sweeps to a round-off tolerance | The diffusion system is strongly diagonally dominant at the refined step: 7 to 11 of the 20 pairs reach 1e-8 relative change. Results change by at most 0.001 K | **yes** |
| Multigrid smoother without boundary tests on interior rows | Same arithmetic, same order | **yes** (bit-identical) |
| Per-inlet boundary cell index | Removes the racks × boundary cells scan | **yes** (bit-identical) |
| Larger time step / adaptive step in the refined stage | The step is set by the Courant number for accuracy (Phase 3). A larger step brings back the false PASS | no |
| Shorter convergence windows or looser solver tolerances | Weakens safeguards | no |
| Better initial field | Affects only the screening transient, at most about 8 % of the steps. A warm start from a previous run still needs both full windows | not worth it now |
| Convergence acceleration of the steady state | Cannot beat the window length, which dominates | no |
| Cache-friendly loop order (CG, temperature step, momentum Gauss-Seidel) | Upstream loops run the largest stride innermost. Bit-identical for element-wise loops; dot products and the momentum Gauss-Seidel change only in rounding. Estimated 10 to 20 % on large grids | proposed (next round) |
| Parallel execution (WebAssembly threads) | See the proposal below. Estimated 1.6 to 2.2× on four performance cores | proposed (larger step) |

### Results (committed solver against the new build, pinned, simultaneous)

| Case | Committed (s) | New (s) | Speed-up | Target (s) | Peak / rack / server / Δp difference | Hotspot | Verdicts | Mass, heat |
|---|---|---|---|---|---|---|---|---|
| Quick 40 racks, contained | 21.0 | 16.9 | 1.24 | 15 | 0 / 0 / 0 / 0 | same | same (CHECK) | same |
| Quick 40 racks, open | 18.7 | 15.3 | 1.22 | – | 0 | same | same (FAIL) | same |
| Quick 40 racks, pressure gaps | 21.3 | 17.1 | 1.25 | – | 0 | same | same (CHECK) | same |
| Quick 40 racks, enclosed | 18.9 | 15.3 | 1.24 | – | 0 | same | same (CHECK) | same |
| Quick 100 racks | 51.3 | 43.1 | 1.19 | 45 | 0 | same | same (CHECK) | same |
| Quick 504 racks | 338.7 | 271.6 | 1.25 | 180 | 0 | same | same (CHECK) | same |
| Standard 40 racks | 209.8 | 188.1 | 1.12 | 120 | 0 | same | same (CHECK) | same |

- **Differences.** "0" means zero to 0.001 K and 0.001 Pa. The largest difference, on the 504-rack hall with one
  unit off, was a server inlet of 0.001 K.
- **Example and conservation.** The worked example changes by at most 4e-7 K in temperature and 2e-8 m/s in
  velocity. Step counts are unchanged.
- **Targets.** Quick 100 racks is met. Quick 40 racks is within 2 s. Quick 504 racks (1.5× short) and Standard
  40 racks (1.6× short) are not met.

### Optimisation proposal (for review before further production changes)

1. **Adopt this round.**
   - Two changes are bit-identical; the third changes results by at most 0.001 K, with no verdict or hotspot change.
   - One flag (`GS_TOL=0`) reverts the third.
2. **Next round, single thread: cache-friendly loops.**
   - Reorder the element-wise loops of the pressure solve, the temperature step and the multigrid transfers so that
     the unit stride is innermost (bit-identical).
   - Then the dot products and the momentum Gauss-Seidel order (rounding-level changes). Verify them by the same
     benchmark.
   - Expected 10 to 20 % on Standard and large halls. Probably enough for Quick 40 racks (15 s); not enough for 504
     racks or Standard.
3. **Parallel execution, the only option found that can reach the 504-rack and Standard targets.**
   - **Build:** WebAssembly threads (shared memory, a small pool of web workers) on the pressure solve, advection,
     coefficients and temperature step.
   - **Smoother:** the multigrid smoother becomes a multicolour (red-black) Gauss-Seidel. It is still a symmetric
     preconditioner and the same CG tolerance applies, so the pressure is the same to the solver tolerance.
   - **Page headers:** threads need cross-origin isolation on the tool page only (`Cross-Origin-Opener-Policy:
     same-origin`, `Cross-Origin-Embedder-Policy: credentialless`, so that the analytics tag still loads).
     Chrome, Edge and Firefox support this. Safari falls back to the current single thread, with identical results
     apart from rounding.
   - **Effort:** the largest of the three options (build, worker pool, partitioned loops, fallback, tests).
   - **Expected gain:** 1.6 to 2.2× on four performance cores.
4. **Not proposed.** Any change to the time step, the windows, the tolerances or the refinement policy.

### Regression and verification

- Field hashes:
  - `GS_TOL=0` build against the committed solver: identical on six configurations (contained, 100 racks, cold
    containment, open with columns and trays, pressure gaps, enclosed), Quick, and on Standard;
  - new build against the experimental build: identical.
- Worked example regenerated (see above).
- Full suite: **192 passed, 2 skipped**. Production build passes. Browser (production build, enclosed project with
  medium gaps): 15.2 s (25 s on the Phase 4 build, unpinned), below-threshold wording in panel, report and Excel,
  OpenFOAM export refused, no console errors.
