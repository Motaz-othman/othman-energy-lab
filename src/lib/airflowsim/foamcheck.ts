// Export consistency check: reads the generated OpenFOAM case files back (as text, independently of how they were
// written) and compares them with the browser model: each rack's airflow and heat load at its own location, the total
// IT load, the equipment heat sources, the inlet and exhaust faces of each rack and equipment block (intended opposing
// faces, inlet on the side the block draws from), and each running fan wall unit's airflow and position. A materially
// inconsistent export is rejected (openFoamCase throws), so a case that does not represent the browser model is never
// written or run. Added 2026-12-20 after the export wrote the first rack's airflow on every rack.
import type { Box, FfdModel } from './ffdmodel';
import { CP_AIR } from './metrics';

export interface FoamExportCheck {
  ok: boolean;
  errors: string[];
  summary: {
    racks: number; itKW: number; rackFlow_m3s: number; equip: number; equipKW: number; heatKW: number;
    units: Array<{ patch: string; q_m3s: number; y0: number; y1: number; z0: number; z1: number }>; supply_m3s: number;
    racksByLoad: Record<string, string[]>;
  };
}

/** Relative tolerance for flows and loads (the files carry 6 decimals). */
const TOL = 1e-3;
const near = (a: number, b: number, abs = 1e-6) => Math.abs(a - b) <= Math.max(abs, TOL * Math.max(Math.abs(a), Math.abs(b)));

/** Patch entries of a boundaryField: name -> body text. */
function entries(file: string): Map<string, string> {
  const out = new Map<string, string>();
  const i = file.indexOf('boundaryField');
  const re = /^ {4}("?[^\s{}]+"?)\s*\n {4}\{\n([\s\S]*?)\n {4}\}/gm;
  re.lastIndex = i;
  let g: RegExpExecArray | null;
  while ((g = re.exec(file))) out.set(g[1], g[2]);
  return out;
}
const num = (s: string | undefined, re: RegExp) => { const g = s ? re.exec(s) : null; return g ? +g[1] : NaN; };
const parseBox = (a: string, b: string): Box => { const p = a.trim().split(/\s+/).map(Number), q = b.trim().split(/\s+/).map(Number); return { x0: p[0], y0: p[1], z0: p[2], x1: q[0], y1: q[1], z1: q[2] }; };
const inside = (c: [number, number, number], b: Box, e = 2e-3) => c[0] >= b.x0 - e && c[0] <= b.x1 + e && c[1] >= b.y0 - e && c[1] <= b.y1 + e && c[2] >= b.z0 - e && c[2] <= b.z1 + e;
const centre = (b: Box): [number, number, number] => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2];
const sid = (id: string) => id.replace(/[^A-Za-z0-9]/g, '_');
type Side = '-x' | '+x' | '-y' | '+y';
const OPP: Record<Side, Side> = { '-x': '+x', '+x': '-x', '-y': '+y', '+y': '-y' };
/** Where a patch lies on its block: the side face it covers (thin across that axis, spanning the full face), or null. */
function faceOf(p: Box, b: Box, e = 3e-3): Side | null {
  for (const ax of ['x', 'y'] as const) {
    const o = ax === 'x' ? 'y' : 'x';
    const thin = p[`${ax}1`] - p[`${ax}0`] <= 2 * e, c = (p[`${ax}0`] + p[`${ax}1`]) / 2;
    const spans = Math.abs(p[`${o}0`] - b[`${o}0`]) <= e && Math.abs(p[`${o}1`] - b[`${o}1`]) <= e && Math.abs(p.z0 - b.z0) <= e && Math.abs(p.z1 - b.z1) <= e;
    if (!thin || !spans) continue;
    if (Math.abs(c - b[`${ax}0`]) <= e) return `-${ax}` as Side;
    if (Math.abs(c - b[`${ax}1`]) <= e) return `+${ax}` as Side;
  }
  return null;
}

export function checkFoamExport(m: FfdModel, files: Record<string, string>): FoamExportCheck {
  const errors: string[] = [];
  const U = entries(files['0.orig/U'] ?? ''), T = entries(files['0.orig/T'] ?? '');
  const thermo = files['constant/thermophysicalProperties'] ?? '';
  const cp = num(thermo, /Cp\s+([\d.eE+-]+)/), rho0 = num(thermo, /rho0\s+([\d.eE+-]+)/);
  if (!near(cp, CP_AIR)) errors.push(`Cp in thermophysicalProperties (${cp}) differs from the browser model (${CP_AIR}).`);
  const rho = m.flow.rho;
  if (!near(rho0, rho)) errors.push(`rho0 in thermophysicalProperties (${rho0}) differs from the browser model density (${rho}).`);
  const boxes = new Map<string, Box>();
  for (const g of (files['system/topoSetDict.patches'] ?? '').matchAll(/name (\S+); type faceSet; action new; source boxToFace; box \(([^)]*)\) \(([^)]*)\)/g)) boxes.set(g[1], parseBox(g[2], g[3]));
  const solids = [...(files['system/topoSetDict.solids'] ?? '').matchAll(/box \(([^)]*)\) \(([^)]*)\); \} \/\/ (rack|PDU|CDU|Other) (\S+)/g)];
  for (const g of U.keys()) if (/rack|equip|fwu/.test(g) && g.startsWith('"')) errors.push(`U: group entry ${g} - rack, equipment and fan wall unit flows must be set per patch.`);

  const mdot = (name: string) => num(U.get(name), /massFlowRate constant ([\d.eE+-]+);/);
  const offset = (name: string) => num(T.get(name), /offset ([\d.eE+-]+);/);
  /** One fan-coupled block (rack or equipment): flows, heat and location. Returns the exported heat, kW, and volume flow. */
  const block = (label: string, front: string, back: string, q: number, dT: number, kW: number, box: Box, facing: Side) => {
    const mf = mdot(front), mb = mdot(back), off = offset(back);
    if (!Number.isFinite(mf) || !Number.isFinite(mb)) { errors.push(`${label}: no mass flow on ${front} / ${back}.`); return { kW: 0, q: 0 }; }
    if (!near(mf, mb)) errors.push(`${label}: front and back mass flows differ (${mf} / ${mb} kg/s).`);
    if (!near(mf, rho * q)) errors.push(`${label}: exported airflow ${(mf / rho).toFixed(4)} m³/s, browser ${q.toFixed(4)} m³/s.`);
    if (!Number.isFinite(off)) errors.push(`${label}: no temperature rise on ${back}.`);
    else if (!near(off, dT)) errors.push(`${label}: exported temperature rise ${off} K, browser ${dT} K.`);
    const kWx = (mf * cp * (Number.isFinite(off) ? off : 0)) / 1000;
    if (!near(kWx, kW, 1e-3)) errors.push(`${label}: exported heat load ${kWx.toFixed(2)} kW, browser ${kW.toFixed(2)} kW.`);
    for (const p of [front, back]) { const b = boxes.get(p); if (!b) errors.push(`${label}: patch ${p} has no face set.`); else if (!inside(centre(b), box)) errors.push(`${label}: patch ${p} is not on its block (${centre(b).map(v => v.toFixed(2)).join(', ')}).`); }
    // inlet (front) on the face the block draws from, exhaust (back) on the opposite face, both spanning the full face
    const ff = boxes.get(front), fb = boxes.get(back);
    if (ff && fb) {
      const sf = faceOf(ff, box), sb = faceOf(fb, box);
      if (sf !== facing) errors.push(`${label}: inlet patch ${front} is on the ${sf ?? 'no single'} face, intended ${facing} (the side it draws air from).`);
      if (sb !== OPP[facing]) errors.push(`${label}: exhaust patch ${back} is on the ${sb ?? 'no single'} face, intended ${OPP[facing]} (opposite the inlet).`);
    }
    return { kW: kWx, q: mf / rho };
  };

  let itKW = 0, rackFlow = 0;
  const racksByLoad: Record<string, string[]> = {};
  for (const r of m.racks) {
    const id = sid(r.id), x = block(`Rack ${r.id}`, `rack_front_${id}`, `rack_back_${id}`, r.q, r.dT, r.airKW, r.box, r.facing);
    itKW += x.kW; rackFlow += x.q;
    (racksByLoad[`${+x.kW.toFixed(2)}`] ??= []).push(r.id);
    if (!solids.some(g => g[3] === 'rack' && g[4] === r.id && inside(centre(parseBox(g[1], g[2])), r.box, 1e-6))) errors.push(`Rack ${r.id}: not removed from the mesh at its location.`);
  }
  const nRackPatches = [...U.keys()].filter(k => k.startsWith('rack_front_')).length;
  if (nRackPatches !== m.racks.length) errors.push(`${nRackPatches} rack front patches exported for ${m.racks.length} racks.`);
  const itModel = m.racks.reduce((a, r) => a + r.airKW, 0);
  if (!near(itKW, itModel, 1e-3)) errors.push(`Total IT load exported ${itKW.toFixed(2)} kW, browser ${itModel.toFixed(2)} kW.`);

  let equipKW = 0;
  const eqs = m.equip ?? [];
  eqs.forEach((e, n) => { equipKW += block(`${e.kind} ${e.name}`, `equip_front_${n + 1}`, `equip_back_${n + 1}`, e.q, e.dT, e.kW * (e.q > 0 ? 1 : 0), e.box, (m.input.equip?.[n]?.facing ?? '-x') as Side).kW; });
  const nEq = [...U.keys()].filter(k => k.startsWith('equip_front_')).length;
  if (nEq !== eqs.length) errors.push(`${nEq} equipment patches exported for ${eqs.length} heat source(s).`);
  if (!near(itKW + equipKW, m.heatKW, 1e-3)) errors.push(`Total heat exported ${(itKW + equipKW).toFixed(2)} kW, browser ${m.heatKW.toFixed(2)} kW.`);

  const run = m.units.filter(u => u.running), units: FoamExportCheck['summary']['units'] = [];
  const nFw = [...U.keys()].filter(k => k.startsWith('fwu_')).length;
  if (nFw !== run.length) errors.push(`${nFw} fan wall unit patches exported for ${run.length} running unit(s).`);
  run.forEach((u, n) => {
    const p = `fwu_${n + 1}`, mf = mdot(p), b = boxes.get(p);
    if (!near(mf, rho * u.q)) errors.push(`${u.name}: exported airflow ${(mf / rho).toFixed(4)} m³/s, browser ${u.q.toFixed(4)} m³/s.`);
    if (!b) errors.push(`${u.name}: patch ${p} has no face set.`);
    else if (!(near(b.y0, u.box.y0, 1e-6) && near(b.y1, u.box.y1, 1e-6) && near(b.z0, u.box.z0, 1e-6) && near(b.z1, u.box.z1, 1e-6) && Math.abs((b.x0 + b.x1) / 2 - u.box.x0) < 2e-3)) errors.push(`${u.name}: patch ${p} is not at the unit's position on the fan wall.`);
    units.push({ patch: p, q_m3s: +(mf / rho).toFixed(4), y0: b?.y0 ?? NaN, y1: b?.y1 ?? NaN, z0: b?.z0 ?? NaN, z1: b?.z1 ?? NaN });
  });
  const supply = units.reduce((a, u) => a + u.q_m3s, 0);
  if (!near(supply, m.flow.qSup, 1e-3)) errors.push(`Total supply exported ${supply.toFixed(3)} m³/s, browser ${m.flow.qSup.toFixed(3)} m³/s.`);

  return { ok: errors.length === 0, errors, summary: { racks: m.racks.length, itKW: +itKW.toFixed(3), rackFlow_m3s: +rackFlow.toFixed(4), equip: eqs.length, equipKW: +equipKW.toFixed(3), heatKW: +(itKW + equipKW).toFixed(3), units, supply_m3s: +supply.toFixed(4), racksByLoad } };
}
