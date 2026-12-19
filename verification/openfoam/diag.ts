// V1 diagnosis: browser and OpenFOAM fields on the same grid. Flow through every containment panel (both ways),
// rack-front temperature profiles, and section data for plots. Usage (repository root):
//   node diag.mjs <runDir> <openfoamTime> [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../../src/lib/airflowsim/ffdmodel';

const [dir, tDir, out = join(dir, 'diag.json')] = process.argv.slice(2);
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
const mf = (f: string) => { try { return readField(join(cd, f + 'Mean')); } catch { return readField(join(cd, f)); } };
const C = readField(join(cd, 'C')), Tf = mf('T'), Uf = mf('U'), Pf = mf('p_rgh');
const [nx, ny, nz] = B.dims, IX = (i: number, j: number, k: number) => i + (nx + 2) * (j + (ny + 2) * k);
const xs = Array.from({ length: nx }, (_, i) => B.x[IX(i + 1, 1, 1)]), ys = Array.from({ length: ny }, (_, j) => B.y[IX(1, j + 1, 1)]), zs = Array.from({ length: nz }, (_, k) => B.z[IX(1, 1, k + 1)]);
const near = (a: number[], v: number) => { let b = 0; for (let q = 1; q < a.length; q++) if (Math.abs(a[q] - v) < Math.abs(a[b] - v)) b = q; return b; };
// OpenFOAM on the browser grid (NaN = not a fluid cell in OpenFOAM)
const N = B.T.length, oT = new Float64Array(N).fill(NaN), oU = new Float64Array(N).fill(NaN), oV = new Float64Array(N).fill(NaN), oW = new Float64Array(N).fill(NaN), oP = new Float64Array(N).fill(NaN);
const pRef = Pf.reduce((s, v) => s + v[0], 0) / Pf.length;
// refined meshes: every OpenFOAM cell is assigned to the browser cell containing its centre and averaged there
// (equal-volume sub-cells, so a plain mean is the volume mean)
const cnt = new Float64Array(N);
for (const a of [oT, oU, oV, oW, oP]) a.fill(0);
C.forEach((c, q) => { const b = IX(near(xs, c[0]) + 1, near(ys, c[1]) + 1, near(zs, c[2]) + 1); cnt[b]++; oT[b] += Tf[q][0] - K0; oU[b] += Uf[q][0]; oV[b] += Uf[q][1]; oW[b] += Uf[q][2]; oP[b] += Pf[q][0] - pRef; });
for (let b = 0; b < N; b++) for (const a of [oT, oU, oV, oW, oP]) a[b] = cnt[b] > 0 ? a[b] / cnt[b] : NaN;
// browser cell-centre velocity from the staggered faces (face i stored at the lower cell)
const bc = (i: number, j: number, k: number) => [0.5 * (B.U[IX(i, j, k)] + B.U[IX(i - 1, j, k)]), 0.5 * (B.V[IX(i, j, k)] + B.V[IX(i, j - 1, k)]), 0.5 * (B.W[IX(i, j, k)] + B.W[IX(i, j, k - 1)])];
const gx = (i: number) => (i <= 0 ? 0 : i >= nx ? m.Lx : 0.5 * (xs[i - 1] + xs[i])), gy = (j: number) => (j <= 0 ? 0 : j >= ny ? m.Ly : 0.5 * (ys[j - 1] + ys[j])), gz = (k: number) => (k <= 0 ? 0 : k >= nz ? m.Lz : 0.5 * (zs[k - 1] + zs[k]));
const dx = (i: number) => gx(i) - gx(i - 1), dy = (j: number) => gy(j) - gy(j - 1), dz = (k: number) => gz(k) - gz(k - 1);
const inBox = (b: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }, i: number, j: number, k: number) => xs[i - 1] > b.x0 && xs[i - 1] < b.x1 && ys[j - 1] > b.y0 && ys[j - 1] < b.y1 && zs[k - 1] > b.z0 && zs[k - 1] < b.z1;

/* 1. flow through each containment panel, both directions, oriented hot side -> cold side */
const panels = m.leakPanels.map((p, n) => {
  let bOut = 0, bIn = 0, oOut = 0, oIn = 0, tA = 0, tB = 0, cnt = 0, area = 0, dpB = 0, dpO = 0;
  const cells: number[][] = [];
  for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) if (inBox(p.box, i, j, k)) cells.push([i, j, k]);
  // hot side: the side whose neighbour cells are warmer on average (browser field)
  for (const [i, j, k] of cells) { const lo = [i, j, k], hi = [i, j, k]; lo[p.axis]--; hi[p.axis]++; tA += B.T[IX(lo[0], lo[1], lo[2])]; tB += B.T[IX(hi[0], hi[1], hi[2])]; cnt++; }
  const sgn = tB > tA ? -1 : 1;   // positive = from the hot side to the cold side
  for (const [i, j, k] of cells) {
    const a = p.axis === 0 ? dy(j) * dz(k) : p.axis === 1 ? dx(i) * dz(k) : dx(i) * dy(j); area += a;
    const vb = sgn * bc(i, j, k)[p.axis] * a, vo = sgn * [oU, oV, oW][p.axis][IX(i, j, k)] * a;
    if (vb > 0) bOut += vb; else bIn -= vb;
    if (Number.isFinite(vo)) { if (vo > 0) oOut += vo; else oIn -= vo; }
    const lo = [i, j, k], hi = [i, j, k]; lo[p.axis]--; hi[p.axis]++;
    const h = sgn > 0 ? lo : hi, c = sgn > 0 ? hi : lo;
    dpB += (B.P[IX(h[0], h[1], h[2])] - B.P[IX(c[0], c[1], c[2])]) * m.flow.rho * a; dpO += (oP[IX(h[0], h[1], h[2])] - oP[IX(c[0], c[1], c[2])]) * a;
  }
  const kind = p.axis === 2 ? 'roof' : (p.box.z0 < 0.05 ? 'end door' : 'above rack backs');
  return { n: n + 1, kind, axis: 'xyz'[p.axis], K: +p.K.toFixed(1), cells: cells.length, area: +area.toFixed(2),
    hotSide: `${sgn > 0 ? '-' : '+'}${'xyz'[p.axis]}`, box: Object.fromEntries(Object.entries(p.box).map(([k, v]) => [k, +(+v).toFixed(2)])),
    browser: { hotToCold: +bOut.toFixed(3), coldToHot: +bIn.toFixed(3), dpHotMinusCold: +(dpB / area).toFixed(2) },
    openfoam: { hotToCold: +oOut.toFixed(3), coldToHot: +oIn.toFixed(3), dpHotMinusCold: +(dpO / area).toFixed(2) } };
});
const sum = (k: 'browser' | 'openfoam', f: 'hotToCold' | 'coldToHot') => +panels.reduce((s, p) => s + p[k][f], 0).toFixed(3);

/* 2. rack R3-10: front-face temperature by height, both models */
const rk = m.racks.find((r) => r.id === 'R3-10')!;
const prof = (T: ArrayLike<number>) => { const byK = new Map<number, number[]>(); for (const c of rk.cells) { const k = Math.floor(c / ((nx + 2) * (ny + 2))); byK.set(k, [...(byK.get(k) ?? []), T[c]]); } return [...byK.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ z: +zs[k - 1].toFixed(2), T: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2) })); };

/* 3. section data for plots: T and in-plane velocity on three horizontal planes and the vertical planes through R3-10 */
const kAt = (z: number) => near(zs, z) + 1;
const rc = rk.cells[0], ri = rc % (nx + 2), rj = Math.floor(rc / (nx + 2)) % (ny + 2);
const plane = (axis: 'z' | 'x' | 'y', idx: number) => {
  const pts: Array<[number, number, number, number, number, number, number, number]> = [];   // a, b, Tbrowser, Topenfoam, ua_b, ub_b, ua_o, ub_o
  if (axis === 'z') for (let j = 1; j <= ny; j++) for (let i = 1; i <= nx; i++) { const c = IX(i, j, idx), v = bc(i, j, idx); pts.push([xs[i - 1], ys[j - 1], Number.isFinite(oT[c]) ? B.T[c] : NaN, oT[c], v[0], v[1], oU[c], oV[c]]); }
  if (axis === 'x') for (let k = 1; k <= nz; k++) for (let j = 1; j <= ny; j++) { const c = IX(idx, j, k), v = bc(idx, j, k); pts.push([ys[j - 1], zs[k - 1], Number.isFinite(oT[c]) ? B.T[c] : NaN, oT[c], v[1], v[2], oV[c], oW[c]]); }
  if (axis === 'y') for (let k = 1; k <= nz; k++) for (let i = 1; i <= nx; i++) { const c = IX(i, idx, k), v = bc(i, idx, k); pts.push([xs[i - 1], zs[k - 1], Number.isFinite(oT[c]) ? B.T[c] : NaN, oT[c], v[0], v[2], oU[c], oW[c]]); }
  return pts.map((p) => p.map((v) => (Number.isFinite(v) ? +v.toFixed(3) : null)));
};
const planes = {
  z: [0.3, 1.1, 1.9].map((z) => ({ z: +zs[kAt(z) - 1].toFixed(2), pts: plane('z', kAt(z)) })),
  x: { x: +xs[ri - 1].toFixed(2), pts: plane('x', ri) }, y: { y: +ys[rj - 1].toFixed(2), pts: plane('y', rj) },
};
/* 4. cold-aisle budgets: air entering and leaving each cold aisle (full height, between the row ends) through
   its open faces, both models, with the temperature of the entering air. Velocity on a face = mean of the two
   cell-centre velocities; faces against walls, racks or panels (non-fluid in OpenFOAM) are skipped, so the rack
   intakes are the remainder. */
const rowsX = { x0: Math.min(...m.racks.map((r) => r.box.x0)), x1: Math.max(...m.racks.map((r) => r.box.x1)) };
const cellRange = (a: number[], lo: number, hi: number) => { const ids = a.map((v, q) => [v, q] as const).filter(([v]) => v > lo && v < hi).map(([, q]) => q + 1); return [Math.min(...ids), Math.max(...ids)]; };
const bcAt = (c: number) => { const k = Math.floor(c / ((nx + 2) * (ny + 2))), j = Math.floor(c / (nx + 2)) % (ny + 2), i = c % (nx + 2); return bc(i, j, k); };
const kRackTop = zs.filter((z) => z < Math.max(...m.racks.map((r) => r.box.z1))).length;   // layers beside the racks
const budget = (name: string, box: { x0: number; x1: number; y0: number; y1: number }) => {
  const [i0, i1] = cellRange(xs, box.x0, box.x1), [j0, j1] = cellRange(ys, box.y0, box.y1);
  const faces: Record<string, { b: number[]; o: number[] }> = {};
  const add = (key: string, inside: number, outside: number, axis: 0 | 1 | 2, sign: number, area: number) => {
    if (!Number.isFinite(oT[inside]) || !Number.isFinite(oT[outside])) return;   // wall, rack or panel face
    const arr = [oU, oV, oW][axis];
    const qb = -sign * 0.5 * (bcAt(inside)[axis] + bcAt(outside)[axis]) * area, qo = -sign * 0.5 * (arr[inside] + arr[outside]) * area;   // > 0: into the aisle
    const f = (faces[key] ??= { b: [0, 0, 0], o: [0, 0, 0] });   // [in, out, in x T]
    if (qb > 0) { f.b[0] += qb; f.b[2] += qb * B.T[outside]; } else f.b[1] -= qb;
    if (qo > 0) { f.o[0] += qo; f.o[2] += qo * oT[outside]; } else f.o[1] -= qo;
  };
  for (let k = 1; k <= nz; k++) for (let j = j0; j <= j1; j++) { const a = dy(j) * dz(k), lvl = k <= kRackTop ? ' (rack height)' : ' (above racks)';
    if (i0 > 1) add('fan-wall end' + lvl, IX(i0, j, k), IX(i0 - 1, j, k), 0, -1, a); if (i1 < nx) add('far end' + lvl, IX(i1, j, k), IX(i1 + 1, j, k), 0, 1, a); }
  for (let k = kRackTop + 1; k <= nz; k++) for (let i = i0; i <= i1; i++) { const a = dx(i) * dz(k);
    if (j0 > 1) add('sides above racks', IX(i, j0, k), IX(i, j0 - 1, k), 1, -1, a); if (j1 < ny) add('sides above racks', IX(i, j1, k), IX(i, j1 + 1, k), 1, 1, a); }
  const out: Record<string, unknown> = {};
  for (const [key, f] of Object.entries(faces)) out[key] = { browser: { in: +f.b[0].toFixed(3), out: +f.b[1].toFixed(3), Tin: f.b[0] > 0 ? +(f.b[2] / f.b[0]).toFixed(2) : null }, openfoam: { in: +f.o[0].toFixed(3), out: +f.o[1].toFixed(3), Tin: f.o[0] > 0 ? +(f.o[2] / f.o[0]).toFixed(2) : null } };
  return { name, box: { ...box, y0: +box.y0.toFixed(2), y1: +box.y1.toFixed(2) }, faces: out };
};
// cold aisles: in front of each row, up to the facing row or the wall
const fm = [...new Set(m.racks.filter((r) => r.facing === '-y').map((r) => r.box.y0))], fp = [...new Set(m.racks.filter((r) => r.facing === '+y').map((r) => r.box.y1))];
const spans = new Map<string, [number, number]>();
for (const f of fm) { const lo = Math.max(0, ...fp.filter((v) => v <= f)); spans.set(`${lo}-${f}`, [lo, f]); }
for (const f of fp) { const hi = Math.min(m.Ly, ...fm.filter((v) => v >= f)); spans.set(`${f}-${hi}`, [f, hi]); }
const aisles = [...spans.values()].sort((a, b) => a[0] - b[0]).map(([y0, y1]) => budget(`cold aisle y ${y0.toFixed(2)}-${y1.toFixed(2)}`, { x0: rowsX.x0, x1: rowsX.x1, y0, y1 }));

const res = { rack: 'R3-10', rackBox: rk.box, facing: rk.facing, panelTotals: { browser: { hotToCold: sum('browser', 'hotToCold'), coldToHot: sum('browser', 'coldToHot') }, openfoam: { hotToCold: sum('openfoam', 'hotToCold'), coldToHot: sum('openfoam', 'coldToHot') } },
  supply: +m.flow.qSup.toFixed(2), rackFlow: +m.racks.reduce((s, r) => s + r.q, 0).toFixed(2), panels, profileR310: { browser: prof(B.T), openfoam: prof(oT) }, aisles, grid: { nx, ny, nz, Lx: m.Lx, Ly: m.Ly, Lz: m.Lz }, planes };
writeFileSync(out, JSON.stringify(res));
const { planes: _p, ...short } = res; void _p;
console.log(JSON.stringify(short, null, 1));
