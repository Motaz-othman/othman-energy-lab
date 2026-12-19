// V1 closure: fan wall supply representation and distribution, browser and OpenFOAM on the same grid.
// Uses existing results only (browser.json and an OpenFOAM time directory). Usage (repository root):
//   GRID=quick|standard node fwu.mjs <runDir> <openfoamTime> [out.json]
// Outputs: per-unit discharge (area, velocity, momentum flux) in both models; supply jet flow by y band at
// distances from the fan wall; cold-aisle temperatures in the front, middle and rear thirds; and the Chen
// eddy viscosity of the browser field as coded (|V| built from u, v and the z coordinate, ffd/src/
// chen_zero_equ_model.c line 36) and with the vertical velocity, against the OpenFOAM eddy viscosity.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../../src/lib/airflowsim/ffdmodel';

const [dir, tDir, out = join(dir, 'fwu.json')] = process.argv.slice(2);
const m = buildModel({ ...DEFAULT_INPUT } as HallInput, (process.env.GRID ?? 'quick') as 'quick' | 'standard');
const B = JSON.parse(readFileSync(join(dir, 'browser.json'), 'utf8'));
const K0 = 273.15;
function readField(file: string): number[][] {
  const s = readFileSync(file, 'utf8'), rest = s.slice(s.indexOf('internalField'));
  const mm = /^internalField\s+nonuniform\s+List<(scalar|vector)>\s*(\d+)\s*\(/.exec(rest);
  if (!mm) throw new Error(file);
  const n = +mm[2], body = rest.slice(mm[0].length), o: number[][] = [];
  if (mm[1] === 'scalar') { const t = body.split(/\s+/, n + 1).filter(Boolean); for (let k = 0; k < n; k++) o.push([+t[k]]); }
  else { const re = /\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s*\)/g; let g; while (o.length < n && (g = re.exec(body))) o.push([+g[1], +g[2], +g[3]]); }
  return o;
}
const cd = join(dir, 'case', tDir);
const mf = (f: string) => (existsSync(join(cd, f + 'Mean')) ? readField(join(cd, f + 'Mean')) : readField(join(cd, f)));
const C = readField(join(cd, 'C')), Tf = mf('T'), Uf = mf('U'), NUT = readField(join(cd, 'nut'));
const [nx, ny, nz] = B.dims, IX = (i: number, j: number, k: number) => i + (nx + 2) * (j + (ny + 2) * k);
const xs = Array.from({ length: nx }, (_, i) => B.x[IX(i + 1, 1, 1)]), ys = Array.from({ length: ny }, (_, j) => B.y[IX(1, j + 1, 1)]), zs = Array.from({ length: nz }, (_, k) => B.z[IX(1, 1, k + 1)]);
const near = (a: number[], v: number) => { let b = 0; for (let q = 1; q < a.length; q++) if (Math.abs(a[q] - v) < Math.abs(a[b] - v)) b = q; return b; };
const N = B.T.length, cnt = new Float64Array(N), oT = new Float64Array(N), oU = new Float64Array(N), oV = new Float64Array(N), oW = new Float64Array(N), oNut = new Float64Array(N);
C.forEach((c, q) => { const b = IX(near(xs, c[0]) + 1, near(ys, c[1]) + 1, near(zs, c[2]) + 1); cnt[b]++; oT[b] += Tf[q][0] - K0; oU[b] += Uf[q][0]; oV[b] += Uf[q][1]; oW[b] += Uf[q][2]; oNut[b] += NUT[q][0]; });
for (let b = 0; b < N; b++) for (const a of [oT, oU, oV, oW, oNut]) a[b] = cnt[b] > 0 ? a[b] / cnt[b] : NaN;
const fluid = (c: number) => Number.isFinite(oT[c]);
const bc = (i: number, j: number, k: number) => [0.5 * (B.U[IX(i, j, k)] + B.U[IX(i - 1, j, k)]), 0.5 * (B.V[IX(i, j, k)] + B.V[IX(i, j - 1, k)]), 0.5 * (B.W[IX(i, j, k)] + B.W[IX(i, j, k - 1)])];
const gx = (i: number) => (i <= 0 ? 0 : i >= nx ? m.Lx : 0.5 * (xs[i - 1] + xs[i])), gy = (j: number) => (j <= 0 ? 0 : j >= ny ? m.Ly : 0.5 * (ys[j - 1] + ys[j])), gz = (k: number) => (k <= 0 ? 0 : k >= nz ? m.Lz : 0.5 * (zs[k - 1] + zs[k]));
const dy = (j: number) => gy(j) - gy(j - 1), dz = (k: number) => gz(k) - gz(k - 1);
const r3 = (v: number) => +v.toFixed(3);

/* 1. discharge of each running unit: the browser's inlet faces (x = 0) against the exported patch */
const rho = m.flow.rho;
const units = m.units.map((u) => {
  let qB = 0, aB = 0;
  for (let j = 1; j <= ny; j++) for (let k = 1; k <= nz; k++) if (ys[j - 1] > u.box.y0 && ys[j - 1] < u.box.y1 && zs[k - 1] > u.box.z0 && zs[k - 1] < u.box.z1) { aB += dy(j) * dz(k); qB += B.U[IX(0, j, k)] * dy(j) * dz(k); }
  const aO = (u.box.y1 - u.box.y0) * (u.box.z1 - u.box.z0);   // exported patch = the same box (flowRateInletVelocity: uniform normal velocity)
  const vB = aB > 0 ? qB / aB : 0, vO = u.running ? u.q / aO : 0;
  return { name: u.name, running: u.running, box: { y0: r3(u.box.y0), y1: r3(u.box.y1), z0: r3(u.box.z0), z1: r3(u.box.z1) },
    browser: { area: r3(aB), q: r3(qB), v: r3(vB), momentum_N: r3(rho * qB * vB), boundary: u.running ? 'inlet, uniform u normal to the wall, T fixed' : 'wall (closed)' },
    openfoam: { area: r3(aO), q: r3(u.running ? u.q : 0), v: r3(vO), momentum_N: r3(rho * (u.running ? u.q : 0) * vO), boundary: u.running ? 'flowRateInletVelocity (uniform), T fixed, k 5 % intensity, epsilon mixing length 0.1 m' : 'wall (part of walls patch)' } };
});

/* 2. supply jet: x-flow through planes at distances from the fan wall, by y band, and the lateral spread */
const run = m.units.filter((u) => u.running), spanY0 = Math.min(...run.map((u) => u.box.y0)), spanY1 = Math.max(...run.map((u) => u.box.y1));
const bands: Array<[string, number, number]> = [['y < span (beside FWU-1)', 0, spanY0], ['in front of running units', spanY0, spanY1], ['beyond span, first 2 m', spanY1, spanY1 + 2], ['beyond span, further', spanY1 + 2, m.Ly]];
const jet = [0.6, 1.2, 1.8, 2.4].map((x) => {
  const i = near(xs, x) + 1, row: Record<string, unknown> = { x: r3(xs[i - 1]) };
  const prof: Array<{ y: number; b: number; o: number }> = [];
  for (let j = 1; j <= ny; j++) { let qb = 0, qo = 0; for (let k = 1; k <= nz; k++) { const c = IX(i, j, k); if (!fluid(c)) continue; const a = dy(j) * dz(k); qb += bc(i, j, k)[0] * a; qo += oU[c] * a; } prof.push({ y: ys[j - 1], b: qb, o: qo }); }
  for (const [name, y0, y1] of bands) { const sel = prof.filter((p) => p.y > y0 && p.y < y1); row[name] = { browser: r3(sel.reduce((s, p) => s + p.b, 0)), openfoam: r3(sel.reduce((s, p) => s + p.o, 0)) }; }
  // lateral spread of the forward flow: centroid and standard deviation in y of the positive x-flow
  for (const key of ['b', 'o'] as const) { const pos = prof.map((p) => ({ y: p.y, q: Math.max(0, p[key]) })), Q = pos.reduce((s, p) => s + p.q, 0), yc = pos.reduce((s, p) => s + p.q * p.y, 0) / Q;
    row[key === 'b' ? 'spreadBrowser' : 'spreadOpenFOAM'] = { forward: r3(Q), yCentroid: r3(yc), ySigma: r3(Math.sqrt(pos.reduce((s, p) => s + p.q * (p.y - yc) ** 2, 0) / Q)) }; }
  row.profile = prof.map((p) => [r3(p.y), r3(p.b), r3(p.o)]);
  return row;
});

/* 3. cold-aisle air at rack height in the front (fan-wall), middle and rear thirds, both models */
const rowsX = { x0: Math.min(...m.racks.map((r) => r.box.x0)), x1: Math.max(...m.racks.map((r) => r.box.x1)) };
const fm = [...new Set(m.racks.filter((r) => r.facing === '-y').map((r) => r.box.y0))], fp = [...new Set(m.racks.filter((r) => r.facing === '+y').map((r) => r.box.y1))];
const spans: Array<[number, number]> = [];
for (const f of fm) spans.push([Math.max(0, ...fp.filter((v) => v <= f)), f]);
for (const f of fp) spans.push([f, Math.min(m.Ly, ...fm.filter((v) => v >= f))]);
const rackTop = Math.max(...m.racks.map((r) => r.box.z1)), third = (rowsX.x1 - rowsX.x0) / 3;
const aisles = [...new Map(spans.map((s) => [s.join('-'), s])).values()].sort((a, b) => a[0] - b[0]).map(([y0, y1]) => {
  const res: Record<string, unknown> = { aisle: `y ${y0.toFixed(2)}-${y1.toFixed(2)}` };
  ['front', 'middle', 'rear'].forEach((name, t) => {
    let sb = 0, so = 0, n = 0, ub = 0, uo = 0;
    for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) {
      const c = IX(i, j, k); if (!fluid(c) || zs[k - 1] > rackTop || ys[j - 1] < y0 || ys[j - 1] > y1 || xs[i - 1] < rowsX.x0 + t * third || xs[i - 1] > rowsX.x0 + (t + 1) * third) continue;
      sb += B.T[c]; so += oT[c]; ub += bc(i, j, k)[0]; uo += oU[c]; n++;
    }
    res[name] = { Tbrowser: +(sb / n).toFixed(2), Topenfoam: +(so / n).toFixed(2), uBrowser: r3(ub / n), uOpenFOAM: r3(uo / n) };
  });
  return res;
});

/* 4. eddy viscosity: Chen as coded (z coordinate in |V|) and with w, from the browser field; OpenFOAM nut */
const chenA = 0.03874;
const regions: Record<string, (i: number, j: number, k: number) => boolean> = {
  'fan-wall zone (x < rows)': (i) => xs[i - 1] < rowsX.x0,
  'cold aisles, rack height': (i, j, k) => xs[i - 1] > rowsX.x0 && xs[i - 1] < rowsX.x1 && zs[k - 1] < rackTop && spans.some(([a, b]) => ys[j - 1] > a && ys[j - 1] < b),
  'whole hall': () => true,
};
const nuT = Object.fromEntries(Object.entries(regions).map(([name, sel]) => {
  let coded = 0, intended = 0, of = 0, n = 0;
  for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) {
    const c = IX(i, j, k); if (!fluid(c) || !sel(i, j, k)) continue;
    const x = B.x[c], y = B.y[c], z = B.z[c];
    const l = Math.min(x, m.Lx - x, y, m.Ly - y, z, m.Lz - z);   // distance to the nearest room wall (racks ignored, as coded)
    const u = B.U[c], v = B.V[c], w = B.W[c];
    coded += chenA * l * Math.sqrt(u * u + v * v + z * z); intended += chenA * l * Math.sqrt(u * u + v * v + w * w); of += oNut[c]; n++;
  }
  return [name, { browserAsCoded: +(coded / n).toFixed(4), browserWithW: +(intended / n).toFixed(4), ratio: +(coded / intended).toFixed(2), openfoam: +(of / n).toFixed(4), cells: n }];
}));

const res = { grid: { nx, ny, nz }, runningSpanY: [r3(spanY0), r3(spanY1)], units, jet, aisles, nuT };
writeFileSync(out, JSON.stringify(res));
const { jet: j0, ...short } = res;
console.log(JSON.stringify({ ...short, jet: j0.map(({ profile: _p, ...r }) => r) }, null, 1));
