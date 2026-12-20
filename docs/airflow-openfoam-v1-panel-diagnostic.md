# V1 panel-diffusion diagnostic (OpenFOAM round 4)

Synthetic case V1 only. Verification branch `airflow-engineering`; nothing merged or published. Production solver,
exporter, assessment thresholds and the published application are unchanged. The Chen-corrected browser build
(diagnostic, `verification/ffd/ffd_chenfix.wasm`) is compared beside the original in every row.

Approved 2026-12-20 (V1 closure report, section 15). Runs: 50610842205 (P0–P6, 2×), 50612675759 (P7, 4×), 50614871403 (P8, 4× continuation of P7).
Scripts: `verification/openfoam/variant.sh` (`fluxes`, `panelalpha`, `panelalpha0`), function-object templates in
`verification/openfoam/fo/`, native-flux balances `verification/openfoam/nflux.ts`.

**Status of the two modified runs.** Open-fraction-scaled diffusion and zero turbulent diffusion in the porous zones
are **diagnostic assumptions**. Neither is adopted as a correction, neither is a physical validation, and neither
closes V1. The formal V1 outcome remains as recorded in the closure report: not counted.

## 1. What was changed, and what was not

| Run | Mesh, model | Start | Turbulent heat diffusivity α_t in the 8 porous containment zones |
|---|---|---|---|
| P0 | Quick, k-ε | 0 → 50 | smoke test (open fraction): compile, flux and tracer fields written — passed |
| P1 | Quick 2×, k-ε | round-2 fields at 6000 → 14000 | unchanged (baseline) |
| P2 | Quick 2×, k-ε | same | × open fraction (0.050 panels, 0.0265 / 0.025 doors) |
| P3 | Quick 2×, k-ε | same | × 0 (molecular only) |
| P4 / P5 / P6 | Quick 2×, SST | round-2 fields at 6000 → 14000 | baseline / open fraction / 0 |
| P7 | Quick 4×, k-ε | closure fields at 6328 | open fraction (conditional run, section 7) |
| P8 | Quick 4×, k-ε | P7 fields at 7402 → 23402 | open fraction (continuation, residual stop disabled, section 7a) |

- The factor is applied to α_t only, in the energy equation only, at the start of every iteration (after
  `turbulence->correct()` has recomputed it from ν_t). Momentum, the Darcy–Forchheimer resistance, leakage area,
  k, ε/ω, ν_t and the advection scheme are as exported.
- Check that the airflow is preserved: direct hot → cold leakage 0.231 / 0.235 / 0.234 m³/s (k-ε P1/P2/P3) and
  0.215 / 0.214 / 0.213 (SST); cold → hot 2.63 m³/s in all six; maximum pressure-difference gap (A7) 2.47–2.59 Pa
  (k-ε) and 2.52–2.56 Pa (SST). The resistance and leakage paths are unchanged; any flow change comes through buoyancy
  and the energy field only.
- Native-flux figures (this report) and the closure report's cell-pair figures differ slightly for the same
  quantity (e.g. k-ε 2× slab diffusion 21.1 kW native at 14000 against 23.9 kW cell-pair at 6000); within this
  report every run uses the native method.
- Every run carries the native-flux function object and two passive exhaust tracers (s = 1 at every rack exhaust,
  0 at the fan wall units). **s** uses the energy equation's own diffusivity, so it moves exactly as heat does.
  **sA** has no turbulent diffusivity inside the porous zones, so it crosses the containment by advection only.
  Both tracers are passive and do not affect the flow.
- The 2× jobs ran 8000 further iterations and were averaged over the last 4000; the tracers started from zero at the
  continuation. P2 met the residual controls at iteration 8821 and stopped there; its instantaneous fields are used.

## 2. Convergence (unchanged requirements)

| Run | Residual controls | Rack-front drift, last 500 it. (≤ 0.05 K) | A9 | Formal status |
|---|---|---|---|---|
| P1 k-ε base | not met (p_rgh 1.3e-3) | 0.004 K | ✓ | not comparable |
| **P2 k-ε open fraction** | **met at 8821** | **0.026 K** | ✓ | **comparable** |
| P3 k-ε zero | not met (p_rgh 1.6e-3) | 0.000 K | ✓ | not comparable |
| P4 SST base | not met (p_rgh 8.5e-3) | 0.049 K | ✓ | not comparable |
| P5 SST open fraction | not met (p_rgh 5.2e-3) | 0.136 K | ✓ | not comparable |
| P6 SST zero | not met (p_rgh 6.3e-3) | 0.165 K | ✓ | not comparable |
| P7 k-ε 4× open fraction | met at 7402 | 0.353 K | ✓ | not comparable (section 7) |
| **P8 k-ε 4× open fraction (P7 continued)** | **met, last iteration (≤ 1e-7)** | **0.000 K** | ✓ | **comparable (section 7a)** |

P2 is the first V1 OpenFOAM solution to meet every formal convergence requirement; P8 is the second, at 4×. Its comparison outcome is
**disagree** (A7 and A8 fail, below). Because P2 carries a diagnostic assumption, this does not change the formal V1
outcome.

## 3. Consolidated comparison

Browser Quick: original / Chen-corrected. OpenFOAM: means of the last 4000 iterations (P2: converged instantaneous).
Recirculation is the temperature-derived worst-server index used in the verdict (CHECK above 10 %).

| | Browser orig / fix | P1 k-ε base | P2 k-ε open | P3 k-ε zero | P4 SST base | P5 SST open | P6 SST zero |
|---|---|---|---|---|---|---|---|
| Peak server inlet, °C (A3) | 21.63 / 21.26 | 22.86 | 22.00 | 21.95 | 21.87 | 21.62 | 21.59 |
| Hottest server | R3-10 / R2-10 | R4-10 | R4-10 | R4-10 | R4-10 | R4-09 | R4-09 |
| Worst recirculation index | 9.8 / 6.8 % | 15.9 % | 10.4 % | 9.9 % | 10.5 % | 8.4 % | 8.3 % |
| Rack-mean recirculation index | 5.5 / 5.4 % | 7.6 % | 5.6 % | 5.5 % | 6.0 % | 5.6 % | 5.6 % |
| of which fixed blanking | 5.0 % | 5.0 % | 5.0 % | 5.0 % | 5.0 % | 5.0 % | 5.0 % |
| of which room-level (temperature) | 0.5 / 0.4 % | 2.6 % | 0.6 % | 0.5 % | 1.0 % | 0.6 % | 0.6 % |
| Actual exhaust-air re-entry, rack mean (s) | not measured | 2.84 % | 0.65 % | 0.53 % | 1.17 % | 0.65 % | 0.65 % |
| … worst rack (s) | – | 11.5 % R4-10 | 6.0 % R4-10 | 5.5 % R4-10 | 5.3 % R4-10 | 3.1 % R4-09 | 2.9 % R4-01 |
| … carried across the containment by advection only (sA) | – | 0.54 % | 0.53 % | 0.53 % | 0.65 % | 0.65 % | 0.65 % |
| Direct containment leakage hot → cold, m³/s | 0.190 / 0.156 | 0.231 | 0.235 | 0.234 | 0.215 | 0.214 | 0.213 |
| Turbulent heat transfer through the containment, kW | 0 | 21.1 | 1.65 | 0.03 | 7.36 | 0.16 | 0.01 |
| Net heat hot → cold through the containment (advected + diffused), kW | – | 11.4 | 2.6 | 2.1 | 4.5 | 2.6 | 2.6 |
| Bypass (supply not reaching a rack) | 8.4 / 8.3 % | 12.4 % | 10.0 % | 9.9 % | 12.3 % | 11.9 % | 11.9 % |
| Row 4 far end, net inflow, m³/s (at °C) | −0.53 / −0.86 (outflow) | +1.31 (21.8) | +1.57 (20.7) | +1.60 (20.6) | +1.91 (20.7) | +1.99 (20.4) | +2.12 (20.4) |
| Heat leaving with row 4's rack inlets (above supply), kW | 0.45 / 0.97 | 5.91 | 1.98 | 1.74 | 2.91 | 1.69 | 1.70 |
| Recirculation verdict (A8) | OK / OK | CHECK — **critical** | CHECK — **critical** | OK — agrees | CHECK — **critical** | OK — agrees | OK — agrees |

### A1–A9 against both browser builds

| Pair | A1 | A2 | A3 peak gap | A4 | A5 | A6 | A7 | A8 | A9 | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|
| P1 orig | ✓ 1.61 | ✓ | ✗ 1.22 | ✗ | ✓ | ✗ | ✗ 2.47 Pa | ✗ critical | ✓ | not comparable |
| P1 fix | ✓ 1.54 | ✓ | ✗ 1.59 | ✓* | ✓ | ✗ | ✗ 2.14 Pa | ✗ critical | ✓ | not comparable |
| **P2 orig** | ✓ 0.74 | ✓ | ✓ 0.37 | ✗ | ✓ | ✓ | ✗ 2.56 Pa | ✗ critical | ✓ | **disagree** |
| **P2 fix** | ✓ 0.66 | ✓ | ✓ 0.74 | ✓* | ✓ | ✓ | ✗ 2.25 Pa | ✗ critical | ✓ | **disagree** |
| P3 orig | ✓ 0.66 | ✓ | ✓ 0.31 | ✗ | ✓ | ✓ | ✗ 2.59 Pa | ✓ | ✓ | not comparable |
| P3 fix | ✓ 0.58 | ✓ | ✓ 0.68 | ✓* | ✓ | ✓ | ✗ 2.29 Pa | ✓ | ✓ | not comparable |
| P4 orig | ✓ 0.76 | ✓ | ✓ 0.23 | ✗ | ✓ | ✓ | ✗ 2.56 Pa | ✗ critical | ✓ | not comparable |
| P4 fix | ✓ 0.68 | ✓ | ✓ 0.60 | ✓* | ✓ | ✓ | ✗ 2.22 Pa | ✗ critical | ✓ | not comparable |
| P5 orig | ✓ 0.44 | ✓ | ✓ −0.02 | ✗ | ✓ | ✓ | ✗ 2.55 Pa | ✓ | ✓ | not comparable |
| P5 fix | ✓ 0.37 | ✓ | ✓ 0.35 | ✓* | ✓ | ✓ | ✗ 2.21 Pa | ✓ | ✓ | not comparable |
| P6 orig | ✓ 0.43 | ✓ | ✓ −0.04 | ✗ | ✓ | ✓ | ✗ 2.52 Pa | ✓ | ✓ | not comparable |
| P6 fix | ✓ 0.36 | ✓ | ✓ 0.33 | ✓* | ✓ | ✓ | ✗ 2.19 Pa | ✓ | ✓ | not comparable |

\* A4 passes only through its 0.5 K clause; the hottest server is in a different row (browser rows 2–3, OpenFOAM
row 4's far end) in every pair.

## 4. Findings

1. **Turbulent diffusion through the porous containment slabs is the main thermal cause of the k-ε disagreement.**
   Removing it (P2, P3) lowers the k-ε peak by 0.86–0.91 K, the worst recirculation index from 15.9 % to
   10.4–9.9 %, and the heat reaching row 4's inlets from 5.9 to 1.7–2.0 kW. A3 changes from fail to pass with both
   browser builds. In SST, whose slab diffusion carries about a third of k-ε's heat (7.4 against 21.1 kW), the same change is 0.25–0.28 K and
   10.5 → 8.4 %.
2. **The result is insensitive to the factor once the slab diffusion is suppressed.** The open-fraction and zero
   cases differ by 0.05 K (k-ε) and 0.03 K (SST) in peak, and by 0.1–0.5 points in recirculation. The open fraction
   is therefore not acting as a tuning parameter: nearly all of the effect comes from no longer treating the 95 %
   solid slab as turbulent air. Neither value is selected.
3. **The k-ε and SST references now agree with each other far more closely.** Peak 22.00 / 21.95 (k-ε) against
   21.62 / 21.59 (SST), a gap of 0.36–0.38 K, against 0.99 K between the baselines. Rack-mean recirculation is
   5.5–5.6 % in all four modified runs.
4. **The recirculation verdict still depends on the reference.** k-ε with open-fraction diffusion is at 10.4 %
   (CHECK, just above the threshold); k-ε zero and both SST variants are at 8.3–9.9 % (OK). The browser is at 9.8 %
   (original) and 6.8 % (corrected). Where the original A8 rule records a critical disagreement (P1, P2, P4) it
   stays recorded as critical.
5. **Pressure (A7) and the hotspot row do not change.** Both are set by the airflow, which the thermal change does
   not alter: OpenFOAM's hottest server stays at row 4's far end, fed by the end-passage inflow (section 6), while
   the browser's is in rows 2–3.

## 5. Recirculation, five separate quantities

Rack means, % of rack airflow (P1 / P2 / P3 k-ε; P4 / P5 / P6 SST):

| Quantity | How it is obtained | k-ε base / open / zero | SST base / open / zero | Browser orig / fix |
|---|---|---|---|---|
| Temperature-derived index | (T_in − T_sup)/(T_in + ΔT − T_sup), incl. blanking | 7.6 / 5.6 / 5.5 | 6.0 / 5.6 / 5.6 | 5.5 / 5.4 |
| Fixed blanking contribution | +0.63 K at every server inlet (assumed 5 % rack-internal recirculation) | 5.0 | 5.0 | 5.0 |
| Actual exhaust-air re-entry | tracer s, flow-weighted at the rack inlets | 2.84 / 0.65 / 0.53 | 1.17 / 0.65 / 0.65 | not measured |
| … of which crossing the containment by advection | tracer sA | 0.54 / 0.53 / 0.53 | 0.65 / 0.65 / 0.65 | – |
| … of which crossing the slabs by turbulent diffusion | s − sA | 2.30 / 0.12 / 0.00 | 0.52 / 0.00 / 0.00 | – |
| Direct containment leakage hot → cold | native mass flux at each zone's mid-plane | 0.84 / 0.85 / 0.85 | 0.78 / 0.78 / 0.77 | 0.69 / 0.57 |
| Turbulent heat transfer through the containment | native diffusive energy flux, kW | 21.1 / 1.65 / 0.03 | 7.36 / 0.16 / 0.01 | 0 |

- The room-level temperature index (index − 5.0) matches the tracer in every run (2.6 against 2.84 in P1; 0.5–0.6
  against 0.53–0.65 elsewhere), because s is transported exactly as heat is. The temperature index is therefore a
  faithful measure of exhaust re-entry *in this model*. What it cannot show is the mechanism: in the k-ε baseline,
  81 % of the re-entering tracer (2.30 of 2.84 points) crosses the containment by turbulent diffusion through the
  solid slab, not with leaking air.
- Leakage-borne re-entry is consistent with the leakage itself: 0.23 m³/s of hot-side air that is about 70 % exhaust
  (tracer on the hot side 0.65–0.74) gives 0.58 % of the 27.6 m³/s rack flow, against sA 0.53–0.65 %.
- Exhaust re-entry in the browser needs a browser tracer (FFD species slot), which is not built; its room-level
  temperature index (0.4–0.5 %) is close to OpenFOAM's advective re-entry (0.53–0.65 %).

## 6. Row-4 far end: direction and magnitude

Net inflow through row 4's far-end face at rack height (m³/s), from native face fluxes:

| Run | Iteration 13500 (P2: 8500) | Final | Mean of last 4000 | Inflow temperature |
|---|---|---|---|---|
| P1 k-ε base | +1.309 | +1.309 | +1.309 | 21.81 °C |
| P2 k-ε open | +1.539 | +1.570 | – (converged) | 20.67 °C |
| P3 k-ε zero | +1.598 | +1.598 | +1.598 | 20.58 °C |
| P4 SST base | +1.808 | +2.165 | +1.914 | 20.73 °C |
| P5 SST open | +2.205 | +2.015 | +1.986 | 20.41 °C |
| P6 SST zero | +2.130 | +2.151 | +2.123 | 20.38 °C |
| Browser Quick orig / fix | | | −0.53 / −0.86 | (outflow) |

- The direction is inward in every OpenFOAM run and outward in both browser builds. Suppressing slab diffusion
  **does not reverse it**: it increases the inflow by 0.26–0.29 m³/s (k-ε) and 0.07–0.21 m³/s (SST), about 10–20 %,
  and cools it by 1.1–1.2 K (k-ε) and 0.3 K (SST).
- The inflow cools because the end passage is no longer heated by diffusion through the end-door zones. It grows
  slightly because a cooler end passage gives slightly different buoyancy. That is a secondary effect of the thermal
  change on the momentum solution, not a change of pattern.
- Conclusion: the thermal transport influences the far-end magnitude modestly, and does not decide its direction.
  The opposite far-end circulation (browser: row 4 overfed, spilling into the central aisle; OpenFOAM: row 1's
  surplus fed along the end passage into row 4) remains an unresolved momentum and supply-split difference, as in
  closure section 7. It is now the dominant remaining cause of the A4 (hotspot row) and A7 (pressure) failures.

## 7. Mesh sensitivity (4×)

The 2× results met all three conditions for the conditional 4× run: the k-ε peak changed by 0.86 K (> 0.5 K), the
recirculation verdict changed (k-ε zero and SST variants from CHECK to OK), and exhaust re-entry changed materially
(2.84 → 0.65 %). One run was made, as proposed: P7, k-ε 4× with open-fraction diffusion, continued from the
closure fields (k-ε 4× baseline, converged residuals at 6328).

**Result: P7 is not converged.** It met the residual controls at iteration 7402 and stopped there, but the rack-front
drift over its last 500 iterations is 0.353 K (limit 0.05 K): the residual controls were satisfied while the
temperature field was still settling after the change of diffusivity. The rack inlets fall monotonically and are
slowing (R4-10: 21.72 °C at 6350, 21.35 at 6750, 21.10 at 7150, 21.04 at 7350, face values without blanking).
The state at 7402 is not a converged answer and is not a bound on the settled one: a monotone trend over 1000
iterations does not show where the field settles. No extrapolation is used. The approved continuation (P8) is
reported in section 7a.

| | k-ε 4× baseline (closure, 6328) | P7 k-ε 4× open fraction (7402, not converged) | P2 k-ε 2× open fraction (converged) |
|---|---|---|---|
| Peak server inlet (A3) | 22.64 °C (R4-10) | 21.95 °C (R4-10), drifting | 22.00 °C (R4-10) |
| Worst recirculation index | 15.7 % CHECK | 11.4 % CHECK | 10.4 % CHECK |
| Rack-mean index / exhaust re-entry s / sA | 7.3 % / not measured | 5.9 % / 0.81 % / 0.80 % | 5.6 % / 0.65 % / 0.53 % |
| Direct leakage hot → cold | 0.252 m³/s (closure, cell pairs) | 0.290 m³/s | 0.235 m³/s |
| Turbulent heat through the containment | 19.7 kW (closure, cell-pair method) | 0.03 kW | 1.65 kW |
| Row 4 far end, net inflow | +1.57 m³/s (21.67 °C) | +1.69 m³/s (20.77 °C) | +1.57 m³/s (20.67 °C) |
| A1 / A3 / A4 / A7 / A8 (orig browser) | ✓ / ✗ 1.01 / ✗ / ✗ / critical | ✓ 0.89 / ✓ 0.32 / ✗ / ✗ 3.04 Pa / critical | ✓ 0.74 / ✓ 0.37 / ✗ / ✗ 2.56 Pa / critical |
| A1 / A3 / A4 / A7 / A8 (corrected browser) | ✓ / ✗ 1.38 / ✓* / ✗ / critical | ✓ 0.81 / ✓ 0.69 / ✓* / ✗ 2.85 Pa / critical | ✓ 0.66 / ✓ 0.74 / ✓* / ✗ 2.25 Pa / critical |

- At the point it stopped, the 4× peak was within 0.05 K of the 2× peak and 0.69 K below the 4× baseline, but
  drifting; these values are not a mesh-sensitivity result (section 7a).
- The recirculation verdict stays CHECK at 4× (11.4 %, also drifting), so the k-ε open-fraction reference keeps the
  critical A8 disagreement with both browser builds.
- Far-end direction: inward at 4× as at 2×.
- The row-4 energy balance of P7 closes to −0.29 kW (9 % of the heat entering the aisle), against ≤ 0.03 kW in the
  settled 2× runs: the remaining imbalance is the unsettled field, not the flux method.
- Completing P7 needed a continuation with the residual-control stop disabled (both criteria still checked at the
  end). It was approved and run as P8 (section 7a).

## 7a. P8: the P7 continuation, and the final mesh sensitivity

**Set-up.** Restart from P7's saved fields at iteration 7402 (artifact `openfoam-p7-ke4-open`, run 50612675759).
The source was checked before dispatch: the 7402 directory holds every solution field (U, p, p_rgh, T, k, ε, ν_t,
α_t, φ), the tracers s and sA and their flux fields, and its time index is 7402. Same mesh (282,240 cells), same
case, same open-fraction diffusion in the porous zones (diagnostic assumption), parallel on 4 processes. Variant
`noresstop` comments out the residual controls in `fvSolution`, so the solver no longer stops on them; the
comparison script then checks the original residual thresholds on the last iteration of the residual history.
Limits: 16,000 iterations (end 23402) and the 290-minute solver budget. Fields averaged from 15402.

**Convergence: P8 is converged by the original requirements.**

| Check | Requirement | P8 |
|---|---|---|
| Residuals, last iteration (initial) | p_rgh, k, ε ≤ 1e-4; h ≤ 1e-5 | p_rgh 6.8e-8, k 9.9e-8, ε 8.4e-8, h 8.9e-8 ✓ |
| Rack-front drift, last 500 iterations | ≤ 0.05 K | 0.0000 K ✓ |
| A9 conservation | heat and mass | heat ratio 0.998, imbalance 2.8e-8 ✓ |
| Run length | ≤ 16,000 iterations / 290 min | 16,000 iterations, 70 min |

- History: the residual controls were met again from iteration 7460 and the drift criterion from 8800. A short
  excursion near 14000 (residuals up to about 8e-6, drift 0.034 K at R4-09) settled without crossing the limits.
  From about 18000 the rack-front temperatures are constant to 0.0001 K and the solvers do no further iterations
  (initial residuals below solver tolerance). There was no persistent oscillation and no plateau above the
  criteria. R4-10 face temperature: 21.04 °C at 7350 (P7), 20.91 at 10000, 20.90 at 15000 and after.
- The Allrun line "Residual controls NOT met within endTime" in `allrun.out` is expected: with the residual stop
  disabled the solver always runs to endTime. The residual check that counts is the one recorded in the
  comparison file.
- Preserved in the artifact `openfoam-p8-ke4-open-cont` (run 50614871403): the 7402 restart fields and the final
  fields at 23000 (instantaneous and averaged), native energy and tracer fluxes, both tracers, residual history and
  every rack-front and FWU history. The averaged and instantaneous comparisons are identical to the reported
  precision.

**Final mesh sensitivity, k-ε with open-fraction diffusion: P2 (2×) against P8 (4×), both converged.**

| | P2 2× (8821) | P8 4× (averaged 15402–23000) | Change |
|---|---|---|---|
| Peak server inlet (A3) | 22.00 °C (R4-10) | 21.95 °C (R4-10) | −0.05 K (rule: 0.5 K) |
| Hottest five servers | R4-10, R4-09, R2-10, R3-10, R4-01 | R4-10, R4-09, R2-10, R4-01, R3-10 | same set |
| Worst recirculation index | 10.4 % CHECK | 10.5 % CHECK | +0.1 point, same verdict |
| Rack-mean recirculation index | 5.6 % | 5.7 % | +0.1 point |
| Exhaust re-entry s, rack mean / worst | 0.65 % / 6.0 % R4-10 | 0.81 % / 6.9 % R4-10 | +0.16 / +0.9 points |
| … by advection only (sA) | 0.53 % | 0.80 % | +0.27 point |
| Direct leakage hot → cold | 0.235 m³/s | 0.292 m³/s | +24 % |
| Turbulent heat through the containment | 1.65 kW | 0.03 kW | −1.6 kW |
| Net heat hot → cold through the containment | 2.6 kW | 3.3 kW | +0.7 kW |
| Bypass | 10.0 % | 10.8 % | +0.8 point |
| Row 4 far end, net inflow | +1.57 m³/s (20.67 °C) | +1.60 m³/s (20.67 °C) | +2 %, same direction |
| Heat leaving with row 4's rack inlets | 1.98 kW | 2.16 kW | +0.18 kW |
| A7 maximum pressure gap (orig / fix) | 2.56 / 2.25 Pa | 3.07 / 2.88 Pa | +0.5 / +0.6 Pa, fail both |

- **Peak temperature, hotspot location, recirculation verdict and far-end direction do not change between 2× and
  4×.** The peak change (0.05 K) is a tenth of the 0.5 K rule.
- **Leakage-related quantities do change:** at 4× the direct leakage is 24 % higher and the slab diffusion that
  remains at 2× has gone, so exhaust re-entry is carried almost entirely by leaking air (sA 0.80 of s 0.81). The two
  changes nearly offset in temperature. These quantities are therefore mesh-sensitive at the 2× level, and the
  recirculation index is within 0.5 point of its 10 % threshold at both levels.
- Two mesh levels are not a mesh-independence demonstration; the statement is limited to the change from 2× to 4×.
- Against the 4× baseline (closure, 6328), the open-fraction treatment lowers the 4× peak by 0.69 K (22.64 →
  21.95 °C) and the worst recirculation index from 15.7 to 10.5 %, consistent with the 2× effect (0.86 K, 15.9 →
  10.4 %).
- Against its own unconverged state at 7402 (P7), P8 is lower in rack-mean inlet temperature at R4-10 (21.55 →
  21.40 °C) and in worst recirculation (11.4 → 10.5 %), with the same A3 peak. This is a record of how this run
  settled, not a general property of unconverged states.

**A1–A9 for P8 against both browser builds (Quick):**

| Pair | A1 max / ≤ 1 K | A2 max / ≤ 1 K | A3 peak gap | A4 | A5 | A6 recirc / bypass | A7 | A8 | A9 | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|
| **P8 orig** | ✓ 0.75 / 100 % | ✓ 1.28 / 99.3 % | ✓ 0.31 (21.63 vs 21.95) | ✗ R3-10 vs R4-10 | ✓ | ✓ 9.8 vs 10.5 / 8.4 vs 10.8 | ✗ 3.07 Pa | ✗ critical: recirculation | ✓ | **disagree** |
| **P8 fix** | ✓ 0.67 / 100 % | ✓ 1.26 / 99.3 % | ✓ 0.69 (21.26 vs 21.95) | ✓* R2-10 vs R4-10 | ✓ | ✓ 6.8 vs 10.5 / 8.3 vs 10.8 | ✗ 2.88 Pa | ✗ critical: recirculation | ✓ | **disagree** |

\* through the 0.5 K clause only. A8 item by item (both builds): airflow pass / pass; thermal pass / pass;
distribution check / check; recirculation **browser pass / OpenFOAM check (critical)**; capacity and failure not
applicable. The criteria and outcome are the same as P2's at 2×.

## 8. Conservation (native fluxes)

Closure errors of the solver's own face fluxes (P1–P6, P7 where stated; the sign convention is inflow positive):

| Control volume | Mass | Energy | Tracer s |
|---|---|---|---|
| Whole domain (all boundary patches) | ≤ 1.7e-7 of throughput | +0.85 to +0.90 kW (0.21–0.22 % of the advected energy); P8 +0.85 kW; P7 (unsettled) −0.43 kW | ≤ 1.2e-5 relative; P8 2.8e-8; P7 3.3e-5 |
| Row 4 cold aisle (rack height) | ≤ 1.4e-6 of throughput | −0.026 to −0.033 kW (of 1.7–5.9 kW); P8 −0.027 kW; P7 (unsettled) −0.29 kW | ≤ 5.5e-4 relative (P2, 2821 tracer iterations); ≤ 3e-4 otherwise |

- The row-4 balance closes to about 30 W on the solver's own faces, so the row-4 figures above carry no
  interpolation uncertainty (the closure report's cell-pair method did).
- The domain energy residual of about 0.86 kW is the same in every run, with or without diffusion. It is most
  likely the kinetic-energy term of the energy equation (`div(phi,K)`, not included in the written fluxes) plus
  the solver's own residual; this has not been separated. It is 0.2 % of the energy throughput and does not affect the comparisons.
- Rack heat from the native fluxes: 400.0 kW in every run (rack exhausts minus rack inlets).
- Tracer: the domain tracer balance closes to ≤ 1.2e-5 of the exhaust inflow, and the final tracer residuals are
  2e-6 to 7e-5 (initial, per iteration).

## 9. What this establishes, and what it does not

- Establishes: in the exported V1 case, OpenFOAM's porous containment slabs carry 7–21 kW of turbulent heat
  diffusion, which the browser does not have. That diffusion accounts for most of the k-ε thermal and recirculation
  disagreement, for most of its exhaust re-entry, and for most of the k-ε/SST spread.
- Does not establish: which treatment is physically right. A real panel conducts some heat (estimated 2–6 W/m²K,
  not measured), which lies between the open-fraction and zero cases. No experimental data exist for V1.
- Does not resolve: the opposite far-end circulation, the hotspot row (A4), the pressure gaps (A7) and the browser's
  own grid sensitivity (+0.52 / +0.94 K Quick → Fine), which remain open.
- Possible follow-up (not started; each needs approval): (a) an exporter option that removes turbulent heat
  diffusion in porous containment zones, so that exported cases match the browser's treatment; (b) a browser
  exhaust tracer; (c) the far-end momentum investigation (supply split, fan-wall jet spreading, end-passage
  resistance).

## 10. V1 conclusion and recommendations

The V1 investigation is concluded with this report. No further V1 sensitivity studies will be started without
approval.

**Outcome**

- **Formal V1 outcome: unchanged, not counted.** The as-exported OpenFOAM references did not meet the convergence
  requirements (closure report). The two converged references, P2 (2×) and P8 (4×), both use open-fraction
  diffusion, which is a diagnostic assumption, so they cannot set the formal outcome.
- **Diagnostic outcome: disagree with both browser builds, at 2× and at 4×.** A1, A2, A3, A5, A6 and A9 pass. A7
  fails in every pair (2.25–3.07 Pa). A4 fails with the original build and passes with the corrected build only
  through the 0.5 K clause. **A8 is recorded as a critical disagreement:** the browser rates recirculation OK
  (9.8 % original, 6.8 % corrected) where both converged references rate it CHECK (10.4 % at 2×, 10.5 % at 4×).
- **Mesh:** between the converged 2× and 4× references, the peak changes by 0.05 K, and the hotspot, the verdicts
  and the far-end direction do not change. Leakage (+24 %) and advective re-entry are mesh-sensitive. This is not a
  mesh-independence demonstration.

**What V1 established**

1. Turbulent heat diffusion through the exported porous containment slabs (7–21 kW) is the main *thermal* cause of
   the OpenFOAM–browser difference and of most of the k-ε/SST spread. It is a property of how the porous zones are
   exported, not of the browser.
2. Once that diffusion is suppressed, peak temperatures agree within A3 with both browser builds at 2× and 4×.
3. The remaining differences come from the *airflow*: opposite circulation at row 4's far end (inflow
   +1.3 to +2.1 m³/s in every OpenFOAM run, outflow −0.5 to −0.9 m³/s in both browser builds), the hotspot row (A4)
   and the pressure gaps (A7). Thermal treatment, turbulence model and mesh change the size of the far-end inflow
   but never its direction.
4. The recirculation verdict sits within about 0.5 point of its 10 % threshold in the converged references. In
   V1 the browser therefore gives a PASS (OK) where the reference gives CHECK: a false-PASS instance by A8, small
   in magnitude, though for a screening tool the direction of the error matters more than its size.

**Recommendations**

1. **Close V1** on the record above: formal outcome not counted, diagnostic outcome disagree, A8 critical.
2. **Production unchanged.** No change to the published solver, exporter or screening thresholds. Keep the
   screening disclaimer and the OpenFOAM export restriction for sealed hot aisles with end doors.
3. **Chen velocity correction:** keep it in the diagnostic build and carry both builds through the next stage. It
   improves A4 (hotspot row) and A7 slightly (by 0.2–0.3 Pa). It moves the browser's recirculation index further
   below the reference (6.8 against 9.8 %), which widens the A8 gap. Adopting it in production needs a separate
   decision on its own mathematical grounds; agreement with OpenFOAM is not the criterion.
4. **Containment heat treatment in exported cases:** a candidate exporter option that removes turbulent heat
   diffusion in porous containment zones (so that exported cases model the containment as the browser does). This
   is a modelling decision to be documented, not a calibration. Needs approval; not started.
5. **Next stage (proposed separately, `airflow-verification-stage2-proposal.md`):** FWU failure cases, the
   airflow distribution and far-end momentum investigation, and an explicit false-PASS assessment (A8, margins,
   envelope of references and browser grid sensitivity). V1 shows that the risk sits in the recirculation item
   near its threshold and in the airflow pattern, not in the peak-temperature item.
6. **Open items carried forward, not V1 work:** browser exhaust tracer (to compare re-entry directly); browser
   grid sensitivity (+0.52 / +0.94 K Quick → Fine); the 0.86 kW domain energy residual (`div(phi,K)`, not
   separated).
