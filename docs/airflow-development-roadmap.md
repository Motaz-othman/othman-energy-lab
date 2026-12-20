# Data Hall Airflow Simulation: development roadmap after verification

Status: **proposal only, nothing started.** Each item needs separate approval before any solver development,
calibration or testing. Basis: `airflow-final-verification-report.md` (verification phase closed 2026-12-20).

## Starting point

- Supported for screening: overall cooling sufficiency, unit-failure consequences, the hall-level thermal verdict.
- Limited: local hotspot location and per-rack temperatures under asymmetric supply; recirculation near 10 %.
- Cause identified (V1, S1, S2, both builds): the browser's supply jets lose forward momentum sooner and spread
  sideways more than in OpenFOAM.
- Production: the OpenFOAM export is restricted for mixed rack loads and heat sources (main f26ee37). The corrected
  per-rack exporter exists on `airflow-engineering` only.

## Priorities

### 1. Airflow distribution and jet penetration under asymmetric FWU operation

- **Goal:** central-aisle flow at mid-row, lateral spread and far-end inflow within agreed tolerances of converged
  references (V1, S1, S2 measures, section 5 of the report).
- **Steps:**
  1. Establish the mechanism with a controlled comparison of jet decay: a single fan wall unit in an empty hall,
     browser against OpenFOAM and a published free-jet decay correlation.
  2. Separate turbulence-model effects from advection effects: the browser Quick / Standard / Fine grids and the
     effective eddy-viscosity profile along the jet.
  3. Only then propose a physics-based change (eddy-viscosity treatment near supply jets, or higher-order advection).
     Justify it independently of agreement with OpenFOAM, and keep it reproducible across grids.
- **Precondition:** converged references for S2-type cases. The S2 references did not converge at 2×; this needs a
  run-control study (relaxation, pseudo-transient start) before any reference is used as a target.
- **Exit check:** the S2 hotspot zone matches (at least 3 of the top 5 racks common), with no loss in V1, S1 or S3.

### 2. Reliability of local hotspot identification

- **Steps:**
  - Report hotspot location with a confidence statement, not as a single rack.
  - Give each rack zone a sensitivity indicator from existing browser information (grid-to-grid change,
    proximity to failed units, end-passage inflow), with no new mandatory input.
  - Evaluate it against S1–S3 and V1 before any use.
- **Depends on** item 1 for any improvement in the location itself; item 2 only makes the uncertainty visible.
- **Exit check:** in every verified case, the zone flagged as uncertain contains the reference hotspot whenever the
  browser's hotspot differs from it.

### 3. Production adoption of the Chen turbulence correction

- **Status:** a diagnostic build only. It improves A4 and A7 slightly and reduces the lateral spread by 5–13 %, but
  does not change the mid-row momentum, and it widens the recirculation gap.
- **Steps:**
  1. Independent review of its mathematical basis (the velocity used in the zero-equation viscosity).
  2. Full regression suite, worked example and performance check.
  3. A results-change report on the standard cases (peak, verdicts, recirculation), published with the release notes.
- **Decision criterion:** correctness of the formulation, not agreement with OpenFOAM. Decide together with item 1,
  so the turbulence treatment is changed once.

### 4. Corrected per-rack OpenFOAM exporter

- **Status:** implemented and tested on `airflow-engineering`. It covers:
  - per-patch airflow and heat load for each rack;
  - PDU/CDU blocks;
  - an automatic consistency check;
  - 9 regression tests.
  S3 was rerun with it and the export check was confirmed against the solver's own heat balance.
- **Steps to production:**
  1. Extract the exporter change alone from `airflow-engineering` onto a branch from main.
  2. Review, then run the full suite and build.
  3. Lift the temporary restriction and run one OpenFOAM smoke run of a mixed-load hall.
  4. Deploy.
- **Small, independent of items 1–3; can go first.**

### 5. Screening limitations and warnings

- **Proposed text** (to be reviewed before implementation; no change to thresholds):
  - After a unit failure or with asymmetric supply: "Hall-level result is a screening indication. The location of
    the hottest racks may differ from detailed CFD; confirm rack-level actions with CFD."
  - Recirculation OK within 2 points of the 10 % threshold: "Near the threshold; may be CHECK in detailed CFD."
  - Aisle pressure results: "Indicative only; not verified against CFD."
- **Placement:** in the ⓘ tooltips and the assessment sheet (existing UI patterns, warnings stay visible), and in the
  methodology page. The screening disclaimer is unchanged.
- **Small; can go with item 4.**

## Suggested order

1. Items 4 and 5: small, low risk; they close the known production gaps.
2. Item 1, with the run-control precondition: the main technical work.
3. Item 3, decided together with item 1.
4. Item 2, after item 1 shows what remains uncertain.
