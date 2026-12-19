// Local mass and energy balance of one cold aisle (default: row 4's, between the row front and the wall), at rack
// height, for a browser run and (optionally) an OpenFOAM field mapped onto the same browser grid. Identical control
// surfaces in both models: the browser cell faces bounding x0..x1, y0..y1, z 0..rack top.
//   GRID=quick|standard|fine node cv4.mjs <browserDir> <orig|fix> [<openfoamCaseDir> <time>] [out.json]
// Faces: fan-wall end (x0), far end (x1), top (rack top), the open side (if the aisle is not against a wall), and
// the rack fronts (sinks, airflow fixed by the model). Advected heat uses the upwind cell temperature on each face;
// turbulent heat diffusion uses the browser's own Chen eddy viscosity (upstream = |V| with the z coordinate, fix =
// with w; mean of the two cells on a face, as the browser's temperature step does) and OpenFOAM's alphat.
// Heat is relative to the supply temperature, in kW (rho cp from the model).
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../../src/lib/airflowsim/ffdmodel';

const [bDir, variant, ofCase, ofTime, outArg] = process.argv.slice(2);
const grid = (process.env.GRID ?? 'quick') as 'quick' | 'standard' | 'fine';
const m = buildModel({ ...DEFAULT_INPUT } as HallInput, grid);
const B = JSON.parse(readFileSync(join(bDir, 'browser.json'), 'utf8'));
const K0 = 273.15, rho = m.flow.rho, cp = 1006, tSup = m.input.tSup, chenA = 0.03874;
const [nx, ny, nz] = B.dims, IX = (i: number, j: number, k: number) => i + (nx + 2) * (j + (ny + 2) * k);
const xs = Array.from({ length: nx }, (_, i) => B.x[IX(i + 1, 1, 1)]), ys = Array.from({ length: ny }, (_, j) => B.y[IX(1, j + 1, 1)]), zs = Array.from({ length: nz }, (_, k) => B.z[IX(1, 1, k + 1)]);
const gx = (i: number) => (i <= 0 ? 0 : i >= nx ? m.Lx : 0.5 * (xs[i - 1] + xs[i])), gy = (j: number) => (j <= 0 ? 0 : j >= ny ? m.Ly : 0.5 * (ys[j - 1] + ys[j])), gz = (k: number) => (k <= 0 ? 0 : k >= nz ? m.Lz : 0.5 * (zs[k - 1] + zs[k]));
const dx = (i: number) => gx(i) - gx(i - 1), dy = (j: number) => gy(j) - gy(j - 1), dz = (k: number) => gz(k) - gz(k - 1);
const near = (a: number[], v: number) => { let b = 0; for (let q = 1; q < a.length; q++) if (Math.abs(a[q] - v) < Math.abs(a[b] - v)) b = q; return b; };
const solidB = (c: number) => m.racks.some((rk) => { const i = c % (nx + 2), j = Math.floor(c / (nx + 2)) % (ny + 2), k = Math.floor(c / ((nx + 2) * (ny + 2))); return xs[i - 1] > rk.box.x0 && xs[i - 1] < rk.box.x1 && ys[j - 1] > rk.box.y0 && ys[j - 1] < rk.box.y1 && zs[k - 1] < rk.box.z1; });

/* control volume: row 4's cold aisle (the aisle beyond the last +y row front, to the wall) at rack height */
const rows = m.racks, rackTop = Math.max(...rows.map((r) => r.box.z1));
const x0 = Math.min(...rows.map((r) => r.box.x0)), x1 = Math.max(...rows.map((r) => r.box.x1));
const yFront = Math.max(...rows.filter((r) => r.facing === '+y').map((r) => r.box.y1));
const aisleRacks = rows.filter((r) => r.facing === '+y' && Math.abs(r.box.y1 - yFront) < 1e-6);
const sel = (a: number[], lo: number, hi: number) => a.map((v, q) => [v, q + 1] as const).filter(([v]) => v > lo && v < hi).map(([, q]) => q);
const I = sel(xs, x0, x1), J = sel(ys, yFront, m.Ly), Kz = sel(zs, 0, rackTop);
const [i0, i1, j0, j1, k1] = [I[0], I[I.length - 1], J[0], J[J.length - 1], Kz[Kz.length - 1]];

/* fields of one model on the browser grid */
type F = { T: ArrayLike<number>; fx: (i: number, j: number, k: number) => number; fy: (i: number, j: number, k: number) => number; fz: (i: number, j: number, k: number) => number; diff: (a: number, b: number) => number; fluid: (c: number) => boolean; rackT: (id: string) => number };
// browser: staggered face velocities (U[IX(i,j,k)] is the face between cells i and i+1), its own eddy viscosity
const nutB = (c: number) => { const x = B.x[c], y = B.y[c], z = B.z[c], i = c % (nx + 2), k = Math.floor(c / ((nx + 2) * (ny + 2))), j = Math.floor(c / (nx + 2)) % (ny + 2);
  const l = Math.max(0, Math.min(x, m.Lx - x, y, B.y[IX(i, ny, k)] - y, z, m.Lz - z)); const w = variant === 'fix' ? B.W[c] : z; return chenA * l * Math.sqrt(B.U[c] ** 2 + B.V[c] ** 2 + w * w); };
const browser: F = {
  T: B.T, fx: (i, j, k) => B.U[IX(i, j, k)], fy: (i, j, k) => B.V[IX(i, j, k)], fz: (i, j, k) => B.W[IX(i, j, k)],
  diff: (a, b) => rho * 0.5 * (nutB(a) + nutB(b)), fluid: (c) => !solidB(c),
  rackT: (id) => { const r = rows.find((q) => q.id === id)!; let s = 0, a = 0; r.cells.forEach((c, n) => { s += B.T[c] * r.areas[n]; a += r.areas[n]; }); return s / a; },
};
function openfoam(): F | null {
  if (!ofCase) return null;
  const rd = (f: string) => { const s = readFileSync(join(ofCase, ofTime, f), 'utf8'), rest = s.slice(s.indexOf('internalField')); const mm = /^internalField\s+nonuniform\s+List<(scalar|vector)>\s*(\d+)\s*\(/.exec(rest)!;
    const n = +mm[2], body = rest.slice(mm[0].length), o: number[][] = [];
    if (mm[1] === 'scalar') { const t = body.split(/\s+/, n + 1).filter(Boolean); for (let k = 0; k < n; k++) o.push([+t[k]]); } else { const re = /\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s*\)/g; let g; while (o.length < n && (g = re.exec(body))) o.push([+g[1], +g[2], +g[3]]); }
    return o; };
  const mf = (f: string) => (existsSync(join(ofCase, ofTime, f + 'Mean')) ? rd(f + 'Mean') : rd(f));
  const C = rd('C'), T = mf('T'), U = mf('U'), AT = rd('alphat');
  const N = B.T.length, cnt = new Float64Array(N), t = new Float64Array(N), u = new Float64Array(N), v = new Float64Array(N), w = new Float64Array(N), at = new Float64Array(N);
  C.forEach((c, q) => { const b = IX(near(xs, c[0]) + 1, near(ys, c[1]) + 1, near(zs, c[2]) + 1); cnt[b]++; t[b] += T[q][0] - K0; u[b] += U[q][0]; v[b] += U[q][1]; w[b] += U[q][2]; at[b] += AT[q][0]; });
  for (let b = 0; b < N; b++) for (const a of [t, u, v, w, at]) a[b] = cnt[b] > 0 ? a[b] / cnt[b] : NaN;
  const fl = (c: number) => cnt[c] > 0;
  const face = (a: Float64Array, c0: number, c1: number) => (fl(c0) && fl(c1) ? 0.5 * (a[c0] + a[c1]) : 0);
  // rack-face temperature from the patch monitors (last value), as OpenFOAM sees it at the face
  const pp = join(ofCase, 'postProcessing');
  const rackT = (id: string) => { const d = join(pp, `rack_front_${id.replace(/[^A-Za-z0-9]/g, '_')}`); const ts = readdirSync(d).sort((a, b) => +a - +b); const rows2 = readFileSync(join(d, ts[ts.length - 1], 'surfaceFieldValue.dat'), 'utf8').trim().split('\n').filter((l) => !l.startsWith('#')); return +rows2[rows2.length - 1].trim().split(/\s+/)[1] - K0; };
  return { T: t, fx: (i, j, k) => face(u, IX(i, j, k), IX(i + 1, j, k)), fy: (i, j, k) => face(v, IX(i, j, k), IX(i, j + 1, k)), fz: (i, j, k) => face(w, IX(i, j, k), IX(i, j, k + 1)),
    diff: (a, b) => 0.5 * (at[a] + at[b]) + 1.81e-5 / 0.71, fluid: fl, rackT };
}

/* OpenFOAM at its own resolution: on each control plane, pair the refined cells either side (same other two
   coordinates) and integrate 0.5 (u_L + u_R) over the sub-cell faces. The planes are grid lines of every nested mesh. */
function balanceOF() {
  if (!ofCase) return null;
  const rd = (fl: string) => { const s2 = readFileSync(join(ofCase, ofTime, fl), 'utf8'), rest = s2.slice(s2.indexOf('internalField')); const mm = /^internalField\s+nonuniform\s+List<(scalar|vector)>\s*(\d+)\s*\(/.exec(rest)!;
    const n = +mm[2], body = rest.slice(mm[0].length), o: number[][] = [];
    if (mm[1] === 'scalar') { const t = body.split(/\s+/, n + 1).filter(Boolean); for (let k = 0; k < n; k++) o.push([+t[k]]); } else { const re = /\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s*\)/g; let g; while (o.length < n && (g = re.exec(body))) o.push([+g[1], +g[2], +g[3]]); }
    return o; };
  const mf = (fl: string) => (existsSync(join(ofCase, ofTime, fl + 'Mean')) ? rd(fl + 'Mean') : rd(fl));
  const C = rd('C'), T = mf('T'), U = mf('U'), AT = rd('alphat');
  const ax = [0, 1, 2].map((d) => [...new Set(C.map((c) => +c[d].toFixed(4)))].sort((p, q) => p - q));
  const key = (c: number[]) => c.map((v) => Math.round(v * 1e4)).join(','), idx = new Map(C.map((c, q) => [key(c.map((v) => +v.toFixed(4))), q]));
  const spacing = (d: number, v: number) => { const a2 = ax[d], q = a2.findIndex((w) => Math.abs(w - v) < 1e-3); const lo = q > 0 ? a2[q - 1] : null, hi = q < a2.length - 1 ? a2[q + 1] : null; return lo != null && hi != null ? Math.min(v - lo, hi - v) : lo != null ? v - lo : hi! - v; };
  const faces: Record<string, { qIn: number; qOut: number; hInAdv: number; hOutAdv: number; hDiff: number }> = {};
  // plane: axis d at value p; region: ranges of the other axes; outward = +1 if the CV lies on the low side
  const plane = (name: string, d: number, p: number, lo: number[], hi: number[], outward: number) => {
    const a2 = ax[d], L = Math.max(...a2.filter((v) => v < p)), R = Math.min(...a2.filter((v) => v > p));
    const g = (faces[name] ??= { qIn: 0, qOut: 0, hInAdv: 0, hOutAdv: 0, hDiff: 0 });
    for (const c of C) { if (Math.abs(c[d] - L) > 1e-3) continue; let ok = true; for (const e of [0, 1, 2]) if (e !== d && !(c[e] > lo[e] && c[e] < hi[e])) ok = false; if (!ok) continue;
      const cr = c.slice(); cr[d] = R; const qL = idx.get(key(c.map((v) => +v.toFixed(4)))), qR = idx.get(key(cr.map((v) => +v.toFixed(4)))); if (qL == null || qR == null) continue;
      const o = [0, 1, 2].filter((e) => e !== d), area = 4 * spacing(o[0], c[o[0]]) * spacing(o[1], c[o[1]]) / 4;   // full sub-cell face: (2 half-spacings) x (2 half-spacings)
      const [qin, qout] = outward > 0 ? [qL, qR] : [qR, qL];   // inside, outside
      const vOut = outward * 0.5 * (U[qL][d] + U[qR][d]) * area;
      if (vOut < 0) { g.qIn -= vOut; g.hInAdv -= vOut * (T[qout][0] - K0 - tSup); } else { g.qOut += vOut; g.hOutAdv += vOut * (T[qin][0] - K0 - tSup); }
      g.hDiff += (0.5 * (AT[qL][0] + AT[qR][0]) + 1.81e-5 / 0.71) * (T[qout][0] - T[qin][0]) / (R - L) * area / rho;
    }
  };
  const BIG = 1e9;
  plane('fan-wall end', 0, x0, [0, yFront, 0], [0, m.Ly, rackTop], -1);
  plane('far end', 0, x1, [0, yFront, 0], [0, m.Ly, rackTop], 1);
  plane('top (from above)', 2, rackTop, [x0, yFront, 0], [x1, m.Ly, 0], 1);
  void BIG;
  const pp = join(ofCase, 'postProcessing');
  const rackT = (id: string) => { const d2 = join(pp, `rack_front_${id.replace(/[^A-Za-z0-9]/g, '_')}`); const ts = readdirSync(d2).sort((p, q) => +p - +q); const r2 = readFileSync(join(d2, ts[ts.length - 1], 'surfaceFieldValue.dat'), 'utf8').trim().split('\n').filter((l) => !l.startsWith('#')); return +r2[r2.length - 1].trim().split(/\s+/)[1] - K0; };
  const rq = aisleRacks.reduce((s2, r) => s2 + r.q, 0), rH = aisleRacks.reduce((s2, r) => s2 + r.q * (rackT(r.id) - tSup), 0);
  const qIn = Object.values(faces).reduce((s2, g) => s2 + g.qIn, 0), qOut = Object.values(faces).reduce((s2, g) => s2 + g.qOut, 0) + rq;
  const hIn = Object.values(faces).reduce((s2, g) => s2 + g.hInAdv + g.hDiff, 0), hOut = Object.values(faces).reduce((s2, g) => s2 + g.hOutAdv, 0) + rH;
  const kW = (x: number) => +(rho * cp * x / 1000).toFixed(3);
  // reverse flow in the far third: refined cells inside the CV with u < 0
  let rev = 0, cells = 0; for (const [q, c] of C.entries()) if (c[0] > x1 - (x1 - x0) / 3 && c[0] < x1 && c[1] > yFront && c[2] < rackTop) { cells++; if (U[q][0] < 0) rev++; }
  return {
    faces: Object.fromEntries(Object.entries(faces).map(([k, g]) => [k, { in_m3s: +g.qIn.toFixed(3), out_m3s: +g.qOut.toFixed(3), Tin: g.qIn > 0 ? +(tSup + g.hInAdv / g.qIn).toFixed(2) : null, Tout: g.qOut > 0 ? +(tSup + g.hOutAdv / g.qOut).toFixed(2) : null, advIn_kW: kW(g.hInAdv), advOut_kW: kW(g.hOutAdv), diffIn_kW: kW(g.hDiff) }])),
    racks: { q_m3s: +rq.toFixed(3), Tface: +(tSup + rH / rq).toFixed(2), heatOut_kW: kW(rH), perRack: Object.fromEntries(aisleRacks.map((r) => [r.id, +rackT(r.id).toFixed(2)])) },
    mass: { in: +qIn.toFixed(3), out: +qOut.toFixed(3), residual_m3s: +(qIn - qOut).toFixed(3), residualPctOfRack: +(100 * (qIn - qOut) / rq).toFixed(1) },
    energy: { in_kW: kW(hIn), out_kW: kW(hOut), residual_kW: kW(hIn - hOut), diffusionShareOfIn: hIn > 0 ? +(Object.values(faces).reduce((s2, g) => s2 + g.hDiff, 0) / hIn).toFixed(2) : null },
    farThirdReverseCells: `${rev}/${cells} (refined cells)`,
  };
}
function balance(f: F) {
  const faces: Record<string, { qIn: number; qOut: number; hInAdv: number; hOutAdv: number; hDiff: number; area: number }> = {};
  const add = (key: string, cin: number, cout: number, vOut: number, area: number, dist: number) => {
    if (!f.fluid(cin) || !f.fluid(cout)) return;
    const g = (faces[key] ??= { qIn: 0, qOut: 0, hInAdv: 0, hOutAdv: 0, hDiff: 0, area: 0 });
    const q = vOut * area; g.area += area;
    if (q < 0) { g.qIn -= q; g.hInAdv -= q * (f.T[cout] - tSup); } else { g.qOut += q; g.hOutAdv += q * (f.T[cin] - tSup); }
    g.hDiff += f.diff(cin, cout) * cp * (f.T[cout] - f.T[cin]) / dist * area / (rho * cp);   // into the CV, as m3/s x K
  };
  for (const k of Kz) for (const j of J) {
    add('fan-wall end', IX(i0, j, k), IX(i0 - 1, j, k), -f.fx(i0 - 1, j, k), dy(j) * dz(k), xs[i0 - 1] - xs[i0 - 2]);
    add('far end', IX(i1, j, k), IX(i1 + 1, j, k), f.fx(i1, j, k), dy(j) * dz(k), xs[i1] - xs[i1 - 1]);
  }
  for (const j of J) for (const i of I) add('top (from above)', IX(i, j, k1), IX(i, j, k1 + 1), f.fz(i, j, k1), dx(i) * dy(j), zs[k1] - zs[k1 - 1]);
  if (j1 < ny) for (const k of Kz) for (const i of I) add('open side', IX(i, j1, k), IX(i, j1 + 1, k), f.fy(i, j1, k), dx(i) * dz(k), ys[j1] - ys[j1 - 1]);
  // rack fronts: fixed airflow, leaving at the rack-face temperature
  const rq = aisleRacks.reduce((s, r) => s + r.q, 0), rH = aisleRacks.reduce((s, r) => s + r.q * (f.rackT(r.id) - tSup), 0);
  const qIn = Object.values(faces).reduce((s, g) => s + g.qIn, 0), qOut = Object.values(faces).reduce((s, g) => s + g.qOut, 0) + rq;
  const hIn = Object.values(faces).reduce((s, g) => s + g.hInAdv + g.hDiff, 0), hOut = Object.values(faces).reduce((s, g) => s + g.hOutAdv, 0) + rH;
  const kW = (x: number) => +(rho * cp * x / 1000).toFixed(3);
  // reverse flow inside the far third of the aisle, and on the far-end face
  let rev = 0, cells = 0; for (const k of Kz) for (const j of J) for (const i of I) { if (xs[i - 1] < x1 - (x1 - x0) / 3) continue; const c = IX(i, j, k); if (!f.fluid(c)) continue; cells++; if (0.5 * (f.fx(i - 1, j, k) + f.fx(i, j, k)) < 0) rev++; }
  return {
    faces: Object.fromEntries(Object.entries(faces).map(([k, g]) => [k, { in_m3s: +g.qIn.toFixed(3), out_m3s: +g.qOut.toFixed(3), Tin: g.qIn > 0 ? +(tSup + g.hInAdv / g.qIn).toFixed(2) : null, Tout: g.qOut > 0 ? +(tSup + g.hOutAdv / g.qOut).toFixed(2) : null, advIn_kW: kW(g.hInAdv), advOut_kW: kW(g.hOutAdv), diffIn_kW: kW(g.hDiff) }])),
    racks: { q_m3s: +rq.toFixed(3), Tface: +(tSup + rH / rq).toFixed(2), heatOut_kW: kW(rH), perRack: Object.fromEntries(aisleRacks.map((r) => [r.id, +f.rackT(r.id).toFixed(2)])) },
    mass: { in: +qIn.toFixed(3), out: +qOut.toFixed(3), residual_m3s: +(qIn - qOut).toFixed(3), residualPctOfRack: +(100 * (qIn - qOut) / rq).toFixed(1) },
    energy: { in_kW: kW(hIn), out_kW: kW(hOut), residual_kW: kW(hIn - hOut), diffusionShareOfIn: hIn > 0 ? +(Object.values(faces).reduce((s, g) => s + g.hDiff, 0) / hIn).toFixed(2) : null },
    farThirdReverseCells: `${rev}/${cells}`,
  };
}
const res = { grid, variant, cv: { x0, x1, y0: +yFront.toFixed(2), y1: m.Ly, z1: rackTop, cells: { i: [i0, i1], j: [j0, j1], k: [1, k1] } }, browser: balance(browser), openfoam: balanceOF() };
void openfoam;
if (outArg) writeFileSync(outArg, JSON.stringify(res));
console.log(JSON.stringify(res, null, 1));
