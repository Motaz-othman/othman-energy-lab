// Analysis levels (2026-12-20): grid recommendation that never replaces a chosen grid, the run shown per level, the
// engineering assessment on a genuine production-solver result, OpenFOAM export readiness and export history matching,
// and the level / grid choice / margins in project file version 2 (older files keep their behaviour).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildModel, DEFAULT_INPUT, GRID, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { summarise } from '../src/lib/airflowsim/field';
import { EXAMPLE_FILE, decodeExample } from '../src/lib/airflowsim/example';
import { engineeringAssessment, limitations, marginsOf, dutyObservation, DUTY_NOTE, DEFAULT_MARGINS, ENG_LABEL } from '../src/lib/airflowsim/engineering';
import { RECOMMENDED_GRID, belowRecommendation, gridForLevel, runForLevel, foamExports, readiness, screening, screeningText, LEVEL_NAME } from '../src/lib/airflowsim/levels';
import { writeProject, readProjectFile, inputKey, emptyInfo, projectSignature, type WriteState } from '../src/lib/airflowsim/project';

const raw = gunzipSync(readFileSync(`public/airflow/${EXAMPLE_FILE}`));
const { result } = decodeExample(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const model = buildModel(DEFAULT_INPUT, 'quick'), sum = summarise(model, result);
const run = (inp: HallInput, mode: 'quick' | 'standard' | 'fine', at = '2026-12-20T10:00:00.000Z') => ({ inp, mode, at, model, result, sum });

describe('levels: names and grid recommendation', () => {
  it('three levels with their names; Level 3 is OpenFOAM Handover', () => {
    expect(LEVEL_NAME).toEqual({ 1: 'Preliminary screening', 2: 'Engineering assessment', 3: 'OpenFOAM Handover' });
    expect(RECOMMENDED_GRID).toEqual({ 1: 'quick', 2: 'standard', 3: 'standard' });
  });
  it('the recommendation is only an initial default: a chosen grid is never replaced', () => {
    expect(gridForLevel(2, 'quick', false)).toBe('standard');
    expect(gridForLevel(1, 'standard', false)).toBe('quick');
    for (const lv of [1, 2, 3] as const) for (const g of ['quick', 'standard', 'fine'] as const) expect(gridForLevel(lv, g, true)).toBe(g);
  });
  it('below the recommendation: Quick at Levels 2 and 3 only', () => {
    expect(belowRecommendation(1, 'quick')).toBe(false);
    expect(belowRecommendation(2, 'quick')).toBe(true);
    expect(belowRecommendation(2, 'standard')).toBe(false);
    expect(belowRecommendation(3, 'fine')).toBe(false);
  });
});

describe('levels: the run shown per level', () => {
  const other = { ...DEFAULT_INPUT, pRackKW: 12 };
  const runs = [run(DEFAULT_INPUT, 'quick', '2026-12-20T12:00:00.000Z'), run(other, 'standard'), run(DEFAULT_INPUT, 'standard', '2026-12-20T11:00:00.000Z')];
  it('Level 1: the newest run of these inputs on any grid; never another scenario\'s run', () => {
    expect(runForLevel(runs, DEFAULT_INPUT, 1)).toMatchObject({ run: { mode: 'quick' }, below: false });
    expect(runForLevel(runs, { ...DEFAULT_INPUT, pRackKW: 9 }, 1).run).toBeNull();
  });
  it('Level 2: the newest run on the recommended grid or finer, else the newest run marked below', () => {
    expect(runForLevel(runs, DEFAULT_INPUT, 2)).toMatchObject({ run: { mode: 'standard' }, below: false });
    expect(runForLevel(runs.slice(0, 1), DEFAULT_INPUT, 2)).toMatchObject({ run: { mode: 'quick' }, below: true });
  });
});

describe('engineering assessment on a genuine production-solver result (worked example)', () => {
  const e = engineeringAssessment(model, result, sum, DEFAULT_MARGINS);
  it('seven items; capacity not assessed without a unit capacity, so never an overall PASS', () => {
    expect(e.items.map((x) => x.label)).toEqual(['Cooling capacity', 'Airflow sufficiency', 'Thermal compliance', 'Airflow distribution', 'Recirculation and bypass', 'Equipment failure', 'Convergence & conservation']);
    expect(e.items[0].status).toBe('na');
    expect(e.overall).not.toBe('pass');
    expect(e.reliable).toBe(true);
  });
  it('Convergence & conservation passes on the converged run and states that the time-step sensitivity is not assessed', () => {
    const n = e.items.find((x) => x.key === 'numerical')!;
    expect(n.label).toBe(ENG_LABEL.numerical);
    expect(n.status).toBe('pass');
    expect(n.finding).toMatch(/time-step sensitivity not assessed/);
  });
  it('the assessment reads the run only: the simulated values are not changed', () => {
    const before = JSON.stringify(sum.res);
    engineeringAssessment(model, result, sum, marginsOf({ thermal: 5 }));
    expect(JSON.stringify(sum.res)).toBe(before);
  });
  it('the negative rack pressure difference of the worked example is a distribution CHECK with its location', () => {
    const d = e.items.find((x) => x.key === 'distribution')!;
    expect(sum.lowDP.length).toBeGreaterThan(0);
    expect(d.status).toBe('check');
    expect(d.location).toMatch(/row/);
  });
});

describe('OpenFOAM Handover: readiness and export history', () => {
  it('ready with the consistency check; note for pressure-driven rack gaps; input errors first', () => {
    expect(readiness(model, [])).toEqual({ state: 'ready', text: 'Ready · check passes' });
    expect(readiness(buildModel({ ...DEFAULT_INPUT, rackGaps: 'pressure' }, 'quick'), []).state).toBe('note');
    expect(readiness(model, ['Rows: 1 to 30.']).state).toBe('invalid');
    expect(readiness(null, []).state).toBe('invalid');
  });
  it('exports of a scenario, newest first, marked whether they still match its inputs', () => {
    const k = inputKey(DEFAULT_INPUT, 'standard');
    const log = [
      { at: '2026-12-20T10:00:00.000Z', kind: 'openfoam', file: 'a.zip', scenario: 1, scenarioName: 'Base', grid: 'standard' as const, inputKey: k },
      { at: '2026-12-20T11:00:00.000Z', kind: 'csv', file: 'b.csv', scenario: 1, scenarioName: 'Base', grid: 'standard' as const, inputKey: k },
      { at: '2026-12-20T12:00:00.000Z', kind: 'openfoam', file: 'c.zip', scenario: 2, scenarioName: 'Other', grid: 'quick' as const, inputKey: 'x' },
      { at: '2026-12-20T13:00:00.000Z', kind: 'openfoam', file: 'd.zip', scenario: 1, scenarioName: 'Base', grid: 'quick' as const, inputKey: inputKey({ ...DEFAULT_INPUT, pRackKW: 12 }, 'quick') },
    ];
    const ex = foamExports(log, 1, DEFAULT_INPUT);
    expect(ex.map((x) => [x.file, x.matches])).toEqual([['d.zip', false], ['a.zip', true]]);
  });
});

describe('project file version 2: level, grid choice and assessment margins', () => {
  const st = (): WriteState => ({
    info: emptyInfo(), settings: { units: 'SI', inputLevel: 'advanced', grid: 'quick', allowFine: false, flowBasis: 'dT', active: 1, compare: [], level: 2, gridChosen: true },
    analysis: { margins: { ...DEFAULT_MARGINS, thermal: 1.5 } }, scenarios: [{ id: 1, name: 'Base', type: 'normal', inp: DEFAULT_INPUT }], results: [], exports: [], solver: null, grids: GRID,
  });
  it('level, grid choice and margins round-trip', () => {
    const o = readProjectFile(writeProject(st(), { fields: false }));
    if (o.version !== 2) throw new Error('version');
    expect(o.project.settings).toMatchObject({ level: 2, gridChosen: true, grid: 'quick' });
    expect(marginsOf(o.project.analysis.margins).thermal).toBe(1.5);
  });
  it('files saved before the levels open at Level 1 and keep their saved grid', () => {
    const j = JSON.parse(writeProject(st(), { fields: false })); delete j.settings.level; delete j.settings.gridChosen; j.analysis = { margins: null };
    const o = readProjectFile(JSON.stringify(j));
    if (o.version !== 2) throw new Error('version');
    expect(o.project.settings).toMatchObject({ level: 1, gridChosen: true });
    expect(marginsOf(o.project.analysis.margins)).toEqual(DEFAULT_MARGINS);
  });
  it('an invalid level reads as Level 1; out-of-range margins fall back to the defaults in the assessment', () => {
    const j = JSON.parse(writeProject(st(), { fields: false })); j.settings.level = 7; j.analysis.margins = { thermal: 50, airflow: 0.1 };
    const o = readProjectFile(JSON.stringify(j));
    if (o.version !== 2) throw new Error('version');
    expect(o.project.settings.level).toBe(1);
    expect(marginsOf(o.project.analysis.margins)).toEqual({ ...DEFAULT_MARGINS, airflow: 0.1 });
  });
  it('a margin change is an unsaved project change; switching level is not', () => {
    const a = st(), sig = projectSignature(a);
    expect(projectSignature({ ...a, analysis: { margins: { ...DEFAULT_MARGINS, thermal: 3 } } })).not.toBe(sig);
    expect(projectSignature({ ...a, settings: { ...a.settings, level: 3 } })).toBe(sig);
  });
});

describe('Level 1 screening status (analysis record and panel share it)', () => {
  it('overall is the worst of thermal, pressure and numerical, not the thermal verdict alone', () => {
    const x = screening({ inp: DEFAULT_INPUT, model, result, sum });
    expect(x.thermal.s).toBe('PASS');
    expect(x.pressure.s).toBe('CHECK');          // worked example: negative rack pressure difference at 11 racks
    expect(x.numerical.s).toBe('PASS');
    expect(x.overall).toEqual({ s: 'CHECK', c: 'warn' });
    expect(screeningText(x)).toBe('Thermal PASS · Pressure CHECK · Numerical PASS');
  });
  it('a numerical failure makes the overall CHECK even when thermal passes', () => {
    const bad = { ...result, converged: false, history: result.history.map((h: { heat: number }) => ({ ...h, heat: 0.9 })) };
    const x = screening({ inp: DEFAULT_INPUT, model, result: bad, sum });
    expect(x.thermal.s).toBe('PASS');
    expect(x.numerical.s).toBe('CHECK');
    expect(x.overall.s).not.toBe('PASS');
  });
  it('a thermal failure makes the overall FAIL', () => {
    const hot = { ...sum, servers: sum.servers.map((s: { tIn: number }) => ({ ...s, tIn: 40 })) };
    expect(screening({ inp: DEFAULT_INPUT, model, result, sum: hot }).overall).toEqual({ s: 'FAIL', c: 'bad' });
  });
  it('without containment the pressure check is N/A and does not decide the overall', () => {
    const x = screening({ inp: { ...DEFAULT_INPUT, containment: 'none' }, model, result, sum: { ...sum, lowDP: [] } });
    expect(x.pressure.s).toBe('N/A');
    expect(x.overall.s).toBe('PASS');
  });
});

describe('Level 2 limitations for the engineering decision', () => {
  const e = engineeringAssessment(model, result, sum, DEFAULT_MARGINS);
  const l = limitations(e);
  it('missing cooling capacity is stated as not assessed, and that the overall cannot be PASS without it', () => {
    expect(e.items.find((x) => x.key === 'capacity')!.status).toBe('na');
    expect(l[0]).toMatch(/^Cooling capacity not assessed: unit capacity not entered\. Overall cannot be PASS without it\./);
  });
  it('convergence is not presented as physical validation or numerical independence', () => {
    const n = e.items.find((x) => x.key === 'numerical')!;
    expect(n.finding).toMatch(/not physical validation/);
    expect(n.uncertainty).toMatch(/neither physical validation nor proof of grid or time-step independence/);
    expect(l.join(' ')).toMatch(/numerical check only: not physical validation, and not grid or time-step independence/);
  });
  it('other unassessed items, a coarse grid and an unreliable result are listed', () => {
    expect(l.some((t) => t.startsWith('Equipment failure not assessed'))).toBe(true);
    expect(limitations(e, true).some((t) => /coarser than recommended/.test(t))).toBe(true);
    expect(limitations({ ...e, reliable: false }).some((t) => /criteria not met/.test(t))).toBe(true);
  });
});

describe('fan wall duty observation: unit failure in Match demand without a unit maximum (text only)', () => {
  const demand = { ...DEFAULT_INPUT, fanControl: 'demand' as const, unitFail: 'none' as const, unitsOff: [0, 1] };
  it('given only when Match demand raises the remaining units and no unit maximum is entered', () => {
    expect(dutyObservation(buildModel(demand, 'quick'))).toBe(DUTY_NOTE);
    expect(DUTY_NOTE).toBe('Required airflow assumes the remaining fan wall units can deliver the calculated duty. Confirm against the equipment selection and operating limits.');
    expect(dutyObservation(buildModel({ ...demand, qMax: 20 }, 'quick'))).toBeNull();                  // maximum entered
    expect(dutyObservation(buildModel({ ...demand, fanControl: 'fixed' }, 'quick'))).toBeNull();      // fixed airflow per unit
    expect(dutyObservation(buildModel({ ...demand, unitsOff: [] }, 'quick'))).toBeNull();             // no failure
  });
  it('attached to Equipment failure without changing any status, finding or threshold', () => {
    const m1 = buildModel(demand, 'quick'), m2 = buildModel({ ...demand, qMax: 1000 }, 'quick');      // a maximum that never applies
    expect(m1.qEach).toBe(m2.qEach);
    const s1 = summarise(m1, result), e1 = engineeringAssessment(m1, result, s1), e2 = engineeringAssessment(m2, result, summarise(m2, result));
    expect(e1.items.find((x) => x.key === 'failure')!.observation).toBe(DUTY_NOTE);
    expect(e2.items.find((x) => x.key === 'failure')!.observation).toBeUndefined();
    expect(e1.items.map(({ observation: _o, ...x }) => x)).toEqual(e2.items);
    expect(e1.overall).toBe(e2.overall);
  });
});

describe('interface source: tooltip keys and input identifiers', () => {
  const src = readFileSync('src/components/AirflowSim.jsx', 'utf8');
  it('no duplicate tooltip key (a later key silently replaced the first); the two airflow margins have their own', () => {
    const t = src.slice(src.indexOf('const TIPS = {'), src.indexOf('\n};', src.indexOf('const TIPS = {')));
    const keys = [...t.matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(40);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
    expect(keys).toContain('Demand airflow margin');
    expect(keys).toContain('Assessment airflow margin');
    expect(keys).not.toContain('Airflow margin');
  });
  it('no duplicate literal input identifier; Relative humidity is not aRh', () => {
    const ids = [...src.matchAll(/\bid="([^"]+)"/g), ...src.matchAll(/\['(a[A-Z][\w-]*)', /g)].map((m) => m[1]);
    expect(ids.filter((k, i) => ids.indexOf(k) !== i)).toEqual([]);
    expect(src).toMatch(/<PlainR id="aHum" label="Relative humidity"/);
  });
});
