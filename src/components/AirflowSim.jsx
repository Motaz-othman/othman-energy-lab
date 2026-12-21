// Data Hall Airflow Simulation: React island. Inputs (left), run bar + views (centre), results datasheet (right).
// Every result comes from the FFD simulation (src/lib/airflowsim), run in a Web Worker; SI inside, I-P at the edges.
import { Component, Fragment, createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_INPUT, GRID, LEAK_FRACTION, MAX_CELLS, MAX_EQUIP, PRACTICAL, buildModel, checkInput, inputIssues, gridCells, resolveInput, rackId, serverCount, blankingOf } from '../lib/airflowsim/ffdmodel';
import { modelRunOptions, WINDOW_TIME } from '../lib/airflowsim/ffdrunner';
import { numericalAssessment, aisleText, MIN_AISLE_CELLS } from '../lib/airflowsim/assessment';
import { runFfd, FfdCancelled } from '../lib/airflowsim/ffdclient';
import { makeField, summarise, CSS_GRADIENT, T_LO, T_HI, sampleT, sampleVel, rackPressureBands, PRESSURE_BANDS, gapSummary } from '../lib/airflowsim/field';
import { CLASSES, flowCheck, limitsOf, rciRating } from '../lib/airflowsim/metrics';
import { UNITS } from '../lib/airflowsim/units';
import { VALIDATION } from '../lib/airflowsim/validation';
import { stl, csv } from '../lib/airflowsim/exports';
import { writeProject, readProjectFile, resultStatus, decodeRun, inputKey, emptyInfo, projectSignature } from '../lib/airflowsim/project';
import { engineeringAssessment, limitations, dutyObservation, marginsOf, marginsToSave, DEFAULT_MARGINS, STATUS_TEXT, MARGIN_RANGE } from '../lib/airflowsim/engineering';
import { LEVEL_NAME, LEVEL_SHORT, RECOMMENDED_GRID, belowRecommendation, gridForLevel, runForLevel, foamExports, readiness, screening, screeningText } from '../lib/airflowsim/levels';
import { openFoamCase, foamExportRestriction } from '../lib/airflowsim/openfoam';
import { EXAMPLE_FILE, fetchExample, modelHash, sha256 } from '../lib/airflowsim/example';
import { SCALARS, scalarAt, autoRange, cssScale, colourOf, streamlines, meshStats, pressureZones } from '../lib/airflowsim/scalars';
import { estimate, remainingSteps, stepMs, calibrate, fmtDur, machineFactor } from '../lib/airflowsim/estimate';
import { drawView, fitSize, viewHeight, viewGeom, pick, rackAt, unitAt } from './airflowDraw.js';
import { drawIso, isoImage, pickFace } from './airflowIso.js';
import { LevelRecord, Handover } from './airflowLevels.jsx';
import { ScenarioBar, ScenarioTools, ScenarioCompare } from './airflowScenarios.jsx';
import { scenarioInput, failureCandidates, densitySearch, passLimit, kpis } from '../lib/airflowsim/scenarios';
import './airflow.css';
import './airflow-ws.css';
import './airflow-m.css';

const Hall3D = lazy(() => import('./Airflow3D.jsx'));   // three.js loads only when "Full 3D" is chosen

const DISCLAIMER = 'Screening model – verify detailed design with full CFD.';
// reports carry this until the validation (docs/airflow-simulation-validation.md) is published
const REPORT_FOOT = VALIDATION ? 'Screening model' : 'Screening model – not yet validated';
const REPORT_NOTE = VALIDATION ? DISCLAIMER : 'Screening model – not yet validated. Verify detailed design with full CFD.';
/** Automatic checks on every run: energy balance (heat carried by the returns vs rack heat) and mass balance
 *  (supply vs return airflow), each pass/fail at 2 %. */
const CHECK_TOL = 0.02;
const checks = (h) => h ? [
  { name: 'Energy balance', v: h.heat, text: `returns carry ${pct(h.heat, 1)} of the rack heat`, ok: Math.abs(h.heat - 1) <= CHECK_TOL },
  { name: 'Mass balance', v: h.imbalance, text: `supply vs return airflow differ by ${pct(h.imbalance, 2)}`, ok: h.imbalance <= CHECK_TOL },
] : [];
const MODES = [['quick', 'Quick'], ['standard', 'Standard'], ['fine', 'Fine']];
const CONT = [['none', 'None'], ['cold', 'Cold aisle'], ['hot', 'Hot aisle']];
const CONT_SHORT = { none: 'None', cold: 'Cold-aisle', hot: 'Hot-aisle' };
const LEVELS = [['quick', 'Basic'], ['detailed', 'Detailed'], ['advanced', 'Advanced']];   // input detail tabs (key 'quick' kept for saved files)
const ENG_CLS = { pass: 'ok', check: 'warn', fail: 'bad', inconclusive: 'warn', na: 'na' };
const VERD = { pass: ['PASS', 'ok'], warning: ['ABOVE REC.', 'warn'], fail: ['FAIL', 'bad'] };
const gridName = (m) => MODES.find(([k]) => k === m)?.[1] ?? m;
const LV = { quick: 0, detailed: 1, advanced: 2 };
/** Contextual help (ⓘ) by input label: short, engineering-focused. */
const TIPS = {
  'Hall sizing': 'Auto sizes the hall to the rows, aisles and clearances. Manual keeps the length and width entered.',
  'Length': 'Dimension normal to the fan wall (model x).',
  'Width': 'Dimension along the fan wall (model y).',
  'Height': 'Floor to ceiling. Returns are in the ceiling above the hot aisles.',
  'Return plenum': 'Information only: recorded in the report. The plenum is not modelled; the returns are openings in the ceiling over the hot aisles either way, so this choice does not change the results.',
  'Rows to fan wall': 'Perpendicular: aisles open toward the fan wall. Parallel: rows run along the fan wall.',
  'Cold / hot aisle': 'Clear aisle widths between rack fronts (cold) and rack backs (hot).',
  'Fan wall clearance': 'Free distance from the fan wall to the first rack (auto-sized hall).',
  'Row end clearance': 'Free distance at the far ends of the rows (auto-sized hall).',
  'Cable trays over rows': 'One solid layer 0.3 m above each row; blocks part of the return path.',
  'Column grid': 'Building columns 0.6 × 0.6 m on this grid, kept clear of rows and aisles.',
  'Rows': 'Number of rack rows. Rows are paired face to face around cold aisles.',
  'Racks per row': 'Racks in each row.',
  'Rack load': 'IT load of each rack. Single racks can differ (Detailed → rack loads).',
  'Rack W×D×H': 'Rack footprint and height. The rack is solid; front and back faces carry the airflow.',
  'Server air ΔT': 'Air temperature rise through the servers. Rack airflow q = P / (ρ · cp · ΔT).',
  'Servers / U each': 'Servers per rack, or rack units per server (42 U rack). Each server inlet is the air averaged over its height.',
  'Air-cooled share': 'Share of the rack load removed by air. The rest goes to liquid cooling and is not in the room.',
  'Other heat sources': 'PDUs, CDUs or other equipment: fan-cooled blocks with intake and exhaust faces, like a rack.',
  'Rack airflow from': 'Rack airflow from the server ΔT, or entered per kW (converted to the equivalent ΔT).',
  'Fan walls': 'Fan wall on one side, or on two opposite sides (units per side).',
  'Running / standby': 'Units running and on standby. Standby units are closed (wall) in fixed control.',
  'Run / standby per side': 'Units running and on standby on each fan wall.',
  'Unit airflow': 'Supply airflow of each running unit (fixed control).',
  'Demand airflow margin': 'Match demand control: supply as a multiplier of the rack airflow demand; 1.05 = 105 % of the rack demand, 1.0 = supply equals the demand. Sets the airflow the units deliver.',
  'Position': 'Fan wall on the end wall or on the side wall of the hall.',
  'Airflow control': 'Fixed: each running unit at the airflow entered. Match demand: every unit that is on shares the rack airflow × margin.',
  'Unit max airflow': 'Upper limit of one unit; a warning shows when the demand needs more.',
  'Unit capacity': 'Sensible capacity of one unit; a warning shows when the load exceeds the running units.',
  'Unit width': 'Width of one unit face; units sit side by side in the middle of the wall.',
  'Discharge from / to': 'Height of the unit discharge face above the floor.',
  'Supply opening width': 'Older projects: one shared supply opening along the wall.',
  'Containment': 'None, cold-aisle or hot-aisle containment (also in the toolbar).',
  'Leakage': 'Open share of the containment panels, roofs and doors (0 = sealed, low 2 %, medium 5 %, high 10 %), modelled as a pressure loss through the panels; the open area is the same on every grid. Sealed: impermeable panels. Rack gaps are set separately under Advanced.',
  'Blanking gaps': 'Missing blanking panels and cable gaps in the racks. Fixed share: that share of the server airflow recirculates inside each rack (low 2 %, medium 5 %, high 10 % of the airflow). Pressure-driven: the open area of each rack face (low 0.5 %, medium 2 %, high 5 % of the face area). Independent of the containment leakage.',
  'Rack gaps': 'Fixed: a constant recirculation share raises every server intake. Pressure-driven: the flow through the gap area follows the local cold-to-hot pressure difference at the bottom, middle and top of each rack, either way (bypass or recirculation); replaces the fixed share. Screening option, not yet validated: the predicted bypass and recirculation are sensitive to the time step (about a factor of 4 between the Quick default step and 0.1 s).',
  'End-of-row doors': 'Doors at the ends of contained aisles.',
  'Supply air': 'Air temperature leaving the fan wall units.',
  'Pass criterion': 'ASHRAE A1 / A2 inlet ranges, or a custom maximum server inlet with an optional recommended band.',
  'Max server inlet': 'Highest server inlet that passes.',
  'Recommended (optional)': 'Optional band; inlets above it but below the maximum give a warning.',
  'Unit failure': 'One running unit off on the first fan wall, with or without the standby unit starting. Or click units on the plan.',
  'Site altitude': 'Sets the air pressure, and so the air density.',
  'Relative humidity': 'For the moist-air density (default 50 %).',
  'Density temperature': 'Temperature for the air density (default: the supply air).',
  'Turbulence model': 'Chen zero-equation (default) or constant eddy viscosity, for comparison.',
  'Thermal margin': 'Level 2: PASS needs every inlet at least this far inside the recommended range. A screening policy, not a numerical uncertainty. Default 2 K.',
  'Assessment airflow margin': 'Level 2 assessment: PASS needs running supply / required airflow of at least 100 % + this percentage; 5 % = at least 105 %. Does not change the airflow delivered. Default 5 %.',
  'Capacity margin': 'Level 2: PASS needs the load at or below (1 − this) × the running capacity. Default 10 %.',
  'Recirculation threshold': 'Level 2: CHECK when the worst rack draws more than this share of exhaust air. Default 10 %.',
  'Bypass threshold': 'Level 2: CHECK when more than this share of the supply returns without passing a rack. Default 20 %.',
  'Fine grid': 'Adds the 0.2 m Fine grid and a Quick vs Fine comparison of the rack inlets. Fine runs take minutes.',
};
/** ⓘ: shows on hover or keyboard focus (desktop) and on tap (focus) on touch screens. */
function Tip({ k, t, a }) {
  const text = t ?? TIPS[k], [on, setOn] = useState(false);
  const ref = useRef(null);
  useEffect(() => { if (!on) return; const off = (e) => { if (!ref.current?.contains(e.target)) setOn(false); }; document.addEventListener('pointerdown', off); return () => document.removeEventListener('pointerdown', off); }, [on]);
  if (!text) return null;
  return <span ref={ref} className={`af-tip${on ? ' on' : ''}`}><button type="button" aria-label={`About ${a ?? k}`} aria-expanded={on} onClick={(e) => { e.preventDefault(); setOn(!on); }} onBlur={() => setOn(false)}>ⓘ</button><span role="tooltip" className="af-tipb">{text}</span></span>;
}
/** A run that was not started: an input of one of its models is invalid or over the computational limit. */
class NotStarted extends Error {}
const NOT_STARTED = '\u0001not started: ';
const MARGIN_NAME = { thermal: 'Thermal margin', airflow: 'Airflow margin', capacity: 'Capacity margin', recirc: 'Recirculation threshold', bypass: 'Bypass threshold' };
const FAIL = { none: 'None', standby: 'One unit failed, standby starts', nostandby: 'One unit failed, no standby' };
const DEC = { SI: { L: 2, T: 1, dT: 1, Q: 2, V: 2, P: 1 }, IP: { L: 1, T: 1, dT: 1, Q: 0, V: 0, P: 1 } };
const keyOf = (inp, mode) => JSON.stringify(inp) + '|' + mode;
/** Saved result of a scenario that has no run in this session: its summary and status (outdated once the inputs change). */
const SYNC = '\u0000sync';   // saved-state marker: take the next rendered project as the saved one
const savedOf = (x) => (!x.saved ? null : JSON.stringify(x.saved.input) === JSON.stringify(x.inp) ? x.saved : { ...x.saved, status: { state: 'outdated', reason: 'The inputs changed after this result was computed.', fields: false } });
/** Engineering observations of a run for the reports: the fan wall duty observation (failure in Match demand without a
 *  unit maximum), then the solver hints. */
const obsTexts = (r, sys) => { const d = dutyObservation(r.model), iw = r.inp ? inputIssues(r.inp, { mode: r.mode, f: issueFmt(sys) }).filter((x) => x.kind === 'warning').map((x) => `Input: ${x.msg} ${x.fix}`) : []; return [...iw, ...(d ? [`${d} Calculated duty: ${fmtN(UNITS[sys].Q.fromSI(r.model.qEach), DEC[sys].Q)} ${UNITS[sys].Q.label} per running unit.`] : []), ...r.sum.hints.map((h) => h.text)]; };
const fmtN = (v, d) => (Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');
const pct = (v, d = 0) => (Number.isFinite(v) ? `${fmtN(v * 100, d)} %` : '–');
/** Pressure: Pa (SI) or in. w.g. (I-P). */
const fPa = (sys, pa) => (sys === 'SI' ? `${fmtN(pa, 1)} Pa` : `${fmtN(pa / 249.089, 3)} in. w.g.`);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } } };

/* Desktop workstation (1024 px and wider): own header, toolbar, configuration | viewport | results, console */
const WIDE = '(min-width: 1024px)';
function useWide() {
  const [n, setN] = useState(false);
  useEffect(() => { const q = window.matchMedia(WIDE), f = () => setN(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return n;
}
const WsCtx = createContext(false);
/** Input issue values in the unit system shown. */
const issueFmt = (sys) => { const u = UNITS[sys], d = DEC[sys]; return { L: (m) => `${fmtN(u.L.fromSI(m), d.L)} ${u.L.label}`, T: (c) => `${fmtN(u.T.fromSI(c), d.T)} ${u.T.label}`, dT: (k) => `${fmtN(u.dT.fromSI(k), d.dT)} ${u.dT.label}` }; };
/** Input issue field -> id of the input box it belongs to. */
const FID = { L: 'aL', W: 'aW', H: 'aH', coldAisle: 'aCa', hotAisle: 'aHa', fwClear: 'aFc', endClear: 'aEc', columns: 'aCol', rows: 'aRows', racksPerRow: 'aRpr', pRackKW: 'aP',
  rackW: 'aRw', rackD: 'aRd', rackH: 'aRh', dT: 'aDT', servers: 'aSrv', ruPerServer: 'aRu', airPct: 'aAir', unitsRun: 'aUr', unitsStandby: 'aUs', qUnit: 'aQu', margin: 'aMg', qMax: 'aQm',
  capKW: 'aCk', unitW: 'aUw', fwBottom: 'aFb', fwTop: 'aFt', fwWidth: 'aFwW', tSup: 'aTs', customMax: 'aCmax', customRecMin: 'aCrl', customRecMax: 'aCrh', unitFail: 'aFail', unitsOff: 'aOff',
  altitude: 'aAlt', rh: 'aHum', tRho: 'aTrho', leakage: 'aLeak', cells: 'aGrid', equip: 'aEq' };
const EQK = { x: 'eX', y: 'eY', lx: 'eL', ly: 'eW', h: 'eH', kW: 'eK', dT: 'eT' };
const idOfField = (f) => (f.startsWith('rackKW:') ? 'aRl' : f.startsWith('equip:') ? (([, n, k]) => `${EQK[k] ?? 'eX'}${n}`)(f.split(':')) : FID[f] ?? f);
const SEC_OF = { 1: 'aL aW aH aCa aHa aFc aEc aCol', 3: 'aUr aUs aQu aMg aQm aCk aUw aFb aFt aFwW', 4: 'aLeak', 5: 'aTs aCmax aCrl aCrh aFail aOff aAlt aHum aTrho', 6: 'aGrid' };
/** Configuration section of an input box (the rest: IT racks). */
const secOfId = (id) => (id.startsWith('aMg-') ? 7 : +(Object.entries(SEC_OF).find(([, l]) => l.split(' ').includes(id))?.[0] ?? 2));
/** Input issues by input box: { [id]: [{ kind, msg, fix }] }. */
const IssCtx = createContext({});
/** Issue lines under an input row: reason and corrective action. */
function Iss({ ids }) {
  const by = useContext(IssCtx), list = ids.flatMap((id) => by[id] ?? []);
  return list.map((x, n) => <p key={n} className={`af-check af-iss ${x.kind === 'warning' ? 'warn' : 'bad'}`} data-issue={x.kind} data-for={ids.join(' ')}>{x.kind === 'warning' ? '△' : '▲'} {x.msg} <span>{x.fix}</span></p>);
}
/** Input box of a model-build error: the equipment block it names, the rack depth, else the grid. */
const buildErrId = (inp, msg) => { const n = (inp.equip ?? []).findIndex((e, k) => msg.startsWith(e.name || `${e.kind}-${k + 1}`)); return n >= 0 ? `${/less than two grid cells deep/.test(msg) ? 'eL' : 'eX'}${n}` : /Rack depth/.test(msg) ? 'aRd' : 'aGrid'; };
const useBad = (id) => (useContext(IssCtx)[id] ?? []).some((x) => x.kind !== 'warning') || undefined;
/** Calculated (read-only) value row. */
function CalcR({ label, value, unit, tip }) {
  return <div className="af-r af-calc"><span className="af-lbl"><span className="af-lt" title={label}>{label}</span>{tip ? <Tip k={label} t={tip} /> : <Tip k={label} />}</span><b>{value}</b><span className="af-u">{unit}</span></div>;
}
function wasmUrl() { return new URL('../../airflow/ffd.wasm', location.href).href; }
let wasmP = null;   // one download of the solver: warms the cache the worker loads from and gives the build hash
const wasmBytes = () => (wasmP ??= fetch(wasmUrl()).then((r) => { if (!r.ok) throw new Error(`solver ${r.status}`); return r.arrayBuffer(); }).catch((e) => { wasmP = null; throw e; }));
// phone / tablet project kept on the device (IndexedDB: inputs, workspace and the latest results)
const idb = (() => {
  const open = () => new Promise((res, rej) => { const q = indexedDB.open('oel-airflow', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const tx = (m, fn) => open().then((db) => new Promise((res, rej) => { const t = db.transaction('kv', m), q = fn(t.objectStore('kv')); t.oncomplete = () => { res(q.result); db.close(); }; t.onerror = () => { rej(t.error); db.close(); }; }));
  return { get: (k) => tx('readonly', (o) => o.get(k)), set: (k, v) => tx('readwrite', (o) => o.put(v, k)) };
})();

export default function AirflowSim() {
  const [sys, setSys] = useState('SI');
  // scenarios: each keeps its inputs and its last results; the inputs panel edits the active one
  const [meta, setMeta] = useState(emptyInfo);
  // export history (saved with the project) and the assessment settings found in a project file (kept as found)
  const [exportsLog, setExportsLog] = useState([]), analysisRef = useRef({ margins: null });
  // analysis level (1 screening, 2 engineering assessment, 3 OpenFOAM Handover); whether the engineer chose the grid
  // (then a level change keeps it); assessment margins (null = defaults); analysis record open
  const [level, setLevelS] = useState(1), [gridChosen, setGridChosen] = useState(false), [margins, setMargins] = useState(null), [recOpen, setRecOpen] = useState(false);
  const [hoSel, setHoSel] = useState([]);
  const [scen, setScen] = useState(() => [{ id: 1, name: 'Base', type: 'normal', inp: DEFAULT_INPUT }]);
  const [act, setAct] = useState(1), [cmp, setCmp] = useState([]);
  const cur = scen.find((x) => x.id === act) ?? scen[0];
  const inp = cur.inp;
  const setInp = (v) => setScen((list) => list.map((x) => (x.id === cur.id ? { ...x, inp: typeof v === 'function' ? v(x.inp) : v } : x)));
  const patchScen = (id, p) => setScen((list) => list.map((x) => (x.id === id ? { ...x, ...(typeof p === 'function' ? p(x) : p) } : x)));
  const [mode, setMode] = useState('quick');
  const [busy, setBusy] = useState(null);          // { label, started, jobs: [{ name, prog, hist, maxSteps, model, done }] }
  const [runs, setRuns] = useState([]);            // newest first: { key, inp, mode, model, result, field, sum }
  const [compare, setCompare] = useState(null);    // { mode, rows: [{ cont, rec }] }
  const [view, setView] = useState('plan');
  const [zCut, setZCut] = useState(1.2);
  const [sCut, setSCut] = useState(null);
  const [eCut, setECut] = useState(null);
  const [vec, setVec] = useState(0);
  const [layer, setLayer] = useState('t');
  const [fld, setFld] = useState('T');              // field shown: T, U (speed), p (pressure), RI
  const [rng, setRng] = useState(null);
  const lockRngRef = useRef(false);            // fixed colour range [lo, hi] in SI, or null = auto
  const [bands, setBands] = useState(0);           // 0 = smooth, else banded colour scale
  const [mesh, setMesh] = useState(false);
  const [stream, setStream] = useState(false), [sFrom, setSFrom] = useState('both'), [sDen, setSDen] = useState(1), [pref, setPref] = useState('room');         // racks in the maps: 't' plain, 'dp' cold-to-hot pressure
  const [gridChk, setGridChk] = useState(null);
  const [allowFine, setAllowFine] = useState(false);
  const [flowBasis, setFlowBasis] = useState('dT');   // rack airflow from the server ΔT, or entered per kW
  /** Change the analysis level: never runs, never changes inputs; the grid follows the recommendation only while the engineer has not chosen one. */
  const setLevel = (n) => { setLevelS(n); setMode((m) => gridForLevel(n, m, gridChosen)); };
  const pickGrid = (m) => { setMode(m); setGridChosen(true); setLastKey(null); };
  const [err, setErr] = useState('');
  const [lvl, setLvl] = useState('quick');         // input detail: quick, detailed, advanced (display only; hidden inputs keep their values)
  const at = (l) => LV[lvl] >= LV[l];
  const [speed, setSpeed] = useState(1);            // machine factor for the estimates
  const handle = useRef(null), stopAll = useRef(false);
  useEffect(() => { setSpeed(machineFactor()); }, []);
  const [boot, setBoot] = useState(true);
  useEffect(() => {
    let done = false; const fin = () => { if (!done) { done = true; setBoot(false); } };
    wasmBytes().then(fin, fin);   // a failure is reported by the run itself
    const t = setTimeout(fin, 4000);
    return () => clearTimeout(t);
  }, []);

  const U = (q) => UNITS[sys][q];
  const T = (c) => U('T').fromSI(c), fT = (c, d = 1) => `${fmtN(T(c), d)} ${U('T').label}`;
  const fdT = (k, d = 1) => `${fmtN(U('dT').fromSI(k), d)} ${U('dT').label}`;
  const fQ = (q) => `${fmtN(U('Q').fromSI(q), DEC[sys].Q)} ${U('Q').label}`;
  const fV = (v) => `${fmtN(U('V').fromSI(v), sys === 'SI' ? 2 : 0)} ${U('V').label}`;
  const fL = (m, d = DEC[sys].L) => `${fmtN(U('L').fromSI(m), d)} ${U('L').label}`;
  const fP = (pa) => fPa(sys, pa);

  const [lastKey, setLastKey] = useState(null);   // last input changed: a computational limit is shown next to it
  const set = (k) => (v) => { setLastKey(k); setInp((o) => ({ ...o, [k]: v })); };
  const toggleUnit = (k) => setInp((o) => { const off = new Set(o.unitsOff ?? []); if (off.has(k)) off.delete(k); else off.add(k); return { ...o, unitFail: 'none', unitsOff: [...off].sort((a, b) => a - b) }; });
  const [rlOpen, setRlOpen] = useState(false), [placing, setPlacing] = useState(null);
  const focusRack = (id) => { setRlOpen(true); setTimeout(() => { const el = document.getElementById(`rk-${id}`); if (el) { el.focus(); el.select?.(); } }, 60); };
  const onPick = (h) => {
    if (placing != null) {
      if (h.at) setInp((o) => { const a = [...(o.equip ?? [])], e = { ...a[placing] }; e.x = +Math.max(0.05, h.at.x - e.lx / 2).toFixed(2); e.y = +Math.max(0, h.at.y - e.ly / 2).toFixed(2); a[placing] = e; return { ...o, equip: a }; });
      setPlacing(null); return;
    }
    if (h.unit != null) toggleUnit(h.unit); else if (h.rack) focusRack(h.rack);
  };
  // desktop workstation state (layout persisted; visualization choices never invalidate results)
  const wide = useWide();
  const [menu, setMenu] = useState(null), [dlg, setDlg] = useState(null), [sel, setSel] = useState(null), [prevView, setPrevView] = useState(null);
  const [conTab, setConTab] = useState('conv'), [cancelled, setCancelled] = useState(false), [lockRng, setLockRng] = useState(false);
  const [disp, setDisp] = useState({ dims: true, rackIds: false, hotLabels: 'allow', contours: true });
  const [conTouched, setConTouched] = useState(false);
  const [zm, setZm] = useState({ s: 1, x: 0, y: 0 }), zmKeep = useRef(null);
  // phone / tablet app state: workspace tab, bottom sheet, diagnostics drawer, full-screen view, keyboard open, slice row
  const [mTab, setMTab] = useState('view'), [sheet, setSheet] = useState(null), [diag, setDiag] = useState(false), [vmax, setVmax] = useState(false), [kbd, setKbd] = useState(false), [sliceOpen, setSliceOpen] = useState(false), backTab = useRef(null), [hdrPin, setHdrPin] = useState(false), [land, setLand] = useState(false), [inspEl, setInspEl] = useState(null);
  useEffect(() => { const q = window.matchMedia('(orientation: landscape) and (max-height: 540px)'), f = () => setLand(q.matches); f(); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  useEffect(() => { setHdrPin(store.get('af-m-hdr') === '1'); }, []);
  // worked example: a genuine precomputed solver result (Quick grid), used only when it matches this build
  const [exLoad, setExLoad] = useState(false), exRef = useRef(null), mobile0 = useRef(null), restored = useRef(false);
  const recOfRun = (i2, m2, result, wall, example, extra) => { const m = buildModel(i2, m2); return { key: keyOf(i2, m2), inp: i2, mode: m2, model: m, result, field: makeField(m, result), sum: summarise(m, result), wall, ...(example ? { example } : {}), ...(extra ?? {}) }; };
  const addRec = (r) => { setRuns((list) => [r, ...list.filter((x) => x.key !== r.key)].slice(0, 16)); const k = JSON.stringify(r.inp); setScen((list) => list.map((x) => (JSON.stringify(x.inp) === k ? { ...x, rec: r } : x))); };
  const loadExample = async () => {
    if (exRef.current) return exRef.current;
    const [ex, wb] = await Promise.all([fetchExample(new URL(`../../airflow/${EXAMPLE_FILE}`, location.href).href), wasmBytes()]);
    if (!ex) throw new Error('worked example not available');
    const m = buildModel(DEFAULT_INPUT, 'quick');
    if (ex.header.input !== JSON.stringify(DEFAULT_INPUT) || ex.header.modelHash !== await modelHash(m.files, modelRunOptions(m)) || ex.header.wasmHash !== await sha256(wb)) throw new Error('worked example does not match this solver build');
    exRef.current = recOfRun(DEFAULT_INPUT, 'quick', ex.result, ex.result.ms, { generated: ex.header.generated, build: ex.header.wasmHash.slice(0, 8) });
    return exRef.current;
  };
  const showExample = () => { setExLoad(true); return loadExample().then(addRec, (e) => console.warn(e.message)).finally(() => setExLoad(false)); };
  useEffect(() => {   // phone / tablet: restore the project kept on this device, else open the worked example (desktop opening unchanged)
    if (window.matchMedia(WIDE).matches) { mobile0.current = false; return; }
    mobile0.current = true;
    idb.get('proj').catch(() => null).then(async (p) => {
      if (p && p.v === 2 && typeof p.text === 'string') {   // project file version 2, the same as Project → Save
        let got = null;
        try { const o = readProjectFile(p.text); if (o.version === 2) got = { P: o.project, recs: await applyProject(o.project) }; } catch { /* unreadable: start as new */ }
        if (got) setMTab(p.ui?.mTab || 'view');
        restored.current = true;
        const s0 = got && (got.P.scenarios.find((x) => x.id === got.P.settings.active) ?? got.P.scenarios[0]), kEx = keyOf(DEFAULT_INPUT, 'quick');
        if (!got || (JSON.stringify(s0.inp) === JSON.stringify(DEFAULT_INPUT) && got.P.settings.grid === 'quick' && !got.recs.some((x) => x.key === kEx))) showExample();
        return;
      }
      const ok = p && p.v === 1 && Array.isArray(p.scen) && p.scen.length > 0;   // kept by an earlier version
      if (ok) {
        setScen(p.scen); setAct(p.act); setMode(p.mode); setSys(p.sys); setLvl(p.lvl); setMTab(p.mTab || 'view'); if (p.vis) { setView(p.vis.view); setFld(p.vis.fld); setZCut(p.vis.zCut); }
        savedRef.current = SYNC;
        [...(p.runs ?? [])].reverse().forEach((u) => { try { addRec(recOfRun(u.inp, u.mode, u.result, u.wall)); } catch { /* skip a run the current model cannot read */ } });
      }
      restored.current = true;
      const s0 = ok ? p.scen.find((x) => x.id === p.act) ?? p.scen[0] : null, kEx = keyOf(DEFAULT_INPUT, 'quick');
      if (!ok || (JSON.stringify(s0.inp) === JSON.stringify(DEFAULT_INPUT) && p.mode === 'quick' && !(p.runs ?? []).some((u) => keyOf(u.inp, u.mode) === kEx))) showExample();
    });
  }, []);
  useEffect(() => {   // keep the phone project on the device: the project file (version 2, with the current results' fields)
    if (!mobile0.current || !restored.current) return;
    let live = true;
    const t = setTimeout(async () => {
      try { const txt = writeProject(await projState(), { fields: true }); if (live) await idb.set('proj', { v: 2, text: txt, ui: { mTab } }); } catch { /* storage full or blocked: the project stays in memory */ }
      savedRef.current = projectSignature({ info: meta, scenarios: scen, settings: { units: sys, inputLevel: lvl, grid: mode, allowFine, flowBasis }, analysis: { ...analysisRef.current, margins }, exports: exportsLog });
    }, 800);
    return () => { live = false; clearTimeout(t); };
  }, [scen, act, mode, sys, lvl, mTab, runs, view, fld, zCut, meta, exportsLog, cmp, allowFine, flowBasis, level, gridChosen, margins]);
  const resetExample = () => {   // explicit reset: example inputs and its precomputed results (asks before replacing own inputs)
    if (JSON.stringify(inp) !== JSON.stringify(DEFAULT_INPUT) && !window.confirm(`Replace the inputs of S${scen.indexOf(cur) + 1} ${cur.name} with the worked example?`)) return false;
    setInp(DEFAULT_INPUT); setMode('quick'); setCancelled(false); showExample(); return true;   // a cancelled run is not the state shown any more
  };
  useEffect(() => { const f = () => { if (!document.fullscreenElement) setVmax(false); }; document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const [lay, setLay] = useState(LAY0), layLoaded = useRef(false);
  const savedRef = useRef(SYNC);
  useEffect(() => { try { const v = JSON.parse(store.get('af-ws') || 'null'); if (v) setLay({ ...LAY0, ...v, max: false }); } catch { /* ignore */ } layLoaded.current = true; }, []);
  useEffect(() => { if (layLoaded.current) store.set('af-ws', JSON.stringify({ ...lay, max: false })); }, [lay]);
  useEffect(() => { setCancelled(false); }, [inp]);
  useEffect(() => { if (err) { setConTab('log'); setLay((l) => ({ ...l, con: l.con === 'collapsed' ? 'compact' : l.con })); } }, [err]);
  useEffect(() => { setSel(null); }, [act]);
  const conTab0 = useRef(conTab); useEffect(() => { if (conTab !== conTab0.current) setConTouched(true); }, [conTab]);
  const dirtyRef = useRef(false);
  useEffect(() => { const f = (e) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ''; } }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f); }, []);
  useEffect(() => {
    if (!wide) return;
    const key = (e) => { if (e.key !== 'Escape') return; if (menu) setMenu(null); else if (dlg) setDlg(null); else if (lay.max) setLay((l) => ({ ...l, max: false })); else if (sel) setSel(null); };
    const down = (e) => { if (menu && !e.target.closest?.('.ws-menu')) setMenu(null); };
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', down);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', down); };
  }, [wide, menu, dlg, lay.max, sel]);
  const hall = useMemo(() => resolveInput(inp), [inp]);
  // input checks (errors, computational limits, warnings) before any model is built; then the model of the chosen grid
  const issues = useMemo(() => inputIssues(inp, { mode, f: issueFmt(sys) }), [inp, mode, sys]);
  const blocking = useMemo(() => issues.filter((x) => x.kind !== 'warning'), [issues]);
  const preview = useMemo(() => { if (checkInput(inp, 'quick').length) return null; try { return buildModel(inp, 'quick'); } catch { return null; } }, [inp]);
  const buildErr = useMemo(() => { if (blocking.length) return null; try { buildModel(inp, mode); return null; } catch (e) { return e.message; } }, [inp, mode, blocking.length]);
  // cells per grid without building the models; over = above the browser solver limit
  const counts = useMemo(() => {
    const q = checkInput(inp, 'quick'), bad = q.some((p) => !/browser solver supports/.test(p));
    return Object.fromEntries(MODES.map(([m]) => { if (bad) return [m, 0]; const c = gridCells(inp, m); return [m, c.exact && c.cells <= MAX_CELLS ? c.cells : 0]; }));
  }, [inp]);
  const over = useMemo(() => Object.fromEntries(MODES.map(([m]) => [m, checkInput(inp, m).some((p) => /browser solver supports/.test(p))])), [inp]);
  const marginIssues = useMemo(() => (level < 2 ? [] : Object.keys(DEFAULT_MARGINS).filter((k) => margins?.[k] != null && !(margins[k] >= MARGIN_RANGE[k][0] && margins[k] <= MARGIN_RANGE[k][1]))), [level, margins]);
  const problemList = useMemo(() => [
    ...blocking.map((x) => ({ t: `${x.msg} ${x.fix}`, id: x.field === 'cells' && lastKey && FID[lastKey] ? FID[lastKey] : idOfField(x.field) })),
    ...(buildErr ? [{ t: buildErr, id: buildErrId(inp, buildErr) }] : []),
    ...marginIssues.map((k) => ({ t: `${MARGIN_NAME[k]} is outside its range. Enter a value in range, or leave blank for the default.`, id: `aMg-${k}` })),
  ], [blocking, buildErr, marginIssues, lastKey]);
  const problems = useMemo(() => problemList.map((p) => p.t), [problemList]);
  const secOfProblem = (p) => secOfId(problemList.find((x) => x.t === p)?.id ?? '');
  const issBy = useMemo(() => { const o = {}; const add = (id, x) => { (o[id] ??= []).push(x); }; issues.forEach((x) => { const id = idOfField(x.field); add(id, x); if (x.field === 'cells' && lastKey && FID[lastKey] && FID[lastKey] !== id) add(FID[lastKey], x); }); if (buildErr) add(problemList.find((p) => p.t === buildErr).id, { kind: 'error', msg: buildErr, fix: '' }); return o; }, [issues, buildErr, lastKey, problemList]);
  useEffect(() => { setErr((e) => (e.startsWith(NOT_STARTED) ? '' : e)); }, [inp, mode]);   // a run that was not started is not the state shown once the inputs change
  const inWarn = issues.filter((x) => x.kind === 'warning').map((x) => `${x.msg} ${x.fix}`);
  const flow = preview?.flow ?? (() => { try { return flowCheck({ racks: inp.rows * inp.racksPerRow, pRackW: inp.pRackKW * 1000, dTserverK: inp.dT, unitsRunning: inp.unitsRun, qUnit: inp.qUnit, tSupC: inp.tSup, altM: inp.altitude, rh: inp.rh, tRhoC: inp.tRho }); } catch { return null; } })();
  const est = (m) => (counts[m] ? estimate(counts[m], m, GRID[m].maxSteps, speed) : null);

  // the run shown: same inputs (this grid mode first, then any), else this scenario's own last run marked as out of
  // date; a scenario never shows another scenario's run (not run = no result)
  const exact = runs.find((r) => r.key === keyOf(inp, mode)) || runs.find((r) => JSON.stringify(r.inp) === JSON.stringify(inp));
  const curSaved = !exact && cur.saved ? cur.saved : null, curSv = curSaved ? savedOf(cur) : null;
  const rec = exact || (curSaved ? null : cur.rec) || null;
  const stale = rec && !exact;
  const model = rec && !stale ? rec.model : preview || rec?.model;
  const lim = limitsOf(rec?.inp || inp);
  const live = rec && !stale ? rec : null;
  // Level 2: the seven-item engineering assessment of a run (production solver; margins from the project settings)
  const mg = useMemo(() => marginsOf(margins), [margins]);
  const engOf = (r) => (r ? engineeringAssessment(r.model, r.result, r.sum, mg) : null);
  const eng = useMemo(() => engOf(live), [live, mg]);
  const auto = useMemo(() => autoRange(fld, live?.field ?? null, live?.model ?? null, pref), [fld, live, pref]);
  const scalar = useMemo(() => (live ? { kind: fld, at: scalarAt(fld, live.field, live.model, pref), lo: (rng ?? auto)[0], hi: (rng ?? auto)[1], bands } : null), [live, fld, rng, auto, bands, pref]);
  const lines = useMemo(() => (live && stream ? streamlines(live.field, live.model, { from: sFrom, perUnit: [6, 12, 24][sDen], perRack: [1, 2, 4][sDen] }) : null), [live, stream, sFrom, sDen]);
  const zones = useMemo(() => (live && fld === 'p' ? pressureZones(live.field, live.model) : null), [live, fld]);
  useEffect(() => { if (!lockRngRef.current) setRng(null); }, [fld, pref]);
  const fmtS = (k, v, d) => (k === 'T' ? fT(v, d) : k === 'U' ? fV(v) : k === 'p' ? fP(v) : `${fmtN(v, d ?? 0)} %`);
  const convS = (k) => (k === 'T' ? U('T') : k === 'U' ? U('V') : k === 'p' ? (sys === 'SI' ? { label: 'Pa', fromSI: (x) => x, toSI: (x) => x } : { label: 'in. w.g.', fromSI: (x) => x / 249.089, toSI: (x) => x * 249.089 }) : { label: '%', fromSI: (x) => x, toSI: (x) => x });

  // Runs: one or more jobs, each in its own Web Worker. Independent runs (scenario compare, grid check) go in
  // parallel on machines with 4+ cores; the solver itself is single-threaded (no SharedArrayBuffer, no COOP/COEP).
  async function simulateMany(specs, label) {
    const started = performance.now();
    for (const sp of specs) { const e = checkInput(sp.inp, sp.mode); if (e.length) throw new NotStarted(`${sp.name}: ${e[0]}`); }
    const models = specs.map((sp) => { try { return buildModel(sp.inp, sp.mode); } catch (e) { throw new NotStarted(`${sp.name}: ${e.message}`); } });
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
    const width = cores >= 4 ? Math.min(specs.length, cores - 1) : 1;
    setBusy({ label, started, width, jobs: specs.map((sp, n) => ({ name: sp.name, mode: sp.mode, prog: null, hist: [], maxSteps: models[n].maxSteps, model: models[n], done: false })) });
    const upd = (n, f) => setBusy((b) => (b ? { ...b, jobs: b.jobs.map((j, k) => (k === n ? f(j) : j)) } : b));
    handle.current = [];
    const one = async (n) => {
      const sp = specs[n], m = models[n], t0 = performance.now();
      if (stopAll.current) throw new FfdCancelled();
      const h = runFfd({ wasmUrl: wasmUrl(), files: m.files, options: modelRunOptions(m) }, (pr) => upd(n, (j) => ({ ...j, prog: pr, hist: [...j.hist, pr] })));
      handle.current.push(h);
      upd(n, (j) => ({ ...j, started: true }));
      const result = await h.result;
      upd(n, (j) => ({ ...j, done: true }));
      if (result.steps > 0 && width === 1) { calibrate(m.cells, sp.mode, result.ms / result.steps); setSpeed(machineFactor()); }
      const r = { key: keyOf(sp.inp, sp.mode), inp: sp.inp, mode: sp.mode, model: m, result, field: makeField(m, result), sum: summarise(m, result), wall: performance.now() - t0, at: new Date().toISOString() };
      setRuns((list) => [r, ...list.filter((x) => x.key !== r.key)].slice(0, 16));
      const k = JSON.stringify(sp.inp);
      setScen((list) => list.map((x) => (JSON.stringify(x.inp) === k ? { ...x, rec: r } : x)));
      return r;
    };
    const out = new Array(specs.length);
    let next = 0;
    await Promise.all(Array.from({ length: width }, async () => { while (next < specs.length) { const n = next++; out[n] = await one(n); } }));
    return out;
  }
  async function guarded(fn) {
    setErr(''); stopAll.current = false;
    try { await fn(); }
    catch (e) { if (e instanceof NotStarted) setErr(`${NOT_STARTED}${e.message}`); else if (!(e instanceof FfdCancelled)) setErr(e.message || String(e)); }
    finally { setBusy(null); handle.current = null; }
  }
  const onRun = () => { setCancelled(false); return guarded(() => simulateMany([{ inp, mode, name: 'Run' }], 'Simulating')); };
  const onCompare = () => guarded(async () => {
    const rs = await simulateMany(CONT.map(([c]) => ({ inp: { ...inp, containment: c }, mode, name: CONT_SHORT[c] })), 'Comparing containment');
    setCompare({ mode, rows: CONT.map(([c], n) => ({ cont: c, rec: rs[n] })) });
  });
  const onGrid = () => guarded(async () => {
    const [q, f] = await simulateMany([{ inp, mode: 'quick', name: 'Quick' }, { inp, mode: 'fine', name: 'Fine' }], 'Grid check');
    const d = q.sum.racks.map((r, n) => Math.abs(r.tIn - f.sum.racks[n].tIn));
    setGridChk({ inp: JSON.stringify(inp), q, f, dMax: f.sum.res.maxInlet - q.sum.res.maxInlet, dRack: Math.max(...d) });
  });
  // scenario manager
  const recOf = (x) => runs.find((r) => r.key === keyOf(x.inp, mode)) || runs.find((r) => JSON.stringify(r.inp) === JSON.stringify(x.inp)) || (x.rec && JSON.stringify(x.rec.inp) === JSON.stringify(x.inp) ? x.rec : null);
  const nextId = () => Math.max(...scen.map((x) => x.id)) + 1;
  const TYPE_NAME = { normal: 'Normal', failure: 'Unit failure', load: 'Custom loads', density: 'Density search', mitigation: 'Mitigation' };
  const onAdd = (type) => {
    const id = nextId(), name = `${TYPE_NAME[type]} ${scen.filter((x) => x.type === type).length + 1}`;
    setScen((list) => [...list, { id, name, type, inp: scenarioInput(type, inp), ...(type === 'mitigation' ? { baseId: cur.id } : {}) }]);
    setAct(id);
    if (type === 'mitigation' || type === 'failure') setCmp([cur.id, id]);
  };
  const onDup = (id) => { const o = scen.find((x) => x.id === id); const nid = nextId(); setScen((list) => [...list, { ...o, id: nid, name: `${o.name} copy`, rec: undefined, saved: undefined, search: undefined, worst: undefined }]); setAct(nid); };
  const onRename = (id, name) => patchScen(id, { name });
  const onDelete = (id) => { if (scen.length < 2) return; const rest = scen.filter((x) => x.id !== id); setScen(rest.map((x) => (x.baseId === id ? { ...x, baseId: rest[0].id } : x))); setCmp((c) => c.filter((x) => x !== id)); if (act === id) setAct(rest[0].id); };
  const onType = (id, type) => patchScen(id, (x) => ({ type, inp: scenarioInput(type, x.inp), ...(type === 'mitigation' && !x.baseId ? { baseId: scen.find((y) => y.id !== id)?.id } : {}) }));
  const onBase = (baseId) => { patchScen(cur.id, { baseId }); setCmp([baseId, cur.id]); };
  const onWorst = () => guarded(async () => {
    const id = cur.id, base = cur.inp, cand = failureCandidates(base);
    const specs = cand.map((u) => ({ inp: { ...base, fanControl: 'demand', unitFail: 'none', unitsOff: [u] }, mode, name: `Unit ${u + 1} off` }));
    const rs = await simulateMany(specs, 'Worst case: unit failure');
    const worst = rs.map((r, n) => ({ unit: cand[n], name: r.model.units[cand[n]]?.name ?? `Unit ${cand[n] + 1}`, tMax: kpis(r).maxServer }));
    const w = worst.reduce((a, x) => (x.tMax > a.tMax ? x : a));
    patchScen(id, { worst, inp: specs[cand.indexOf(w.unit)].inp, rec: rs[cand.indexOf(w.unit)] });
  });
  const onSearch = (rack) => guarded(async () => {
    const id = cur.id, base = cur.inp;
    const res = await densitySearch({ inp: base, rack, limit: passLimit(limitsOf(base)), run: async (i) => { const [r] = await simulateMany([{ inp: i, mode, name: `${rack} at ${fmtN(i.rackKW[rack], 1)} kW` }], `Density search: ${rack}`); return kpis(r).maxServer; } });
    patchScen(id, { rack, search: res });
  });
  const cmpList = cmp.map((id) => scen.find((x) => x.id === id)).filter(Boolean).map((x) => ({ s: x, rec: recOf(x) }));
  // analysis record of a scenario: Level 1 newest run of its inputs, Level 2 its assessment on the recommended grid
  // (or the newest run, marked below the recommendation), Level 3 its OpenFOAM exports
  const fmtAt = (r) => (r.example ? 'worked example' : r.at ? r.at.slice(11, 16) : '');
  const recordOf = (x, rdy0) => {
    const r1 = runForLevel(runs, x.inp, 1).run, sc1 = r1 ? screening(r1) : null, l2 = runForLevel(runs, x.inp, 2), e2 = l2.run ? engOf(l2.run) : null, ex = foamExports(exportsLog, x.id, x.inp), sv = !r1 ? savedOf(x) : null;
    return {
      1: r1 ? { sh: sc1.overall.s, st: sc1.overall.s, cls: sc1.overall.c, d: `${gridName(r1.mode)} · ${fmtAt(r1)}`, items: screeningText(sc1) }
        : sv ? { sh: 'saved', st: 'saved', cls: 'na', d: `${sv.status.state === 'current' ? 'summary only' : 'outdated'} · thermal ${String(sv.summary.verdict ?? '–').toUpperCase()}; run for the full screening` } : { sh: '–', st: 'not run', cls: 'na', d: `${gridName(RECOMMENDED_GRID[1])} recommended` },
      2: e2 ? { st: STATUS_TEXT[e2.overall], cls: ENG_CLS[e2.overall], d: `${gridName(l2.run.mode)} · ${fmtAt(l2.run)}${l2.below ? ' · below recommended grid' : ''}` } : { sh: '–', st: 'not run', cls: 'na', d: `${gridName(RECOMMENDED_GRID[2])} recommended` },
      3: ex.length ? { sh: ex[0].matches ? 'exported' : 'changed', st: ex[0].matches ? 'exported' : 'inputs changed', cls: ex[0].matches ? 'ok' : 'warn', d: `${ex.length} export${ex.length > 1 ? 's' : ''} · last ${ex[0].at.slice(0, 16).replace('T', ' ')}` }
        : { sh: '–', st: rdy0 ? (rdy0.state === 'ready' ? 'ready' : rdy0.state === 'note' ? 'ready, note' : 'not ready') : 'not exported', cls: rdy0 && (rdy0.state === 'blocked' || rdy0.state === 'invalid') ? 'warn' : 'na', d: rdy0 ? (rdy0.state === 'ready' ? 'not exported' : rdy0.text) : 'model preparation for external CFD' },
    };
  };
  const foamModel = live?.model ?? preview;
  const hoOpen = dlg === 'handover' || sheet === 'handover';
  const rdy = useMemo(() => (level === 3 || recOpen || hoOpen ? readiness(foamModel, problems) : null), [level, recOpen, hoOpen, foamModel, problems]);
  const record = recordOf(cur, rdy);
  const recTxt = `${gridName(RECOMMENDED_GRID[level])}${est(RECOMMENDED_GRID[level]) ? ` · ≈ ${fmtDur(est(RECOMMENDED_GRID[level]).typical)}` : ''}`;
  const curExports = foamExports(exportsLog, cur.id, inp);
  /** Model exported for a scenario: its current run, else built on the selected grid. */
  const foamModelOf = (x) => { const r = recOf(x); if (r) return r.model; try { return buildModel(x.inp, mode); } catch { return null; } };
  const hoRows = useMemo(() => (!hoOpen ? [] : scen.map((x, n) => {
    const m = foamModelOf(x), rd = readiness(m, checkInput(x.inp)), l2 = runForLevel(runs, x.inp, 2), r1 = runForLevel(runs, x.inp, 1).run, e2 = l2.run ? engOf(l2.run) : null;
    return { x, n, m, rdy: rd, ex: foamExports(exportsLog, x.id, x.inp), latest: e2 ? { t: `Level 2 · ${STATUS_TEXT[e2.overall]}`, c: ENG_CLS[e2.overall] } : r1 ? (({ overall: o }) => ({ t: `Level 1 · ${o.s}`, c: o.c }))(screening(r1)) : { t: 'not run', c: 'na' },
      reasons: e2 ? e2.items.filter((it) => ['check', 'fail', 'inconclusive'].includes(it.status)).map((it) => `${it.label} ${STATUS_TEXT[it.status]}${it.location ? ` · ${it.location}` : ''}`) : [] };
  })), [hoOpen, scen, runs, mode, exportsLog, mg]);
  const openHandover = (phone) => { setHoSel([cur.id]); if (phone) setSheet('handover'); else setDlg('handover'); };
  const onRunMissing = () => guarded(() => simulateMany(cmpList.filter((x) => !x.rec).map((x) => ({ inp: x.s.inp, mode, name: x.s.name })), 'Running scenarios'));
  const onStop = () => handle.current?.forEach((h) => h.stop());
  const onCancel = () => { stopAll.current = true; setCancelled(true); handle.current?.forEach((h) => h.cancel()); };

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
  /** OpenFOAM case of the active scenario (Export menu), or of scenario x (OpenFOAM Handover; file named after it).
   *  The restriction, the rack-gap confirmation and the automatic consistency check are unchanged. */
  const exportFoam = async (x = null) => {
    const m = x ? foamModelOf(x) : cadModel(); if (!m) return false;
    { const why = foamExportRestriction(m); if (why) { window.alert(why); return false; } }
    if (m.gap && !window.confirm(`${x ? `S${scen.indexOf(x) + 1} ${x.name}: t` : 'T'}his project uses pressure-driven rack gaps. The OpenFOAM case does not reproduce them: every rack keeps its fixed airflow with no gap flow, so its results correspond to a run without rack-gap flow (see README.md in the case). Export anyway?`)) return false;
    const JSZip = (await import('jszip')).default, zip = new JSZip(), dir = zip.folder('airflow-simulation-openfoam');
    let foam;
    try { foam = openFoamCase(m); } catch (e) { window.alert(`${e.message}

The case was not exported, because it would not represent this model.`); return false; }
    for (const [n, t] of Object.entries(foam)) dir.file(n, t, n.startsWith('Allr') || n === 'Allclean' ? { unixPermissions: '755' } : undefined);
    dir.file('constant/triSurface/hall.stl', stl(m));
    const blob = await zip.generateAsync({ type: 'blob', platform: 'UNIX' });
    const file = x ? `airflow-simulation-openfoam-S${scen.indexOf(x) + 1}-${x.name.replace(/[^\w.-]+/g, '_').slice(0, 40)}-${stamp()}.zip` : `airflow-simulation-openfoam-${stamp()}.zip`;
    window.downloadBlob && window.downloadBlob(blob, file);
    let check; try { const c = JSON.parse(foam['exportCheck.json']); check = { ok: !!c.ok, racks: c.summary.racks, itKW: c.summary.itKW, equipKW: c.summary.equipKW, supply_m3s: c.summary.supply_m3s }; } catch { /* no check summary */ }
    const s0 = x ?? cur;
    logExport('openfoam', file, { grid: m.mode, inputKey: inputKey(s0.inp, m.mode), ...(check ? { check } : {}) }, s0);
    return true;
  };
  const exportStl = () => { const m = cadModel(); if (!m) return; const file = `airflow-simulation-geometry-${stamp()}.stl`; save(stl(m), file, 'model/stl'); logExport('stl', file); };
  const exportCsv = () => { const m = cadModel(); if (!m) return; const file = `airflow-simulation-model-${stamp()}.csv`; save(csv(m, rec && !stale ? rec.result.rackTin : undefined), file, 'text/csv'); logExport('csv', file); };
  /** Export history entry for the active scenario (saved with the project). */
  const logExport = (kind, file, extra = {}, s0 = cur) => setExportsLog((l) => [...l, { at: new Date().toISOString(), kind, file, scenario: s0.id, scenarioName: s0.name, grid: rec && !stale ? rec.mode : mode, inputKey: inputKey(s0.inp, mode), ...extra }].slice(-200));
  const exportSelected = async () => { for (const id of hoSel) { const x = scen.find((y) => y.id === id); if (x) await exportFoam(x); } };
  const repList = () => { const l = scen.map((x) => ({ s: x, rec: recOf(x) })).filter((x) => x.rec); return l.length ? l : [{ s: cur, rec }]; };
  const repName = () => `airflow-simulation-report${meta.docNo ? `-${meta.docNo.replace(/[^\w.-]+/g, '_')}` : ''}-${stamp()}`;
  const cmpIds = () => cmp.filter((id) => scen.some((x) => x.id === id && recOf(x)));

  const itKW = preview ? preview.racks.reduce((a2, r) => a2 + r.kW, 0) : inp.rows * inp.racksPerRow * inp.pRackKW;
  const secErr = useMemo(() => { const o = {}; problems.forEach((p) => { const n = secOfProblem(p); o[n] = (o[n] || 0) + 1; }); return o; }, [problems]);
  const inputSecs = (<IssCtx.Provider value={issBy}>
      <Sec n={1} title="Hall geometry" err={secErr[1]} sum={`${fmtN(U('L').fromSI(hall.L), 1)} × ${fmtN(U('L').fromSI(hall.W), 1)} × ${fL(inp.H, 1)}`}>
        <SegR label="Hall sizing" v={inp.autoSize ? 'y' : 'n'} opts={[['y', 'Auto'], ['n', 'Manual']]}
          on={(v) => setInp((o) => (v === 'y' ? { ...o, autoSize: true } : { ...o, ...resolveInput(o), autoSize: false }))} />
        <NumR sys={sys} id="aL" label="Length" q="L" v={hall.L} on={set('L')} ro={inp.autoSize} />
        <NumR sys={sys} id="aW" label="Width" q="L" v={hall.W} on={set('W')} ro={inp.autoSize} />
        <NumR sys={sys} id="aH" label="Height" q="L" v={inp.H} on={set('H')} />
        {at('detailed') && <>
          <SegR label="Return plenum" info v={inp.plenum ? 'y' : 'n'} on={(v) => set('plenum')(v === 'y')} opts={[['y', 'Yes'], ['n', 'No']]} />
          <SegR label="Rows to fan wall" v={inp.orientation} on={set('orientation')} opts={[['perpendicular', 'Perpendicular'], ['parallel', 'Parallel']]} />
          <MultiR sys={sys} label="Cold / hot aisle" q="L" sep="/" items={[['aCa', inp.coldAisle, set('coldAisle'), 'Cold aisle width'], ['aHa', inp.hotAisle, set('hotAisle'), 'Hot aisle width']]} />
          {inp.autoSize && <>
            <NumR sys={sys} id="aFc" label="Fan wall clearance" q="L" v={inp.fwClear ?? 3} on={set('fwClear')} />
            <NumR sys={sys} id="aEc" label="Row end clearance" q="L" v={inp.endClear ?? 1.2} on={set('endClear')} />
          </>}
        </>}
        {at('advanced') && <>
          <SegR label="Cable trays over rows" v={inp.trays ? 'y' : 'n'} on={(v) => set('trays')(v === 'y')} opts={[['n', 'No'], ['y', 'Yes']]} />
          <NumR sys={sys} id="aCol" label="Column grid" q="L" v={inp.columns ?? null} on={(v) => set('columns')(v)} empty="none" />
        </>}
      </Sec>

      <Sec n={2} title="IT racks" err={secErr[2]} sum={`${inp.rows * inp.racksPerRow} racks · ${fmtN(itKW, 0)} kW`}>
        <IntR id="aRows" label="Rows" v={inp.rows} on={set('rows')} max={30} />
        <IntR id="aRpr" label="Racks per row" v={inp.racksPerRow} on={set('racksPerRow')} max={40} />
        <NumR sys={sys} id="aP" label="Rack load" q="P" v={inp.pRackKW} on={set('pRackKW')} />
        <CalcR label="Total IT load" value={fmtN(itKW, 0)} unit="kW" />
        {preview && Math.abs(preview.heatKW - itKW) > 0.05 && <CalcR label="Heat to room air" value={fmtN(preview.heatKW, 0)} unit="kW" />}
        {at('detailed') && <>
          <MultiR sys={sys} label="Rack W×D×H" q="L" sep="×" items={[['aRw', inp.rackW, set('rackW'), 'Rack width'], ['aRd', inp.rackD, set('rackD'), 'Rack depth'], ['aRh', inp.rackH, set('rackH'), 'Rack height']]} />
          <NumR sys={sys} id="aDT" label="Server air ΔT" q="dT" v={inp.dT} on={set('dT')} />
          <MultiR2 label="Servers / U each" items={[<IntIn key="s" id="aSrv" v={inp.servers ?? 10} on={set('servers')} max={60} aria="Servers per rack" />, <input key="u" id="aRu" aria-invalid={issBy.aRu?.some((x) => x.kind !== 'warning') || undefined} type="number" min="1" max="42" step="1" placeholder="–" aria-label="Rack units per server (optional, 42 U rack)" value={inp.ruPerServer ?? ''} onChange={(e) => { const x = parseFloat(e.target.value); if (e.target.value === '') set('ruPerServer')(null); else if (Number.isFinite(x)) set('ruPerServer')(x); }} />]} unit={`= ${serverCount(inp)}`} />
          {!issues.some((x) => x.field === 'rows' || x.field === 'racksPerRow') && <RackLoads inp={inp} setInp={setInp} open={rlOpen} setOpen={setRlOpen} />}
          <PlainR id="aAir" label="Air-cooled share" unit="%" v={inp.airPct ?? null} on={(v) => set('airPct')(v)} empty="100" />
          <div className="af-sub"><span className="af-lbl">Other heat sources<Tip k="Other heat sources" /></span></div>
          <EquipList sys={sys} inp={inp} setInp={setInp} placing={placing} setPlacing={setPlacing} />
        </>}
        {(inp.airPct ?? 100) < 100 && <p className="af-check">Liquid {fmtN(100 - inp.airPct, 0)} % ({fmtN(((100 - inp.airPct) / 100) * (preview ? preview.racks.reduce((a, r) => a + r.kW, 0) : 0), 0)} kW) → <a href="/data-centers/rack-cooling/">Liquid Rack Cooling</a></p>}
        {!at('detailed') && (Object.keys(inp.rackKW ?? {}).length > 0 || (inp.equip ?? []).length > 0) && <p className="af-check">{Object.keys(inp.rackKW ?? {}).length} rack(s) with own load · {(inp.equip ?? []).length} heat source(s) (Detailed)</p>}
        {at('advanced') && <>
          <SegR label="Rack airflow from" v={flowBasis} on={setFlowBasis} opts={[['dT', 'ΔT'], ['kw', 'Per kW']]} />
          {flowBasis === 'kw' && flow && <PerKW sys={sys} rho={flow.rho} dT={inp.dT} on={set('dT')} />}
        </>}
      </Sec>

      <Sec n={3} title="Cooling and fan wall" err={secErr[3]} sum={`${inp.unitsRun} + ${inp.unitsStandby} units${inp.fanWalls === 2 ? ' per side' : ''} · ${flow ? fQ(flow.qSup) : fQ(inp.qUnit)}`}>
        <SegR label="Fan walls" v={String(inp.fanWalls ?? 1)} on={(v) => set('fanWalls')(+v)} opts={[['1', 'One side'], ['2', 'Two sides']]} />
        <MultiInt label={inp.fanWalls === 2 ? 'Run / standby per side' : 'Running / standby'} sep="/" items={[['aUr', inp.unitsRun, set('unitsRun'), 'Running units', 1], ['aUs', inp.unitsStandby, set('unitsStandby'), 'Standby units', 0]]} />
        {(inp.fanControl ?? 'fixed') === 'fixed'
          ? <NumR sys={sys} id="aQu" label="Unit airflow" q="Q" v={inp.qUnit} on={set('qUnit')} />
          : <PlainR id="aMg" label="Airflow margin" tip="Demand airflow margin" unit="×" v={inp.margin ?? null} on={(v) => set('margin')(v)} empty="1.0" />}
        {at('detailed') && <>
          <SegR label="Position" v={inp.fanWall} on={set('fanWall')} opts={[['x0', 'End wall'], ['y0', 'Side wall']]} />
          <SegR label="Airflow control" v={inp.fanControl ?? 'fixed'} on={set('fanControl')} opts={[['fixed', 'Fixed per unit'], ['demand', 'Match demand']]} />
          <NumR sys={sys} id="aQm" label="Unit max airflow" q="Q" v={inp.qMax ?? null} on={(v) => set('qMax')(v)} empty="no cap" />
          <PlainR id="aCk" label="Unit capacity" unit="kW" v={inp.capKW ?? null} on={(v) => set('capKW')(v)} empty="not checked" />
          <NumR sys={sys} id="aUw" label="Unit width" q="L" v={inp.unitW ?? null} on={(v) => set('unitW')(v)} empty="shared" />
          <MultiR sys={sys} label="Discharge from / to" q="L" sep="–" items={[['aFb', inp.fwBottom, set('fwBottom'), 'Unit discharge from (above floor)'], ['aFt', inp.fwTop, set('fwTop'), 'Unit discharge to (above floor)']]} />
          {inp.unitW > 0 && inp.fwTop > inp.fwBottom && <p className="af-check">Unit face {fL(inp.unitW, sys === 'SI' ? 2 : 1)} × {fL(inp.fwTop - inp.fwBottom, sys === 'SI' ? 2 : 1)} · discharge {fV((preview?.qEach ?? inp.qUnit) / (inp.unitW * (inp.fwTop - inp.fwBottom)))}</p>}
        </>}
        {at('advanced') && !inp.unitW && <NumR sys={sys} id="aFwW" label="Supply opening width" q="L" v={inp.fwWidth} on={set('fwWidth')} empty="full" />}
        {preview && <p className="af-check">Each running unit {preview.capped ? <>requested {fQ(preview.qWant)} · delivered <b>{fQ(preview.qEach)}</b> (unit maximum)</> : fQ(preview.qEach)} · {preview.units.filter((u) => u.running).length} running{inp.capKW ? ` · capacity ${fmtN(preview.units.filter((u) => u.running).length * inp.capKW, 0)} kW` : ''}</p>}
        {(preview?.warnings ?? []).map((w) => <p key={w} className="af-check bad">▲ {w}</p>)}
        {flow && <p className={`af-check${flow.ar < 1 ? ' bad' : ''}`}>Need {fQ(flow.qReq)} · supply {fQ(flow.qSup)} · ratio <b>{fmtN(flow.ar, 2)}</b> {flow.ar < 1 ? '▲ less air than the racks draw' : '✓'}</p>}
      </Sec>

      <Sec n={4} title="Containment" err={secErr[4]} sum={`${CONT.find(([c]) => c === inp.containment)[1]}${inp.containment !== 'none' ? (inp.leakage === 'sealed' ? ' · sealed' : ` · ${inp.leakage} leakage`) : ''}`}>
        <SegR label="Containment" v={inp.containment} on={set('containment')} opts={[['none', 'None'], ['cold', 'Cold'], ['hot', 'Hot']]} />
        {at('detailed') && <>
          <SegR id="aLeak" label="Leakage" v={inp.leakage} on={set('leakage')} opts={[['sealed', '0'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High']]} />
          <SegR label="End-of-row doors" v={inp.endDoors ? 'y' : 'n'} on={(v) => set('endDoors')(v === 'y')} opts={[['y', 'Yes'], ['n', 'No']]} />
        </>}
        {at('advanced') && <>
          <SegR label="Blanking gaps" v={blankingOf(inp)} on={set('blanking')} opts={[['low', 'Low'], ['medium', 'Med'], ['high', 'High']]} />
          <SegR label="Rack gaps" v={inp.rackGaps ?? 'fixed'} on={set('rackGaps')} opts={[['fixed', 'Fixed'], ['pressure', 'Pressure']]} />
        </>}
        {inp.rackGaps === 'pressure' && <p className="af-check bad">▲ Pressure-driven rack gaps: bypass and recirculation are sensitive to the time step. Read them as a trend; not reproduced by the OpenFOAM export.</p>}
      </Sec>

      <Sec n={5} title="Operating conditions" err={secErr[5]} sum={`${fT(inp.tSup, 0)} · ${inp.cls === 'Custom' ? `max ${fT(inp.customMax ?? 27, 0)}` : inp.cls}${(inp.unitsOff ?? []).length || (inp.unitFail ?? 'none') !== 'none' ? ' · failure' : ''}`}>
        <NumR sys={sys} id="aTs" label="Supply air" q="T" v={inp.tSup} on={set('tSup')} />
        <SegR label="Pass criterion" v={inp.cls} on={set('cls')} opts={[['A1', 'A1'], ['A2', 'A2'], ['Custom', 'Custom']]} />
        {inp.cls === 'Custom' && <>
          <NumR sys={sys} id="aCmax" label="Max server inlet" q="T" v={inp.customMax ?? 27} on={set('customMax')} />
          <MultiR sys={sys} label="Recommended (optional)" q="T" sep="–" items={[['aCrl', inp.customRecMin ?? null, set('customRecMin'), 'Recommended minimum', '18'], ['aCrh', inp.customRecMax ?? null, set('customRecMax'), 'Recommended maximum', 'none']]} /></>}
        <p className="af-check">{(() => { const c = limitsOf(inp); return inp.cls === 'Custom' ? `Pass: every server inlet ≤ ${fT(c.recMax, 1)}${c.band ? `; warning up to ${fT(c.allMax, 1)}` : ''}` : `${inp.cls} recommended ${fT(c.recMin, 0)}–${fT(c.recMax, 0)}, allowable ${fT(c.allMin, 0)}–${fT(c.allMax, 0)}`; })()}</p>
        {(at('detailed') || (inp.unitFail ?? 'none') !== 'none') && (inp.unitsOff ?? []).length === 0 && <SelR id="aFail" label="Unit failure" v={inp.unitFail ?? 'none'} on={set('unitFail')} opts={Object.entries(FAIL)} />}
        {(inp.unitsOff ?? []).length > 0 && <Iss ids={['aOff']} />}
        {(inp.unitsOff ?? []).length > 0 && <p className="af-check" id="aOff">Units off: <b>{(preview?.units ?? []).filter((u) => u.failed).map((u) => u.name).join(', ')}</b> <button type="button" className="af-link" onClick={() => set('unitsOff')([])}>Clear</button></p>}
        {at('detailed') && <NumR sys={sys} id="aAlt" label="Site altitude" q="L" v={inp.altitude} on={set('altitude')} />}
        {at('advanced') && <>
          <PlainR id="aHum" label="Relative humidity" unit="%" v={inp.rh ?? null} on={(v) => set('rh')(v)} empty="50" />
          <NumR sys={sys} id="aTrho" label="Density temperature" q="T" v={inp.tRho ?? null} on={(v) => set('tRho')(v)} empty="supply" />
        </>}
        {at('detailed') && flow && <p className="af-check">ρ = {fmtN(flow.rho, 3)} kg/m³ (moist air, {fmtN(inp.rh ?? 50, 0)} % RH, {fT(inp.tRho ?? inp.tSup)}, {fL(inp.altitude, 0)})</p>}
      </Sec>

      <Sec n={6} title="Physics and solver" err={secErr[6]} sum={`${MODES.find(([m]) => m === mode)[1]} grid · ${fL(GRID[mode].h, sys === 'SI' ? 1 : 1)}`}>
        <SelR id="aGrid" label="Grid resolution" v={mode} on={pickGrid} opts={MODES.filter(([m]) => m !== 'fine' || allowFine).map(([m, n]) => [m, `${n} · ${GRID[m].h} m · ${over[m] ? 'over the browser limit' : counts[m] ? `${counts[m].toLocaleString('en-US')} cells` : '– cells'}`])} />
        <Iss ids={['aGrid']} />
        <CalcR label="Time step / max steps" value={`${GRID[mode].dt} s / ${GRID[mode].maxSteps}`} unit="" />
        <CalcR label="Convergence" value="ΔT < 0.1 K / 200 steps" unit="" tip="Converged when every rack inlet changes less than 0.1 K over 200 steps, the mass imbalance is below 1 % and the energy balance is within 2 %. Fixed criteria (read-only)." />
        {at('advanced') && <>
          <SelR id="aTu" label="Turbulence model" v={inp.turbulence ?? 'CHEN'} on={set('turbulence')} opts={[['CHEN', 'Chen (default)'], ['CONSTANT', 'Constant νt']]} />
          <div className="af-r af-segr"><span className="af-lbl">Fine grid and grid check<Tip k="Fine grid" /></span>
            <span className="af-tog" role="group" aria-label="Fine grid">{[[false, 'Off'], [true, 'On']].map(([k, t]) => <button key={t} type="button" aria-pressed={allowFine === k} onClick={() => { setAllowFine(k); if (!k && mode === 'fine') setMode('quick'); }}>{t}</button>)}</span></div>
          {allowFine && est('fine') && <p className="af-check">Fine grid: about {fmtDur(est('fine').typical)} for this hall here</p>}
        </>}
      </Sec>

      {level >= 2 && at('advanced') && <Sec n={7} title="Assessment margins" sum={marginsToSave(mg) ? 'project values' : 'defaults'}>
        {[['thermal', 'Thermal margin', U('dT').label, sys === 'SI' ? 1 : 1.8], ['airflow', 'Airflow margin', '%', 100], ['capacity', 'Capacity margin', '%', 100], ['recirc', 'Recirculation threshold', '%', 100], ['bypass', 'Bypass threshold', '%', 100]].map(([k, l, u, f]) => {
          const raw = margins?.[k], [lo, hi] = MARGIN_RANGE[k], bad = raw != null && !(raw >= lo && raw <= hi);
          return <Fragment key={k}><PlainR id={`aMg-${k}`} label={l} tip={k === 'airflow' ? 'Assessment airflow margin' : undefined} unit={u} v={raw == null ? null : +(raw * f).toFixed(4)} empty={String(+(DEFAULT_MARGINS[k] * f).toFixed(2))}
            on={(v) => setMargins((o) => { const n = { ...DEFAULT_MARGINS, ...(o ?? {}), [k]: v == null ? DEFAULT_MARGINS[k] : v / f }; return Object.keys(DEFAULT_MARGINS).every((q) => n[q] === DEFAULT_MARGINS[q]) ? null : n; })} />
            {bad && <p className="af-check af-iss bad" data-issue="error" data-for={`aMg-${k}`}>▲ {l} must be {+(lo * f).toFixed(2)}–{+(hi * f).toFixed(2)} {u}. <span>Enter a value in range, or leave blank for the default {+(DEFAULT_MARGINS[k] * f).toFixed(2)} {u}.</span></p>}</Fragment>;
        })}
      </Sec>}
    </IssCtx.Provider>);


  /* ======================= desktop workstation ======================= */
  lockRngRef.current = lockRng;
  const ready = !!(rec && !stale);
  const pdfOf = (kind) => { if (!ready) return; openReport(repList(), { s: cur, rec }, sys, meta, { kind, cmp: cmpIds(), compare, assess: level >= 2 ? engOf : null, margins: mg }); logExport(`pdf-${kind}`, `${repName()} (print to PDF)`); };
  const xlsxOf = (kind) => { if (!ready || !window.xlsxBlob) return; const file = `${repName()}${kind === 'summary' ? '-summary' : ''}.xlsx`; window.downloadBlob(window.xlsxBlob(sheets(repList(), { s: cur, rec }, sys, meta, kind, level >= 2 ? engOf : null)), file); logExport(`xlsx-${kind}`, file); };
  const act2 = (fn) => () => { setMenu(null); fn(); };
  // unsaved changes: anything material the project file holds (information, scenarios and names, calculation and assessment settings, export history)
  const docSig = projectSignature({ info: meta, scenarios: scen, settings: { units: sys, inputLevel: lvl, grid: mode, allowFine, flowBasis }, analysis: { ...analysisRef.current, margins }, exports: exportsLog });
  if (savedRef.current === SYNC) savedRef.current = docSig;
  const dirty = docSig !== savedRef.current;
  dirtyRef.current = wide && dirty;
  const markSaved = (sig) => { savedRef.current = sig; };
  const newProject = () => { if (dirty && !window.confirm('Discard the unsaved changes and start a new project?')) return; setScen([{ id: 1, name: 'Base', type: 'normal', inp: DEFAULT_INPUT }]); setAct(1); setCmp([]); setCompare(null); setGridChk(null); setSel(null); setMeta(emptyInfo()); setExportsLog([]); analysisRef.current = { margins: null }; setMargins(null); setGridChosen(false); setMode(RECOMMENDED_GRID[level]); savedRef.current = SYNC; };
  /** Save the whole project (file version 2). fields = false: result summaries only, a much smaller file. */
  const saveP2 = async (name, fields = true) => {
    const sig = docSig;
    try { save(writeProject(await projState(), { fields }), name || `airflow-simulation-project-${stamp()}.json`, 'application/json'); markSaved(sig); }
    catch (e) { setErr(`The project could not be saved: ${e.message}`); }
  };
  const saveAs = () => { const n = window.prompt('File name', `${(meta.project || 'airflow-simulation-project').replace(/[^\w.-]+/g, '_')}-${stamp()}.json`); if (n) saveP2(/\.json$/i.test(n) ? n : `${n}.json`); };
  const openP2 = (file) => file && file.text().then(async (t) => {
    try {
      const p = readProjectFile(t);
      if (p.version === 1) { setInp(p.input); setMode(p.mode); setErr(''); savedRef.current = SYNC; return; }   // version 1: inputs of one scenario, as before
      if (dirty && !window.confirm('Open this project and replace the current one? Unsaved changes will be lost.')) return;
      await applyProject(p.project); setErr('');
      if (p.dropped.length) window.alert(`Parts of the project file could not be read and were left out:\n\n${p.dropped.join('\n')}`);
    } catch (e) { setErr(e.message); }
  });
  const solverHash = async () => { try { return await sha256(await wasmBytes()); } catch { return null; } };
  /** Everything the project file holds, from the workspace state. */
  const projState = async () => {
    const solver = await solverHash();
    const buildOf = async (r) => r.build ?? { solver, model: await modelHash(r.model.files, modelRunOptions(r.model)) };
    const results = [];
    for (const x of scen) {
      const r = recOf(x);
      if (r) results.push({ scenario: x.id, rec: { ...r, build: await buildOf(r) }, current: true });
      else if (x.rec) results.push({ scenario: x.id, rec: { ...x.rec, build: await buildOf(x.rec) }, current: false });
      else if (x.saved) { const { status: _s, ...sv } = x.saved; results.push({ scenario: x.id, saved: sv, current: false }); }
    }
    return { info: meta, settings: { units: sys, inputLevel: lvl, grid: mode, allowFine, flowBasis, active: act, compare: cmp, view: { view, field: fld, zCut }, level, gridChosen },
      analysis: { ...analysisRef.current, margins }, scenarios: scen.map(({ rec: _r, saved: _v, ...x }) => x), results, exports: exportsLog, solver, grids: GRID };
  };
  /** Replace the workspace with a version 2 project. Full results come back only when computed with this solver build
   *  and model for the scenario's current inputs; every other saved result stays as a summary with its status. */
  const applyProject = async (P) => {
    const solver = await solverHash(), s = P.settings, scen2 = P.scenarios.map((x) => ({ ...x })), recs = [];
    for (const r of P.results) {
      const x = scen2.find((y) => y.id === r.scenario); if (!x) continue;
      let mh = null; try { const m = buildModel(r.input, r.calc.grid); mh = await modelHash(m.files, modelRunOptions(m)); } catch { /* inputs this model cannot build */ }
      const status = resultStatus(r, x.inp, { solver, model: mh });
      if (r.fields && status.state === 'current') {
        try { recs.push(recOfRun(r.input, r.calc.grid, decodeRun(r.fields), r.calc.wall_s != null ? r.calc.wall_s * 1000 : undefined, r.example, { at: r.at, build: r.build })); continue; } catch { /* damaged fields: keep the summary */ }
      }
      const { fields: _f, ...sv } = r;
      x.saved = { ...sv, status };
    }
    setMeta({ ...emptyInfo(), ...P.info }); setExportsLog(P.exports); analysisRef.current = P.analysis ?? { margins: null }; setMargins(P.analysis?.margins ?? null); setLevelS(s.level ?? 1); setGridChosen(s.gridChosen ?? true);
    setSys(s.units); setLvl(s.inputLevel); setMode(s.grid); setAllowFine(s.allowFine || s.grid === 'fine'); setFlowBasis(s.flowBasis);
    if (s.view) { setView(s.view.view); setFld(s.view.field); setZCut(s.view.zCut); }
    setRuns([]); setCompare(null); setGridChk(null); setSel(null); setPlacing(null);
    setScen(scen2); setAct(s.active); setCmp(s.compare);
    [...recs].reverse().forEach(addRec);
    savedRef.current = SYNC;
    return recs;
  };
  const exitWs = (e) => { if (dirty && !window.confirm('Leave the workspace? Unsaved project changes will be lost.')) e.preventDefault(); else dirtyRef.current = false; };
  const rackIdx = (id) => model?.racks.findIndex((r) => r.id === id) ?? -1;
  const elCutFor = (id) => { const w = model?.racks.find((r) => r.id === id); if (!w) return null; const b = w.box, f = w.facing; const v = f === '-y' ? b.y0 - 0.3 : f === '+y' ? b.y1 + 0.3 : f === '-x' ? b.x0 - 0.3 : b.x1 + 0.3; return Math.max(0.1, Math.min(elRange - 0.1, v)); };
  // ctx 'dp': opened from the pressure finding (pressure field, racks coloured by cold-to-hot dp); otherwise thermal
  const locate = (s, ctx = 'T') => {
    if (!s) return;
    setPrevView((pv) => pv ?? { view, sCut, eCut, zCut, fld, layer, zm });
    if (s.kind === 'server') { setView('elevation'); setECut(elCutFor(s.rack)); } else setView('plan');
    if (ctx === 'dp') { setFld('p'); setLayer('dp'); } else if (fld === 'p' && layer === 'dp') { setFld('T'); setLayer('t'); }
    setLay((l) => ({ ...l, max: false })); setSel({ ...s, ctx });
  };
  const backView = () => { if (!prevView) return; setView(prevView.view); setSCut(prevView.sCut); setECut(prevView.eCut); setZCut(prevView.zCut); setFld(prevView.fld); setLayer(prevView.layer); zmKeep.current = prevView.view !== view ? prevView.zm : null; setZm(prevView.zm); setPrevView(null); setSel(null); };
  const lim2 = live ? limitsOf(live.inp) : lim;
  const selInfo = (() => {
    if (!sel || !live || !model) return null;
    const lm = lim2, crit = (t) => (t > lm.allMax ? { c: 'bad', t: `Above allowable by ${fdT(t - lm.allMax)}` } : t > lm.recMax ? { c: 'warn', t: `Above recommended by ${fdT(t - lm.recMax)}` } : t < lm.recMin ? { c: 'warn', t: 'Below recommended range' } : { c: 'ok', t: 'Within recommended range' });
    const limRow = `Limits: rec. ${fT(lm.recMin, 0)}–${fT(lm.recMax, 0)} · allow. ≤ ${fT(lm.allMax, 0)}`;
    if (sel.kind === 'server') {
      const x = live.sum.servers.find((v) => v.rack === sel.rack && v.n === sel.n); if (!x) return null;
      return { head: `${x.rack} · Server #${x.n}`, val: fT(x.tIn), crit: crit(x.tIn), rows: [`Height ${fmtN(U('L').fromSI(x.z0), 2)}–${fL(x.z1, 2)}`, `Server load ${fmtN(x.kW, 2)} kW`, limRow], z0: x.z0, z1: x.z1 };
    }
    const n = rackIdx(sel.id); if (n < 0) return null;
    const k = live.sum.racks[n], dp = live.sum.dP?.[n], hot = (live.sum.servers ?? []).filter((v) => v.rack === sel.id).sort((p, q) => q.tIn - p.tIn)[0];
    const ctx = sel.ctx ?? (layer === 'dp' ? 'dp' : 'T');
    if (ctx === 'dp' && Number.isFinite(dp) && live.inp.containment !== 'none') {
      const low = live.sum.lowDP.includes(sel.id), tc = crit(k.tIn);
      return { head: `${sel.id} · Cold-to-hot Δp`, val: fP(dp), crit: low ? { c: 'bad', t: 'Negative · recirculation risk' } : { c: 'ok', t: 'Positive · cold side above hot side' }, rows: [`Rack inlet ${fT(k.tIn)} · ${tc.c === 'ok' ? 'thermal OK' : tc.t.toLowerCase()}`, `Rack load ${fmtN(model.racks[n].kW, 1)} kW`, ...(hot ? [`Hottest server #${hot.n} ${fT(hot.tIn)}`] : []), 'Criterion Δp ≥ 0 Pa (contained)'], hotSrv: hot };
    }
    return { head: `${sel.id} · Rack inlet`, val: fT(k.tIn), crit: crit(k.tIn), rows: [`Rack load ${fmtN(model.racks[n].kW, 1)} kW`, ...(Number.isFinite(dp) ? [`Cold-to-hot Δp ${fP(dp)}`] : []), ...(hot ? [`Hottest server #${hot.n} ${fT(hot.tIn)}`] : []), limRow], hotSrv: hot };
  })();
  const status = (() => {
    if (busy) { const j = busy.jobs.find((x) => !x.done) ?? busy.jobs[busy.jobs.length - 1]; return { k: 'run', t: busy.jobs.length > 1 ? `${busy.label} · ${Math.min(busy.jobs.length, busy.jobs.filter((x) => x.done).length + 1)} of ${busy.jobs.length}` : 'Running', d: `step ${j?.prog?.steps ?? 0} / ${j?.maxSteps ?? '–'}`, frac: (j?.prog?.steps ?? 0) / (j?.maxSteps || 1) }; }
    if (problems.length) return { k: 'bad', t: 'Invalid configuration', d: `${problems.length} input error${problems.length > 1 ? 's' : ''}`, go: () => gotoSec(secOfProblem(problems[0])) };
    if (err && err.startsWith(NOT_STARTED)) return { k: 'bad', t: 'Not started', d: err.slice(NOT_STARTED.length), tip: err.slice(NOT_STARTED.length) };
    if (err) return { k: 'bad', t: 'Solver failure', d: 'see Log', go: () => { setConTab('log'); setLay((l) => ({ ...l, con: l.con === 'collapsed' ? 'compact' : l.con })); } };
    if (cancelled) return { k: 'warn', t: 'Cancelled', d: 'run discarded' };
    if (!rec && curSv) return curSv.status.state === 'current' ? { k: 'ok', t: 'Saved result', d: 'summary only · run to view fields', tip: curSv.status.reason } : { k: 'warn', t: 'Saved result outdated', d: 'rerun required', tip: curSv.status.reason };
    if (rec && stale) return { k: 'warn', t: 'Results outdated', d: 'rerun required', tip: 'Inputs changed after this run. The views and results still show the previous inputs until you press Run.' };
    if (rec && rec.example) return { k: 'ok', t: 'Worked example', d: `Converged · ${rec.result.steps} steps`, tip: `Precomputed result: the same solver with identical inputs, generated ${rec.example.generated}. Change an input or press Run to calculate on this device.` };
    if (rec && !rec.result.converged) return { k: 'warn', t: rec.result.stopped ? 'Stopped · not converged' : 'Completed without convergence', d: `${rec.result.steps} steps` };
    if (rec) return { k: 'ok', t: 'Converged', d: `${rec.result.steps} steps` };
    if (boot) return { k: 'idle', t: 'Initializing', d: 'loading the solver' };
    if (exLoad) return { k: 'idle', t: 'Loading worked example', d: 'precomputed result' };
    return { k: 'idle', t: 'Ready', d: 'not run' };
  })();
  const gotoSec = (n) => { setLay((l) => ({ ...l, cfg: true, max: false })); setTimeout(() => { const d = document.querySelector(`.ws-cfg details[data-sec="${n}"]`); if (d) { d.open = true; d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); const i = d.querySelector('input,select'); i?.focus({ preventScroll: true }); } }, 30); };
  const QN = { T: 'Temperature', U: 'Velocity', p: 'Pressure', RI: 'Temperature rise index' };
  const axisOf = view === 'plan' || view === '3d' ? 'z' : (viewGeom(model ?? preview, view, 0)?.cutAxis ?? 'x');
  const sliceMax = view === 'plan' || view === '3d' ? 2.2 : view === 'section' ? secRange : elRange, sliceMin = view === 'plan' || view === '3d' ? 0.3 : 0;
  const setCut = (v) => (view === 'plan' || view === '3d' ? setZCut(v) : view === 'section' ? setSCut(v) : setECut(v));
  const drag = (k) => (e) => {
    e.preventDefault(); const x0 = e.clientX, y0 = e.clientY, el = e.currentTarget.parentElement;
    const st = { cfgW: el.querySelector('.ws-cfg')?.offsetWidth ?? 320, resW: el.querySelector('.ws-res')?.offsetWidth ?? 320, conH: el.querySelector('.ws-con')?.offsetHeight ?? 180 };
    const W = window.innerWidth, H = window.innerHeight;
    const mv = (ev) => setLay((l) => (k === 'cfg' ? { ...l, cfgW: Math.round(Math.min(W * 0.4, Math.max(240, st.cfgW + ev.clientX - x0))) }
      : k === 'res' ? { ...l, resW: Math.round(Math.min(W * 0.4, Math.max(240, st.resW - (ev.clientX - x0)))) }
        : { ...l, conH: Math.round(Math.min(H * 0.6, Math.max(90, st.conH - (ev.clientY - y0)))), con: 'compact' }));
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); document.body.classList.remove('ws-dragging'); };
    document.body.classList.add('ws-dragging');
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  const conEff = !rec && !busy && !err && !conTouched ? 'collapsed' : lay.con;
  const conHpx = conEff === 'collapsed' ? 31 : conEff === 'expanded' ? 'calc(55vh)' : (lay.conH ? `${lay.conH}px` : 'clamp(150px, 21vh, 260px)');

  if (wide) return (
    <WsCtx.Provider value={true}>
      <div className={`af-ws${lay.max ? ' max' : ''}${lay.cfg ? '' : ' nocfg'}${lay.res ? '' : ' nores'}`}
        style={{ '--cfgw': lay.cfgW ? `${lay.cfgW}px` : 'clamp(300px, 22vw, 420px)', '--resw': lay.resW ? `${lay.resW}px` : 'clamp(290px, 22vw, 420px)', '--conh': typeof conHpx === 'number' ? `${conHpx}px` : conHpx }}>
        {/* 1 · application header */}
        <header className="ws-head">
          <div className="ws-brand"><a href="/">Othman Energy Lab</a><i aria-hidden="true" /><span>Airflow Simulation</span></div>
          <nav className="ws-hnav" aria-label="Application">
            <WsMenu id="project" label="Project" menu={menu} setMenu={setMenu}>
              <button type="button" role="menuitem" onClick={act2(newProject)}>New project</button>
              <label className="ws-mi" role="menuitem">Open project…<input type="file" accept=".json,application/json" hidden onChange={(e) => { setMenu(null); openP2(e.target.files?.[0]); e.target.value = ''; }} /></label>
              <button type="button" role="menuitem" onClick={act2(() => saveP2())}>Save project <em>.json</em></button>
              <button type="button" role="menuitem" onClick={act2(() => saveP2(undefined, false))}>Save without result fields <em>smaller file</em></button>
              <button type="button" role="menuitem" onClick={act2(saveAs)}>Save as…</button>
              <hr />
              <button type="button" role="menuitem" onClick={act2(() => setDlg('meta'))}>Project information… <em>{meta.docNo || 'doc no.'}{meta.rev ? ` · rev ${meta.rev}` : ''}</em></button>
              <hr />
              <button type="button" role="menuitem" onClick={act2(() => setLay(LAY0))}>Reset workspace layout</button>
            </WsMenu>
            <WsMenu id="help" label="Help" menu={menu} setMenu={setMenu}>
              <button type="button" role="menuitem" onClick={act2(() => setDlg('guide'))}>User guidance and questions</button>
              <a role="menuitem" href="/articles/how-the-airflow-simulation-works/" target="_blank" rel="noopener">Engineering methodology <em>article</em></a>
              <button type="button" role="menuitem" onClick={act2(() => { setConTab('assume'); setLay((l) => ({ ...l, con: l.con === 'collapsed' ? 'compact' : l.con, max: false })); })}>Simulation assumptions and limitations</button>
              <button type="button" role="menuitem" onClick={act2(() => { setConTab('checks'); setLay((l) => ({ ...l, con: l.con === 'collapsed' ? 'compact' : l.con, max: false })); })}>Numerical verification <em>checks</em></button>
              <hr />
              <a role="menuitem" href="/articles/" target="_blank" rel="noopener">Engineering articles</a>
            </WsMenu>
            <a className="ws-exit" href="/data-centers/" onClick={exitWs}>Exit workspace</a>
          </nav>
        </header>

        {/* 2 · simulation toolbar */}
        <div className="ws-tb">
          <WsMenu id="level" label={<><span className="ws-tl">Level</span><b>{level} {LEVEL_SHORT[level]}</b></>} menu={menu} setMenu={setMenu} cls="ws-lvm" disabled={!!busy}>
            <span className="ws-mh">Analysis level<em className="ws-mhn">S{scen.indexOf(cur) + 1} {cur.name}</em></span>
            {[1, 2, 3].map((n) => <button key={n} type="button" role="menuitemradio" aria-checked={level === n} onClick={act2(() => setLevel(n))}>
              <span className="ws-lvn">{n} {LEVEL_NAME[n]}<small>{n === 3 ? 'Model preparation for external detailed CFD' : `${gridName(RECOMMENDED_GRID[n])} grid recommended${est(RECOMMENDED_GRID[n]) ? ` · ≈ ${fmtDur(est(RECOMMENDED_GRID[n]).typical)}` : ''}`}</small></span>
              <em className={`ws-lvs s-${record[n].cls}`}>{record[n].st}</em></button>)}
          </WsMenu>
          <WsMenu id="scen" label={<><span className="ws-tl">Scenario</span><b>S{scen.indexOf(cur) + 1} {cur.name}</b></>} menu={menu} setMenu={setMenu} cls="ws-scen" keep>
            <div className="ws-scenp">
              <ScenarioBar scen={scen} act={cur.id} setAct={(id) => { setPlacing(null); setAct(id); }} recOf={recOf} savedOf={savedOf} cmp={cmp} setCmp={setCmp} onAdd={onAdd} onDup={onDup} onRename={onRename} onDelete={onDelete} onType={onType} busy={busy} onRunMissing={onRunMissing}>
                <ScenarioTools key={cur.id} s={cur} scen={scen} rec={recOf(cur)} lim={limitsOf(inp)} fT={fT} busy={busy} onWorst={onWorst} onSearch={onSearch} onBase={onBase} />
              </ScenarioBar>
            </div>
          </WsMenu>
          <WsMenu id="grid" label={<><span className="ws-tl">Next run</span><b>{MODES.find(([m]) => m === mode)[1]} · {GRID[mode].h} m</b>{rec && rec.mode !== mode && <i className="ws-recn ws-resg">result {gridName(rec.mode)}</i>}{belowRecommendation(level, mode) && <i className="ws-recn" title={`${gridName(RECOMMENDED_GRID[level])} grid recommended for Level ${level}`}>{gridName(RECOMMENDED_GRID[level])} rec.</i>}</>} menu={menu} setMenu={setMenu} disabled={!!busy}>
            <span className="ws-mh">Grid for the next calculation{rec && <em className="ws-mhn">displayed result: {gridName(rec.mode)}</em>}</span>
            {MODES.filter(([m]) => m !== 'fine' || allowFine).map(([m, n]) => <button key={m} type="button" role="menuitemradio" aria-checked={mode === m} onClick={act2(() => pickGrid(m))}>
              {n} · {GRID[m].h} m{m === RECOMMENDED_GRID[level] && <b className="ws-recg">Recommended for Level {level}</b>} <em>{counts[m] ? counts[m].toLocaleString('en-US') : '–'} cells{est(m) ? ` · ≈ ${fmtDur(est(m).typical)}` : ''}</em></button>)}
            {!allowFine && <button type="button" role="menuitem" onClick={act2(() => setAllowFine(true))}>Enable Fine grid <em>0.2 m · minutes</em></button>}
          </WsMenu>
          <button type="button" className={`ws-status s-${status.k}`} onClick={status.go} disabled={!status.go} aria-live="polite">
            <i aria-hidden="true" /><b>{status.t}</b><span>{status.d}</span>
            {status.k === 'run' && <u aria-hidden="true"><s style={{ width: `${Math.min(100, status.frac * 100).toFixed(1)}%` }} /></u>}
          </button>
          <span className="ws-sp" />
          <WsMenu id="analysis" label="Analysis" menu={menu} setMenu={setMenu} right disabled={!!busy}>
            <button type="button" role="menuitem" onClick={act2(onCompare)} disabled={problems.length > 0}>Compare containment <em>none · cold · hot</em></button>
            <button type="button" role="menuitem" onClick={act2(() => { setAllowFine(true); onGrid(); })} disabled={problems.length > 0}>Grid sensitivity <em>Quick vs Fine</em></button>
            <hr />
            <button type="button" role="menuitem" onClick={act2(() => setMenu('scen'))}>Scenario comparison… <em>{cmp.length} ticked</em></button>
            <button type="button" role="menuitem" onClick={act2(() => { if (cur.type !== 'failure') onAdd('failure'); setTimeout(() => setMenu('scen'), 0); })}>Unit failure analysis…</button>
            <button type="button" role="menuitem" onClick={act2(() => { if (cur.type !== 'density') onAdd('density'); setTimeout(() => setMenu('scen'), 0); })}>Maximum rack density…</button>
            {(compare || gridChk) && <><hr /><button type="button" role="menuitem" onClick={act2(() => { setConTab('analysis'); setLay((l) => ({ ...l, con: l.con === 'collapsed' ? 'compact' : l.con })); })}>Show analysis results</button></>}
          </WsMenu>
          <WsMenu id="export" label="Export" menu={menu} setMenu={setMenu} right>
            <span className="ws-mh">Engineering report{!ready && <em>{rec ? 'rerun first' : 'run first'}</em>}</span>
            <button type="button" role="menuitem" data-export="pdf-summary" onClick={act2(() => pdfOf('summary'))} disabled={!ready}>Executive summary <em>PDF</em></button>
            <button type="button" role="menuitem" id="xpdf" onClick={act2(() => pdfOf('full'))} disabled={!ready}>Full technical report <em>PDF</em></button>
            <button type="button" role="menuitem" data-export="pdf-compare" onClick={act2(() => pdfOf('full'))} disabled={!ready || cmpIds().length < 2}>Scenario comparison report <em>{cmpIds().length < 2 ? 'tick 2–3 scenarios' : `${cmpIds().length} scenarios · PDF`}</em></button>
            <button type="button" role="menuitem" id="xport" onClick={act2(() => xlsxOf('full'))} disabled={!ready}>Results workbook <em>Excel</em></button>
            <hr /><span className="ws-mh">Model files</span>
            <button type="button" role="menuitem" data-export="csv" onClick={act2(exportCsv)} disabled={!cadModel()}>Inputs and boundary conditions <em>CSV</em></button>
            <button type="button" role="menuitem" data-export="stl" onClick={act2(exportStl)} disabled={!cadModel()}>Geometry <em>STL</em></button>
            <button type="button" role="menuitem" data-export="json" onClick={act2(() => saveP2())}>Project <em>JSON</em></button>
            <button type="button" role="menuitem" data-export="openfoam" onClick={act2(() => exportFoam())} disabled={!cadModel()}>OpenFOAM case <em><b className="ws-beta">BETA</b> model preparation for external detailed CFD</em></button>
          </WsMenu>
          {!busy && level === 3 ? <button type="button" className="ws-run ws-xcfd" onClick={() => openHandover(false)} title="Prepare an OpenFOAM case for external detailed CFD">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M2.5 13.5h11" /></svg>Export CFD Case</button>
            : !busy ? <button type="button" className="ws-run" onClick={() => { if (boot) return; setSel(null); onRun(); }} disabled={problems.length > 0 || boot} aria-busy={boot} title={boot ? 'Initializing the solver' : problems.length ? 'Fix the input errors first' : 'Run the simulation'}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2v12l10-6z" /></svg>{boot ? 'Initializing' : 'Run'}</button>
            : <span className="ws-runbusy"><button type="button" className="ws-stop" onClick={onStop} title="Stop and keep the result so far (marked not converged)"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" /></svg>Stop</button>
              <button type="button" className="ws-cancel" onClick={onCancel} title="Cancel and discard the run">Cancel</button></span>}
        </div>

        <div className="ws-body">
          {/* 3 · configuration */}
          {lay.cfg ? <aside className="ws-cfg" aria-label="Configuration">
            <div className="ws-ph"><h2>Configuration</h2>
              <span className="ws-units" role="group" aria-label="Units">{['SI', 'IP'].map((x) => <button key={x} type="button" aria-pressed={sys === x} onClick={() => setSys(x)}>{x === 'SI' ? 'SI' : 'I-P'}</button>)}</span>
              <button type="button" className="ws-ib" onClick={() => setLay((l) => ({ ...l, cfg: false }))} title="Collapse the configuration panel" aria-label="Collapse the configuration panel"><svg viewBox="0 0 16 16"><path d="M10 3 5 8l5 5" /></svg></button></div>
            <div className="ws-lv" role="tablist" aria-label="Configuration level">{LEVELS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={lvl === k} onClick={() => setLvl(k)}>{t}</button>)}</div>
            <div className="ws-cfgb">
              {problems.length > 0 && <ul className="ws-errs" role="alert">{problems.map((p) => <li key={p}><button type="button" onClick={() => gotoSec(secOfProblem(p))}>{p}</button></li>)}</ul>}
              {inputSecs}
              <div className="ws-cfgf"><button type="button" className="af-link" onClick={resetExample}>Reset to the worked example</button></div>
            </div>
          </aside> : <button type="button" className="ws-rail" onClick={() => setLay((l) => ({ ...l, cfg: true }))} title="Show the configuration panel"><svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" /></svg><span>Configuration</span></button>}
          {lay.cfg && <div className="ws-split v" onPointerDown={drag('cfg')} onDoubleClick={() => setLay((l) => ({ ...l, cfgW: null }))} role="separator" aria-orientation="vertical" aria-label="Resize the configuration panel" />}

          <div className="ws-main">
            <div className="ws-top">
              {/* 4 · viewport */}
              <section className="ws-vp" aria-label="Visualization">
                <div className="ws-vtb">
                  <div className="ws-vtabs" role="tablist" aria-label="View">{[['plan', 'Plan'], ['section', 'Section'], ['elevation', 'Elevation'], ['3d', '3D']].map(([v, n]) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}>{n}</button>)}</div>
                  <span className="ws-sp" />
                  <select className="ws-sel" value={fld} onChange={(e) => setFld(e.target.value)} aria-label="Quantity shown">{SCALARS.map(([k]) => <option key={k} value={k}>{QN[k]}</option>)}</select>
                  <WsMenu id="slice" label={<>{axisOf} {fL(cut, 1)}</>} menu={menu} setMenu={setMenu} right keep cls="ws-vm">
                    <div className="ws-slice"><label>{view === 'plan' || view === '3d' ? 'Height above floor' : view === 'section' ? 'Section position' : 'Elevation position'}</label>
                      <input type="range" min={sliceMin} max={sliceMax.toFixed(2)} step="0.1" value={cut} onChange={(e) => setCut(+e.target.value)} aria-label="Slice position" />
                      <span>{fL(cut, 1)}</span></div>
                  </WsMenu>
                  <WsMenu id="display" label="Display" menu={menu} setMenu={setMenu} right keep cls="ws-vm">
                    <div className="ws-disp">
                      <label><input type="checkbox" checked={disp.dims} onChange={(e) => setDisp((d) => ({ ...d, dims: e.target.checked }))} />Dimensions</label>
                      <label><input type="checkbox" checked={disp.rackIds} onChange={(e) => setDisp((d) => ({ ...d, rackIds: e.target.checked }))} />Show rack IDs</label>
                      <label><input type="checkbox" checked={disp.contours} onChange={(e) => setDisp((d) => ({ ...d, contours: e.target.checked }))} />Contour lines</label>
                      <label><input type="checkbox" checked={mesh} onChange={(e) => setMesh(e.target.checked)} />Mesh</label>
                      <label className="ws-dsel">Rack inlet annotations<select value={disp.hotLabels} onChange={(e) => setDisp((d) => ({ ...d, hotLabels: e.target.value }))}><option value="none">Off</option><option value="allow">Above allowable</option><option value="all">Above recommended</option></select></label>
                      <label className="ws-dsel">Racks coloured by<select value={layer} onChange={(e) => setLayer(e.target.value)}><option value="t">Plain</option><option value="dp">Cold-to-hot pressure</option></select></label>
                      <label className="ws-dsel">Velocity vectors<select value={vec} onChange={(e) => setVec(+e.target.value)} disabled={view === '3d'}><option value="0">Off</option><option value="1">1 m</option><option value="0.5">0.5 m</option></select></label>
                      <label><input type="checkbox" checked={stream} onChange={(e) => setStream(e.target.checked)} disabled={!live} />Streamlines</label>
                      {stream && live && <><label className="ws-dsel">Seeds<select value={sFrom} onChange={(e) => setSFrom(e.target.value)}><option value="both">Units + racks</option><option value="units">Fan wall units</option><option value="racks">Rack exhausts</option></select></label>
                        <label className="ws-dsel">Density<select value={sDen} onChange={(e) => setSDen(+e.target.value)}><option value="0">Low</option><option value="1">Medium</option><option value="2">High</option></select></label></>}
                      <label className="ws-dsel">Colour scale<select value={bands} onChange={(e) => setBands(+e.target.value)}><option value="0">Smooth</option><option value="10">10 bands</option><option value="20">20 bands</option></select></label>
                      {fld === 'p' && <label className="ws-dsel">Pressure reference<select value={pref} onChange={(e) => setPref(e.target.value)}><option value="room">Room mean</option><option value="cold">Cold side</option><option value="hot">Hot side</option><option value="ceiling">Ceiling</option></select></label>}
                      <div className="ws-key"><span><i className="k-rack" />Rack (front light)</span><span><i className="k-cont" />Containment</span><span><i className="k-ret" />Return</span><span><i className="k-fwu" />Fan wall unit</span>{model?.units?.some((u) => u.failed) && <span><i className="k-fail" />Failed unit</span>}{model?.obstructions?.length > 0 && <span><i className="k-obs" />Column / tray</span>}{layer === 'dp' && <span><i className="k-dp" />Hot side above cold side</span>}</div>
                    </div>
                  </WsMenu>
                  
                  <button type="button" className="ws-ib" onClick={() => setLay((l) => ({ ...l, max: !l.max }))} title={lay.max ? 'Restore the panels (Esc)' : 'Maximize the visualization'} aria-label={lay.max ? 'Restore the panels' : 'Maximize the visualization'} aria-pressed={lay.max}>
                    <svg viewBox="0 0 16 16">{lay.max ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" /> : <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />}</svg></button>
                </div>
                <div className="ws-canvas">
                  {!model ? <p className="ws-empty">Fix the input errors to show the hall.</p>
                    : view === '3d' ? <View3D model={model} rec={live} z={zCut} lim={lim} fT={fT} scalar={scalar} lines={lines} labelOf={(t) => partLabel(model, live, t, fT, fP)} />
                      : <WsMap model={model} rec={live} view={view} cut={cut} vec={vec} layer={layer} lim={lim} fT={fT} fL={fL} fV={fV} fP={fP} sys={sys} scalar={scalar} mesh={mesh} lines={lines} disp={disp}
                        zm={zm} setZm={setZm} zmKeep={zmKeep} sel={sel} selInfo={selInfo} onSelect={(s) => { setSel(s); setPrevView(null); }} placing={placing != null} onPick={!busy ? onPick : null}
                        onBack={prevView ? backView : null} onEdit={(id) => { setLvl((l) => (l === 'quick' ? 'detailed' : l)); gotoSec(2); setTimeout(() => focusRack(id), 60); }} onLocateServer={(s) => locate(s)} onMax={() => setLay((l) => ({ ...l, max: !l.max }))} max={lay.max} />}
                  {model && <WsLegend kind={fld} conv={convS(fld)} lo={(rng ?? auto)[0]} hi={(rng ?? auto)[1]} bands={bands} auto={auto} rng={rng} setRng={setRng} lock={lockRng} setLock={setLockRng} live={!!live} />}
                  {zones && <div className="ws-zones">Static pressure vs {pref === 'room' ? 'room mean' : pref}: {['cold', 'hot', 'ceiling', 'room'].map((k) => <span key={k}>{k === 'cold' ? 'cold side' : k === 'hot' ? 'hot side' : k} <b>{Number.isFinite(zones[k]) ? fP(zones[k] - (zones[pref] || 0)) : '–'}</b></span>)}</div>}
                  {stale && rec && <div className="ws-stale">Results outdated: the inputs changed after this run. The view shows the new geometry only. Run again.</div>}
                </div>
              </section>
              {lay.res && <div className="ws-split v" onPointerDown={drag('res')} onDoubleClick={() => setLay((l) => ({ ...l, resW: null }))} role="separator" aria-orientation="vertical" aria-label="Resize the results panel" />}
              {/* 5 · results */}
              {lay.res ? <aside className="ws-res" aria-label="Results">
                <div className="ws-ph"><h2>Results</h2><span className="ws-phs">{`S${scen.indexOf(cur) + 1} ${cur.name} · Level ${level}`}</span>
                  <button type="button" className="ws-ib" onClick={() => setLay((l) => ({ ...l, res: false }))} title="Collapse the results panel" aria-label="Collapse the results panel"><svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" /></svg></button></div>
                <WsResults onShowDp={() => { setPrevView((pv) => pv ?? { view, sCut, eCut, zCut, fld, layer, zm }); setFld('p'); setLayer('dp'); setView('plan'); setSel(null); }} pre={{ itKW, nRacks: inp.rows * inp.racksPerRow, flow, cells: counts[mode], h: GRID[mode].h, modeName: MODES.find(([m]) => m === mode)[1], warn: preview?.warnings ?? [] }} rec={rec} stale={stale} saved={curSv} busy={busy} fT={fT} fdT={fdT} fP={fP} fQ={fQ} locate={locate} sel={sel} onExport={() => setMenu('export')} est={est(mode)} mode={mode} problems={problems} level={level} eng={eng} below={!!live && belowRecommendation(level, live.mode)} record={record} recOpen={recOpen} setRecOpen={setRecOpen} setLevel={setLevel} rdy={rdy} lastExport={curExports[0]} onHandover={() => openHandover(false)} margins={mg} recTxt={recTxt} />
              </aside> : <button type="button" className="ws-rail r" onClick={() => setLay((l) => ({ ...l, res: true }))} title="Show the results panel"><svg viewBox="0 0 16 16"><path d="M10 3 5 8l5 5" /></svg><span>Results</span></button>}
            </div>
            <div className="ws-split h" onPointerDown={drag('con')} onDoubleClick={() => setLay((l) => ({ ...l, conH: null, con: 'compact' }))} role="separator" aria-orientation="horizontal" aria-label="Resize the diagnostics console" />
            {/* 6 · console */}
            <WsConsole tab={conTab} setTab={(t) => { setConTab(t); setConTouched(true); setLay((l) => ({ ...l, con: l.con === 'collapsed' ? 'compact' : l.con })); }} state={conEff} setState={(c) => { setConTouched(true); setLay((l) => ({ ...l, con: c })); }}
              busy={busy} rec={live} model={model} problems={problems} warn={[...inWarn, ...(preview?.warnings ?? [])]} flow={flow} err={err} compare={compare} gridChk={gridChk} curInp={inp} speed={speed}
              fT={fT} fdT={fdT} fQ={fQ} fV={fV} onShowCont={(c) => set('containment')(c)} />
          </div>
        </div>
        {dlg === 'meta' && <div className="ws-dlg" role="dialog" aria-modal="true" aria-label="Project information" onPointerDown={(e) => { if (e.target === e.currentTarget) setDlg(null); }}>
          <div className="ws-dlgb"><div className="ws-ph"><h2>Project information</h2><span className="ws-sp" /><button type="button" className="ws-ib" onClick={() => setDlg(null)} aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" /></svg></button></div>
            <ReportMeta meta={meta} setMeta={setMeta} startOpen /></div></div>}
        {dlg === 'handover' && <div className="ws-dlg" role="dialog" aria-modal="true" aria-label="OpenFOAM Handover" onPointerDown={(e) => { if (e.target === e.currentTarget) setDlg(null); }}>
          <div className="ws-dlgb ws-dlgw"><div className="ws-ph"><h2>OpenFOAM Handover</h2><span className="ws-phs"><b className="ws-beta">BETA</b> model preparation for external detailed CFD</span><span className="ws-sp" /><button type="button" className="ws-ib" onClick={() => setDlg(null)} aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" /></svg></button></div>
            <Handover rows={hoRows} sel={hoSel} setSel={setHoSel} onExport={exportSelected} onClose={() => setDlg(null)} log={exportsLog} scen={scen} /></div></div>}
        {dlg === 'guide' && <div className="ws-dlg" role="dialog" aria-modal="true" aria-label="User guidance" onPointerDown={(e) => { if (e.target === e.currentTarget) setDlg(null); }}>
          <div className="ws-dlgb"><div className="ws-ph"><h2>User guidance</h2><span className="ws-sp" /><button type="button" className="ws-ib" onClick={() => setDlg(null)} aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" /></svg></button></div>
            <div className="ws-guide" dangerouslySetInnerHTML={{ __html: (typeof document !== 'undefined' && document.querySelector('.afdoc')?.innerHTML) || '' }} /></div></div>}
      </div>
    </WsCtx.Provider>
  );

  /* ======================= phones and tablets (< 1024 px): Setup | View | Results ======================= */
  const goTab = (t) => { setSheet(null); setMTab(t); };
  const mRun = () => { setSel(null); setPrevView(null); backTab.current = null; setMTab('view'); onRun(); };
  const mLocate = (s, ctx) => { backTab.current = 'results'; locate(s, ctx); setMTab('view'); };
  const mShowDp = () => { backTab.current = 'results'; setPrevView((pv) => pv ?? { view, sCut, eCut, zCut, fld, layer, zm }); setFld('p'); setLayer('dp'); setView('plan'); setSel(null); setMTab('view'); };
  const mBack = prevView ? () => { backView(); if (backTab.current) { setMTab(backTab.current); backTab.current = null; } } : null;
  const mGoSec = (n) => { setMTab('setup'); setTimeout(() => gotoSec(n), 30); };
  const mStatusGo = status.k === 'bad' && problems.length ? () => mGoSec(secOfProblem(problems[0])) : err ? () => { setMTab('view'); setConTab('log'); setDiag(true); } : null;
  const toggleMax = () => {
    const on = !vmax; setVmax(on);
    try { if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch { /* not supported */ }
  };
  const mItem = (fn) => () => { setSheet(null); fn(); };
  const icon = { setup: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5" /><circle cx="12" cy="12" r="6.4" /></svg>,
    view: <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12.5" /><path d="M9 20.5h6M12 16.5v4" /></svg>,
    results: <svg viewBox="0 0 24 24"><path d="M5 20V13M10 20V8M15 20v-9M20 20V4M3 20.5h18" /></svg> };
  const tabsN = [['setup', 'Setup'], ['view', 'View'], ['results', 'Results']];
  return (
    <WsCtx.Provider value={true}>
      <div className={`af-ws af-m${vmax ? ' vmax' : ''}${kbd ? ' kbd' : ''}${mTab === 'view' && !hdrPin ? ' inview' : ''}${mTab === 'view' && !hdrPin && (status.k === 'ok' || status.k === 'idle') && !live?.example && !exLoad ? ' stq' : ''}`} onFocus={(e) => { if (e.target.matches?.('input:not([type=checkbox]):not([type=range]):not([type=file]),select,textarea')) setKbd(true); }} onBlur={() => setKbd(false)}>
        {/* application header */}
        <header className="m-head">
          <a className="m-brand" href="/" aria-label="Othman Energy Lab home">OEL</a><i aria-hidden="true" /><h2>Airflow Simulation</h2>
          <button type="button" className="m-ib m-menu" onClick={() => setSheet('menu')} aria-label="Application menu" aria-haspopup="dialog"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
        </header>

        {/* simulation toolbar: scenario, grid, run */}
        <div className="m-tb">
          {busy ? <span className="m-tbrun" title={`${cur.name} · Level ${level} · ${MODES.find(([m]) => m === mode)[1]} grid`}>S{scen.indexOf(cur) + 1} · L{level} · {MODES.find(([m]) => m === mode)[1]}</span> : <>
            <button type="button" className="m-tbb m-tbs" onClick={() => setSheet('scen')} aria-haspopup="dialog" aria-label={`Scenario S${scen.indexOf(cur) + 1} ${cur.name}`}><span className="m-tbn"><small className="m-appn">Airflow Simulation</small><span className="m-sn"><b>S{scen.indexOf(cur) + 1}</b><span>{cur.name}</span></span></span><svg className="ws-dd" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg></button>
            <button type="button" className="m-tbb m-lvb" onClick={() => setSheet('level')} aria-haspopup="dialog" aria-label={`Analysis level ${level} ${LEVEL_NAME[level]}, ${MODES.find(([m]) => m === mode)[1]} grid for the next run${rec && rec.mode !== mode ? `, displayed result on ${gridName(rec.mode)}` : ''}`}><span className="m-tbn"><small className="m-lvl">Level {level}</small><span>{MODES.find(([m]) => m === mode)[1]}<span className="m-gw"> grid</span></span></span><svg className="ws-dd" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg></button></>}
          <button type="button" className="m-ib m-menu2" onClick={() => setSheet('menu')} aria-label="Application menu"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
          {!busy && level === 3 ? <button type="button" className="ws-run m-run ws-xcfd" onClick={() => openHandover(true)}>Export CFD Case</button>
            : !busy ? <button type="button" className="ws-run m-run" onClick={() => { if (!boot) mRun(); }} disabled={problems.length > 0 || boot} aria-busy={boot}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2v12l10-6z" /></svg>{boot ? 'Initializing' : 'Run'}</button>
            : <span className="m-runbusy"><button type="button" className="ws-stop" onClick={onStop} aria-label="Stop and keep the result so far"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" /></svg><span className="m-bl"><b>Stop</b><small>keep result</small></span></button>
              <button type="button" className="ws-cancel" onClick={onCancel} aria-label="Cancel and discard the run"><span className="m-bl"><b>Cancel</b><small>discard</small></span></button></span>}
        </div>
        <div className={`m-status s-${status.k}`}>
          <button type="button" className="m-stb" onClick={mStatusGo ?? undefined} disabled={!mStatusGo} aria-live="polite">
            <i aria-hidden="true" /><b>{status.t}</b><span>{status.d}</span>
            {status.k === 'run' && <u aria-hidden="true"><s style={{ width: `${Math.min(100, status.frac * 100).toFixed(1)}%` }} /></u>}
          </button>
          {status.tip && <Tip k={status.t} t={status.tip} />}
        </div>

        <div className="m-body">
          {/* Setup */}
          <section className={`m-ws ws-cfg m-setup${mTab === 'setup' ? ' on' : ''}`} aria-label="Setup" aria-hidden={mTab !== 'setup'}>
            <div className="m-scroll">
              <div className="m-ph"><h2>Configuration</h2>
                <span className="ws-units" role="group" aria-label="Units">{['SI', 'IP'].map((x) => <button key={x} type="button" aria-pressed={sys === x} onClick={() => setSys(x)}>{x === 'SI' ? 'SI' : 'I-P'}</button>)}</span></div>
              <div className="ws-lv" role="tablist" aria-label="Configuration level">{LEVELS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={lvl === k} onClick={() => setLvl(k)}>{t}</button>)}</div>
              <div className="ws-cfgb">
                {problems.length > 0 && <ul className="ws-errs" role="alert">{problems.map((p) => <li key={p}><button type="button" onClick={() => gotoSec(secOfProblem(p))}>{p}</button></li>)}</ul>}
                {inputSecs}
                <div className="ws-cfgf"><button type="button" className="af-link" onClick={resetExample}>Reset to the worked example</button></div>
              </div>
            </div>
          </section>

          {/* View */}
          <section className={`m-ws m-view${mTab === 'view' ? ' on' : ''}`} aria-label="View" aria-hidden={mTab !== 'view'}>
            <div className="ws-vtabs m-vtabs" role="tablist" aria-label="View">{[['plan', 'Plan'], ['section', 'Section'], ['elevation', 'Elevation'], ['3d', '3D']].map(([v, n]) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}>{n}</button>)}</div>
            <div className="m-vctl">
              <select className="ws-sel" value={fld} onChange={(e) => setFld(e.target.value)} aria-label="Quantity shown">{SCALARS.map(([k]) => <option key={k} value={k}>{QN[k]}</option>)}</select>
              <button type="button" className="m-vb" aria-pressed={sliceOpen} onClick={() => setSliceOpen(!sliceOpen)} aria-label="Slice position">{axisOf} {fL(cut, 1)}</button>
              <span className="ws-sp" />
              <button type="button" className="m-vb m-ib" onClick={() => setSheet('display')} aria-label="Display settings" aria-haspopup="dialog"><svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg></button>
              <button type="button" className="m-vb m-ib" onClick={toggleMax} aria-pressed={vmax} aria-label={vmax ? 'Exit full screen' : 'Full-screen visualization'}>
                <svg viewBox="0 0 24 24">{vmax ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />}</svg></button>
            </div>
            {sliceOpen && <div className="m-slice"><label htmlFor="mSlice">{view === 'plan' || view === '3d' ? 'Height above floor' : view === 'section' ? 'Section position' : 'Elevation position'}</label>
              <input id="mSlice" type="range" min={sliceMin} max={sliceMax.toFixed(2)} step="0.1" value={cut} onChange={(e) => setCut(+e.target.value)} /><b>{fL(cut, 1)}</b></div>}
            <div className="ws-canvas m-canvas">
              {!model ? <p className="ws-empty">Fix the input errors to show the hall.</p>
                : view === '3d' ? <View3D model={model} rec={live} z={zCut} lim={lim} fT={fT} scalar={scalar} lines={lines} labelOf={(t) => partLabel(model, live, t, fT, fP)} />
                  : <WsMap model={model} rec={live} view={view} cut={cut} vec={vec} layer={layer} lim={lim} fT={fT} fL={fL} fV={fV} fP={fP} sys={sys} scalar={scalar} mesh={mesh} lines={lines} disp={disp}
                    zm={zm} setZm={setZm} zmKeep={zmKeep} sel={sel} selInfo={selInfo} onSelect={(s) => { setSel(s); setPrevView(null); backTab.current = null; }} placing={placing != null} onPick={!busy ? (h) => { if (h.rack && !placing) { mGoSec(2); setTimeout(() => focusRack(h.rack), 60); } else onPick(h); } : null}
                    onBack={mBack} onEdit={(id) => { setLvl((l) => (l === 'quick' ? 'detailed' : l)); mGoSec(2); setTimeout(() => focusRack(id), 90); }} onLocateServer={(s) => locate(s)} onMax={toggleMax} max={vmax} compact reserveB={land ? 0 : 52} reserveL={land ? 58 : 0} inspSlot={land ? inspEl : null} />}
                            {stale && rec && <div className="ws-stale m-stale">Results outdated: inputs changed after this run. Run again.</div>}
              {vmax && <button type="button" className="m-vexit" onClick={toggleMax} aria-label="Exit full screen"><svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg></button>}
            </div>
            <div className="m-inspslot" ref={setInspEl} />
            {model && <div className={`m-leg${live ? '' : ' off'}`}><ColorBar kind={fld} conv={convS(fld)} lo={(rng ?? auto)[0]} hi={(rng ?? auto)[1]} bands={bands} />
              {zones && <span className="m-zones">Static pressure vs {pref === 'room' ? 'room mean' : pref}: {['cold', 'hot', 'ceiling'].filter((k) => k !== pref).map((k) => <span key={k}>{k} <b>{Number.isFinite(zones[k]) ? fP(zones[k] - (zones[pref] || 0)) : '–'}</b></span>)}</span>}
              {layer === 'dp' && view !== '3d' && <span className="af-key"><i className="k-dp" />Hot side above cold side</span>}</div>}
            <button type="button" className="m-diagh" onClick={() => setDiag(true)} aria-haspopup="dialog">
              <span className={`m-dst s-${status.k}`}>{busy ? `Running · step ${busy.jobs.find((j) => !j.done)?.prog?.steps ?? 0}` : !rec && curSv ? (curSv.status.state === 'current' ? 'Saved result' : 'Saved, outdated') : live ? (live.example ? 'Worked example' : live.result.converged ? 'Converged' : 'Not converged') : stale ? 'Outdated' : err ? 'Failed' : 'Not run'}</span>
              <span className="m-dsep" aria-hidden="true">·</span>Diagnostics<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 6.5 5 3.5 8 6.5" /></svg></button>
          </section>

          {/* Results */}
          <section className={`m-ws ws-res m-res${mTab === 'results' ? ' on' : ''}`} aria-label="Engineering results" aria-hidden={mTab !== 'results'}>
            <div className="m-ph"><h2>Engineering results</h2><span className="ws-phs">{`S${scen.indexOf(cur) + 1} · Level ${level}`}</span></div>
            <WsResults narrow onShowDp={mShowDp} pre={{ itKW, nRacks: inp.rows * inp.racksPerRow, flow, cells: counts[mode], h: GRID[mode].h, modeName: MODES.find(([m]) => m === mode)[1], warn: preview?.warnings ?? [] }} rec={rec} stale={stale} saved={curSv} busy={busy} fT={fT} fdT={fdT} fP={fP} fQ={fQ} locate={mLocate} sel={sel} onExport={() => setSheet('export')} est={est(mode)} mode={mode} problems={problems} level={level} eng={eng} below={!!live && belowRecommendation(level, live.mode)} record={record} recOpen={recOpen} setRecOpen={setRecOpen} setLevel={setLevel} rdy={rdy} lastExport={curExports[0]} onHandover={() => openHandover(true)} margins={mg} recTxt={recTxt} />
          </section>
        </div>

        {/* bottom navigation */}
        <nav className="m-nav" aria-label="Workspaces">{tabsN.map(([k, t]) => <button key={k} type="button" aria-current={mTab === k ? 'page' : undefined} onClick={() => goTab(k)}>{icon[k]}<span>{t}</span></button>)}</nav>

        {/* bottom sheets */}
        {sheet && <div className="m-sheetw" onPointerDown={(e) => { if (e.target === e.currentTarget) setSheet(null); }}>
          <div className={`m-sheet m-sh-${sheet}`} role="dialog" aria-modal="true" aria-label={{ menu: 'Menu', scen: 'Scenarios', grid: 'Grid resolution', level: 'Analysis level and grid', handover: 'OpenFOAM Handover', display: 'Display settings', export: 'Export' }[sheet]}>
            <div className="m-shh"><h2>{{ menu: 'Menu', scen: 'Scenarios', grid: 'Grid resolution', level: 'Analysis level', handover: 'OpenFOAM Handover', display: 'Display settings', export: 'Export report' }[sheet]}{sheet === 'handover' && <small className="m-shs">BETA · model preparation for external detailed CFD</small>}</h2>
              <button type="button" className="m-ib" onClick={() => setSheet(null)} aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
            <div className="m-shb">
              {sheet === 'menu' && <div className="m-list">
                <span className="m-lh">Display</span>
                <button type="button" aria-pressed={hdrPin} onClick={mItem(() => { const v = !hdrPin; setHdrPin(v); store.set('af-m-hdr', v ? '1' : '0'); })}>Keep the header in View <em>{hdrPin ? 'on' : 'off: more room for the model'}</em></button>
                <span className="m-lh">Project</span>
                <button type="button" onClick={mItem(newProject)}>New project</button>
                <label className="m-li">Open project…<input type="file" accept=".json,application/json" hidden onChange={(e) => { setSheet(null); openP2(e.target.files?.[0]); e.target.value = ''; }} /></label>
                <button type="button" onClick={mItem(() => saveP2())}>Save project <em>.json</em></button>
                <button type="button" onClick={mItem(() => saveP2(undefined, false))}>Save without result fields <em>smaller file</em></button>
                <button type="button" onClick={mItem(() => setDlg('meta'))}>Project information <em>{meta.docNo || 'doc no.'}{meta.rev ? ` · rev ${meta.rev}` : ''}</em></button>
                <button type="button" onClick={mItem(() => { if (resetExample()) setMTab('view'); })}>Load the worked example <em>400 kW</em></button>
                <span className="m-lh">Analysis</span>
                <button type="button" onClick={mItem(() => { setMTab('view'); onCompare(); })} disabled={!!busy || problems.length > 0}>Compare containment <em>none · cold · hot</em></button>
                <button type="button" onClick={mItem(() => { setAllowFine(true); setMTab('view'); onGrid(); })} disabled={!!busy || problems.length > 0}>Grid sensitivity <em>Quick vs Fine</em></button>
                <button type="button" onClick={() => { if (cur.type !== 'failure') onAdd('failure'); setSheet('scen'); }} disabled={!!busy}>Unit failure analysis</button>
                <button type="button" onClick={() => { if (cur.type !== 'density') onAdd('density'); setSheet('scen'); }} disabled={!!busy}>Maximum rack density</button>
                {(compare || gridChk) && <button type="button" onClick={mItem(() => { setMTab('view'); setConTab('analysis'); setDiag(true); })}>Show analysis results</button>}
                <span className="m-lh">Help</span>
                <button type="button" onClick={mItem(() => setDlg('guide'))}>User guidance and questions</button>
                <a href="/articles/how-the-airflow-simulation-works/" target="_blank" rel="noopener">Engineering methodology <em>article</em></a>
                <button type="button" onClick={mItem(() => { setMTab('view'); setConTab('assume'); setDiag(true); })}>Assumptions and limitations</button>
                <span className="m-lh">Website</span>
                <a href="/data-centers/">Data center tools</a>
                <a href="/">Othman Energy Lab home</a>
              </div>}
              {sheet === 'scen' && <div className="ws-scenp m-scenp">
                <ScenarioBar scen={scen} act={cur.id} setAct={(id) => { setPlacing(null); setAct(id); }} recOf={recOf} savedOf={savedOf} cmp={cmp} setCmp={setCmp} onAdd={onAdd} onDup={onDup} onRename={onRename} onDelete={onDelete} onType={onType} busy={busy} onRunMissing={() => { setSheet(null); setMTab('view'); onRunMissing(); }}>
                  <ScenarioTools key={cur.id} s={cur} scen={scen} rec={recOf(cur)} lim={limitsOf(inp)} fT={fT} busy={busy} onWorst={() => { setSheet(null); setMTab('view'); onWorst(); }} onSearch={(r) => { setSheet(null); setMTab('view'); onSearch(r); }} onBase={onBase} />
                </ScenarioBar></div>}
              {(sheet === 'level' || sheet === 'grid') && <div className="m-list">
                <span className="m-lh">Level · S{scen.indexOf(cur) + 1} {cur.name}</span>
                {[1, 2, 3].map((n) => <button key={n} type="button" aria-pressed={level === n} onClick={mItem(() => setLevel(n))}>{n} {LEVEL_NAME[n]} <em><span className={`s-${record[n].cls}`}>{record[n].st}</span> · {record[n].d}</em></button>)}
                <span className="m-lh">Grid for the next calculation{rec ? ` · displayed result: ${gridName(rec.mode)}` : ''}</span>
                {MODES.filter(([m]) => m !== 'fine' || allowFine).map(([m, n]) => <button key={m} type="button" aria-pressed={mode === m} onClick={mItem(() => pickGrid(m))}>{n} · {GRID[m].h} m{m === RECOMMENDED_GRID[level] ? ` · recommended for Level ${level}` : ''} <em>{counts[m] ? counts[m].toLocaleString('en-US') : '–'} cells{est(m) ? ` · ≈ ${fmtDur(est(m).typical)}` : ''}</em></button>)}
                {!allowFine && <button type="button" onClick={() => setAllowFine(true)}>Enable Fine grid <em>0.2 m · minutes</em></button>}
              </div>}
              {sheet === 'handover' && <Handover phone rows={hoRows} sel={hoSel} setSel={setHoSel} onExport={exportSelected} onClose={() => setSheet(null)} log={exportsLog} scen={scen} />}
              {sheet === 'display' && <div className="ws-disp m-disp">
                <span className="m-lh">Colour scale</span>
                <div className="m-rng"><RangeCtl conv={convS(fld)} auto={auto} rng={rng} setRng={setRng} />
                  <label><input type="checkbox" checked={lockRng} onChange={(e) => { setLockRng(e.target.checked); if (e.target.checked && !rng) setRng(auto); }} />Lock range</label></div>
                <label className="ws-dsel">Colour bands<select value={bands} onChange={(e) => setBands(+e.target.value)}><option value="0">Smooth</option><option value="10">10 bands</option><option value="20">20 bands</option></select></label>
                {fld === 'p' && <label className="ws-dsel">Pressure reference<select value={pref} onChange={(e) => setPref(e.target.value)}><option value="room">Room mean</option><option value="cold">Cold side</option><option value="hot">Hot side</option><option value="ceiling">Ceiling</option></select></label>}
                <span className="m-lh">Overlays</span>
                <label><input type="checkbox" checked={disp.contours} onChange={(e) => setDisp((d) => ({ ...d, contours: e.target.checked }))} />Contour lines</label>
                <label className="ws-dsel">Velocity vectors<select value={vec} onChange={(e) => setVec(+e.target.value)} disabled={view === '3d'}><option value="0">Off</option><option value="1">1 m</option><option value="0.5">0.5 m</option></select></label>
                <label><input type="checkbox" checked={stream} onChange={(e) => setStream(e.target.checked)} disabled={!live} />Streamlines</label>
                {stream && live && <><label className="ws-dsel">Seeds<select value={sFrom} onChange={(e) => setSFrom(e.target.value)}><option value="both">Units + racks</option><option value="units">Fan wall units</option><option value="racks">Rack exhausts</option></select></label>
                  <label className="ws-dsel">Density<select value={sDen} onChange={(e) => setSDen(+e.target.value)}><option value="0">Low</option><option value="1">Medium</option><option value="2">High</option></select></label></>}
                <label><input type="checkbox" checked={mesh} onChange={(e) => setMesh(e.target.checked)} />Mesh</label>
                <span className="m-lh">Racks</span>
                <label className="ws-dsel">Racks coloured by<select value={layer} onChange={(e) => setLayer(e.target.value)}><option value="t">Plain</option><option value="dp">Cold-to-hot pressure</option></select></label>
                <label><input type="checkbox" checked={disp.rackIds} onChange={(e) => setDisp((d) => ({ ...d, rackIds: e.target.checked }))} />Show all rack IDs</label>
                <label className="ws-dsel">Rack inlet annotations<select value={disp.hotLabels} onChange={(e) => setDisp((d) => ({ ...d, hotLabels: e.target.value }))}><option value="none">Off</option><option value="allow">Above allowable</option><option value="all">Above recommended</option></select></label>
                <label><input type="checkbox" checked={disp.dims} onChange={(e) => setDisp((d) => ({ ...d, dims: e.target.checked }))} />Dimensions</label>
                <div className="ws-key"><span><i className="k-rack" />Rack (front light)</span><span><i className="k-cont" />Containment</span><span><i className="k-ret" />Return</span><span><i className="k-fwu" />Fan wall unit</span>{model?.units?.some((u) => u.failed) && <span><i className="k-fail" />Failed unit</span>}{model?.obstructions?.length > 0 && <span><i className="k-obs" />Column / tray</span>}{layer === 'dp' && <span><i className="k-dp" />Hot side above cold side</span>}</div>
              </div>}
              {sheet === 'export' && <div className="m-list">
                <span className="m-lh">Engineering report{!ready && <em>{rec ? ' · rerun first' : ' · run first'}</em>}</span>
                <button type="button" onClick={mItem(() => pdfOf('summary'))} disabled={!ready}>Executive summary <em>PDF</em></button>
                <button type="button" onClick={mItem(() => pdfOf('full'))} disabled={!ready}>Full technical report <em>PDF</em></button>
                <button type="button" onClick={mItem(() => pdfOf('full'))} disabled={!ready || cmpIds().length < 2}>Scenario comparison report <em>{cmpIds().length < 2 ? 'tick 2–3 scenarios' : `${cmpIds().length} scenarios · PDF`}</em></button>
                <button type="button" onClick={mItem(() => xlsxOf('full'))} disabled={!ready}>Results workbook <em>Excel</em></button>
                <span className="m-lh">Model files</span>
                <button type="button" onClick={mItem(exportCsv)} disabled={!cadModel()}>Inputs and boundary conditions <em>CSV</em></button>
                <button type="button" onClick={mItem(exportStl)} disabled={!cadModel()}>Geometry <em>STL</em></button>
                <button type="button" onClick={mItem(() => saveP2())}>Project <em>JSON</em></button>
                <button type="button" onClick={mItem(() => exportFoam())} disabled={!cadModel()}>OpenFOAM case <em>BETA · model preparation for external detailed CFD</em></button>
                <button type="button" onClick={() => setDlg('meta')}>Report details <em>project, document no., revision</em></button>
              </div>}
            </div>
          </div>
        </div>}

        {/* diagnostics drawer */}
        {diag && <div className="m-sheetw" onPointerDown={(e) => { if (e.target === e.currentTarget) setDiag(false); }}>
          <div className="m-sheet m-diag" role="dialog" aria-modal="true" aria-label="Diagnostics">
            <div className="m-shh"><h2>Diagnostics</h2><button type="button" className="m-ib" onClick={() => setDiag(false)} aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
            <WsConsole tab={conTab} setTab={setConTab} state="expanded" setState={() => {}}
              busy={busy} rec={live} model={model} problems={problems} warn={[...inWarn, ...(preview?.warnings ?? [])]} flow={flow} err={err} compare={compare} gridChk={gridChk} curInp={inp} speed={speed}
              fT={fT} fdT={fdT} fQ={fQ} fV={fV} onShowCont={(c) => { set('containment')(c); setDiag(false); }} />
          </div>
        </div>}

        {dlg === 'meta' && <div className="ws-dlg" role="dialog" aria-modal="true" aria-label="Project information" onPointerDown={(e) => { if (e.target === e.currentTarget) setDlg(null); }}>
          <div className="ws-dlgb"><div className="ws-ph"><h2>Project information</h2><span className="ws-sp" /><button type="button" className="ws-ib" onClick={() => setDlg(null)} aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" /></svg></button></div>
            <ReportMeta meta={meta} setMeta={setMeta} startOpen /></div></div>}
        {dlg === 'guide' && <div className="ws-dlg" role="dialog" aria-modal="true" aria-label="User guidance" onPointerDown={(e) => { if (e.target === e.currentTarget) setDlg(null); }}>
          <div className="ws-dlgb"><div className="ws-ph"><h2>User guidance</h2><span className="ws-sp" /><button type="button" className="ws-ib" onClick={() => setDlg(null)} aria-label="Close"><svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" /></svg></button></div>
            <div className="ws-guide" dangerouslySetInnerHTML={{ __html: (typeof document !== 'undefined' && document.querySelector('.afdoc')?.innerHTML) || '' }} /></div></div>}
      </div>
    </WsCtx.Provider>
  );
}

/* ======================= desktop workstation parts ======================= */

const LAY0 = { cfg: true, res: true, max: false, cfgW: null, resW: null, conH: null, con: 'compact' };

/** Menu button with a drop-down panel; one menu open at a time (state in the parent). Arrow keys move between items. */
function WsMenu({ id, label, menu, setMenu, children, right, cls = '', disabled }) {
  const open = menu === id, pop = useRef(null);
  useEffect(() => { if (open) pop.current?.querySelector('button:not([disabled]),a,input,select,label')?.focus({ preventScroll: true }); }, [open]);
  const key = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const it = [...pop.current.querySelectorAll('[role^="menuitem"]:not([disabled])')]; if (!it.length) return;
    e.preventDefault(); const n = it.indexOf(document.activeElement);
    it[(n + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length].focus();
  };
  return <div className={`ws-menu ${cls}`}>
    <button type="button" className="ws-mb" aria-haspopup="true" aria-expanded={open} disabled={disabled} onClick={() => setMenu(open ? null : id)}>{label}<svg className="ws-dd" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg></button>
    {open && <div className={`ws-pop${right ? ' r' : ''}`} ref={pop} role="menu" onKeyDown={key}>{children}</div>}
  </div>;
}

/** Fill a box with the view: centred, undistorted; mouse wheel zoom, drag to pan, click to select, double-click to fit. */
function WsMap({ model, rec, view, cut, vec, layer, lim, fT, fL, fV, fP, sys, scalar, mesh, lines, disp, zm, setZm, zmKeep, sel, selInfo, onSelect, placing, onPick, onBack, onEdit, onLocateServer, onMax, max, compact = false, reserveB = 0, reserveL = 0, inspSlot = null }) {
  const box = useRef(null), cv = useRef(null), tr = useRef(null), drag = useRef(null);
  const [bx, setBx] = useState({ W: 800, H: 500 });
  const [probe, setProbe] = useState(null), [over, setOver] = useState(false), [fontOk, setFontOk] = useState(0);
  const [, setDrawn] = useState(0), [det, setDet] = useState(false), [panMode, setPanMode] = useState(false);
  useEffect(() => { setDet(false); }, [sel]);
  // rack IDs: all when chosen, else only the racks that need attention (and the selected one)
  const ids = useMemo(() => {
    if (disp.rackIds) return true;
    const set = new Set(); const sm = rec?.sum;
    if (sm && lim) { sm.racks.forEach((k, n) => { if (k.tIn > lim.recMax) set.add(model.racks[n]?.id); }); (sm.servers ?? []).forEach((v) => { if (v.tIn > lim.allMax) set.add(v.rack); }); }
    if (sel) set.add(sel.kind === 'server' ? sel.rack : sel.id);
    return [...set].filter(Boolean);
  }, [disp.rackIds, rec, lim, sel, model]);
  useEffect(() => { document.fonts?.ready?.then(() => setFontOk((n) => n + 1)); }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setBx({ W: Math.max(200, el.clientWidth), H: Math.max(160, el.clientHeight) }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => { if (zmKeep?.current) { setZm(zmKeep.current); zmKeep.current = null; } else setZm({ s: 1, x: 0, y: 0 }); }, [view]);
  const [panelH, setPanelH] = useState(0), annoEl = useRef(null), panKey = useRef('');
  const resB = reserveB + (compact && sel && panelH && !inspSlot ? panelH + 8 : 0);    // phones: the drawing fits above the inspection panel and the navigation strip
  const { w, h } = fitSize(model, view, bx.W - 16 - reserveL, bx.H - 16 - resB);
  const left = reserveL + Math.round((bx.W - reserveL - w) / 2), top = Math.round((bx.H - resB - h) / 2);   // reserveL: column for the navigation controls (phone landscape)   // reserveB: strip under the drawing for the navigation controls (phones)
  const rq = zm.s > 2.2 ? 3 : zm.s > 1.2 ? 2 : 1;                // backing resolution follows the zoom (sharp lines and text)
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const r = (window.devicePixelRatio || 1) * rq;
    c.width = Math.round(w * r); c.height = Math.round(h * r);
    const ctx = c.getContext('2d'); ctx.setTransform(r, 0, 0, r, 0, 0);
    tr.current = drawView(ctx, w, h, model, rec, { view, cut, vectors: vec, rackLayer: layer, limits: lim, fmtT: (t) => fT(t, 1), fmtL: (m) => fL(m, 1), scaleBar: sys === 'SI' ? { len: 5, label: '5 m' } : { len: 6.096, label: '20 ft' }, scalar, mesh, theme: 'dark', lines,
      font: '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif', dims: disp.dims, rackIds: ids, hotLabels: disp.hotLabels, contours: disp.contours });
    setDrawn((n) => n + 1);           // the selection note reads the new transform
  }, [model, rec, view, cut, vec, layer, w, h, lim, sys, scalar, mesh, lines, disp, rq, fontOk, ids]);
  const clampZ = (z) => { const s2 = Math.min(8, Math.max(1, z.s)); if (s2 === 1) return { s: 1, x: 0, y: 0 }; return { s: s2, x: Math.min(w * 0.5, Math.max(w * 0.5 - w * s2, z.x)), y: Math.min(h * 0.5, Math.max(h * 0.5 - h * s2, z.y)) }; };
  // wheel zoom about the pointer (non-passive so the page does not scroll)
  useEffect(() => {
    const el = box.current; if (!el) return;
    const wheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(), mx = e.clientX - r.left - left, my = e.clientY - r.top - top;
      setZm((z) => { const s2 = Math.min(8, Math.max(1, z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))), k = s2 / z.s; return clampZ({ s: s2, x: mx - (mx - z.x) * k, y: my - (my - z.y) * k }); }); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  });
  const toModel = (e) => { const r = cv.current.getBoundingClientRect(); return [(e.clientX - r.left) / zm.s, (e.clientY - r.top) / zm.s]; };
  // rack and server at a point; in section and elevation also racks just behind the plane (the elevation sits in the aisle)
  const hitAt = (x, y) => {
    const T = tr.current; if (!T) return null;
    const k = unitAt(model, T, x, y); if (k >= 0) return { unit: k };
    let n = rackAt(model, T, x, y);
    const p = pick(T, x, y); if (!p) return null;
    const g = T.g;
    if (n < 0 && view !== 'plan') {
      let best = 1.6;
      model.racks.forEach((r, i) => { const b = r.box; if (b[g.ha + '0'] <= p[g.ha] && b[g.ha + '1'] >= p[g.ha] && b.z0 <= p.z && b.z1 >= p.z) { const d = Math.max(b[g.cutAxis + '0'] - g.cut, g.cut - b[g.cutAxis + '1'], 0); if (d < best) { best = d; n = i; } } });
    }
    if (n == null || n < 0) return { at: p };
    const id = model.racks[n].id;
    if (view !== 'plan' && rec?.sum?.servers?.length) { const sv = rec.sum.servers.find((v) => v.rack === id && p.z >= v.z0 && p.z <= v.z1); if (sv) return { rack: id, n, server: sv.n, at: p }; }
    return { rack: id, n, at: p };
  };
  // touch: two fingers pinch-zoom about their midpoint (and pan with it); one finger pans; double tap fits the view
  const pts = useRef(new Map()), pinch = useRef(null), lastTap = useRef(0), selAt = useRef(0);   // selAt: ignore the touch ghost click on a note that opens under the finger
  const mid = () => { const [a, b] = [...pts.current.values()], r = box.current.getBoundingClientRect(); return { x: (a.x + b.x) / 2 - r.left - left, y: (a.y + b.y) / 2 - r.top - top, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
  const down = (e) => {
    if (e.button !== 0) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture?.(e.pointerId);
    if (pts.current.size === 2) { pinch.current = { m0: mid(), z: zm }; drag.current = null; setProbe(null); return; }
    if (pts.current.size > 2) return;
    drag.current = { x: e.clientX, y: e.clientY, z: zm, moved: panMode };
  };
  const move = (e) => {
    if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current) { if (pts.current.size < 2) return; const { m0, z } = pinch.current, m = mid(), s2 = Math.min(8, Math.max(1, z.s * m.d / m0.d)), k = s2 / z.s;
      setZm(clampZ({ s: s2 === 1 ? 1.0001 : s2, x: m0.x - (m0.x - z.x) * k + (m.x - m0.x), y: m0.y - (m0.y - z.y) * k + (m.y - m0.y) })); return; }
    const d = drag.current;
    if (d) { const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true; if (d.moved) { setProbe(null); setZm(clampZ({ s: d.z.s === 1 ? 1.0001 : d.z.s, x: d.z.x + dx, y: d.z.y + dy })); } return; }
    if (!tr.current || !cv.current) return;
    const [x, y] = toModel(e), hit = hitAt(x, y), r = box.current.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    setOver(panMode ? 'grab' : placing ? 'crosshair' : hit && (hit.unit != null || hit.rack) ? 'pointer' : zm.s > 1 ? 'grab' : false);
    if (!rec || !hit) { setProbe(null); return; }
    if (hit.rack) { const v = hit.server ? rec.sum.servers.find((q) => q.rack === hit.rack && q.n === hit.server) : null;
      setProbe({ px, py, text: v ? `${hit.rack} · server #${v.n} · inlet ${fT(v.tIn)}` : `${hit.rack} · rack inlet ${fT(rec.sum.racks[hit.n].tIn)}${Number.isFinite(rec.sum.dP?.[hit.n]) ? ` · Δp ${fP(rec.sum.dP[hit.n])}` : ''}` }); return; }
    if (hit.unit != null || !hit.at) { setProbe(null); return; }
    const p = hit.at, u = sampleVel(rec.field, p.x, p.y, p.z), t = sampleT(rec.field, p.x, p.y, p.z), pa = scalarAt('p', rec.field, rec.model)(p.x, p.y, p.z);
    setProbe(Number.isNaN(t) ? { px, py, text: 'panel / obstruction' } : { px, py, grid: [['x, y, z', `${fmtN(U0(sys, p.x), 1)}, ${fmtN(U0(sys, p.y), 1)}, ${fL(p.z, 1)}`], ['T', fT(t)], ['|U|', u ? fV(Math.hypot(...u)) : '–'], ['p', Number.isFinite(pa) ? fP(pa) : '–'], ['RI', `${fmtN((100 * (t - rec.model.input.tSup)) / rec.model.input.dT, 0)} %`]] });
  };
  const up = (e) => {
    pts.current.delete(e.pointerId);
    if (pinch.current) { if (pts.current.size === 0) pinch.current = null; drag.current = null; return; }
    const d = drag.current; drag.current = null; if (!d || d.moved) return;
    if (e.pointerType === 'touch') { const now = Date.now(); if (now - lastTap.current < 320) { lastTap.current = 0; setZm({ s: 1, x: 0, y: 0 }); return; } lastTap.current = now; }
    const [x, y] = toModel(e), hit = hitAt(x, y);
    if (placing) { if (hit?.at) onPick?.({ at: hit.at }); return; }
    if (hit?.unit != null) { onPick?.({ unit: hit.unit }); return; }
    if (hit?.rack) { selAt.current = Date.now(); if (rec) onSelect(hit.server ? { kind: 'server', rack: hit.rack, n: hit.server } : { kind: 'rack', id: hit.rack }); else onPick?.({ rack: hit.rack }); return; }
    onSelect(null);
  };
  // selected rack or server: outline and a leader-line note that follows zoom and pan and stays inside the box
  const anno = (() => {
    if (!sel || !selInfo || !tr.current) return null;
    const T = tr.current, g = T.g, id = sel.kind === 'server' ? sel.rack : sel.id, r = model.racks.find((q) => q.id === id); if (!r) return null;
    const b = r.box, z0 = sel.kind === 'server' && g.va === 'z' ? selInfo.z0 : b[g.va + '0'], z1 = sel.kind === 'server' && g.va === 'z' ? selInfo.z1 : b[g.va + '1'];
    const sx = (v) => left + zm.x + T.X(v) * zm.s, sy = (v) => top + zm.y + T.Y(v) * zm.s;
    const R = { x: sx(b[g.ha + '0']), y: sy(z1), w: (b[g.ha + '1'] - b[g.ha + '0']) * T.s * zm.s, h: (z1 - z0) * T.s * zm.s };
    const rack = sel.kind === 'server' && g.va === 'z' ? { x: R.x, y: sy(b.z1), w: R.w, h: b.z1 * T.s * zm.s } : null;
    if (compact) return { R, rack };
    const ax = R.x + R.w, ay = R.y + R.h / 2, LW = det ? 256 : 196, LH = det ? 92 + selInfo.rows.length * 18 + 30 : 88;
    let lx = ax + 44, ly = ay - LH - 28;
    if (lx + LW > bx.W - 8) lx = R.x - 44 - LW;
    if (lx < 6) lx = Math.max(6, Math.min(bx.W - 8 - LW, ax + 44));
    if (ly < 6) ly = Math.min(bx.H - LH - 46, ay + 28);
    ly = Math.max(6, ly);
    const ex = lx > ax ? lx : lx + LW, ey = ly + (ly > ay ? 0 : LH);
    return { R, rack, ax, ay, lx, ly, ex, ey, LW };
  })();
  useEffect(() => {
    const ph = compact && anno && annoEl.current ? annoEl.current.offsetHeight : 0;
    if (Math.abs(ph - panelH) > 2) setPanelH(ph);
    if (!compact || inspSlot || !anno || !annoEl.current || zm.s < 1.001) return;     // zoomed in: pan the selected rack clear of the panel
    const key = `${JSON.stringify(sel)}|${det}`; if (panKey.current === key) return; panKey.current = key;   // once per selection
    const lo = bx.H - reserveB - ph - 14, R = anno.R;
    let dy = 0;
    if (R.y + R.h > lo) dy = lo - (R.y + R.h) - 10; else if (R.y < 8) dy = 8 - R.y + 10;
    if (Math.abs(dy) > 1) setZm((z) => clampZ({ s: Math.max(z.s, 1.0001), x: z.x, y: z.y + dy }));
  });
  const label = view === 'plan' ? `Plan of the data hall at ${fL(cut, 1)}` : view === 'section' ? 'Section across the rows' : 'Elevation along the rows';
  const zoomBy = (k) => setZm((z) => { const mx = w / 2, my = h / 2, s2 = Math.min(8, Math.max(1, z.s * k)), f = s2 / z.s; return clampZ({ s: s2, x: mx - (mx - z.x) * f, y: my - (my - z.y) * f }); });
  return <div className="ws-map" ref={box} onDoubleClick={(e) => { if (!e.target.closest('button,.ws-anno')) setZm({ s: 1, x: 0, y: 0 }); }}>
    <div className="ws-cvw" style={{ left, top, width: w, height: h, transform: zm.s !== 1 || zm.x || zm.y ? `translate(${zm.x}px, ${zm.y}px) scale(${zm.s})` : undefined }}>
      <canvas ref={cv} style={{ width: `${w}px`, height: `${h}px`, cursor: drag.current?.moved ? 'grabbing' : over || undefined }} role="img" aria-label={`${label}${rec ? ', coloured by the selected field' : ''}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={(e) => { drag.current = null; pinch.current = null; pts.current.delete(e.pointerId); }} onPointerLeave={() => { setProbe(null); }} />
    </div>
    {anno && <svg className="ws-annol" width={bx.W} height={bx.H} aria-hidden="true">
      {anno.rack && <rect x={anno.rack.x} y={anno.rack.y} width={Math.max(2, anno.rack.w)} height={Math.max(2, anno.rack.h)} className="rk" />}
      <rect x={anno.R.x - 2} y={anno.R.y - 2} width={Math.max(4, anno.R.w + 4)} height={Math.max(4, anno.R.h + 4)} className={`hl c-${selInfo.crit.c}`} />
      {!compact && <><polyline points={`${anno.ax + 2},${anno.ay} ${anno.ex},${anno.ey}`} className="ld" /><circle cx={anno.ax + 2} cy={anno.ay} r="2.5" className="dot" /></>}
    </svg>}
    {anno && (inspSlot ? createPortal(<div ref={annoEl} className={`ws-anno${compact ? ' m-insp' : ''}`} style={inspSlot ? undefined : compact ? { bottom: reserveB + 6 } : { left: anno.lx, top: anno.ly, width: anno.LW }} role="status" onClickCapture={(e) => { if (Date.now() - selAt.current < 450) { e.stopPropagation(); e.preventDefault(); } }}>
      <div className="ws-anh"><b>{selInfo.head}</b><button type="button" onClick={() => onSelect(null)} aria-label="Close the note">×</button></div>
      <div className={`ws-anv c-${selInfo.crit.c}`}><b>{selInfo.val}</b><span>{selInfo.crit.t}</span></div>
      {!det ? <button type="button" className="ws-andet" onClick={() => setDet(true)}>View details</button> : <>
        {selInfo.rows.map((t) => <div key={t} className="ws-anr">{t}</div>)}
        <div className="ws-ana">
          {sel.kind === 'rack' && selInfo.hotSrv && <button type="button" onClick={() => onLocateServer({ kind: 'server', rack: sel.id, n: selInfo.hotSrv.n })}>Server elevation</button>}
          {sel.kind === 'rack' && <button type="button" onClick={() => onEdit(sel.id)}>Edit rack load</button>}
          {onBack && <button type="button" onClick={onBack}>Previous view</button>}
          <button type="button" onClick={() => setDet(false)}>Less</button>
        </div></>}
    </div>, inspSlot) : <div ref={annoEl} className={`ws-anno${compact ? ' m-insp' : ''}`} style={inspSlot ? undefined : compact ? { bottom: reserveB + 6 } : { left: anno.lx, top: anno.ly, width: anno.LW }} role="status" onClickCapture={(e) => { if (Date.now() - selAt.current < 450) { e.stopPropagation(); e.preventDefault(); } }}>
      <div className="ws-anh"><b>{selInfo.head}</b><button type="button" onClick={() => onSelect(null)} aria-label="Close the note">×</button></div>
      <div className={`ws-anv c-${selInfo.crit.c}`}><b>{selInfo.val}</b><span>{selInfo.crit.t}</span></div>
      {!det ? <button type="button" className="ws-andet" onClick={() => setDet(true)}>View details</button> : <>
        {selInfo.rows.map((t) => <div key={t} className="ws-anr">{t}</div>)}
        <div className="ws-ana">
          {sel.kind === 'rack' && selInfo.hotSrv && <button type="button" onClick={() => onLocateServer({ kind: 'server', rack: sel.id, n: selInfo.hotSrv.n })}>Server elevation</button>}
          {sel.kind === 'rack' && <button type="button" onClick={() => onEdit(sel.id)}>Edit rack load</button>}
          {onBack && <button type="button" onClick={onBack}>Previous view</button>}
          <button type="button" onClick={() => setDet(false)}>Less</button>
        </div></>}
    </div>)}
    {probe && !drag.current && <span className="ws-probe" style={{ left: Math.min(probe.px + 14, bx.W - 230), top: Math.max(4, probe.py - (probe.grid ? 108 : 34)) }}>
      {probe.grid ? <span className="ws-pg">{probe.grid.map(([k, v]) => <Fragment key={k}><span>{k}</span><b>{v}</b></Fragment>)}</span> : probe.text}</span>}
    <div className="ws-nav" role="toolbar" aria-label="View navigation">
      <button type="button" onClick={() => setPanMode(!panMode)} aria-pressed={panMode} title="Pan: drag the view (also works without this, any time)" aria-label="Pan"><svg viewBox="0 0 16 16"><path d="M8 1.5v13M1.5 8h13M8 1.5 6.2 3.3M8 1.5l1.8 1.8M8 14.5l-1.8-1.8M8 14.5l1.8-1.8M1.5 8l1.8-1.8M1.5 8l1.8 1.8M14.5 8l-1.8-1.8M14.5 8l-1.8 1.8" /></svg></button>
      <button type="button" onClick={() => zoomBy(1.4)} title="Zoom in (mouse wheel)" aria-label="Zoom in"><svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" /></svg></button>
      <button type="button" onClick={() => zoomBy(1 / 1.4)} title="Zoom out (mouse wheel)" aria-label="Zoom out" disabled={zm.s <= 1}><svg viewBox="0 0 16 16"><path d="M3 8h10" /></svg></button>
      <button type="button" onClick={() => setZm({ s: 1, x: 0, y: 0 })} title="Fit to view (double-click)" aria-label="Fit to view"><svg viewBox="0 0 16 16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /><rect x="5.5" y="5.5" width="5" height="5" /></svg></button>
      <span className="ws-navt">{zm.s > 1.001 ? `${Math.round(zm.s * 100)} %` : '100 %'}</span>
      {onBack && <button type="button" className="ws-navb" onClick={onBack}>Previous view</button>}
    </div>
  </div>;
}
const U0 = (sys, m) => UNITS[sys].L.fromSI(m);

/** Vertical colour legend: quantity and unit, max at the top, ticks; auto or manual range, lock across scenarios, out-of-range marks. */
function WsLegend({ kind, conv, lo, hi, bands, auto, rng, setRng, lock, setLock, live }) {
  const [edit, setEdit] = useState(false);
  const a = conv.fromSI(lo), b = conv.fromSI(hi), d = tickDec(Math.abs(b - a)), n = 6;
  const ticks = Array.from({ length: n }, (_, k) => b - (b - a) * k / (n - 1));
  const overHi = rng && auto && auto[1] > rng[1] + 1e-9, overLo = rng && auto && auto[0] < rng[0] - 1e-9;
  const put = (k, txt) => { const x = parseFloat(txt); if (!Number.isFinite(x)) return; const r = [...(rng ?? [lo, hi])]; r[k] = conv.toSI(x); if (r[1] > r[0]) setRng(r); };
  const name = { T: 'Temperature', U: 'Velocity', p: 'Pressure', RI: 'Rise index' }[kind];
  return <div className={`ws-leg${live ? '' : ' off'}`} aria-label={`${name} colour scale ${fmtN(a, d)} to ${fmtN(b, d)} ${conv.label}`}>
    <div className="ws-lgh"><b>{name}</b><span>{conv.label}</span></div>
    <div className="ws-lgb">
      <span className={`ws-oor${overHi ? ' on' : ''}`} title={overHi ? 'Values above the range' : undefined}>▲</span>
      <div className="ws-lgbar"><i style={{ background: cssScale(bands).replace('90deg', '0deg') }} />
        <span className="ws-lgt">{ticks.map((t, k) => <span key={k} style={{ top: `${(100 * k) / (n - 1)}%` }}>{fmtN(t, d)}</span>)}</span></div>
      <span className={`ws-oor${overLo ? ' on' : ''}`} title={overLo ? 'Values below the range' : undefined}>▼</span>
    </div>
    <div className="ws-lgc">
      <button type="button" aria-pressed={!rng} onClick={() => { setRng(null); setEdit(false); }} title="Range from the result">Auto</button>
      <button type="button" aria-pressed={!!rng} onClick={() => { if (!rng) setRng([lo, hi]); setEdit(!edit || !rng); }} title="Type the range">Manual</button>
      {edit && rng && <span className="ws-lgin"><input type="number" step="any" defaultValue={+b.toFixed(d)} key={`hi${hi}`} onBlur={(e) => put(1, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && put(1, e.target.value)} aria-label="Range maximum" />
        <input type="number" step="any" defaultValue={+a.toFixed(d)} key={`lo${lo}`} onBlur={(e) => put(0, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && put(0, e.target.value)} aria-label="Range minimum" /></span>}
      <label title="Keep this range when switching scenarios or quantities"><input type="checkbox" checked={lock} onChange={(e) => { setLock(e.target.checked); if (e.target.checked && !rng) setRng([lo, hi]); }} />Lock</label>
      {rng && <button type="button" onClick={() => { setRng(null); setLock(false); setEdit(false); }} title="Back to the automatic range">Reset</button>}
    </div>
  </div>;
}

/** Results panel: before a run a design summary (preliminary checks); after a run the conclusion, essential temperatures and indicators.
 *  Detail goes into expandable sections; the export button stays at the bottom of the panel. */
/** Level 2: the seven-item engineering assessment (engineering.ts) of the run shown. Items other than PASS open to the
 *  deficiency, location, consequence, recommended investigation and uncertainty. Values come from the production solver. */
function EngBlock({ eng, narrow, below, mode, level, stale, margins: m, fdT, locate, thermGo, thermGl, onShowDp, worstDp }) {
  const D = [['observation', 'Observation'], ['deficiency', 'Deficiency'], ['location', 'Location'], ['consequence', 'Consequence'], ['action', 'Recommended investigation'], ['uncertainty', 'Uncertainty']];
  const open = eng.items.filter((x) => x.status !== 'pass' || x.key === 'numerical' || x.observation);
  const mtxt = `Margins: thermal ${fdT(m.thermal)}, airflow ${Math.round(m.airflow * 100)} %, capacity ${Math.round(m.capacity * 100)} %, recirculation ${Math.round(m.recirc * 100)} %, bypass ${Math.round(m.bypass * 100)} % (preliminary screening policies, not numerical uncertainty).`;
  return <>
    <h3 className="ws-rh ws-rh0">Engineering assessment<Tip k="Engineering assessment" t={`Seven items, each assessed on its own, from the production solver result. ${mtxt} Overall: the worst item; at least CHECK while the cooling capacity is not assessed.`} /></h3>
    <div className="ws-engv"><span className={`ws-st s-${ENG_CLS[eng.overall]}`}>{STATUS_TEXT[eng.overall]}</span><span>Overall · {gridName(mode)} grid</span></div>
    {below && <p className="s-warn ws-pw">{gridName(mode)} grid: below the {gridName(RECOMMENDED_GRID[level])} grid recommended for an engineering assessment.</p>}
    <table className="ws-eng2"><thead><tr><th>Item · finding</th><th>Status</th></tr></thead><tbody>
      {eng.items.map((x) => <tr key={x.key}><th>{x.label}<small>{x.finding}</small></th><td className={`ws-st s-${ENG_CLS[x.status]}`}>{STATUS_TEXT[x.status]}</td></tr>)}
    </tbody></table>
    {open.map((x) => <details key={x.key} className={`ws-engd f-${ENG_CLS[x.status]}`} open={!narrow && (x.status === 'fail')}>
      <summary><b>{x.label}</b><span className={`ws-st s-${ENG_CLS[x.status]}`}>{STATUS_TEXT[x.status]}</span></summary>
      <dl className="ws-ora">{D.filter(([k]) => x[k]).map(([k, t]) => <Fragment key={k}><dt>{t}</dt><dd>{x[k]}</dd></Fragment>)}</dl>
      {!stale && x.key === 'thermal' && thermGo && <span className="ws-fbtn"><button type="button" className="ws-sbtn" onClick={() => locate(thermGo)}>{thermGl}</button></span>}
      {!stale && x.key === 'distribution' && x.status === 'check' && worstDp && <span className="ws-fbtn"><button type="button" className="ws-sbtn" onClick={onShowDp}>Show on plan</button><button type="button" className="ws-sbtn" onClick={() => locate({ kind: 'rack', id: worstDp }, 'dp')}>Locate {worstDp}</button></span>}
    </details>)}
    <h4 className="ws-englh">Limitations for this decision</h4>
    <ul className="ws-engl">{limitations(eng).map((t) => <li key={t}>{t}</li>)}</ul>
  </>;
}

function WsResults({ pre, rec, stale, saved, busy, fT, fdT, fP, fQ, locate, sel, onExport, est, mode, problems, onShowDp, narrow = false, level = 1, eng, below, record, recOpen, setRecOpen, setLevel, rdy, lastExport, onHandover, margins, recTxt }) {
  const gridNote = rec && rec.mode !== mode && <p className="ws-gridn" role="note">Displayed result: <b>{gridName(rec.mode)}</b> grid · next calculation: <b>{gridName(mode)}</b> grid</p>;
  const lvTop = record && <>
    <LevelRecord record={record} level={level} open={recOpen} setOpen={setRecOpen} setLevel={setLevel} />
    {level === 3 && <><h3 className="ws-rh">OpenFOAM Handover<Tip k="OpenFOAM Handover" t="Model preparation for external detailed CFD: the OpenFOAM case is generated from the scenario inputs and checked against this model before it is written. The handover records exports; it does not run, track or report detailed CFD." /></h3>
      <table className="ws-kv ws-pre"><tbody>
        <tr><th>Export readiness</th><td className={`s-${{ ready: 'ok', note: 'warn', blocked: 'bad', invalid: 'bad' }[rdy?.state] ?? 'na'}`}>{rdy?.text ?? '–'}</td></tr>
        <tr><th>Last export</th><td className={lastExport && !lastExport.matches ? 's-warn' : ''}>{lastExport ? `${lastExport.at.slice(0, 16).replace('T', ' ')} · ${lastExport.matches ? 'matches the inputs' : 'inputs changed since'}` : 'not exported'}</td></tr>
      </tbody></table>
      <span className="ws-fbtn"><button type="button" className="ws-sbtn" onClick={onHandover}>Export CFD Case…</button></span></>}
  </>;
  const foot = <div className="ws-resf"><button type="button" className="ws-expb" onClick={onExport} disabled={!rec || stale}>Export report<svg className="ws-dd" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg></button></div>;
  if (!rec) {
    const f = pre.flow;
    const sv = saved, ss = sv?.summary, cur = sv?.status.state === 'current';
    return <><div className="ws-resb">
      {lvTop}
      {sv && <><h3 className="ws-rh">Saved result<Tip k="Saved result" t="Result read from the project file. Current: same inputs, solver build and model as when it was computed. Outdated: the inputs changed afterwards, or it comes from another solver build or model version. Saved without fields, the maps and the detailed results need a new run." /></h3>
        <table className="ws-kv ws-pre"><tbody>
          <tr><th>Status</th><td className={cur ? '' : 's-warn'}>{cur ? 'Current · summary only' : 'Outdated'}</td></tr>
          {!cur && <tr><th>Reason</th><td>{sv.status.reason}</td></tr>}
          <tr><th>Verdict</th><td>{String(ss.verdict ?? '–').toUpperCase()}</td></tr>
          <tr><th>Max server inlet</th><td>{fT(ss.maxServer)}</td></tr>
          <tr><th>Worst rack recirculation</th><td>{pct(ss.recircWorst, 1)}</td></tr>
          {Number.isFinite(ss.minDP) && <tr><th>Min cold-to-hot Δp, indicative</th><td>{fP(ss.minDP)}</td></tr>}
          <tr><th>Calculated</th><td>{sv.calc.grid[0].toUpperCase() + sv.calc.grid.slice(1)}{sv.calc.cellSize ? ` · ${sv.calc.cellSize} m` : ''} · {sv.calc.converged ? 'converged' : sv.calc.stopped ? 'stopped' : 'not converged'} · {sv.calc.steps} steps{sv.at ? ` · ${sv.at.slice(0, 16).replace('T', ' ')}` : ''}</td></tr>
        </tbody></table>
        <p className="ws-lim">{cur ? 'Run again to view the maps and the detailed results.' : 'Kept for reference; run again for results of the current inputs.'}</p></>}
      <h3 className="ws-rh">Design summary<Tip k="Design summary" t="Calculated from the inputs before the simulation: a preliminary check only. The simulated results replace this summary after the run." /></h3>
      <table className="ws-kv ws-pre"><tbody>
        <tr><th>Total IT load</th><td>{fmtN(pre.itKW, 0)} kW</td></tr>
        <tr><th>Racks</th><td>{pre.nRacks}</td></tr>
        {f && <><tr><th>Required airflow</th><td>{fQ(f.qReq)}</td></tr>
          <tr><th>Available airflow</th><td>{fQ(f.qSup)}</td></tr>
          <tr><th>Airflow ratio</th><td className={f.ar < 1 ? 's-bad' : ''}>{fmtN(f.ar, 2)}</td></tr></>}
        <tr><th>Grid</th><td>{pre.modeName} · {pre.h} m</td></tr>
        {pre.cells ? <tr><th>Mesh cells</th><td>{pre.cells.toLocaleString('en-US')}</td></tr> : null}
        <tr><th>Est. run time</th><td>{est ? `${fmtDur(est.typical)}` : '–'}</td></tr>
        {recTxt && <tr><th>Recommended for Level {level}</th><td className={belowRecommendation(level, mode) ? 's-warn' : ''}>{recTxt}</td></tr>}
      </tbody></table>
      <h3 className="ws-rh">Readiness</h3>
      {busy ? <p className="ws-ready">Simulation running…</p>
        : problems.length ? <ul className="ws-plist">{problems.map((x) => <li key={x} className="s-bad">{x}</li>)}</ul>
          : <p className="ws-ready ok">Configuration valid · ready to run</p>}
      {f && f.ar < 1 && <p className="s-bad ws-pw">Supply airflow is below the rack demand.</p>}
      {pre.warn.map((w) => <p key={w} className="s-warn ws-pw">{w}</p>)}
      <p className="ws-lim">Preliminary checks from the inputs, not simulated results. {REPORT_NOTE}</p>
    </div>{foot}</>;
  }
  const { sum, result, model, inp } = rec, r = sum.res, c = limitsOf(inp), flow = model.flow;
  const S = sum.servers ?? [], hotS = S.reduce((a, x) => (!a || x.tIn > a.tIn ? x : a), null);
  const minIn = sum.racks.reduce((a, k, n) => (!a || k.tIn < a.t ? { t: k.tIn, id: model.racks[n].id } : a), null);
  const sAllow = S.filter((x) => x.tIn > c.allMax), sRec = S.filter((x) => x.tIn > c.recMax);
  const kAllow = sum.racks.filter((k) => k.tIn > c.allMax), kRec = sum.racks.filter((k) => k.tIn > c.recMax);
  const custom = inp.cls === 'Custom', cn = custom ? 'custom criterion' : `ASHRAE ${inp.cls}`;
  const lims = custom ? `Custom criterion: maximum server inlet ${fT(c.allMax, 1)}${c.band ? `, recommended up to ${fT(c.recMax, 1)}` : ''}.` : `${cn}: recommended ${fT(c.recMin, 0)}–${fT(c.recMax, 0)}, allowable ${fT(c.allMin, 0)}–${fT(c.allMax, 0)}.`;
  // status text only when a value is outside the recommended range
  const st = (t) => (t > c.allMax ? ['FAIL', 'bad'] : t > c.recMax ? ['ABOVE REC.', 'warn'] : t < c.recMin ? ['BELOW REC.', 'warn'] : ['', 'ok']);
  const find = (() => {
    if (sAllow.length) { const w = [...sAllow].sort((p, q) => q.tIn - p.tIn)[0]; return { c: 'bad', s: 'FAIL', k: 'Server inlet temperature', h: 'Server inlet limit exceeded', t: `${sAllow.length} server inlet${sAllow.length > 1 ? 's' : ''} above allowable ${fT(c.allMax, 1)}`, go: { kind: 'server', rack: w.rack, n: w.n }, gl: `Locate ${w.rack} #${w.n}`, f: `${sAllow.length} server inlet${sAllow.length > 1 ? 's' : ''} above allowable`, kv: [['Allowable inlet', fT(c.allMax, 1)], ['Server inlets above', `${sAllow.length} of ${S.length}`]] }; }
    if (kAllow.length) { const w = r.worst; return { c: 'bad', s: 'FAIL', k: 'Rack inlet temperature', h: 'Rack inlet limit exceeded', t: `${kAllow.length} rack inlet${kAllow.length > 1 ? 's' : ''} above allowable ${fT(c.allMax, 1)}`, go: w && { kind: 'rack', id: w.id }, gl: w && `Locate ${w.id}`, f: `${kAllow.length} rack inlet${kAllow.length > 1 ? 's' : ''} above allowable`, kv: [['Allowable inlet', fT(c.allMax, 1)], ['Rack inlets above', `${kAllow.length} of ${sum.racks.length}`]] }; }
    if (flow.ar < 1 && model.standby === 0) return { c: 'bad', s: 'FAIL', k: 'Supply airflow', sub: 'supply ≥ rack demand', h: 'Supply airflow below rack demand', t: 'Supply airflow below the rack demand with no standby unit', f: 'Supply below rack demand', kv: [['Supply / required', `${fQ(flow.qSup)} / ${fQ(flow.qReq)}`], ['Standby units', '0']] };
    if (sRec.length || kRec.length) { const w = hotS && sRec.length ? { kind: 'server', rack: hotS.rack, n: hotS.n } : r.worst && { kind: 'rack', id: r.worst.id };
      return { c: 'warn', s: 'ABOVE REC.', k: 'Inlet temperature', h: 'Above the recommended range', t: `${sRec.length} server and ${kRec.length} rack inlet${kRec.length === 1 ? '' : 's'} above ${fT(c.recMax, 1)}; all within allowable`, go: w, gl: w && `Locate ${w.kind === 'server' ? `${w.rack} #${w.n}` : w.id}`, f: 'Above recommended range', kv: [['Recommended inlet', `up to ${fT(c.recMax, 1)}`], ['Server inlets above', `${sRec.length} of ${S.length}`], ['Rack inlets above', `${kRec.length} of ${sum.racks.length}`]] }; }
    return { c: 'ok', s: 'PASS', k: 'Inlet temperature', h: 'All inlets within the recommended range', t: `All inlets within ${fT(c.recMin, 0)}–${fT(c.recMax, 0)}`, f: 'Within recommended range' };
  })();
  const hl = result.history[result.history.length - 1], ck = checks(hl), ckOk = ck.every((x) => x.ok);
  const lowList = inp.containment === 'none' ? [] : sum.lowDP.map((id) => ({ id, dp: sum.dP[model.racks.findIndex((k) => k.id === id)] })).sort((a, b) => a.dp - b.dp);
  const lowN = lowList.length, worstDp = lowList[0]?.id, dpHint = sum.hints.find((x) => x.id === 'reach');
  const duty = dutyObservation(model);
  const obsList = [...(duty ? [{ id: 'duty', cat: 'airflow', obs: `${duty} Calculated duty: ${fQ(model.qEach)} per running unit.` }] : []), ...sum.hints.filter((x) => x.id !== 'reach')];
  const CAT = { thermal: 'Thermal', pressure: 'Pressure', airflow: 'Airflow', model: 'Model' };
  const minDP = sum.dP?.length ? Math.min(...sum.dP) : NaN, maxDP = sum.dP?.length ? Math.max(...sum.dP) : NaN;
  const na = numericalAssessment(model, result);
  const pbRows = pressureBands({ ...rec, result, sum, inp }, model, 5);
  const cont = inp.containment !== 'none', numOk = na.converged && ckOk, sc = screening(rec);
  const presChk = cont && (lowN > 0 || !na.pressureOk);
  const presFind = !cont ? 'Not assessed, no containment' : lowN > 0 || na.pressureOk ? `${fP(minDP)} minimum` : !na.resolved ? 'Aisle under-resolved' : 'Δp not converged';
  const numFind = numOk ? 'Converged' : na.legacy ? 'Earlier solver version' : !result.converged ? (na.failed.length ? `${na.failed.join(', ')} not converged` : 'Not converged') : 'Balance outside 2 %';
  const grpRows = na.groups.map((g) => [g.label, g.ok === null ? 'not monitored' : g.ok ? 'met' : `not met: ${g.items.filter((x) => !x.ok).map((x) => x.name.toLowerCase()).join(', ')}`]);
  const KV = ({ rows }) => <table className="ws-kv ws-akv"><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>;
  const hotR = sum.racks.map((k, n) => ({ id: model.racks[n].id, t: k.tIn })).sort((p, q) => q.t - p.t).slice(0, 5);
  const hotSv = [...S].sort((p, q) => q.tIn - p.tIn).slice(0, 5);
  const V = { pass: ['Pass', 'ok'], warning: ['Above recommended', 'warn'], fail: ['Fail', 'bad'] };
  const isSel = (x) => sel && (x.kind === 'rack' ? sel.kind === 'rack' && sel.id === x.id : sel.kind === 'server' && sel.rack === x.rack && sel.n === x.n);
  const Row = ({ k, sub, v, t }) => { const [a, cl] = st(t); return <tr><th>{k}{sub && <small>{sub}</small>}</th><td className={cl === 'ok' ? '' : `s-${cl}`}>{v}</td><td className={`ws-st s-${cl}`}>{a}</td></tr>; };
  const flag = (bad, warn, txt) => (bad ? <td className="ws-st s-bad">{txt}</td> : warn ? <td className="ws-st s-warn">{txt}</td> : <td className="ws-st" />);
  return <><div className={`ws-resb${stale ? ' stale' : ''}`}>
    {stale && <div className="ws-outd" role="status"><b>Results outdated — rerun required</b><span>Inputs changed after this run.</span></div>}
    {gridNote}
    {lvTop}
    {level >= 2 && eng ? <EngBlock eng={eng} narrow={narrow} below={below} mode={rec.mode} level={level} stale={stale} margins={margins} fdT={fdT} locate={locate} thermGo={find.go} thermGl={find.gl} onShowDp={onShowDp} worstDp={worstDp} />
    : level >= 2 && stale ? <p className="ws-lim">Engineering assessment: run again for the current inputs.</p> : <>
    <h3 className="ws-rh ws-rh0">Preliminary screening<Tip k="Preliminary screening" t={`${lims} Pressure: cold-to-hot static pressure difference at each rack (contained halls). Numerical: solver convergence and energy / mass balance; convergence alone does not mean acceptable performance. Overall: the worst of the three.`} /></h3>
    <div className="ws-engv"><span className={`ws-st s-${sc.overall.c}`}>{sc.overall.s}</span><span>Overall · {gridName(rec.mode)} grid</span></div>
    <table className="ws-asmt"><thead><tr><th>Assessment</th>{!narrow && <th>Finding</th>}<th>Status</th></tr></thead><tbody>
      <tr><th>{narrow ? 'Thermal performance' : 'Thermal'}</th>{!narrow && <td>{find.f}</td>}<td className={`ws-st s-${sc.thermal.c}`}>{sc.thermal.s}</td></tr>
      <tr><th>{narrow ? 'Pressure differential' : 'Pressure'}</th>{!narrow && <td>{presFind}</td>}<td className={`ws-st s-${sc.pressure.c}`}>{sc.pressure.s}</td></tr>
      <tr><th>{narrow ? 'Numerical convergence' : 'Numerical'}</th>{!narrow && <td>{numFind}</td>}<td className={`ws-st s-${sc.numerical.c}`}>{sc.numerical.s}</td></tr>
    </tbody></table>
    {find.c !== 'ok' && <section className={`ws-adet f-therm f-${find.c}`} role={find.c === 'bad' ? 'alert' : undefined}>
      <h4>{narrow ? 'Thermal performance' : find.h}</h4>
      {narrow ? <KV rows={find.kv} /> : <p>{find.t}.</p>}
      {find.go && !stale && <span className="ws-fbtn"><button type="button" className="ws-sbtn" onClick={() => locate(find.go)}>{find.gl}</button></span>}
    </section>}
    {lowN > 0 && <section className="ws-adet f-pres f-warn">
      <h4>Pressure differential</h4>
      {narrow ? <KV rows={[['Minimum Δp', fP(minDP)], ['Affected racks', `${lowN} / ${model.racks.length}`]]} /> : <p>Negative cold-to-hot pressure differential at {lowN} of {model.racks.length} racks.</p>}
      {!stale && <span className="ws-fbtn"><button type="button" className="ws-sbtn" onClick={onShowDp}>Show on plan</button>{worstDp && <button type="button" className="ws-sbtn" onClick={() => locate({ kind: 'rack', id: worstDp }, 'dp')}>Locate {worstDp}</button>}</span>}
      <details className="ws-guide2"><summary>Affected racks and engineering guidance</summary>
        <div className="ws-dprk">{lowList.map((x) => <button key={x.id} type="button" onClick={() => locate({ kind: 'rack', id: x.id }, 'dp')} disabled={stale}>{x.id} <small>{fP(x.dp)}</small></button>)}</div>
        {dpHint && <dl className="ws-ora">{(dpHint.obs ?? dpHint.text) && <><dt>Observation</dt><dd>{dpHint.obs ?? dpHint.text}</dd></>}<dt>Risk</dt><dd>{dpHint.risk}</dd><dt>Recommended action</dt><dd>{dpHint.act}</dd></dl>}
      </details>
    </section>}
    {cont && lowN === 0 && !na.pressureOk && <section className="ws-adet f-pres f-warn">
      <h4>Pressure differential</h4>
      {narrow ? <KV rows={[['Minimum Δp', fP(minDP)], ...(na.resolved ? [] : [['Cells across aisle', `${Math.min(na.aisleCells?.cold || 99, na.aisleCells?.hot || 99)} (minimum ${MIN_AISLE_CELLS})`]]), ...(na.groups[1].ok === false ? [['Δp convergence', 'not met']] : [])]} />
        : <p>{!na.resolved ? `The grid has fewer than ${MIN_AISLE_CELLS} cells across an aisle (${aisleText(na)}): read the rack pressure difference as a trend and confirm it on a finer grid.` : 'The rack pressure difference did not settle within the convergence window.'}</p>}
    </section>}
    {!numOk && <section className="ws-adet f-num f-warn">
      <h4>Numerical convergence</h4>
      {narrow ? <KV rows={na.legacy ? [['Solver version', 'before 2026-12-18'], ['Steps', String(result.steps)]] : [...grpRows.filter((x) => x[1] !== 'met'), ...ck.filter((x) => !x.ok).map((x) => [x.name, `${pct(x.v, 2)} (limit 2 %)`]), ['Steps', String(result.steps)]]} />
        : <p>{na.legacy ? 'This result comes from an earlier solver version that checked only the rack inlet change and the global balances: run again for the full convergence assessment.' : !result.converged ? `Convergence criteria not met after ${result.steps} steps: ${grpRows.filter((x) => x[1] !== 'met').map((x) => `${x[0]} ${x[1]}`).join('; ')}.` : `Balance check outside 2 %: ${ck.filter((x) => !x.ok).map((x) => `${x.name} ${pct(x.v, 2)}`).join(', ')}.`}</p>}
      <p className="ws-anote">Treat the results as indicative until the run converges.</p>
    </section>}
    </>}
    <h3 className="ws-rh">Inlet temperatures<Tip k="Inlet temperatures" t={`${lims} Server inlet: air in front of each server layer. Rack inlet: average over the rack face. The overall verdict is the worse of the two.`} /></h3>
    <table className="ws-kv"><tbody>
      {hotS && <Row k="Peak server inlet" sub={`${hotS.rack} · #${hotS.n}`} v={fT(hotS.tIn)} t={hotS.tIn} />}
      <Row k="Peak rack inlet" sub={r.worst?.id} v={fT(r.maxInlet)} t={r.maxInlet} />
      <Row k="Minimum rack inlet" sub={minIn?.id} v={fT(minIn.t)} t={minIn.t} />
    </tbody></table>
    <h3 className="ws-rh">Performance<Tip k="Performance" t="RCI HI / LO: share of the allowable band not used above / below the recommended range; 100 % = no rack outside, 96 % or more is good. RTI: return air rise / server air rise; 100 % balanced, below = bypass, above = recirculation. Airflow ratio: supply / rack airflow." /></h3>
    <table className="ws-kv"><tbody>
      <tr><th>RCI HI / LO</th><td>{fmtN(Math.max(0, r.rciHi), 0)} / {fmtN(Math.max(0, r.rciLo), 0)} %</td>{flag(r.rciHi < 91, r.rciHi < 96, r.rciHi < 91 ? 'POOR' : 'CHECK')}</tr>
      <tr><th>RTI</th><td>{fmtN(r.rti, 0)} %</td>{flag(false, r.rti < 85 || r.rti > 105, r.rti < 85 ? 'BYPASS' : 'RECIRC.')}</tr>
      <tr><th>Airflow ratio</th><td>{fmtN(flow.ar, 2)}</td>{flag(flow.ar < 1, false, 'LOW')}</tr>
    </tbody></table>
    {obsList.length > 0 && <div className="ws-warns"><h3 className="ws-rh">Engineering observations</h3><ol>{obsList.map((x) => <li key={x.id}>
      {x.cat && <em>{CAT[x.cat]}</em>}<span>{x.obs ?? x.text}</span>
      {(x.risk || x.act) && <details><summary>Risk and recommended action</summary><dl className="ws-ora">{x.risk && <><dt>Risk</dt><dd>{x.risk}</dd></>}{x.act && <><dt>Recommended action</dt><dd>{x.act}</dd></>}</dl></details>}
    </li>)}</ol></div>}
    <details className="ws-more"><summary>Calculation details</summary>
      <table className="ws-kv"><tbody>
        <tr><th>Rack inlets</th><td className={`s-${V[sum.rackVerdict ?? r.verdict][1]}`}>{V[sum.rackVerdict ?? r.verdict][0]}</td></tr>
        {S.length > 0 && <tr><th>Server inlets</th><td className={`s-${V[sum.serverVerdict ?? r.verdict][1]}`}>{V[sum.serverVerdict ?? r.verdict][0]}</td></tr>}
        <tr><th>Supply / required airflow</th><td>{fQ(flow.qSup)} / {fQ(flow.qReq)}</td></tr>
        <tr><th>Solution</th><td>{result.converged ? `converged · ${result.steps} steps` : `not converged · ${result.steps} steps`}{rec.example ? ' · precomputed worked example' : ''}</td></tr>
        <tr><th>Energy · mass balance</th><td>{ck.map((x) => pct(x.v, x.name === 'Mass balance' ? 2 : 1)).join(' · ')}</td></tr>
        {grpRows.map(([k, v]) => <tr key={k}><th>Convergence, {k.toLowerCase()}</th><td className={v === 'met' ? '' : 's-warn'}>{v}</td></tr>)}
        <tr><th>Cells across aisles</th><td className={na.resolved ? '' : 's-warn'}>{aisleText(na)}</td></tr>
        {model.capped && <tr><th>Airflow per unit</th><td>requested {fQ(model.qWant)} · delivered {fQ(model.qEach)}</td></tr>}
        {gapRows(rec).map(([k, v, u]) => <tr key={k}><th>{k}</th><td className={v === 'trend only' ? 's-warn' : ''}>{v === 'trend only' ? 'trend only: time-step sensitive' : `${v} ${u.replace(/ \(pressure-driven\)$/, '')}`}</td></tr>)}
      </tbody></table></details>
    {pbRows.length > 0 && <details className="ws-more"><summary>Rack static pressures</summary>
      <table className="ws-kv ws-pbt"><tbody>
        <tr><th>Reference</th><td colSpan={2}>Returns at 0 Pa (gauge)</td></tr>
        <tr><th>Rack · height</th><td>Cold / hot</td><td>Δp</td></tr>
        {pbRows.flatMap((x) => x.bands.map((b, k) => <tr key={`${x.rack}${k}`}><th>{x.rack} {PRESSURE_BANDS === 3 ? BAND_NAME[k] : `band ${k + 1}`}<small>{b.z0.toFixed(1)}–{b.z1.toFixed(1)} m</small></th><td>{fP(b.cold)} / {fP(b.hot)}</td><td className={b.dp < 0 ? 's-warn' : ''}>{fP(b.dp)}</td></tr>))}
      </tbody></table></details>}
    <details className="ws-more"><summary>Additional indicators</summary>
      <table className="ws-kv"><tbody>
        <tr><th>Recirculation avg / worst</th><td>{pct(r.recircAvg)} / {pct(r.recircWorst)}</td></tr>
        <tr><th>Bypass</th><td>{pct(r.bypass)}</td></tr>
        <tr><th>Return air temperature</th><td>{fT(sum.tRet)}</td></tr>
        {inp.containment !== 'none' && <tr><th>Cold-to-hot Δp min / max</th><td>{fP(minDP)} / {fP(maxDP)}</td></tr>}
      </tbody></table></details>
    <details className="ws-more"><summary>Hot spots</summary>
      <ol className="ws-hot">{hotR.map((x) => <li key={x.id}><button type="button" aria-pressed={isSel({ kind: 'rack', id: x.id })} onClick={() => locate({ kind: 'rack', id: x.id })} disabled={stale}>
        <span className="id">{x.id} <small>rack</small></span><span className="v">{fT(x.t)}</span><span className={`s-${st(x.t)[1]}`}>{st(x.t)[0]}</span></button></li>)}
        {hotSv.map((x) => <li key={`${x.rack}#${x.n}`}><button type="button" aria-pressed={isSel({ kind: 'server', rack: x.rack, n: x.n })} onClick={() => locate({ kind: 'server', rack: x.rack, n: x.n })} disabled={stale}>
          <span className="id">{x.rack} <small>server #{x.n}</small></span><span className="v">{fT(x.tIn)}</span><span className={`s-${st(x.tIn)[1]}`}>{st(x.tIn)[0]}</span></button></li>)}</ol>
      <p className="ws-muted">Every rack and server is listed in the full engineering report.</p></details>
    <p className="ws-lim">{REPORT_NOTE}</p>
  </div>{foot}</>;
}

/** Bottom console: convergence, checks, mesh, boundaries, log, assumptions and analysis tables. */
function WsConsole({ tab, setTab, state, setState, busy, rec, model, problems, warn, flow, err, compare, gridChk, curInp, speed, fT, fdT, fQ, fV, onShowCont }) {
  const job = busy ? busy.jobs.find((j) => !j.done) || busy.jobs[busy.jobs.length - 1] : null;
  const hist = busy ? job.hist : rec ? rec.result.history : null;
  const m = busy ? job.model : rec?.model ?? model;
  const last = hist?.[hist.length - 1], ck = checks(last);
  const nChk = problems.length + warn.length + (flow && flow.ar < 1 ? 1 : 0) + ck.filter((x) => !x.ok).length;
  const tabs = [['conv', 'Convergence'], ['checks', `Checks${nChk ? ` (${nChk})` : ''}`], ['mesh', 'Mesh'], ['bc', 'Boundaries'], ['log', 'Log'], ['assume', 'Assumptions'], ...(compare || gridChk ? [['analysis', 'Analysis']] : [])];
  const q = m ? meshStats(m) : null;
  return <section className={`ws-con st-${state}`} aria-label="Diagnostics">
    <div className="ws-cth">
      <div className="ws-ctabs" role="tablist">{tabs.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k && state !== 'collapsed'} onClick={() => setTab(k)} className={k === 'checks' && nChk ? 'has' : ''}>{t}</button>)}</div>
      <span className="ws-sp" />
      {busy && <span className="ws-ctst">step {last?.steps ?? 0} / {job.maxSteps}</span>}
      <span className="ws-cst" role="group" aria-label="Console size">
        <button type="button" aria-pressed={state === 'collapsed'} onClick={() => setState('collapsed')} title="Collapse" aria-label="Collapse the console"><svg viewBox="0 0 16 16"><path d="M3 12h10" /></svg></button>
        <button type="button" aria-pressed={state === 'compact'} onClick={() => setState('compact')} title="Compact" aria-label="Compact console"><svg viewBox="0 0 16 16"><rect x="2.5" y="8.5" width="11" height="5" /></svg></button>
        <button type="button" aria-pressed={state === 'expanded'} onClick={() => setState('expanded')} title="Expand" aria-label="Expand the console"><svg viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" /></svg></button>
      </span>
    </div>
    {state !== 'collapsed' && <div className="ws-cb">
      {tab === 'conv' && (!hist ? <p className="ws-muted">Run the simulation to see the residuals and the solver checks.</p> : <div className={`ws-conv${state === 'expanded' ? ' x' : ''}`}>
        <figure className="ws-cv1"><figcaption>Residuals (log) · dashed: 0.1 K threshold{state === 'expanded' ? ` · ${last?.steps ?? 0} of ${m.maxSteps} steps` : ''}</figcaption><ConvPlot hist={hist} legend={false} /><p className="ws-cvk"><i className="k-dt" />T inlet change, K/200 steps<i className="k-imb" />mass imbalance, %<i className="k-en" />energy imbalance, %</p></figure>
        <div className="ws-cv2"><h4>Verification</h4><dl className="ws-dl">
          {ck.map((x) => <Fragment key={x.name}><dt>{x.name}</dt><dd className={x.ok ? '' : 's-bad'}>{pct(x.v, x.name === 'Mass balance' ? 2 : 1)} {x.ok ? '✓' : '✕'}</dd></Fragment>)}
          <dt>Temperature stability</dt><dd className={last && last.dT < 0.1 ? '' : 's-warn'} title="Largest rack inlet change over the last 200 steps (limit 0.1 K)">{last ? fdT(last.dT, 2) : '–'}</dd>
          <dt>Solver status</dt><dd>{busy ? 'running' : rec.result.converged ? 'converged' : rec.result.stopped ? 'stopped' : 'not converged'}</dd>
        </dl></div>
        <div className="ws-cv3"><h4>Mesh and solver</h4><dl className="ws-dl">
          <dt>Mesh cells</dt><dd>{m.cells.toLocaleString('en-US')}</dd>
          <dt>Cell size</dt><dd title="horizontal (plan) / vertical target cell size">{GRID[m.mode].h} / {GRID[m.mode].hz} m</dd>
          <dt>Turbulence</dt><dd>{(m.input.turbulence ?? 'CHEN') === 'CHEN' ? 'Chen (0-eq.)' : 'constant νt'}</dd>
          <dt>Time step</dt><dd>{m.dt} s</dd>
        </dl></div>
        {state === 'expanded' && <figure className="ws-cv4"><figcaption>Monitor points: rack inlet temperature against solver step</figcaption><MonitorPlot hist={hist} m={m} fT={fT} /></figure>}
        {busy && state === 'expanded' && <div className="ws-cv5"><Progress busy={busy} speed={speed} fT={fT} fdT={fdT} /></div>}
      </div>)}
      {tab === 'checks' && <div className="ws-checks">
        {err && <p className="s-bad">{err.startsWith(NOT_STARTED) ? `Not started: ${err.slice(NOT_STARTED.length)}` : `Solver failure: ${err}`}</p>}
        {problems.length > 0 ? <><h4>Input errors</h4><ul>{problems.map((p) => <li key={p} className="s-bad">{p}</li>)}</ul></> : <p className="s-ok">Inputs valid.</p>}
        {warn.length > 0 && <><h4>Model warnings</h4><ul>{warn.map((w) => <li key={w} className="s-warn">{w}</li>)}</ul></>}
        {flow && <p className={flow.ar < 1 ? 's-bad' : ''}>Airflow: need {fQ(flow.qReq)}, supply {fQ(flow.qSup)}, ratio {fmtN(flow.ar, 2)}{flow.ar < 1 ? ' — less air than the racks draw' : ''}</p>}
        {last && <><h4>Numerical verification {busy ? '(current step)' : '(final step)'}</h4>
          <table className="ws-tab"><thead><tr><th>Check</th><th>Value</th><th>Limit</th><th>Result</th></tr></thead><tbody>
            <tr><td>Rack inlet change over {WINDOW_TIME} s</td><td>{fdT(last.dT, 3)}</td><td>&lt; {fdT(0.1, 1)}</td><td className={last.dT < 0.1 ? 's-ok' : 's-warn'}>{last.dT < 0.1 ? 'Pass' : 'Not met'}</td></tr>
            {Number.isFinite(last.dServer) && <tr><td>Server inlet change over {WINDOW_TIME} s</td><td>{fdT(last.dServer, 3)}</td><td>&lt; {fdT(0.1, 1)}</td><td className={last.dServer < 0.1 ? 's-ok' : 's-warn'}>{last.dServer < 0.1 ? 'Pass' : 'Not met'}</td></tr>}
            {Number.isFinite(last.dDp) && <tr><td>Rack Δp change over {WINDOW_TIME} s</td><td>{fmtN(last.dDp, 3)} Pa</td><td>&lt; 0.1 Pa + 5 %</td><td className={last.dDp < 0.1 + 0.05 * Math.max(Math.abs(last.dpMin), Math.abs(last.dpMean)) ? 's-ok' : 's-warn'}>{last.dDp < 0.1 + 0.05 * Math.max(Math.abs(last.dpMin), Math.abs(last.dpMean)) ? 'Pass' : 'Not met'}</td></tr>}
            {Number.isFinite(last.dU) && <tr><td>Velocity field change over {WINDOW_TIME} s</td><td>{pct(last.dU, 2)}</td><td>&lt; 5 %</td><td className={last.dU < 0.05 ? 's-ok' : 's-warn'}>{last.dU < 0.05 ? 'Pass' : 'Not met'}</td></tr>}
            {Number.isFinite(last.contMax) && <tr><td>Local continuity, largest cell</td><td>{last.contMax.toExponential(1)}</td><td>&lt; 1e-3 of supply</td><td className={last.contMax < 1e-3 ? 's-ok' : 's-bad'}>{last.contMax < 1e-3 ? 'Pass' : 'Fail'}</td></tr>}
            {ck.map((x) => <tr key={x.name}><td>{x.name}</td><td>{pct(x.v, 2)}</td><td>within 2 %</td><td className={x.ok ? 's-ok' : 's-bad'}>{x.ok ? 'Pass' : 'Fail'}</td></tr>)}
          </tbody></table></>}
        {q && q.aspect > 10 && <p className="s-warn">Mesh: maximum cell aspect ratio {fmtN(q.aspect, 1)} (high: refine the grid).</p>}
      </div>}
      {tab === 'mesh' && (m && q ? <table className="ws-tab ws-mesh"><tbody>
        <tr><th>Cells</th><td>{m.nx} × {m.ny} × {m.nz} = {m.cells.toLocaleString('en-US')}</td></tr>
        <tr><th>Target cell size</th><td>horizontal (plan) {GRID[m.mode].h} m · vertical {GRID[m.mode].hz} m · non-uniform</td></tr>
        <tr><th>Horizontal cell size, x</th><td>{fmtN(q.dx[0], 2)} – {fmtN(q.dx[1], 2)} m</td></tr>
        <tr><th>Horizontal cell size, y</th><td>{fmtN(q.dy[0], 2)} – {fmtN(q.dy[1], 2)} m</td></tr>
        <tr><th>Vertical cell size, z</th><td>{fmtN(q.dz[0], 2)} – {fmtN(q.dz[1], 2)} m</td></tr>
        <tr><th>Cell size min / max</th><td>{fmtN(q.min, 2)} / {fmtN(q.max, 2)} m</td></tr>
        <tr><th>Max aspect ratio</th><td className={q.aspect > 10 ? 's-warn' : ''}>{fmtN(q.aspect, 1)}{q.aspect > 10 ? ' (high: refine the grid)' : ''}</td></tr>
        <tr><th>Resolution</th><td>{Number.isFinite(q.aisle) ? `${q.aisle} cells across the aisle between rows 1 and 2 · ` : ''}{q.rackFace} cells up the rack face</td></tr>
        <tr><th>Time step</th><td>{m.dt} s · up to {m.maxSteps} steps</td></tr>
      </tbody></table> : <p className="ws-muted">Fix the input errors to build the mesh.</p>)}
      {tab === 'bc' && (m ? <BoundaryTable m={m} fT={fT} fdT={fdT} fQ={fQ} fV={fV} /> : <p className="ws-muted">Fix the input errors to build the model.</p>)}
      {tab === 'log' && <div>{err && <pre className="af-log ws-err">ERROR: {err}</pre>}{hist && m ? <SolverLog m={m} hist={hist} res={busy ? null : rec?.result} fT={fT} /> : !err && <p className="ws-muted">The solver log appears when a run starts.</p>}</div>}
      {tab === 'assume' && <div className="ws-assume">
        <h4>Method</h4>
        <ul><li>Fast fluid dynamics (FFD) solver on a non-uniform Cartesian grid, run in this browser (WebAssembly, Web Worker).</li>
          <li>Buoyancy by the Boussinesq approximation; turbulence by the {(curInp.turbulence ?? 'CHEN') === 'CHEN' ? 'Chen zero-equation (mixing length)' : 'constant eddy viscosity'} model.</li>
          <li>Racks as fixed-flow boundaries: air drawn at the front, returned at the back at the server air ΔT. Servers are layers of the rack front; a server inlet is the air temperature in front of its layer.</li>
          <li>Fan wall units as velocity inlets at the supply temperature; walls, floor and ceiling adiabatic; containment panels as porous baffles one cell thick: a pressure loss sized from the physical leakage area (the same on every grid), adiabatic, closed along the panel.</li>
          <li>Convergence over {WINDOW_TIME} s of air time, assessed separately: thermal (rack and individual server inlet change below 0.1 K), pressure (rack Δp change below 0.1 Pa + 5 %), momentum (velocity field change below 5 %), conservation (local continuity, mass imbalance below 1 %, energy balance within 2 %). A monitor that returns no finite value fails its criterion.</li></ul>
        <h4>Limitations</h4>
        <ul><li>{REPORT_NOTE}</li><li>Steady operation only; no transient failure ride-through, no radiation, no humidity or condensation model.</li>
          <li>Quick grid resolves aisles with a few cells: check sensitive layouts with the Fine grid (Analysis › Grid sensitivity).</li>
          <li>Rack internals are not modelled; missing blanking panels and cable gaps enter as a fixed internal recirculation share (Advanced), not driven by the local pressure difference.</li>
          <li>The rack pressure difference depends on the time step and the grid: at the default Quick step it can be several pascals less negative than with small steps, so it understates the recirculation risk. Read it as a trend; the temperatures are much less sensitive.</li></ul>
      </div>}
      {tab === 'analysis' && <div className="ws-an">
        {gridChk && <GridCheck g={gridChk} fT={fT} fdT={fdT} stale={gridChk.inp !== JSON.stringify(curInp)} />}
        {compare && <CompareTable compare={compare} fT={fT} onShow={onShowCont} current={curInp} />}
      </div>}
    </div>}
  </section>;
}

/* ---------------------------------------------------------------- inputs: one line per value */

function Sec({ n, title, sum, children, open = true, err = 0 }) {
  return <details className="ws-sec" data-sec={n ?? 's'} open={n === 1 || n === 2}>
    <summary><span className="ws-chev" aria-hidden="true" /><span className="ws-secn">{n ? String(n).padStart(2, '0') : ''}</span><span className="ws-sect">{title}{err ? <b className="ws-secerr">{err} error{err > 1 ? 's' : ''}</b> : null}</span>{sum && <span className="ws-secs">{sum}</span>}</summary>
    <div className="ws-secb">{children}</div></details>;
}
/** Number box in display units; ro = calculated (read only). */
function NumIn({ sys, id, q, v, on, ro, empty, aria }) {
  const u = UNITS[sys][q], d = DEC[sys][q], bad = useBad(id);
  const [txt, setTxt] = useState(null);
  const shown = txt ?? (v == null ? '' : String(+u.fromSI(v).toFixed(d)));
  return <input id={id} type="number" inputMode="decimal" step="any" value={shown} placeholder={empty} readOnly={ro} aria-label={aria} aria-invalid={bad}
    className={ro ? 'ro' : undefined} title={ro ? 'Follows the layout (switch "Size hall to layout" to Manual to enter it)' : undefined}
    onChange={(e) => { if (ro) return; setTxt(e.target.value); const x = parseFloat(e.target.value); if (e.target.value.trim() === '' && empty) on(null); else if (Number.isFinite(x)) on(u.toSI(x)); }}
    onBlur={() => setTxt(null)} />;
}
function IntIn({ id, v, on, min = 1, max, aria }) {
  const [txt, setTxt] = useState(null), bad = useBad(id);
  // the number as typed (a decimal is kept and reported, not cut to a whole number)
  return <input id={id} type="number" inputMode="numeric" min={min} max={max} step="1" value={txt ?? String(v)} aria-label={aria} aria-invalid={bad}
    onChange={(e) => { setTxt(e.target.value); const x = parseFloat(e.target.value); if (Number.isFinite(x)) on(x); }} onBlur={() => setTxt(null)} />;
}
function NumR({ sys, id, label, q, v, on, ro, empty }) {
  return <><div className="af-r"><label htmlFor={id}><span className="af-lt" title={label}>{label}</span><Tip k={label} />{ro && <i className="af-auto">auto</i>}</label><NumIn sys={sys} id={id} q={q} v={v} on={on} ro={ro} empty={empty} /><span className="af-u">{UNITS[sys][q].label}</span></div><Iss ids={[id]} /></>;
}
/** Plain number in its own unit (no SI / I-P conversion), e.g. %. */
function PlainR({ id, label, unit, v, on, empty, tip }) {
  const [txt, setTxt] = useState(null), bad = useBad(id);
  return <><div className="af-r"><label htmlFor={id}><span className="af-lt" title={label}>{label}</span><Tip k={tip ?? label} a={label} /></label><input id={id} type="number" inputMode="decimal" step="any" placeholder={empty} aria-invalid={bad} value={txt ?? (v == null ? '' : String(v))}
    onChange={(e) => { setTxt(e.target.value); const x = parseFloat(e.target.value); if (e.target.value.trim() === '') on(null); else if (Number.isFinite(x)) on(x); }} onBlur={() => setTxt(null)} /><span className="af-u">{unit}</span></div><Iss ids={[id]} /></>;
}
function IntR({ id, label, v, on, max }) {
  return <><div className="af-r"><label htmlFor={id}><span className="af-lt" title={label}>{label}</span><Tip k={label} /></label><IntIn id={id} v={v} on={on} max={max} /><span className="af-u">{max ? `≤ ${max}` : ''}</span></div><Iss ids={[id]} /></>;
}
function MultiR({ sys, label, q, sep, items }) {
  return <><div className="af-r af-multi"><span className="af-lbl"><span className="af-lt" title={label}>{label}</span><Tip k={label} /></span>
    <span className={`af-boxes n${items.length}`}>{items.map(([id, v, on, aria, empty], n) => <Fragment key={id}>{n > 0 && <i>{sep}</i>}<NumIn sys={sys} id={id} q={q} v={v} on={on} empty={empty} aria={`${aria} (${UNITS[sys][q].label})`} /></Fragment>)}</span>
    <span className="af-u">{UNITS[sys][q].label}</span></div><Iss ids={items.map(([id]) => id)} /></>;
}
/** Load per rack: grid of rows × racks (kW), fill row, fill all; a rack clicked on the plan opens here. */
function KwCell({ id, v, ph, on }) {
  const [txt, setTxt] = useState(null), bad = v != null && !(v >= 0);
  return <input id={id} type="number" inputMode="decimal" step="any" min="0" placeholder={ph} className={v != null ? 'set' : ''} aria-label={`Load of ${id.slice(3)} (kW)`} aria-invalid={bad || undefined} title={bad ? 'Rack load must be zero or more' : v > PRACTICAL.rackKW ? `Above ${PRACTICAL.rackKW} kW: check the value` : undefined}
    value={txt ?? (v == null ? '' : String(v))} onChange={(e) => { setTxt(e.target.value); const x = parseFloat(e.target.value); on(e.target.value.trim() === '' ? null : Number.isFinite(x) ? x : undefined); }} onBlur={() => setTxt(null)} />;
}
function RackLoads({ inp, setInp, open, setOpen }) {
  const [fill, setFill] = useState('');
  const own = inp.rackKW ?? {}, n = Object.keys(own).length, x = parseFloat(fill);
  const setK = (id, v) => { if (v === undefined) return; setInp((o) => { const m = { ...(o.rackKW ?? {}) }; if (v == null) delete m[id]; else m[id] = v; return { ...o, rackKW: m }; }); };
  const fillRow = (r) => x >= 0 && setInp((o) => { const m = { ...(o.rackKW ?? {}) }; for (let p = 0; p < o.racksPerRow; p++) m[rackId(r, p)] = x; return { ...o, rackKW: m }; });
  const fillAll = () => x >= 0 && setInp((o) => ({ ...o, pRackKW: x, rackKW: {} }));
  const total = Array.from({ length: inp.rows }, (_, r) => Array.from({ length: inp.racksPerRow }, (_, p) => own[rackId(r, p)] ?? inp.pRackKW)).flat().reduce((a, k) => a + k, 0);
  return <div className="af-rl">
    <Iss ids={['aRl']} />
    <p className="af-check" id="aRl">{n ? <>{n} rack(s) with their own load · total <b>{fmtN(total, 0)} kW</b></> : null}{' '}
      <button type="button" className="af-link" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : 'Edit'} rack loads</button>
      {n > 0 && <> · <button type="button" className="af-link" onClick={() => setInp((o) => ({ ...o, rackKW: {} }))}>Reset</button></>}</p>
    {open && <div className="af-rlt">
      <div className="af-rlf"><label>Fill value <input id="aRlFill" type="number" min="0" step="any" aria-invalid={(fill.trim() !== '' && !(x >= 0)) || undefined} value={fill} onChange={(e) => setFill(e.target.value)} placeholder={String(inp.pRackKW)} /> kW</label>
        <button type="button" className="af-link" onClick={fillAll} disabled={!(x >= 0)}>Fill all</button></div>
      {fill.trim() !== '' && !(x >= 0) && <p className="af-check af-iss bad" data-issue="error" data-for="aRlFill">▲ Fill value must be zero or more. <span>Enter the rack load to fill with.</span></p>}
      {x > PRACTICAL.rackKW && <p className="af-check af-iss warn" data-issue="warning" data-for="aRlFill">△ Rack load above {PRACTICAL.rackKW} kW. <span>Check the value; for liquid-cooled racks set the air-cooled share.</span></p>}
      <div className="af-rlwrap"><table className="af-rltab"><thead><tr><th>kW</th>{Array.from({ length: inp.racksPerRow }, (_, p) => <th key={p}>{p + 1}</th>)}<th /></tr></thead>
        <tbody>{Array.from({ length: inp.rows }, (_, r) => <tr key={r}><th>R{r + 1}</th>
          {Array.from({ length: inp.racksPerRow }, (_, p) => { const id = rackId(r, p); return <td key={id}><KwCell id={`rk-${id}`} v={own[id] ?? null} ph={String(inp.pRackKW)} on={(v) => setK(id, v)} /></td>; })}
          <td><button type="button" className="af-link" onClick={() => fillRow(r)} disabled={!(x >= 0)}>Fill row</button></td></tr>)}</tbody></table></div>
    </div>}
  </div>;
}
const EQ_DEF = { PDU: { lx: 0.8, ly: 0.6, h: 2.0, kW: 5 }, CDU: { lx: 1.2, ly: 0.8, h: 2.0, kW: 3 }, Other: { lx: 1.0, ly: 1.0, h: 2.0, kW: 2 } };
/** Equipment heat sources: PDU, CDU or other block with position, size, heat and air ΔT; Place = click its centre on the plan. */
function EquipList({ sys, inp, setInp, placing, setPlacing }) {
  const eq = inp.equip ?? [];
  // more blocks than the model supports (only from a file): the list is not drawn box by box
  if (eq.length > MAX_EQUIP) return <div className="af-eq" id="aEq"><Iss ids={['aEq']} /><p className="af-check">{eq.length.toLocaleString('en-US')} heat sources in this scenario. <button type="button" className="af-link" onClick={() => { setPlacing(null); setInp((o) => ({ ...o, equip: [] })); }}>Remove all</button></p></div>;
  const upd = (n, k) => (v) => setInp((o) => { const a = [...(o.equip ?? [])]; a[n] = { ...a[n], [k]: v }; return { ...o, equip: a }; });
  const add = (kind) => setInp((o) => ({ ...o, equip: [...(o.equip ?? []), { kind, x: 1.0, y: 0.4, ...EQ_DEF[kind], dT: 10, facing: '-x' }] }));
  const del = (n) => { setPlacing(null); setInp((o) => ({ ...o, equip: (o.equip ?? []).filter((_, m) => m !== n) })); };
  return <div className="af-eq">
    {eq.map((e, n) => { const nm = e.name || `${e.kind}-${n + 1}`; return <div key={n} className="af-eqb">
      <div className="af-eqh"><b>{nm}</b><span>{e.kind}</span>
        <button type="button" className="af-link" aria-pressed={placing === n} onClick={() => setPlacing(placing === n ? null : n)}>{placing === n ? 'Click the plan…' : 'Place on plan'}</button>
        <button type="button" className="af-link" onClick={() => del(n)} aria-label={`Remove ${nm}`}>Remove</button></div>
      <MultiR sys={sys} label="Position x / y" q="L" sep="/" items={[[`eX${n}`, e.x, upd(n, 'x'), 'Distance from the fan wall'], [`eY${n}`, e.y, upd(n, 'y'), 'Position along the fan wall']]} />
      <MultiR sys={sys} label="Size x×y×H" q="L" sep="×" items={[[`eL${n}`, e.lx, upd(n, 'lx'), 'Size normal to the fan wall'], [`eW${n}`, e.ly, upd(n, 'ly'), 'Size along the fan wall'], [`eH${n}`, e.h, upd(n, 'h'), 'Height']]} />
      <PlainR id={`eK${n}`} label="Heat to room air" unit="kW" v={e.kW} on={(v) => upd(n, 'kW')(v ?? 0)} />
      <NumR sys={sys} id={`eT${n}`} label="Air ΔT through it" q="dT" v={e.dT ?? 10} on={upd(n, 'dT')} />
      <SegR label="Air intake" v={e.facing ?? '-x'} on={upd(n, 'facing')} opts={[['-x', 'Toward fan wall'], ['+x', 'Away']]} />
    </div>; })}
    <div className="af-eqadd">{['PDU', 'CDU', 'Other'].map((k) => <button key={k} type="button" className="af-btn" onClick={() => add(k)} disabled={eq.length >= MAX_EQUIP} title={eq.length >= MAX_EQUIP ? `Up to ${MAX_EQUIP} heat sources` : undefined}>+ {k}</button>)}</div>
  </div>;
}
function MultiR2({ label, items, unit }) {
  const ids = items.map((x) => x.props.id);
  return <><div className="af-r af-multi"><span className="af-lbl"><span className="af-lt" title={label}>{label}</span><Tip k={label} /></span><span className="af-boxes n2">{items[0]}<i>/</i>{items[1]}</span><span className="af-u">{unit}</span></div><Iss ids={ids} /></>;
}
/** Report cover details: project, document number, revision, date, prepared by and the revision history. */
function ReportMeta({ meta, setMeta, startOpen }) {
  const [open, setOpen] = useState(!!startOpen);
  const up = (k) => (e) => setMeta((m) => ({ ...m, [k]: e.target.value }));
  const upH = (n, k) => (e) => setMeta((m) => ({ ...m, history: m.history.map((h, i) => (i === n ? { ...h, [k]: e.target.value } : h)) }));
  return <details className="af-sec af-node af-meta" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary><h2>Report details</h2><span className="af-nsum">{meta.docNo || 'cover page'}{meta.rev ? ` · rev ${meta.rev}` : ''}</span></summary>
    <div className="af-nbody">
      {[['project', 'Project name'], ['docNo', 'Document number'], ['rev', 'Revision'], ['date', 'Date'], ['by', 'Prepared by']].map(([k, l]) => <div key={k} className="af-r af-txt"><label htmlFor={`rm-${k}`}>{l}</label><input id={`rm-${k}`} type={k === 'date' ? 'date' : 'text'} value={meta[k]} onChange={up(k)} maxLength={80} /></div>)}
      <p className="af-check">Revision history</p>
      {meta.history.length > 0 && <table className="af-rltab af-revt"><thead><tr><th>Rev</th><th>Date</th><th>Description</th><th>By</th><th /></tr></thead>
        <tbody>{meta.history.map((h, n) => <tr key={n}>{['rev', 'date', 'desc', 'by'].map((k) => <td key={k}><input value={h[k]} onChange={upH(n, k)} aria-label={`Revision ${n + 1} ${k}`} /></td>)}<td><button type="button" className="af-link" onClick={() => setMeta((m) => ({ ...m, history: m.history.filter((_, i) => i !== n) }))} aria-label="Remove revision">✕</button></td></tr>)}</tbody></table>}
      <button type="button" className="af-link" onClick={() => setMeta((m) => ({ ...m, history: [...m.history, { rev: m.rev, date: m.date, desc: m.history.length ? '' : 'First issue', by: m.by }] }))}>+ Add revision</button>
    </div></details>;
}
function MultiInt({ label, sep, items }) {
  return <><div className="af-r af-multi"><span className="af-lbl"><span className="af-lt" title={label}>{label}</span><Tip k={label} /></span>
    <span className="af-boxes n2">{items.map(([id, v, on, aria, min], n) => <Fragment key={id}>{n > 0 && <i>{sep}</i>}<IntIn id={id} v={v} on={on} min={min} aria={aria} /></Fragment>)}</span>
    <span className="af-u" /></div><Iss ids={items.map(([id]) => id)} /></>;
}
function SegR({ id, label, v, on, opts, info }) {
  return <><div className="af-r af-segr" id={id}><span className="af-lbl"><span className="af-lt" title={label}>{label}</span><Tip k={label} />{info && <i className="af-auto af-info" title="Information only: not used in the calculation">info</i>}</span>
    <span className="af-tog" role="group" aria-label={label}>{opts.map(([k, t]) => <button key={k} type="button" aria-pressed={v === k} onClick={() => on(k)}>{t}</button>)}</span></div>{id && <Iss ids={[id]} />}</>;
}
function SelR({ id, label, v, on, opts }) {
  return <><div className="af-r af-segr"><label htmlFor={id}><span className="af-lt" title={label}>{label}</span><Tip k={label} /></label>
    <select id={id} value={v} onChange={(e) => on(e.target.value)}>{opts.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></div>{id !== 'aGrid' && <Iss ids={[id]} />}</>;
}
/** Rack airflow per kW of IT load (L/s or cfm per kW), converted to the equivalent server ΔT = 1 / (ρ · cp · q). */
function PerKW({ sys, rho, dT, on }) {
  const k = sys === 'SI' ? 1000 : 2118.88, lab = sys === 'SI' ? 'L/s·kW' : 'cfm/kW';
  const qkw = 1000 / (rho * 1006 * dT);            // m³/s per kW
  const [txt, setTxt] = useState(null);
  return <><div className="af-r"><label htmlFor="aQkw">Rack airflow</label>
    <input id="aQkw" type="number" inputMode="decimal" step="any" value={txt ?? String(+(qkw * k).toFixed(sys === 'SI' ? 1 : 0))}
      onChange={(e) => { setTxt(e.target.value); const x = parseFloat(e.target.value); if (x > 0) on(1000 / (rho * 1006 * (x / k))); }} onBlur={() => setTxt(null)} />
    <span className="af-u">{lab}</span></div>
    <p className="af-check">Equivalent server ΔT {dT.toFixed(1)} K</p></>;
}

/* ---------------------------------------------------------------- run progress */

/** Countdown and live values while a run (or several in parallel) is going. */
function Progress({ busy, speed, fT, fdT }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const elapsed = (performance.now() - busy.started) / 1000;
  const jobs = busy.jobs.map((j) => {
    const msStep = j.prog && j.prog.steps > 0 ? j.prog.ms / j.prog.steps : stepMs(j.model.cells, j.mode, speed);
    const done = j.prog?.steps ?? 0;
    const rem = j.done ? 0 : remainingSteps(j.hist, j.maxSteps);
    const sinceProg = j.prog && !j.done ? Math.max(0, (performance.now() - busy.started) - j.prog.ms) : 0;
    return { ...j, msStep, done, left: j.done ? 0 : Math.max(0, (rem * msStep - sinceProg) / 1000), most: j.done ? 0 : Math.max(0, ((j.maxSteps - done) * msStep - sinceProg) / 1000), frac: j.done ? 1 : done / (done + rem || 1) };
  });
  const par = busy.width >= jobs.length;
  const left = par ? Math.max(...jobs.map((j) => j.left)) : jobs.reduce((a, j) => a + j.left, 0) / Math.max(1, busy.width);
  const most = par ? Math.max(...jobs.map((j) => j.most)) : jobs.reduce((a, j) => a + j.most, 0) / Math.max(1, busy.width);
  const frac = jobs.reduce((a, j) => a + j.frac, 0) / jobs.length;
  const j0 = jobs.length === 1 ? jobs[0] : null, p = j0?.prog;
  return <div className="af-prog" role="status" aria-live="polite">
    <div className="af-ptop"><b>{busy.label}</b><div className="af-bar"><i style={{ width: `${Math.min(100, frac * 100).toFixed(1)}%` }} /></div>
      <span>{left < 3 ? 'finishing…' : `about ${fmtDur(left)} left`} · at most {fmtDur(most)} · {fmtDur(elapsed).replace('about ', '')} so far</span></div>
    {j0 ? <div className="af-chips">
      <span><em>Step</em>{p?.steps ?? 0} / {j0.maxSteps}</span>
      <span><em>Max inlet</em>{p && Number.isFinite(p.maxInlet) ? fT(p.maxInlet) : '–'}</span>
      <span><em>Inlet change</em>{p ? `${fdT(p.dT, 2)} → ${fdT(0.1, 2)}` : '–'}</span>
      <span><em>Energy</em>{p && Number.isFinite(p.heat) ? <>{pct(p.heat, 1)} {Math.abs(p.heat - 1) <= CHECK_TOL ? '✓' : '…'}</> : '–'}</span>
    </div> : <div className="af-chips">{jobs.map((j) => <span key={j.name}><em>{j.name}</em>{j.done ? 'done ✓' : j.prog ? `step ${j.prog.steps} · ${fmtDur(j.left)}` : j.started ? 'starting' : 'waiting'}</span>)}</div>}
    {left > 180 && <p className="af-pnote">Long run: Stop shows the result so far, marked not converged.</p>}
  </div>;
}

/* ---------------------------------------------------------------- map */

/* ---------------------------------------------------------------- 3D: light view by default, full WebGL view on request */

class Guard extends Component {
  constructor(p) { super(p); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { /* shown in the panel */ }
  render() { return this.state.failed ? this.props.fallback(() => this.setState({ failed: false })) : this.props.children; }
}

function View3D({ model, rec, z, scalar, lines, labelOf }) {
  const [full, setFull] = useState(false);
  useEffect(() => { setFull(store.get('af-3d') === 'full'); }, []);
  const choose = (f) => { setFull(f); store.set('af-3d', f ? 'full' : 'light'); };
  return <div className="af-3dwrap">
    <div className="af-3dbar">
      <span>{full ? 'Full 3D (WebGL): drag to orbit, scroll to zoom.' : 'Light 3D: drag to rotate, scroll to zoom. Works on any computer and network.'}</span>
      <button type="button" className={`af-btn af-3dbtn${full ? '' : ' on'}`} onClick={() => choose(!full)}>{full ? 'Light 3D' : 'Full 3D'}</button>
    </div>
    {full
      ? <Guard fallback={(retry) => <div className="af-3dfail"><p>The full 3D view could not start on this computer or network (for example a remote or isolated browser). The light 3D view below works everywhere.</p>
          <button type="button" className="af-btn" onClick={retry}>Retry full 3D</button><SimpleHall3D model={model} rec={rec} z={z} scalar={scalar} lines={lines} labelOf={labelOf} /></div>}>
          <Suspense fallback={<p className="af-note af-pad">Loading the full 3D view…</p>}><Hall3D model={model} rec={rec} z={z} scalar={scalar} lines={lines} labelOf={labelOf} theme="dark" /></Suspense>
        </Guard>
      : <SimpleHall3D model={model} rec={rec} z={z} scalar={scalar} lines={lines} labelOf={labelOf} />}
  </div>;
}

function SimpleHall3D({ model, rec, z, scalar, lines, labelOf }) {
  const box = useRef(null), cv = useRef(null), drag = useRef(null), faces = useRef(null);
  const [tip, setTip] = useState(null);
  const [w, setW] = useState(720);
  const [cam, setCam] = useState({ az: -0.6, el: 0.62, zoom: 1 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => { setW(Math.max(280, Math.floor(el.clientWidth))); setFh(el.closest('.ws-canvas') ? Math.floor(el.clientHeight) : 0); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const [fh, setFh] = useState(0);
  const h = fh > 120 ? fh : Math.round(Math.min(560, Math.max(260, w * 0.6)));
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    faces.current = drawIso(ctx, w, h, model, rec, { ...cam, z, theme: 'dark', scalar, lines });
  }, [model, rec, z, w, h, cam, scalar, lines]);
  const down = (e) => { drag.current = { x: e.clientX, y: e.clientY, cam }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => {
    const d = drag.current;
    if (!d) { const r = cv.current.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, f = pickFace(faces.current, x, y); setTip(f && labelOf ? { x, y, text: labelOf(f) } : null); return; }
    setTip(null);
    setCam({ ...d.cam, az: d.cam.az + (e.clientX - d.x) * 0.008, el: Math.min(1.45, Math.max(0.12, d.cam.el + (e.clientY - d.y) * 0.006)) });
  };
  const wheel = (e) => { e.preventDefault(); setCam((c) => ({ ...c, zoom: Math.min(4, Math.max(0.5, c.zoom * (e.deltaY < 0 ? 1.1 : 0.9))) })); };
  useEffect(() => { const c = cv.current; if (!c) return; c.addEventListener('wheel', wheel, { passive: false }); return () => c.removeEventListener('wheel', wheel); }, []);
  return <div className="af-3d" ref={box}>
    <canvas ref={cv} style={{ width: `${w}px`, height: `${h}px` }} role="img" aria-label="3D view of the data hall: racks coloured by inlet temperature, a temperature slice and the containment"
      onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onPointerLeave={() => setTip(null)} />
    {tip && <span className="af-probe" style={tip.x > w / 2 ? { right: w - tip.x + 12, top: tip.y - 30 } : { left: tip.x + 12, top: tip.y - 30 }}>{tip.text}</span>}
  </div>;
}

/* ---------------------------------------------------------------- solver panel */

/* OpenFOAM-style patch list: what each surface of the model does */
/** Patch list and models of a model (shared by the solver panel and the report). */
function bcRows(m, { fT, fdT, fQ, fV }) {
  const inp = m.input, names = (l) => l.length > 3 ? `${l[0].name} … ${l[l.length - 1].name}` : l.map((u) => u.name).join(', ');
  const run = m.units.filter((u) => u.running), off = m.units.filter((u) => !u.running);
  const rq = m.racks[0]?.q ?? 0, rets = m.ports.filter((p) => p.kind === 'return');
  const rows = [
    [`${names(run)} (${run.length} running)`, 'velocity inlet, fixedValue', `U = ${fV(run[0]?.v ?? 0)} normal · T = ${fT(inp.tSup)} · Q = ${fQ(run.reduce((s, u) => s + u.q, 0))}`],
    off.length > 0 && [`${names(off)} (${off.some((u) => u.failed) ? 'failed / standby' : 'standby'})`, 'wall (closed)', 'U = 0'],
    [`Rack fronts (${m.racks.length})`, 'outlet, fixed flow', `q = ${fQ(rq)} each · ${fQ(rq * m.racks.length)} total`],
    [`Rack backs (${m.racks.length})`, 'inlet, fixed flow', `q = ${fQ(rq)} each · T = T front + ${fdT(inp.dT, 0)}`],
    [`Returns (${rets.length}) · ${m.returnMode}`, 'outlet, fixed pressure (p = 0)', `A = ${fmtN(rets.reduce((s, p) => s + p.area, 0), 1)} m² · Q = ${fQ(m.flow.qSup)}`],
    inp.containment !== 'none' && inp.leakage === 'sealed' && ['Containment panels', 'solid wall', 'sealed: impermeable, adiabatic'],
    inp.containment !== 'none' && inp.leakage !== 'sealed' && ['Containment panels', 'porous baffle', `${fmtN(LEAK_FRACTION[inp.leakage] * 100, 0)} % open area (leakage ${inp.leakage}, ${fmtN(m.leakage?.aOpen ?? 0, 2)} m²); K ${fmtN(m.leakage?.kMin ?? 0, 0)}–${fmtN(m.leakage?.kMax ?? 0, 0)}`],
    m.obstructions.length > 0 && [`Columns / trays (${m.obstructions.length})`, 'wall, blocked cells', '–'],
    ['Walls, floor, ceiling', 'wall, noSlip', 'T: zeroGradient (adiabatic)'],
  ].filter(Boolean);
  const models = [
    ['Turbulence', (inp.turbulence ?? 'CHEN') === 'CHEN' ? 'Chen zero-equation (mixing length)' : 'constant eddy viscosity'],
    ['Buoyancy', `Boussinesq, T ref = ${fT(inp.tSup + inp.dT / 2)}`],
    ['Pressure', 'incremental pressure-correction projection, solved to convergence each step; returns at fixed pressure'],
    ['Energy', 'conservative advection and turbulent diffusion, sub-stepped'],
  ];
  return { rows, models };
}

function BoundaryTable({ m, fT, fdT, fQ, fV }) {
  const { rows, models } = bcRows(m, { fT, fdT, fQ, fV });
  return <div className="af-bc">
    <h4>Boundary conditions</h4>
    <table className="af-xl af-bct"><colgroup><col /><col className="c-ty" /><col /></colgroup>
      <thead><tr><th>Patch</th><th>Type</th><th>Value</th></tr></thead>
      <tbody>{rows.map(([p, t, v]) => <tr key={p}><td>{p}</td><td className="ty">{t}</td><td>{v}</td></tr>)}</tbody>
      <tbody><tr className="xg"><td colSpan={3}>Models and schemes</td></tr>{models.map(([k, v]) => <tr key={k}><td>{k}</td><td colSpan={2}>{v}</td></tr>)}</tbody>
    </table>
  </div>;
}

/* OpenFOAM-style solver log, built from the run history */
function SolverLog({ m, hist, res, fT }) {
  const box = useRef(null);
  const e = (v) => (Number.isFinite(v) ? v.toExponential(2) : 'n/a');
  const pick = hist.length <= 8 ? hist : [...Array.from({ length: 7 }, (_, k) => hist[Math.floor(k * (hist.length - 1) / 7)]), hist[hist.length - 1]];
  const L = [
    '/*---------------------------------------------------------------------------*\\',
    '  FFD solver · WebAssembly · OpenFOAM-style log',
    `  Mesh     : ${m.nx} x ${m.ny} x ${m.nz} = ${m.cells.toLocaleString('en-US')} cells (${m.mode})`,
    `  deltaT   : ${m.dt} s        maxSteps : ${m.maxSteps}`,
    '\\*---------------------------------------------------------------------------*/',
  ];
  for (const p of pick) {
    L.push('', `Time = ${fmtN(p.time, 0)} s   (step ${p.steps})`,
      `  T          : max rack inlet change = ${e(p.dT)} K   (tol 1.00e-01)`,
      `  continuity : |Qsup - Qret| / Qsup  = ${e(p.imbalance)}   (tol 1.00e-02)`,
      `  energy     : Qreturn / Q_IT        = ${Number.isFinite(p.heat) ? p.heat.toFixed(4) : 'n/a'}`,
      `  max rack inlet = ${fT(p.maxInlet)}   ExecutionTime = ${fmtN(p.ms / 1000, 1)} s`);
  }
  if (res) L.push('', res.converged ? `Solution converged in ${res.steps} steps` : res.stopped ? `Stopped by user at step ${res.steps} (not converged)` : `Not converged after ${res.steps} steps`, 'End');
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [hist.length, res]);
  return <div className="af-bc"><h4>Solver log</h4><pre className="af-log" ref={box}>{L.join('\n')}</pre></div>;
}

/* ParaView-style colour legend: title, bar and ticks */
const SYM = { T: 'T', U: '|U|', p: 'p', RI: 'RI' };
/** Decimals for the ticks of a range in display units. */
const tickDec = (span) => (span >= 20 ? 0 : span >= 2 ? 1 : span >= 0.2 ? 2 : 3);

/* ParaView-style colour legend: field symbol and unit, framed bar (smooth or banded) and ticks */
function ColorBar({ kind, conv, lo, hi, bands }) {
  const n = 5, a = conv.fromSI(lo), b = conv.fromSI(hi), d = tickDec(Math.abs(b - a));
  const ticks = Array.from({ length: n }, (_, k) => a + (b - a) * k / (n - 1));
  return <span className="af-cbar" role="img" aria-label={`${SYM[kind]} colour scale ${fmtN(a, d)} to ${fmtN(b, d)} ${conv.label}`}>
    <b>{SYM[kind]} [{conv.label}]</b>
    <span className="af-cb"><i style={{ background: cssScale(bands) }} /><span className="af-cbt">{ticks.map((t, k) => <span key={k}>{fmtN(t, d)}</span>)}</span></span>
  </span>;
}

/* Colour range: automatic, or fixed min / max typed in display units */
function RangeCtl({ conv, auto, rng, setRng }) {
  const cur = rng ?? auto, d = tickDec(Math.abs(conv.fromSI(cur[1]) - conv.fromSI(cur[0])));
  const put = (k, txt) => { const x = parseFloat(txt); if (!Number.isFinite(x)) return; const r = [...cur]; r[k] = conv.toSI(x); if (r[1] > r[0]) setRng(r); };
  return <span className="af-slide af-rng">Range
    <span className="af-seg af-sm2" role="group" aria-label="Colour range"><button type="button" aria-pressed={!rng} onClick={() => setRng(null)}>Auto</button><button type="button" aria-pressed={!!rng} onClick={() => setRng(cur)}>Fixed</button></span>
    {rng && <><input type="number" step="any" defaultValue={+conv.fromSI(cur[0]).toFixed(d)} key={`lo${cur[0]}`} onBlur={(e) => put(0, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && put(0, e.target.value)} aria-label="Range minimum" />
      –<input type="number" step="any" defaultValue={+conv.fromSI(cur[1]).toFixed(d)} key={`hi${cur[1]}`} onBlur={(e) => put(1, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && put(1, e.target.value)} aria-label="Range maximum" /></>}
  </span>;
}

/* Name and state of a part under the pointer in 3D (patch-style labels) */
function partLabel(model, rec, t, fT, fP) {
  if (!model || !t) return '';
  if (t.kind === 'rack') { const r = model.racks[t.id]; const k = rec?.sum?.racks[t.id]; return `${r.id} · rack (fixed-flow front and back)${k ? ` · inlet ${fT(k.tIn)}` : ''}${rec?.sum?.dP && Number.isFinite(rec.sum.dP[t.id]) ? ` · Δp ${fP(rec.sum.dP[t.id])}` : ''}`; }
  if (t.kind === 'unit') { const u = model.units[t.id]; return u.running ? `${u.name} · velocity inlet · ${fmtN(u.v, 2)} m/s` : `${u.name} · ${u.failed ? 'failed' : 'standby'} · wall (closed)`; }
  if (t.kind === 'cont') return model.input.leakage === 'sealed' ? 'Containment panel · sealed, impermeable' : `Containment panel · porous baffle, ${fmtN(LEAK_FRACTION[model.input.leakage] * 100, 0)} % open`;
  if (t.kind === 'obs') return 'Column / cable tray · wall';
  if (t.kind === 'equip') { const q = model.equip?.[t.id]; return q ? `${q.name} · ${q.kind} · ${fmtN(q.kW, 1)} kW to room air (fixed-flow intake and exhaust)` : ''; }
  return '';
}

function ConvPlot({ hist, legend = true }) {
  const W = 300, H = legend ? 164 : 92, L = 34, B = 18, R = 8, top = legend ? 42 : 8, lt = 4;
  if (hist.length < 1) return <div className="af-conv" />;
  const maxS = Math.max(200, hist[hist.length - 1].steps);
  const x = (s) => L + (W - L - R) * (s / maxS);
  const lg = (v) => Math.log10(Math.max(1e-4, Math.min(100, v)));   // 1e-4 … 1e2 decades
  const y = (v) => top + (H - top - B) * (1 - (lg(v) + 4) / 6);
  const line = (f) => hist.map((p, n) => `${n ? 'L' : 'M'}${x(p.steps).toFixed(1)} ${y(f(p)).toFixed(1)}`).join('');
  return <svg className="af-conv" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Residuals: rack inlet change, mass and energy imbalance per step">
    {[-4, -2, 0, 2].map((e) => <g key={e}><line x1={L} x2={W - R} y1={y(10 ** e)} y2={y(10 ** e)} className="grid" /><text x={L - 4} y={y(10 ** e) + 3} textAnchor="end">{e === 0 ? '1' : `1e${e}`}</text></g>)}
    <line x1={L} x2={W - R} y1={y(0.1)} y2={y(0.1)} className="tol" />
    <path d={line((p) => p.dT)} className="c-dt" /><path d={line((p) => p.imbalance * 100)} className="c-imb" />{hist.some((p) => Number.isFinite(p.heat)) && <path d={line((p) => Math.abs((Number.isFinite(p.heat) ? p.heat : 1) - 1) * 100)} className="c-en" />}
    <text x={L} y={H - 4}>0</text><text x={W - R} y={H - 4} textAnchor="end">{maxS} steps</text>
    {legend && <g className="leg"><line x1={L + 6} x2={L + 20} y1={lt + 6} y2={lt + 6} className="c-dt" /><text x={L + 24} y={lt + 9}>T (inlet change), K / 200 steps</text>
      <line x1={L + 6} x2={L + 20} y1={lt + 18} y2={lt + 18} className="c-imb" /><text x={L + 24} y={lt + 21}>continuity (mass imbalance), %</text>
      <line x1={L + 6} x2={L + 20} y1={lt + 30} y2={lt + 30} className="c-en" /><text x={L + 24} y={lt + 33}>energy imbalance, %</text></g>}
  </svg>;
}

/* Monitor points: inlet temperature of up to three racks against the step (hottest, coldest and middle by default) */
function MonitorPlot({ hist, m, fT }) {
  const ok = hist.filter((p) => p.tin && p.tin.length);
  const last = ok[ok.length - 1];
  const def = useMemo(() => {
    if (!last) return [];
    const ix = last.tin.map((t, n) => [t, n]).sort((a, b) => b[0] - a[0]);
    return [...new Set([ix[0][1], ix[ix.length - 1][1], ix[Math.floor(ix.length / 2)][1]])];
  }, [m, !!last]);
  const [sel, setSel] = useState(null);
  const pick = sel ?? def;
  if (!last || !pick.length) return null;
  const W = 300, H = 120, L = 34, B = 18, R = 8, top = 8, cols = ['#e4572e', '#2e86de', '#17a589'];
  const maxS = Math.max(200, last.steps), vals = ok.flatMap((p) => pick.map((n) => p.tin[n])).filter(Number.isFinite);
  let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 0.5) { const c = (hi + lo) / 2; lo = c - 0.25; hi = c + 0.25; }
  const x = (st) => L + (W - L - R) * (st / maxS), y = (t) => top + (H - top - B) * (1 - (t - lo) / (hi - lo));
  return <div className="af-mon">
    <svg className="af-conv" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monitor points: rack inlet temperature per step">
      {[lo, (lo + hi) / 2, hi].map((t, k) => <g key={k}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 4} y={y(t) + 3} textAnchor="end">{fT(t, 1).replace(/\s.*$/, '')}</text></g>)}
      {pick.map((n, k) => <path key={n} d={ok.map((p, i) => `${i ? 'L' : 'M'}${x(p.steps).toFixed(1)} ${y(p.tin[n]).toFixed(1)}`).join('')} style={{ stroke: cols[k], fill: 'none', strokeWidth: 1.5 }} />)}
      <text x={L} y={H - 4}>0</text><text x={W - R} y={H - 4} textAnchor="end">{maxS} steps</text>
    </svg>
    <div className="af-monsel">Monitor points (air at the rack front, {fT(0, 0).replace(/^\S+\s*/, '')}):
      {pick.map((n, k) => <select key={k} value={n} style={{ borderColor: cols[k], color: cols[k] }} aria-label={`Monitor point ${k + 1}`} onChange={(e) => { const p = [...pick]; p[k] = +e.target.value; setSel(p); }}>
        {m.racks.map((r, i) => <option key={r.id} value={i}>{r.id}</option>)}</select>)}</div>
  </div>;
}

function GridCheck({ g, fT, fdT, stale }) {
  const bad = Math.abs(g.dMax) > 1 || g.dRack > 1;
  return <div className="af-sheet af-grid">
    <div className="af-shead"><h3>Grid check: Quick ({g.q.model.cells.toLocaleString('en-US')} cells) vs Fine ({g.f.model.cells.toLocaleString('en-US')} cells)</h3><span className={`af-stamp ${bad ? 's-fail' : 's-pass'}`}>{bad ? 'CHECK' : 'OK'}</span></div>
    <dl>
      <dt>Max rack inlet</dt><dd>{fT(g.q.sum.res.maxInlet)} Quick · {fT(g.f.sum.res.maxInlet)} Fine · change {fdT(Math.abs(g.dMax), 2)}</dd>
      <dt>Largest change at one rack</dt><dd>{fdT(g.dRack, 2)}</dd>
      <dt>Converged</dt><dd>Quick {g.q.result.converged ? 'yes' : 'no'} · Fine {g.f.result.converged ? 'yes' : 'no'}</dd>
    </dl>
    <p className={bad ? 'af-warn' : 'af-note'}>{bad ? 'The result changes by more than 1 K with the finer grid: use the Fine grid results, and treat this layout with care.' : 'The result changes by less than 1 K with the finer grid: the Quick grid is fine enough for this layout.'}{stale ? ' (Inputs changed since this check.)' : ''}</p>
  </div>;
}

/* ---------------------------------------------------------------- results: one datasheet */

const VERDICT = { pass: 'PASS', warning: 'WARNING', fail: 'FAIL' };

function CompareTable({ compare, fT, onShow, current }) {
  return <div className="af-sheet af-compare">
    <div className="af-shead"><h3>Containment compared</h3><span>{compare.mode} grid · same hall, loads and airflow</span></div>
    <div className="af-tw"><table className="af-dt">
      <thead><tr><th>Containment</th><th>Max inlet</th><th>RCI HI</th><th>RTI</th><th>Recirc.</th><th>Thermal</th><th>Conv.</th><th></th></tr></thead>
      <tbody>{compare.rows.map(({ cont, rec }) => {
        const r = rec.sum.res;
        return <tr key={cont}><th scope="row">{CONT_SHORT[cont]}</th><td>{fT(r.maxInlet)}</td><td>{fmtN(Math.max(0, r.rciHi), 0)} %</td><td>{fmtN(r.rti, 0)} %</td><td>{pct(r.recircAvg)}</td>
          <td><span className={`af-stamp s-${r.verdict}`}>{VERDICT[r.verdict]}</span></td><td>{rec.result.converged ? 'yes' : 'no'}</td>
          <td><button type="button" className="af-link" onClick={() => onShow(cont)} aria-pressed={current.containment === cont}>Show</button></td></tr>;
      })}</tbody>
    </table></div>
    <p className="af-foot">{DISCLAIMER}</p>
  </div>;
}

/* ---------------------------------------------------------------- exports */

function inputTable(inp0, sys) {
  const inp = resolveInput(inp0);
  const u = (q) => UNITS[sys][q], v = (q, x, d = DEC[sys][q]) => (x == null ? 'full wall' : +u(q).fromSI(x).toFixed(d));
  return [
    ['Hall size', inp.autoSize ? 'sized to the layout' : 'entered', ''],
    ['Hall length', v('L', inp.L), u('L').label], ['Hall width', v('L', inp.W), u('L').label], ['Ceiling height', v('L', inp.H), u('L').label],
    ...(inp.autoSize ? [['Clearance at fan wall', v('L', inp.fwClear ?? 3), u('L').label], ['Clearance at row ends', v('L', inp.endClear ?? 1.2), u('L').label]] : []),
    ['Ceiling return plenum', inp.plenum ? 'yes' : 'no', ''], ['Site altitude', v('L', inp.altitude, 0), u('L').label],
    ['Rows', inp.rows, ''], ['Racks per row', inp.racksPerRow, ''],
    ['Rack width', v('L', inp.rackW), u('L').label], ['Rack depth', v('L', inp.rackD), u('L').label], ['Rack height', v('L', inp.rackH), u('L').label],
    ['Servers per rack', inp.ruPerServer ? `${serverCount(inp)} (${inp.ruPerServer} U each, 42 U rack)` : serverCount(inp), ''], ['Load per rack', inp.pRackKW, 'kW'], ...(Object.keys(inp.rackKW ?? {}).length ? [['Racks with their own load', Object.entries(inp.rackKW).map(([k, v]) => `${k} ${v}`).join(', '), 'kW']] : []),
    ...((inp.airPct ?? 100) < 100 ? [['Air-cooled share of rack load', inp.airPct, '%']] : []),
    ...(inp.equip ?? []).map((e, n) => [`${e.name || `${e.kind}-${n + 1}`} (heat source)`, `${e.kW} kW · ${e.lx}×${e.ly}×${e.h} m at x ${e.x}, y ${e.y} · ΔT ${e.dT ?? 10} K`, '']), ['Server air ΔT', v('dT', inp.dT), u('dT').label], ['Row orientation', inp.orientation, ''],
    ['Cold aisle width', v('L', inp.coldAisle), u('L').label], ['Hot aisle width', v('L', inp.hotAisle), u('L').label],
    ['Fan walls', inp.fanWalls === 2 ? 'two opposite sides' : 'one side', ''],
    ['Fan wall position', inp.fanWall === 'x0' ? 'end wall' : 'side wall', ''], [inp.fanWalls === 2 ? 'Running units per side' : 'Running units', inp.unitsRun, ''], [inp.fanWalls === 2 ? 'Standby units per side' : 'Standby units', inp.unitsStandby, ''],
    (inp.unitsOff ?? []).length ? ['Units off (failed)', inp.unitsOff.map((k) => k + 1).join(', '), 'unit no.'] : ['Unit failure', FAIL[inp.unitFail ?? 'none'], ''],
    ['Airflow control', inp.fanControl === 'demand' ? `match demand × ${inp.margin ?? 1}` : 'fixed per unit', ''],
    ...(inp.fanControl === 'demand' ? [] : [['Airflow per unit', v('Q', inp.qUnit), u('Q').label]]),
    ['Max airflow per unit', inp.qMax ? v('Q', inp.qMax) : 'no cap', inp.qMax ? u('Q').label : ''], ['Cooling capacity per unit', inp.capKW ?? 'not checked', inp.capKW ? 'kW' : ''], ['Supply air temperature', v('T', inp.tSup), u('T').label],
    ['Unit width', inp.unitW ? v('L', inp.unitW) : 'shared wall width', inp.unitW ? u('L').label : ''], ['Unit discharge, above floor', `${v('L', inp.fwBottom)}–${v('L', inp.fwTop)}`, u('L').label], ...(inp.unitW ? [] : [['Fan wall width', v('L', inp.fwWidth), inp.fwWidth == null ? '' : u('L').label]]),
    ['Containment', CONT_SHORT[inp.containment], ''], ['Leakage', inp.leakage, ''], ['Blanking gaps', blankingOf(inp), ''], ['Rack gap model', (inp.rackGaps ?? 'fixed') === 'pressure' ? 'pressure-driven' : 'fixed share', ''], ['End-of-row doors', inp.endDoors ? 'yes' : 'no', ''], ['Pass criterion', limitsOf(inp).name, ''],
  ];
}

function resultTable(rec, sys) {
  const { sum, model, result } = rec, r = sum.res, uT = UNITS[sys].T, uQ = UNITS[sys].Q;
  const t = (c) => +uT.fromSI(c).toFixed(1);
  const pa = (x) => (sys === 'SI' ? +x.toFixed(2) : +(x / 249.089).toFixed(4)), paU = sys === 'SI' ? 'Pa' : 'in. w.g.';
  return [
    ...((sc) => [['Screening status (Level 1)', sc.overall.s, screeningText(sc)]])(screening(rec)), ['Thermal verdict', VERDICT[r.verdict], ''], ['Converged', result.converged ? 'yes' : 'no', `${result.steps} steps`],
    ...numericalAssessment(model, result).groups.map((g) => [`Convergence, ${g.label.toLowerCase()}`, g.ok === null ? 'not monitored' : g.ok ? 'met' : 'NOT met', '']),
    ['Pressure result', rec.inp.containment === 'none' ? 'n/a (no containment)' : numericalAssessment(model, result).pressureOk ? 'converged, aisles resolved' : 'CHECK: trend only', aisleText(numericalAssessment(model, result))],
    ['Max rack inlet', t(r.maxInlet), `${uT.label} (${r.worst?.id ?? ''})`], ['Min rack inlet', t(Math.min(...sum.racks.map((k) => k.tIn))), uT.label],
    ['RCI HI', +Math.max(0, r.rciHi).toFixed(1), `% (${rciRating(r.rciHi)})`], ['RCI LO', +Math.max(0, r.rciLo).toFixed(1), '%'],
    ['RTI', +r.rti.toFixed(1), '%'], ['Bypass', +(r.bypass * 100).toFixed(1), '%'], ['Recirculation, average', +(r.recircAvg * 100).toFixed(1), '%'], ['Recirculation, worst rack', +(r.recircWorst * 100).toFixed(1), '%'],
    ['Cold-to-hot pressure, min', pa(Math.min(...sum.dP)), paU], ['Cold-to-hot pressure, max', pa(Math.max(...sum.dP)), paU],
    ['Racks with hot side above cold side', rec.inp.containment === 'none' ? 'n/a (no containment)' : sum.lowDP.length, ''],
    ['Airflow supplied', +uQ.fromSI(model.flow.qSup).toFixed(DEC[sys].Q), uQ.label], ['Airflow needed', +uQ.fromSI(model.flow.qReq).toFixed(DEC[sys].Q), uQ.label], ['Airflow ratio', +model.flow.ar.toFixed(3), ''],
    ...(model.capped ? [['Airflow per unit, requested', +uQ.fromSI(model.qWant).toFixed(DEC[sys].Q), uQ.label], ['Airflow per unit, delivered (unit maximum)', +uQ.fromSI(model.qEach).toFixed(DEC[sys].Q), uQ.label]] : []),
    ...gapRows(rec),
    ['Return air temperature', t(sum.tRet), uT.label], ['Farthest rack from a fan wall', +UNITS[sys].L.fromSI(model.reach).toFixed(1), UNITS[sys].L.label],
    ['Energy balance (returns / rack heat)', +(sum.heat * 100).toFixed(1), `% – ${Math.abs(sum.heat - 1) <= CHECK_TOL ? 'pass' : 'FAIL'} (limit 2 %)`],
    ['Mass imbalance (supply vs return)', +(sum.imbalance * 100).toFixed(2), `% – ${sum.imbalance <= CHECK_TOL ? 'pass' : 'FAIL'} (limit 2 %)`],
    ['Grid', `${rec.mode}: ${model.nx} × ${model.ny} × ${model.nz}`, `${model.cells} cells`],
  ];
}

/** Pressure-driven rack gaps: opening area (input) and the resulting airflow, bypass and recirculation separately. */
function gapRows(rec) {
  const g = gapSummary(rec.model, rec.result);
  if (!g) return [];
  return [['Rack gaps, opening area', +(g.openShare * 100).toFixed(1), '% of rack face (pressure-driven)'],
    ['Rack gaps, bypass cold → hot', +(g.bypassShare * 100).toFixed(2), '% of rack airflow'],
    ['Rack gaps, recirculation hot → cold', +(g.recircShare * 100).toFixed(2), '% of rack airflow'],
    ['Rack gaps, largest recirculation', g.worst.id ? +(g.worst.pct * 100).toFixed(2) : 0, g.worst.id ? `% (${g.worst.id})` : '%'],
    ['Rack gaps, reliability', 'trend only', 'bypass and recirculation are sensitive to the time step']];
}

/** Design basis of the report: the general engineering assumptions behind every scenario. */
function basisRows(rec, sys) {
  const inp = rec.inp, m = rec.model, uT = UNITS[sys].T, L = limitsOf(inp), t = (c) => `${fmtN(uT.fromSI(c), 1)} ${uT.label}`;
  return [
    ['Purpose', 'Screening of the airflow and rack inlet temperatures in a data hall with a fan wall; not for detailed design.'],
    ['Validation status', VALIDATION ? 'Compared with public benchmark data (see the tool page).' : 'Not yet validated against public measured data.'],
    ['Pass criterion', `${L.name}; verdict PASS when every rack inlet is within ${L.band ? 'the recommended range' : 'the maximum'}`],
    ['Server inlet', `Air in front of the rack face averaged over each server's height (${serverCount(inp)} servers per rack)${(inp.rackGaps ?? 'fixed') === 'pressure' ? ', mixed with the hot air recirculating through the rack gaps of its height band (pressure-driven)' : ', plus the fixed rack-gap recirculation rise'}`],
    ['Air properties', `Moist air ρ = ${m.flow.rho.toFixed(4)} kg/m³ (${t(inp.tRho ?? inp.tSup)}, ${inp.rh ?? 50} % RH, ${fmtN(UNITS[sys].L.fromSI(inp.altitude), 0)} ${UNITS[sys].L.label}); cp = 1006 J/(kg·K)`],
    ['Rack airflow', 'q = air-cooled load / (ρ · cp · server ΔT), per rack; liquid-cooled share not in the room air'],
    ['Fan wall', inp.fanControl === 'demand' ? 'Match demand: units that are on share the rack airflow × margin, each up to its maximum' : 'Fixed airflow per running unit; standby units off'],
    ['Solver', 'Fast Fluid Dynamics (FFD), transient to steady state, Chen zero-equation turbulence, Boussinesq buoyancy, in the browser'],
    ['Grid', `${rec.mode}: ${GRID[rec.mode].h} m plan, ${GRID[rec.mode].hz} m vertical target cell size`],
    ['Convergence', 'Rack inlet change < 0.1 K over 200 steps, mass imbalance < 1 %, energy balance within 2 %'],
  ];
}
const TYPE_LABEL = { normal: 'Normal operation', failure: 'Unit failure', load: 'Custom rack loads', density: 'Max rack density search', mitigation: 'Base vs mitigation' };
/** Rows of inputs that differ from the reference scenario. */
function inputDiff(inp, ref, sys) {
  const a = inputTable(inp, sys), b = new Map(inputTable(ref, sys).map((r) => [r[0], r]));
  return a.filter((r) => { const o = b.get(r[0]); return !o || String(o[1]) !== String(r[1]); }).map((r) => [r[0], b.get(r[0]) ? String(b.get(r[0])[1]) : '–', String(r[1]), r[2]]);
}
function hottestServers(rec, sys, n = 10) {
  const uT = UNITS[sys].T, N = serverCount(rec.inp);
  return [...(rec.sum.servers ?? [])].sort((a, b) => b.tIn - a.tIn).slice(0, n).map((x, i) => [i + 1, x.rack, `${x.n} / ${N}`, `${x.z0.toFixed(2)}–${x.z1.toFixed(2)} m`, +uT.fromSI(x.tIn).toFixed(1), +x.kW.toFixed(2)]);
}
/** Cold- and hot-side static pressure by height band (gauge vs the returns); racks with the lowest Δp first. */
const BAND_NAME = ['bottom', 'middle', 'top'];
const PRESSURE_REF = 'Gauge, relative to the return openings (held at 0 Pa)';
function pressureBands(rec, model, n) {
  const P = rec.result?.P, m = model ?? rec.model;
  if (!P || !m || rec.inp.containment === 'none' || numericalAssessment(m, rec.result).legacy) return [];
  const pb = rackPressureBands(m, P), order = m.racks.map((_, i) => i).sort((a, b) => rec.sum.dP[a] - rec.sum.dP[b]);
  return order.slice(0, n ?? order.length).map((i) => pb[i]);
}
const bandLabel = (b, k) => `${PRESSURE_BANDS === 3 ? BAND_NAME[k] : `band ${k + 1}`} ${b.z0.toFixed(1)}–${b.z1.toFixed(1)} m`;
function pressureBandRows(rec, sys) {
  const pa = (v) => (sys === 'SI' ? +v.toFixed(2) : +(v / 249.089).toFixed(4));
  return pressureBands(rec).flatMap((r) => r.bands.map((b, k) => [r.rack, bandLabel(b, k), pa(b.cold), pa(b.hot), pa(b.dp)]));
}
function kpiRows(list, sys) {
  const uT = UNITS[sys].T, uQ = UNITS[sys].Q, K = list.map((x) => kpis(x.rec)), t = (c) => +uT.fromSI(c).toFixed(1);
  return [
    ['Type', ...list.map((x) => TYPE_LABEL[x.s.type])],
    ['Screening status (Level 1)', ...list.map((x) => screening(x.rec).overall.s)],
    ['Thermal verdict', ...list.map((x) => VERDICT[x.rec.sum.res.verdict])],
    [`Max rack inlet (${uT.label})`, ...K.map((k) => t(k.maxInlet))], [`Max server inlet (${uT.label})`, ...K.map((k) => t(k.maxServer))],
    ['RCI HI (%)', ...K.map((k) => +Math.max(0, k.rciHi).toFixed(1))], ['RTI (%)', ...K.map((k) => +k.rti.toFixed(1))],
    ['Airflow ratio', ...K.map((k) => +k.ar.toFixed(3))], ['Units running', ...K.map((k) => k.running)], [`Airflow per unit (${uQ.label})`, ...K.map((k) => +uQ.fromSI(k.qEach).toFixed(DEC[sys].Q))],
    ['Heat to room air (kW)', ...K.map((k) => +k.heatKW.toFixed(1))], [`Return air (${uT.label})`, ...K.map((k) => t(k.tRet))],
  ];
}
function coverRows(meta) {
  return [['Project', meta.project || '–'], ['Document number', meta.docNo || '–'], ['Revision', meta.rev || '–'], ['Date', meta.date || '–'], ['Prepared by', meta.by || '–']];
}
const sheetName = (n, name) => `S${n} ${name}`.replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31);

function sheets(list, active, sys, meta, kind = 'full', assess = null) {
  const full = kind !== 'summary';
  const uT = UNITS[sys].T, paU = sys === 'SI' ? 'Pa' : 'in. w.g.', ref = list[0];
  const scen = list.map((x, n) => {
    const r = x.rec, inp = r.inp, extra = [];
    if (x.s.worst) extra.push([], [{ v: 'Worst case: unit off', b: true }, { v: `Max server inlet (${uT.label})`, b: true }], ...x.s.worst.map((w) => [w.name, +uT.fromSI(w.tMax).toFixed(1)]));
    if (x.s.search) extra.push([], [{ v: `Max density search: ${x.s.search.rack}`, b: true }, { v: x.s.search.kW == null ? 'fails at low load' : `${fmtN(x.s.search.kW, 1)} kW`, b: true }, { v: `${x.s.search.runs} runs`, b: true }],
      [{ v: 'Run', b: true }, { v: 'Rack load (kW)', b: true }, { v: `Max server inlet (${uT.label})`, b: true }, { v: 'Status', b: true }], ...x.s.search.history.map((h, i) => [i + 1, +h.kW.toFixed(1), +uT.fromSI(h.tMax).toFixed(1), h.pass ? 'PASS' : 'FAIL']));
    const diff = n > 0 ? inputDiff(inp, ref.rec.inp, sys) : [];
    return { name: sheetName(n + 1, x.s.name), head: [0], widths: [36, 18, 18, 18, 16, 16], rows: [[`S${n + 1}. ${x.s.name} – ${TYPE_LABEL[x.s.type]}`], [REPORT_FOOT], ...(r.example ? [[`Results source: precomputed worked example (generated ${r.example.generated}, solver build ${r.example.build}, identical inputs)`]] : []),
      [{ v: 'Result', b: true }, { v: 'Value', b: true }, { v: 'Unit', b: true }], ...resultTable(r, sys),
      ...(assess ? (() => { const e = assess(r); return [[], [{ v: `Engineering assessment (Level 2): ${STATUS_TEXT[e.overall]}`, b: true }], [{ v: 'Item', b: true }, { v: 'Status', b: true }, { v: 'Finding', b: true }, { v: 'Recommended investigation', b: true }],
        ...e.items.map((it) => [it.label, STATUS_TEXT[it.status], it.finding, it.action ?? '']), [{ v: 'Limitations for this decision', b: true }], ...limitations(e, belowRecommendation(2, r.mode)).map((t) => [t]), ['Margins are preliminary screening policies, not numerical uncertainty.']]; })() : []),
      ...(diff.length ? [[], [{ v: `Inputs changed vs ${ref.s.name}`, b: true }, { v: ref.s.name, b: true }, { v: x.s.name, b: true }, { v: 'Unit', b: true }], ...diff] : []),
      ...(obsTexts(r, sys).length ? [[], [{ v: 'Engineering observations', b: true }], ...obsTexts(r, sys).map((h, i) => [`${i + 1}. ${h}`])] : []),
      [], [{ v: 'Hottest servers', b: true }], [{ v: 'No.', b: true }, { v: 'Rack', b: true }, { v: 'Server', b: true }, { v: 'Height', b: true }, { v: `Inlet (${uT.label})`, b: true }, { v: 'Load (kW)', b: true }], ...hottestServers(r, sys, full ? 10 : 5),
      ...(full ? [[], [{ v: 'Rack', b: true }, { v: 'Row', b: true }, { v: 'Position', b: true }, { v: `Inlet (${uT.label})`, b: true }, { v: `Cold-to-hot Δp, indicative (${paU})`, b: true }],
      ...r.sum.racks.map((k, i) => [k.id, k.row + 1, k.pos + 1, +uT.fromSI(k.tIn).toFixed(2), sys === 'SI' ? +r.sum.dP[i].toFixed(2) : +(r.sum.dP[i] / 249.089).toFixed(4)]),
      ...(pressureBandRows(r, sys).length ? [[], [{ v: `Rack static pressures by height (${PRESSURE_REF.toLowerCase()}; indicative, not verified against detailed CFD)`, b: true }], [{ v: 'Rack', b: true }, { v: 'Height', b: true }, { v: `Cold side (${paU})`, b: true }, { v: `Hot side (${paU})`, b: true }, { v: `Δp (${paU})`, b: true }], ...pressureBandRows(r, sys)] : []), ...extra] : [])] };
  });
  return [
    { name: 'Cover', head: [0, 8], widths: [24, 16, 50, 20], rows: [['Data Hall Airflow Simulation – report'], [REPORT_FOOT], [], ...coverRows(meta), [], [], ['Revision', 'Date', 'Description', 'Prepared by'], ...(meta.history.length ? meta.history.map((h) => [h.rev, h.date, h.desc, h.by]) : [[meta.rev || '–', meta.date, 'Issue', meta.by || '']]), [], ['oenergylab.com']] },
    { name: 'Design basis', head: [0, 2], widths: [24, 110], rows: [['Design basis and assumptions'], [REPORT_FOOT], ['Item', 'Basis'], ...basisRows(active.rec, sys), [], [{ v: 'Input (active scenario)', b: true }, { v: 'Value', b: true }, { v: 'Unit', b: true }], ...inputTable(active.rec.inp, sys)] },
    ...(list.length > 1 ? [{ name: 'Scenarios', head: [0, 2], widths: [30, ...list.map(() => 20)], rows: [['Scenarios compared'], [REPORT_FOOT], ['Parameter', ...list.map((x) => x.s.name)], ...kpiRows(list, sys)] }] : []),
    ...scen,
    ...(full ? [{ name: 'Assumptions', head: [0], widths: [120], rows: [['Model assumptions (active scenario)'], ...active.rec.model.assumptions.map((a) => [a]), [], [REPORT_FOOT], ['Solver based on the open-source Fast Fluid Dynamics program (Purdue University / University of Miami), distributed with the LBNL Modelica Buildings Library.']] }] : []),
  ];
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function mapImage(rec, view, cut, sys, vectors = 0, kind = null, scalarObj = null) {
  const w = 900, h = viewHeight(rec.model, view, w, 700), c = document.createElement('canvas');
  c.width = w * 2; c.height = h * 2;
  const ctx = c.getContext('2d'); ctx.setTransform(2, 0, 0, 2, 0, 0);
  const uT = UNITS[sys].T;
  drawView(ctx, w, h, rec.model, rec, { view, cut, vectors, limits: limitsOf(rec.inp), fmtL: (m) => `${UNITS[sys].L.fromSI(m).toFixed(1)} ${UNITS[sys].L.label}`, fmtT: (t) => `${uT.fromSI(t).toFixed(1)} ${uT.label}`, scaleBar: sys === 'SI' ? { len: 5, label: '5 m' } : { len: 6.096, label: '20 ft' },
    scalar: scalarObj ? scalarObj : kind ? (() => { const [lo, hi] = autoRange(kind, rec.field, rec.model); return { kind, at: scalarAt(kind, rec.field, rec.model), lo, hi, bands: 0 }; })() : undefined, triad: true });
  return c.toDataURL('image/png');
}

/* Report chart: rack inlet temperature per rack, one line per scenario, with the criterion lines */
const SER = ['#0f1b2d', '#0b5cad', '#c0392b', '#2e8b57'];
function inletChartSvg(series, ids, lim, sys) {
  const uT = UNITS[sys].T, W = 680, H = 220, Lp = 46, B = 40, top = 12, n = ids.length;
  const all = series.flatMap((x) => x.vals).concat([lim.recMax, lim.allMax]).filter(Number.isFinite);
  const lo = Math.floor(Math.min(...all) - 1), hi = Math.ceil(Math.max(...all) + 1);
  const x = (i) => Lp + (W - Lp - 10) * (n > 1 ? i / (n - 1) : 0.5), y = (v) => top + (H - top - B) * (1 - (v - lo) / (hi - lo || 1));
  const st = Math.max(1, Math.ceil((hi - lo) / 6));
  let g = '';
  for (let v = lo; v <= hi; v += st) g += `<line x1="${Lp}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e7ee"/><text x="${Lp - 6}" y="${y(v) + 4}" text-anchor="end">${fmtN(uT.fromSI(v), 0)}</text>`;
  const lab = n <= 40 ? ids.map((id, i) => `<text x="${x(i)}" y="${H - B + 14}" text-anchor="end" transform="rotate(-60 ${x(i)} ${H - B + 14})" font-size="9">${esc(id)}</text>`).join('') : '';
  const lim2 = [[lim.allMax, 'allowable max', '#c0392b'], ...(lim.band ? [[lim.recMax, 'recommended max', '#b7950b']] : [])].map(([v, t, c]) => `<line x1="${Lp}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="${c}" stroke-dasharray="5 3"/><text x="${W - 12}" y="${y(v) - 3}" text-anchor="end" fill="${c}">${t}</text>`).join('');
  const lines = series.map((sr, k) => `<path d="${sr.vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')}" fill="none" stroke="${SER[k % 4]}" stroke-width="1.6"/>`).join('');
  const key = series.length > 1 ? series.map((sr, k) => `<tspan fill="${SER[k % 4]}">■ ${esc(sr.name)}</tspan>`).join('   ') : '';
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;font:11px Barlow,sans-serif">${g}${lim2}${lines}${lab}<text x="${Lp}" y="${top - 2}">Rack inlet (${uT.label})   ${key}</text></svg>`;
}
/* Report figure: server inlet temperatures on the rack fronts of one row (columns = racks, cells = servers) */
function serverMapSvg(rec, row, sys) {
  const uT = UNITS[sys].T, racks = rec.sum.racks.filter((k) => k.row === row).sort((a, b) => a.pos - b.pos);
  const sv = (rec.sum.servers ?? []).filter((x) => racks.some((k) => k.id === x.rack));
  if (!racks.length || !sv.length) return '';
  const lim = limitsOf(rec.inp), lo = Math.min(lim.recMin, ...sv.map((x) => x.tIn)), hi = Math.max(lim.allMax, ...sv.map((x) => x.tIn));
  const zt = Math.max(...sv.map((x) => x.z1)), W = 680, H = 230, Lp = 30, B = 22, cw = (W - Lp - 10) / racks.length;
  const y = (z) => 8 + (H - 8 - B) * (1 - z / zt);
  const cells = sv.map((x) => { const i = racks.findIndex((k) => k.id === x.rack), [R, G, Bc] = colourOf(x.tIn, lo, hi);
    return `<rect x="${(Lp + i * cw + 1).toFixed(1)}" y="${y(x.z1).toFixed(1)}" width="${(cw - 2).toFixed(1)}" height="${Math.max(1, y(x.z0) - y(x.z1) - 0.5).toFixed(1)}" fill="rgb(${R},${G},${Bc})"><title>${esc(x.rack)} server ${x.n}: ${fmtN(uT.fromSI(x.tIn), 1)} ${uT.label}</title></rect>`; }).join('');
  const lab = racks.map((k, i) => `<text x="${(Lp + (i + 0.5) * cw).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9">${esc(k.id)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;font:11px Barlow,sans-serif"><text x="${Lp - 4}" y="${y(zt) + 8}" text-anchor="end">${zt.toFixed(1)} m</text><text x="${Lp - 4}" y="${y(0)}" text-anchor="end">0</text>${cells}${lab}</svg>
<div class="leg"></div><div class="legt"><span>${fmtN(uT.fromSI(lo), 1)} ${uT.label}</span><span>${fmtN(uT.fromSI(hi), 1)} ${uT.label}</span></div>`;
}

async function openReport(list, active, sys, meta, opts = {}) {
  const full = opts.kind !== 'summary', cmpL = (opts.cmp ?? []).map((id) => list.find((x) => x.s.id === id)).filter(Boolean).slice(0, 3);
  const rec = active.rec;
  const date = meta.date || new Date().toISOString().slice(0, 10);
  const wnd = window.open('', '_blank');
  if (!wnd) { alert('Allow pop-ups for this site to open the PDF report.'); return; }
  wnd.document.write('<p style="font:14px system-ui;padding:20px">Preparing the report…</p>');
  let img3d = '';
  try { img3d = isoImage(rec.model, rec, 1.2); } catch { img3d = ''; }
  const tb = (rows, head) => `<table><thead><tr>${head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const uT = UNITS[sys].T, m = rec.model;
  const worst = rec.sum.res.worst && m.racks.find((r) => r.id === rec.sum.res.worst.id);
  const ax = m.input.orientation === 'perpendicular' ? 'x' : 'y';
  const sec = worst ? (worst.box[ax + '0'] + worst.box[ax + '1']) / 2 : (ax === 'x' ? m.Lx : m.Ly) / 2;
  const f = worst?.facing, wb = worst?.box;
  const el = worst ? (f === '-y' ? wb.y0 - 0.3 : f === '+y' ? wb.y1 + 0.3 : f === '-x' ? wb.x0 - 0.3 : wb.x1 + 0.3) : (ax === 'x' ? m.Ly : m.Lx) / 2;
  const R = rec.result, hl = R.history[R.history.length - 1], q = meshStats(m);
  const L = (v, d = 2) => `${fmtN(UNITS[sys].L.fromSI(v), d)} ${UNITS[sys].L.label}`;
  const F = { fT: (c, d = 1) => `${fmtN(uT.fromSI(c), d)} ${uT.label}`, fdT: (k, d = 1) => `${fmtN(UNITS[sys].dT.fromSI(k), d)} ${UNITS[sys].dT.label}`,
    fQ: (v) => `${fmtN(UNITS[sys].Q.fromSI(v), DEC[sys].Q)} ${UNITS[sys].Q.label}`, fV: (v) => `${fmtN(UNITS[sys].V.fromSI(v), sys === 'SI' ? 2 : 0)} ${UNITS[sys].V.label}` };
  const bc = bcRows(m, F);
  const mesh = [['Mesh', `structured, non-uniform: ${m.nx} × ${m.ny} × ${m.nz} = ${m.cells.toLocaleString('en-US')} cells (${rec.mode} grid)`],
    ['Target cell size', `${GRID[m.mode].h} m plan, ${GRID[m.mode].hz} m vertical`],
    ['Cell size, min / max', `${L(q.min)} / ${L(q.max)}`], ['Max aspect ratio', fmtN(q.aspect, 1)],
    ['Resolution', `${Number.isFinite(q.aisle) ? `${q.aisle} cells across the aisle between rows 1 and 2, ` : ''}${q.rackFace} cells up the rack face`]];
  const solver = [['Method', 'Fast Fluid Dynamics (semi-Lagrangian advection, projection), transient to steady state'], ...bc.models,
    ['Time step', `${m.dt} s, up to ${m.maxSteps} steps`], ['Criteria', `over ${WINDOW_TIME} s of air time, assessed separately: thermal (rack and server inlet change < 0.1 K), pressure (rack Δp change < 0.1 Pa + 5 %), momentum (velocity field change < 5 %), conservation (largest local continuity residual < 0.1 % of the supply, mass imbalance < 1 %, energy balance within 2 %)`],
    ['Steps / air time', `${R.steps} / ${R.time.toFixed(0)} s`], rec.example ? ['Results source', `Precomputed worked example: generated ${rec.example.generated} with this solver build (${rec.example.build}) and identical inputs`] : ['Run time in the browser', `${(rec.wall / 1000).toFixed(0)} s`],
    ['Convergence', R.converged ? 'converged (all groups)' : 'NOT converged'],
    ...numericalAssessment(m, R).groups.map((g) => [`Convergence, ${g.label.toLowerCase()}`, g.ok === null ? 'not monitored (earlier solver version)' : `${g.ok ? 'met' : 'NOT met'}: ${g.items.map((x) => `${x.name} ${x.unit ? `${x.value.toFixed(3)} ${x.unit}` : x.value.toExponential(2)} (limit ${x.unit ? `${x.limit.toFixed(2)} ${x.unit}` : x.limit.toExponential(0)})`).join('; ')}`]),
    ['Cells across aisles', `${aisleText(numericalAssessment(m, R))}${numericalAssessment(m, R).resolved ? '' : ' – rack pressure difference is a trend only'}`],
    ...checks(hl).map((c) => [c.name, `${c.ok ? 'PASS' : 'FAIL'}: ${c.text} (limit 2 %)`])];
  const res = (() => {   // residual history as an inline SVG (log scale)
    const W = 640, H = 200, Lp = 44, B = 24, top = 10, h = R.history, maxS = Math.max(200, h.length ? h[h.length - 1].steps : 200);
    const x = (s) => Lp + (W - Lp - 10) * (s / maxS), lg = (v) => Math.log10(Math.max(1e-4, Math.min(100, v))), y = (v) => top + (H - top - B) * (1 - (lg(v) + 4) / 6);
    const path = (fn) => h.map((p, n) => `${n ? 'L' : 'M'}${x(p.steps).toFixed(1)} ${y(fn(p)).toFixed(1)}`).join('');
    const grid = [-4, -2, 0, 2].map((e) => `<line x1="${Lp}" x2="${W - 10}" y1="${y(10 ** e)}" y2="${y(10 ** e)}" stroke="#d6dce4"/><text x="${Lp - 6}" y="${y(10 ** e) + 4}" text-anchor="end">${e === 0 ? '1' : `1e${e}`}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;font:11px Barlow,sans-serif">${grid}<line x1="${Lp}" x2="${W - 10}" y1="${y(0.1)}" y2="${y(0.1)}" stroke="#0f1b2d" stroke-dasharray="3 3"/>
<path d="${path((p) => p.dT)}" fill="none" stroke="#0f1b2d" stroke-width="1.6"/><path d="${path((p) => p.imbalance * 100)}" fill="none" stroke="#687588" stroke-width="1.4" stroke-dasharray="4 2"/>
<path d="${path((p) => Math.abs((Number.isFinite(p.heat) ? p.heat : 1) - 1) * 100)}" fill="none" stroke="#c0392b" stroke-width="1.4" stroke-dasharray="1.5 2"/>
<text x="${Lp}" y="${H - 6}">0</text><text x="${W - 10}" y="${H - 6}" text-anchor="end">${maxS} steps</text>
<text x="${Lp + 8}" y="${top + 12}">— T (inlet change, K)   - - continuity (%)   ··· energy (%)   - - - tolerance 0.1 K</text></svg>`;
  })();
  const fig = (n, t, src) => `<figure><img alt="${esc(t)}" src="${src}"><figcaption>Figure ${n}. ${esc(t)}</figcaption></figure>`;
  const uTl = uT.label, tF = (c) => `${fmtN(uT.fromSI(c), 1)} ${uTl}`;
  const hist = meta.history.length ? meta.history : [{ rev: meta.rev || '–', date, desc: 'Issue', by: meta.by || '' }];
  const coverHtml = `<section class="cover"><div class="sub">Othman Energy Lab · oenergylab.com</div><h1>Data Hall Airflow Simulation</h1><div class="sub" style="font-size:16px">CFD screening report${full ? '' : ' (summary)'}${meta.project ? ` – ${esc(meta.project)}` : ''}</div>
<table class="kv"><tbody>${coverRows(meta).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
<div class="disc"><b>${esc(REPORT_FOOT)}.</b> ${esc(REPORT_NOTE.replace(/^Screening model[^.]*\.\s*/, ''))} ${list.length} scenario(s): ${list.map((x) => esc(x.s.name)).join(', ')}.${list.some((x) => x.rec?.example) ? ' Results marked as the worked example are a precomputed run of the same solver with identical inputs.' : ''}</div>
<div class="rh"><h3>Revision history</h3>${tb(hist.map((h) => [h.rev, h.date, h.desc, h.by]), ['Rev', 'Date', 'Description', 'Prepared by'])}</div></section>`;
  const verdictCls = (v) => (v === 'pass' ? 'pass' : v === 'warning' ? 'warn' : 'fail');
  const tbv = (rows, head) => `<table><thead><tr>${head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x, i) => `<td${i > 0 && typeof x === 'number' ? ' class="v"' : ''}>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  let fn = 0;
  const scenHtml = list.map((x, n) => {
    const r = x.rec, ref = list[0], diff = n > 0 ? inputDiff(r.inp, ref.rec.inp, sys) : [];
    const base = x.s.type === 'mitigation' ? list.find((y) => y.s.id === x.s.baseId) : null;
    let h = `<h2 class="newp">${n + 3}. Scenario S${n + 1}: ${esc(x.s.name)} – ${esc(TYPE_LABEL[x.s.type])}</h2>
<div class="disc ${verdictCls(r.sum.res.verdict)}"><b>Thermal ${VERDICT[r.sum.res.verdict]}</b> · screening ${screening(r).overall.s} (${screeningText(screening(r))}) · max rack inlet ${tF(r.sum.res.maxInlet)} · max server inlet ${tF(kpis(r).maxServer)} · criterion ${esc(limitsOf(r.inp).name)} · ${r.result.converged ? `converged in ${r.result.steps} steps` : 'NOT converged'}</div>
${full && diff.length ? `<h3>Inputs changed vs S1 ${esc(ref.s.name)}</h3>${tb(diff, ['Input', ref.s.name, x.s.name, 'Unit'])}` : ''}
<h3>Results</h3>${tbv(resultTable(r, sys), ['Result', 'Value', 'Unit'])}
${opts.assess ? (() => { const e = opts.assess(r); return `<h3>Engineering assessment (Level 2): ${STATUS_TEXT[e.overall]}</h3>${tb(e.items.map((it) => [it.label, STATUS_TEXT[it.status], it.finding + (it.location ? ` · ${it.location}` : ''), it.action ?? '']), ['Item', 'Status', 'Finding', 'Recommended investigation'])}<p class="sub"><b>Limitations for this decision:</b> ${limitations(e, belowRecommendation(2, r.mode)).join(' ')}</p><p class="sub">Margins (preliminary screening policies, not numerical uncertainty): thermal ${opts.margins.thermal} K, airflow ${Math.round(opts.margins.airflow * 100)} %, capacity ${Math.round(opts.margins.capacity * 100)} %, recirculation ${Math.round(opts.margins.recirc * 100)} %, bypass ${Math.round(opts.margins.bypass * 100)} %.</p>`; })() : ''}
${fig(++fn, `${x.s.name}: temperature, plan at 1.2 m`, mapImage(r, 'plan', 1.2, sys, 1))}
${full && r.sum.worstRow?.length ? `<h3>Rack inlets, hottest row (row ${r.sum.worstRow[0].row + 1})</h3>${inletChartSvg([{ name: x.s.name, vals: r.sum.worstRow.map((k) => k.tIn) }], r.sum.worstRow.map((k) => k.id), limitsOf(r.inp), sys)}${(() => { const sm = serverMapSvg(r, r.sum.worstRow[0].row, sys); return sm ? `<figure>${sm}<figcaption>Figure ${++fn}. ${esc(x.s.name)}: server inlet temperatures on the rack fronts, row ${r.sum.worstRow[0].row + 1}</figcaption></figure>` : ''; })()}` : ''}
<h3>Hottest servers</h3>${tbv(hottestServers(r, sys, full ? 10 : 5), ['No.', 'Rack', 'Server', 'Height', `Inlet (${uTl})`, 'Load (kW)'])}`;
    if (!full) { if (x.s.worst) h += `<p>Worst case: ${esc(x.s.worst.reduce((a, w) => (w.tMax > a.tMax ? w : a)).name)} off, max server inlet ${tF(Math.max(...x.s.worst.map((w) => w.tMax)))}.</p>`; if (x.s.search) h += `<p>Maximum density ${esc(x.s.search.rack)}: ${x.s.search.kW == null ? 'fails even at low load' : `${fmtN(x.s.search.kW, 1)} kW`}.</p>`; return h; }
    if (x.s.worst) h += `<h3>Worst case: unit failure</h3>${tbv(x.s.worst.map((w) => [w.name, +uT.fromSI(w.tMax).toFixed(1)]), ['Unit off', `Max server inlet (${uTl})`])}<p>The worst case is kept: ${esc(x.s.worst.reduce((a, w) => (w.tMax > a.tMax ? w : a)).name)} off.</p>`;
    if (x.s.search) { const q = x.s.search; h += `<h3>Maximum rack density search: ${esc(q.rack)}</h3><p><b>${q.kW == null ? 'Fails even at low load.' : q.status === 'cap' ? `Passes up to the ${q.kW} kW cap.` : `Maximum ${fmtN(q.kW, 1)} kW`}</b> (${q.runs} runs; hottest server inlet ≤ ${tF(q.limit)}).</p>${tbv(q.history.map((s2, i) => [i + 1, +s2.kW.toFixed(1), +uT.fromSI(s2.tMax).toFixed(1), s2.pass ? 'PASS' : 'FAIL']), ['Run', 'Rack load (kW)', `Max server inlet (${uTl})`, 'Status'])}`; }
    if (base?.rec) {
      const two = [base, x], rows = kpiRows(two, sys).slice(2).map((rw) => [...rw, typeof rw[1] === 'number' ? +(rw[2] - rw[1]).toFixed(2) : '']);
      h += `<h3>Changes vs base ${esc(base.s.name)}</h3>${tbv(rows, ['Parameter', base.s.name, x.s.name, 'Change'])}${fig(++fn, `ΔT = ${x.s.name} − ${base.s.name}, plan at 1.2 m (blue cooler, red warmer, ±4 K)`, mapImage(r, 'plan', 1.2, sys, 0, null, { kind: 'dT', at: (a, b2, c) => sampleT(r.field, a, b2, c) - sampleT(base.rec.field, a, b2, c), lo: -4, hi: 4, bands: 16 }))}`;
    }
    return h;
  }).join('');
  let sn = list.length + 3;
  const cmpHtml = cmpL.length > 1 ? (() => { const ref = cmpL[0], ids = ref.rec.sum.racks.map((k) => k.id);
    const same = cmpL.every((y) => y.rec.sum.racks.length === ids.length);
    return `<h2 class="newp">${sn++}. Scenario comparison</h2>${tbv(kpiRows(cmpL, sys), ['Parameter', ...cmpL.map((y) => y.s.name)])}
${same ? `<h3>Rack inlet temperature, all racks</h3>${inletChartSvg(cmpL.map((y) => ({ name: y.s.name, vals: y.rec.sum.racks.map((k) => k.tIn) })), ids, limitsOf(ref.rec.inp), sys)}` : ''}
${cmpL.slice(1).map((y) => fig(++fn, `ΔT = ${y.s.name} − ${ref.s.name}, plan at 1.2 m (blue cooler, red warmer, ±4 K)`, mapImage(y.rec, 'plan', 1.2, sys, 0, null, { kind: 'dT', at: (a, b2, c) => sampleT(y.rec.field, a, b2, c) - sampleT(ref.rec.field, a, b2, c), lo: -4, hi: 4, bands: 16 }))).join('')}`; })() : '';
  const contHtml = opts.compare ? `<h2>${sn++}. Containment comparison</h2><p class="sub">${esc(opts.compare.mode)} grid; same hall, loads and airflow.</p>${tbv(opts.compare.rows.map(({ cont, rec: c }) => [CONT_SHORT[cont], tF(c.sum.res.maxInlet), `${fmtN(Math.max(0, c.sum.res.rciHi), 0)} %`, `${fmtN(c.sum.res.rti, 0)} %`, `${fmtN(c.sum.res.recircAvg * 100, 0)} %`, VERDICT[c.sum.res.verdict], c.result.converged ? 'yes' : 'no']), ['Containment', 'Max inlet', 'RCI HI', 'RTI', 'Recirculation', 'Verdict', 'Converged'])}` : '';
  const findings = list.map((x, n) => { const r = x.rec, k = kpis(r), lim = limitsOf(r.inp), low = r.sum.lowDP?.length ?? 0;
    return `<li><b>S${n + 1} ${esc(x.s.name)}: thermal ${VERDICT[r.sum.res.verdict]} · screening ${screening(r).overall.s}${opts.assess ? ` · engineering assessment ${STATUS_TEXT[opts.assess(r).overall]}` : ''}</b> · max server inlet ${tF(k.maxServer)} (limit ${tF(lim.recMax)} recommended, ${tF(lim.allMax)} allowable) · hottest rack ${esc(r.sum.res.worst?.id ?? '–')} · RCI HI ${fmtN(Math.max(0, k.rciHi), 0)} % · airflow ratio ${fmtN(k.ar, 2)}${low ? ` · ${low} rack${low > 1 ? 's' : ''} with the hot side above the cold side` : ''}${r.result.converged ? '' : ` · <b>not converged</b>${numericalAssessment(r.model, r.result).failed.length ? ` (${numericalAssessment(r.model, r.result).failed.join(', ').toLowerCase()})` : ''}`}${r.inp.containment !== 'none' && !numericalAssessment(r.model, r.result).pressureOk ? ` · rack pressure: trend only (${numericalAssessment(r.model, r.result).resolved ? 'not converged' : 'aisle under-resolved'})` : ''}${dutyObservation(r.model) ? `<br>Engineering observation: ${esc(obsTexts(r, sys)[0])}` : ''}</li>`; }).join('');
  const findHtml = `<div class="disc find"><h3>Summary of findings</h3><ul>${findings}</ul></div>`;
  const bodyHtml0 = `<h2>1. Design basis and assumptions</h2>${tb(basisRows(rec, sys), ['Item', 'Basis'])}<p class="sub">Detailed model assumptions in Appendix B; every input of each scenario in its section and in Appendix A.</p>
<h2>2. Scenarios</h2>${list.length > 1 ? tbv(kpiRows(list, sys), ['Parameter', ...list.map((x, n) => `S${n + 1} ${x.s.name}`)]) : `<p>One scenario: ${esc(list[0].s.name)}.</p>`}
${obsTexts(rec, sys).length ? `<h3>Engineering observations and recommended actions (${esc(active.s.name)})</h3><ol>${obsTexts(rec, sys).map((h) => `<li>${esc(h)}</li>`).join('')}</ol>` : ''}
${scenHtml}${full ? cmpHtml + contHtml : ''}`;
  const toc = full ? `<h3>Contents</h3><ol class="toc" style="list-style:none">${[...bodyHtml0.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((mm) => `<li>${mm[1]}</li>`).join('')}<li>Appendix A. CFD case details</li><li>Appendix B. Model assumptions</li></ol>` : '';
  const bodyHtml = findHtml + toc + bodyHtml0;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(meta.docNo || 'airflow-simulation-report')}${meta.rev ? ` rev ${esc(meta.rev)}` : ''} ${date}</title><style>
body{font:13px/1.45 Barlow,system-ui,sans-serif;color:#0f1b2d;margin:0;background:#f3f5f8}.bar{position:sticky;top:0;background:#0f1b2d;color:#fff;padding:8px 16px;display:flex;gap:12px;align-items:center}
.bar button{font:inherit;font-weight:700;padding:6px 14px;border:0;background:#0b5cad;color:#fff;cursor:pointer}.doc{max-width:900px;margin:0 auto;background:#fff;padding:28px 34px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px;border-bottom:1.5px solid #0f1b2d;padding-bottom:3px;text-transform:uppercase;letter-spacing:.04em}h3{font-size:13px;margin:14px 0 4px}
table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #bfbfbf;padding:3px 7px;text-align:left;vertical-align:top}thead th{background:#f2f2f2}
td.mono,.mono td:nth-child(2){font-family:Consolas,monospace;font-size:12px}img{width:100%;border:1px solid #d6dce4}figure{margin:8px 0 12px;break-inside:avoid}figcaption{font-size:11.5px;color:#3b4a5e;margin-top:3px}
.disc{border:1px solid #0f1b2d;padding:6px 10px;margin:10px 0}.sub{color:#3b4a5e}.leg{height:10px;background:${CSS_GRADIENT};margin:4px 0 2px;border:1px solid #444}.legt{display:flex;justify-content:space-between;color:#3b4a5e;font-size:11px}
.find ul{margin:4px 0 2px;padding-left:18px}.find li{margin:2px 0}.find h3{margin:2px 0 4px}.toc{columns:2;font-size:12.5px;margin:6px 0 0;padding-left:18px}
.cover{min-height:900px;display:flex;flex-direction:column}.cover h1{font-size:28px;margin:80px 0 6px}.cover .kv{width:60%;margin:30px 0}.cover .kv td:first-child{width:38%;background:#f2f2f2;font-weight:600}.cover .rh{margin-top:auto}
.foot{display:none}.pg{width:100%;border:0;margin:0}.pg>tbody>tr>td,.pg>tfoot>tr>td{border:0;padding:0}
td.v{text-align:right;font-variant-numeric:tabular-nums}.pass{background:#c6efce}.warn{background:#ffeb9c}.fail{background:#ffc7ce}
@page{size:A4;margin:14mm 14mm 12mm}
@media print{.bar{display:none}body{background:#fff}.doc{padding:0;max-width:none}h2{break-after:avoid}.cover{min-height:250mm;break-after:page}.newp{break-before:page}
.foot{display:flex;justify-content:space-between;position:fixed;bottom:0;left:0;right:0;font-size:9.5px;color:#3b4a5e;border-top:1px solid #0f1b2d;padding-top:2px;background:#fff}.spacer{height:9mm}}</style></head><body>
<div class="bar"><button onclick="print()">Save as PDF / Print</button><span>In the print dialog choose “Save as PDF”.</span></div><div class="doc">
${coverHtml}
<table class="pg"><tbody><tr><td>
${bodyHtml}
${full ? `<h2 class="newp">Appendix A. CFD case details – ${esc(active.s.name)}</h2>
<h3>A.1 Geometry and inputs</h3>${tb(inputTable(rec.inp, sys), ['Input', 'Value', 'Unit'])}
${img3d ? fig('A1', 'Model geometry: fan wall units, racks coloured by inlet temperature, containment and the temperature slice at 1.2 m', img3d) : ''}
<h3>A.2 Mesh</h3>${tb(mesh, ['Item', 'Value'])}
<h3>A.3 Boundary conditions</h3>${tb(bc.rows, ['Patch', 'Type', 'Value'])}
<h3>A.4 Solver and convergence</h3>${tb(solver, ['Item', 'Value'])}<h3>Residuals</h3>${res}
<h3>A.5 Field results</h3>
${fig('A2', 'Velocity magnitude, plan at 1.2 m (blue low, red high; 1st–99th percentile range)', mapImage(rec, 'plan', 1.2, sys, 0, 'U'))}
${fig('A3', 'Static pressure, plan at 1.2 m (relative to the room mean; blue low, red high)', mapImage(rec, 'plan', 1.2, sys, 0, 'p'))}
${fig('A4', 'Temperature, section across the rows through the hottest rack', mapImage(rec, 'section', sec, sys, 0.5))}
${fig('A5', 'Temperature, elevation along the hottest row', mapImage(rec, 'elevation', el, sys, 0.5))}
<h3>A.6 Rack inlets and cold-to-hot pressure</h3>${tb(rec.sum.racks.map((r, n) => [r.id, r.row + 1, r.pos + 1, `${uT.fromSI(r.tIn).toFixed(1)} ${uT.label}`, fPa(sys, rec.sum.dP[n])]), ['Rack', 'Row', 'Position', 'Inlet', 'Cold-to-hot pressure'])}${pressureBands(rec).length ? `<h3>A.7 Rack static pressures by height</h3><p>${esc(PRESSURE_REF)}. First cell in front of and behind each rack, averaged over the bottom, middle and top third of the rack face; racks with the lowest cold-to-hot difference first.</p>${tb(pressureBands(rec).flatMap((r) => r.bands.map((b, k) => [r.rack, bandLabel(b, k), fPa(sys, b.cold), fPa(sys, b.hot), fPa(sys, b.dp)])), ['Rack', 'Height', 'Cold side', 'Hot side', 'Cold − hot'])}` : ''}
<h2>Appendix B. Model assumptions – ${esc(active.s.name)}</h2><ul>${m.assumptions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
<p class="sub">Solver based on the open-source Fast Fluid Dynamics program (Purdue University / University of Miami), distributed with the LBNL Modelica Buildings Library.</p>` : `<p class="sub">Summary report. The full report adds input changes, rack and server charts, scenario and containment comparison, mesh, boundary conditions, solver convergence, field plots and model assumptions.</p>`}
</td></tr></tbody><tfoot><tr><td><div class="spacer"></div></td></tr></tfoot></table>
<div class="foot"><span><b>${esc(REPORT_FOOT)}</b></span><span>${esc([meta.project, meta.docNo, meta.rev ? `rev ${meta.rev}` : '', date].filter(Boolean).join(' · '))}</span><span>oenergylab.com</span></div>
</div><script>addEventListener('load',()=>setTimeout(()=>print(),400));<\/script></body></html>`;
  wnd.document.open(); wnd.document.write(html); wnd.document.close();
}
