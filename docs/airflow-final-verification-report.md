# Data Hall Airflow Simulation: final verification report (V1 and scenarios S1–S3)

**Verification phase closed 2026-12-20.** Formal classifications stand as recorded: every non-comparable case stays non-comparable. Production safeguard deployed (main f26ee37); the corrected exporter and this documentation stay on `airflow-engineering`, not merged. Next steps: `airflow-development-roadmap.md` (proposal, not started).

Synthetic cases only. Verification branch `airflow-engineering`; nothing merged or published. The browser solver is
unchanged; no calibration factors; acceptance criteria A1–A9 and the OpenFOAM convergence requirements
(`airflow-openfoam-verification-plan.md`, section 6) are applied as originally written. Opening-fraction slab
diffusion remains a **diagnostic assumption**.

Runs: 50627641499 (S1, S2; its S3 jobs are invalid, section 2), 50630147381 (S3 repeat with the corrected exporter).
V1: `airflow-openfoam-v1-closure.md`, `airflow-openfoam-v1-panel-diagnostic.md`.

## 1. Summary

| | Result |
|---|---|
| Overall cooling sufficiency | **Supported.** Airflow and capacity verdicts agree with every OpenFOAM reference in all scenarios (S2's 28 % supply deficit is a FAIL in both). |
| Equipment failure detection | **Supported.** The failure item agrees in every pair (S1 CHECK, S2 FAIL). |
| Hall-level thermal verdict | **Supported, with a margin note.** No false thermal PASS at hall level in V1, S1, S2 or S3. In S2 the browser is conservative. |
| Local hotspot identification | **Limited.** Same hottest rack in S1 and S3. In V1 a different row, within 0.5 K of the peak. **Wrong in S2** (asymmetric supply after two failures): material local disagreement. |
| Local (per-rack) temperature | **Limited.** Within 1–2 K in S1/S3; in S2 up to 5.7 K too low at R1-01–R1-03 and up to 6.9 K too high at the far ends of rows 2–3. |
| Recirculation index | **Limited.** Optimistic near its 10 % threshold: A8 critical (browser OK, reference CHECK) in V1, S1 and S3. |
| Equipment placement recommendations | **Not supported** for asymmetric supply (failures, partial fan walls) without CFD. |
| Aisle pressure (A7) | **Not supported.** Fails in every pair; sign changes in S3. |

**Readiness:** suitable for early-stage screening of hall-level cooling sufficiency, unit-failure consequences and
the overall thermal verdict, with the limitations in section 7. Not suitable as the basis for rack-level placement or
for locating hotspots after unit failures. No scenario achieved formal agreement under A1–A9 (section 3).

## 2. OpenFOAM exporter defect: found, corrected, guarded

- **Defect.** The export wrote the first rack's airflow on every rack (`qR = m.racks[0].q`) and left out PDU/CDU heat
  sources. A hall with different rack loads was exported as a uniform hall. The first S3 batch therefore modelled
  40 × 10 kW (400 kW) instead of 36 × 10 + 4 × 30 kW (480 kW). **Those S3 results are invalid and excluded from every
  conclusion in this report.** The production application has the same defect.
- **User access.** Per-rack loads and heat sources are normal inputs (Detailed level: racks with their own load,
  fill a row, density search; heat sources). S3 can be built in the interface.
- **Correction (verification branch, commit 9ec5757).** Each rack and each equipment block has its own patches with
  its own mass flow and temperature rise, at its own location. PDU/CDU/other heat sources are exported as fan-coupled
  blocks, the same model as in the browser. Rack and block energy and mass balances are preserved per patch. The
  browser solver is not changed.
- **Automatic consistency check** (`src/lib/airflowsim/foamcheck.ts`). The generated files are read back and
  compared with the browser model before anything is written or run. The check covers:
  - each rack's airflow, temperature rise, heat load and position;
  - the total IT load, the equipment heat sources and the total heat;
  - each running fan wall unit's airflow and position, and the total supply.
  A mismatch rejects the export (the interface shows the reason). Regression tests (`tests/foamexport.test.ts`, 9
  tests): uniform loads, mixed densities, a high-density first rack, the S3 cluster, PDU and CDU sources, failed
  units, and four tampered cases that must be rejected. Full suite: 205 passed (one existing pattern test adapted to
  the combined patch name).
- **S1 and S2 confirmed.** Their exports (the old exporter) pass the new check: 40 × 10 kW, 400 kW, 27.64 m³/s rack
  airflow, no heat sources; running units at y 4.4–10.8 m (S1, 3 × 10 m³/s) and y 6.6–10.8 m (S2, 2 × 10 m³/s), as in
  the browser model. The results are retained.
- **S3 repeat confirmed.** Export check passed: 480 kW, R4-07 to R4-10 at 30 kW, 33.17 m³/s rack airflow, 3 × 12 m³/s
  supply. The solver's own face fluxes give 480.0 kW of rack heat and 2.073 m³/s at each cluster rack.
- **Production safeguard (separate branch `export-safeguard`, commit a12cd08, from main; awaiting approval, not
  deployed).** Minimal temporary restriction: the export is refused, with an explanation, when racks have different
  loads or heat sources are present; uniform halls export as before; the simulation is unaffected. Tests:
  `tests/foamrestrict.test.ts` (5). Two existing home-page tests fail on main without this change (unrelated).

## 3. Reference status

Formal reference = OpenFOAM as exported, converged by the original requirements. Diagnostic = opening-fraction slab
diffusion. All runs on the 2× mesh, 16,000 iterations, residual stop disabled and residuals checked at the end.

| Scenario | k-ε as exported (formal) | SST as exported (formal) | k-ε opening fraction (diagnostic) | SST opening fraction (diagnostic) |
|---|---|---|---|---|
| S1 one unit failed, standby | not converged (p_rgh 15× limit) | not converged (52×, drift 0.20 K) | **converged** | not converged (43×, 0.29 K) |
| S2 two units failed, 20 / 27.6 m³/s | not converged (45×, 0.79 K) | not converged (84×, 1.64 K; A9 fails) | not converged (46×, 0.59 K; A9 fails) | not converged (69×, 1.53 K) |
| S3 30 kW cluster, units sized | not converged (30×, 0.09 K) | not converged (150×, 0.15 K) | not converged (30×, 0.06 K) | not converged (137×, 0.25 K) |

- **No formal reference converged in any scenario**, so every scenario's formal outcome is **not comparable**.
- The only converged reference is S1 k-ε with opening-fraction diffusion (diagnostic): outcome **disagree** (A7 fails;
  A8 critical, recirculation).
- Non-converged results below are means of the last 4000 iterations. They are reported because all four references
  of a scenario agree with one another on the points drawn from them. They are indicative, not formal.

## 4. Results by scenario (Quick grid; browser original / Chen-corrected)

### S1: one unit failed at one end of the wall, standby started at the other (30 m³/s for 27.6 m³/s demand)

| Pair | A1 | A2 | A3 peak | A4 | A6 recirc | A7 | A8 | A9 | Outcome |
|---|---|---|---|---|---|---|---|---|---|
| **k-ε open (converged, diagnostic) – orig** | ✓ 0.50 | ✓ | ✓ 21.28 vs 21.94 | ✓ R1-10 | ✓ 7.2 vs 10.7 | ✗ 2.65 Pa | ✗ **critical: recirculation** | ✓ | disagree |
| **k-ε open (converged, diagnostic) – fix** | ✓ 0.23 | ✓ | ✓ 21.54 vs 21.94 | ✓ R1-10 | ✓ 9.1 vs 10.7 | ✗ 2.48 Pa | ✗ **critical: recirculation** | ✓ | disagree |
| k-ε exported (not converged) | ✓ 1.4 / 1.1 | ✓ | ✗ 1.7 / 1.4 K low | ✓ | ✗ 16.2 % | ✗ | critical | ✓ | not comparable |
| SST exported / open (not converged) | ✓ | ✓ | ✓ 0.1–0.5 K | ✓ | ✓ | ✗ | critical / ✓ | ✓ | not comparable |

Verdicts (both builds and every reference): airflow PASS, thermal PASS (peak about 22 °C), distribution CHECK,
failure CHECK. Recirculation: browser OK in both builds, CHECK in three of four references.

### S2: two adjacent units failed, standby replaces one (20 m³/s for 27.6 m³/s demand)

| Pair (all not converged) | A1 | A2 | A3 peak | A4 hottest | A7 | A8 | Outcome |
|---|---|---|---|---|---|---|---|
| k-ε exported | ✗ 6.4 / 5.8 | ✗ 10.0 / 9.2 | 35.5 / 37.4 vs 34.7 | ✗ R3-08 vs **R1-02** | ✗ 3.9 / ✓ 1.9 Pa | ✓ | not comparable |
| k-ε open | ✗ 6.6 / 6.0 | ✗ | 35.5 / 37.4 vs 34.6 | ✗ R3-08 vs **R1-02** | ✗ / ✓ | ✓ | not comparable |
| SST exported | ✗ 6.8 / 7.7 | ✗ | 35.5 / 37.4 vs 30.5 | ✗ R3-08 vs **R1-10** | ✗ 13 Pa | thermal FAIL vs inconclusive | not comparable |
| SST open | ✗ 6.9 / 7.6 | ✗ | 35.5 / 37.4 vs 30.6 | ✗ R3-08 vs **R1-10** | ✗ 11 Pa | thermal FAIL vs CHECK | not comparable |

- **Hall level: agreement.** Airflow FAIL and failure FAIL in both builds and every reference; recirculation CHECK in both builds and three references (SST as exported: inconclusive).
  Thermal FAIL in the browser and in both k-ε references; SST gives CHECK / inconclusive. **No false PASS:** the browser
  is equal to or more severe than every reference.
- **Local level: material hotspot disagreement** (recorded as such, formal status not comparable). All four
  references put the hottest racks at **row 1's near end, R1-01 to R1-05** (rack-mean inlet 27.1–29.2 °C at R1-01–03).
  Both browser builds put them at the **far ends of rows 2 and 3** (R2-07/08, R3-07/08 at 30–31.5 °C).
  - Browser at R1-01 to R1-03: 22.8–24.5 °C (orig), 23.3–25.7 °C (fix). That is 2.6–5.7 K below every reference.
    These racks read as compliant in the browser and are above the 27 °C recommended limit in the references.
  - Browser hotspot racks R2-07/08 and R3-07/08: 4.6–6.9 K above the references.
  - Racks above 27 °C: browser 11–12, references 4–5, **common 0–1**. Racks above 25 °C: common 8–13 of 12–19.
  - A remedy aimed at the browser's hotspot (rows 2–3 far ends) would miss the racks the references identify.

### S3: four 30 kW racks at R4-07 to R4-10, units sized (3 × 12 m³/s, 480 kW) – corrected export

| Pair (all not converged) | A1 | A2 | A3 peak | A4 | A6 recirc | A7 | A8 | Outcome |
|---|---|---|---|---|---|---|---|---|
| k-ε exported | ✓ 1.0 | ✓ | ✗ 21.44 / 21.59 vs 22.81 | ✓ R4-10 | ✗ 15.7 % | ✗ 3.5 Pa, sign changes | critical: recirculation | not comparable |
| k-ε open | ✓ 0.3 | ✓ | ✓ 0.4 / 0.3 K | ✓ R4-10 | ✓ 9.7 % | ✗ sign changes | ✓ | not comparable |
| SST exported | ✓ 0.4 | ✓ | ✓ 0.8 / 0.7 K | ✓ R4-10 | ✓ 11.0 % | ✗ sign changes | critical: recirculation | not comparable |
| SST open | ✓ 0.1 | ✓ | ✗ 1.14 / ✓ 0.99 K | ✓ R4-10 | ✓ 9.7 % | ✗ sign changes | ✓ | not comparable |

- **The cluster is identified at the right place** in both builds and every reference: hottest rack R4-10, row 4
  warmest.
- **Thermal PASS everywhere**, with large margin (peak 21.4–22.8 °C against 27 °C). In this layout, with a dedicated
  cold zone for row 4 and sized supply, the cluster is not thermally critical, so S3 tests detection rather than a
  near-limit decision.
- Browser peak 0.3–1.4 K below the references (A3 fails in two of four non-converged pairs). Recirculation optimistic
  again (critical A8 in two references). A7 fails with sign changes in every pair.

## 5. Is the S2 hotspot error the V1 mechanism? (existing fields only)

Flows from the browser fields (staggered faces) and the OpenFOAM mean fields mapped onto the browser grid, m³/s.
Cold zones: row 1 (y < 2.2 m), central aisle of rows 2–3 (y 6.0–7.2 m), row 4 (y > 10.8 m).

| Measure | V1 browser orig / fix | V1 OpenFOAM P2 / P8 (converged) | S1 browser orig / fix | S1 OpenFOAM (converged) | S2 browser orig / fix | S2 OpenFOAM (4 refs) |
|---|---|---|---|---|---|---|
| Lateral flow toward the row-1 side in the fan-wall clearance (x < 3 m, across y = 4.4 m) | −0.46 / −0.28 | −0.43 / −0.79 | 7.19 / 6.28 | 5.23 | **5.00 / 4.75** | **3.25–3.79** |
| Forward flow at y < 4.4 m, share at x = 2.5 m | 0.32 / 0.32 | 0.32 / 0.32 | 0.24 / 0.21 | 0.18 | 0.26 / 0.26 | 0.19–0.22 |
| Supply into row 1's cold zone at the row start (full height) | 8.2 / 8.2 | 7.6 / 7.5 | 6.7 / 6.1 | 5.3 | **5.2 / 4.9** | **3.3–3.9** |
| Central aisle flow at mid-row (rack height) | **2.15 / 2.16** | **3.87 / 3.86** | 2.33 / 2.27 | 3.96 | **1.69 / 1.65** | **2.43–2.51** |
| Central aisle far end (negative = drawn in from the end passage) | −2.08 / −1.58 | −0.28 / −0.04 | −1.79 / −1.46 | −0.15 | −2.40 / −2.30 | −1.13 to −1.51 |

- **Yes, it is the same mechanism.** In every case the browser's supply jets lose forward momentum sooner and spread
  sideways more than in OpenFOAM:
  - The central aisle carries 40–45 % less forward flow at mid-row (V1, S1) and about 32 % less (S2), so its far end
    draws more air back from the end passage (V1's far-end circulation difference).
  - With asymmetric supply (S1, S2), the stronger lateral spreading sends 1.0–2.0 m³/s more air sideways toward the
    failed units' side. In S2 this keeps row 1's near end cool in the browser while the references starve it.
  - The air the browser sends sideways is missing downstream, so the far ends of rows 2–3 draw hot end-passage air
    and become the browser's hotspot.
- **Both builds show it.** The Chen correction reduces the lateral spreading by 5–13 % but leaves the mid-row
  momentum unchanged (2.15 → 2.16, 1.69 → 1.65). It does not remove the mechanism.
- The S2 OpenFOAM values are from non-converged references. They agree across all four references, and the same
  pattern appears in the converged V1 (2× and 4×) and S1 references.
- Likely cause, not tested: the browser's zero-equation eddy viscosity and first-order semi-Lagrangian advection at
  Quick resolution diffuse jet momentum faster than k-ε/SST. No solver change is proposed in this report.

## 6. False thermal PASS

| Level | V1 | S1 | S2 | S3 |
|---|---|---|---|---|
| Hall thermal verdict | no false PASS | no false PASS | no false PASS (browser more severe) | no false PASS |
| Recirculation verdict | **false OK** (A8 critical) | **false OK** (A8 critical) | agree (CHECK) | **false OK** in 2 of 4 refs |
| Per-rack temperature status | – | – | **false local PASS at R1-01–R1-03** (2.6–5.7 K low) | – |

## 7. Recommendation for early-stage screening

**Supported for preliminary screening (with the existing screening disclaimer):**
- Overall cooling sufficiency: supply against rack demand, capacity, the airflow verdict.
- Consequence of unit failures at hall level: the failure item and whether the hall fails.
- Hall-level thermal verdict (PASS / CHECK / FAIL), with the 2 K thermal margin kept. No false thermal PASS was found
  at hall level; the browser peak was within 1 K of the converged references where they exist.
- Identifying that a high-density cluster is the hottest zone when the supply is symmetric (S3).

**Supported only with an added limitation statement:**
- Recirculation index near its 10 % threshold. It was optimistic in V1, S1 and S3, so an OK result within a few
  points of the threshold should be read as "may be CHECK".
- Per-rack inlet temperatures. Typically within 1–2 K with symmetric supply. Not reliable to better than about 6 K at
  individual racks when the supply is asymmetric.

**Not supported without full CFD:**
- Hotspot location and the list of affected racks after unit failures or with partial or asymmetric fan walls.
- Recommendations that depend on it: where to place high-density racks, which rack zone to reinforce, which unit's
  failure is worst, blanking or containment changes aimed at specific racks.
- Aisle and containment pressure differences (A7).

Suggested wording for the tool (not implemented; needs approval): after a unit failure or with asymmetric supply,
"The hall-level result is a screening indication. The location of the hottest racks may differ from detailed CFD;
confirm rack-level actions with CFD."

## 8. Limitations of this verification

- No formal (as-exported) OpenFOAM reference converged in S1–S3. Conclusions rest on one converged diagnostic
  reference (S1) and on the agreement among four non-converged references per scenario. V1 adds converged diagnostic
  references at 2× and 4×.
- One mesh level (2×) for S1–S3, browser Quick grid only. The browser's own grid sensitivity (V1: +0.5 / +0.9 K Quick →
  Fine) was not repeated.
- One hall geometry (40 racks, hot-aisle containment, medium leakage). The S3 cluster was not thermally critical in
  this layout.
- No experimental data; no mesh-independence claim.
- Production still contains the exporter defect until the safeguard (or the corrected exporter) is approved and
  deployed.
