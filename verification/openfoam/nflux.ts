// Native face-flux balances of an OpenFOAM V1 run with the nativeFluxes function object (variant "fluxes"):
// the solver's own mass flux phi, the convective and diffusive energy fluxes of its energy equation (phiHc, phiHd)
// and the passive exhaust tracers s (energy-equation diffusivity) and sA (no turbulent diffusivity in the porous
// zones), with their convective / diffusive fluxes. No interpolation: every control surface is a set of mesh faces.
//   GRID=quick node nflux.mjs <caseDir> <time> [out.json]
// Reports, for the instantaneous fields and (if written) the time-averaged ones:
//   domain   mass, energy and tracer balance over all boundary patches (closure errors)
//   racks    per rack inlet: flow-weighted temperature and exhaust-tracer fractions s, sA (actual exhaust re-entry)
//   zones    per porous containment zone, on its mid-plane: hot->cold and cold->hot mass flux (direct leakage),
//            advected and diffused heat, advected and diffused tracer
//   row4     row 4's cold aisle at rack height (the cv4.ts control volume) face by face, with balance errors
// Heat is relative to the supply temperature (h - h_sup), kW; volumes use rho0 of the Boussinesq model.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel, DEFAULT_INPUT, type HallInput } from '../../src/lib/airflowsim/ffdmodel';

const [caseDir, time, outArg] = process.argv.slice(2);
const grid = (process.env.GRID ?? 'quick') as 'quick' | 'standard' | 'fine';
const m = buildModel({ ...DEFAULT_INPUT } as HallInput, grid);
const K0 = 273.15, tSup = m.input.tSup;
// thermophysical constants of the export (Cp 1006, rho0 1.198844) unless the case directory has the file
const tpf = join(caseDir, 'constant', 'thermophysicalProperties'), thermo = existsSync(tpf) ? readFileSync(tpf, 'utf8') : 'Cp 1006; rho0 1.198844;';
const Cp = +/Cp\s+([\d.eE+-]+)/.exec(thermo)![1], rho0 = +/rho0\s+([\d.eE+-]+)/.exec(thermo)![1], Tstd = 298.15;
const hSup = Cp * (tSup + K0 - Tstd);

/* ---- OpenFOAM ASCII readers ---- */
const body = (s: string, from: number) => { const o = s.indexOf('(', from); let d = 0; for (let q = o; q < s.length; q++) { if (s[q] === '(') d++; else if (s[q] === ')' && --d === 0) return [o + 1, q] as const; } throw new Error('unbalanced'); };
const listAfter = (s: string, re: RegExp) => { const mm = re.exec(s); if (!mm) throw new Error('no list ' + re); const n = +mm[1]; const [a, b] = body(s, mm.index + mm[0].length - 1); return { n, txt: s.slice(a, b) }; };
const nums = (t: string) => t.replace(/[()]/g, ' ').trim().split(/\s+/).filter(Boolean).map(Number);
const stripHeader = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/FoamFile\s*\{[\s\S]*?\}/, '').replace(/\/\/.*$/gm, '');
const mesh = (f: string) => stripHeader(readFileSync(join(caseDir, 'constant', 'polyMesh', f), 'utf8'));
const labelList = (f: string) => { const s = mesh(f); const { txt } = listAfter(s, /(\d+)\s*\(/); return Int32Array.from(nums(txt)); };
const pts = (() => { const v = nums(listAfter(mesh('points'), /(\d+)\s*\(/).txt); return Float64Array.from(v); })();
const faces: number[][] = (() => { const { txt } = listAfter(mesh('faces'), /(\d+)\s*\(/); const o: number[][] = []; const re = /\d+\(([^)]*)\)/g; let g; while ((g = re.exec(txt))) o.push(g[1].trim().split(/\s+/).map(Number)); return o; })();
const owner = labelList('owner'), neigh = labelList('neighbour'), nInt = neigh.length, nCells = owner.reduce((a, b) => (b > a ? b : a), 0) + 1;
const patches = (() => { const s = mesh('boundary'); const o: { name: string; start: number; n: number }[] = []; const re = /([A-Za-z0-9_]+)\s*\{([^}]*)\}/g; let g;
  while ((g = re.exec(s))) { const nf = /nFaces\s+(\d+)/.exec(g[2]), sf = /startFace\s+(\d+)/.exec(g[2]); if (nf && sf) o.push({ name: g[1], start: +sf[1], n: +nf[1] }); } return o; })();
const zonesCells = (() => { const s = mesh('cellZones'); const o: Record<string, Int32Array> = {}; const re = /([A-Za-z0-9_]+)\s*\{\s*type\s+cellZone;\s*cellLabels\s+List<label>\s+(\d+)/g; let g;
  while ((g = re.exec(s))) { const [a, b] = body(s, g.index + g[0].length); o[g[1]] = Int32Array.from(nums(s.slice(a, b))); } return o; })();
const fc = (f: number) => { const p = faces[f]; const c = [0, 0, 0]; for (const q of p) for (let d = 0; d < 3; d++) c[d] += pts[3 * q + d] / p.length; return c; };
// fields: internal values plus, for surface fields, boundary values in face order
const tdir = join(caseDir, time);
const readVol = (f: string, comps = 1): Float64Array => { const s = readFileSync(join(tdir, f), 'utf8'); const i = s.indexOf('internalField'); const u = /^internalField\s+uniform\s+([^;]+);/.exec(s.slice(i));
  if (u) return new Float64Array(nCells * comps).fill(+u[1].replace(/[()]/g, '').trim().split(/\s+/)[0]);
  const { txt } = listAfter(s.slice(i), /List<\w+>\s*(\d+)\s*\(/); return Float64Array.from(nums(txt)); };
const readSurf = (f: string): Float64Array => { const s = readFileSync(join(tdir, f), 'utf8'); const out = new Float64Array(faces.length); const i = s.indexOf('internalField');
  const { txt } = listAfter(s.slice(i), /List<scalar>\s*(\d+)\s*\(/); out.set(nums(txt), 0);
  const bf = s.indexOf('boundaryField');
  for (const p of patches) { const re = new RegExp(`\\n\\s*${p.name}\\s*\\{`); const mm = re.exec(s.slice(bf)); if (!mm) continue; const st = bf + mm.index + mm[0].length; const blk = s.slice(st, s.indexOf('}', st) + 1);
    const uni = /value\s+uniform\s+([-\d.eE+]+);/.exec(blk); if (uni) { out.fill(+uni[1], p.start, p.start + p.n); continue; }
    const nm = /value\s+nonuniform\s+List<scalar>\s*(\d+)\s*\(/.exec(s.slice(st)); if (nm && p.n > 0) { const [a, b] = body(s, st + nm.index + nm[0].length - 1); out.set(nums(s.slice(a, b)), p.start); } }
  return out; };
const C = readVol('C', 3), cc = (c: number, d: number) => C[3 * c + d];
const patchOf = new Map<number, string>(); for (const p of patches) for (let f = p.start; f < p.start + p.n; f++) patchOf.set(f, p.name);
const group = (n: string) => n.replace(/_R\d+_\d+$|_\d+$/, '');

/* ---- control volumes ---- */
const rows = m.racks, rackTop = Math.max(...rows.map((r) => r.box.z1));
const x0 = Math.min(...rows.map((r) => r.box.x0)), x1 = Math.max(...rows.map((r) => r.box.x1));
const yFront = Math.max(...rows.filter((r) => r.facing === '+y').map((r) => r.box.y1));
const box = { x0, x1, y0: yFront, y1: m.Ly, z0: 0, z1: rackTop };
const inBox = (c: number) => cc(c, 0) > box.x0 && cc(c, 0) < box.x1 && cc(c, 1) > box.y0 && cc(c, 1) < box.y1 && cc(c, 2) > box.z0 && cc(c, 2) < box.z1;
const planeName = (f: number) => { const p = fc(f); const ds: [string, number][] = [['fanWallEnd', Math.abs(p[0] - box.x0)], ['farEnd', Math.abs(p[0] - box.x1)], ['rowFront', Math.abs(p[1] - box.y0)], ['wall', Math.abs(p[1] - box.y1)], ['floor', Math.abs(p[2] - box.z0)], ['top', Math.abs(p[2] - box.z1)]]; return ds.sort((a, b) => a[1] - b[1])[0][0]; };
const fvo = readFileSync(join(caseDir, 'constant', 'fvOptions'), 'utf8');
const zoneDir = Object.fromEntries([...fvo.matchAll(/cellZone\s+(\w+);[\s\S]*?f\s+\(([^)]*)\)/g)].map((g) => [g[1], g[2].trim().split(/\s+/).map(Number).findIndex((v) => v !== 0)]));

type Acc = { mIn: number; mOut: number; hIn: number; hOut: number; hDiff: number; sIn: number; sOut: number; sDiff: number; aIn: number; aOut: number; aDiff: number };
const acc = (): Acc => ({ mIn: 0, mOut: 0, hIn: 0, hOut: 0, hDiff: 0, sIn: 0, sOut: 0, sDiff: 0, aIn: 0, aOut: 0, aDiff: 0 });
function analyse(sfx: '' | 'Mean') {
  const f = (n: string) => readSurf(n + sfx);
  const phi = f('phi'), Hc = f('phiHc'), Hd = f('phiHd'), Sc = f('phisc'), Sd = f('phisd'), Ac = f('phisAc'), Ad = f('phisAd'), T = readVol(sfx ? 'TMean' : 'T'), S = readVol(sfx ? 'sMean' : 's');
  // add outward flux `sg`*face into an accumulator (sg = +1 if the face normal points out of the region)
  const add = (a: Acc, fi: number, sg: number) => { const q = sg * phi[fi], h = sg * (Hc[fi] - phi[fi] * hSup), s = sg * Sc[fi], s2 = sg * Ac[fi];
    if (q >= 0) { a.mOut += q; a.hOut += h; a.sOut += s; a.aOut += s2; } else { a.mIn -= q; a.hIn -= h; a.sIn -= s; a.aIn -= s2; }
    a.hDiff -= sg * Hd[fi]; a.sDiff -= sg * Sd[fi]; a.aDiff -= sg * Ad[fi]; };   // diffusive: positive = into the region
  const fmt = (a: Acc) => ({ in_m3s: +(a.mIn / rho0).toFixed(3), out_m3s: +(a.mOut / rho0).toFixed(3), net_in_m3s: +((a.mIn - a.mOut) / rho0).toFixed(3),
    Tin: a.mIn > 1e-9 ? +(tSup + a.hIn / a.mIn / Cp).toFixed(2) : null, Tout: a.mOut > 1e-9 ? +(tSup + a.hOut / a.mOut / Cp).toFixed(2) : null,
    advHeatIn_kW: +((a.hIn - a.hOut) / 1000).toFixed(3), diffHeatIn_kW: +(a.hDiff / 1000).toFixed(3),
    sIn: a.mIn > 1e-9 ? +(a.sIn / a.mIn).toFixed(4) : null, sOut: a.mOut > 1e-9 ? +(a.sOut / a.mOut).toFixed(4) : null, sDiffIn_kgs: +a.sDiff.toFixed(4), sAdvNetIn_kgs: +(a.sIn - a.sOut).toFixed(4),
    sAIn: a.mIn > 1e-9 ? +(a.aIn / a.mIn).toFixed(4) : null, sADiffIn_kgs: +a.aDiff.toFixed(4) });
  const close = (parts: Record<string, Acc>) => { const t = acc(); for (const a of Object.values(parts)) for (const k of Object.keys(t) as (keyof Acc)[]) t[k] += a[k];
    const thr = Math.max(t.mIn, t.mOut);
    return { mass_kgs: +(t.mIn - t.mOut).toExponential(3), mass_rel: +((t.mIn - t.mOut) / thr).toExponential(3),
      energy_kW: +((t.hIn - t.hOut + t.hDiff) / 1000).toFixed(4), energy_rel_to_advected: +((t.hIn - t.hOut + t.hDiff) / Math.max(Math.abs(t.hIn), Math.abs(t.hOut))).toExponential(3),
      tracer_kgs: +(t.sIn - t.sOut + t.sDiff).toExponential(3), tracer_rel: +((t.sIn - t.sOut + t.sDiff) / Math.max(t.sIn, t.sOut, 1e-12)).toExponential(3),
      tracerA_kgs: +(t.aIn - t.aOut + t.aDiff).toExponential(3) }; };

  // domain: all boundary faces, outward
  const dom: Record<string, Acc> = {}; for (const p of patches) for (let fi = p.start; fi < p.start + p.n; fi++) add((dom[group(p.name)] ??= acc()), fi, 1);
  const domain = { byGroup: Object.fromEntries(Object.entries(dom).map(([k, a]) => [k, fmt(a)])), closure: close(dom),
    rackHeat_kW: +(((dom.rack_back?.hIn ?? 0) - (dom.rack_back?.hOut ?? 0) + (dom.rack_front?.hIn ?? 0) - (dom.rack_front?.hOut ?? 0)) / 1000).toFixed(2) };

  // rack inlets (rack_front patches: flow leaves the domain into the rack)
  const racks = patches.filter((p) => p.name.startsWith('rack_front_')).map((p) => { let q = 0, h = 0, s = 0, a = 0; for (let fi = p.start; fi < p.start + p.n; fi++) { q += phi[fi]; h += Hc[fi]; s += Sc[fi]; a += Ac[fi]; }
    return { id: p.name.slice(11), q_m3s: +(q / rho0).toFixed(4), T: +(Tstd + h / q / Cp - K0).toFixed(3), s: +(s / q).toFixed(4), sA: +(a / q).toFixed(4) }; });
  const qT = racks.reduce((x, r) => x + r.q_m3s, 0);
  const rackMean = { s: +(racks.reduce((x, r) => x + r.s * r.q_m3s, 0) / qT).toFixed(4), sA: +(racks.reduce((x, r) => x + r.sA * r.q_m3s, 0) / qT).toFixed(4), T: +(racks.reduce((x, r) => x + r.T * r.q_m3s, 0) / qT).toFixed(3) };
  const worst = racks.reduce((b, r) => (r.s > b.s ? r : b));

  // porous containment zones, mid-plane faces normal to the zone's thin direction
  const inZ = new Uint8Array(nCells);
  const zones = Object.entries(zonesCells).filter(([z]) => z in zoneDir).map(([z, cells]) => {
    const d = zoneDir[z]; inZ.fill(0); for (const c of cells) inZ[c] = 1; const mid = cells.reduce((x, c) => x + cc(c, d), 0) / cells.length;
    const cand: { fi: number; pos: number; sg: number }[] = [];
    for (let fi = 0; fi < nInt; fi++) { const o = owner[fi], n = neigh[fi]; if (!inZ[o] && !inZ[n]) continue; const dd = cc(n, d) - cc(o, d); if (Math.abs(dd) < 1e-6) continue; if (inZ[o] && inZ[n]) cand.push({ fi, pos: fc(fi)[d], sg: Math.sign(dd) }); }
    let use = cand; if (!use.length) for (let fi = 0; fi < nInt; fi++) { const o = owner[fi], n = neigh[fi]; if (inZ[o] === inZ[n]) continue; const dd = cc(n, d) - cc(o, d); if (Math.abs(dd) > 1e-6) use.push({ fi, pos: fc(fi)[d], sg: Math.sign(dd) }); }
    const planes = [...new Set(use.map((u) => +u.pos.toFixed(4)))].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid)); const P = planes[0]; use = use.filter((u) => Math.abs(u.pos - P) < 1e-4);
    // hot side = the exhaust side: the higher exhaust-tracer fraction in the air just outside the slab (the cells
    // inside the slab are at nearly one temperature, so they cannot orient the plane)
    let sl = 0, nl = 0, sh = 0, nh = 0, tl = 0, th = 0;
    for (let fi = 0; fi < nInt; fi++) { const o = owner[fi], n = neigh[fi]; if (inZ[o] === inZ[n]) continue; if (Math.abs(cc(n, d) - cc(o, d)) < 1e-6) continue; const out = inZ[o] ? n : o;
      if (cc(out, d) < mid) { sl += S[out]; tl += T[out]; nl++; } else { sh += S[out]; th += T[out]; nh++; } }
    const hotLow = sl / nl > sh / nh; const a = acc();
    for (const u of use) add(a, u.fi, hotLow ? u.sg : -u.sg);
    // add() counts flow along the hot->cold direction as "out": out = hot->cold leakage, in = cold->hot
    return { zone: z, axis: 'xyz'[d], plane: P, faces: use.length, hotToCold_m3s: +(a.mOut / rho0).toFixed(4), coldToHot_m3s: +(a.mIn / rho0).toFixed(4),
      advHeatHotToCold_kW: +((a.hOut - a.hIn) / 1000).toFixed(3), diffHeatHotToCold_kW: +(-a.hDiff / 1000).toFixed(3),
      tracerAdvHotToCold_kgs: +(a.sOut - a.sIn).toFixed(4), tracerDiffHotToCold_kgs: +(-a.sDiff).toFixed(4), tracerAAdvHotToCold_kgs: +(a.aOut - a.aIn).toFixed(4), tracerADiffHotToCold_kgs: +(-a.aDiff).toFixed(4),
      Thot: +((hotLow ? tl / nl : th / nh) - K0).toFixed(2), Tcold: +((hotLow ? th / nh : tl / nl) - K0).toFixed(2), sHot: +(hotLow ? sl / nl : sh / nh).toFixed(4), sCold: +(hotLow ? sh / nh : sl / nl).toFixed(4) };
  });
  const zsum = (k: string) => +zones.reduce((x, z) => x + (z as unknown as Record<string, number>)[k], 0).toFixed(3);
  const containment = { hotToCold_m3s: zsum('hotToCold_m3s'), coldToHot_m3s: zsum('coldToHot_m3s'), advHeat_kW: zsum('advHeatHotToCold_kW'), diffHeat_kW: zsum('diffHeatHotToCold_kW'),
    tracerAdv_kgs: zsum('tracerAdvHotToCold_kgs'), tracerDiff_kgs: zsum('tracerDiffHotToCold_kgs') };

  // row 4 cold aisle
  const r4: Record<string, Acc> = {}; const inside = new Uint8Array(nCells); for (let c = 0; c < nCells; c++) inside[c] = inBox(c) ? 1 : 0;
  for (let fi = 0; fi < nInt; fi++) { const o = inside[owner[fi]], n = inside[neigh[fi]]; if (o === n) continue; add((r4[planeName(fi)] ??= acc()), fi, o ? 1 : -1); }
  for (const p of patches) for (let fi = p.start; fi < p.start + p.n; fi++) if (inside[owner[fi]]) add((r4[group(p.name)] ??= acc()), fi, 1);
  const row4 = { box, faces: Object.fromEntries(Object.entries(r4).map(([k, a]) => [k, fmt(a)])), closure: close(r4) };
  return { domain, rackMean, worstTracer: worst, racks, containment, zones, row4 };
}
const has = (n: string) => existsSync(join(tdir, n));
const res = { case: caseDir, time, Cp, rho0, tSup, instantaneous: analyse(''), mean: has('phiMean') && has('phiHcMean') ? analyse('Mean') : null };
const out = JSON.stringify(res, null, 1);
if (outArg) writeFileSync(outArg, out); else console.log(out);
