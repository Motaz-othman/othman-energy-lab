# Data Hall Airflow Simulation: validation status

**Status (2026-12-15): not validated.** The tool must not be called "validated" anywhere until the comparison
below is done and its errors are published here. The page keeps its screening disclaimer:
"Screening model – verify detailed design with full CFD." `src/lib/airflowsim/validation.ts` keeps
`VALIDATION = null`, so no "± x K, from validation" band is shown.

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
energy balance (see `ffd/README.md`, "Corrected steps"). Every check above, and any future validation, applies
to this modified version, not to the original FFD program. The original licence and credit are unchanged.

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
