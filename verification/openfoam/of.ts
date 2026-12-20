// Independent numerical verification with OpenFOAM (docs/airflow-openfoam-verification-plan.md).
// Synthetic cases only. Two steps, both run from the repository root:
//   node of.mjs gen <case> <dir>      browser solver run (result saved) + exported OpenFOAM case, unchanged
//   node of.mjs compare <case> <dir>  OpenFOAM fields mapped onto the browser grid, the browser's own post-processing
//                                     and assessment applied to both, acceptance criteria A1-A9 evaluated
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, type FfdExports, type RunResult } from '../../src/lib/airflowsim/ffdrunner';
import { summarise } from '../../src/lib/airflowsim/field';
import { engineeringAssessment } from '../../src/lib/airflowsim/engineering';
import { openFoamCase } from '../../src/lib/airflowsim/openfoam';

/** Verification cases (plan, section 3). Synthetic halls; V1 = the default 40-rack hall. */
const CASES: Record<string, Partial<HallInput>> = { V1: {}, 'V1-low': { leakage: 'low' }, 'V1-open': { containment: 'none' },
  // final batch (2026-12-20), most demanding configuration of each scenario, existing inputs only:
  // S1 one unit failed at one end of the wall, standby started at the other end (largest supply shift; 30 m³/s kept)
  S1: { unitsOff: [0] },
  // S2 two adjacent units failed, the standby replaces one: 2 units running, 20 m³/s against 27.6 m³/s rack demand
  S2: { unitsOff: [0, 1] },
  // S3 high-density cluster: the four far-end racks of row 4 at 30 kW (V1's discrepancy zone), units sized for the
  //    higher load at V1's supply ratio (3 × 12 m³/s for 480 kW)
  S3: { qUnit: 12, rackKW: { 'R4-07': 30, 'R4-08': 30, 'R4-09': 30, 'R4-10': 30 } } };
/** Grid of both models: GRID=quick (default), standard or fine (fine: browser only, no OpenFOAM reference). */
const GRID_MODE = (process.env.GRID ?? 'quick') as 'quick' | 'standard' | 'fine';
/** Solver binary: FFD_WASM=path (default the production build), e.g. verification/ffd/ffd_chenfix.wasm for the diagnostic. */
const WASM = process.env.FFD_WASM ?? 'public/airflow/ffd.wasm';
const K0 = 273.15, CP = 1006;
const [cmd, id = 'V1', dir = 'verification/openfoam/run/V1'] = process.argv.slice(2);
const inp = { ...DEFAULT_INPUT, ...CASES[id] } as HallInput;
const m = buildModel(inp, GRID_MODE);

async function browserRun(): Promise<RunResult> {
  const enc = new TextEncoder();
  const fsDir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), fsDir]);
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(readFileSync(WASM)), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as FfdExports;
  if (x.ffd_init() !== 0) throw new Error('solver init');
  return runSolver(x, modelRunOptions({ ...m, mode: GRID_MODE } as never));
}

const arr = (a: ArrayLike<number>) => Array.from(a);
function gen() {
  mkdirSync(join(dir, 'case'), { recursive: true });
  // 1. exported case, unchanged
  for (const [f, t] of Object.entries(openFoamCase(m))) { const p = join(dir, 'case', f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); }
  // export consistency check (openFoamCase rejects a mismatch before anything is written): printed for the record
  { const c = JSON.parse(readFileSync(join(dir, 'case', 'exportCheck.json'), 'utf8')).summary; console.log(`export check ${id}: ${c.racks} racks, IT ${c.itKW} kW, rack airflow ${c.rackFlow_m3s} m³/s, equipment ${c.equipKW} kW, ${c.units.length} running units ${c.units.map((u: { y0: number; y1: number; q_m3s: number }) => `y ${u.y0}-${u.y1} m ${u.q_m3s} m³/s`).join(', ')}; racks by load ${JSON.stringify(c.racksByLoad)}`); }
  // 2. post-processing only (run after the solver, not part of the export): mass flux and flux-weighted T per port
  const names = patchNames();
  writeFileSync(join(dir, 'case', 'system', 'balanceDict'), `FoamFile { version 2.0; format ascii; class dictionary; object balanceDict; }
functions
{
${names.map((n) => `    ${n}_q { type surfaceFieldValue; libs (fieldFunctionObjects); regionType patch; name ${n}; operation sum; fields (phi); writeFields false; }
    ${n}_qT { type surfaceFieldValue; libs (fieldFunctionObjects); regionType patch; name ${n}; operation weightedSum; weightField phi; fields (T); writeFields false; }`).join('\n')}
}
`);
  const t0 = Date.now();
  return browserRun().then((r) => {
    const runtimeS = (Date.now() - t0) / 1000;
    writeFileSync(join(dir, 'browser.json'), JSON.stringify({ id, dims: r.dims, T: arr(r.T), P: arr(r.P), U: arr(r.U), V: arr(r.V), W: arr(r.W), x: arr(r.x), y: arr(r.y), z: arr(r.z),
      rackTin: r.rackTin, history: r.history, converged: r.converged, timeStep: r.timeStep, assessment: r.assessment, steps: r.steps, wasm: WASM, runtimeS }));
    console.log(`gen ${id}: case written, browser run ${r.converged ? 'converged' : 'NOT converged'} in ${r.steps} steps, ${runtimeS.toFixed(1)} s (${WASM})`);
  });
}
function patchNames(): string[] {
  const fw = m.units.filter((u) => u.running).map((_, n) => `fwu_${n + 1}`);
  const ret = m.ports.filter((p) => p.kind === 'return').map((_, n) => `return_${n + 1}`);
  return [...fw, ...ret];
}

/* ---------- OpenFOAM ascii field reader ---------- */
function readField(file: string): number[][] {
  const s = readFileSync(file, 'utf8');
  const i = s.indexOf('internalField');
  const rest = s.slice(i);
  const uni = /^internalField\s+uniform\s+(\(([^)]*)\)|[-\d.eE+]+)/.exec(rest);
  if (uni) throw new Error(`${file}: uniform internalField`);
  const mm = /^internalField\s+nonuniform\s+List<(scalar|vector)>\s*(\d+)\s*\(/.exec(rest);
  if (!mm) throw new Error(`${file}: cannot parse internalField`);
  const n = +mm[2], body = rest.slice(mm[0].length);
  const out: number[][] = [];
  if (mm[1] === 'scalar') { const t = body.split(/\s+/, n + 1).filter(Boolean); for (let k = 0; k < n; k++) out.push([+t[k]]); }
  else { const re = /\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s*\)/g; let g: RegExpExecArray | null; while (out.length < n && (g = re.exec(body))) out.push([+g[1], +g[2], +g[3]]); }
  if (out.length !== n) throw new Error(`${file}: read ${out.length} of ${n} values`);
  return out;
}
const lastRow = (file: string) => { const l = readFileSync(file, 'utf8').trim().split('\n').filter((x) => !x.startsWith('#')); return l[l.length - 1].trim().split(/\s+/).map(Number); };
const ppFile = (name: string) => { const b = join(dir, 'case', 'postProcessing', name); const t = readdirSync(b).sort((a, c) => +a - +c); return join(b, t[t.length - 1], 'surfaceFieldValue.dat'); };

function compare() {
  const B = JSON.parse(readFileSync(join(dir, 'browser.json'), 'utf8'));
  const caseDir = join(dir, 'case');
  const times = readdirSync(caseDir).filter((t) => /^\d+(\.\d+)?$/.test(t) && t !== '0').sort((a, b) => +a - +b);
  const tLast = times[times.length - 1];
  const log = readFileSync(join(caseDir, 'log.buoyantSimpleFoam'), 'utf8');
  // residual controls: met when the solver stopped on them, or (variant noresstop, where they do not stop the run)
  // when the last iteration's initial residuals are all below the same thresholds
  const fvSol = readFileSync(join(caseDir, 'system', 'fvSolution'), 'utf8');
  const endCheck = /\/\/ residualControl \(verification: checked at the end[^:]*: *\{([^}]*)\}/.exec(fvSol);
  let residualsMet = /SIMPLE solution converged/.test(log), residualCheck = 'stop on residual controls', lastResiduals: Record<string, number> | null = null;
  if (endCheck) {
    residualCheck = 'last iteration (run not stopped on residuals)';
    const lim = [...endCheck[1].matchAll(/("?[^\s";]+"?)\s+([\d.eE+-]+);/g)].map((g) => [new RegExp('^' + g[1].replace(/"/g, '') + '$'), +g[2]] as const);
    const rb = join(caseDir, 'postProcessing', 'residuals'), rt = readdirSync(rb).sort((p, q) => +p - +q);
    const rf = readFileSync(join(rb, rt[rt.length - 1], 'solverInfo.dat'), 'utf8').trim().split('\n');
    const head = rf.filter((l) => l.startsWith('#')).pop()!.replace(/^#/, '').trim().split(/\s+/), last = rf[rf.length - 1].trim().split(/\s+/);
    const res: Record<string, number> = {}; residualsMet = true;
    head.forEach((h, q) => { if (!h.endsWith('_initial')) return; const fld = h.slice(0, -8), v = +last[q]; res[fld] = v; const l = lim.find(([re]) => re.test(fld)); if (l && !(v <= l[1])) residualsMet = false; });
    lastResiduals = res;
  }
  // time-averaged fields (fieldAverage over the last iterations, written by the workflow) when present
  const mean = existsSync(join(caseDir, tLast, 'TMean'));
  const fld = (f: string) => readField(join(caseDir, tLast, mean ? `${f}Mean` : f));
  const C = readField(join(caseDir, tLast, 'C')), Tof = fld('T'), Pof = fld('p_rgh'), Uof = fld('U');
  // map each OpenFOAM cell to the browser cell with the same centre (same grid: blockMesh reproduces it)
  const [nx, ny, nz] = B.dims, IX = (i: number, j: number, k: number) => i + (nx + 2) * (j + (ny + 2) * k);
  const xs = Array.from({ length: nx }, (_, i) => B.x[IX(i + 1, 1, 1)]), ys = Array.from({ length: ny }, (_, j) => B.y[IX(1, j + 1, 1)]), zs = Array.from({ length: nz }, (_, k) => B.z[IX(1, 1, k + 1)]);
  const near = (a: number[], v: number) => { let b = 0; for (let q = 1; q < a.length; q++) if (Math.abs(a[q] - v) < Math.abs(a[b] - v)) b = q; return b; };
  const n = B.T.length, T = B.T.slice(), P = B.P.slice(), cellU = new Map<number, number[]>(), acc = new Map<number, number[]>();
  let maxOff = 0; const hit = new Set<number>();
  const pRef = Pof.reduce((s, v) => s + v[0], 0) / Pof.length;
  C.forEach((c, q) => {
    const i = near(xs, c[0]), j = near(ys, c[1]), k = near(zs, c[2]);
    maxOff = Math.max(maxOff, Math.abs(xs[i] - c[0]), Math.abs(ys[j] - c[1]), Math.abs(zs[k] - c[2]));
    const b = IX(i + 1, j + 1, k + 1); hit.add(b);
    const a = acc.get(b) ?? [0, 0, 0, 0, 0, 0]; a[0] += Tof[q][0] - K0; a[1] += (Pof[q][0] - pRef) / m.flow.rho; a[2] += Uof[q][0]; a[3] += Uof[q][1]; a[4] += Uof[q][2]; a[5]++; acc.set(b, a);
  });
  // a refined OpenFOAM mesh puts several cells in one browser cell: plain average (uniform 2 x 2 x 2 split)
  for (const [b, a] of acc) { T[b] = a[0] / a[5]; P[b] = a[1] / a[5]; cellU.set(b, [a[2] / a[5], a[3] / a[5], a[4] / a[5]]); }
  // return temperature through the browser routine: face velocity = OpenFOAM velocity of the return cell
  const U = new Array(n).fill(0), V = new Array(n).fill(0), W = new Array(n).fill(0);
  for (const p of m.ports) if (p.kind === 'return') for (const f of p.faces) { const u = cellU.get(f.cell) ?? [0, 0, 0]; (f.comp === 'U' ? U : f.comp === 'V' ? V : W)[f.idx] = u[f.comp === 'U' ? 0 : f.comp === 'V' ? 1 : 2]; }
  // conservation from the OpenFOAM mass fluxes (balanceDict, run with -postProcess)
  const names = patchNames(); const q: Record<string, number> = {}, qT: Record<string, number> = {};
  for (const nm of names) { q[nm] = lastRow(ppFile(`${nm}_q`))[1]; qT[nm] = lastRow(ppFile(`${nm}_qT`))[1]; }
  const fw = names.filter((s) => s.startsWith('fwu')), rt = names.filter((s) => s.startsWith('return'));
  const qIn = -fw.reduce((s, k) => s + q[k], 0), qOut = rt.reduce((s, k) => s + q[k], 0);
  // heat removed relative to the supply temperature (absolute K would let a small mass imbalance swamp the heat)
  const Ts = inp.tSup + K0, heatOut = CP * [...rt, ...fw].reduce((s, k) => s + qT[k] - Ts * q[k], 0);
  const ofImb = Math.abs(qIn - qOut) / qIn, ofHeat = heatOut / (m.heatKW * 1000);
  // rack intakes (same cells and areas as the browser runner)
  const rackTin = m.racks.map((r) => { let s = 0, a = 0; r.cells.forEach((c, k) => { s += T[c] * r.areas[k]; a += r.areas[k]; }); return s / a; });
  const last = B.history[B.history.length - 1];
  const rB = { ...B, T: Float64Array.from(B.T), P: Float64Array.from(B.P), U: Float64Array.from(B.U), V: Float64Array.from(B.V), W: Float64Array.from(B.W) } as RunResult;
  const rO = { ...rB, T: Float64Array.from(T), P: Float64Array.from(P), U: Float64Array.from(U), V: Float64Array.from(V), W: Float64Array.from(W), rackTin, converged: true,
    history: [...B.history.slice(0, -1), { ...last, heat: ofHeat, imbalance: ofImb }] } as RunResult;
  const sB = summarise(m, rB), sO = summarise(m, rO), eB = engineeringAssessment(m, rB, sB), eO = engineeringAssessment(m, rO, sO);
  // OpenFOAM convergence: residual controls, every rack front stable over the last 500 iterations (rows every 50)
  let drift = 0;
  for (const r of m.racks) { const nm = `rack_front_${r.id.replace(/[^A-Za-z0-9]/g, '_')}`; const f = join(caseDir, 'postProcessing', nm); if (!existsSync(f)) continue;
    const rows = readFileSync(ppFile(nm), 'utf8').trim().split('\n').filter((x) => !x.startsWith('#')).map((l) => l.trim().split(/\s+/).map(Number));
    if (rows.length > 10) drift = Math.max(drift, Math.abs(rows[rows.length - 1][1] - rows[rows.length - 11][1])); else drift = Infinity; }
  // acceptance criteria (plan, section 6)
  const dR = sO.racks.map((k, i) => k.tIn - sB.racks[i].tIn), dS = sO.servers.map((v, i) => v.tIn - sB.servers[i].tIn);
  const share = (a: number[], lim: number) => a.filter((v) => Math.abs(v) <= lim).length / a.length, mx = (a: number[]) => Math.max(...a.map(Math.abs));
  const peak = (s: typeof sB) => Math.max(...s.racks.map((k) => k.tIn), ...s.servers.map((v) => v.tIn));
  const rank = [...sB.racks].sort((a, b) => b.tIn - a.tIn), hotO = sO.racks.reduce((a, k) => (k.tIn > a.tIn ? k : a));
  const top5 = rank.slice(0, 5).map((k) => k.id), bAtHotO = sB.racks.find((k) => k.id === hotO.id)!.tIn;
  // returns: share of the supply per return, browser (face fluxes) against OpenFOAM (mass fluxes)
  const bRet = m.ports.filter((p) => p.kind === 'return').map((p) => p.faces.reduce((s, f) => s + Math.max(0, (f.comp === 'U' ? B.U : f.comp === 'V' ? B.V : B.W)[f.idx] * f.sign) * f.area, 0));
  const bSum = bRet.reduce((a, b) => a + b, 0), oShare = rt.map((k) => q[k] / qOut), bShare = bRet.map((v) => v / bSum);
  const dpd = sO.dP.map((v, i) => ({ d: Math.abs(v - sB.dP[i]), ok: Math.abs(v - sB.dP[i]) <= Math.max(1, 0.3 * Math.abs(sB.dP[i])), sign: Math.sign(v) === Math.sign(sB.dP[i]) || Math.abs(sB.dP[i]) < 0.1 }));
  const items = eB.items.filter((x) => x.key !== 'numerical').map((x) => ({ key: x.key, browser: x.status, openfoam: eO.items.find((y) => y.key === x.key)!.status }));
  const crit = items.filter((x) => x.browser === 'pass' && (x.openfoam === 'check' || x.openfoam === 'fail'));
  const A = {
    A1: { pass: share(dR, 1.0) >= 0.9 && mx(dR) <= 2.0, within1K: +share(dR, 1.0).toFixed(3), max: +mx(dR).toFixed(2), mean: +(dR.reduce((a, b) => a + b, 0) / dR.length).toFixed(2) },
    A2: { pass: share(dS, 1.0) >= 0.9 && mx(dS) <= 2.5, within1K: +share(dS, 1.0).toFixed(3), max: +mx(dS).toFixed(2) },
    A3: { pass: Math.abs(peak(sO) - peak(sB)) <= 1.0, browser: +peak(sB).toFixed(2), openfoam: +peak(sO).toFixed(2), diff: +(peak(sO) - peak(sB)).toFixed(2) },
    A4: { pass: top5.includes(hotO.id) || Math.abs(bAtHotO - rank[0].tIn) <= 0.5, browserHottest: rank[0].id, openfoamHottest: hotO.id, browserTop5: top5 },
    A5: { pass: oShare.every((v, i) => Math.abs(v - bShare[i]) <= 0.1), returnsBrowser: bShare.map((v) => +v.toFixed(3)), returnsOpenFOAM: oShare.map((v) => +v.toFixed(3)), note: 'containment panel flows not evaluated in this run' },
    A6: { pass: Math.abs(sO.res.recircWorst - sB.res.recircWorst) <= 0.05 && Math.abs(sO.res.bypass - sB.res.bypass) <= 0.05,
      recircWorst: [+(100 * sB.res.recircWorst).toFixed(1), +(100 * sO.res.recircWorst).toFixed(1)], bypass: [+(100 * sB.res.bypass).toFixed(1), +(100 * sO.res.bypass).toFixed(1)] },
    A7: { pass: dpd.every((x) => x.ok && x.sign), maxDiffPa: +Math.max(...dpd.map((x) => x.d)).toFixed(2), signChanges: dpd.filter((x) => !x.sign).length,
      meanBrowser: +(sB.dP.reduce((a, b) => a + b, 0) / sB.dP.length).toFixed(2), meanOpenFOAM: +(sO.dP.reduce((a, b) => a + b, 0) / sO.dP.length).toFixed(2) },
    A8: { pass: items.every((x) => x.browser === x.openfoam), critical: crit.map((x) => x.key), items },
    A9: { pass: Math.abs(last.heat - 1) <= 0.01 && last.imbalance <= 0.01 && Math.abs(ofHeat - 1) <= 0.01 && ofImb <= 0.01,
      browser: { heat: +last.heat.toFixed(4), imbalance: +last.imbalance.toExponential(2) }, openfoam: { heat: +ofHeat.toFixed(4), imbalance: +ofImb.toExponential(2) } },
  };
  const converged = residualsMet && drift <= 0.05 && A.A9.pass;
  const pass = (k: keyof typeof A) => A[k].pass;
  const outcome = !converged ? 'not comparable (OpenFOAM convergence requirement not met)'
    : (['A1', 'A2', 'A3', 'A8'] as const).every(pass) ? ((['A4', 'A5', 'A6', 'A7'] as const).every(pass) ? 'agree' : 'partial') : 'disagree';
  const res = { case: id, grid: GRID_MODE, variant: process.env.VARIANT ?? 'base', meanFields: mean, openfoamTime: +tLast, mapping: { openfoamCells: C.length, browserCellsMapped: hit.size, maxCentreOffset_m: +maxOff.toExponential(2) },
    convergence: { residualControlsMet: residualsMet, residualCheck, lastResiduals, rackFrontDriftLast500It_K: Number.isFinite(drift) ? +drift.toFixed(3) : null }, outcome, criticalDisagreement: crit.length > 0, ...A,
    perRack: sB.racks.map((k, i) => ({ id: k.id, browser: +k.tIn.toFixed(2), openfoam: +sO.racks[i].tIn.toFixed(2), dPbrowser: +sB.dP[i].toFixed(2), dPopenfoam: +sO.dP[i].toFixed(2) })) };
  writeFileSync(join(dir, 'comparison.json'), JSON.stringify(res, null, 1));
  const { perRack, ...short } = res; void perRack;
  console.log(JSON.stringify(short, null, 1));
}

if (cmd === 'gen') await gen(); else if (cmd === 'compare') compare(); else throw new Error('usage: of.mjs gen|compare <case> <dir>');
