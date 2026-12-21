// Input validation matrix (approved 2026-12-21): three categories — errors (impossible, inconsistent or unsupported
// inputs), computational limits (the browser solver's memory) and warnings (unusual but possibly valid) — checked
// before any model is built. No fixed airflow, capacity or rack density limit; practical ranges warn; entered values
// are never cut back silently.
import { describe, it, expect } from 'vitest';
import { inputIssues, checkInput, buildModel, gridCells, MAX_CELLS, BYTES_PER_CELL, DEFAULT_INPUT as D, type HallInput, type GridMode, type IssueKind } from '../src/lib/airflowsim/ffdmodel';
import { toSI } from '../src/lib/airflowsim/units';

const I = (s: Partial<HallInput> & Record<string, unknown>) => ({ ...D, ...s } as HallInput);
/** Most severe category and the fields it applies to. */
function verdict(s: Partial<HallInput> & Record<string, unknown>, mode: GridMode = 'quick') {
  const iss = inputIssues(I(s), { mode });
  const kind: IssueKind | 'ok' = iss.some((x) => x.kind === 'guard') ? 'guard' : iss.some((x) => x.kind === 'error') ? 'error' : iss.length ? 'warning' : 'ok';
  return { kind, fields: [...new Set(iss.filter((x) => kind === 'ok' || x.kind === kind).map((x) => x.field))], iss };
}
type Row = [name: string, input: Partial<HallInput> & Record<string, unknown>, kind: IssueKind | 'ok', field?: string];

// the validation matrix: input, value, expected category and the field the message is attached to
const MATRIX: Row[] = [
  // hall
  ['L manual 0', { autoSize: false, L: 0 }, 'error', 'L'], ['L manual 12', { autoSize: false, L: 12 }, 'ok'], ['L manual too short for the rows', { autoSize: false, L: 6.5 }, 'error', 'L'],
  ['W manual too narrow for the rows and aisles', { autoSize: false, W: 9 }, 'error', 'W'], ['L manual 10 km', { autoSize: false, L: 10000 }, 'guard', 'cells'],
  ['H 0', { H: 0 }, 'error', 'H'], ['H 2.39 (below practical)', { H: 2.39, rackH: 2.1, fwTop: 2.2 }, 'warning', 'H'], ['H 2.4', { H: 2.4, rackH: 2.1, fwTop: 2.2 }, 'ok'], ['H 20', { H: 20 }, 'ok'],
  ['H 20.5 (above practical)', { H: 20.5 }, 'warning', 'H'], ['H 10 km', { H: 10000 }, 'guard', 'cells'],
  ['cold aisle 0', { coldAisle: 0 }, 'error', 'coldAisle'], ['hot aisle 10 km', { hotAisle: 10000 }, 'guard', 'cells'],
  ['fan wall clearance 0.55', { fwClear: 0.55 }, 'error', 'fwClear'], ['fan wall clearance 0.6', { fwClear: 0.6 }, 'ok'], ['end clearance 0.5', { endClear: 0.5 }, 'error', 'endClear'],
  ['columns 0 (none)', { columns: 0 }, 'ok'], ['columns 2', { columns: 2 }, 'error', 'columns'], ['columns -1', { columns: -1 }, 'error', 'columns'],
  ['columns 3, auto hall without free floor', { columns: 3 }, 'warning', 'columns'], ['columns 3, manual 20 × 20 m', { columns: 3, autoSize: false, L: 20, W: 20 }, 'ok'],
  // racks
  ['rows 0', { rows: 0 }, 'error', 'rows'], ['rows 2.5', { rows: 2.5 }, 'error', 'rows'], ['rows 30', { rows: 30 }, 'ok'], ['rows 31', { rows: 31 }, 'guard', 'rows'],
  ['racks per row 41', { racksPerRow: 41 }, 'guard', 'racksPerRow'], ['racks per row 1.5', { racksPerRow: 1.5 }, 'error', 'racksPerRow'],
  ['rack load -1', { pRackKW: -1 }, 'error', 'pRackKW'], ['rack load 0', { pRackKW: 0 }, 'ok'], ['rack load 300', { pRackKW: 300 }, 'ok'],
  ['rack load 301 (above practical)', { pRackKW: 301 }, 'warning', 'pRackKW'], ['rack load 10 MW (no fixed density limit)', { pRackKW: 10000 }, 'warning', 'pRackKW'],
  ['single rack -5', { rackKW: { 'R1-01': -5 } }, 'error', 'rackKW:R1-01'], ['single rack 400', { rackKW: { 'R1-01': 400 } }, 'warning', 'rackKW:R1-01'],
  ['rack height at the ceiling', { rackH: 3.9 }, 'error', 'rackH'], ['rack width 10 km', { rackW: 10000 }, 'guard', 'cells'],
  ['server ΔT 0', { dT: 0 }, 'error', 'dT'], ['server ΔT 2', { dT: 2 }, 'warning', 'dT'], ['server ΔT 35', { dT: 35 }, 'warning', 'dT'],
  ['servers 2.5', { servers: 2.5 }, 'error', 'servers'], ['servers 61', { servers: 61 }, 'guard', 'servers'], ['U per server 2.5', { ruPerServer: 2.5 }, 'error', 'ruPerServer'],
  ['U per server 43', { ruPerServer: 43 }, 'error', 'ruPerServer'], ['air-cooled 101 %', { airPct: 101 }, 'error', 'airPct'],
  // fan wall
  ['running units 0', { unitsRun: 0 }, 'error', 'unitsRun'], ['running units 2.5', { unitsRun: 2.5 }, 'error', 'unitsRun'], ['standby -1', { unitsStandby: -1 }, 'error', 'unitsStandby'],
  ['running units 10000 (wall grows)', { unitsRun: 10000 }, 'guard', 'cells'], ['airflow 0', { qUnit: 0 }, 'error', 'qUnit'],
  ['airflow 10000 m³/s (no fixed airflow limit)', { qUnit: 10000 }, 'ok'], ['capacity 0', { capKW: 0 }, 'error', 'capKW'], ['capacity -1', { capKW: -1 }, 'error', 'capKW'],
  ['capacity 100 MW (no fixed capacity limit)', { capKW: 100000 }, 'ok'], ['maximum airflow 0', { qMax: 0 }, 'error', 'qMax'], ['maximum airflow 1e4', { qMax: 10000 }, 'ok'],
  ['unit width 0', { unitW: 0 }, 'error', 'unitW'], ['unit width 0.4', { unitW: 0.4 }, 'error', 'unitW'], ['unit width 7', { unitW: 7 }, 'warning', 'unitW'],
  ['units do not fit the manual wall', { autoSize: false, L: 12, W: 8 }, 'error', 'W'], ['shared opening 0.32 m per unit', { unitW: null, unitsRun: 40 }, 'error', 'unitsRun'],
  ['opening wider than the wall (no silent clip)', { unitW: null, fwWidth: 20 }, 'error', 'fwWidth'], ['opening 0', { unitW: null, fwWidth: 0 }, 'error', 'fwWidth'],
  ['opening 6 m', { unitW: null, fwWidth: 6 }, 'ok'], ['discharge above the ceiling', { fwTop: 4.5 }, 'error', 'fwTop'], ['discharge bottom below the floor', { fwBottom: -0.1 }, 'error', 'fwBottom'],
  ['demand margin 0', { fanControl: 'demand', margin: 0 }, 'error', 'margin'], ['demand margin 2.5', { fanControl: 'demand', margin: 2.5 }, 'warning', 'margin'],
  ['demand margin 0.7', { fanControl: 'demand', margin: 0.7 }, 'warning', 'margin'], ['demand control with airflow 0 (not used)', { fanControl: 'demand', qUnit: 0 }, 'ok'],
  ['units off: unit that does not exist', { unitsOff: [7] }, 'error', 'unitsOff'], ['units off: all', { unitsOff: [0, 1, 2, 3] }, 'error', 'unitsOff'],
  ['failure with one running unit', { unitsRun: 1, unitFail: 'standby' }, 'error', 'unitFail'],
  // operating conditions
  ['supply 4.9 °C', { tSup: 4.9 }, 'warning', 'tSup'], ['supply 5 °C', { tSup: 5 }, 'ok'], ['supply 45 °C', { tSup: 45 }, 'ok'], ['supply 45.1 °C', { tSup: 45.1 }, 'warning', 'tSup'],
  ['supply below absolute zero', { tSup: -300 }, 'error', 'tSup'], ['density temperature -1 °C', { tRho: -1 }, 'warning', 'tRho'], ['density temperature below absolute zero', { tRho: -280 }, 'error', 'tRho'],
  ['humidity 101 %', { rh: 101 }, 'error', 'rh'], ['altitude 5000 m', { altitude: 5000 }, 'ok'], ['altitude 5001 m', { altitude: 5001 }, 'warning', 'altitude'],
  ['altitude 11001 m (outside the troposphere formula)', { altitude: 11001 }, 'error', 'altitude'], ['altitude -1001 m', { altitude: -1001 }, 'error', 'altitude'],
  ['custom maximum 14', { cls: 'Custom', customMax: 14, customRecMin: 10 }, 'error', 'customMax'], ['custom recommended max at the maximum', { cls: 'Custom', customMax: 27, customRecMax: 27 }, 'error', 'customRecMax'],
  ['custom recommended min above max', { cls: 'Custom', customRecMin: 26, customRecMax: 25 }, 'error', 'customRecMax'], ['custom maximum 20 below the default recommended minimum 18? no: 20 > 18', { cls: 'Custom', customMax: 20 }, 'ok'],
  ['custom maximum 17 below the default recommended minimum', { cls: 'Custom', customMax: 17 }, 'error', 'customRecMin'],
  // equipment
  ['equipment at the fan wall (x 0)', { equip: [{ kind: 'PDU', x: 0, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 5 }] }, 'error', 'equip:0:x'],
  ['equipment beyond the far wall', { equip: [{ kind: 'PDU', x: 10000, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 5 }] }, 'error', 'equip:0:x'],
  ['equipment outside along the wall', { equip: [{ kind: 'PDU', x: 1, y: -1, lx: 0.8, ly: 0.6, h: 2, kW: 5 }] }, 'error', 'equip:0:y'],
  ['equipment to the ceiling', { equip: [{ kind: 'PDU', x: 1, y: 2, lx: 0.8, ly: 0.6, h: 4, kW: 5 }] }, 'error', 'equip:0:h'],
  ['equipment heat -1', { equip: [{ kind: 'PDU', x: 1, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: -1 }] }, 'error', 'equip:0:kW'],
  ['equipment heat 10 MW (no fixed limit)', { equip: [{ kind: 'PDU', x: 1, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 10000 }] }, 'ok'],
  ['equipment ΔT 50', { equip: [{ kind: 'PDU', x: 1, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 5, dT: 50 }] }, 'warning', 'equip:0:dT'],
  // unsupported configuration
  ['sealed hot aisles with end doors', { containment: 'hot', leakage: 'sealed', endDoors: true }, 'error', 'leakage'],
];

describe('validation matrix', () => {
  it.each(MATRIX)('%s', (_n, s, kind, field) => {
    const v = verdict(s);
    expect(v.kind).toBe(kind);
    if (field) expect(v.fields).toContain(field);
    // every message gives the reason and the corrective action
    for (const x of v.iss) { expect(x.msg.length).toBeGreaterThan(10); expect(x.fix.length).toBeGreaterThan(5); }
  });
  it('the default hall has no issue', () => expect(inputIssues(D)).toEqual([]));
  it('checkInput: errors and limits block the run; warnings do not', () => {
    expect(checkInput(I({ pRackKW: 400, tSup: 50, H: 25 }))).toEqual([]);
    expect(() => buildModel(I({ pRackKW: 400, tSup: 50 }), 'quick')).not.toThrow();
    expect(() => buildModel(I({ H: 10000 }), 'quick')).toThrow(/browser solver supports/);
    expect(() => buildModel(I({ unitW: null, fwWidth: 20 }), 'quick')).toThrow(/Supply opening width/);
  });
  it('layout messages: manual halls point to Auto sizing; clearances have their own messages', () => {
    expect(checkInput(I({ autoSize: false, L: 6.5 })).join(' ')).toMatch(/set Hall sizing to Auto/);
    const c = verdict({ fwClear: 0.55 });
    expect(c.iss[0].msg).toMatch(/Fan wall clearance must be at least 0.6 m/);
    expect(c.iss.map((x) => x.msg).join(' ')).not.toMatch(/Size hall to layout/);
    expect(verdict({ endClear: 0.5 }).iss[0].msg).toMatch(/Row end clearance/);
  });
  it('column grid that places no column says why and what to do', () => {
    const w = verdict({ columns: 3 }).iss[0];
    expect(w.msg).toMatch(/No column fits/); expect(w.fix).toMatch(/Manual/);
    expect(buildModel(I({ columns: 3, autoSize: false, L: 20, W: 20 }), 'quick').obstructions.length).toBeGreaterThan(0);
  });
  it('SI / I-P: the same boundaries, messages in the unit system shown', () => {
    const ip = { L: (m: number) => `${(m / 0.3048).toFixed(1)} ft`, T: (c: number) => `${(c * 1.8 + 32).toFixed(1)} °F`, dT: (k: number) => `${(k * 1.8).toFixed(1)} °F` };
    const T = (f: number) => toSI('IP', 'T', f), L = (ft: number) => toSI('IP', 'L', ft);
    expect(inputIssues(I({ tSup: T(41) }))).toEqual([]);                                     // 41 °F = 5 °C
    expect(inputIssues(I({ tSup: T(40) }), { f: ip })[0].msg).toMatch(/41\.0 °F–113\.0 °F/);  // 40 °F = 4.4 °C: warning in °F
    expect(verdict({ fwClear: L(1.97) }).kind).toBe('ok');                                  // 0.600 m
    expect(inputIssues(I({ fwClear: L(1.96) }), { f: ip })[0].msg).toMatch(/2\.0 ft/);        // 0.597 m: error in ft
    expect(verdict({ H: L(7.87), rackH: 2.1, fwTop: 2.2 }).kind).toBe('warning');                       // 2.399 m
    expect(verdict({ H: L(7.88), rackH: 2.1, fwTop: 2.2 }).kind).toBe('ok');                            // 2.402 m
    expect(verdict({ altitude: L(16404) }).kind).toBe('ok');                                // 4999.9 m
    expect(verdict({ altitude: L(16405) }).kind).toBe('warning');                           // 5000.2 m
  });
});

describe('computational limit', () => {
  const big = { rows: 30, racksPerRow: 40, unitsRun: 12 };
  it('limit from the measured solver memory: 1.5 million cells, about 1.5 GB', () => {
    expect(MAX_CELLS).toBe(1_500_000); expect(BYTES_PER_CELL).toBe(1000);
  });
  it('the largest layout the inputs allow runs on every grid with standard racks and aisles', () => {
    for (const m of ['quick', 'standard', 'fine'] as const) expect(checkInput(I(big), m)).toEqual([]);
  });
  it('a model over the limit on Fine only blocks Fine, with the reason and the remedy', () => {
    const s = { ...big, coldAisle: 3, hotAisle: 3 };
    expect(checkInput(I(s), 'quick')).toEqual([]);
    const f = checkInput(I(s), 'fine');
    expect(f).toHaveLength(1); expect(f[0]).toMatch(/Fine grid would need 1\.\d+ million cells/); expect(f[0]).toMatch(/coarser grid/);
  });
  it('cell count without building the model equals the built model', () => {
    const cases: Array<Partial<HallInput> & Record<string, unknown>> = [{}, { columns: 3, autoSize: false, L: 20, W: 20 }, { fanWalls: 2 }, { orientation: 'parallel' }, { unitW: null, fwWidth: 6 },
      { equip: [{ kind: 'PDU', x: 2, y: 2, lx: 0.8, ly: 0.6, h: 2, kW: 5 }] }, big, { rows: 7, racksPerRow: 13, H: 6 }];
    for (const s of cases) for (const m of ['quick', 'standard', 'fine'] as const) {
      const c = gridCells(I(s), m);
      expect(c.exact).toBe(true); expect(c.cells).toBe(buildModel(I(s), m).cells);
    }
  });
  it('extreme inputs are rejected in milliseconds, before any grid is made', () => {
    const X: Array<Partial<HallInput> & Record<string, unknown>> = [{ H: 1e4 }, { rackW: 1e4 }, { unitsRun: 1e9 }, { unitsStandby: 1e4 }, { hotAisle: 1e4 }, { coldAisle: 1e4 }, { fwClear: 1e4 },
      { endClear: 1e4 }, { autoSize: false, L: 1e4, W: 1e4, columns: 3 }, { rows: 1e9 }, { racksPerRow: 1e9 }, { servers: 1e9 }, { rackD: 1e4 }, { columns: 1e-9 },
      { equip: Array.from({ length: 1e5 }, (_, n) => ({ kind: 'PDU' as const, x: 1, y: 0.4 + n * 1e-3, lx: 0.8, ly: 0.6, h: 2, kW: 5 })) }, { unitsOff: Array.from({ length: 1e5 }, (_, n) => n) }];
    for (const s of X) for (const m of ['quick', 'fine'] as const) {
      const t0 = performance.now(), e = checkInput(I(s), m), ms = performance.now() - t0;
      expect(e.length, JSON.stringify(s).slice(0, 60)).toBeGreaterThan(0);
      expect(ms, JSON.stringify(s).slice(0, 60)).toBeLessThan(100);
    }
  });
});

describe('imported projects', () => {
  it('more heat sources than the model supports: computational limit, list not drawn box by box', () => {
    const eq = (n: number) => Array.from({ length: n }, (_, k) => ({ kind: 'PDU' as const, x: 1, y: 0.4 + k * 1e-3, lx: 0.8, ly: 0.6, h: 2, kW: 5 }));
    expect(verdict({ equip: eq(101) }).fields).toEqual(['equip']);
    expect(verdict({ equip: eq(101) }).kind).toBe('guard');
  });
  it('list sizes the tool never writes are refused with the reason, before anything is drawn', async () => {
    const { readProjectFile, PROJECT_APP } = await import('../src/lib/airflowsim/project');
    const sc = (n: number) => Array.from({ length: n }, (_, k) => ({ id: k + 1, name: `S${k + 1}`, type: 'normal', inp: D }));
    expect(() => readProjectFile(JSON.stringify({ app: PROJECT_APP, version: 2, scenarios: sc(201) }))).toThrow(/201 scenarios; the tool opens up to 200/);
    expect(() => readProjectFile(JSON.stringify({ app: PROJECT_APP, version: 2, scenarios: sc(2), info: { history: Array(201).fill({ rev: 'A' }) } }))).toThrow(/revision history/);
    const ok = readProjectFile(JSON.stringify({ app: PROJECT_APP, version: 2, scenarios: [{ id: 1, name: 'x', type: 'normal', inp: { ...D, H: 10000, rows: 10000, servers: 1e9 } }] }));
    if (ok.version !== 2) throw new Error('v2');
    const t0 = performance.now(), e = checkInput(ok.project.scenarios[0].inp);
    expect(e.length).toBeGreaterThan(0); expect(performance.now() - t0).toBeLessThan(50);
  });
});
