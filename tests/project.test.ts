// Project file version 2 (2026-12-20): whole project in one file, results with their calculation settings and
// versions, optional full fields, current / outdated / unavailable status, version 1 files still open.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildModel, DEFAULT_INPUT, GRID, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { modelRunOptions } from '../src/lib/airflowsim/ffdrunner';
import { makeField, summarise } from '../src/lib/airflowsim/field';
import { EXAMPLE_FILE, decodeExample, modelHash, sha256 } from '../src/lib/airflowsim/example';
import { projectJson } from '../src/lib/airflowsim/exports';
import { writeProject, readProjectFile, resultStatus, decodeRun, encodeRun, inputKey, emptyInfo, projectSignature, type WriteState, type ProjectV2 } from '../src/lib/airflowsim/project';

const raw = gunzipSync(readFileSync(`public/airflow/${EXAMPLE_FILE}`));
const { result } = decodeExample(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const model = buildModel(DEFAULT_INPUT, 'quick');
const rec = { inp: DEFAULT_INPUT, mode: 'quick' as const, result, wall: 6200, at: '2026-12-20T14:02:00.000Z', model, sum: summarise(model, result), field: makeField(model, result) };
const failed: HallInput = { ...DEFAULT_INPUT, unitsOff: [0] };

async function state(): Promise<WriteState> {
  const solver = await sha256(readFileSync('public/airflow/ffd.wasm')), mh = await modelHash(model.files, modelRunOptions(model));
  return {
    info: { ...emptyInfo(), project: 'Synthetic hall', docNo: 'AF-001', rev: 'B', by: 'Engineer', history: [{ rev: 'A', date: '2026-12-01', desc: 'First issue', by: 'Engineer' }, { rev: 'B', date: '2026-12-20', desc: 'Failure case', by: 'Engineer' }] },
    settings: { units: 'IP', inputLevel: 'detailed', grid: 'standard', allowFine: true, flowBasis: 'kw', active: 2, compare: [1, 2], view: { view: 'section', field: 'U', zCut: 1.5 } },
    analysis: { margins: { thermal: 2, airflow: 0.05 } },
    scenarios: [
      { id: 1, name: 'Base', type: 'normal', inp: DEFAULT_INPUT },
      { id: 2, name: 'FWU-1 failed', type: 'failure', inp: failed, worst: [{ unit: 0, name: 'FWU-1', tMax: 24.1 }] },
      { id: 3, name: 'Option', type: 'load', inp: { ...DEFAULT_INPUT, rackKW: { 'R1-01': 20 } } },
    ],
    // S1: current result; S2: an earlier run with other inputs (outdated); S3: not run
    results: [{ scenario: 1, rec: { ...rec, build: { solver, model: mh } }, current: true }, { scenario: 2, rec: { ...rec, build: { solver, model: mh } }, current: false }],
    exports: [{ at: '2026-12-20T14:40:00.000Z', kind: 'openfoam', file: 'airflow-simulation-openfoam-2026-12-20.zip', scenario: 1, scenarioName: 'Base', grid: 'quick', inputKey: inputKey(DEFAULT_INPUT, 'quick'), check: { ok: true, racks: 40, itKW: 400, equipKW: 0, supply_m3s: 30 } }],
    solver, grids: GRID,
  };
}

describe('project file version 2', () => {
  it('keeps project information, every scenario, settings, margins, results, versions and export history', async () => {
    const st = await state();
    const o = readProjectFile(writeProject(st, { fields: true }));
    expect(o.version).toBe(2);
    if (o.version !== 2) return;
    const p = o.project;
    expect(o.dropped).toEqual([]);
    expect(p.info).toMatchObject({ project: 'Synthetic hall', docNo: 'AF-001', rev: 'B' });
    expect(p.info.history).toHaveLength(2);   // revision history is not shortened
    expect(p.scenarios.map((s) => [s.id, s.name, s.type])).toEqual([[1, 'Base', 'normal'], [2, 'FWU-1 failed', 'failure'], [3, 'Option', 'load']]);
    expect(p.scenarios[1].inp.unitsOff).toEqual([0]);
    expect(p.scenarios[2].inp.rackKW).toEqual({ 'R1-01': 20 });
    expect(p.scenarios[1].worst).toEqual([{ unit: 0, name: 'FWU-1', tMax: 24.1 }]);
    expect(p.settings).toEqual({ ...st.settings, level: 1, gridChosen: true });   // files without them: Level 1, saved grid kept
    expect(p.analysis.margins).toEqual({ thermal: 2, airflow: 0.05 });
    expect(p.exports).toEqual(st.exports);
    expect(p.results).toHaveLength(2);
    const [r1, r2] = p.results;
    expect(r1.calc).toMatchObject({ grid: 'quick', cellSize: GRID.quick.h, cells: model.cells, steps: result.steps, converged: result.converged, wall_s: 6.2 });
    expect(r1.build.solver).toBe(st.solver);
    expect(r1.build.model).toMatch(/^[0-9a-f]{64}$/);
    expect(r1.at).toBe('2026-12-20T14:02:00.000Z');
    expect(r1.summary.maxInlet).toBeCloseTo(rec.sum.res.maxInlet, 9);
    expect(r1.summary.verdict).toBe(rec.sum.res.verdict);
    expect(r1.fields).toBeDefined();
    expect(r2.fields).toBeUndefined();   // outdated runs are kept as summaries only
  });

  it('full fields come back bit for bit and give the same results', async () => {
    const o = readProjectFile(writeProject(await state(), { fields: true }));
    if (o.version !== 2) throw new Error('version');
    const back = decodeRun(o.project.results[0].fields!);
    for (const k of ['T', 'U', 'V', 'W', 'P', 'x', 'y', 'z', 'flags'] as const) expect(Array.from(back[k])).toEqual(Array.from(result[k]));
    expect(back.rackTin).toEqual(result.rackTin);
    expect(back.history.length).toBe(result.history.length);
    const s2 = summarise(model, back);
    expect(s2.res).toEqual(rec.sum.res);
    expect(s2.dP).toEqual(rec.sum.dP);
  });

  it('can be saved without result fields: much smaller, summaries and settings kept', async () => {
    const st = await state();
    const full = writeProject(st, { fields: true }), slim = writeProject(st, { fields: false });
    expect(slim.length).toBeLessThan(full.length / 10);
    expect(slim.length).toBeLessThan(60_000);
    const o = readProjectFile(slim);
    if (o.version !== 2) throw new Error('version');
    expect(o.project.results.every((r) => !r.fields)).toBe(true);
    expect(o.project.results[0].summary.maxServer).toBeCloseTo(full.length > 0 ? JSON.parse(full).results[0].summary.maxServer : 0, 9);
    expect(o.project.generator.fields).toBe(false);
  });

  it('distinguishes current, outdated and unavailable results', async () => {
    const st = await state();
    const o = readProjectFile(writeProject(st, { fields: true }));
    if (o.version !== 2) throw new Error('version');
    const p = o.project, now = { solver: st.solver, model: p.results[0].build.model };
    const sc = (id: number) => p.scenarios.find((s) => s.id === id)!.inp;
    expect(resultStatus(p.results[0], sc(1), now)).toMatchObject({ state: 'current', fields: true });
    expect(resultStatus(p.results[1], sc(2), now)).toMatchObject({ state: 'outdated', reason: expect.stringMatching(/inputs changed/) });
    expect(resultStatus(undefined, sc(3), now).state).toBe('unavailable');
    expect(resultStatus(p.results[0], sc(1), { ...now, solver: 'other' })).toMatchObject({ state: 'outdated', reason: expect.stringMatching(/solver build/) });
    expect(resultStatus(p.results[0], sc(1), { ...now, model: 'other' })).toMatchObject({ state: 'outdated', reason: expect.stringMatching(/model version/) });
    const noFields = { ...p.results[0], fields: undefined };
    expect(resultStatus(noFields, sc(1), now)).toMatchObject({ state: 'current', fields: false, reason: expect.stringMatching(/without fields/) });
    const unknown = { ...p.results[0], build: { solver: null, model: null } };
    expect(resultStatus(unknown, sc(1), now).state).toBe('outdated');
  });

  it('is never current when the saved or the current solver or model identifier is missing', async () => {
    const st = await state();
    const o = readProjectFile(writeProject(st, { fields: true }));
    if (o.version !== 2) throw new Error('version');
    const p = o.project, r = p.results[0], inp = p.scenarios[0].inp, now = { solver: st.solver, model: r.build.model };
    expect(resultStatus(r, inp, now).state).toBe('current');   // reference: everything known and equal
    // current identifiers missing (solver file not loadable, model not buildable for these inputs)
    expect(resultStatus(r, inp, { ...now, solver: null })).toMatchObject({ state: 'outdated', reason: expect.stringMatching(/current solver build could not be established/) });
    expect(resultStatus(r, inp, { ...now, model: null })).toMatchObject({ state: 'outdated', reason: expect.stringMatching(/current model version could not be established/) });
    expect(resultStatus(r, inp, { solver: null, model: null }).state).toBe('outdated');
    expect(resultStatus(r, inp, { solver: '', model: '' }).state).toBe('outdated');
    // saved identifiers missing, alone or together with the current ones
    for (const build of [{ solver: null, model: r.build.model }, { solver: r.build.solver, model: null }, { solver: null, model: null }] as const) {
      expect(resultStatus({ ...r, build }, inp, now)).toMatchObject({ state: 'outdated', reason: expect.stringMatching(/not recorded/) });
      expect(resultStatus({ ...r, build }, inp, { solver: null, model: null }).state).toBe('outdated');
    }
    // a file whose result has no build block at all reads as unknown, and is outdated
    const j = JSON.parse(writeProject(st, { fields: false })); delete j.results[0].build;
    const o2 = readProjectFile(JSON.stringify(j));
    if (o2.version !== 2) throw new Error('version');
    expect(resultStatus(o2.project.results[0], inp, now).state).toBe('outdated');
  });

  it('detects every material project change as unsaved, but not view, selection or results', async () => {
    const st = await state();
    const sig = (s: WriteState) => projectSignature(s);
    const base = sig(st);
    expect(sig(structuredClone(st))).toBe(base);
    const changed: [string, (s: WriteState) => void][] = [
      ['project name', (s) => { s.info.project = 'Hall B'; }],
      ['document number', (s) => { s.info.docNo = 'AF-002'; }],
      ['revision', (s) => { s.info.rev = 'C'; }],
      ['revision history', (s) => { s.info.history.push({ rev: 'C', date: '2026-12-21', desc: 'x', by: 'y' }); }],
      ['scenario name', (s) => { s.scenarios[1].name = 'FWU-2 failed'; }],
      ['scenario type', (s) => { s.scenarios[2].type = 'normal'; }],
      ['scenario added', (s) => { s.scenarios.push({ id: 4, name: 'New', type: 'normal', inp: DEFAULT_INPUT }); }],
      ['scenario removed', (s) => { s.scenarios.pop(); }],
      ['scenario input', (s) => { s.scenarios[0].inp = { ...DEFAULT_INPUT, supplyT: 20 }; }],
      ['failure helper result', (s) => { s.scenarios[1].worst = []; }],
      ['grid', (s) => { s.settings.grid = 'quick'; }],
      ['fine grid allowed', (s) => { s.settings.allowFine = false; }],
      ['airflow basis', (s) => { s.settings.flowBasis = 'dT'; }],
      ['units', (s) => { s.settings.units = 'SI'; }],
      ['input level', (s) => { s.settings.inputLevel = 'advanced'; }],
      ['assessment margins', (s) => { s.analysis = { margins: { thermal: 3, airflow: 0.05 } }; }],
      ['export history', (s) => { s.exports.push({ ...s.exports[0], at: '2026-12-21T09:00:00.000Z', kind: 'csv' }); }],
    ];
    for (const [what, f] of changed) { const s = structuredClone(st); f(s); expect(sig(s), what).not.toBe(base); }
    const same: [string, (s: WriteState) => void][] = [
      ['view', (s) => { s.settings.view = { view: 'plan', field: 'T', zCut: 0.5 }; }],
      ['active scenario', (s) => { s.settings.active = 1; }],
      ['comparison selection', (s) => { s.settings.compare = []; }],
      ['results', (s) => { s.results = []; }],
      ['result attached to a scenario', (s) => { (s.scenarios[0] as any).rec = rec; (s.scenarios[1] as any).saved = { at: 'x' }; }],
    ];
    for (const [what, f] of same) { const s = structuredClone(st); f(s); expect(sig(s), what).toBe(base); }
  });

  it('version 1 files still open as one scenario\'s inputs and grid', () => {
    const v1 = projectJson({ ...DEFAULT_INPUT, rackKW: { 'R2-05': 30 } }, 'standard');
    const o = readProjectFile(v1);
    expect(o.version).toBe(1);
    if (o.version !== 1) return;
    expect(o.mode).toBe('standard');
    expect(o.input.rackKW).toEqual({ 'R2-05': 30 });
    const legacy = readProjectFile(JSON.stringify({ app: 'oenergylab-airflow-simulation', saved: '2026-01-01', mode: 'quick', input: { rows: 4, racksPerRow: 10 } }));
    expect(legacy.version).toBe(1);
  });

  it('rejects foreign and newer files, drops damaged entries and lists them', async () => {
    expect(() => readProjectFile('not json')).toThrow(/Not a JSON file/);
    expect(() => readProjectFile(JSON.stringify({ app: 'other', version: 2 }))).toThrow(/Not a Data Hall/);
    expect(() => readProjectFile(JSON.stringify({ app: 'oenergylab-airflow-simulation', version: 3, scenarios: [] }))).toThrow(/newer version/);
    const p = JSON.parse(writeProject(await state(), { fields: true })) as ProjectV2;
    (p.scenarios as unknown[]).push({ id: 1, name: 'duplicate id', type: 'normal', inp: {} }, null);
    (p.results as unknown[]).push({ scenario: 99, input: {}, summary: {}, calc: {} });
    p.results[0].fields!.arrays.T = p.results[0].fields!.arrays.T.slice(0, 100);   // damaged field
    const o = readProjectFile(JSON.stringify(p));
    if (o.version !== 2) throw new Error('version');
    expect(o.project.scenarios).toHaveLength(3);
    expect(o.dropped).toHaveLength(3);
    expect(() => decodeRun(o.project.results[0].fields!)).toThrow();   // the app then keeps the summary only
  });

  it('unknown input keys are dropped and enumerations checked, as for version 1', async () => {
    const p = JSON.parse(writeProject(await state(), { fields: false }));
    p.scenarios[0].inp = { ...p.scenarios[0].inp, containment: 'tent', secret: 'x', rows: 6 };
    const o = readProjectFile(JSON.stringify(p));
    if (o.version !== 2) throw new Error('version');
    const inp = o.project.scenarios[0].inp as unknown as Record<string, unknown>;
    expect(inp.containment).toBe(DEFAULT_INPUT.containment);
    expect(inp.secret).toBeUndefined();
    expect(inp.rows).toBe(6);
  });

  it('encodes any float64 values exactly, including NaN and infinities', () => {
    const r = { ...result, T: new Float64Array([1.1, NaN, Infinity, -0, 1e-300, ...result.T.slice(5)]) };
    expect(Array.from(decodeRun(encodeRun(r)).T.slice(0, 5))).toEqual([1.1, NaN, Infinity, -0, 1e-300]);
  });
});
