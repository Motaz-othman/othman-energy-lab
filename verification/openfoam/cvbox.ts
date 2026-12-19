// Mass and heat balance of an arbitrary box (browser cell faces), browser and OpenFOAM, same method as cv4.ts:
// browser staggered face velocities and its own Chen diffusion; OpenFOAM refined sub-cell pairs either side of each
// plane (planes are grid lines of every nested mesh). Also the mean pressure in the box (browser P, OpenFOAM p_rgh).
//   GRID=quick|standard node cvbox.mjs <browserDir> <orig|fix> <x0,x1,y0,y1,z0,z1> [<openfoamCase> <time>]
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../../src/lib/airflowsim/ffdmodel';

const [bDir, variant, boxArg, ofCase, ofTime] = process.argv.slice(2);
const grid = (process.env.GRID ?? 'quick') as 'quick' | 'standard' | 'fine';
const m = buildModel({ ...DEFAULT_INPUT } as HallInput, grid);
const B = JSON.parse(readFileSync(join(bDir, 'browser.json'), 'utf8'));
const K0 = 273.15, rho = m.flow.rho, cp = 1006, tSup = m.input.tSup, chenA = 0.03874;
const [X0, X1, Y0, Y1, Z0, Z1] = boxArg.split(',').map(Number);
const [nx, ny, nz] = B.dims, IX = (i: number, j: number, k: number) => i + (nx + 2) * (j + (ny + 2) * k);
const xs = Array.from({ length: nx }, (_, i) => B.x[IX(i + 1, 1, 1)]), ys = Array.from({ length: ny }, (_, j) => B.y[IX(1, j + 1, 1)]), zs = Array.from({ length: nz }, (_, k) => B.z[IX(1, 1, k + 1)]);
const gx = (i: number) => (i <= 0 ? 0 : i >= nx ? m.Lx : 0.5 * (xs[i - 1] + xs[i])), gy = (j: number) => (j <= 0 ? 0 : j >= ny ? m.Ly : 0.5 * (ys[j - 1] + ys[j])), gz = (k: number) => (k <= 0 ? 0 : k >= nz ? m.Lz : 0.5 * (zs[k - 1] + zs[k]));
const dx = (i: number) => gx(i) - gx(i - 1), dy = (j: number) => gy(j) - gy(j - 1), dz = (k: number) => gz(k) - gz(k - 1);
const sel = (a: number[], lo: number, hi: number) => a.map((v, q) => [v, q + 1] as const).filter(([v]) => v > lo && v < hi).map(([, q]) => q);
const I = sel(xs, X0, X1), J = sel(ys, Y0, Y1), K = sel(zs, Z0, Z1);
const solid = (i: number, j: number, k: number) => m.racks.some((rk) => xs[i - 1] > rk.box.x0 && xs[i - 1] < rk.box.x1 && ys[j - 1] > rk.box.y0 && ys[j - 1] < rk.box.y1 && zs[k - 1] < rk.box.z1);
const nutB = (c: number) => { const x = B.x[c], y = B.y[c], z = B.z[c], i = c % (nx + 2), k = Math.floor(c / ((nx + 2) * (ny + 2))), j = Math.floor(c / (nx + 2)) % (ny + 2);
  const l = Math.max(0, Math.min(x, m.Lx - x, y, B.y[IX(i, ny, k)] - y, z, m.Lz - z)); const w = variant === 'fix' ? B.W[c] : z; return chenA * l * Math.sqrt(B.U[c] ** 2 + B.V[c] ** 2 + w * w); };
type G = { qIn: number; qOut: number; hIn: number; hOut: number; hDiff: number };
const fmt = (faces: Record<string, G>) => Object.fromEntries(Object.entries(faces).map(([k, g]) => [k, { in: +g.qIn.toFixed(3), out: +g.qOut.toFixed(3), Tin: g.qIn > 1e-6 ? +(tSup + g.hIn / g.qIn).toFixed(2) : null, Tout: g.qOut > 1e-6 ? +(tSup + g.hOut / g.qOut).toFixed(2) : null, diffIn_kW: +(rho * cp * g.hDiff / 1000).toFixed(3) }]));
const tot = (faces: Record<string, G>) => { const v = Object.values(faces); const qi = v.reduce((s, g) => s + g.qIn, 0), qo = v.reduce((s, g) => s + g.qOut, 0); return { in: +qi.toFixed(3), out: +qo.toFixed(3), residual: +(qi - qo).toFixed(3) }; };

function browser() {
  const faces: Record<string, G> = {}; let pS = 0, vS = 0;
  const add = (key: string, ci: number[], co: number[], vOut: number, area: number, dist: number) => {
    if (solid(ci[0], ci[1], ci[2]) || solid(co[0], co[1], co[2])) return; const a = IX(ci[0], ci[1], ci[2]), b = IX(co[0], co[1], co[2]);
    const g = (faces[key] ??= { qIn: 0, qOut: 0, hIn: 0, hOut: 0, hDiff: 0 }), q = vOut * area;
    if (q < 0) { g.qIn -= q; g.hIn -= q * (B.T[b] - tSup); } else { g.qOut += q; g.hOut += q * (B.T[a] - tSup); }
    g.hDiff += 0.5 * (nutB(a) + nutB(b)) * (B.T[b] - B.T[a]) / dist * area; };
  const [i0, i1, j0, j1, k0, k1] = [I[0], I.at(-1)!, J[0], J.at(-1)!, K[0], K.at(-1)!];
  for (const k of K) for (const j of J) { if (i0 > 1) add('x-lo', [i0, j, k], [i0 - 1, j, k], -B.U[IX(i0 - 1, j, k)], dy(j) * dz(k), xs[i0 - 1] - xs[i0 - 2]); if (i1 < nx) add('x-hi', [i1, j, k], [i1 + 1, j, k], B.U[IX(i1, j, k)], dy(j) * dz(k), xs[i1] - xs[i1 - 1]); }
  for (const k of K) for (const i of I) { if (j0 > 1) add('y-lo', [i, j0, k], [i, j0 - 1, k], -B.V[IX(i, j0 - 1, k)], dx(i) * dz(k), ys[j0 - 1] - ys[j0 - 2]); if (j1 < ny) add('y-hi', [i, j1, k], [i, j1 + 1, k], B.V[IX(i, j1, k)], dx(i) * dz(k), ys[j1] - ys[j1 - 1]); }
  for (const j of J) for (const i of I) { if (k0 > 1) add('z-lo', [i, j, k0], [i, j, k0 - 1], -B.W[IX(i, j, k0 - 1)], dx(i) * dy(j), zs[k0 - 1] - zs[k0 - 2]); if (k1 < nz) add('z-hi', [i, j, k1], [i, j, k1 + 1], B.W[IX(i, j, k1)], dx(i) * dy(j), zs[k1] - zs[k1 - 1]); }
  for (const k of K) for (const j of J) for (const i of I) if (!solid(i, j, k)) { const v = dx(i) * dy(j) * dz(k); pS += B.P[IX(i, j, k)] * v; vS += v; }
  return { faces: fmt(faces), mass: tot(faces), pMean: +(pS / vS).toFixed(3) };
}
function openfoam() {
  if (!ofCase) return null;
  const rd = (fl: string) => { const s2 = readFileSync(join(ofCase, ofTime, fl), 'utf8'), rest = s2.slice(s2.indexOf('internalField')); const mm = /^internalField\s+nonuniform\s+List<(scalar|vector)>\s*(\d+)\s*\(/.exec(rest)!;
    const n = +mm[2], body = rest.slice(mm[0].length), o: number[][] = [];
    if (mm[1] === 'scalar') { const t = body.split(/\s+/, n + 1).filter(Boolean); for (let k = 0; k < n; k++) o.push([+t[k]]); } else { const re = /\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s*\)/g; let g; while (o.length < n && (g = re.exec(body))) o.push([+g[1], +g[2], +g[3]]); }
    return o; };
  const mf = (fl: string) => (existsSync(join(ofCase, ofTime, fl + 'Mean')) ? rd(fl + 'Mean') : rd(fl));
  const C = rd('C'), T = mf('T'), U = mf('U'), AT = rd('alphat'), P = mf('p_rgh');
  const ax = [0, 1, 2].map((d) => [...new Set(C.map((c) => +c[d].toFixed(4)))].sort((p, q) => p - q));
  const key = (c: number[]) => c.map((v) => Math.round(v * 1e4)).join(','), idx = new Map(C.map((c, q) => [key(c.map((v) => +v.toFixed(4))), q]));
  const spacing = (d: number, v: number) => { const a2 = ax[d], q = a2.findIndex((w) => Math.abs(w - v) < 1e-3); const lo = q > 0 ? a2[q - 1] : null, hi = q < a2.length - 1 ? a2[q + 1] : null; return lo != null && hi != null ? Math.min(v - lo, hi - v) : lo != null ? v - lo : hi! - v; };
  const faces: Record<string, G> = {}; const lo = [X0, Y0, Z0], hi = [X1, Y1, Z1];
  const plane = (name: string, d: number, p: number, outward: number) => {
    const a2 = ax[d]; if (!a2.some((v) => v < p) || !a2.some((v) => v > p)) return; const L = Math.max(...a2.filter((v) => v < p)), R = Math.min(...a2.filter((v) => v > p));
    for (const c of C) { if (Math.abs(c[d] - L) > 1e-3) continue; let ok = true; for (const e of [0, 1, 2]) if (e !== d && !(c[e] > lo[e] && c[e] < hi[e])) ok = false; if (!ok) continue;
      const cr = c.slice(); cr[d] = R; const qL = idx.get(key(c.map((v) => +v.toFixed(4)))), qR = idx.get(key(cr.map((v) => +v.toFixed(4)))); if (qL == null || qR == null) continue;
      const o = [0, 1, 2].filter((e) => e !== d), area = spacing(o[0], c[o[0]]) * spacing(o[1], c[o[1]]);
      const [qin, qout] = outward > 0 ? [qL, qR] : [qR, qL]; const g = (faces[name] ??= { qIn: 0, qOut: 0, hIn: 0, hOut: 0, hDiff: 0 });
      const vOut = outward * 0.5 * (U[qL][d] + U[qR][d]) * area;
      if (vOut < 0) { g.qIn -= vOut; g.hIn -= vOut * (T[qout][0] - K0 - tSup); } else { g.qOut += vOut; g.hOut += vOut * (T[qin][0] - K0 - tSup); }
      g.hDiff += (0.5 * (AT[qL][0] + AT[qR][0]) + 1.81e-5 / 0.71) * (T[qout][0] - T[qin][0]) / (R - L) * area / rho; } };
  plane('x-lo', 0, X0, -1); plane('x-hi', 0, X1, 1); plane('y-lo', 1, Y0, -1); plane('y-hi', 1, Y1, 1); plane('z-lo', 2, Z0, -1); plane('z-hi', 2, Z1, 1);
  let pS = 0, n = 0; C.forEach((c, q) => { if (c[0] > X0 && c[0] < X1 && c[1] > Y0 && c[1] < Y1 && c[2] > Z0 && c[2] < Z1) { pS += P[q][0] - 1e5; n++; } });
  return { faces: fmt(faces), mass: tot(faces), pMean: +(pS / n).toFixed(3) };
}
console.log(JSON.stringify({ box: [X0, X1, Y0, Y1, Z0, Z1], browser: browser(), openfoam: openfoam() }));
