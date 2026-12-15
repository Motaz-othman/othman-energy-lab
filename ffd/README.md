# FFD solver for the Data Hall Airflow Check

The Airflow Check (`/data-centers/airflow-check/`) runs the Fast Fluid Dynamics (FFD)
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
| `ffd_time()`, `ffd_steps()` | simulated time [s], steps done |
| `ffd_write_result()` | write `result.plt` (Tecplot) for checks |
| `ffd_free()` | release memory |

The step loop is the upstream `FFD_solver()` stand-alone loop without its per-step log
line and time averaging. The worker (`src/lib/airflowcheck/ffd.worker.ts`) runs it with
`@bjorn3/browser_wasi_shim` (in-memory files); `ffdclient.ts` gives progress, stop and
cancel.

## Build

Needs [Zig](https://ziglang.org/download/) 0.13 or later (it bundles clang and wasi-libc;
checked with 0.17.1). Set `ZIG` to the zig executable if it is not on PATH.

    npm run build:ffd            # public/airflow/ffd.wasm (stripped WASI reactor, ~155 KB)
    npm run build:ffd -- native  # ffd/run/ffd(.exe), stand-alone, for comparisons

The `.wasm` is committed, so the site build does not need Zig.

## Check

The LBNL example `ThermalZones/Detailed/Examples/FFD/ForcedConvection` (10 x 10 x 10 cells,
1,000 steps), run through the step API in Node WASI and in Chrome, gives a `result.plt`
identical to the native stand-alone build (max T 7.623 °C).
