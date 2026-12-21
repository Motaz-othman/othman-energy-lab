// Valid inputs build the same model as before the input-validation change (2026-12-21): a digest of the whole built
// model (geometry, boundary conditions, solver files, assumptions, warnings) for a corpus of valid projects on all three
// grids, compared with the snapshot taken from the code before the change. WRITE_DIGESTS=1 rewrites the snapshot.
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { buildModel, DEFAULT_INPUT, type GridMode, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { scenarioInput, SCEN_TYPES, failureCandidates } from '../src/lib/airflowsim/scenarios';

const FILE = new URL('./fixtures/model-digests.json', import.meta.url);
const dig = (o: unknown) => crypto.createHash('sha1').update(JSON.stringify(o, (_k, v) =>
  ArrayBuffer.isView(v) ? `${Array.from(v as unknown as ArrayLike<number>).reduce((a, b, i) => a + (+b) * ((i % 97) + 1), 0)}:${(v as unknown as ArrayLike<number>).length}` : v)).digest('hex');
const D = DEFAULT_INPUT as HallInput & Record<string, unknown>;
const C: Array<[string, Partial<HallInput> & Record<string, unknown>]> = [
  ['default', {}], ['L', { autoSize: false, L: 14 }], ['W', { autoSize: false, W: 16 }], ['H', { H: 4.5 }], ['fwClear', { fwClear: 3.5 }], ['endClear', { endClear: 1.5 }],
  ['fanWalls', { fanWalls: 2 }], ['unitFail', { unitFail: 'standby' }], ['nostandby', { unitFail: 'nostandby' }], ['unitW', { unitW: 2.0 }], ['rows', { rows: 5 }],
  ['racksPerRow', { racksPerRow: 11 }], ['rackW', { rackW: 0.7 }], ['rackD', { rackD: 1.1 }], ['rackH', { rackH: 2.4 }], ['pRackKW', { pRackKW: 12 }], ['dT', { dT: 14 }],
  ['parallel', { orientation: 'parallel' }], ['aisles', { coldAisle: 1.5, hotAisle: 1.5 }], ['y0', { fanWall: 'y0', autoSize: false, L: 14, W: 16 }],
  ['units', { unitsRun: 4, unitsStandby: 2 }], ['qUnit', { qUnit: 12 }], ['tSup', { tSup: 22 }], ['band', { fwBottom: 0.3, fwTop: 3.4 }], ['fwWidth', { fwWidth: 6, unitW: null }],
  ['fullwall', { unitW: null, fwWidth: null }], ['cold', { containment: 'cold' }], ['none', { containment: 'none' }], ['high', { leakage: 'high' }], ['sealedcold', { containment: 'cold', leakage: 'sealed' }],
  ['noDoors', { endDoors: false }], ['alt', { altitude: 1000 }], ['qMax', { qMax: 9, fanControl: 'demand' }], ['capKW', { capKW: 400 }], ['demand', { fanControl: 'demand' }],
  ['margin', { margin: 1.2, fanControl: 'demand' }], ['unitsOff', { unitsOff: [0] }], ['rackKW', { rackKW: { 'R1-01': 20, 'R2-05': 0 } }], ['airPct', { airPct: 80 }],
  ['equip', { equip: [{ kind: 'PDU', name: 'PDU-1', x: 2, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 5 }] }], ['cdu', { equip: [{ kind: 'CDU', x: 1.5, y: 0.6, lx: 1.2, ly: 0.8, h: 2, kW: 3, dT: 8, facing: '+x' }] }],
  ['rh', { rh: 60 }], ['blanking', { blanking: 'high' }], ['gaps', { rackGaps: 'pressure' }], ['constant', { turbulence: 'CONSTANT' }], ['trays', { trays: true }],
  ['columns', { columns: 3, autoSize: false, L: 20, W: 20 }], ['columns6', { columns: 6, autoSize: false, L: 24, W: 24 }], ['tRho', { tRho: 30 }], ['servers', { servers: 20, ruPerServer: 2 }],
  ['custom', { cls: 'Custom', customMax: 30, customRecMin: 19, customRecMax: 26 }], ['plenum', { plenum: false }], ['big', { rows: 12, racksPerRow: 24, unitsRun: 8 }],
  ['dense', { pRackKW: 40, unitsRun: 6, unitW: 1.5 }], ['twoSidedFail', { fanWalls: 2, unitFail: 'standby' }], ['manual', { autoSize: false, L: 16, W: 18 }],
  ['1row', { rows: 1, racksPerRow: 1 }], ['zeroLoad', { pRackKW: 0 }],
];
const corpus = (): Array<[string, HallInput]> => {
  const out: Array<[string, HallInput]> = C.map(([n, s]) => [n, { ...D, ...s } as HallInput]);
  for (const [t] of SCEN_TYPES) out.push([`scen-${t}`, scenarioInput(t, D)]);
  for (const u of failureCandidates(D)) out.push([`fail-${u}`, { ...D, unitsOff: [u] }]);
  return out;
};
const MODES: GridMode[] = ['quick', 'standard', 'fine'];

describe('valid projects build identical models', () => {
  const now: Record<string, string> = {};
  for (const [n, inp] of corpus()) for (const m of MODES) {
    let d: string;
    try { d = dig(buildModel(inp, m)); } catch (e) { d = `error: ${(e as Error).message}`; }
    now[`${n}/${m}`] = d;
  }
  if (process.env.WRITE_DIGESTS) fs.writeFileSync(FILE, JSON.stringify(now, null, 1) + '\n');
  const saved: Record<string, string> = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  it('the snapshot covers the corpus and holds models, not errors', () => {
    expect(Object.keys(saved).sort()).toEqual(Object.keys(now).sort());
    expect(Object.entries(saved).filter(([, v]) => v.startsWith('error')).map(([k]) => k)).toEqual([]);
  });
  it.each(Object.keys(now))('%s', (k) => expect(now[k]).toBe(saved[k]));
});
