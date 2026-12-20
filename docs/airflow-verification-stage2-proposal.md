# Proposed verification stage 2: fan wall unit failures, airflow distribution and false thermal PASS risk

Status: **proposal, not started.** Nothing in this document is run, implemented or adopted until approved. The
production solver, exporter, screening thresholds and published application stay unchanged. Synthetic cases only.
The original acceptance criteria A1–A9 and the OpenFOAM convergence requirements
(`airflow-openfoam-verification-plan.md`, section 6) apply unchanged.

## 1. Why this stage

V1 (closure report and panel-diffusion diagnostic) left three open issues that matter for screening decisions:

1. **Airflow distribution.** The browser and OpenFOAM circulate in opposite directions around row 4's far end:
   −0.5 to −0.9 m³/s (outflow) in the browser against +1.3 to +2.1 m³/s (inflow) in every OpenFOAM run, whatever
   the turbulence model, mesh or containment heat treatment. This decides the hotspot row (A4 fails with the
   original browser in every pair) and the pressure gaps (A7 fails in every pair, 2.1–3.3 Pa).
2. **Fan wall unit (FWU) failures** move the supply split between aisles. A model that misplaces the supply split
   at full capacity may misplace it more after a failure, which is the scenario the tool is most often used for.
3. **False thermal PASS.** The screening verdict is the product's decision. Plan criterion A8 treats a browser
   PASS against an OpenFOAM CHECK or FAIL as critical. In V1 this occurred for the recirculation item with the k-ε
   references (as exported and with opening-fraction diffusion) and the SST baseline, not with the zero-diffusion
   or SST opening-fraction runs, and it did not occur for the peak-temperature item. In the two converged V1
   references (k-ε with opening-fraction diffusion, 2× and 4×) the recirculation index is 10.4 and 10.5 %, against
   9.8 % (original) and 6.8 % (corrected) in the browser: browser OK, reference CHECK, within about 0.5 point of
   the threshold. A failure case with less thermal margin could turn the peak-temperature item too.

## 2. Cases

All on the V1 hall (40 racks, 400 kW, contained cold aisles, medium leakage, fixed rack gaps), Quick grid.
FWU-1–3 run at 10 m³/s each in V1; FWU-4 is standby.

| Case | Running units | Total supply | Purpose |
|---|---|---|---|
| F0 | 1, 2, 3 | 30 m³/s | = V1 (reference; no new runs) |
| F1 | 2, 3, 4 | 30 m³/s | constant total, supply shifted away from row 1 |
| F2 | 1, 3, 4 | 30 m³/s | constant total, separated units |
| F3 | 1, 2, 4 | 30 m³/s | constant total, gap next to the standby unit |
| F4 | 2, 3 | 20 m³/s | reduced capacity, no standby started |
| F5 | 1, 3 | 20 m³/s | reduced capacity, separated |
| F6 | 1, 2 | 20 m³/s | reduced capacity, gap at the far side |

F1–F3 isolate the spatial distribution at unchanged capacity. F4–F6 add a supply deficit (20 against 27.6 m³/s rack
flow), which is where a false thermal PASS is most likely. All are expressible with the existing inputs
(`unitsOff`, `unitFail`); no new mandatory input.

## 3. References and runs

- **OpenFOAM:** k-ε and SST at Quick 2× for every case (12 jobs, about 5 minutes each). Quick 4× where the mesh
  rule requires it (peak change > 0.5 K, a changed verdict or a material change in re-entry, as in V1), parallel,
  with the solver time budget and restart safeguards. In V1 the converged 2× and 4× references differed by 0.05 K
  in peak with the same verdicts, but leakage differed by 24 %; a 2× recirculation index within 1 point of its
  10 % threshold is therefore also proposed for a 4× check.
- **Containment heat treatment:** V1 showed that the exported porous slabs diffuse 7–21 kW of heat that the browser
  does not model. Each OpenFOAM case is therefore run twice: as exported, and with the opening-fraction diffusion
  of the V1 diagnostic. The second remains a **diagnostic assumption**, reported beside the first, never adopted as
  the reference by itself.
- **Every OpenFOAM run** carries native face fluxes and the exhaust tracers (V1 round 4), so supply split, far-end
  flows, leakage, exhaust re-entry and conservation are measured on the solver's own faces.
- **Browser:** original and Chen-corrected builds (diagnostic), Quick and Fine, so the browser's own grid
  sensitivity (+0.5 / +0.9 K in V1) is reported with each case.
- **Convergence:** unchanged requirements. Runs that end on the residual controls while still drifting are continued
  with the residual stop disabled and both criteria checked at the end (as P8 in V1), within a fixed iteration and
  runtime limit; an established oscillation or plateau is documented and the run is not counted.

## 4. Airflow distribution measurements

For every case and model, from native fluxes (OpenFOAM) and staggered face velocities (browser):

| Quantity | Purpose |
|---|---|
| Supply entering each cold aisle at its fan-wall end, m³/s | supply split |
| Net flow at each cold aisle's far end, with direction and temperature | far-end circulation (the V1 discrepancy) |
| End-passage flow along the far wall and its pressure relative to each aisle | driver of the far-end flow |
| Flow through each containment zone, both directions | leakage paths |
| Return flows | overall balance |
| Exhaust re-entry per rack (tracer), temperature-derived index, blanking part | recirculation by mechanism |

### Momentum investigation (diagnostic, browser and OpenFOAM, no solver changes)
- Fan-wall jet: centreline decay and spreading per height band (existing `fwu.ts`), compared at the aisle entrances.
- Supply split sensitivity to the browser grid (Quick / Standard / Fine) and to the Chen correction.
- End-passage resistance: pressure drop along the end passage per unit flow, both models.
- Output: whether the far-end difference comes from jet momentum, from the end-passage resistance, or from the
  supply split at the fan wall. No correction is proposed until the mechanism is established.

## 5. False thermal PASS assessment

For every case, item by item (the seven-item engineering assessment), and per server:

1. **Verdict comparison (A8, unchanged):** browser status against each converged OpenFOAM reference. A browser
   PASS where any converged reference gives CHECK or FAIL is recorded as critical.
2. **Margin comparison:** browser margin to each limit (e.g. 27 °C inlet, recirculation 10 %) against the
   reference margins. Positive browser margin with negative reference margin = false PASS; both positive but the
   browser margin larger by more than the A3 tolerance = optimistic.
3. **Envelope:** the spread across references (k-ε / SST, as exported / opening fraction) and the browser's own
   grid sensitivity, per case. A browser PASS whose margin is smaller than this envelope is identified as
   "not distinguishable from CHECK" in the report.
4. **Decision support only:** if false or indistinguishable PASS results occur, the report will propose options for
   the screening rule (for example a minimum margin before PASS, or a mandatory CHECK for failure scenarios with a
   supply deficit), with the evidence for each. No threshold is changed without separate approval.

## 6. Deliverables and order

1. F1–F3 at 2× (both models, both containment treatments), native fluxes, browser Quick and Fine: one dispatch.
2. F4–F6 likewise: second dispatch.
3. 4× checks where required; continuations where required.
4. Report: A1–A9 per case against both browser builds; airflow distribution tables; false-PASS table; momentum
   findings; recommendations.

Estimated compute: 2× jobs about 5 min each (24 jobs); 4× jobs 10–60 min each; browser Fine about 20 min per case.

## 7. Restrictions carried forward

- No calibration of the browser solver against OpenFOAM; no empirical correction factors; no change to turbulence
  coefficients or thermal transport without an established mechanism.
- Opening-fraction diffusion: diagnostic assumption only.
- The OpenFOAM export restriction for sealed hot aisles with end doors stays.
- V3–V9 (other than the FWU cases above), production changes and unrelated development stay on hold.
