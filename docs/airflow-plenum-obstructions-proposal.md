# Proposal: return-air plenum and major physical obstructions

Status: **proposal, implementation on hold** until the OpenFOAM comparison
(`docs/airflow-openfoam-verification-plan.md`) has shown where the current model is strong and where it is weak.
Written 2026-12-19. Branch `airflow-engineering`.

## 1. Current model

- **Returns:** fixed-pressure openings in the ceiling above the hot aisles. The plenum or duct above the ceiling is
  outside the model, so the following do not enter the result:
  - plenum depth;
  - grille loss;
  - uneven extraction along the aisles;
  - the plenum pressure profile.
  The `plenum` input changes only the description.
- **Obstructions:** building columns (0.6 × 0.6 m, floor to ceiling, on a grid) and one cable tray per row, as solid
  cells. Anything thinner than a cell is either a whole cell or nothing.

## 2. Return-air plenum

**Engineering question it answers.** Does the return path draw evenly along the hot aisles, or do the aisles near
the fan wall return more air? Does plenum or grille pressure raise the hot-aisle pressure enough to push exhaust
back through the containment and rack gaps?

**Proposed model:**

1. **Domain:** extend the domain upward by a plenum volume, using the existing `plenum` checkbox (no new
   mandatory input).
   - Default depth 0.6 m. An advanced, optional field overrides it.
   - Two or three cell layers, depending on the grid.
2. **Ceiling grilles:** porous faces with the quadratic loss already used for containment leakage, K ρu²/2. K comes
   from a default grille free area of 50 % and Cd 0.61, documented in the description, with no empirical
   correction.
3. **Plenum outlet:** a fixed-pressure opening at the fan wall end of the plenum (unit intake side), so the flow
   returns to the units through the plenum.
   - Closing the loop (the unit intake temperature driving the supply) stays out of scope: the supply temperature
     remains fixed.
4. **Without the checkbox:** unchanged (ducted returns, current model).

**Outputs:**
- return flow per aisle (share of the supply);
- largest plenum pressure difference;
- hot-aisle pressure with the plenum.

These feed the existing Recirculation and bypass and Airflow distribution items; no new item.

**Assessment rule (provisional, for review):** if the return share of any aisle differs from its heat share by
more than 20 %, airflow distribution is CHECK. The 20 % matches the existing bypass margin.

**Verification:**
- uniform-plenum limit: a very deep plenum gives the current result;
- mass balance per return;
- OpenFOAM comparison with the exporter extended to the plenum, as a porous baffle zone.

**Cost:** about 10–25 % more cells on the Quick grid, plus one extra porous face set. No change to the solver
method.

## 3. Major physical obstructions

**Engineering question it answers.** Do large items in the supply path or above the racks deflect the fan wall jet
or block the hot-aisle return enough to change inlet temperatures? Such items include:
- beams and bulkheads;
- busways;
- ladder racks;
- large pipes and ducts;
- equipment blocks such as power distribution units.

**Proposed model:**

1. **Obstructions larger than a cell:** solid blocks, as for columns and trays today.
2. **Obstructions thinner than a cell** (ladder racks, busways, pipe groups): a porous blockage with a loss from the
   blocked area fraction (standard form-drag relation for perforated or bar obstructions, documented), instead of a
   whole solid cell or nothing. This keeps the coarse grid honest without forcing mesh refinement.
3. **Input, with interface simplicity kept:** presets as optional checkboxes, like the existing tray and columns
   inputs:
   - downstand beams at a set spacing across the supply path;
   - busway above each row;
   - pipe or duct zone at ceiling level.
   Each preset has fixed, documented sizes. A free-form obstruction list would be an advanced, collapsed section,
   if wanted at all.
4. **Description and report:** list every obstruction and how it is modelled (solid or porous, with its loss).

**Verification:**
- a porous blockage at full blockage must reproduce the solid block;
- at zero blockage, the free hall;
- OpenFOAM comparison with the same porous zones (Darcy-Forchheimer, as for the containment panels).

## 4. Order and decision points

1. Run the OpenFOAM comparison (V1 to V8) first.
   - If the open-aisle and jet cases (V6, V8) disagree, the jet and turbulence model come before obstructions, and
     obstructions wait.
   - If the contained cases agree but the return-related quantities (panel flows, A5) disagree, the plenum comes
     first.
2. **Plenum:** model, verification, OpenFOAM case, documentation. Separate commit, reviewed before any merge.
3. **Obstruction presets:** same sequence.
4. No production change until each step has been reviewed.

## 5. Not proposed

- Raised-floor supply plenums with perforated tiles: a different supply system from fan walls, and a larger
  change.
- Closing the return loop to the unit intake temperature.
- Per-rack power and clusters: a separate input decision. It is noted in the verification plan because it limits
  case V5.
