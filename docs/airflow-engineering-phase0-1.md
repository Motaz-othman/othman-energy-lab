# Airflow Simulator engineering enhancement: Phases 0 to 2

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
conditions). They are engineering margins, not numerical uncertainty values, and they change the assessment only:
changing one re-assesses the existing result without a rerun.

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
