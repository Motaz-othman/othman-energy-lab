// Geometry and data exports for full CFD: STL of the hall, CSV of inputs and boundary conditions, and the JSON
// project file that re-opens in the tool. All in the model frame (x normal to the fan wall, y along it, z up), m.
import { DEFAULT_INPUT, type Box, type FfdModel, type HallInput, type GridMode } from './ffdmodel';
import { foamPatches } from './openfoam';

const f = (v: number) => (Math.abs(v) < 5e-7 ? 0 : +v.toFixed(5));

/** Triangles of a box surface (outward normals). */
function boxFacets(b: Box): string[] {
  const p = [
    [b.x0, b.y0, b.z0], [b.x1, b.y0, b.z0], [b.x1, b.y1, b.z0], [b.x0, b.y1, b.z0],
    [b.x0, b.y0, b.z1], [b.x1, b.y0, b.z1], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1],
  ];
  const quads: Array<[number[], number, number, number, number]> = [
    [[0, 0, -1], 0, 3, 2, 1], [[0, 0, 1], 4, 5, 6, 7], [[0, -1, 0], 0, 1, 5, 4],
    [[0, 1, 0], 3, 7, 6, 2], [[-1, 0, 0], 0, 4, 7, 3], [[1, 0, 0], 1, 2, 6, 5],
  ];
  const out: string[] = [];
  const v = (k: number) => `      vertex ${p[k].map(f).join(' ')}`;
  for (const [n, a, b2, c, d] of quads) for (const [x, y, z] of [[a, b2, c], [a, c, d]])
    out.push(`  facet normal ${n.join(' ')}\n    outer loop\n${v(x)}\n${v(y)}\n${v(z)}\n    endloop\n  endfacet`);
  return out;
}
const thin = (b: Box, t = 0.02): Box => ({
  x0: b.x0, y0: b.y0, z0: b.z0,
  x1: b.x1 - b.x0 < 1e-6 ? b.x0 + t : b.x1, y1: b.y1 - b.y0 < 1e-6 ? b.y0 + t : b.y1, z1: b.z1 - b.z0 < 1e-6 ? b.z0 + t : b.z1,
});
const solid = (name: string, boxes: Box[]) => boxes.length ? `solid ${name}\n${boxes.flatMap(b => boxFacets(thin(b))).join('\n')}\nendsolid ${name}\n` : '';

/** ASCII STL, one named solid per group (room, racks, fan wall units, returns, containment, obstructions). */
export function stl(m: FfdModel): string {
  return [
    solid('room', [{ x0: 0, y0: 0, z0: 0, x1: m.Lx, y1: m.Ly, z1: m.Lz }]),
    ...m.racks.map(r => solid(`rack_${r.id.replace(/[^A-Za-z0-9]/g, '_')}`, [r.box])),
    solid('fan_wall_units_running', m.units.filter(u => u.running).map(u => u.box)),
    solid('fan_wall_units_standby', m.units.filter(u => !u.running).map(u => u.box)),
    solid('returns', m.ports.filter(p => p.kind === 'return').map(p => p.box)),
    solid('containment', m.containment),
    solid('obstructions', m.obstructions ?? []),
  ].join('');
}

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvRows = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** CSV: inputs, then every boundary condition with its box (m), airflow (m³/s) and temperature (°C). */
export function csv(m: FfdModel, rackTin?: number[]): string {
  const inp = m.input;
  const rows: unknown[][] = [['Data Hall Airflow Simulation', 'oenergylab.com'], ['Screening model – not yet validated. Verify detailed design with full CFD.'], [],
    ['Input', 'Value'], ...Object.entries(inp).map(([k, v]) => [k, v ?? '']), [],
    ['Frame', `x normal to the fan wall (fan wall at x = 0${m.sides === 2 ? ', second fan wall at x = Lx' : ''}), y along it, z up; m`], ['Grid', `${m.mode} ${m.nx} x ${m.ny} x ${m.nz}`], [],
    ['Boundary', 'Kind', 'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'Airflow m3/s', 'Temperature C', 'Note']];
  m.units.forEach(u => rows.push([u.name, u.running ? 'supply' : u.failed ? 'failed (closed)' : 'standby (closed)', ...[u.box.x0, u.box.y0, u.box.z0, u.box.x1, u.box.y1, u.box.z1].map(f), f(u.q), u.running ? inp.tSup : '', `velocity ${f(u.v)} m/s`]));
  m.ports.filter(p => p.kind === 'return').forEach(p => rows.push([p.name, 'return', ...[p.box.x0, p.box.y0, p.box.z0, p.box.x1, p.box.y1, p.box.z1].map(f), f(m.flow.qSup * p.area / m.ports.filter(q => q.kind === 'return').reduce((s, q) => s + q.area, 0)), '', 'fixed pressure; airflow shown pro rata by area']));
  m.racks.forEach((r, n) => rows.push([r.id, `rack (front ${r.facing})`, ...[r.box.x0, r.box.y0, r.box.z0, r.box.x1, r.box.y1, r.box.z1].map(f), f(r.q), rackTin ? f(rackTin[n]) : '', `${inp.pRackKW} kW; back = inlet + ${inp.dT} K`]));
  m.containment.forEach((b, n) => { const pn = m.leakPanels?.[n]; rows.push([`Containment ${n + 1}`, pn ? 'porous panel (leakage)' : 'panel', ...[b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].map(f), '', '', pn ? `loss coefficient K = ${pn.K.toFixed(0)} across (normal ${'xyz'[pn.axis]}); closed along` : '']); });
  if (m.leakage && inp.containment !== 'none') rows.push(['Containment leakage', `${Math.round(m.leakage.phi * 100)} % open`, '', '', '', '', '', '', '', '', `open area ${f(m.leakage.aOpen)} m2 of ${f(m.leakage.aPhys)} m2 physical panel area; Cd ${m.leakage.cd}`]);
  (m.obstructions ?? []).forEach((b, n) => rows.push([`Obstruction ${n + 1}`, 'solid', ...[b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].map(f), '', '', '']));
  rows.push([], ['OpenFOAM patch', 'Kind', 'x0', 'y0', 'z0', 'x1', 'y1', 'z1', 'Airflow m3/s']);
  foamPatches(m).forEach(p => rows.push([p.name, p.kind, ...[p.box.x0, p.box.y0, p.box.z0, p.box.x1, p.box.y1, p.box.z1].map(f), f(p.q)]));
  return csvRows(rows);
}

export interface Project { app: 'oenergylab-airflow-simulation'; version: 1; saved: string; mode: GridMode; input: HallInput }

export function projectJson(input: HallInput, mode: GridMode): string {
  const p: Project = { app: 'oenergylab-airflow-simulation', version: 1, saved: new Date().toISOString(), mode, input };
  return JSON.stringify(p, null, 2);
}

/** Read a project file: known keys only, each checked against the type of the default; throws on a foreign file. */
export function readProject(text: string): { input: HallInput; mode: GridMode } {
  let o: any;
  try { o = JSON.parse(text); } catch { throw new Error('Not a JSON file.'); }
  if (!o || o.app !== 'oenergylab-airflow-simulation' || typeof o.input !== 'object') throw new Error('Not a Data Hall Airflow Simulation project file.');
  const mode: GridMode = ['quick', 'standard', 'fine'].includes(o.mode) ? o.mode : 'quick';
  return { input: sanitizeInput(o.input), mode };
}

/** Inputs from a project file: known keys only, each checked against the type of the default (both file versions). */
export function sanitizeInput(raw: Record<string, unknown>): HallInput {
  const o = { input: raw as any };
  const input: any = { ...DEFAULT_INPUT };
  const optional: Record<string, string> = { rackGaps: 'string', turbulence: 'string', trays: 'boolean', columns: 'number', rh: 'number', tRho: 'number', customMax: 'number', customRecMin: 'number', customRecMax: 'number', fanControl: 'string', margin: 'number', airPct: 'number', servers: 'number', ruPerServer: 'number', blanking: 'string' };
  for (const [k, v] of Object.entries(o.input)) {
    if (k === 'rackKW') { if (v && typeof v === 'object' && !Array.isArray(v)) input.rackKW = Object.fromEntries(Object.entries(v).filter(([id, x]) => /^R\d+-\d+$/.test(id) && typeof x === 'number' && Number.isFinite(x))); continue; }
    if (k === 'equip') {
      if (Array.isArray(v)) input.equip = v.filter((e: any) => e && ['PDU', 'CDU', 'Other'].includes(e.kind) && ['x', 'y', 'lx', 'ly', 'h', 'kW'].every((n) => Number.isFinite(e[n])))
        .map((e: any) => ({ kind: e.kind, x: e.x, y: e.y, lx: e.lx, ly: e.ly, h: e.h, kW: e.kW, ...(Number.isFinite(e.dT) ? { dT: e.dT } : {}), ...(e.facing === '+x' ? { facing: '+x' } : {}), ...(typeof e.name === 'string' ? { name: e.name.slice(0, 40) } : {}) }));
      continue;
    }
    if (k === 'unitsOff') { if (Array.isArray(v)) input.unitsOff = v.filter((x) => Number.isInteger(x) && x >= 0); continue; }
    const def = (DEFAULT_INPUT as any)[k];
    const want = k in DEFAULT_INPUT ? (def === null ? 'number' : typeof def) : optional[k];
    if (!want) continue;
    if (v === null && ['fwWidth', 'unitW', 'ruPerServer', 'qMax', 'capKW', 'tRho', 'customRecMin', 'customRecMax'].includes(k)) { input[k] = null; continue; }
    if (typeof v === want && (want !== 'number' || Number.isFinite(v))) input[k] = v;
  }
  const enums: Record<string, string[]> = { orientation: ['perpendicular', 'parallel'], fanWall: ['x0', 'y0'], containment: ['none', 'cold', 'hot'], leakage: ['sealed', 'low', 'medium', 'high'], blanking: ['low', 'medium', 'high'], rackGaps: ['fixed', 'pressure'], cls: ['A1', 'A2', 'Custom'], turbulence: ['CHEN', 'CONSTANT'], unitFail: ['none', 'standby', 'nostandby'], fanControl: ['fixed', 'demand'] };
  for (const [k, ok] of Object.entries(enums)) if (k in input && !ok.includes(input[k])) { if (k in DEFAULT_INPUT) input[k] = (DEFAULT_INPUT as any)[k]; else delete input[k]; }
  if (!('qMax' in o.input)) input.qMax = null;   // files saved before the unit model: no cap, no capacity check
  if (!('capKW' in o.input)) input.capKW = null;
  if (input.fanWalls !== 1 && input.fanWalls !== 2) input.fanWalls = 1;
  if (!('autoSize' in o.input)) input.autoSize = false;   // files saved before auto-size keep their hall size
  if (!('unitW' in o.input)) { input.unitW = null; if (!('fwBottom' in o.input)) input.fwBottom = 0.3; if (!('fwTop' in o.input)) input.fwTop = 3.0; }   // older files keep their fan wall
  return input;
}
