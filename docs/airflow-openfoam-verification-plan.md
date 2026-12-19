# Data Hall Airflow Simulation: independent numerical verification with OpenFOAM

Plan and acceptance criteria. Written on 2026-12-19, **before any OpenFOAM results exist**. The criteria below
must not be changed after results are seen; a later change is recorded as a dated amendment with its reason.

Branch `airflow-engineering`. Development document: nothing here is published.

## 1. Purpose and scope

- **What this is:** independent numerical verification. The same hall geometry and boundary conditions are solved
  by a second, widely used CFD code (OpenFOAM), and the results are compared with the browser solver.
- **What it shows:** whether the browser solver's simplifications change the quantities the engineering
  assessment depends on: the turbulence model, the transient fast-fluid-dynamics scheme on a coarse grid, and the
  rack and leakage models.
- **What it does not show:** OpenFOAM is not the truth. Agreement means two models with different numerics agree
  on the same idealised problem. **Experimental validation** against measured data from a real hall is a separate
  requirement and is not covered here.
- **Only equivalent physics are compared.** Where the physical models differ, the quantity is not compared, or
  the comparison is labelled as model-dependent (section 4).

## 2. Execution environment

Current machine: Windows 11 Pro, Intel Core Ultra 5 135H (14 cores), 31 GB RAM, about 900 GB free. Neither Docker
nor WSL is installed.

| Option | Needs | Assessment |
|---|---|---|
| **WSL 2 + Ubuntu 24.04 + OpenFOAM (openfoam.com, v2412 or newer, Debian package)** | Admin rights once (`wsl --install`), one reboot, about 5 GB | **Recommended.** Native Linux build, parallel runs (`mpirun`) on all cores, files reachable from Windows. Docker would also need WSL 2. |
| Docker Desktop + `opencfd/openfoam-default` image | WSL 2 backend, admin rights, Docker Desktop licence terms | Equivalent result with more layers; no advantage here. |
| Native Windows build (MinGW) | Installer | Older releases, incomplete function-object support; not recommended for verification. |
| Cloud Linux VM | Account and cost | Possible later for Fine-grid or large-hall runs. |

The exported case targets OpenFOAM v2112 or newer from openfoam.com; `Allrun` checks the version.

## 3. Case matrix

All cases are synthetic halls built from the tool's inputs. No vendor or project data is used. Rack gaps are
**Fixed** in every case, because the export reproduces only that model (pressure-driven gaps are not exported).

| ID | Configuration | Inputs that differ from the default 40-rack hall |
|---|---|---|
| V1 | Normal operation | none (4 × 10 racks, 10 kW, hot-aisle containment, medium leakage, end doors) |
| V2 | One fan wall unit failure, standby started | `unitFail: 'standby'` |
| V3 | One failure, no standby started | `unitFail: 'nostandby'` |
| V4 | Two unit failures | `unitsOff: [0, 1]`, `fanControl: 'demand'` |
| V5 | High density | `pRackKW: 30`, units sized for the load |
| V6 | Open aisles | `containment: 'none'` |
| V7 | Contained, low leakage | `leakage: 'low'` (pairs with V1 at medium leakage) |
| V8a–d | Supply-to-rack airflow ratio | `fanControl: 'demand'`, `margin` 0.9 / 1.0 / 1.1 / 1.3 |
| V9 | Large hall (runtime-limited, second stage) | 100 racks, two fan walls |

- **High-density clusters:** the tool applies one power per rack (`pRackKW`). A cluster of high-density racks
  among normal racks cannot be entered, so V5 is a uniformly high-density hall. Comparing mixed-density clusters
  would first need a per-rack power input, which is a separate decision.
- **Grids:** every case on the Quick grid; V1, V2, V5 and V6 also on the Standard grid. OpenFOAM also runs each of
  those on its own refined mesh (`refineMesh`, about 2× in each direction), so that its own grid sensitivity is
  known.

## 4. Model differences (documented, not corrected)

| Aspect | Browser solver | OpenFOAM export | Effect on comparison |
|---|---|---|---|
| Equations | Transient FFD (semi-Lagrangian advection, projection), run to a steady state, two-stage time step | Steady `buoyantSimpleFoam` (SIMPLE), compressible enthalpy form with Boussinesq density | Same steady problem; differences show numerical diffusion and the turbulence model |
| Turbulence | Chen zero-equation eddy viscosity (algebraic, from wall distance and speed) | Standard k-ε with wall functions | **Main expected source of differences**, mainly in jet spread and mixing |
| Mesh | Structured non-uniform grid of the mode | Same grid via blockMesh (one grading section per cell); solids removed with subsetMesh | Same cells on the base grid; OpenFOAM also on a refined mesh |
| Advection | Semi-Lagrangian (first order in time, interpolated) | `linearUpwind` / bounded schemes, see `system/fvSchemes` | Numerical diffusion differs; quantified with the refined mesh |
| Fan wall supply | Fixed airflow per running unit, fixed temperature | `flowRateInletVelocity`, fixed T | Equivalent |
| Returns | Fixed pressure in the ceiling above the hot aisles | `prghPressure`, `inletOutlet` for T | Equivalent |
| Racks | Fixed airflow front to back; back = front average + ΔT | `flowRateOutletVelocity` / `flowRateInletVelocity`; `outletMappedUniformInlet` with offset ΔT | Equivalent |
| Rack-internal recirculation (Fixed gaps) | Added to the server intake after the solve | Not in the field; added in post-processing in the same way | Equivalent when post-processed identically |
| Containment leakage | Quadratic loss per panel face, K ρ u²/2 | Darcy-Forchheimer porous zone, f = K/L, closed along the panel | Equivalent loss law; one cell thick in both |
| Server inlet sampling | Weighted cell samples per server position | Not sampled by default: same cells read from the OpenFOAM field in post-processing | Equivalent once the same cells are sampled |
| Enclosed hot aisles (sealed + end doors) | Pressure-driven gaps, solved with the pressure | **Export refused** | Not compared |
| Pressure-driven rack gaps | Orifice flow per band | Not exported | Not compared (Fixed gaps only) |

## 5. Quantities compared

For each case, OpenFOAM minus browser:

1. **Rack inlet temperature** (area average of the front face, per rack), as a rise above supply.
2. **Server inlet temperature** (per server position, including the internal recirculation in both).
3. **Peak inlet** (maximum over servers and racks): the value the thermal assessment uses.
4. **Hotspot location:** hottest rack and hottest server; rank of the browser's hottest rack in OpenFOAM.
5. **Airflow distribution:** flow through each return; flow and direction through each containment panel group.
6. **Recirculation and bypass** indices, defined as in the tool, computed from both fields.
7. **Pressure:** front-to-back aisle pressure difference per rack, and the largest containment pressure difference.
8. **Engineering verdict:** the seven-item assessment recomputed from the OpenFOAM field with the same margins.
9. **Conservation:** mass (supply = returns) and energy (heat removed = rack load), both solvers.

## 6. Acceptance criteria (fixed before results)

The basis is the screening use. The thermal assessment keeps a 2 K margin, so a model difference must stay well
inside it.

| # | Quantity | Agreement | Disagreement to report |
|---|---|---|---|
| A1 | Rack inlet rise, all racks | 90 % of racks within 1.0 K **and** every rack within 2.0 K | any rack differing by more than 2.0 K |
| A2 | Server inlet, all positions | 90 % within 1.0 K **and** all within 2.5 K | any position differing by more than 2.5 K |
| A3 | Peak inlet | within 1.0 K (half the thermal margin) | more than 1.0 K |
| A4 | Hotspot | OpenFOAM's hottest rack is among the browser's 5 hottest, or within 0.5 K of its peak | outside both |
| A5 | Return and panel flows | each within 10 % of the supply airflow share, same direction | a reversed panel flow |
| A6 | Recirculation and bypass | within 5 percentage points | more than 5 percentage points |
| A7 | Aisle pressure difference | within 1 Pa or 30 %, whichever is larger; same sign | sign change |
| A8 | Verdict | same status for every item | **critical: browser PASS where OpenFOAM gives CHECK or FAIL** |
| A9 | Conservation | both within 1 % for mass and energy | outside 1 % (that run is not compared) |

**OpenFOAM convergence, required before a case is compared:**
- the residual controls are met;
- the peak inlet and every rack inlet change by less than 0.05 K over the last 500 iterations;
- the mass and energy balance meet A9.

**OpenFOAM grid sensitivity:**
- if the refined mesh changes the OpenFOAM peak inlet by more than 0.5 K, that case is resolution-limited;
- a resolution-limited case is reported, but not counted as an agreement or a disagreement.

**Outcome per case:** agree (A1 to A9 met), partial (only A4 to A7 missed), or disagree (A1, A2, A3 or A8 missed).
A critical A8 disagreement triggers a review of the screening rule before any release.

## 7. Procedure

1. Install the environment (section 2) and confirm the OpenFOAM version.
2. For each case, save the tool's export from the browser and record the browser results (JSON digest).
3. Run `Allrun` unchanged. Record every compatibility fix as a numbered change to the exporter with its reason,
   and re-export; never hand-edit a single case.
4. Post-process with one script for every case: rack and server samples at the browser's cells, return and panel
   flows, indices, verdict.
5. Tabulate per section 6. Document every disagreement with its likely cause from section 4.

## 8. Status

- Environment: not installed. WSL 2 needs administrator rights and a reboot on this machine.
- Exporter: unchanged. It has never been run, so compatibility fixes are expected.
- Results: none yet.
