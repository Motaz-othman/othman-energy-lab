// Data Hall Airflow Simulation: React island. Inputs (left), plan/section map (centre), results (right).
// Every result comes from the FFD simulation (src/lib/airflowsim), run in a Web Worker; SI inside, I-P at the edges.
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_INPUT, GRID, buildModel, checkInput } from '../lib/airflowsim/ffdmodel';
import { modelRunOptions } from '../lib/airflowsim/ffdrunner';
import { runFfd, FfdCancelled } from '../lib/airflowsim/ffdclient';
import { makeField, summarise, CSS_GRADIENT, T_LO, T_HI, sampleT, sampleVel } from '../lib/airflowsim/field';
import { CLASSES, flowCheck, rciRating } from '../lib/airflowsim/metrics';
import { UNITS } from '../lib/airflowsim/units';
import { VALIDATION } from '../lib/airflowsim/validation';
import { stl, csv, projectJson, readProject } from '../lib/airflowsim/exports';
import { openFoamCase } from '../lib/airflowsim/openfoam';
import { drawView, viewHeight, viewGeom, pick } from './airflowDraw.js';
import './airflow.css';

const Hall3D = lazy(() => import('./Airflow3D.jsx'));   // three.js loads only when the 3D tab opens

const DISCLAIMER = 'Screening model – verify detailed design with full CFD.';
// reports carry this until the validation (docs/airflow-simulation-validation.md) is published
const REPORT_NOTE = VALIDATION ? DISCLAIMER : 'Screening model – not yet validated. Verify detailed design with full CFD.';
/** Automatic checks on every run: energy balance (heat carried by the returns vs rack heat) and mass balance
 *  (supply vs return airflow), each pass/fail at 2 %. */
const CHECK_TOL = 0.02;
const checks = (h) => h ? [
  { name: 'Energy balance', v: h.heat, text: `returns carry ${pct(h.heat, 1)} of the rack heat`, ok: Math.abs(h.heat - 1) <= CHECK_TOL },
  { name: 'Mass balance', v: h.imbalance, text: `supply vs return airflow differ by ${pct(h.imbalance, 2)}`, ok: h.imbalance <= CHECK_TOL },
] : [];
const MODES = [['quick', 'Quick'], ['standard', 'Standard'], ['fine', 'Fine']];
const CONT = [['none', 'No containment'], ['cold', 'Cold-aisle'], ['hot', 'Hot-aisle']];
const CONT_SHORT = { none: 'None', cold: 'Cold-aisle', hot: 'Hot-aisle' };
const DEC = { SI: { L: 2, T: 1, dT: 1, Q: 2, V: 2, P: 1 }, IP: { L: 1, T: 1, dT: 1, Q: 0, V: 0, P: 1 } };
const keyOf = (inp, mode) => JSON.stringify(inp) + '|' + mode;
const fmtN = (v, d) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
const pct = (v, d = 0) => (Number.isFinite(v) ? `${fmtN(v * 100, d)} %` : '–');

function wasmUrl() { return new URL('../../airflow/ffd.wasm', location.href).href; }

export default function AirflowSim() {
  const [sys, setSys] = useState('SI');
  const [inp, setInp] = useState(DEFAULT_INPUT);
  const [mode, setMode] = useState('quick');
  const [busy, setBusy] = useState(null);          // { label, prog, maxSteps, started }
  const [runs, setRuns] = useState([]);            // newest first: { key, inp, mode, model, result, field, sum }
  const [compare, setCompare] = useState(null);    // { mode, inpKey, rows: [{ cont, rec }] }
  const [view, setView] = useState('plan');
  const [zCut, setZCut] = useState(1.2);
  const [sCut, setSCut] = useState(null);
  const [eCut, setECut] = useState(null);
  const [vec, setVec] = useState(0);
  const [gridChk, setGridChk] = useState(null);
  const [allowFine, setAllowFine] = useState(false);
  const [flowBasis, setFlowBasis] = useState('dT');   // rack airflow from the server ΔT, or entered per kW
  const [err, setErr] = useState('');
  const handle = useRef(null), stopAll = useRef(false);

  const U = (q) => UNITS[sys][q];
  const T = (c) => U('T').fromSI(c), fT = (c, d = 1) => `${fmtN(T(c), d)} ${U('T').label}`;
  const fdT = (k, d = 1) => `${fmtN(U('dT').fromSI(k), d)} ${U('dT').label}`;
  const fQ = (q) => `${fmtN(U('Q').fromSI(q), DEC[sys].Q)} ${U('Q').label}`;
  const fV = (v) => `${fmtN(U('V').fromSI(v), sys === 'SI' ? 2 : 0)} ${U('V').label}`;
  const fL = (m, d = DEC[sys].L) => `${fmtN(U('L').fromSI(m), d)} ${U('L').label}`;

  const set = (k) => (v) => setInp((o) => ({ ...o, [k]: v }));
  const problems = useMemo(() => checkInput(inp), [inp]);
  const preview = useMemo(() => { try { return buildModel(inp, 'quick'); } catch { return null; } }, [inp]);
  const counts = useMemo(() => Object.fromEntries(MODES.map(([m]) => { try { return [m, buildModel(inp, m).cells]; } catch { return [m, 0]; } })), [inp]);
  const flow = useMemo(() => { try { return flowCheck({ racks: inp.rows * inp.racksPerRow, pRackW: inp.pRackKW * 1000, dTserverK: inp.dT, unitsRunning: inp.unitsRun, qUnit: inp.qUnit, tSupC: inp.tSup, altM: inp.altitude }); } catch { return null; } }, [inp]);

  // the run shown: same inputs (this grid mode first, then any), else the latest run marked as out of date
  const exact = runs.find((r) => r.key === keyOf(inp, mode)) || runs.find((r) => JSON.stringify(r.inp) === JSON.stringify(inp));
  const rec = exact || runs[0] || null;
  const stale = rec && !exact;
  const model = rec && !stale ? rec.model : preview || rec?.model;
  const lim = CLASSES[(rec?.inp || inp).cls];

  // Runs: one or more jobs, each in its own Web Worker. Independent runs (scenario compare, grid check) go in
  // parallel on machines with 4+ cores; the solver itself is single-threaded (no SharedArrayBuffer, no COOP/COEP).
  async function simulateMany(specs, label) {
    const started = performance.now();
    const models = specs.map((sp) => buildModel(sp.inp, sp.mode));
    setBusy({ label, started, jobs: specs.map((sp, n) => ({ name: sp.name, prog: null, hist: [], maxSteps: models[n].maxSteps, model: models[n], done: false })) });
    const upd = (n, f) => setBusy((b) => (b ? { ...b, jobs: b.jobs.map((j, k) => (k === n ? f(j) : j)) } : b));
    handle.current = [];
    const one = async (n) => {
      const sp = specs[n], m = models[n], t0 = performance.now();
      if (stopAll.current) throw new FfdCancelled();
      const h = runFfd({ wasmUrl: wasmUrl(), files: m.files, options: modelRunOptions(m) }, (pr) => upd(n, (j) => ({ ...j, prog: pr, hist: [...j.hist, pr] })));
      handle.current.push(h);
      const result = await h.result;
      upd(n, (j) => ({ ...j, done: true }));
      const r = { key: keyOf(sp.inp, sp.mode), inp: sp.inp, mode: sp.mode, model: m, result, field: makeField(m, result), sum: summarise(m, result), wall: performance.now() - t0 };
      setRuns((list) => [r, ...list.filter((x) => x.key !== r.key)].slice(0, 8));
      return r;
    };
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
    const width = cores >= 4 ? Math.min(specs.length, cores - 1) : 1;
    const out = new Array(specs.length);
    let next = 0;
    await Promise.all(Array.from({ length: width }, async () => { while (next < specs.length) { const n = next++; out[n] = await one(n); } }));
    return out;
  }
  async function guarded(fn) {
    setErr(''); stopAll.current = false;
    try { await fn(); }
    catch (e) { if (!(e instanceof FfdCancelled)) setErr(e.message || String(e)); }
    finally { setBusy(null); handle.current = null; }
  }
  const onRun = () => guarded(() => simulateMany([{ inp, mode, name: 'Run' }], 'Simulating'));
  const onCompare = () => guarded(async () => {
    const rs = await simulateMany(CONT.map(([c]) => ({ inp: { ...inp, containment: c }, mode, name: CONT_SHORT[c] })), 'Comparing containment');
    setCompare({ mode, rows: CONT.map(([c], n) => ({ cont: c, rec: rs[n] })) });
  });
  const onGrid = () => guarded(async () => {
    const [q, f] = await simulateMany([{ inp, mode: 'quick', name: 'Quick' }, { inp, mode: 'fine', name: 'Fine' }], 'Grid check');
    const d = q.sum.racks.map((r, n) => Math.abs(r.tIn - f.sum.racks[n].tIn));
    setGridChk({ inp: JSON.stringify(inp), q, f, dMax: f.sum.res.maxInlet - q.sum.res.maxInlet, dRack: Math.max(...d) });
  });
  const onStop = () => handle.current?.forEach((h) => h.stop());
  const onCancel = () => { stopAll.current = true; handle.current?.forEach((h) => h.cancel()); };

  // section position: default through the worst rack, along the rows
  const geomSec = model ? viewGeom(model, 'section', 0) : null;
  const secRange = model ? (geomSec.cutAxis === 'x' ? model.Lx : model.Ly) : 1;
  const secDefault = useMemo(() => {
    if (!model) return 0;
    const ax = model.input.orientation === 'perpendicular' ? 'x' : 'y';
    const w = rec && !stale && rec.sum.res.worst ? model.racks.find((r) => r.id === rec.sum.res.worst.id) : model.racks[Math.floor(model.racks.length / 2)];
    return w ? (w.box[ax + '0'] + w.box[ax + '1']) / 2 : secRange / 2;
  }, [model, rec, stale, secRange]);
  const elRange = model ? (viewGeom(model, 'elevation', 0).cutAxis === 'y' ? model.Ly : model.Lx) : 1;
  const elDefault = useMemo(() => {
    if (!model) return 0;
    // in the aisle just in front of the hottest rack (or the middle rack before a run)
    const w = rec && !stale && rec.sum.res.worst ? model.racks.find((r) => r.id === rec.sum.res.worst.id) : model.racks[Math.floor(model.racks.length / 2)];
    if (!w) return elRange / 2;
    const b = w.box, f = w.facing;
    const v = f === '-y' ? b.y0 - 0.3 : f === '+y' ? b.y1 + 0.3 : f === '-x' ? b.x0 - 0.3 : b.x1 + 0.3;
    return Math.max(0.1, Math.min(elRange - 0.1, v));
  }, [model, rec, stale, elRange]);
  const cut = view === 'plan' || view === '3d' ? zCut : view === 'section' ? Math.min(secRange, sCut ?? secDefault) : Math.min(elRange, eCut ?? elDefault);

  const stamp = () => new Date().toISOString().slice(0, 10);
  const save = (text, name, type) => window.downloadBlob && window.downloadBlob(new Blob([text], { type }), name);
  const cadModel = () => (rec && !stale ? rec.model : preview);
  const exportFoam = async () => {
    const m = cadModel(); if (!m) return;
    const JSZip = (await import('jszip')).default, zip = new JSZip(), dir = zip.folder('airflow-simulation-openfoam');
    for (const [n, t] of Object.entries(openFoamCase(m))) dir.file(n, t, n.startsWith('Allr') || n === 'Allclean' ? { unixPermissions: '755' } : undefined);
    dir.file('constant/triSurface/hall.stl', stl(m));
    const blob = await zip.generateAsync({ type: 'blob', platform: 'UNIX' });
    window.downloadBlob && window.downloadBlob(blob, `airflow-simulation-openfoam-${stamp()}.zip`);
  };
  const exportStl = () => { const m = cadModel(); m && save(stl(m), `airflow-simulation-geometry-${stamp()}.stl`, 'model/stl'); };
  const exportCsv = () => { const m = cadModel(); m && save(csv(m, rec && !stale ? rec.result.rackTin : undefined), `airflow-simulation-model-${stamp()}.csv`, 'text/csv'); };
  const saveProject = () => save(projectJson(inp, mode), `airflow-simulation-project-${stamp()}.json`, 'application/json');
  const openProject = (file) => file && file.text().then((t) => { try { const p = readProject(t); setInp(p.input); setMode(p.mode); setErr(''); } catch (e) { setErr(e.message); } });
  const exportXlsx = () => rec && !stale && window.xlsxBlob && window.downloadBlob(window.xlsxBlob(sheets(rec, sys)), `airflow-simulation-report-${stamp()}.xlsx`);
  const exportPdf = () => rec && !stale && openReport(rec, sys);

  const elapsed = busy ? Math.max(0, ...busy.jobs.map((j) => (j.prog?.ms ?? 0) / 1000)) : 0;
  const frac = busy ? busy.jobs.reduce((a, j) => a + (j.done ? 1 : j.prog ? Math.min(1, j.prog.steps / j.maxSteps) : 0), 0) / busy.jobs.length : 0;
  const job = busy ? busy.jobs.find((j) => !j.done) || busy.jobs[busy.jobs.length - 1] : null;

  return (
    <div className="af">
      {/* ---------------- inputs ---------------- */}
      <div className="incol af-in">
        <div className="af-colhead"><b>Inputs</b>
          <span className="af-units" role="group" aria-label="Units">
            {['SI', 'IP'].map((s) => <button key={s} type="button" aria-pressed={sys === s} onClick={() => setSys(s)}>{s === 'SI' ? 'SI' : 'I-P'}</button>)}
          </span>
        </div>
        <div className="af-card">
          <h2>Hall</h2>
          <div className="af-row">
            <Num sys={sys} id="aL" label="Length" q="L" v={inp.L} on={set('L')} />
            <Num sys={sys} id="aW" label="Width" q="L" v={inp.W} on={set('W')} />
          </div>
          <div className="af-row">
            <Num sys={sys} id="aH" label="Ceiling height" q="L" v={inp.H} on={set('H')} />
            <Sel id="aPl" label="Ceiling return plenum" v={inp.plenum ? 'y' : 'n'} on={(v) => set('plenum')(v === 'y')} opts={[['y', 'Yes'], ['n', 'No']]} />
          </div>
          <Num sys={sys} id="aAlt" label="Site altitude" q="L" v={inp.altitude} on={set('altitude')} />

          <h2>IT racks</h2>
          <div className="af-row">
            <Int id="aRows" label="Rows" v={inp.rows} on={set('rows')} />
            <Int id="aRpr" label="Racks per row" v={inp.racksPerRow} on={set('racksPerRow')} />
          </div>
          <div className="af-row3">
            <Num sys={sys} id="aRw" label="Rack width" q="L" v={inp.rackW} on={set('rackW')} />
            <Num sys={sys} id="aRd" label="Depth" q="L" v={inp.rackD} on={set('rackD')} />
            <Num sys={sys} id="aRh" label="Height" q="L" v={inp.rackH} on={set('rackH')} />
          </div>
          <div className="af-row">
            <Num sys={sys} id="aP" label="Load per rack" q="P" v={inp.pRackKW} on={set('pRackKW')} />
            <Num sys={sys} id="aDT" label="Server air ΔT" q="dT" v={inp.dT} on={set('dT')} />
          </div>
          <Sel id="aOr" label="Rows relative to the fan wall" v={inp.orientation} on={set('orientation')} opts={[['perpendicular', 'Perpendicular'], ['parallel', 'Parallel']]} />
          <div className="af-row">
            <Num sys={sys} id="aCa" label="Cold aisle width" q="L" v={inp.coldAisle} on={set('coldAisle')} />
            <Num sys={sys} id="aHa" label="Hot aisle width" q="L" v={inp.hotAisle} on={set('hotAisle')} />
          </div>

          <h2>Fan wall units</h2>
          <Sel id="aFw" label="Fan wall position" v={inp.fanWall} on={set('fanWall')} opts={[['x0', 'End wall (across the width)'], ['y0', 'Side wall (along the length)']]} />
          <div className="af-row">
            <Int id="aUr" label="Running units" v={inp.unitsRun} on={set('unitsRun')} />
            <Int id="aUs" label="Standby units" v={inp.unitsStandby} on={set('unitsStandby')} min={0} />
          </div>
          <div className="af-row">
            <Num sys={sys} id="aQu" label="Airflow per unit" q="Q" v={inp.qUnit} on={set('qUnit')} />
            <Num sys={sys} id="aTs" label="Supply air" q="T" v={inp.tSup} on={set('tSup')} />
          </div>
          <p className="af-sub">Supply opening on the fan wall</p>
          <div className="af-row3">
            <Num sys={sys} id="aFb" label="From" q="L" v={inp.fwBottom} on={set('fwBottom')} />
            <Num sys={sys} id="aFt" label="To" q="L" v={inp.fwTop} on={set('fwTop')} />
            <Num sys={sys} id="aFwW" label="Width" q="L" v={inp.fwWidth} on={set('fwWidth')} empty="full" />
          </div>

          <h2>Airflow management</h2>
          <Sel id="aLk" label="Leakage (blanking, cut-outs, gaps)" v={inp.leakage} on={set('leakage')} opts={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} />
          <div className="af-row">
            <Sel id="aEd" label="End-of-row doors" v={inp.endDoors ? 'y' : 'n'} on={(v) => set('endDoors')(v === 'y')} opts={[['y', 'Yes'], ['n', 'No']]} />
            <Sel id="aCl" label="ASHRAE class" v={inp.cls} on={set('cls')} opts={[['A1', 'A1'], ['A2', 'A2']]} />
          </div>
          <p className="af-note">{inp.cls}: recommended {fT(CLASSES[inp.cls].recMin, 0)}–{fT(CLASSES[inp.cls].recMax, 0)}, allowable {fT(CLASSES[inp.cls].allMin, 0)}–{fT(CLASSES[inp.cls].allMax, 0)} rack inlet.</p>
          <details className="af-adv">
            <summary>Advanced: Fine grid, airflow basis, obstructions, turbulence</summary>
            <Sel id="aFb2" label="Rack airflow from" v={flowBasis} on={setFlowBasis} opts={[['dT', 'Server air ΔT'], ['kw', 'Airflow per kW']]} />
            {flowBasis === 'kw' && flow && <PerKW sys={sys} rho={flow.rho} dT={inp.dT} on={set('dT')} />}
            <div className="af-row">
              <Sel id="aTr" label="Cable trays over rows" v={inp.trays ? 'y' : 'n'} on={(v) => set('trays')(v === 'y')} opts={[['n', 'No'], ['y', 'Yes']]} />
              <Num sys={sys} id="aCol" label="Column grid" q="L" v={inp.columns || null} on={(v) => set('columns')(v || 0)} empty="none" />
            </div>
            <label className="af-chk"><input type="checkbox" checked={allowFine} onChange={(e) => { setAllowFine(e.target.checked); if (!e.target.checked && mode === 'fine') setMode('quick'); }} />
              <span>Fine grid (0.2 m) and grid check<small>Warning: a Fine run can take several minutes (about 6 minutes for the default hall on a laptop).</small></span></label>
            <Sel id="aTu" label="Turbulence model" v={inp.turbulence ?? 'CHEN'} on={set('turbulence')} opts={[['CHEN', 'Chen zero-equation (default)'], ['CONSTANT', 'Constant eddy viscosity']]} />
            <p className="af-note">Columns 0.6 × 0.6 m on the grid you enter, kept clear of the rows and aisles. The return plenum above the ceiling is outside the model.</p>
          </details>
          <button type="button" className="af-link" onClick={() => { setInp(DEFAULT_INPUT); }}>Reset to the worked example</button>
        </div>
      </div>

      {/* ---------------- centre: run bar, containment, map ---------------- */}
      <div className="af-mid">
        <div className="af-runbar">
          <div className="af-seg" role="group" aria-label="Containment">
            {CONT.map(([c, name]) => <button key={c} type="button" aria-pressed={inp.containment === c} onClick={() => set('containment')(c)} disabled={!!busy}>{name}</button>)}
          </div>
          <div className="af-runrow">
            <div className="af-seg af-modes" role="group" aria-label="Grid">
              {MODES.filter(([m]) => m !== 'fine' || allowFine).map(([m, name]) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} disabled={!!busy}>
                {name}<small>{GRID[m].h} m · {counts[m] ? `${(counts[m] / 1000).toFixed(0)}k cells` : '–'}</small></button>)}
            </div>
            {!busy ? <>
              <button type="button" className="af-run" onClick={onRun} disabled={problems.length > 0}>Run simulation</button>
              <button type="button" className="af-btn" onClick={onCompare} disabled={problems.length > 0}>Compare containment</button>
              {allowFine && <button type="button" className="af-btn" onClick={onGrid} disabled={problems.length > 0} title="Runs the Quick and Fine grids and reports the change in rack inlet temperatures">Grid check</button>}
            </> : <>
              <button type="button" className="af-btn" onClick={onStop}>Stop and show</button>
              <button type="button" className="af-btn" onClick={onCancel}>Cancel</button>
            </>}
          </div>
          {flow && <p className="af-pre">Before running: racks need <b>{fQ(flow.qReq)}</b>, running fan wall units supply <b>{fQ(flow.qSup)}</b> (airflow ratio <b>{fmtN(flow.ar, 2)}</b>).
            {flow.ar < 1 && <span className="af-warn"> Less air than the racks draw.</span>}
            {mode === 'fine' && <span> Fine grid: several minutes in the browser.</span>}</p>}
          {problems.length > 0 && <ul className="af-err">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          {err && <p className="af-err" role="alert">Simulation failed: {err}</p>}
          {busy && <div className="af-prog" role="status" aria-live="polite">
            <div className="af-bar"><i style={{ width: `${(frac * 100).toFixed(1)}%` }} /></div>
            {busy.jobs.length === 1
              ? <span>{busy.label} · step {job.prog?.steps ?? 0} of up to {job.maxSteps} · {elapsed.toFixed(0)} s
                {job.prog && Number.isFinite(job.prog.maxInlet) && <> · max inlet {fT(job.prog.maxInlet)} · change {fdT(job.prog.dT, 2)} / 200 steps</>}</span>
              : <span>{busy.label} · {elapsed.toFixed(0)} s · {busy.jobs.map((j) => `${j.name}: ${j.done ? 'done' : j.prog ? `step ${j.prog.steps}` : 'waiting'}`).join(' · ')}</span>}
          </div>}
        </div>

        <div className="af-mapcard">
          <div className="af-maptabs">
            <div className="af-seg" role="tablist" aria-label="View">
              {[['plan', 'Plan'], ['section', 'Section'], ['elevation', 'Elevation'], ['3d', '3D']].map(([v, name]) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}>{name}</button>)}
            </div>
            {view === 'plan' || view === '3d'
              ? <label className="af-slide">Height <input type="range" min="0.3" max="2.2" step="0.1" value={zCut} onChange={(e) => setZCut(+e.target.value)} aria-label="Slice height above the floor" /> <b>{fL(zCut, 1)}</b></label>
              : view === 'section'
                ? <label className="af-slide">Position <input type="range" min="0" max={secRange.toFixed(2)} step="0.1" value={cut} onChange={(e) => setSCut(+e.target.value)} aria-label="Section position along the rows" /> <b>{fL(cut, 1)}</b></label>
                : <label className="af-slide">Position <input type="range" min="0" max={elRange.toFixed(2)} step="0.1" value={cut} onChange={(e) => setECut(+e.target.value)} aria-label="Elevation position across the rows" /> <b>{fL(cut, 1)}</b></label>}
            {view !== '3d' && <label className="af-slide">Vectors <select value={vec} onChange={(e) => setVec(+e.target.value)} aria-label="Velocity vectors">
              <option value="0">Off</option><option value="1">Sparse (1 m)</option><option value="0.5">Dense (0.5 m)</option></select></label>}
          </div>
          {!model ? <p className="af-note af-pad">Fix the inputs to see the hall.</p>
            : view === '3d' ? <Suspense fallback={<p className="af-note af-pad">Loading the 3D view…</p>}><Hall3D model={model} rec={rec && !stale ? rec : null} z={zCut} lim={lim} fT={fT} /></Suspense>
              : <HallMap model={model} rec={rec && !stale ? rec : null} view={view} cut={cut} vec={vec} lim={lim} fT={fT} fL={fL} fV={fV} sys={sys} />}
          <div className="af-legend">
            <span>{fT(T_LO, 0)}</span><i style={{ background: CSS_GRADIENT }} aria-hidden="true" /><span>{fT(T_HI, 0)}</span>
            <span className="af-key"><i className="k-rack" />Rack (front in light blue)</span>
            <span className="af-key"><i className="k-cont" />Containment</span>
            <span className="af-key"><i className="k-ret" />Return</span>
            <span className="af-key"><i className="k-fwu" />Fan wall unit</span>
            {model?.obstructions?.length > 0 && <span className="af-key"><i className="k-obs" />Column / tray</span>}
          </div>
          <p className="af-note af-pad">{view === 'plan' ? `Plan at ${fL(zCut, 1)} above the floor; fan wall on the left. Contour lines every 1 K.` : view === 'section' ? `Section across the rows at ${fL(cut, 1)} from the ${model?.input.orientation === 'perpendicular' ? 'fan wall' : 'hall end'}.` : view === 'elevation' ? `Elevation along the rows at ${fL(cut, 1)}, in the aisle in front of the ${rec && !stale ? 'hottest' : 'middle'} rack by default.` : `3D: drag to orbit, scroll or pinch to zoom; racks coloured by inlet temperature, slice at ${fL(zCut, 1)}.`}
            {stale && ' The map shows the hall for the current inputs; run the simulation to see its temperatures.'}
            {!rec && ' Run the simulation to see the temperatures.'}</p>
        </div>

        <div className="af-card af-cad">
          <h3>Take it to full CFD</h3>
          <p className="af-note">Same model, ready for OpenFOAM or any CFD package; {rec && !stale ? `grid ${rec.mode}` : 'Quick grid'}. Nothing is uploaded.</p>
          <div className="af-cadb">
            <button type="button" data-export="openfoam" onClick={exportFoam} disabled={!cadModel()}>OpenFOAM case (.zip) <em className="af-beta">Beta – not yet tested in OpenFOAM</em></button>
            <button type="button" data-export="stl" onClick={exportStl} disabled={!cadModel()}>Geometry (.stl)</button>
            <button type="button" data-export="csv" onClick={exportCsv} disabled={!cadModel()}>Inputs and boundaries (.csv)</button>
            <button type="button" data-export="json" onClick={saveProject}>Save project (.json)</button>
            <label className="af-open">Open project<input type="file" accept=".json,application/json" onChange={(e) => { openProject(e.target.files[0]); e.target.value = ''; }} /></label>
          </div>
        </div>

        <SolverPanel busy={busy} job={job} rec={rec && !stale ? rec : null} fdT={fdT} />
        {gridChk && <GridCheck g={gridChk} fT={fT} fdT={fdT} stale={gridChk.inp !== JSON.stringify(inp)} />}

        {compare && <CompareTable compare={compare} fT={fT} lim={lim} onShow={(c) => set('containment')(c)} current={inp} />}
      </div>

      {/* ---------------- results ---------------- */}
      <section className="results af-res" aria-label="Results">
        <div className="af-colhead"><b>Results</b>{rec && <span className="af-tag">{CONT_SHORT[rec.inp.containment]} · {rec.mode}</span>}</div>
        {!rec ? <div className="af-card af-empty">
          <p>Run the simulation to see rack inlet temperatures, RCI, RTI, bypass and recirculation.</p>
          <p className="af-note">The Quick grid takes about half a minute. Everything runs in your browser.</p>
          <p className="af-disc">{DISCLAIMER}</p>
        </div> : <Results rec={rec} stale={stale} fT={fT} fdT={fdT} fQ={fQ} onX={exportXlsx} onP={exportPdf} />}
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- inputs */

function Num({ sys, id, label, q, v, on, empty }) {
  const u = UNITS[sys][q], d = DEC[sys][q];
  const [txt, setTxt] = useState(null);
  const shown = txt ?? (v == null ? '' : String(+u.fromSI(v).toFixed(d)));
  return <div className="af-f"><label htmlFor={id}>{label} <span>({u.label})</span></label>
    <input id={id} type="number" inputMode="decimal" step="any" value={shown} placeholder={empty}
      onChange={(e) => { setTxt(e.target.value); const x = parseFloat(e.target.value); if (e.target.value.trim() === '' && empty) on(null); else if (Number.isFinite(x)) on(u.toSI(x)); }}
      onBlur={() => setTxt(null)} /></div>;
}
/** Rack airflow per kW of IT load (L/s or cfm per kW), converted to the equivalent server ΔT = 1 / (ρ · cp · q). */
function PerKW({ sys, rho, dT, on }) {
  const k = sys === 'SI' ? 1000 : 2118.88, lab = sys === 'SI' ? 'L/s per kW' : 'cfm per kW';
  const qkw = 1000 / (rho * 1006 * dT);            // m³/s per kW
  const [txt, setTxt] = useState(null);
  return <div className="af-f"><label htmlFor="aQkw">Rack airflow <span>({lab})</span></label>
    <input id="aQkw" type="number" inputMode="decimal" step="any" value={txt ?? String(+(qkw * k).toFixed(sys === 'SI' ? 1 : 0))}
      onChange={(e) => { setTxt(e.target.value); const x = parseFloat(e.target.value); if (x > 0) on(1000 / (rho * 1006 * (x / k))); }} onBlur={() => setTxt(null)} />
    <p className="af-note">Equivalent server ΔT {dT.toFixed(1)} K.</p></div>;
}
function Int({ id, label, v, on, min = 1 }) {
  const [txt, setTxt] = useState(null);
  return <div className="af-f"><label htmlFor={id}>{label}</label>
    <input id={id} type="number" inputMode="numeric" min={min} step="1" value={txt ?? String(v)}
      onChange={(e) => { setTxt(e.target.value); const x = parseInt(e.target.value, 10); if (Number.isFinite(x)) on(x); }} onBlur={() => setTxt(null)} /></div>;
}
function Sel({ id, label, v, on, opts }) {
  return <div className="af-f"><label htmlFor={id}>{label}</label>
    <select id={id} value={v} onChange={(e) => on(e.target.value)}>{opts.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>;
}

/* ---------------------------------------------------------------- map */

function HallMap({ model, rec, view, cut, vec, lim, fT, fL, fV, sys }) {
  const box = useRef(null), cv = useRef(null), tr = useRef(null);
  const [w, setW] = useState(720);
  const [probe, setProbe] = useState(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.floor(el.clientWidth))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const h = viewHeight(model, view, w);
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tr.current = drawView(ctx, w, h, model, rec, { view, cut, vectors: vec, limits: lim, fmtT: (t) => fT(t, 1), scaleBar: sys === 'SI' ? { len: 5, label: '5 m' } : { len: 6.096, label: '20 ft' } });
  }, [model, rec, view, cut, vec, w, h, lim, sys]);
  const onMove = (e) => {
    if (!rec || !tr.current) return;
    const r = cv.current.getBoundingClientRect(), p = pick(tr.current, e.clientX - r.left, e.clientY - r.top);
    if (!p) { setProbe(null); return; }
    const u = sampleVel(rec.field, p.x, p.y, p.z), g = tr.current.g;
    const a = u ? { x: u[0], y: u[1], z: u[2] } : null;
    setProbe({ x: e.clientX - r.left, y: e.clientY - r.top, t: sampleT(rec.field, p.x, p.y, p.z), sp: u ? Math.hypot(...u) : NaN,
      ang: a ? Math.atan2(-a[g.va], a[g.ha]) : 0, inPlane: a ? Math.hypot(a[g.ha], a[g.va]) : 0 });
  };
  const label = view === 'plan' ? `Plan of the data hall at ${fL(cut, 1)}` : view === 'section' ? 'Section across the rows' : 'Elevation along the rows';
  return <div className="af-map" ref={box}>
    <canvas ref={cv} style={{ width: `${w}px`, height: `${h}px` }} role="img" aria-label={`${label}${rec ? ', coloured by air temperature' : ''}`}
      onPointerMove={onMove} onPointerLeave={() => setProbe(null)} />
    {probe && <span className="af-probe" style={{ left: Math.min(probe.x + 12, w - 150), top: probe.y - 34 }}>{Number.isNaN(probe.t) ? 'rack / panel' : <>{fT(probe.t)} · {fV(probe.sp)}
      {probe.inPlane > 0.02 && <i className="af-dir" style={{ transform: `rotate(${probe.ang}rad)` }} aria-hidden="true">→</i>}</>}</span>}
  </div>;
}

/* ---------------------------------------------------------------- solver panel */

function SolverPanel({ busy, job, rec, fdT }) {
  const hist = busy ? job.hist : rec ? rec.result.history : null;
  const m = busy ? job.model : rec?.model;
  if (!hist || !m) return null;
  const last = hist[hist.length - 1], res = busy ? null : rec.result;
  const flag = busy ? 'running' : res.converged ? 'converged' : 'not converged';
  return <div className="af-card af-solver">
    <div className="af-solhead"><h3>Solver</h3><span className={`af-flag f-${flag.replace(' ', '-')}`}>{flag === 'running' ? 'Running…' : flag === 'converged' ? 'Converged' : 'Not converged'}</span></div>
    <div className="af-solgrid">
      <dl>
        <dt>Mesh</dt><dd>{m.nx} × {m.ny} × {m.nz} = {m.cells.toLocaleString('en-US')} cells</dd>
        <dt>Cell size</dt><dd>{GRID[m.mode].h} m plan, {GRID[m.mode].hz} m vertical (target, non-uniform)</dd>
        <dt>Time step</dt><dd>{m.dt} s, up to {m.maxSteps} steps</dd>
        <dt>Steps</dt><dd>{last ? last.steps : 0}{last ? `, ${fmtN(last.time, 0)} s of air time, ${fmtN(last.ms / 1000, 0)} s to run` : ''}</dd>
        <dt>Criteria</dt><dd>inlet change &lt; 0.1 K over 200 steps, mass imbalance &lt; 1 %, energy balance within 2 %</dd>
        {last && <><dt>Inlet change</dt><dd>{fdT(last.dT, 2)} over the last 200 steps</dd></>}
        {checks(last).map((c) => <Fragment key={c.name}><dt>{c.name}</dt><dd><b className={c.ok ? 'ck-ok' : 'ck-no'}>{c.ok ? 'Pass' : 'Fail'}</b> {c.text} (limit 2 %)</dd></Fragment>)}
      </dl>
      <ConvPlot hist={hist} />
    </div>
  </div>;
}

function ConvPlot({ hist }) {
  const W = 300, H = 130, L = 34, B = 18, R = 8, top = 8;
  if (hist.length < 1) return <div className="af-conv" />;
  const maxS = Math.max(200, hist[hist.length - 1].steps);
  const x = (s) => L + (W - L - R) * (s / maxS);
  const lg = (v) => Math.log10(Math.max(1e-4, Math.min(100, v)));   // 1e-4 … 1e2 decades
  const y = (v) => top + (H - top - B) * (1 - (lg(v) + 4) / 6);
  const line = (f) => hist.map((p, n) => `${n ? 'L' : 'M'}${x(p.steps).toFixed(1)} ${y(f(p)).toFixed(1)}`).join('');
  return <svg className="af-conv" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Convergence: rack inlet change and mass imbalance per step">
    {[-4, -2, 0, 2].map((e) => <g key={e}><line x1={L} x2={W - R} y1={y(10 ** e)} y2={y(10 ** e)} className="grid" /><text x={L - 4} y={y(10 ** e) + 3} textAnchor="end">{e === 0 ? '1' : `1e${e}`}</text></g>)}
    <line x1={L} x2={W - R} y1={y(0.1)} y2={y(0.1)} className="tol" />
    <path d={line((p) => p.dT)} className="c-dt" /><path d={line((p) => p.imbalance * 100)} className="c-imb" />
    <text x={L} y={H - 4}>0</text><text x={W - R} y={H - 4} textAnchor="end">{maxS} steps</text>
    <g className="leg"><line x1={L + 6} x2={L + 20} y1={top + 6} y2={top + 6} className="c-dt" /><text x={L + 24} y={top + 9}>inlet change, K / 200 steps</text>
      <line x1={L + 6} x2={L + 20} y1={top + 18} y2={top + 18} className="c-imb" /><text x={L + 24} y={top + 21}>mass imbalance, %</text></g>
  </svg>;
}

function GridCheck({ g, fT, fdT, stale }) {
  const bad = Math.abs(g.dMax) > 1 || g.dRack > 1;
  return <div className={`af-card af-grid${bad ? ' bad' : ''}`}>
    <h3>Grid check: Quick ({g.q.model.cells.toLocaleString('en-US')} cells) vs Fine ({g.f.model.cells.toLocaleString('en-US')} cells)</h3>
    <dl>
      <dt>Max rack inlet</dt><dd>{fT(g.q.sum.res.maxInlet)} Quick · {fT(g.f.sum.res.maxInlet)} Fine · change {fdT(Math.abs(g.dMax), 2)}</dd>
      <dt>Largest change at one rack</dt><dd>{fdT(g.dRack, 2)}</dd>
      <dt>Converged</dt><dd>Quick {g.q.result.converged ? 'yes' : 'no'} · Fine {g.f.result.converged ? 'yes' : 'no'}</dd>
    </dl>
    <p className={bad ? 'af-warn' : 'af-note'}>{bad ? 'The result changes by more than 1 K with the finer grid: use the Fine grid results, and treat this layout with care.' : 'The result changes by less than 1 K with the finer grid: the Quick grid is fine enough for this layout.'}{stale ? ' (Inputs changed since this check.)' : ''}</p>
  </div>;
}

/* ---------------------------------------------------------------- results */

const VERDICT = { pass: 'Pass', warning: 'Warning', fail: 'Fail' };

function Results({ rec, stale, fT, fdT, fQ, onX, onP }) {
  const { sum, result, model, inp } = { ...rec, inp: rec.inp };
  const r = sum.res, c = CLASSES[inp.cls], flow = model.flow;
  const vtext = r.verdict === 'pass' ? `All rack inlets within the ${inp.cls} recommended range.`
    : r.verdict === 'warning' ? `Some rack inlets above the ${inp.cls} recommended ${fT(c.recMax, 0)}, all within the allowable ${fT(c.allMax, 0)}.`
      : (flow.ar < 1 && inp.unitsStandby === 0 && r.maxInlet <= c.allMax) ? 'The running units supply less air than the racks draw and there is no standby unit.'
        : `Rack inlets above the ${inp.cls} allowable ${fT(c.allMax, 0)}.`;
  return <>
    {stale && <p className="af-stale" role="status">Inputs changed since this run. Run the simulation again to update the results.</p>}
    <div className={`af-verdict v-${r.verdict}`}>
      <b>{VERDICT[r.verdict]}</b><span>{vtext}</span>
      <em className={result.converged ? 'ok' : 'no'}>{result.converged ? `Converged in ${result.steps} steps` : result.stopped ? `Stopped at ${result.steps} steps: not converged` : `Not converged after ${result.steps} steps`}</em>
    </div>
    <p className="af-disc">{DISCLAIMER}</p>
    <div className="af-kpis">
      <Kpi l="Max rack inlet" v={fT(r.maxInlet)} s={`${r.worst ? r.worst.id : ''}${VALIDATION ? ` · ± ${fdT(VALIDATION.band)}, from validation` : ''}`} bad={r.maxInlet > c.recMax} />
      <Kpi l="RCI HI" v={`${fmtN(Math.max(r.rciHi, 0), 0)} %`} s={rciRating(r.rciHi)} bad={r.rciHi < 91} />
      <Kpi l="RTI" v={`${fmtN(r.rti, 0)} %`} s={r.rti < 85 ? 'bypass' : r.rti > 105 ? 'recirculation' : 'balanced'} bad={r.rti < 85 || r.rti > 105} />
      <Kpi l="Bypass" v={pct(r.bypass)} s="of the supply air" />
      <Kpi l="Recirculation" v={pct(r.recircAvg)} s={`worst rack ${pct(r.recircWorst)}`} bad={r.recircWorst > 0.2} />
      <Kpi l="Airflow supplied / needed" v={fmtN(flow.ar, 2)} s={`${fQ(flow.qSup)} / ${fQ(flow.qReq)}`} bad={flow.ar < 1} />
    </div>
    <RowChart row={sum.worstRow} c={c} cls={inp.cls} fT={fT} />
    {sum.hints.length > 0 && <div className="af-card af-hints"><h3>What to look at</h3><ul>{sum.hints.map((h) => <li key={h.id}>{h.text}</li>)}</ul></div>}
    <div className="af-card af-runinfo">
      <h3>Run</h3>
      <dl>
        <dt>Grid</dt><dd>{rec.mode}, {model.nx} × {model.ny} × {model.nz} = {model.cells.toLocaleString('en-US')} cells</dd>
        <dt>Return air</dt><dd>{fT(sum.tRet)} ({model.returnMode})</dd>
        <dt>Heat balance</dt><dd>{pct(sum.heat, 1)} of the IT load leaves through the returns</dd>
        <dt>Mass imbalance</dt><dd>{pct(sum.imbalance, 2)}</dd>
        <dt>Solver</dt><dd>{result.steps} steps, {fmtN(result.time, 0)} s of air time, {fmtN(rec.wall / 1000, 0)} s to run</dd>
      </dl>
      <div className="af-exp">
        <button type="button" id="xport" onClick={onX} disabled={stale}>Excel</button>
        <button type="button" id="xpdf" onClick={onP} disabled={stale}>PDF report</button>
      </div>
    </div>
  </>;
}

function Kpi({ l, v, s, bad }) {
  return <div className={`af-kpi${bad ? ' bad' : ''}`}><span>{l}</span><b>{v}</b><small>{s}</small></div>;
}

function RowChart({ row, c, cls, fT }) {
  if (!row.length) return null;
  const W = 320, H = 170, L = 34, B = 22, top = 10;
  const tMax = Math.max(c.allMax + 2, ...row.map((r) => r.tIn)) + 1, tMin = Math.min(c.recMin - 2, ...row.map((r) => r.tIn));
  const y = (t) => top + (H - top - B) * (1 - (t - tMin) / (tMax - tMin));
  const bw = (W - L - 6) / row.length;
  const ticks = []; for (let t = Math.ceil(tMin / 5) * 5; t <= tMax; t += 5) ticks.push(t);
  return <div className="af-card af-chart">
    <h3>Rack inlets, row {row[0].row + 1} (hottest row)</h3>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Inlet temperature of each rack in row ${row[0].row + 1}`}>
      {ticks.map((t) => <g key={t}><line x1={L} x2={W - 4} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 4} y={y(t) + 3} textAnchor="end">{fT(t, 0).replace(/ .*/, '')}</text></g>)}
      {row.map((r, n) => <rect key={r.id} x={L + n * bw + bw * 0.15} width={bw * 0.7} y={y(r.tIn)} height={Math.max(0, y(tMin) - y(r.tIn))}
        className={r.tIn > c.allMax ? 'b-bad' : r.tIn > c.recMax ? 'b-warn' : 'b-ok'}><title>{`${r.id}: ${fT(r.tIn)}${VALIDATION ? ` ± ${VALIDATION.band} K` : ''}`}</title></rect>)}
      {VALIDATION && row.map((r, n) => <line key={'e' + r.id} x1={L + (n + 0.5) * bw} x2={L + (n + 0.5) * bw} y1={y(r.tIn + VALIDATION.band)} y2={y(r.tIn - VALIDATION.band)} className="err" />)}
      <line x1={L} x2={W - 4} y1={y(c.recMax)} y2={y(c.recMax)} className="lim" />
      <text x={W - 6} y={y(c.recMax) - 4} textAnchor="end" className="limt">{cls} recommended {fT(c.recMax, 0)}</text>
      <line x1={L} x2={W - 4} y1={y(c.allMax)} y2={y(c.allMax)} className="lim2" />
      <text x={W - 6} y={y(c.allMax) - 4} textAnchor="end" className="limt">allowable {fT(c.allMax, 0)}</text>
      {row.map((r, n) => (row.length <= 12 || n % 2 === 0) && <text key={r.id} x={L + (n + 0.5) * bw} y={H - 8} textAnchor="middle">{r.pos + 1}</text>)}
    </svg>
    <p className="af-note">Rack position from the {row.length > 1 ? 'row start' : 'row'}; bars over the recommended limit in amber, over allowable in red.</p>
  </div>;
}

function CompareTable({ compare, fT, lim, onShow, current }) {
  return <div className="af-card af-compare">
    <h3>Containment compared ({compare.mode} grid)</h3>
    <div className="af-tw"><table>
      <thead><tr><th>Containment</th><th>Max inlet</th><th>RCI HI</th><th>RTI</th><th>Recirc.</th><th>Verdict</th><th>Converged</th><th></th></tr></thead>
      <tbody>{compare.rows.map(({ cont, rec }) => {
        const r = rec.sum.res;
        return <tr key={cont}><th scope="row">{CONT_SHORT[cont]}</th><td>{fT(r.maxInlet)}</td><td>{fmtN(Math.max(0, r.rciHi), 0)} %</td><td>{fmtN(r.rti, 0)} %</td><td>{pct(r.recircAvg)}</td>
          <td className={`v-${r.verdict}`}>{VERDICT[r.verdict]}</td><td>{rec.result.converged ? 'yes' : 'no'}</td>
          <td><button type="button" className="af-link" onClick={() => onShow(cont)} aria-pressed={current.containment === cont}>Show</button></td></tr>;
      })}</tbody>
    </table></div>
    <p className="af-note">Same hall, grid and loads; only the containment changes. {DISCLAIMER}</p>
  </div>;
}

/* ---------------------------------------------------------------- exports */

function inputTable(inp, sys) {
  const u = (q) => UNITS[sys][q], v = (q, x, d = DEC[sys][q]) => (x == null ? 'full wall' : +u(q).fromSI(x).toFixed(d));
  return [
    ['Hall length', v('L', inp.L), u('L').label], ['Hall width', v('L', inp.W), u('L').label], ['Ceiling height', v('L', inp.H), u('L').label],
    ['Ceiling return plenum', inp.plenum ? 'yes' : 'no', ''], ['Site altitude', v('L', inp.altitude, 0), u('L').label],
    ['Rows', inp.rows, ''], ['Racks per row', inp.racksPerRow, ''],
    ['Rack width', v('L', inp.rackW), u('L').label], ['Rack depth', v('L', inp.rackD), u('L').label], ['Rack height', v('L', inp.rackH), u('L').label],
    ['Load per rack', inp.pRackKW, 'kW'], ['Server air ΔT', v('dT', inp.dT), u('dT').label], ['Row orientation', inp.orientation, ''],
    ['Cold aisle width', v('L', inp.coldAisle), u('L').label], ['Hot aisle width', v('L', inp.hotAisle), u('L').label],
    ['Fan wall position', inp.fanWall === 'x0' ? 'end wall' : 'side wall', ''], ['Running units', inp.unitsRun, ''], ['Standby units', inp.unitsStandby, ''],
    ['Airflow per unit', v('Q', inp.qUnit), u('Q').label], ['Supply air temperature', v('T', inp.tSup), u('T').label],
    ['Fan wall supply band', `${v('L', inp.fwBottom)}–${v('L', inp.fwTop)}`, u('L').label], ['Fan wall width', v('L', inp.fwWidth), inp.fwWidth == null ? '' : u('L').label],
    ['Containment', CONT_SHORT[inp.containment], ''], ['Leakage', inp.leakage, ''], ['End-of-row doors', inp.endDoors ? 'yes' : 'no', ''], ['ASHRAE class', inp.cls, ''],
  ];
}

function resultTable(rec, sys) {
  const { sum, model, result } = rec, r = sum.res, uT = UNITS[sys].T, uQ = UNITS[sys].Q;
  const t = (c) => +uT.fromSI(c).toFixed(1);
  return [
    ['Verdict', VERDICT[r.verdict], ''], ['Converged', result.converged ? 'yes' : 'no', `${result.steps} steps`],
    ['Max rack inlet', t(r.maxInlet), `${uT.label} (${r.worst?.id ?? ''})`], ['RCI HI', +Math.max(0, r.rciHi).toFixed(1), `% (${rciRating(r.rciHi)})`], ['RCI LO', +Math.max(0, r.rciLo).toFixed(1), '%'],
    ['RTI', +r.rti.toFixed(1), '%'], ['Bypass', +(r.bypass * 100).toFixed(1), '%'], ['Recirculation, average', +(r.recircAvg * 100).toFixed(1), '%'], ['Recirculation, worst rack', +(r.recircWorst * 100).toFixed(1), '%'],
    ['Airflow supplied', +uQ.fromSI(model.flow.qSup).toFixed(DEC[sys].Q), uQ.label], ['Airflow needed', +uQ.fromSI(model.flow.qReq).toFixed(DEC[sys].Q), uQ.label], ['Airflow ratio', +model.flow.ar.toFixed(3), ''],
    ['Return air temperature', t(sum.tRet), uT.label],
    ['Energy balance (returns / rack heat)', +(sum.heat * 100).toFixed(1), `% – ${Math.abs(sum.heat - 1) <= CHECK_TOL ? 'pass' : 'FAIL'} (limit 2 %)`],
    ['Mass imbalance (supply vs return)', +(sum.imbalance * 100).toFixed(2), `% – ${sum.imbalance <= CHECK_TOL ? 'pass' : 'FAIL'} (limit 2 %)`],
    ['Grid', `${rec.mode}: ${model.nx} × ${model.ny} × ${model.nz}`, `${model.cells} cells`],
  ];
}

function sheets(rec, sys) {
  const uT = UNITS[sys].T, inp = rec.inp;
  return [
    { name: 'Summary', head: [0, 2], widths: [34, 18, 22], rows: [['Data Hall Airflow Simulation – oenergylab.com'], [REPORT_NOTE], ['Result', 'Value', 'Unit'], ...resultTable(rec, sys), [], [{ v: 'Input', b: true }, { v: 'Value', b: true }, { v: 'Unit', b: true }], ...inputTable(inp, sys)] },
    { name: 'Racks', head: [0], widths: [10, 6, 10, 14, 16], rows: [['Rack', 'Row', 'Position', `Inlet (${uT.label})`, 'Recirculation (%)'],
      ...rec.sum.racks.map((r) => [r.id, r.row + 1, r.pos + 1, +uT.fromSI(r.tIn).toFixed(2), +(100 * Math.max(0, Math.min(1, (r.tIn - inp.tSup) / (r.tIn + inp.dT - inp.tSup)))).toFixed(1)])] },
    { name: 'Assumptions', head: [0], widths: [120], rows: [['Model assumptions'], ...rec.model.assumptions.map((a) => [a]), [], ['Solver based on the open-source Fast Fluid Dynamics program (Purdue University / University of Miami), distributed with the LBNL Modelica Buildings Library.']] },
  ];
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function mapImage(rec, view, cut, sys, vectors = 0) {
  const w = 900, h = viewHeight(rec.model, view, w, 700), c = document.createElement('canvas');
  c.width = w * 2; c.height = h * 2;
  const ctx = c.getContext('2d'); ctx.setTransform(2, 0, 0, 2, 0, 0);
  const uT = UNITS[sys].T;
  drawView(ctx, w, h, rec.model, rec, { view, cut, vectors, limits: CLASSES[rec.inp.cls], fmtT: (t) => `${uT.fromSI(t).toFixed(1)} ${uT.label}`, scaleBar: sys === 'SI' ? { len: 5, label: '5 m' } : { len: 6.096, label: '20 ft' } });
  return c.toDataURL('image/png');
}

async function openReport(rec, sys) {
  const wnd = window.open('', '_blank');
  if (!wnd) { alert('Allow pop-ups for this site to open the PDF report.'); return; }
  wnd.document.write('<p style="font:14px system-ui;padding:20px">Preparing the report…</p>');
  let img3d = '';
  try { img3d = (await import('./Airflow3D.jsx')).snapshot3D(rec.model, rec, 1.2); } catch { img3d = ''; }
  const tb = (rows, head) => `<table><thead><tr>${head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const uT = UNITS[sys].T, m = rec.model;
  const worst = rec.sum.res.worst && m.racks.find((r) => r.id === rec.sum.res.worst.id);
  const ax = m.input.orientation === 'perpendicular' ? 'x' : 'y';
  const sec = worst ? (worst.box[ax + '0'] + worst.box[ax + '1']) / 2 : (ax === 'x' ? m.Lx : m.Ly) / 2;
  const f = worst?.facing, wb = worst?.box;
  const el = worst ? (f === '-y' ? wb.y0 - 0.3 : f === '+y' ? wb.y1 + 0.3 : f === '-x' ? wb.x0 - 0.3 : wb.x1 + 0.3) : (ax === 'x' ? m.Ly : m.Lx) / 2;
  const R = rec.result, hl = R.history[R.history.length - 1];
  const mesh = [['Cells', `${m.nx} × ${m.ny} × ${m.nz} = ${m.cells}`], ['Target cell size', `${GRID[m.mode].h} m plan, ${GRID[m.mode].hz} m vertical`], ['Time step', `${m.dt} s`],
    ['Steps / air time', `${R.steps} / ${R.time.toFixed(0)} s`], ['Run time in the browser', `${(rec.wall / 1000).toFixed(0)} s`],
    ['Convergence', R.converged ? 'converged' : 'NOT converged'], ['Last inlet change over 200 steps', hl ? `${hl.dT.toFixed(3)} K` : '–'],
    ...checks(hl).map((c) => [c.name, `${c.ok ? 'PASS' : 'FAIL'}: ${c.text} (limit 2 %)`]),
    ['Criteria', 'inlet change < 0.1 K over 200 steps, mass imbalance < 1 %, energy balance within 2 %']];
  const date = new Date().toISOString().slice(0, 10);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>airflow-simulation-report-${date}</title><style>
body{font:13px/1.45 Barlow,system-ui,sans-serif;color:#0f1b2d;margin:0;background:#f3f5f8}.bar{position:sticky;top:0;background:#0f1b2d;color:#fff;padding:8px 16px;display:flex;gap:12px;align-items:center}
.bar button{font:inherit;font-weight:700;padding:6px 14px;border:0;background:#0b5cad;color:#fff;cursor:pointer}.doc{max-width:900px;margin:0 auto;background:#fff;padding:28px 34px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:22px 0 8px;border-bottom:2px solid #0f1b2d;padding-bottom:3px}table{border-collapse:collapse;width:100%;margin:6px 0}
th,td{border:1px solid #d6dce4;padding:3px 7px;text-align:left}th{background:#f3f5f8}img{width:100%;border:1px solid #d6dce4}.disc{border-left:4px solid #b26b00;padding:6px 10px;background:#fff8ec;margin:10px 0}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}.sub{color:#3b4a5e}.leg{height:10px;background:${CSS_GRADIENT};margin:4px 0 2px}.legt{display:flex;justify-content:space-between;color:#3b4a5e;font-size:11px}
@media print{.bar{display:none}body{background:#fff}.doc{padding:0}h2{break-after:avoid}img{break-inside:avoid}}</style></head><body>
<div class="bar"><button onclick="print()">Save as PDF / Print</button><span>In the print dialog choose “Save as PDF”.</span></div><div class="doc">
<h1>Data Hall Airflow Simulation</h1><div class="sub">${date} · ${esc(CONT_SHORT[rec.inp.containment])} containment · ${esc(rec.mode)} grid · oenergylab.com</div>
<div class="disc"><b>${esc(REPORT_NOTE)}</b> ${rec.result.converged ? `Converged in ${rec.result.steps} steps.` : `<b>Not converged</b> after ${rec.result.steps} steps.`}</div>
<h2>Results</h2>${tb(resultTable(rec, sys), ['Result', 'Value', 'Unit'])}
<h2>Plan at 1.2 m</h2><img alt="Plan temperature map" src="${mapImage(rec, 'plan', 1.2, sys, 1)}"><div class="leg"></div><div class="legt"><span>${uT.fromSI(T_LO).toFixed(0)} ${uT.label}</span><span>${uT.fromSI(T_HI).toFixed(0)} ${uT.label}</span></div>
<h2>Section across the rows</h2><img alt="Section temperature map" src="${mapImage(rec, 'section', sec, sys, 0.5)}">
<h2>Elevation along the hottest row</h2><img alt="Elevation temperature map" src="${mapImage(rec, 'elevation', el, sys, 0.5)}">
${img3d ? `<h2>3D view</h2><img alt="3D view" src="${img3d}">` : ''}
<h2>Mesh and convergence</h2>${tb(mesh, ['Item', 'Value'])}
<h2>Rack inlet temperatures</h2>${tb(rec.sum.racks.map((r) => [r.id, r.row + 1, r.pos + 1, `${uT.fromSI(r.tIn).toFixed(1)} ${uT.label}`]), ['Rack', 'Row', 'Position', 'Inlet'])}
<h2>Inputs</h2>${tb(inputTable(rec.inp, sys), ['Input', 'Value', 'Unit'])}
<h2>Model and assumptions</h2><ul>${m.assumptions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
<p class="sub">Solver based on the open-source Fast Fluid Dynamics program (Purdue University / University of Miami), distributed with the LBNL Modelica Buildings Library.</p>
</div><script>addEventListener('load',()=>setTimeout(()=>print(),400));<\/script></body></html>`;
  wnd.document.open(); wnd.document.write(html); wnd.document.close();
}
