// Builds public/airflow/ffd.wasm from the vendored FFD sources (ffd/src) and the
// browser wrapper (ffd/wasm/ffd_wasm.c). Needs Zig 0.13 or later (it ships clang
// and wasi-libc): set ZIG=path/to/zig, or have zig on PATH.
//   npm run build:ffd            WASM reactor for the browser
//   npm run build:ffd -- native  native executable ffd/run/ffd(.exe) for checks
//   FFD_OUT=path  alternative output; FFD_CFLAGS='-DGS_TOL=0'  extra compiler flags
//   diagnostic Chen correction: FFD_CFLAGS=-DFFD_CHEN_W_FIX FFD_OUT=<absolute path>/verification/ffd/ffd_chenfix.wasm
import { execFileSync } from 'node:child_process';
import { readdirSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const zig = process.env.ZIG || 'zig';
const native = process.argv.includes('native');
// extra compiler flags for checks, e.g. FFD_CFLAGS=-DGS_TOL=0 (upstream fixed 20 diffusion sweep pairs)
const extra = process.env.FFD_CFLAGS ? process.env.FFD_CFLAGS.split(' ').filter(Boolean) : [];

// Every upstream C file except ffd.c (included by the wrapper), ffd_dll.c (Modelica DLL glue) and advection.c
// (replaced by wasm/advection_patched.c: boundary snapping of the semi-Lagrangian trace, see ffd/README.md) and
// solver_gs.c (replaced by wasm/solver_gs_patched.c: diffusion sweeps stop at a round-off tolerance, see ffd/README.md)
// and chen_zero_equ_model.c (replaced by wasm/chen_patched.c: identical unless built with -DFFD_CHEN_W_FIX, see ffd/README.md)
const src = readdirSync(join(here, 'src'))
  .filter(f => f.endsWith('.c') && f !== 'ffd.c' && f !== 'ffd_dll.c' && f !== 'advection.c' && f !== 'solver_gs.c' && f !== 'chen_zero_equ_model.c')
  .map(f => join(here, 'src', f));
const files = [join(here, 'wasm', 'ffd_wasm.c'), join(here, 'wasm', 'advection_patched.c'), join(here, 'wasm', 'solver_gs_patched.c'), join(here, 'wasm', 'chen_patched.c'), ...src];

const EXPORTS = ['ffd_init', 'ffd_step', 'ffd_get_T', 'ffd_get_U', 'ffd_get_V', 'ffd_get_W',
  'ffd_get_coord', 'ffd_dim', 'ffd_time', 'ffd_steps', 'ffd_set_inlet_T', 'ffd_set_heat', 'ffd_set_resist', 'ffd_set_inlet_band', 'ffd_gap_band', 'ffd_gap_set', 'ffd_gap_q', 'ffd_gap_dp', 'ffd_gap_qs', 'ffd_gap_dqmax', 'ffd_set_scheme', 'ffd_set_precond', 'ffd_set_mg', 'ffd_set_dt', 'ffd_courant', 'ffd_proj_ms', 'ffd_cg_total', 'ffd_get_var', 'ffd_cg_iters', 'ffd_t_sweeps_last', 'ffd_cg_residual', 'ffd_gs_pairs', 'ffd_proj_src', 'ffd_chen_nut', 'ffd_chen_which', 'ffd_write_result', 'ffd_free'];

let out, args;
if (native) {
  mkdirSync(join(here, 'run'), { recursive: true });
  out = join(here, 'run', process.platform === 'win32' ? 'ffd.exe' : 'ffd');
  args = ['cc', '-O2', '-std=gnu99', ...extra, '-I', join(here, 'src'), '-o', out, ...files, '-lm'];
} else {
  mkdirSync(join(root, 'public', 'airflow'), { recursive: true });
  out = process.env.FFD_OUT || join(root, 'public', 'airflow', 'ffd.wasm');
  args = ['cc', '-target', 'wasm32-wasi', '-O3', '-msimd128', '-std=gnu99', ...extra, '-I', join(here, 'src'), '-s',
    '-mexec-model=reactor', '-DFFD_REACTOR', '-D_WASI_EMULATED_PROCESS_CLOCKS',
    ...EXPORTS.map(e => `-Wl,--export=${e}`),
    '-o', out, ...files, '-lm', '-lwasi-emulated-process-clocks'];
}
execFileSync(zig, args, { stdio: 'inherit', cwd: here });
console.log(`${out}  ${statSync(out).size.toLocaleString()} bytes`);
