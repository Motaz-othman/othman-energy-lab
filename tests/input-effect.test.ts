// Every scenario input reaches the calculation: changed on its own (with the setup it needs), it changes the built
// model (geometry, boundary conditions, sources, air properties) or the thermal limits used by the assessment. The
// copy of the inputs the model carries is excluded, so a change must come through a computed quantity. Inputs that by
// design act elsewhere are checked where they act (description text, server post-processing).
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { buildModel, DEFAULT_INPUT, serverCount, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { limitsOf } from '../src/lib/airflowsim/metrics';

const dig = (o: unknown) => crypto.createHash('sha1').update(JSON.stringify(o, (k, v) => (k === 'input' || k === 'inp' ? undefined
  : ArrayBuffer.isView(v) ? `${Array.from(v as unknown as ArrayLike<number>).reduce((a, b, i) => a + (+b) * ((i % 97) + 1), 0)}:${(v as unknown as ArrayLike<number>).length}` : v))).digest('hex');
const model = (inp: HallInput) => dig(buildModel(inp, 'quick'));
const lims = (inp: HallInput) => dig(limitsOf(inp));
const D = DEFAULT_INPUT as HallInput & Record<string, unknown>;
type Case = [key: string, value: unknown, setup?: Record<string, unknown>];

// key, changed value, setup the input needs (the interface shows it only in that configuration)
const MODEL: Case[] = [
  ['L', 14, { autoSize: false }], ['W', 16, { autoSize: false }], ['H', 4.5], ['autoSize', false, { L: 14 }], ['fwClear', 3.5], ['endClear', 1.5],
  ['fanWalls', 2], ['unitFail', 'standby'], ['unitW', 2.0], ['rows', 5], ['racksPerRow', 11], ['rackW', 0.7], ['rackD', 1.1], ['rackH', 2.4],
  ['pRackKW', 12], ['dT', 14], ['orientation', 'parallel'], ['coldAisle', 1.5], ['hotAisle', 1.5], ['fanWall', 'y0', { autoSize: false, L: 14, W: 16 }],
  ['unitsRun', 4], ['unitsStandby', 2], ['qUnit', 12], ['tSup', 22], ['fwBottom', 0.3], ['fwTop', 3.4], ['fwWidth', 6, { unitW: null }],
  ['containment', 'cold'], ['leakage', 'high'], ['endDoors', false], ['altitude', 1000], ['qMax', 9, { fanControl: 'demand' }], ['capKW', 400],
  ['fanControl', 'demand'], ['margin', 1.2, { fanControl: 'demand' }], ['unitsOff', [0]], ['rackKW', { 'R1-01': 20 }], ['airPct', 80],
  ['equip', [{ kind: 'PDU', name: 'PDU-1', x: 2, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 5 }]], ['rh', 60], ['blanking', 'poor'], ['rackGaps', 'pressure'],
  ['turbulence', 'high'], ['trays', true], ['columns', 3, { autoSize: false, L: 20, W: 20 }], ['tRho', 30],
];
const LIMITS: Case[] = [['cls', 'A2'], ['customMax', 30, { cls: 'Custom' }], ['customRecMin', 19, { cls: 'Custom' }], ['customRecMax', 26, { cls: 'Custom' }]];

describe('each input reaches the calculation', () => {
  it.each(MODEL)('%s changes the built model', (k, v, setup) => {
    const a = { ...D, ...(setup ?? {}) } as HallInput;
    expect(model({ ...a, [k]: v } as HallInput)).not.toBe(model(a));
  });
  it.each(LIMITS)('%s changes the thermal limits', (k, v, setup) => {
    const a = { ...D, ...(setup ?? {}) } as HallInput;
    expect(lims({ ...a, [k]: v } as HallInput)).not.toBe(lims(a));
  });
  it('servers and rack units per server set the server count used for the server inlet results', () => {
    expect(serverCount(D)).toBe(10);
    expect(serverCount({ ...D, servers: 20 })).toBe(20);
    expect(serverCount({ ...D, servers: 10, ruPerServer: 2 })).toBe(21);
  });
  it('return plenum changes the boundary description only (plenum depth is outside the model, as stated)', () => {
    expect(model({ ...D, plenum: false })).toBe(model(D));
    expect(JSON.stringify(buildModel({ ...D, plenum: false }, 'quick'))).not.toBe(JSON.stringify(buildModel(D, 'quick')));
  });
  it('column grid places no column in a hall without free floor (auto-sized worked example): no effect there', () => {
    expect(model({ ...D, columns: 3 })).toBe(model(D));
  });
});
