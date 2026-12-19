# FFD solver for the Data Hall Airflow Simulation

The Airflow Simulation (`/data-centers/airflow-simulation/`) runs the Fast Fluid Dynamics (FFD)
program in the browser, compiled to WebAssembly (`public/airflow/ffd.wasm`).

## Source

`src/` is an unmodified copy of `Buildings/Resources/src/FastFluidDynamics` from the
Modelica Buildings Library (Lawrence Berkeley National Laboratory):

- Repository: https://github.com/lbl-srg/modelica-buildings
- Commit: `1a17eb2381d930f954f36fa9a9f2548a2d64fb5d` (2026-12-15)

FFD was developed at Purdue University and the University of Miami (W. Zuo, M. Jin,
Q. Chen). Licence: `LICENSE-FFD.txt` (the text of `src/FFDLegal.html`). It must stay with
the binary, and the tool page must carry this credit:

> Solver based on the open-source Fast Fluid Dynamics program (Purdue University /
> University of Miami), distributed with the LBNL Modelica Buildings Library.

To update, copy the folder from a newer commit over `src/`, change the commit above, and
rebuild. Do not edit `src/`; browser changes go in `wasm/`.

**Two upstream files are replaced in the build:**
- `wasm/advection_patched.c` is a copy of `src/advection.c` with one change (see "Semi-Lagrangian trace at inlets
  and outlets" below); `build.mjs` compiles it instead of `src/advection.c`. When updating `src/`, re-copy
  `advection.c` and re-apply the six marked lines.
- `wasm/solver_gs_patched.c` is a copy of `src/solver_gs.c` with one change (2026-12-19, performance):
  - Upstream `Gauss_Seidel()`, the implicit diffusion solve of u, v, w, always runs 20 forward + backward sweep
    pairs. The patched version stops when a backward sweep changes no cell by more than `GS_TOL` × the largest
    |x|, and still runs at most 20 pairs.
  - `GS_TOL` defaults to 1e-8, about round-off for this check. In practice 7 to 11 pairs per solve are run, and the
    results change by at most 0.001 K.
  - `FFD_CFLAGS=-DGS_TOL=0 npm run build:ffd` restores the upstream behaviour bit for bit: a sweep pair that
    changes nothing is a fixed point, so stopping there equals running all 20. This was checked by field hash on
    six configurations.
  - `ffd_gs_pairs()` returns the pairs run, for checks.
  - When updating `src/`, re-copy `solver_gs.c` and re-apply the marked lines in `Gauss_Seidel()`.

Two further performance changes in `wasm/ffd_wasm.c` give bit-identical fields (checked by hash against the
previous build, which is the `GS_TOL=0` build):
- the multigrid smoother skips the boundary tests on interior rows, with the same terms in the same order;
- each inlet's boundary cells are indexed once, so `ffd_set_inlet_T` and `ffd_set_inlet_band` no longer scan every
  boundary cell on every call. That scan cost grew with racks × boundary cells.

## Browser wrapper

`wasm/ffd_wasm.c` includes `src/ffd.c` (the solver state is static there) and exports a
step API, so the worker can run, check convergence and stop between steps:

| Export | Purpose |
| --- | --- |
| `ffd_init()` | read `input.ffd` and the SCI files it names; 0 = OK |
| `ffd_step(n)` | advance n time steps (velocity, temperature, species); 0 = OK |
| `ffd_get_T/U/V/W()` | pointer to a field, `double[(imax+2)(jmax+2)(kmax+2)]` |
| `ffd_get_coord(axis)` | cell-centre x, y, z |
| `ffd_dim(axis)` | imax, jmax, kmax |
| `ffd_set_inlet_T(id, T)` | inlet temperature by SCI inlet order (0-based); returns cells set |
| `ffd_set_heat(idx, W)` | heat released in one cell (temperature source term), W |
| `ffd_set_scheme(s)` | 0: upstream FFD steps (default); 1: corrected steps (below); 2: as 1 with the incremental pressure correction and fixed-pressure returns (2026-12-18, used by the tool) |
| `ffd_set_resist(axis, idx, k)` | porous-panel resistance of one u/v/w face, k = K/(2 dX) in 1/m; k < 0 closes the face |
| `ffd_proj_src()` | V·div(u*) of the last projection per cell, m³/s (diagnostics) |
| `ffd_set_inlet_band(id, zlo, zhi, factor, T)` | boundary cells of inlet `id` with centre in [zlo, zhi): velocity = factor × its value at the first call, temperature T (skipped when NaN); pressure-driven rack gaps |
| `ffd_cg_iters()`, `ffd_cg_residual()` | pressure solver iterations and residual of the last step |
| `ffd_get_var(n)` | any solver array by its index in `data_structure.h` (checks) |
| `ffd_time()`, `ffd_steps()` | simulated time [s], steps done |
| `ffd_write_result()` | write `result.plt` (Tecplot) for checks |
| `ffd_free()` | release memory |

The step loop is the upstream `FFD_solver()` stand-alone loop without its per-step log
line and time averaging.

## Corrected steps for the data hall (`ffd_set_scheme(1)`)

**This is a modified version of FFD.** The Airflow Simulation runs with `ffd_set_scheme(1)`, which replaces
the pressure projection and the whole temperature transport (advection and diffusion) of the upstream
program with the steps below. Any validation of the Airflow Simulation applies to this modified version,
not to the original FFD program. The vendored sources in `src/`, the licence and the credit above are
unchanged.

Checks on the data hall model showed that the upstream steps do not conserve mass or heat on a
room-scale grid: with 400 kW of racks only about 10 % of the heat reached the return. Three causes,
each fixed in `wasm/ffd_wasm.c` (the vendored sources are unchanged):

1. **Pressure projection.** `project()` runs 5 Gauss-Seidel sweeps per step (`GS_P`), which
   leaves most of the divergence on 10^4 - 10^5 cells (sum of |net cell outflow| 57 m3/s against a
   34.5 m3/s supply, the earlier 3 × 11.5 m3/s default). The wrapper builds the same pressure equation and solves it with
   Jacobi-preconditioned conjugate gradients to a relative residual of 1e-4 (about 60-100
   iterations), with the outflow balanced before and after. Remaining divergence: 0.03 m3/s.
2. **Temperature advection.** The semi-Lagrangian trace takes the boundary value outright when it
   reaches an inlet or outlet cell, so heat from a fixed-temperature face is under-counted. The
   wrapper moves temperature with first-order upwind fluxes on the projected face velocities
   (velocities keep the semi-Lagrangian scheme).
3. **Turbulent diffusion.** With the Chen model each cell has its own eddy diffusivity, so the two
   sides of a face use different coefficients and heat is created or destroyed at every face; and
   heat diffuses into fixed-temperature inlet cells. The wrapper uses one mean coefficient per face
   and no diffusion to any non-fluid cell (inlets and returns exchange heat by advection only;
   walls, racks and panels are adiabatic).
4. **Coupled advection-diffusion in conservative sub-steps** (`w_temp_step_fv`, 2026-12-15).
   Advection (2) and diffusion (3) are advanced together in explicit sub-steps,
   T_new = T + ds/V · [Σ F_in (T_up − T) + Σ a_f (T_nb − T)], with the sub-step count set by both
   the advective and diffusive limits so every update is a positive weighting of old values. An
   earlier version advected first and then solved the diffusion implicitly over the full 1 s step;
   with the large Chen eddy diffusivity that split step reached a steady state of the split
   operator, not of the equation, which left 2.5 % of the rack heat unbalanced and kept the
   no-containment run from converging. With the coupled step the per-cell heat residual sums to
   −0.05 % and the energy balance closes within 0.1 % for all three containment options.

Result on the default hall (Quick grid, steady): heat leaving through the returns = 99.9-100.0 % of
the IT load for all three containment options, against about 10 % with the upstream steps. The ForcedConvection reference (below)
uses the upstream steps and still matches the native build exactly. The worker (`src/lib/airflowsim/ffd.worker.ts`) runs it with
`@bjorn3/browser_wasi_shim` (in-memory files); `ffdclient.ts` gives progress, stop and
cancel.

## Numerical corrections of 2026-12-18 (`ffd_set_scheme(2)`)

An external review found rack pressure differences that changed with the time step (−2.1 Pa at 1.0 s, −3.7 Pa at
0.3 s) and a containment leakage area that changed with the grid. Investigation (scripts and data in the
validation document) found four causes; each is fixed here, and the vendored `src/` is unchanged apart from the
replaced `advection.c`.

1. **Semi-Lagrangian trace at inlets and outlets** (`wasm/advection_patched.c`). Upstream
   `set_x/y/z_location` snaps the departure point onto an inlet or outlet node whenever the next node in the trace
   direction is one, even when the departure point lies inside the interval. A face next to a rack face (an FFD
   inlet) therefore took the rack-face velocity after any step, whatever the time step: in a cold aisle two cells
   wide the face velocity between the cells flipped between +0.39 and −0.41 m/s on alternate steps (a two-step
   oscillation, also present with the upstream scheme 0). Because the flip did not shrink with the step, the
   projection pressure needed to undo it scaled with 1/dt. The patch snaps only when the departure point is beyond
   the boundary node. (The same snapping was the reason the temperature was moved to an upwind scheme in item 2
   of the corrected steps.)
2. **Incremental pressure correction.** The FFD projection is non-incremental: the predictor carries no pressure
   gradient, so each step the projection must restore all the momentum the predictor lost in that step. Where that
   loss does not shrink with dt (a strong panel resistance, flow drawn into a rack face) the pressure scales with
   1/dt. Scheme 2 uses u* = ũ − dt ∇pⁿ and solves for the increment δp; at steady state δp → 0 and p satisfies the
   discrete momentum balance whatever the step. Measured on the default hall (Quick): the summed projection source
   Σ|V·div u*| at steady state fell from 61–147 m³/s to 1.2e-8 m³/s.
3. **Fixed-pressure returns.** Returns were zero-gradient outlets rescaled to the supply flow by
   `mass_conservation()` after every step. In scheme 2 they are Dirichlet boundaries of the pressure equation
   (p = 0), their face velocity is corrected by the pressure gradient, and the corrected value is the next
   predictor at that face (with −dt ∇pⁿ). `mass_conservation()` is not called.
4. **Porous containment panels** (`ffd_set_resist`). Containment leakage used to be one-cell holes opened at a
   regular share of the panel cells, so the open area changed with the grid (4.56 / 3.55 / 3.45 m² on Quick /
   Standard / Fine for the default hall) and each hole was a bare cell. Panels are now fluid cells with a quadratic
   loss on the faces a flow crosses, taken implicitly in the projection: u = (u* − dt ∂p/∂x) / (1 + dt k |u*|),
   k = K_f/(2ΔX), K_f = K/2 per face, so the steady pressure drop across a panel is K ρ u²/2 for any dt. Faces along
   a panel are closed, and panel faces carry no turbulent heat diffusion (heat crosses a panel only with the
   leakage air; without this the eddy diffusivity leaked heat through the panels and raised the rack inlets by
   3.6 K). K = (1/(C_d φ_eff) − 1)², C_d = 0.61, φ_eff = φ · A_physical / A_grid, so the open area φ · A_physical is
   the same on every grid (3.12 m² for the default hall).

Scheme 1 is kept unchanged for comparison except for item 1, which applies to every scheme.

## Build

Needs [Zig](https://ziglang.org/download/) 0.13 or later (it bundles clang and wasi-libc;
checked with 0.17.1). Set `ZIG` to the zig executable if it is not on PATH.

    npm run build:ffd            # public/airflow/ffd.wasm (stripped WASI reactor, -O3 -msimd128, ~170 KB)
    npm run build:ffd -- native  # ffd/run/ffd(.exe), stand-alone, for comparisons

The `.wasm` is committed, so the site build does not need Zig.

## Check

The LBNL example `ThermalZones/Detailed/Examples/FFD/ForcedConvection` (10 x 10 x 10 cells,
1,000 steps), run through the step API in Node WASI and in Chrome, gives a `result.plt`
identical to the native stand-alone build (max T 7.623 °C).

## Speed: SIMD, and why there are no threads

The module is built with `-O3 -msimd128` (WebAssembly SIMD, about 4 % faster on the data hall
grids; clang auto-vectorises the inner loops). The FFD source is a serial C program; running one
solve on several threads would need the advection, diffusion and pressure loops rewritten for
wasi-threads or WebGPU, a rewrite that would have to be validated again. Instead the tool runs
independent solves (the three containment scenarios, the Quick and Fine grids of the grid check)
in separate Web Workers at the same time on machines with four or more cores. Workers do not
share memory, so no `SharedArrayBuffer` and no `Cross-Origin-Opener-Policy` /
`Cross-Origin-Embedder-Policy` headers are needed, and the GA4 tag keeps working.

Measured on the default hall (24 x 14 x 4 m, 400 kW, hot-aisle containment), one solve:

| Grid | Cells | Time per step (Node 20) | Steps to converge |
|---|---|---|---|
| Quick, 0.5 m | 12,144 | about 50 ms | 200-300 |
| Standard, 0.3 m | 58,880 | about 320 ms | 200 |
| Fine, 0.2 m | about 170,000 | about 1.3 s | 250 |

Grid check on this hall (modified solver, 3 × 10 m³/s, 2026-12-15): maximum rack inlet 21.33 °C
(Quick) and 21.66 °C (Fine, 336 s), a change of 0.33 K, inside the 1 K warning limit.
