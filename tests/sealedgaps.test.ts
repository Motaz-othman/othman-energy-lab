// Unit limits, sealed containment and pressure-driven rack gaps (final numerical review, 2026-12-18).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WASI, File, OpenFile, ConsoleStdout, PreopenDirectory } from '@bjorn3/browser_wasi_shim';
import { buildModel, checkInput, DEFAULT_INPUT, LEAK_FRACTION, BLANK_FRACTION, GAP_AREA, GAP_CD, type HallInput } from '../src/lib/airflowsim/ffdmodel';
import { runSolver, modelRunOptions, type FfdExports, type RunOptions } from '../src/lib/airflowsim/ffdrunner';
import { gapSpec } from '../src/lib/airflowsim/servers';
import { gapSummary, summarise } from '../src/lib/airflowsim/field';
import { readProject } from '../src/lib/airflowsim/exports';

const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const small: HallInput = { ...DEFAULT_INPUT, autoSize: false, L: 12, W: 9, H: 3.5, rows: 2, racksPerRow: 5, pRackKW: 6, unitsRun: 2, unitsStandby: 1, qUnit: 2.5, fwTop: 2.8 };

async function solve(inp: HallInput, steps: number, over: (o: RunOptions) => RunOptions = (o) => o) {
  const m = buildModel(inp, 'quick');
  const enc = new TextEncoder();
  const dir = new PreopenDirectory('.', new Map(Object.entries(m.files).map(([n, t]) => [n, new File(enc.encode(t))])));
  const wasi = new WASI([], [], [new OpenFile(new File([])), ConsoleStdout.lineBuffered(() => {}), ConsoleStdout.lineBuffered(() => {}), dir], { debug: false });
  const inst = await WebAssembly.instantiate(await WebAssembly.compile(readFileSync('public/airflow/ffd.wasm')), { wasi_snapshot_preview1: wasi.wasiImport } as WebAssembly.Imports);
  wasi.initialize(inst as never);
  const x = inst.exports as unknown as FfdExports;
  expect(x.ffd_init()).toBe(0);
  const res = await runSolver(x, over({ ...modelRunOptions(m), maxSteps: steps }));
  x.ffd_free();
  return { m, res };
}

describe('fan wall unit limits', () => {
  it('no unit maximum airflow or capacity unless the engineer enters one', () => {
    expect(DEFAULT_INPUT.qMax).toBeNull();
    expect(DEFAULT_INPUT.capKW).toBeNull();
    const m = buildModel(DEFAULT_INPUT, 'quick');
    expect(m.capped).toBe(false);
    expect(m.qEach).toBe(DEFAULT_INPUT.qUnit);
  });

  it('an entered maximum limits the delivered airflow; requested and delivered are both reported', () => {
    const m = buildModel({ ...DEFAULT_INPUT, qMax: 6 }, 'quick');
    expect(m.capped).toBe(true);
    expect(m.qWant).toBe(DEFAULT_INPUT.qUnit);
    expect(m.qEach).toBe(6);
    expect(m.flow.qSup).toBeCloseTo(6 * m.running, 9);
    expect(m.warnings.join(' ')).toMatch(/requested 10\.00 m³\/s per running unit, delivered 6\.00 m³\/s/);
  });

  it('saved projects keep their limits; files without them get none', () => {
    const file = (input: object) => JSON.stringify({ app: 'oenergylab-airflow-simulation', version: 1, saved: '', mode: 'quick', input });
    const kept = readProject(file({ ...DEFAULT_INPUT, qMax: 12.5, capKW: 150 })).input;
    expect(kept.qMax).toBe(12.5); expect(kept.capKW).toBe(150);
    const { qMax: _q, capKW: _c, ...old } = { ...DEFAULT_INPUT, qMax: 12.5, capKW: 150 };
    const none = readProject(file(old)).input;
    expect(none.qMax).toBeNull(); expect(none.capKW).toBeNull();
  });
});

describe('sealed containment', () => {
  it('zero leakage: impermeable solid panels, no porous faces; rack gaps keep their own level', () => {
    expect(LEAK_FRACTION.sealed).toBe(0);
    const inp = { ...DEFAULT_INPUT, containment: 'cold', leakage: 'sealed' } as HallInput;
    const m = buildModel(inp, 'quick');
    expect(m.sealed).toBe(true);
    expect(m.resist).toHaveLength(0);
    expect(m.leakage.aOpen).toBe(0);
    expect((m.files['hall.cfd'].match(/^Containment$/gm) ?? []).length).toBeGreaterThan(0);
    expect(m.blankLeak).toBe(BLANK_FRACTION.medium);   // not set: the default level, not "sealed"
    expect(buildModel({ ...inp, blanking: 'high' }, 'quick').blankLeak).toBe(BLANK_FRACTION.high);
  });

  it('a fully sealed hot aisle with closed end doors is not yet supported (pressure divergence guard)', () => {
    expect(checkInput({ ...DEFAULT_INPUT, leakage: 'sealed' }).join(' ')).toMatch(/not yet supported by this solver/);
    expect(checkInput({ ...DEFAULT_INPUT, leakage: 'sealed', endDoors: false })).toHaveLength(0);
    expect(checkInput({ ...DEFAULT_INPUT, containment: 'cold', leakage: 'sealed' })).toHaveLength(0);
  });

  it('sealed cold-aisle containment conserves mass and energy', async () => {
    const { res } = await solve({ ...small, containment: 'cold', leakage: 'sealed' }, 600);
    const last = res.history.at(-1)!;
    expect(last.imbalance).toBeLessThan(0.01);
    expect(Math.abs(last.heat - 1)).toBeLessThan(0.02);
    expect(last.contMax!).toBeLessThan(1e-3);
  }, 300000);

  it('project files accept the sealed level', () => {
    const t = JSON.stringify({ app: 'oenergylab-airflow-simulation', version: 1, saved: '', mode: 'quick', input: { ...DEFAULT_INPUT, leakage: 'sealed', rackGaps: 'pressure' } });
    const p = readProject(t).input;
    expect(p.leakage).toBe('sealed'); expect(p.rackGaps).toBe('pressure');
  });
});

describe('pressure-driven rack gaps', () => {
  it('replaces the fixed recirculation share (no double counting); bands carry the rack airflow and the gap area', () => {
    const m = buildModel({ ...small, rackGaps: 'pressure' }, 'quick');
    expect(m.blankLeak).toBe(0);
    expect(m.gap!.share).toBe(GAP_AREA.medium);
    const g = gapSpec(m)!;
    g.racks.forEach((r, n) => {
      expect(r.bands.length).toBeGreaterThanOrEqual(2);
      expect(sum(r.bands.map((b) => b.qs))).toBeCloseTo(m.racks[n].q, 9);
      expect(sum(r.bands.map((b) => b.area))).toBeCloseTo(GAP_AREA.medium * m.input.rackW * m.input.rackH, 9);
    });
  });

  it('zero gap area gives exactly the fixed-flow solution', async () => {
    const inp = { ...small, rackGaps: 'pressure' } as HallInput;
    const zero = await solve(inp, 300, (o) => ({ ...o, gaps: { ...o.gaps!, racks: o.gaps!.racks.map((r) => ({ ...r, bands: r.bands.map((b) => ({ ...b, area: 0 })) })) } }));
    const fixed = await solve(inp, 300, (o) => ({ ...o, gaps: undefined }));
    let d = 0; for (let c = 0; c < zero.res.T.length; c++) d = Math.max(d, Math.abs(zero.res.T[c] - fixed.res.T[c]));
    expect(d).toBeLessThan(1e-9);
  }, 300000);

  it('orifice flow both ways per band, bypass and recirculation reported separately, mass and energy conserved', async () => {
    const { m, res } = await solve({ ...small, rackGaps: 'pressure' }, 1200);
    const last = res.history.at(-1)!;
    expect(last.imbalance).toBeLessThan(0.01);
    expect(Math.abs(last.heat - 1)).toBeLessThan(0.02);
    expect(res.gaps).toHaveLength(m.racks.length);
    let checked = 0;
    for (const r of res.gaps!) for (const b of r.bands) {
      const law = Math.sign(b.dp) * GAP_CD * b.area * Math.sqrt((2 * Math.abs(b.dp)) / m.flow.rho);
      if (Math.abs(b.dp) > 0.1 && b.q > -b.qs) { expect(Math.sign(b.q)).toBe(Math.sign(b.dp)); expect(Math.abs(b.q - law)).toBeLessThan(0.05 * Math.abs(law) + 1e-4); checked++; }
    }
    expect(checked).toBeGreaterThan(0);
    const g = gapSummary(m, res)!;
    expect(g.bypass).toBeGreaterThanOrEqual(0); expect(g.recirc).toBeGreaterThanOrEqual(0);
    expect(g.bypass - g.recirc).toBeCloseTo(sum(res.gaps!.map((r) => r.q)), 9);
    // server intakes include the recirculated air: never below the air in front of the rack
    const s = summarise(m, res);
    s.racks.forEach((k, n) => expect(k.tIn).toBeGreaterThanOrEqual(res.rackTin[n] - 1e-9));
  }, 300000);
});

describe('OpenFOAM export and rack gaps', () => {
  it('the case does not reproduce rack gaps and says so; sealed panels are removed from the mesh', async () => {
    const { openFoamCase } = await import('../src/lib/airflowsim/openfoam');
    const fixed = openFoamCase(buildModel(DEFAULT_INPUT, 'quick'))['README.md'];
    expect(fixed).toMatch(/does \*\*not\*\* reproduce the rack gaps/);
    expect(fixed).toMatch(/Apply the same rise/);
    const gaps = openFoamCase(buildModel({ ...DEFAULT_INPUT, rackGaps: 'pressure' }, 'quick'))['README.md'];
    expect(gaps).toMatch(/This project uses pressure-driven rack gaps/);
    expect(gaps).toMatch(/\*\*no\*\* rack-gap flow/);
    const sealed = openFoamCase(buildModel({ ...DEFAULT_INPUT, containment: 'cold', leakage: 'sealed' }, 'quick'));
    expect(sealed['system/topoSetDict.solids']).toMatch(/\/\/ sealed containment/);
  });
});
