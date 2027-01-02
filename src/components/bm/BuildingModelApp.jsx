// Building Model & Area Schedule Generator: upload → a complete engineering model at once. Everything the drawings state
// is extracted; everything they do not state gets a preliminary engineering assumption (space categories from room
// names, category / floor / project heights, boundary conditions), marked Assumed so the engineer can review it later.
// Nothing blocks the workspace: the assumptions register lists every assumed, missing or conflicting item for
// individual or bulk confirmation. Each edit recalculates the model without re-reading the drawings.
// All drawing processing runs in a browser worker (src/lib/bm/worker.ts); nothing is uploaded. The optional AI step
// (api/bm-v1/ai) receives room numbers, names, categories, areas, heights, label texts (recognition) and the user's message,
// after explicit consent, only when the server enables it; AI proposals change nothing until the engineer approves them, except the background check's confident names and categories (one undoable step).
import { useMemo, useEffect, useRef, useState, lazy, Suspense } from 'react';
import CoolingWorkflow from './CoolingWorkflow.jsx';
import ProductHeader, { Icon } from './ProductHeader.jsx';
import AssistantPanel, { PanelRail } from './AssistantPanel.jsx';
import { Drop, Ico, StatusBar } from './WorkspaceUi.jsx';
import { affectedRooms, describeGeometry, describeValues, geometryApplied, nearestRoom, sameArea, valuesApplied } from '../../lib/bm/corrections';
import { emptyAnswers } from '../../lib/bm/build';
import { DEFAULT_SETTINGS } from '../../lib/bm/types';
import { INV_HEADINGS, mergeInventory } from '../../lib/bm/inventory';
import { parseStated, applyStated, statedList } from '../../lib/bm/stated';
import { buildingSummary, isOutsideWall, wallFacing, requirements, outstanding, register } from '../../lib/bm/schedule';
import { exportGbxml, verifyRoundTrip } from '../../lib/bm/gbxml';
import { checkGbxml } from '../../lib/bm/gbxml-check';
import { Tip, plural, num, until, LookV2, COND_OPTS } from './bm-ui.jsx';
import {changes} from '../../lib/bm/revision';
import Revision from './Revision.jsx';
import Calibration from "./Calibration.jsx";
import { checkBatch, IMPORT_HINT } from '../../lib/bm/limits';
import { serializeProject, parseProject, PROJECT_EXT } from '../../lib/bm/projectfile';
import { BuildingPanel, FloorPanel, SpacePanel } from './BuildingSheets.jsx';
import {ModelNavigation,Viewer,VIEWER_RESIZE} from './ModelNavigation.jsx';
import AccountPanel, { SignInBox, remember } from '../account/AccountPanel.jsx';
import '../account/account.css';
import * as cloudApi from '../../lib/bm/cloud';
import PlanView from './PlanView.jsx';
import { useAccount, SignIn, CloudProjects, Proposals } from './Cloud.jsx';
import { buildRequest, payloadSummary, viewOf, applyApproved, revisionOf } from '../../lib/bm/ai/client';
import { planDecisions, applyPlan, extentBlocked } from '../../lib/bm/ai/review';
import { geometryIssues } from '../../lib/bm/ai/geometry/issues';
import { runVerification, runExtracts, storageCache, reportLine } from '../../lib/bm/ai/verify/orchestrate';
import { extractSvg } from '../../lib/bm/ai/verify/evidence';
import { geometryChecks } from '../../lib/bm/ai/verify/checks';
import { thermalFindings, THERMAL_TITLE } from '../../lib/bm/thermal/verify';
import { runInvestigation } from '../../lib/bm/ai/investigator/run';
import { detailRegions } from '../../lib/bm/interpret/raw';
import { reconciliationText } from '../../lib/bm/interpret/reconcile';
import { DEFAULT_CAPS } from '../../lib/bm/ai/controller';
import { aiIndicator, classifyAiFailure, needsVisual, investigationPlan, WorkflowTrace, exhaustedText, unavailableText, stopText } from '../../lib/bm/ai/workflow';
// room detection engine: v1 (default) or the redesigned topology engine v2, chosen for review with ?engine=v2
// what the AI interpretation changed in the geometry, measured against the same drawings read without it
function influenceText(c0, c1) {
  const lines = []; let flips = 0, added = 0, challenged = 0, supported = 0, rejected = 0, roles = 0;
  for (const a of c1.arch || []) { if (!a.evidence) continue;
    const b = (c0.arch || []).find((x) => x.floorKey === a.floorKey && x.file === a.file);
    const before = new Map((b?.solution?.decisions || []).map((d) => [d.sep, d.active]));
    for (const d of a.solution?.decisions || []) if (before.has(d.sep) && before.get(d.sep) !== d.active) flips++;
    const e = a.evidence.visualEffect; if (e) { added += e.added.length; challenged += e.challenged.length; supported += e.supported.length; rejected += e.rejected.length; }
    roles += a.evidence.conventions.ai?.applied.length || 0; }
  const area = (r) => Math.abs(r.ring.reduce((s, p, i, R) => s + p[0] * R[(i + 1) % R.length][1] - R[(i + 1) % R.length][0] * p[1], 0) / 2);
  const key = (r) => r.floorKey + '|' + (r.number || r.name || '');
  const m0 = new Map(c0.rooms.map((r) => [key(r), area(r)])); let changed = 0; for (const r of c1.rooms) { const a0 = m0.get(key(r)); if (a0 !== undefined && Math.abs(area(r) - a0) > 0.01 * Math.max(1, a0)) changed++; }
  // rooms that only one reading has (merged, split, renamed or removed by the interpretation), by name
  const k1 = new Set(c1.rooms.map(key)), only0 = c0.rooms.filter((r) => !k1.has(key(r))), only1 = c1.rooms.filter((r) => !m0.has(key(r)));
  const names = (l) => l.slice(0, 6).map((r) => r.number || r.name || 'unnamed').join(', ') + (l.length > 6 ? ` and ${l.length - 6} more` : '');
  lines.push(`AI interpretation effect on the geometry (against the same drawings read without it): rooms ${c0.rooms.length} → ${c1.rooms.length}, ${changed} rooms changed area${only0.length ? `, no longer separate: ${names(only0)}` : ''}${only1.length ? `, new: ${names(only1)}` : ''}, ${flips} boundary decisions changed`);
  lines.push(`layer roles from the AI ${roles}; sheet reading: ${supported} walls confirmed, ${added} candidates added from drawn lines, ${challenged} challenged, ${rejected} seen but not drawn`);
  const links = c1.documents?.links || []; if (links.length) lines.push(`documents linked: ${links.filter((l) => l.status === 'matched').length} matched, ${links.filter((l) => l.status === 'conflict').length} conflicts, ${links.filter((l) => l.status === 'unresolved').length} unresolved`);
  return lines.join('; ') + '.';
}
const ENGINE = typeof location !== 'undefined' && /^(v1|v2)$/.test(new URLSearchParams(location.search).get('engine') || '') ? new URLSearchParams(location.search).get('engine') : 'v1';
import { outcomesFromAnswers, outcomeStore, fit } from '../../lib/bm/ai/calibrate';
const loadModelView = () => import('./ModelView.jsx');
const ModelView = lazy(loadModelView);

const ACCEPT = '.pdf,.dxf,.dwg,.ifc,.xml,.gbxml,.oelbm';
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '–');
const fq = (x, d = 2) => (x.v === null ? 'missing' : x.v.toFixed(d));   // text form of a quantity for messages

// a drawing extract (SVG of the linework around a room, built on this device) as a PNG for the verification agent
async function svgToPng(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}
const AI_TIP = 'With your consent for the project, AI works automatically after Generate model: it reads the drawing conventions (layer names, block names, sample texts, tables), looks at a rendered image of a plan only where the structured reading is not enough, checks uncertain room names and categories from room facts, decides among the geometric alternatives code generated, looks at a picture of the drawing around rooms it cannot decide otherwise, and investigates remaining discrepancies. The drawing file itself is never sent, and nothing leaves your device before you allow it. Reliable names and categories are applied as one step you can undo; geometry changes wait for you unless they are the only alternative that resolves an issue. Reading, schedules, checks, edits and exports never depend on AI.';
const UNIT_OPTS = [[0.001, 'Millimetres'], [0.01, 'Centimetres'], [1, 'Metres'], [0.0254, 'Inches'], [0.3048, 'Feet']];

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function useWorker() {
  const ref = useRef(null), pending = useRef(new Map()), seq = useRef(0);
  const start = () => {
    const w = new Worker(new URL('../../lib/bm/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const p = pending.current.get(e.data.id); if (!p) return;
      if (e.data.progress) { p.onProgress?.(e.data.progress); return; }
      pending.current.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error));
    };
    w.onerror = (e) => { for (const [, p] of pending.current) p.rej(new Error(e.message || 'Worker error')); pending.current.clear(); };
    ref.current = w;
  };
  useEffect(() => { start(); return () => ref.current?.terminate(); }, []);
  const call = (msg, transfer, onProgress) => new Promise((res, rej) => { const id = ++seq.current; pending.current.set(id, { res, rej, onProgress }); ref.current.postMessage({ ...msg, id }, transfer || []); });
  // stop before the next drawing (drawings already read are kept)
  call.signal = (type,value) => { for (const id of pending.current.keys()) ref.current.postMessage({id,type,value}); };
  call.cancel = () => { for (const id of pending.current.keys()) ref.current.postMessage({ type: 'cancel', target: id }); };
  // stop now: the worker is replaced; the current import is abandoned
  call.stopNow = () => { ref.current?.terminate(); for (const [, p] of pending.current) p.rej(new Error('Reading stopped. Nothing from this import was kept; add the drawings again, a few at a time if one is very large.')); pending.current.clear(); start(); };
  return call;
}

// The V2 page is the cooling load calculator: application header and calculation steps above the building model. The engine
// is chosen in the address, which is known only in the browser, so the frame appears after hydration. V1 is unchanged.
export default function BuildingModelApp() {
  const [v2, setV2] = useState(false);
  useEffect(() => { setV2(ENGINE === 'v2'); }, []);
  return <>{v2 && <CoolingWorkflow />}<BuildingModelContent v2={v2} /></>;
}

function BuildingModelContent({ v2 }) {
  const call = useWorker();
  const [phase, setPhase] = useState('upload');      // upload | reading | workspace
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [stopping, setStopping] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [raw, setRaw] = useState(null);
  const [answers, setAnswers] = useState(emptyAnswers());
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [project, setProject] = useState(null);
  const [questions, setQuestions] = useState([]);
  // AI consent is per project (null: not asked yet, true: allowed, false: declined or withdrawn), asked once when a new
  // project is generated and kept in its project file; it covers drawing information and rendered sheet images.
  // down / out: the service was unavailable, or the user's credits ran out, during this session's AI work
  const [ai, setAi] = useState({ enabled: null, consent: null, down: false, out: false });
  const [scales, setScales] = useState({});
  const [mode, setMode] = useState('advanced');          // upload page choice: 'advanced' (AI) or 'standard' (no AI)
  const setConsent = (v) => setAi((a) => ({ ...a, consent: v }));
  // the state last confirmed in the cloud; "Saved" is shown only while the open project is exactly that state
  const [savedAs, setSavedAs] = useState(null); const snap = useRef(null);
  const wf = useRef(null);   // the trace of the current generation's automatic AI workflow
  const [analysing, setAnalysing] = useState(false);
  const [nav, setNav] = useState(null);              // navigation request from the assistant panel (e.g. open the register)
  const [sheet,setSheet]=useState(null), [paused,setPaused]=useState(false);
  const [pref,setPref]=useState('');
  const bufs = useRef([]);
  const lastAi = useRef(null);   // the AI interpretation of the drawings now open (reused when they are read again), with the engineer's reconciliation decisions
  const baselineRef = useRef(null);   // the drawing-only reading of the drawings now open (the reconciliation's baseline)
  const user = useAccount();
  const [cloudRow, setCloudRow] = useState(null);     // the cloud project this model was opened from or saved to
  const say = (m) => setMsgs((l) => [...l, { id: Math.random().toString(36).slice(2), ...m }]);

  // AI status and this user's own allowance (read only; refreshed on sign-in and after each AI request)
  const loadAi = () => fetch('/api/bm-v1/ai/', { cache: 'no-store', headers: user?.token ? { authorization: 'Bearer ' + user.token } : {} }).then((r) => (r.ok ? r.json() : { enabled: false })).then((d) => setAi((a) => ({ ...a, enabled: !!d.enabled, allow: d.quick ? d : null }))).catch(() => setAi((a) => ({ ...a, enabled: false, allow: null })));
  useEffect(() => { loadAi(); }, [user?.token]);

  async function importFiles(list, sc = scales, x = {}) {
    // checked before anything is read; the File objects are kept (read again from disk when units change), not copies
    checkBatch(list);
    setPaused(false);
    // the File handles go to the worker (no bytes copied); it reads one drawing at a time
    bufs.current = list;
    const r = await call({ type: 'import', files: list.map((f) => ({ name: f.name, file: f })), scales: sc, engine: ENGINE, pref: Number(pref)>0?[Number(pref)*.0008,Number(pref)*.0012]:settings.wallPref, ...x }, [], (p) => p.sheet ? setSheet(p.sheet) : setBusy(`Reading drawing ${p.index + 1} of ${p.total}: ${p.file} (${(p.bytes / 1e6).toFixed(p.bytes < 1e7 ? 1 : 0)} MB)…`));
    return r.coordinated;
  }
  // the AI-assisted reading of the same drawings, reconciled in the worker with the drawing-only baseline (region by
  // region against the drawing evidence; interpret/reconcile.ts): returns the authoritative reading and the report
  // the reconciliation in the chat: a summary, and each region left for the engineer with both readings to choose from
  function reconcileSay(rep) {
    const esc = rep.regions.filter((g) => g.verdict === 'escalated' && (g.decidedBy !== 'engineer' || !g.satisfied));
    const label = (g) => (g.rooms.baseline.length || g.rooms.ai.length ? `${g.rooms.baseline.join(', ') || 'no room'} (drawing) / ${g.rooms.ai.join(', ') || 'no room'} (AI-assisted)` : `${g.openings.changed.length} opening(s) near ${g.box.slice(0, 2).join(', ')}`) + ` · model shows: ${(g.satisfied ? g.take : g.take === 'ai' ? 'baseline' : 'ai') === 'ai' ? 'AI-assisted' : 'drawing-only'}${g.satisfied ? '' : ' (the decided reading could not be applied here)'}`;
    say({ hidden: !esc.length, role: 'checker', text: reconciliationText(rep) + (rep.validation.length ? ' ' + rep.validation.join('; ') + '.' : '') + (rep.preserved ? '' : ' Some geometry outside the compared regions changed in the rebuild: check the model.'), ...(esc.length ? { reconcile: esc.map((g) => ({ id: g.id, label: label(g), reason: g.reason, box: g.box, floorKey: g.floorKey })) } : {}) });
  }
  // the engineer's choice for an escalated region: the reconciliation runs again with it (the same rebuild, one model)
  async function decideRegion(m, k, side) {
    const g = m.reconcile[k]; if (!lastAi.current || !baselineRef.current || !bufs.current.length) { say({ role: 'checker', text: 'The drawings are not open any more; read them again to decide this region.', error: true }); return; }
    setBusy('Applying your decision…');
    try {
      const decisions = { ...(lastAi.current.decisions || {}), [g.id]: side };
      const { ai: a0, aiSchedule, aiOpenings, aiLevels } = lastAi.current;
      const rr = await interpretFiles(bufs.current, scales, { ai: a0, aiSchedule, aiOpenings, aiLevels }, baselineRef.current, decisions, raw);
      // a safeguard failed (the decision could not be applied consistently): the model stays as it was
      if (rr.report.status === 'held') { say({ role: 'checker', text: `Your decision was not applied: ${rr.report.held.join('; ')}. The model is unchanged.`, error: true }); setBusy(''); return; }
      const c = { ...rr.coordinated, uid: raw?.uid, interpretation: raw?.interpretation };
      const r = await rebuild(c, answers);
      lastAi.current = { ...lastAi.current, decisions }; setRaw(c);
      setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, decided: { ...(x.decided || {}), [k]: side } } : x)));
      say({ role: 'checker', text: `Your decision: the ${side === 'ai' ? 'AI-assisted' : 'drawing-only'} reading for ${g.label.split(' · ')[0]}. ${reconciliationText(rr.report)} ${readyText(r.project)}` });
    } catch (e) { say({ role: 'checker', text: (e && e.message) || 'The decision could not be applied. The model is unchanged.', error: true }); }
    setBusy('');
  }
  async function interpretFiles(list, sc, extra, baseline, decisions, lastValid) {
    return call({ type: 'interpret', files: list.map((f) => ({ name: f.name, file: f })), scales: sc, engine: ENGINE, pref: Number(pref)>0?[Number(pref)*.0008,Number(pref)*.0012]:settings.wallPref, ...extra, baseline, decisions, ...(lastValid ? { lastValid } : {}) }, [], () => {});
  }
  // AI interpretation before geometry reconstruction (topology engine only; signed in, AI allowed): the drawing's
  // conventions (layer names, blocks, representative texts), the rendered sheets (with the project's AI consent, only where
  // the structured reading is not enough) and any tables are read by the AI; its readings come back validated and enter the evidence
  // model of the next read, where they weigh the candidates the deterministic engine built. Without AI, or if a reading
  // fails, the drawing is read without it.
  // escalation: the structured reading (layer names, block names, sample texts, tables) goes first for every drawing;
  // the rendered sheet is sent only for drawings the deterministic reading does not explain (needsVisual), and
  // close-ups only where the whole sheet was not enough. A refusal for used-up credits or an unavailable service stops
  // the remaining AI calls of this run; the drawing is read without them.
  async function interpretAi(c, trace) {
    const prep = c.prep || []; if (!prep.length) return null;
    const projectId = String(c.uid || 'local').replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local', stamp = Date.now().toString(36);
    const ai = {}, schedule = [], openings = [], levels = []; let usd = 0, ok = 0, failed = 0, crops = 0, sent = 0;
    const one = async (j, i) => {
      if (trace?.stop) return false;
      try {
        // the ledger keeps at most two open AI calls per user: a call refused as busy (nothing reserved) is sent again
        let res, d;
        for (let t = 0; t < 4; t++) {
          res = await fetch('/api/bm-v1/ai/', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + user.token }, body: JSON.stringify({ consent: true, role: 'interpreter', task: j.task, project: projectId, requestId: `ip${stamp}x${i}`, payload: j.payload, ...(j.image ? { image: j.image } : {}) }) });
          d = await res.json().catch(() => ({}));
          if (!(res.status === 429 && d.code === 'busy')) break;
          await new Promise((ok) => setTimeout(ok, 1500 * (t + 1)));
        }
        sent++;
        if (!res.ok || !d.ok) { failed++; aiFailed(res.status, d.code, trace); return false; }
        usd += Number(d.usd) || 0; ok++;
        const f = (ai[j.p.file] ||= {});
        if (j.task === 'conventions') f.conventions = d.result;
        else if (j.task === 'visual') { if (j.crop) (f.crops ||= []).push(d.result); else f.visual = d.result; }
        else { schedule.push(...(d.result.rooms || [])); openings.push(...(d.result.openings || [])); levels.push(...(d.result.levels || []).map((l) => ({ ...l, ref: `ai-schedule:ip${stamp}x${i}` }))); }
        return true;
      } catch { failed++; sent++; aiFailed(0, undefined, trace); return false; }
    };
    const pool = async (list, base) => { let k = 0; await Promise.all(Array.from({ length: Math.min(2, list.length) }, async () => { while (k < list.length) { const i = k++; await one(list[i], base + i); } })); };
    // 1. structured reading
    const jobs = [];
    for (const p of prep) {
      jobs.push({ p, task: 'conventions', payload: { layers: p.summary.layers, blocks: p.summary.blocks, texts: p.summary.texts } });
      if (p.tables?.length >= 3) jobs.push({ p, task: 'schedule', payload: { rows: p.tables.slice(0, 300) } });
    }
    say({ hidden: true, role: 'checker', text: `Sent to the AI for interpretation: ${plural(prep.length, 'drawing')} (layer names, block names and sample texts${jobs.some((j) => j.task === 'schedule') ? ', tables' : ''}). Geometry stays on this device.` });
    await pool(jobs, 0);
    const s0 = { ok, usd, sent };
    trace?.set('interpret', ok ? 'ran' : trace.stop ? 'skipped' : 'failed', ok ? `${ok} of ${jobs.length} structured readings used as evidence${failed ? `, ${failed} failed` : ''}` : trace.stop ? stopWhy(trace) : 'every structured reading failed', sent, usd);
    // 2. visual reading, only where needed
    const vis = [], why = [];
    for (const p of prep) {
      if (trace?.stop) break;
      const v = needsVisual(p, (c.arch || []).find((a) => a.floorKey === p.floorKey), c.rooms || [], !!ai[p.file]?.conventions);
      why.push(`${p.file}: ${v.why}`);
      if (!v.need) continue;
      const T = p.image.transform;
      vis.push({ p, task: 'visual', image: { mediaType: p.image.mediaType, data: p.image.data }, payload: { transform: T, labels: p.labels.slice(0, 300).map((l) => ({ text: l.text.trim().split(/\r?\n/)[0].slice(0, 60), at: [Math.round((l.at[0] - T.x0) * T.s), Math.round((T.y1 - l.at[1]) * T.s)] })) } });
    }
    if (vis.length) { say({ hidden: true, role: 'checker', text: `Sent to the AI: ${plural(vis.length, 'rendered sheet image')} where the structured reading was not enough (${why.filter((w, k) => vis.some((j) => w.startsWith(j.p.file + ':'))).join('; ')}).` }); await pool(vis, jobs.length); }
    // targeted close-ups, only where the whole sheet was not enough: regions the AI asked for, and, when the sheet draws
    // the thinnest wall under 2.5 px, the solver's closest decisions and rooms holding several identities (at most 3 per
    // drawing, 6 in all)
    const cropJobs = [];
    for (const p of prep) {
      const v = ai[p.file]?.visual; if (!v || !p.image || trace?.stop) continue;
      const arch = (c.arch || []).find((a) => a.floorKey === p.floorKey && a.evidence);
      const regions = detailRegions({ transform: p.image.transform, requested: v.detail, evidence: arch?.evidence, solution: arch?.solution,
        regions: (arch?.rooms || []).map((r) => ({ at: r.ring.reduce((m, q) => [m[0] + q[0] / r.ring.length, m[1] + q[1] / r.ring.length], [0, 0]), ids: new Set(r.labels.filter((l) => l.kind === 'name').map((l) => l.text)).size })) }, 3);
      const d = c.drawing.find((x) => x.floorKey === p.floorKey); if (!d) continue;
      const roles = (arch?.layers || []).map((l) => [l.name, l.role]);
      for (const box of regions) {
        if (cropJobs.length >= 6) break;
        const inB = (q) => q[0] >= box[0] && q[0] <= box[2] && q[1] >= box[1] && q[1] <= box[3];
        const segs = d.segs.filter((sg) => inB(sg.a) || inB(sg.b) || (Math.min(sg.a[0], sg.b[0]) <= box[2] && Math.max(sg.a[0], sg.b[0]) >= box[0] && Math.min(sg.a[1], sg.b[1]) <= box[3] && Math.max(sg.a[1], sg.b[1]) >= box[1]));
        const labels = p.labels.filter((l) => inB(l.at));
        const r = await call({ type: 'render', drawing: { ...d, segs, texts: [] }, roles, labels, box }).catch(() => null);
        if (!r?.image) continue; const T = r.image.transform;
        cropJobs.push({ p, crop: true, task: 'visual', image: { mediaType: r.image.mediaType, data: r.image.data }, payload: { transform: T, labels: labels.slice(0, 300).map((l) => ({ text: l.text.trim().split(/\r?\n/)[0].slice(0, 60), at: [Math.round((l.at[0] - T.x0) * T.s), Math.round((T.y1 - l.at[1]) * T.s)] })) } });
      }
    }
    if (cropJobs.length) { say({ hidden: true, role: 'checker', text: `Sent to the AI: ${plural(cropJobs.length, 'close-up region')} of the rendered sheets where the whole sheet was not enough.` }); const before = ok; await pool(cropJobs, jobs.length + vis.length); crops = ok - before; }
    const vCalls = sent - s0.sent, vUsd = usd - s0.usd;
    if (!vis.length) trace?.set('visual', 'skipped', trace?.stop ? stopWhy(trace) : why.join('; ') || 'no sheet image');
    else trace?.set('visual', ok > s0.ok ? 'ran' : trace.stop ? 'skipped' : 'failed', `${vis.length} sheet${vis.length > 1 ? 's' : ''}${crops ? ` and ${crops} close-up${crops > 1 ? 's' : ''}` : ''}: ${why.filter((w) => vis.some((j) => w.startsWith(j.p.file + ':'))).join('; ')}`, vCalls, vUsd);
    loadAi();
    return { ai, schedule, openings, levels, usd, ok, failed, crops, jobs: jobs.length + vis.length + cropJobs.length };
  }
  // an AI refusal: credits used up or service unavailable stop the rest of this run's AI work (said once); others only fail the call
  function aiFailed(status, code, trace = wf.current) {
    const k = classifyAiFailure(status, code);
    if (k !== 'exhausted' && k !== 'unavailable') return k;
    const first = !trace?.stop; trace?.halt(k);
    setAi((a) => ({ ...a, ...(k === 'exhausted' ? { out: true } : { down: true }) }));
    if (first) { say({ role: 'checker', text: k === 'exhausted' ? exhaustedText(ai.allow) : unavailableText, error: k === 'unavailable', aiStatus: v2 }); loadAi(); }
    return k;
  }
  const stopWhy = (t) => stopText(t?.stop || null);
  async function rebuild(c, a, s = settings) {
    const r = await call({ type: 'build', coordinated: c, answers: a, settings: s, name: 'Building 01' });
    setProject(r.project); setQuestions(r.questions);
    return r;
  }

  // ---- the chat before the model is generated: each message is answered with what the drawings provide ----
  const userTexts = useRef([]);                          // the engineer's messages of this project (applied at Generate)
  const scanCache = useRef({ key: '', inventory: null, payload: null });
  const patchMsg = (id, p) => setMsgs((l) => l.map((m) => (m.id === id ? { ...m, ...p } : m)));
  async function sendChat(text, newFiles = []) {
    const add = newFiles.filter((x) => !files.some((y) => y.name === x.name && y.size === x.size)), all = [...files, ...add];
    if (add.length) setFiles(all);
    if (text) userTexts.current.push(text);
    say({ role: 'user', text, files: add.length ? add.map((x) => x.name) : undefined });
    const proj = add.find((x) => x.name.toLowerCase().endsWith(PROJECT_EXT));
    if (proj) return openProject(proj, false);
    if (add.length) remember({ name: all.map((x) => x.name).join(', ').slice(0, 120), kind: 'Drawings' });
    const adv = mode === 'advanced' && !!(ai.enabled && user?.token && ai.allow && ai.allow.state !== 'exhausted');
    const rid = 'sc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    setMsgs((l) => [...l.map((m) => (m.cta ? { ...m, cta: false } : m)), { id: rid, role: adv ? 'ai' : 'checker', text: '', pending: 'Checking the drawings…' }]);
    const drawings = all.filter((x) => !x.name.toLowerCase().endsWith(PROJECT_EXT)), stated = parseStated(userTexts.current);
    let inv = null;
    if (drawings.length) {
      const key = drawings.map((x) => x.name + ':' + x.size).join('|');
      if (scanCache.current.key !== key) {
        try { const r = await call({ type: 'inventory', files: drawings.map((x) => ({ name: x.name, file: x })), engine: ENGINE, pref: settings.wallPref, prep: ENGINE === 'v2' && adv }); scanCache.current = { key, inventory: r.inventory, payload: r.payload }; }
        catch (e) { patchMsg(rid, { pending: null, text: 'The drawings could not be read: ' + e.message, error: true }); return; }
      }
      inv = applyStated(scanCache.current.inventory, stated);
    }
    const mine = statedList(parseStated(text ? [text] : []));
    // the check card is shown when new drawings arrived or the stated values changed it; a plain message gets a reply only
    const showCard = !!inv && (add.length > 0 || mine.length > 0 || !msgs.some((m) => m.inventory));
    const uploadTalk = /\b(upload|attach|add|send|more)\b.*\b(drawing|plan|section|elevation|file|schedule)s?\b/i.test(text);
    const ruleReply = !drawings.length ? 'Attach the drawings to start: DXF, DWG, IFC, gbXML or PDF.'
      : mine.length ? `Noted: ${mine.join(', ')}. Used when you generate the model.`
      : uploadTalk ? 'Sure. Attach them with + Attach or drop them here; the check updates when they arrive.'
      : '';
    if (!adv) {
      const reply = ruleReply || (text ? 'Standard model uses heights, window sizes and north from your messages. For other requests, switch to Advanced AI model.' : '');
      patchMsg(rid, { pending: null, inventory: showCard ? inv : null, text: reply, cta: drawings.length > 0 });
      return;
    }
    patchMsg(rid, { inventory: showCard ? inv : null, pending: showCard ? 'AI is checking…' : 'AI is answering…' });
    const base = scanCache.current.payload && drawings.length ? scanCache.current.payload : { files: [], titles: {} };
    const payload = { ...base, found: inv ? { layout: inv.layout, sections: inv.sections, elevations: inv.elevations } : {}, instructions: userTexts.current.join('\n').slice(-600), message: text.slice(0, 600) };
    let res, d = {};
    try { res = await fetch('/api/bm-v1/ai/', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + user.token }, body: JSON.stringify({ consent: true, role: 'interpreter', task: 'inventory', project: 'upload', requestId: 'iv' + Date.now().toString(36), payload }) }); d = await res.json().catch(() => ({})); }
    catch { res = { ok: false, status: 0 }; }
    if (res.ok && d.ok) patchMsg(rid, { cta: drawings.length > 0, pending: null, inventory: showCard ? inv && mergeInventory(inv, d.result) : null, text: d.result?.reply || ruleReply });
    else {
      const why = classifyAiFailure(res.status, d.code);
      patchMsg(rid, { cta: drawings.length > 0, role: 'checker', pending: null, inventory: showCard ? inv : null, text: why === 'exhausted' ? exhaustedText(ai.allow) : why === 'unavailable' ? unavailableText : ruleReply || (text ? 'The AI could not answer this time. Your message is kept and used when you generate the model.' : '') });
    }
    loadAi();
  }
  // Generate model: whatever is in the compose box is added first; the model is built from everything in the chat
  async function generate(text, draft = []) {
    const add = draft.filter((x) => !files.some((y) => y.name === x.name && y.size === x.size)), all = [...files, ...add];
    if (text || add.length) { if (text) userTexts.current.push(text); say({ role: 'user', text, files: add.length ? add.map((x) => x.name) : undefined }); if (add.length) setFiles(all); }
    if (!all.length) return;
    setMsgs((l) => l.map((m) => (m.cta ? { ...m, cta: false } : m)));
    await submit(null, all);
  }

  async function submit(e,filesOverride) {
    e?.preventDefault();
    const filesToUse=filesOverride||files;
    if (!filesToUse.length) return;
    const proj = filesToUse.filter((f) => f.name.toLowerCase().endsWith(PROJECT_EXT));
    if (proj.length) return openProject(proj[0], filesToUse.length > 1);
    if (!filesOverride) remember({ name: filesToUse.map((f) => f.name).join(', ').slice(0, 120), kind: 'Drawings' });
    // a new project: AI is asked for once, before anything is sent, when AI can actually be used (signed in, service
    // available, credits left); otherwise standard modelling runs without asking
    const usable = !!(ai.enabled && user?.token && ai.allow?.state !== 'exhausted');
    // Standard model: nothing is sent and nothing is asked; Advanced AI model: the one-time consent for the project
    // choosing Advanced AI model is the permission for the project; Standard model sends nothing
    const consent = usable ? mode === 'advanced' : null;
    const stated = parseStated(userTexts.current);
    setAi((a) => ({ ...a, consent, down: false, out: false }));
    setPhase('reading');
    setBusy('Generating the model…'); setStopping(false);
    // the trace of this run's automatic workflow, shown as one updating message (and read by the browser tests)
    const wid = 'wf' + Date.now().toString(36);
    const trace = new WorkflowTrace((t) => { if (typeof window !== 'undefined') window.__bmWorkflow = t.json(); setAnalysing(wf.current === t && !t.stop && consent === true && t.rows.some((r) => r.status === 'pending' && r.id !== 'extract' && r.id !== 'geometry' && r.id !== 'validate')); setMsgs((l) => l.map((m) => (m.id === wid ? { ...m, table: t.table(), text: workflowText(t) } : m))); });
    wf.current = trace; runSeq.current++;
    const noAi = !ai.enabled ? 'AI service not available' : !user?.token ? 'not signed in' : ai.allow?.state === 'exhausted' ? (ai.allow.paused ? 'AI service paused' : 'AI credits exhausted') : consent === false ? 'you chose standard modelling for this project' : '';
    try {
      const useAiAny = !noAi && consent === true;
      const useAi = ENGINE === 'v2' && useAiAny;
      lastAi.current = null; baselineRef.current = null;
      let c = await importFiles(filesToUse, scales, useAi ? { prep: true, images: true } : {});
      setMsgs((l) => [...l, { id: wid, role: 'checker', text: 'AI workflow', table: [], hidden: true }]);
      trace.set('extract', 'ran', `${plural(c.rooms.length, 'room')} read from ${plural(filesToUse.length, 'file')} on this device`);
      if (!useAi) { const why = noAi || (ENGINE !== 'v2' ? 'drawing interpretation needs the redesigned engine (?engine=v2)' : 'no drawing to interpret'); trace.set('interpret', 'skipped', why); trace.set('visual', 'skipped', why); }
      else if (!c.prep?.length) { trace.set('interpret', 'skipped', 'no drawing the AI can interpret (IFC, gbXML and PDF are read directly)'); trace.set('visual', 'skipped', 'no drawing to render'); }
      if (useAi && c.prep?.length) {
        const it = await interpretAi(c, trace).catch(() => null);
        if (it?.ok) {
          setBusy('Reading drawings with the AI interpretation…');
          const extra = { ai: it.ai, aiSchedule: it.schedule, aiOpenings: it.openings, aiLevels: it.levels };
          const base = { ...c }; delete base.prep;
          setBusy('Reconciling the AI-assisted reading with the drawing evidence…');
          const rr = await interpretFiles(filesToUse, scales, extra, base, {}).catch(() => null);
          if (rr) { say({ role: 'checker', text: influenceText(c, rr.assisted), hidden: true }); reconcileSay(rr.report); c = rr.coordinated; baselineRef.current = base; lastAi.current = { ...extra, decisions: {} }; c.interpretation = { usd: it.usd, readings: it.ok, failed: it.failed, at: new Date().toISOString() }; }
          else say({ role: 'checker', text: 'The AI-assisted reading could not be reconciled with the drawing evidence; the drawing-only reading is used.', error: true });
          say({ role: 'checker', text: `AI interpretation: ${it.ok} of ${it.jobs} readings used as evidence${it.failed ? `, ${it.failed} failed (read without them)` : ''} · US$${it.usd.toFixed(4)}`, hidden: true });
        } else if (it) say({ role: 'checker', text: 'AI interpretation failed; the drawing was read without it.', hidden: true });
      }
      if (c.prep) { c = { ...c }; delete c.prep; }
      // an unsaved project gets its own identity (kept in the project file), so its AI decisions are never shared
      if (!c.uid) c.uid = 'local-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
      runSeq.current++;
      setRaw(c);
      if (!c.rooms.length) {
        for (const id of ['geometry', 'classify', 'verify', 'look', 'investigate', 'validate']) trace.set(id, 'skipped', 'no rooms were found');
        say({ role: 'checker', text: interpretation(c, null), errors: c.errors });
        const why = (c.findings || []).filter((f) => f.severity === 'error').map((f) => f.message);
        say({ role: 'checker', text: `No rooms were found, so no model can be built. ${why.length ? why.slice(0, 3).join(' ') : 'DXF plans need room boundaries (closed polylines on a ROOM, SPACE or AREA layer) or walls the detector can close; IFC files need IfcSpace elements; gbXML needs Space geometry.'}`, error: true });
        setBusy(''); setPhase('upload'); return;
      }
      const a = emptyAnswers();
      // values stated in the chat (floor-to-floor, ceiling, window height and sill, north) are applied as the engineer's
      if (stated.floorToFloor !== undefined || stated.ceilingHeight !== undefined) for (const fl of c.floors) a.floors[fl.key] = { ...a.floors[fl.key], ...(stated.floorToFloor !== undefined ? { floorToFloor: stated.floorToFloor } : {}), ...(stated.ceilingHeight !== undefined ? { ceilingHeight: stated.ceilingHeight } : {}) };
      if (stated.north !== undefined) a.north = stated.north;
      const s2 = { ...settings, ...(stated.windowHeight !== undefined ? { windowHeight: stated.windowHeight } : {}), ...(stated.windowSill !== undefined ? { windowSill: stated.windowSill } : {}) };
      if (s2.windowHeight !== settings.windowHeight || s2.windowSill !== settings.windowSill) setSettings(s2);
      setBusy('Generating the model…');
      const r = await rebuild(c, a, s2);
      setAnswers(a);
      for (const id of ['interpret', 'visual']) if (trace.rows.find((x) => x.id === id).status === 'pending') trace.set(id, 'failed', 'the AI interpretation could not run');
      trace.set('geometry', 'ran', `${plural(r.project.building.spaces.length, 'room')} on ${plural(r.project.building.floors.length, 'floor')}${lastAi.current ? ', AI-assisted reading reconciled with the drawing evidence' : ', from the drawing only'}`);
      trace.set('validate', 'ran', `model calculated and checked here (${plural(r.project.findings.filter((x) => x.severity !== 'info' && !x.resolved).length, 'open finding')}); recalculated after every change`);
      say({ role: 'checker', text: interpretation(c, r.project), errors: c.errors, hidden: !(c.errors || []).length });
      say({ role: 'checker', text: readyText(r.project) });
      setPhase('workspace'); setCloudRow(null);
      // the engineer's other requests (beyond the values read above) go to the AI with the model
      const rest = userTexts.current.filter((t) => !statedList(parseStated([t])).length).join('\n').trim();
      if (rest && useAiAny) await askAi(rest, 'assistant', c, r.project);
      // the current import and identity are passed explicitly: the handler must not read an earlier render's drawing
      const ctx = { trace, aiOk: useAiAny, why: noAi || 'AI off' };
      void verifyAi(r.project, a, c, projectIdOf(c, null), 0, ctx).catch((e) => { trace.set('classify', 'failed', e?.message || 'error'); trace.set('look', 'skipped', 'the classification check did not finish'); say({ role: 'checker', text: 'Background AI check failed: ' + (e?.message || 'error') + '. The model is unchanged.' }); });
      void checkGeometry(r.project, a, c, projectIdOf(c, null), ctx).catch(() => { trace.set('verify', 'failed', 'the geometry check could not run'); trace.set('investigate', 'skipped', 'the geometry check did not finish'); say({ role: 'checker', text: 'The geometry check could not run. The model is unchanged.' }); });
    } catch (err) { for (const r of trace.rows) if (r.status === 'pending') trace.set(r.id, 'skipped', 'the generation stopped: ' + (err?.message || 'error')); say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }

  // Open a saved project: the model is rebuilt from the saved extraction and edits; no drawing is needed
  async function openProject(file, extra) { return openProjectText(await file.text(), file.name, extra, null); }
  async function openProjectText(text, name, extra, row) {
    setPhase('reading'); say({ role: 'user', text: '', files: [name] }); setBusy('Opening project…');
    try {
      const f = parseProject(text);
      runSeq.current++;
      bufs.current = []; setRaw(f.coordinated); setAnswers(f.answers); setSettings(f.settings); setScales(f.scales || {});
      // the project's own AI choice (a project saved before consent was per project has none: asked when AI is next used)
      wf.current = null; setAi((x) => ({ ...x, consent: typeof f.answers?.aiConsent?.granted === 'boolean' ? f.answers.aiConsent.granted : null, down: false, out: false }));
      const r = await rebuild(f.coordinated, f.answers, f.settings);
      say({ role: 'checker', text: `Project opened (saved ${new Date(f.savedAt).toLocaleString()}): ${plural(r.project.building.spaces.length, 'room')} from ${f.sources.map((x) => x.file).join(', ') || 'no source list'}. The original drawings are not part of the project file; schedules, edits and exports work without them.${reconcileNote(f.coordinated.reconciliation)}${extra ? ' Only the project file was opened; to add drawings, start a new import.' : ''}` });
      setPhase('workspace'); setCloudRow(row); setSavedAs(row ? { raw: f.coordinated, answers: f.answers, settings: f.settings, consent: typeof f.answers?.aiConsent?.granted === 'boolean' ? f.answers.aiConsent.granted : null } : null); history.current = { past: [], future: [] };
      remember(row ? { id: row.id, name: row.name, kind: 'Cloud project' } : { name, kind: 'Project file' });
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); if (!raw) setPhase('upload'); }
    setBusy('');
  }
  // the reconciliation the saved model came from (decisions are part of the saved geometry; an open choice needs the drawings)
  function reconcileNote(rep) {
    if (!rep?.regions?.length) return '';
    const eng = rep.regions.filter((g) => g.decidedBy === 'engineer' && g.satisfied).length, open = rep.regions.filter((g) => g.verdict === 'escalated' && !(g.decidedBy === 'engineer' && g.satisfied)).length;
    return ` Reconciliation of the AI-assisted reading: ${rep.regions.length} region${rep.regions.length > 1 ? 's' : ''}${rep.status === 'held' ? ' (held: last valid model kept)' : ''}${eng ? `, ${eng} decided by you` : ''}${open ? `, ${open} still open (attach the drawings again to decide)` : ''}.`;
  }
  const projectText = () => serializeProject({ name: cloudRow?.name || 'Building 01', coordinated: raw, answers: { ...answers, aiConsent: ai.consent === null ? undefined : { granted: ai.consent, at: new Date().toISOString() } }, settings, scales });
  function saveProject() {
    const text = projectText();
    const base = (raw.sources?.[0]?.file || 'building-model').replace(/\.[^.]+$/, '');
    download(base + PROJECT_EXT, text, 'application/json');
    say({ role: 'checker', text: `Project saved to your device (${(text.length / 1e6).toFixed(text.length < 1e6 ? 2 : 1)} MB): extracted geometry, your edits and settings. Drawings are not included; open the file here later with ＋ Attach.` });
  }
  // one agent request; replies are shown, proposals wait in the chat for the engineer's approval
  // the last chat lines go with the question so a follow-up ("and the next one?") has its meaning; text only
  const recentTurns = () => msgs.filter((m) => m.text && !/^Sent to the AI:/.test(m.text)).slice(-8)
    .map((m) => ({ who: m.role === 'user' ? 'engineer' : m.role === 'ai' ? 'assistant' : 'tool', text: m.text }));
  async function askAi(message, role, c = raw, p = project, focus) {
    if (!p) return;
    const body = buildRequest({ role, task: message, projectId: cloudRow?.id || 'local', raw: c, project: p, focus, recent: recentTurns() });
    say({ role: 'checker', text: 'Sent to the AI: ' + payloadSummary(body) + '.', hidden: true });
    try {
      const res = await fetch('/api/bm-v1/ai/', { method: 'POST', headers: { 'content-type': 'application/json', ...(user?.token ? { authorization: 'Bearer ' + user.token } : {}) }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { say({ role: 'checker', text: d.error || 'AI request failed. Nothing was changed.', error: true }); return; }
      const cost = Number.isFinite(d.usd) ? ` · ${d.model}, US$${d.usd.toFixed(4)}` : '';
      say({ role: 'ai', text: (d.reply || (d.proposals?.length ? '' : 'No change proposed.')) + cost, proposals: d.proposals?.length ? d.proposals : undefined, entities: body.entities, rejected: d.rejected?.length || 0 });
    } catch { say({ role: 'checker', text: 'AI request failed. Nothing was changed.', error: true }); }
    finally { loadAi(); }
  }
  // background verification (signed in, AI allowed): the preliminary model is already shown; the agent checks the rooms
  // code was unsure about (unclassified names, untagged spaces) from room facts only, in batches, while the engineer works
  const runSeq = useRef(0);
  const projectIdOf = (c, row) => row?.id || c?.uid || 'local';
  async function verifyAi(p, a, currentRaw, projectId, startAt = 0, ctx = null) {
    const trace = ctx?.trace;
    const ok = ctx ? ctx.aiOk && !trace?.stop : !!(ai.enabled && ai.consent && user?.token);
    if (!ok || !p || !currentRaw) { const why = trace?.stop ? stopWhy(trace) : ctx?.why || 'AI off'; trace?.set('classify', 'skipped', 'rule-based categories and conditioning kept; AI check: ' + why); trace?.set('look', 'skipped', why); return; }
    const seq = runSeq.current, revision = revisionOf(p);
    const r = await runVerification(p, a, { projectId, revision, send: aiSend, raw: currentRaw, cache: decisionCache(projectId), startAt });
    // a run started for an earlier drawing, project or account is discarded
    if (seq !== runSeq.current) return;
    const calls = r.report?.batches?.length || 0;
    if (!r.review.items.length) { trace?.set('classify', 'ran', 'every room was read with confidence; nothing needed the AI'); trace?.set('look', 'skipped', 'no room needed a look at the drawing'); return; }
    trace?.set('classify', trace.stop && !r.decisions?.length ? 'skipped' : 'ran', trace.stop && !r.decisions?.length ? stopWhy(trace) : `${r.review.items.length} uncertain rooms reviewed from room data${r.report?.deferred ? `, ${r.report.deferred} deferred (per-run limit)` : ''}`, calls, r.report?.usd || 0);
    if (trace) verifyRun.current = { trace };
    loadAi();
    verifyRun.current = { review: r.review, revision, raw: currentRaw, projectId, next: r.next, answers: a, project: p, trace };
    setVerify({ plan: planDecisions(r.decisions, r.review, new Map(p.building.spaces.map((x) => [x.id, x])), undefined, calibration(), blockedOf(p)), revision: revisionOf(p), usd: r.report.usd, failed: r.report.failed || '', count: r.review.items.length, report: r.report });
  }
  // one verification request (the orchestrator decides what goes in it); the answer is normalised for the run report
  async function aiSend(body) {
    if (wf.current?.stop) return { ok: false, status: 0, error: stopWhy(wf.current) + '.' };
    let res; try { res = await fetch('/api/bm-v1/ai/', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + user.token }, body: JSON.stringify(body) }); }
    catch { aiFailed(0); return { ok: false, status: 0, error: 'The AI service could not be reached.' }; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) aiFailed(res.status, d.code);
    return { ok: res.ok, status: res.status, decisions: d.decisions, usd: d.usd, rejected: d.rejected?.length || 0, trace: d.trace, error: d.error };
  }
  // geometric issues (missing rooms, overlaps, rooms outside the walls, several rooms in one zone): investigated in the
  // worker from the drawing; the agent (signed in, AI allowed) only chooses among the candidate ids code generated; every
  // decision is validated and simulated again; each proposal is applied only when the engineer confirms it (Undo restores)
  async function checkGeometry(p, a, currentRaw, projectId, ctx = null) {
    if (!p || !currentRaw) return;
    const trace = ctx?.trace, aiOk = () => (ctx ? ctx.aiOk && !trace?.stop : !!(ai.enabled && ai.consent && user?.token && !wf.current?.stop));
    const seq = runSeq.current, name = p.building.name;
    let g = (await call({ type: 'geometry', coordinated: currentRaw, answers: a, settings, name })).geometry, usd = 0, byAi = false;
    if (seq !== runSeq.current || !g) return;
    if (g.items.length && aiOk()) {
      const r = await aiSend({ consent: true, role: 'verifier', kind: 'quick', skill: 'geometry', level: 0, project: String(projectId).replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local', revision: g.revision,
        requestId: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10), review: g.items.map((x) => x.text).join('\n'), items: g.items.map((x) => ({ id: x.id, kind: x.kind, options: x.options })) }).catch(() => null);
      if (seq !== runSeq.current) return;
      if (r?.ok && Array.isArray(r.decisions)) { usd = Number(r.usd) || 0; byAi = true; g = (await call({ type: 'geometry', coordinated: currentRaw, answers: a, settings, name, decisions: r.decisions })).geometry; loadAi(); }
      if (seq !== runSeq.current || !g) return;
    }
    // reliable boundary corrections (the only solver alternative that resolves the issue, no other named room changed):
    // applied without asking once the app is idle, as one step Undo restores; the rest are proposed as before
    const autoG = g.proposals.filter((x) => x.auto);
    if (autoG.length) { setGeomAuto({ revision: g.revision, proposals: autoG }); g = { ...g, proposals: g.proposals.filter((x) => !x.auto) }; }
    const cost = usd ? ` · US$${usd.toFixed(4)}` : '';
    trace?.set('verify', 'ran', `${plural(g.investigated, 'issue')} looked at, ${(g.unresolved || []).length} unresolved${byAi ? ', AI chose among the alternatives code generated' : g.items.length ? `, decided by code (${aiOk() ? 'no AI needed' : trace?.stop ? stopWhy(trace) : ctx?.why || 'AI off'})` : ''}; ${autoG.length} applied automatically, ${g.proposals.length} proposed`, byAi ? 1 : 0, usd);
    // advanced investigation: starts by itself when discrepancies remain that neither code nor the quick decision
    // resolved (once per model revision; skipped when credits are low, used up or the service is unavailable)
    // issues neither the rule nor the quick decision resolved (proposals already found wait for the engineer)
    const unresolved = (g.unresolved || []).length;
    const plan = !aiOk() && !trace?.stop ? { run: false, why: ctx?.why || 'AI off' } : investigationPlan({ unresolved, low: ai.allow?.state === 'low', alreadyFor: investigated.current.has(projectId + ':' + g.revision), stop: trace?.stop || null });
    if (plan.run) { investigated.current.add(projectId + ':' + g.revision); setAutoInvestigate({ revision: g.revision, trace, why: plan.why }); }
    else trace?.set('investigate', 'skipped', plan.why);
    if (!g.proposals.length) { if (autoG.length) return; if (g.items.length) say({ role: 'checker', text: `Geometry check: ${plural(g.investigated, 'issue')} looked at; ${byAi ? 'AI and code found' : 'code found'} no correction the evidence supports.${plan.run ? ' The AI investigation starts by itself.' : ' They stay listed in Model check.'}${cost}` }); return; }
    say({ role: 'checker', text: `Geometry check: ${g.proposals.length} correction${g.proposals.length > 1 ? 's' : ''} proposed from ${g.investigated} issues${byAi ? ' (chosen by AI among alternatives code generated)' : ''}. Nothing changes until you apply one; Undo restores.${cost}`, geometry: g.proposals, revision: g.revision });
  }
  const investigated = useRef(new Set());
  const [autoInvestigate, setAutoInvestigate] = useState(null);
  // AI investigation: the agent reads the drawing around each issue, forms its own interpretation, tests it with the
  // geometry tools (all run here, in the worker) and proposes only simulated, checked corrections for the engineer to apply
  async function investigateAi(m, trace = null, why = '') {
    if (m) setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, investigate: null } : x)));
    if (!project || !raw) { trace?.set('investigate', 'skipped', 'no model open'); return; }
    if (trace && wf.current?.stop) { trace.set('investigate', 'skipped', stopWhy(wf.current)); return; }
    // the investigation starts from the model as it is now (AI names applied since the check change the revision, not the issues)
    const rev = revisionOf(project);
    const seq = runSeq.current, key = rev + ':' + Date.now(), projectId = String(projectIdOf(raw, cloudRow)).replace(/[^A-Za-z0-9:._-]/g, '').slice(0, 80) || 'local';
    setBusy('AI investigating the geometry…');
    try {
      const st = await call({ type: 'investigate', op: 'start', key, coordinated: raw, answers, settings, name: project.building.name });
      const post = async (body) => {
        if (wf.current?.stop) return { ok: false, error: stopWhy(wf.current) };
        const res = await fetch('/api/bm-v1/ai/', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + user.token }, body: JSON.stringify(body) });
        const d = await res.json().catch(() => ({})); if (!res.ok) aiFailed(res.status, d.code); return { ...d, ok: res.ok && !!d.ok };
      };
      const tool = async (name, input) => { const r = await call({ type: 'investigate', op: 'tool', key, name, input }); return { result: r.result, proposals: r.proposals }; };
      const run = await runInvestigation({ post, tool, project: projectId, budgetUsd: DEFAULT_CAPS.requestUsd, cancelled: () => seq !== runSeq.current,
        onStep: (s) => setBusy(`AI investigating the geometry: step ${s.step + 1}${s.calls.length ? ' (' + s.calls.map((c) => c.name).join(', ') + ')' : ''}…`) });
      loadAi();
      if (seq !== runSeq.current) return;
      const pct = (x) => Math.round(x * 100) + '%';
      const brief = (c) => c.name === 'inspect_region' ? `inspect ${['x0', 'y0', 'x1', 'y1'].map((k) => c.input?.[k]).join(', ')}`
        : c.name === 'simulate' ? `simulate "${c.input?.label || ''}": ${c.result?.effect || c.result?.why || ''}${c.result?.wallEvidence !== undefined ? ', new lines on drawn walls ' + pct(c.result.wallEvidence) : ''}`
        : c.name === 'propose' ? `propose: ${c.result?.accepted ? 'accepted' : 'refused, ' + (c.result?.why || '')}` : c.name.replace('_', ' ');
      const table = run.steps.map((s) => [String(s.step + 1), [s.text, ...s.calls.map(brief)].filter(Boolean).join(' · ').slice(0, 600)]);
      const geometry = run.proposals.map((p) => ({ issue: p.issue || p.investigation, type: p.type, message: p.message, candidate: p.simulation, label: p.label, summary: `${p.summary}; new lines on drawn walls ${pct(p.support)}${p.compare ? `; region: merged rooms ${p.compare.before.merged}→${p.compare.after.merged}, stated areas matched ${p.compare.before.agree}→${p.compare.after.agree}` : ''}`,
        change: { edits: p.edits, overrides: p.overrides }, needsConfirmation: true, by: 'ai', reason: p.reason, confidence: p.confidence }));
      const end = run.stopped === 'error' ? ` It stopped: ${run.error}` : run.stopped === 'budget' ? ' It stopped at its cost limit.' : run.stopped === 'steps' ? ' It stopped at its step limit.' : '';
      const found = geometry.length ? `${geometry.length} correction${geometry.length > 1 ? 's' : ''} proposed, each simulated and checked. Nothing changes until you apply one; Undo restores.` : 'no correction the drawing and the simulations support.';
      if (!run.steps.length && wf.current?.stop) { trace?.set('investigate', 'skipped', stopWhy(wf.current)); return; }
      say({ hidden: !geometry.length, role: 'checker', text: `AI investigation: ${plural(run.steps.length, 'step')}, ${found}${end} · US$${run.usd.toFixed(4)}`, table, ...(geometry.length ? { geometry, revision: rev } : {}), error: run.stopped === 'error' && !geometry.length });
      trace?.set('investigate', run.stopped === 'error' && !run.steps.length ? (wf.current?.stop ? 'skipped' : 'failed') : 'ran', `${why ? why + ': ' : ''}${plural(run.steps.length, 'step')}, ${geometry.length} correction${geometry.length === 1 ? '' : 's'} proposed${end ? ' —' + end.toLowerCase().replace(/^ it/, '') : ''}`, run.steps.length, run.usd);
    } catch { trace?.set('investigate', 'failed', 'the AI investigation could not run'); say({ role: 'checker', text: 'The AI investigation could not run. The model is unchanged.', error: true }); }
    finally { setBusy(''); }
  }
  // the model a proposal would give, built beside the open one for the preview: nothing is changed
  async function simulate(c) {
    const a = structuredClone(answers), t = Date.now();
    if (c.edits?.length) a.edits = [...(a.edits || []), ...c.edits.map((e, i) => ({ ...e, t: t + i }))];
    if (c.alignment) a.alignment = { ...(a.alignment || {}), ...c.alignment };
    if (c.overrides?.length) a.overrides = [...(a.overrides || []), ...c.overrides];
    return (await call({ type: 'build', coordinated: raw, answers: a, settings, name: project.building.name })).project;
  }
  async function applyGeometry(m, k, x) {
    const g = m.geometry[k];
    if (!project || revisionOf(project) !== m.revision) { setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, stale: true } : x))); say({ role: 'checker', text: 'The model has changed since this proposal; it was not applied. The next import or check proposes again.' }); return; }
    if (g.change.alignment && !g.change.edits?.length && !g.change.overrides?.length && !x?.sure && !window.confirm(`${g.label}\n${g.summary}`)) return;
    const t = Date.now(), why = { by: g.by, issue: g.issue, candidate: g.candidate, reason: g.reason, confidence: g.confidence, confirmed: true };
    const ok = await edit((a) => {
      if (g.change.edits?.length) a.edits = [...(a.edits || []), ...g.change.edits.map((e) => ({ ...e, t, why }))];
      if (g.change.alignment) a.alignment = { ...(a.alignment || {}), ...g.change.alignment };
      // candidate decisions: the floor's topology is solved again from its evidence with them (part of the one model)
      if (g.change.overrides?.length) a.overrides = [...(a.overrides || []), ...g.change.overrides.map((o) => ({ ...o, by: g.by === 'ai' ? 'ai' : 'engineer', reason: o.reason || g.reason }))];
    }, `Geometry correction: ${g.label}.`, undefined, x);
    if (ok) setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, applied: { ...(x.applied || {}), [k]: true }, stale: true } : x)));
    return ok;
  }
  const verifyRun = useRef(null), dcache = useRef(null);
  // decisions are cached per signed-in owner and project; switching either opens another store
  const decisionCache = (projectId) => { const scope = 'u:' + (user?.id || user?.email || 'anon') + '|p:' + projectId; if (dcache.current?.scope !== scope) dcache.current = { scope, cache: storageCache(typeof window !== 'undefined' ? window.localStorage : null, scope) }; return dcache.current.cache; };
  useEffect(() => { dcache.current = null; verifyRun.current = null; runSeq.current++; }, [user?.id, user?.email]);
  // controlled learning: AI values the engineer has since confirmed or replaced are the outcomes that calibrate each
  // skill's confidence; kept with the signed-in owner on this device only
  const outcomes = () => outcomeStore(typeof window !== 'undefined' ? window.localStorage : null, 'u:' + (user?.id || 'anon'));
  useEffect(() => { if (user?.id && raw && answers.ai) outcomes().add(outcomesFromAnswers(answers, String(projectIdOf(raw, cloudRow)))); }, [answers, user?.id]);
  const calibration = () => fit(outcomes().read());
  const blockedOf = (pr) => { try { return extentBlocked(pr, geometryIssues(pr)); } catch { return new Set(); } };
  // the engineer allowed a look at the drawing for the rooms AI could not decide: extracts are drawn here and sent once
  // deferred rooms: the next run continues the same queue where the last one stopped, if the model is unchanged
  async function resumeAi(m) {
    setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, resume: false } : x)));
    const run = verifyRun.current;
    if (!run || run.next === undefined || !project || revisionOf(project) !== run.revision) { say({ role: 'checker', text: 'The model has changed since; the AI check starts again from the beginning.' }); if (project) void verifyAi(project, answers, raw, projectIdOf(raw, cloudRow)); return; }
    await verifyAi(project, answers, raw, run.projectId, run.next);
  }
  // targeted visual investigation: rooms the AI could not decide from room data get a picture of the drawing around
  // them (drawn here), once, automatically when AI is allowed for the project
  async function lookAi(views) {
    const run = verifyRun.current, trace = run?.trace;
    if (!run || !project || revisionOf(project) !== run.revision) { trace?.set('look', 'skipped', 'the model changed before it could start'); return; }
    if (wf.current?.stop) { trace?.set('look', 'skipped', stopWhy(wf.current)); return; }
    say({ role: 'checker', text: `AI could not decide ${plural(views.length, 'room')} from the room data; sent to the AI: a picture of the drawing around ${views.length === 1 ? 'it' : 'each'} (line work and texts within a few metres, drawn on this device).` });
    const r = await runExtracts(run.review, views, { projectId: run.projectId, revision: run.revision, send: aiSend, extract: async (id) => { const svg = extractSvg(project, id); return svg ? { mediaType: 'image/png', data: await svgToPng(svg) } : null; } });
    loadAi();
    trace?.set('look', r.decisions?.length ? 'ran' : wf.current?.stop ? 'skipped' : 'failed', r.decisions?.length ? `${plural(views.length, 'room')} looked at on the drawing, ${r.decisions.length} decided` : wf.current?.stop ? stopWhy(wf.current) : r.report.failed || 'no decision came back', r.report.batches?.length || 0, r.report.usd || 0);
    setVerify({ plan: planDecisions(r.decisions, run.review, new Map(project.building.spaces.map((x) => [x.id, x])), undefined, calibration(), blockedOf(project)), revision: run.revision, usd: r.report.usd, failed: r.report.failed || '', count: views.length, report: r.report, looked: true });
  }
  // one suggestion of a set (V2 cards): the others stay open and remain valid for the model this change gives
  async function applyOne(m, id) {
    const v = viewOf(project, m.entities), q = m.proposals.find((y) => y.id === id), merges = m.verify && q.kind === 'merge' ? new Set([q.merge]) : null;
    const r = merges ? null : applyApproved(answers, [m.verify || m.carry?.includes(v.revision) ? { ...q, revision: v.revision } : q], new Set([id]), v);
    if (r && !r.applied.length) { say({ role: 'checker', text: 'Not applied: ' + r.skipped.map((y) => y.why).join('; ') + '.', error: true }); return false; }
    const merged = merges ? applyPlan({ spaces: {}, edits: [] }, { ...m.verify, auto: [] }, merges).edits : [];
    const ok = await edit((a) => { if (r) a.spaces = r.answers.spaces; if (merged.length) a.edits = [...(a.edits || []), ...merged]; }, 'AI suggestion applied.', undefined, { sure: true });
    if (ok === true) setMsgs((l) => l.map((y) => (y.id === m.id ? { ...y, carry: [...(y.carry || []), revisionOf(built.current)] } : y)));
    return ok;
  }
  async function applyAi(m, picked) {
    const done = (t, extra) => setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, done: t, ...extra } : x)));
    if (!picked.size) { done('Discarded. Nothing was changed.'); return; }
    const v = viewOf(project, m.entities);
    const plain = m.verify ? m.proposals.filter((p) => p.kind !== 'merge').map((p) => ({ ...p, revision: v.revision })) : m.proposals;
    const mergeIdx = new Set(m.verify ? m.proposals.filter((p) => p.kind === 'merge' && picked.has(p.id)).map((p) => p.merge) : []);
    const r = applyApproved(answers, plain, picked, v);
    if (mergeIdx.size) r.applied.push(...[...mergeIdx].map((i) => 'vm' + i));
    if (!r.applied.length) { done('Not applied: ' + r.skipped.filter((x) => x.why !== 'not approved').map((x) => x.why).join('; ') + '.'); return; }
    const merged = mergeIdx.size ? applyPlan({ spaces: {}, edits: [] }, { ...m.verify, auto: [] }, mergeIdx).edits : [];
    const ok = await edit((a) => { a.spaces = r.answers.spaces; if (merged.length) a.edits = [...(a.edits || []), ...merged]; }, `AI proposal approved (${r.applied.length}).`);
    // the suggestions stay open when another change was being calculated: the engineer applies them again
    if (ok === 'busy') { say({ role: 'checker', text: 'Another change was being calculated, so the AI suggestions were not applied yet. Apply them again.' }); return; }
    if (ok === 'cancelled') { done('Not applied: you cancelled the change. Nothing was changed.'); return; }
    if (ok !== true) { done('Not applied: the model could not be recalculated. Nothing was changed.'); return; }
    done(`Applied ${r.applied.length} of ${m.proposals.length}; the model was recalculated.${r.skipped.length ? ' Skipped: ' + r.skipped.map((x) => x.why).join('; ') + '.' : ''}`, { undoAt: history.current.past.length });
  }
  // the AI change can be reversed from its card while it is still the latest change
  async function undoAi(m) {
    if (history.current.past.length !== m.undoAt) { window.alert('Other changes were made after this one. Use Undo in the top bar to step back through them.'); return; }
    await edit(null, 'AI change undone.', 'undo');
    setMsgs((l) => l.map((x) => (x.id === m.id ? { ...x, done: 'Undone. The previous values are restored.', undoAt: undefined } : x)));
  }

  // every change (an answer, a schedule edit, a setting) recalculates from the coordinated drawings already read:
  // no re-extraction. A short note reports what was settled.
  const [proposal,setProposal]=useState(null);
  const history=useRef({past:[],future:[]}),changing=useRef(false);
  async function revise(target,file){
    if(!file||busy||changing.current)return;
    const prior=bufs.current;
    if(!prior.some(f=>f.name===target))return;
    if(target.split('.').pop().toLowerCase()!==file.name.split('.').pop().toLowerCase())return window.alert('Choose a revision of the same drawing format.');
    if(answers.edits?.length || Object.keys(answers.openingTypes||{}).length)
      return window.alert('This model has manual geometry or opening changes. Save a copy and review the revised drawing separately to avoid reapplying changes to different entities.');
    const files=prior.map(f=>f.name===target?new File([file],target):f);
    changing.current=true;
    setBusy('Comparing drawings…');
    try{
      const next=await importFiles(files);
      if(next.errors?.length || !next.rooms.length)throw Error('Could not read every drawing. Existing version kept.');
      const r=await call({type:'build',coordinated:next,answers,settings,name:project.building.name});
      if(r.project.findings.some(f=>f.severity==='error'&&!f.resolved))throw Error('Revised model contains errors. Review the replacement as a separate project.');
      const delta=changes(project,r.project,answers);
      if(!delta.length)throw Error('No change in model quantities or room geometry. Original retained.');
      setProposal({before:project,after:r.project,questions:r.questions,delta,files,next});
    }catch(e){window.alert(e.message);}
    finally{bufs.current=prior;changing.current=false;setBusy('');}
  }
  function finishRevision(accept){
    if(accept){
      const h=history.current;
      h.past.push({a:answers,s:settings,raw,files:bufs.current});h.future.length=0;
      if(h.past.length>20)h.past.shift();
      bufs.current=proposal.files;setRaw(proposal.next);setProject(proposal.after);setQuestions(proposal.questions);
      setAi0(current=>({...current,consent:false}));
      say({role:'checker',text:'Revision accepted. '+proposal.delta.length+' changed rooms. Undo restores the previous model.'});
    }
    setProposal(null);
  }
  const built=useRef(null), stamp=useRef(0);   // the model just built, and a number that changes with every change of the model
  async function edit(fn,label,direction,opt){
    // another change is being calculated (or a drawing revision awaits a decision): nothing is done, and the caller is told
    if(changing.current||busy||proposal) return 'busy';
    const h=history.current;
    const from=direction==='undo'?h.past:h.future;
    if(direction&&!from.length)return;
    const state=direction?from.at(-1):{a:structuredClone(answers),s:{...settings}};
    const {a,s}=state;
    if(fn) fn(a,s);
    changing.current=true;
    setBusy('Recalculating…');
    try {
      const r=await call({type:'build',coordinated:state.raw||raw,answers:a,settings:s,name:project.building.name});
      if(!direction && a.edits?.length> (answers.edits?.length||0)){
        if(r.project.corrections?.count!==a.edits.length || !r.project.building.spaces.length) { const why=v2&&r.project.findings.findLast?.(f=>f.code==='edit-skipped')?.message.split('applied: ')[1]; throw Error(why?'Not changed: '+why.replace(/^.*; /,'').replace(/^[a-z]+: /,''):'Correction rejected. Check the boundary and choose a valid outline.'); }
        const area=b=>b.spaces.reduce((sum,x)=>sum+x.floorArea,0).toFixed(2);
        if(!opt?.sure&&!window.confirm(label+'\nRooms '+project.building.spaces.length+' → '+r.project.building.spaces.length+
          '\nArea '+area(project.building)+' → '+area(r.project.building)+' m². Check adjoining rooms after applying.'))return 'cancelled';
      }
      if(direction)from.pop();else h.future.length=0;
      const dest=direction==='undo'?h.future:h.past;
      dest.push({a:answers,s:settings,raw,files:bufs.current});if(dest.length>20)dest.shift();
      if(state.raw&&state.raw!==raw){setRaw(state.raw);bufs.current=state.files;setAi0(current=>({...current,consent:false}));}
      setAnswers(a);setSettings(s);setProject(r.project);setQuestions(r.questions);built.current=r.project;stamp.current++;
      if(label) say({role:'checker',text:label+' '+recalcText(outstanding(project),outstanding(r.project),r.project)});
      return true;
    } catch(err){say({role:'checker',text:err.message,error:true});window.alert(err.message);}
    finally{changing.current=false;setBusy('');}
  }
  const [verify, setVerify] = useState(null);
  const [geomAuto, setGeomAuto] = useState(null);
  useEffect(() => { (async () => {
    if (!geomAuto || busy || proposal || changing.current || !project) return;
    const v = geomAuto; setGeomAuto(null);
    if (revisionOf(project) !== v.revision) return;
    const ok = await edit((a) => { a.overrides = [...(a.overrides || []), ...v.proposals.flatMap((g) => (g.change.overrides || []).map((o) => ({ ...o, by: 'ai', reason: o.reason || g.reason })))]; }, '');
    if (ok === true) say({ role: 'checker', short: `${v.proposals.length} ${v.proposals.length > 1 ? 'boundaries' : 'boundary'} corrected from the drawing.`, text: `Geometry check: ${v.proposals.length} boundary correction${v.proposals.length > 1 ? 's' : ''} applied automatically (each the only alternative the solver had that resolves the issue without changing another named room).`, tip: v.proposals.map((g) => `${g.message} → ${g.label}: ${g.summary}`).join('\n'), proposals: [], done: v2 ? 'Undo restores the previous boundaries.' : 'Applied; the model was recalculated. Undo restores the previous boundaries.', undoAt: history.current.past.length });
  })(); }, [geomAuto, busy, proposal, project]);
  // the automatic investigation waits until the page is idle (no other change being calculated)
  useEffect(() => { if (!autoInvestigate || busy || proposal || changing.current || !project) return;
    const v = autoInvestigate; setAutoInvestigate(null);
    if (revisionOf(project) !== v.revision) { v.trace?.set('investigate', 'skipped', 'the model changed before it could start'); return; }
    if (wf.current?.stop) { v.trace?.set('investigate', 'skipped', stopWhy(wf.current)); return; }
    void investigateAi(null, v.trace, v.why); }, [autoInvestigate, busy, proposal, project]);
  useEffect(() => { (async () => {
    if (!verify || busy || proposal || changing.current || !project) return;
    const v = verify; setVerify(null);
    const cost = v.usd ? ` · US$${v.usd.toFixed(4)}` : '', line = v.report ? reportLine(v.report) : null;
    // AI disagreed with values the engineer or the drawing set: those values are kept; the disagreement is reported
    if (v.plan.conflicts?.length) say({ role: 'checker', text: `AI disagreed with ${v.plan.conflicts.length} value${v.plan.conflicts.length > 1 ? 's' : ''} you or the drawing set; they were kept.`, tip: v.plan.conflicts.slice(0, 12).map((c) => { const sp = project.building.spaces.find((x) => x.id === c.room); return `${sp ? sp.number || sp.name : c.room}: ${c.field} ${c.current} kept (AI suggested ${c.proposed}: ${c.reason})`; }).join('\n') });
    const lookDone = (why) => { const tr = verifyRun.current?.trace; if (!v.looked && tr?.rows.find((x) => x.id === 'look')?.status === 'pending') tr.set('look', 'skipped', why); };
    if (v.failed && !v.plan.auto.length && !v.plan.ask.length && !v.plan.merges.length) { lookDone('the classification check stopped'); if (!wf.current?.stop) say({ role: 'checker', text: 'Background AI check stopped: ' + v.failed + ' The model is unchanged.' }); return; }
    if (revisionOf(project) !== v.revision) { lookDone('the model changed while AI was checking it'); say({ role: 'checker', text: 'The model changed while AI was checking it, so its suggestions were not applied. Your changes are kept.' }); return; }
    const { auto, ask, merges } = v.plan;
    if (auto.length) {
      // judged by the result of the edit (the undo history keeps 20 steps, so its length stops growing in a long session)
      const ok = await edit((a) => { a.ai = applyPlan(a, { ...v.plan, merges: [] }).ai; }, '');
      if (ok === true) say({ role: 'ai', text: `${v.looked ? `AI looked at the drawing for ${v.count} rooms` : `AI checked ${v.count} rooms`}.`, proposals: [], short: `${plural(auto.length, 'room value')} filled in by AI.`, done: v2 ? 'Shown as AI inferred until you accept or change them.' : `Applied ${auto.length} names and categories as AI-inferred values (shown as AI inferred until you accept or change them); the model was recalculated.`, undoAt: history.current.past.length });
    }
    // unsure names and categories, and every merge (it changes room geometry), wait for the engineer
    const props = [
      ...ask.map((x, i) => ({ id: 'va' + i, role: 'assistant', kind: 'set-property', targets: [x.room], evidence: [], consequential: false, reason: x.decision.reason, change: Object.fromEntries(Object.entries({ name: x.decision.option === 'name' ? x.decision.name : undefined, category: x.decision.category, conditioning: x.decision.conditioning }).filter(([, y]) => y)) })),
      ...merges.map((x, i) => ({ id: 'vm' + i, merge: i, kind: 'merge', targets: [project.building.spaces.find((s) => s.source.file + '|' + s.source.entity === x.rooms[0])?.id].filter(Boolean), evidence: [], reason: x.reason, change: { 'merge with': (() => { const o = project.building.spaces.find((s) => s.source.file + '|' + s.source.entity === x.rooms[1]); return o ? [o.number, o.name].filter(Boolean).join(' ') : 'neighbour'; })() } })),
    ].filter((x) => x.targets.length && Object.keys(x.change).length);
    if (props.length) say({ role: 'ai', text: `AI suggests ${props.length} more change${props.length > 1 ? 's' : ''} it was not sure enough to apply${auto.length ? '' : cost}. Tick the ones to apply.`, tip: auto.length ? undefined : line?.tip, proposals: props, verify: v.plan });
    // "no change needed" only when every queued room was actually decided; otherwise the open rooms are stated
    else if (!auto.length) { const S = v.report?.states, all = S && S.verified + S.cached === v.report.items && !v.report.deferred; say({ hidden: !ask.length && !merges.length, role: 'checker', text: `${line ? line.text : `AI checked ${v.count} rooms`}${cost}${all ? ': no change needed' : ''}.`, tip: line?.tip }); }
    if (v.report?.deferred && verifyRun.current?.next !== undefined) say({ role: 'checker', text: `${v.report.deferred} more room${v.report.deferred > 1 ? 's wait' : ' waits'} for the next AI check (per-run limit).`, resume: true });
    // rooms the agent could only decide from the drawing: a picture is sent only if the engineer allows it here
    if (!v.looked) { const tr = verifyRun.current?.trace;
      if (v.plan.views?.length && ai.consent === true && !wf.current?.stop) void lookAi(v.plan.views).catch(() => tr?.set('look', 'failed', 'the drawing pictures could not be sent'));
      else tr?.set('look', 'skipped', v.plan.views?.length ? (wf.current?.stop ? stopWhy(wf.current) : 'AI off for this project') : 'every reviewed room was decided from room data'); }
  })(); }, [verify, busy, proposal, project]);
  // drawing units are the one answer that changes the geometry itself: the drawings are read again at the new scale
  async function setUnits(unit, fileList) {
    if (!bufs.current.length) { say({ role: 'checker', text: 'Changing the drawing units re-reads the drawings, which are not part of a saved project. Start a new import with the drawings to change the units.', error: true }); return; }
    setBusy('Re-reading drawings at the new scale…');
    const before = project ? outstanding(project) : [];
    try {
      const sc = { ...scales }; for (const f of fileList) sc[f] = unit;
      // (the sheet reading is in the old scale's image coordinates, so only conventions and schedules are reused)
      let c = await importFiles(bufs.current, sc, {});
      if (lastAi.current) { const base = c; const rr = await interpretFiles(bufs.current, sc, { ai: Object.fromEntries(Object.entries(lastAi.current.ai).map(([k, v]) => [k, { conventions: v.conventions }])), aiSchedule: lastAi.current.aiSchedule, aiOpenings: lastAi.current.aiOpenings, aiLevels: lastAi.current.aiLevels }, base, lastAi.current.decisions || {});
        c = rr.coordinated; baselineRef.current = base; reconcileSay(rr.report); }
      if(!c.rooms.length || c.errors?.length)throw Error('Scale change could not rebuild every drawing. The previous model is retained.');
      const a = { ...structuredClone(answers), unitsConfirmed: true };
      say({ role: 'user', text: `Drawing units: ${UNIT_OPTS.find((u) => u[0] === unit)?.[1].toLowerCase()}.` });
      const r = await rebuild(c, a);
      setScales(sc);setRaw(c);setAnswers(a);history.current={past:[],future:[]};
      say({ role: 'checker', text: 'Drawings read again at the new scale; your other edits are kept. ' + recalcText(before, outstanding(r.project), r.project) });
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }
  async function workspaceMessage(text, role = 'assistant', focus) {
    say({ role: 'user', text });
    if (!(ai.enabled && ai.consent === true) || wf.current?.stop === 'exhausted') return;
    setBusy(role === 'architect' ? 'AI recognition checking labels…' : 'Asking AI…');
    await askAi(text, role, raw, project, focus);
    setBusy('');
  }

  const linked = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('project');
    if (!id || !user || linked.current || phase !== 'upload') return;
    linked.current = true;
    { const u = new URL(location.href); u.searchParams.delete('project'); window.history.replaceState(null, '', u.pathname + u.search); }   // the engine choice stays in the address
    cloudApi.openProject(id).then((o) => openProjectText(o.text, o.row.name + PROJECT_EXT, false, o.row)).catch((e) => say({ role: 'checker', text: e.message, error: true }));
  }, [user?.id]);
  // personal sidebar: projects, recent work, usage and account; overlays the page so the workspace keeps its space
  const [me, setMe] = useState(false);
  useEffect(() => { if (!me || !v2) return; const k = (e) => { if (e.key === 'Escape') { setMe(false); document.querySelector('.bm-ph-burger')?.focus(); } }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [me, v2]);
  const meDrawer = me && <div className="bm-me-wrap" onClick={(e) => { if (e.target === e.currentTarget) setMe(false); }}>
    <aside className="bm-me" aria-label="Your account">
      <div className="bm-me-head"><b>{v2 ? 'Projects and account' : 'Your account'}</b><button type="button" className="bm-link" onClick={() => setMe(false)}>Close</button></div>
      <AccountPanel compact current={cloudRow} onOpen={async (row) => { setMe(false); try { const o = await cloudApi.openProject(row.id); openProjectText(o.text, o.row.name + PROJECT_EXT, false, o.row); } catch (e) { say({ role: 'checker', text: e.message, error: true }); } }} />
      <div className="bm-me-full"><a href="/account/">Open the account page</a> · <a href="/hvac/building-model/samples/ATTRIBUTION.txt" target="_blank" rel="noopener">Sample credits</a></div>
    </aside></div>;
  // left sidebar rail (as in the Claude apps): the projects drawer opens from it, on the upload page and in the workspace
  // menu button only (no sidebar column): top-left of the upload page, first item of the workspace top bar
  const rail = cloudApi.cloudConfigured() && <button type="button" className="bm-burger" aria-expanded={me} aria-label="Projects and account" onClick={() => setMe(!me)} title="Projects, recent work, usage and account">☰</button>;
  const shell = (x, float = true) => <div className="bm-shell">{float && rail}<div className="bm-shell-main">{x}</div></div>;
  const indicator = aiIndicator({ enabled: ai.enabled, allow: ai.allow, consent: phase === 'upload' ? true : ai.consent ?? false, analysing: analysing || /^AI /.test(busy), unavailable: ai.down, exhausted: ai.out, signedIn: !!user?.token });
  // withdrawing stops what is pending (the next AI call is not made) and nothing further is sent for the project
  const toggleConsent = () => { const v = ai.consent !== true; setConsent(v); if (!v) { wf.current?.halt('declined'); runSeq.current++; setAnalysing(false); say({ role: 'checker', text: 'AI turned off for this project. Nothing more is sent; results already applied stay (Undo reverses them). Standard modelling continues.', aiStatus: v2 }); } else { if (wf.current?.stop === 'declined') wf.current.stop = null; say({ role: 'checker', text: 'AI allowed for this project. It is used for your questions and the next Generate model or check.', aiStatus: v2 }); } };
  const open = phase === 'workspace' && project;
  const isSaved = open && cloudRow && savedAs && savedAs.raw === raw && savedAs.answers === answers && savedAs.settings === settings && savedAs.consent === ai.consent;
  const head = { project: open ? cloudRow?.name || project.building.name : '', saved: isSaved ? 'Saved' : open && cloudRow ? 'Unsaved changes' : '', onProjects: cloudApi.cloudConfigured() ? () => setMe(!me) : null, projectsOpen: me, user, signIn: cloudApi.cloudConfigured() ? <SignIn /> : null };
  const header = v2 && <ProductHeader {...head} />;
  if(sheet) return <>{header}{meDrawer}<Calibration sheet={sheet} finish={v=>{call.signal('scale',v);setSheet(null);}}/></>;
  const stopRun = busy.startsWith('Reading drawing') ? () => { if (stopping) call.stopNow(); else { setStopping(true); call.cancel(); } } : null;
  const recheck = () => { if (project && raw) void checkGeometry(project, answers, raw, projectIdOf(raw, cloudRow)).catch(() => say({ role: 'checker', text: 'The geometry check could not run. The model is unchanged.' })); };
  const chat = (
    <Chat onCta={phase !== 'workspace' ? () => generate('', []) : null} msgs={msgs} busy={busy} rooms={project ? new Map(project.building.spaces.map((x) => [x.id, x])) : new Map()} onApply={applyAi} onUndo={undoAi} onResume={resumeAi} onGeometry={applyGeometry} onReconcile={decideRegion} onGeometryAgain={recheck} stopping={stopping} onStop={stopRun}>
      {phase === 'workspace' && project && <OpenItems questions={questions} edit={edit} setUnits={setUnits} disabled={!!busy} onReview={() => setNav({ t: Date.now(), tab: 'assumptions' })} />}
    </Chat>
  );
  // before the model exists: the chat (upload page); sending answers with what the drawings provide, Generate builds
  if (phase !== 'workspace' || !project) return <>{header}{meDrawer}{shell(<Home started={msgs.length > 0} chat={chat} busy={busy} onSend={sendChat} onGenerate={generate} hasFiles={files.length > 0}
    indicator={indicator} mode={mode} setMode={setMode} user={user} account={user || v2 ? null : <SignIn />}
    sample={async (name) => { try { const r = await fetch('/hvac/building-model/samples/' + name); if (!r.ok) throw Error('Sample unavailable'); await sendChat('', [new File([await r.blob()], name)]); } catch (e) { window.alert(e.message); } }} />, !v2)}</>;
  if(proposal)return <>{header}{meDrawer}<Revision proposal={proposal} finish={finishRevision}/></>;
  const cloudProjects = (more) => <CloudProjects user={user} current={cloudRow} getText={() => { snap.current = { raw, answers, settings, consent: ai.consent }; return projectText(); }} originals={bufs.current} onSaved={(row) => { setCloudRow(row); setSavedAs(row ? snap.current : null); if (row) remember({ id: row.id, name: row.name, kind: 'Cloud project' }); }} onOpen={(t, row) => openProjectText(t, row.name + PROJECT_EXT, false, row)} busy={busy} say={say} {...more} />;
  const talk = { msgs, busy, stopping, onStop: stopRun, onUndo: undoAi, onResume: resumeAi, applyGeometry, applyOne, decideRegion, recheck, simulate, stamp: stamp.current, questions, setUnits, uid: raw.uid || cloudRow?.id || '' };
  return <>{meDrawer}{shell(<LookV2.Provider value={v2}><Workspace talk={talk} revise={revise} sources={bufs.current.filter(f=>/\.(dxf|dwg|ifc|gbxml|xml)$/i.test(f.name)&&!bufs.current.some(g=>/\.pdf$/i.test(g.name)))} canUndo={!!history.current.past.length} canRedo={!!history.current.future.length} partial={raw.errors||[]} onSave={saveProject} user={user} head={v2 ? head : null} account={v2 ? (user ? cloudProjects({ trigger: <><Icon n="save" /><span>Save</span></>, toDevice: saveProject }) : null) : user ? cloudProjects() : <SignIn compact />} project={project} chat={chat} msgCount={msgs.length} ai={ai} indicator={indicator} toggleConsent={toggleConsent} onSend={workspaceMessage} edit={edit} answers={answers} settings={settings} say={say} busy={busy} nav={nav} excelInWorker={() => call({ type: 'excel', coordinated: raw, answers, settings, name: project.building.name })} menu={v2 ? null : rail} /></LookV2.Provider>, false)}</>;
}

function interpretation(c, p) {
  const plans = c.sources.filter((s) => s.role === 'plan').length, models = c.sources.filter((s) => s.role === 'model').length, secs = c.sources.filter((s) => s.role === 'section/elevation').length;
  const parts = [];
  const src = [plans && plural(plans, 'plan'), models && plural(models, 'model file'), secs && plural(secs, 'section/elevation')].filter(Boolean).join(', ');
  parts.push(`Read ${src || 'no usable drawing'}: ${c.floors.map((f) => f.name).join(', ') || 'no floors'}; ${plural(c.rooms.length, 'room')}, ${plural(c.openings.filter((o) => o.type === 'window').length, 'window')}, ${plural(c.openings.filter((o) => o.type === 'door').length, 'door')}, ${plural(c.openings.filter((o) => o.type === 'passage').length, 'open passage')}.`);
  const lv = c.floors.filter((f) => f.src.elevation).length;
  if (lv) parts.push(`Levels for ${lv} of ${c.floors.length} floors from ${[...new Set(c.floors.filter((f) => f.src.elevation).map((f) => f.src.elevation.split(':')[0]))].join(', ')}.`);
  if (c.north) parts.push(`True north ${c.north.deg.toFixed(1)}° (${c.north.ref.note || c.north.ref.entity}).`);
  const errs = p ? p.findings.filter((f) => f.severity === 'error') : [];
  if (errs.length) parts.push(`${plural(errs.length, 'drawing issue')} found: ${errs.slice(0, 3).map((f) => f.message).join(' ')}${errs.length > 3 ? ' …' : ''}`);
  return parts.join(' ');
}
function readyText(p) {
  const sm = {rooms:p.building.spaces.length,floors:p.building.floors.length,
    grossArea:{v:p.building.spaces.reduce((sum,s)=>sum+s.floorArea,0)}}, out = outstanding(p);
  const n = (s) => out.filter((o) => o.st === s).length;
  const parts = [n('missing') && plural(n('missing'), 'missing item'), n('conflict') && plural(n('conflict'), 'conflict'), n('assumed') && plural(n('assumed'), 'assumption')].filter(Boolean);
  return `Model generated: ${plural(sm.rooms, 'room')} on ${plural(sm.floors, 'floor')}, room floor area ${fq(sm.grossArea, 1)} m².${parts.length ? ` ${parts.join(', ')} to review in Building › Assumptions.` : ' Every input was found in the drawings.'}`;
}
// what an edit settled, in terms of the register
function recalcText(before, after, p) {
  const keys = new Set(after.map((o) => o.key + o.st));
  const settled = before.filter((o) => !keys.has(o.key + o.st)).length;
  const n = (s) => after.filter((o) => o.st === s).length;
  let t = 'Recalculated.';
  if (settled) t += ` ${plural(settled, 'item')} settled.`;
  const rest = [n('missing') && `${n('missing')} missing`, n('conflict') && `${n('conflict')} conflict${n('conflict') > 1 ? 's' : ''}`, n('assumed') && `${n('assumed')} assumed`].filter(Boolean);
  t += rest.length ? ` Open: ${rest.join(', ')}.` : ' Nothing open.';
  if (requirements(p, 'gbxml').ready) t += ' gbXML export is available.';
  return t;
}

// ---------------- step 1 ----------------
function Home({ started, chat, busy, onSend, onGenerate, hasFiles, indicator, mode, setMode, sample, account, user }) {
  const input = useRef(null), [text, setText] = useState(''), [draft, setDraft] = useState([]);
  const [over, setOver] = useState(false), [need, setNeed] = useState(false);
  // your own drawings and projects need a free account (samples do not); they are still processed in this browser
  const gated = cloudApi.cloudConfigured() && !user;
  const add = (list) => { if (gated) { setNeed(true); return; } const arr = [...list]; setDraft((f) => [...f, ...arr.filter((x) => !f.some((y) => y.name === x.name && y.size === x.size))]); };   // copy first: the FileList empties when the input is reset
  const send = (e) => { e?.preventDefault(); if (busy || (!text.trim() && !draft.length)) return; onSend(text.trim(), draft); setText(''); setDraft([]); };
  const drop = { onDragOver: (e) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); } };
  const box = <div className="bm-box">
    <textarea value={text} onChange={(e) => setText(e.target.value)} rows={started ? 2 : 4} disabled={!!busy}
      placeholder={started ? 'Reply, add drawings or tell what you need' : 'Attach the drawings and tell what you need'} aria-label="Message"
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
    {!!draft.length && <ul className="bm-chips">{draft.map((f) => <li key={f.name + f.size}>{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setDraft((l) => l.filter((x) => x !== f))}>×</button></li>)}</ul>}
    <div className="bm-boxbar">
      <button type="button" className="bm-attach" disabled={!!busy} onClick={() => (gated ? setNeed(true) : input.current.click())} aria-label="Attach drawings">＋ Attach</button>
      <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <span className="bm-formats">DXF · DWG · IFC · gbXML · PDF <Tip text={`DXF: ASCII, one floor per file; rooms as closed polylines on a ROOM/SPACE/AREA layer, or walls the detector can close; windows and doors as blocks; sections with level marks (FFL +3.500) give heights. IFC 2x3/IFC4 with IfcSpace. gbXML 0.37 or later. DWG: AutoCAD 2018 format, converted in your browser with LibreDWG (GPL-3.0). Vector PDF only. A saved project (.oelbm) reopens here. ${IMPORT_HINT}`}/></span>
      <ModePicker ind={indicator} mode={mode} onMode={setMode} up={started} />
      <button type="submit" className="bm-send" disabled={!!busy || (!text.trim() && !draft.length)} aria-label="Send" title="Send (Enter)"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
    </div>
  </div>;
  const gate = gated && need && <div className="bm-gate" role="dialog" aria-label="Sign in to upload"><SignInBox intro="Sign in or create a free account to upload your own drawings and save projects. The samples below work without an account. Your drawings are still read in your browser, not uploaded." /><button type="button" className="bm-link" onClick={() => setNeed(false)}>Not now</button></div>;
  if (!started) return (
    <form className={'bm-upload' + (over ? ' over' : '')} onSubmit={send} {...drop}>
      <div className="bm-uphead"><h1>Upload your architectural drawings.</h1>{account}</div>
      {box}{gate}
      <div className="bm-samples">Try a sample
        {[['Café · DXF','BFP-TP-03-clean.dxf'],['Office · IFC','Office.ifc'],['Suite · PDF','Suite.pdf']].map(([label,name])=><button key={name} type="button" onClick={()=>sample(name)}>{label}</button>)}
      </div>
    </form>);
  return (
    <form className={'bm-convo' + (over ? ' over' : '')} onSubmit={send} {...drop}>
      <div className="bm-convo-list">{chat}</div>
      <div className="bm-convo-compose">{gate}{box}</div>
    </form>);
}

// ---------------- AI status and consent ----------------
const AI_DOT = { active: 'ok', analysing: 'busy', low: 'low', exhausted: 'off', unavailable: 'off', declined: 'off', signin: 'idle', checking: 'idle' };
// the modelling mode, chosen like a model in a chat app: Advanced AI model (AI reads and checks the drawings within the
// allowance) or Standard model (geometry rules only, nothing sent). When AI cannot be used, Advanced is shown disabled
// with the reason, and the dot and hover text keep showing the AI state (analysing, credits low, exhausted, unavailable)
// what the attached drawings provide, under three headings; AI-added points carry an AI tag
// what the drawings provide: a one-line summary, then the three headings, each with its state and the points that
// matter first (missing, then incomplete, then available); AI-added points carry an AI tag
const INV_RANK = { missing: 0, partial: 1, available: 2 };
const INV_ICON = { available: '✓', partial: '!', missing: '✕' };
const INV_STATE = (pts) => (pts.every((p) => p.status === 'available') ? ['ok', 'Complete'] : pts.every((p) => p.status === 'missing') ? ['no', 'Missing'] : ['part', 'Incomplete']);
function InventoryView({ inv }) {
  const all = INV_HEADINGS.flatMap(([h]) => inv[h]);
  const n = (st) => all.filter((p) => p.status === st).length;
  return <div className="bm-inv" data-inv="ready">
    <div className="bm-inv-sum"><span className="ok">{n('available')} available</span>{n('partial') > 0 && <span className="part">{n('partial')} to check</span>}{n('missing') > 0 && <span className="no">{n('missing')} missing</span>}</div>
    {INV_HEADINGS.map(([h, title]) => { const pts = [...inv[h]].sort((a, b) => INV_RANK[a.status] - INV_RANK[b.status]), [k, lab] = INV_STATE(pts); return <section key={h}>
      <h4>{title}<span className={'bm-inv-pill ' + k}>{lab}</span></h4>
      <ul>{pts.map((p, i) => <li key={i} className={'st-' + p.status}><span className="bm-inv-mark" aria-label={p.status}>{INV_ICON[p.status]}</span><span>{p.text}{p.by === 'ai' && <small className="bm-inv-ai" title="Added by the AI check">AI</small>}</span></li>)}</ul>
    </section>; })}
  </div>;
}
const CAN_ADVANCED = ['active', 'low', 'analysing', 'declined'];
function ModePicker({ ind, mode, onMode, up }) {
  const [open, setOpen] = useState(false); const ref = useRef(null);
  useEffect(() => { if (!open) return; const f = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k); return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); }; }, [open]);
  const can = CAN_ADVANCED.includes(ind.state), cur = can && mode === 'advanced' ? 'advanced' : 'standard';
  const extra = cur === 'advanced' && ind.state === 'analysing' ? ' · analysing' : cur === 'advanced' && ind.state === 'low' ? ' · credits low' : '';
  const opts = [['advanced', 'Advanced AI model', can ? 'AI reads the drawings, answers in the chat and checks the model. Drawing texts and plan images are sent to the AI (the files are not). Uses your AI allowance.' : ind.tip],
    ['standard', 'Standard model', 'Geometry rules only. Nothing is sent to the AI service.']];
  return <span className="bm-mode" ref={ref}>
    <button type="button" className="bm-mode-btn" aria-haspopup="listbox" aria-expanded={open} data-ai-state={ind.state} data-mode={cur} title={can ? ind.tip : ind.label + '. ' + ind.tip} onClick={() => setOpen(!open)}>
      <span className={'bm-dot ' + (cur === 'advanced' ? AI_DOT[ind.state] : 'off')} aria-hidden="true" />{cur === 'advanced' ? 'Advanced AI model' : 'Standard model'}{extra}<span className="bm-mode-caret" aria-hidden="true">▾</span></button>
    {open && <ul className={'bm-mode-menu' + (up ? ' up' : '')} role="listbox" aria-label="Modelling mode">{opts.map(([k, l, d]) => <li key={k}>
      <button type="button" role="option" aria-selected={cur === k} disabled={k === 'advanced' && !can} onClick={() => { setOpen(false); onMode(k); }}>
        <span><b>{l}</b><small>{d}</small></span>{cur === k && <span className="bm-mode-tick" aria-hidden="true">✓</span>}</button></li>)}</ul>}
  </span>;
}
// one question per project, before anything is sent to the AI provider
function workflowText(t) {
  const ran = t.rows.filter((r) => r.status === 'ran').length, skipped = t.rows.filter((r) => r.status === 'skipped').length, failed = t.rows.filter((r) => r.status === 'failed').length, pending = t.rows.filter((r) => r.status === 'pending').length;
  return `AI workflow${pending ? ' (in progress)' : ''}: ${ran} stage${ran === 1 ? '' : 's'} ran, ${skipped} skipped${failed ? `, ${failed} failed` : ''}${t.calls ? ` · ${t.calls} AI call${t.calls > 1 ? 's' : ''}, US$${t.usd.toFixed(4)}` : ' · no AI call'}${t.stop ? ` · stopped: ${stopText(t.stop)}` : ''}`;
}

// ---------------- assistant panel ----------------
function Chat({ onCta, msgs, busy, onStop, stopping, children, rooms, onApply, onUndo, onResume, onGeometry, onGeometryAgain, onReconcile }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy]);
  return (
    <div className="bm-chat">
      {msgs.filter((m) => !m.hidden).map((m) => (
        <div key={m.id} className={`bm-msg ${m.role}${m.error ? ' err' : ''}`}>
          {m.role !== 'user' && <span className="bm-who"><i className="bm-av" aria-hidden="true">{m.role === 'ai' ? '✦' : '◇'}</i>{m.role === 'ai' ? 'AI' : 'Model check'}</span>}
          {m.files && <ul className="bm-chips small">{m.files.map((f) => <li key={f}>{f}</li>)}</ul>}
          {m.text && <p>{m.text}{m.tip && <> <Tip text={m.tip} /></>}</p>}
          {m.resume && onResume && <p className="bm-prop-done"><button type="button" className="bm-link" disabled={!!busy} onClick={() => onResume(m)}>Check the next rooms</button></p>}
          {m.errors?.length > 0 && <ul className="bm-errs">{m.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          {m.proposals && <Proposals m={m} rooms={rooms} onApply={onApply} onUndo={onUndo} disabled={!!busy} />}
          {m.reconcile && <ul className="bm-geo">{m.reconcile.map((g, k) => <li key={g.id}><span>{g.label}</span> <Tip text={g.reason} /> {m.decided?.[k] ? <em>{m.decided[k] === 'ai' ? 'AI-assisted reading kept' : 'drawing-only reading kept'}</em> : <><button type="button" className="bm-link" disabled={!!busy || !onReconcile} onClick={() => onReconcile(m, k, 'ai')}>Use AI-assisted</button> <button type="button" className="bm-link" disabled={!!busy || !onReconcile} onClick={() => onReconcile(m, k, 'baseline')}>Keep drawing-only</button></>}</li>)}</ul>}
          {m.geometry && <ul className="bm-geo">{m.geometry.map((g, k) => <li key={k}><span>{g.label}</span> <Tip text={`${g.message} Measured effect: ${g.summary}.${g.by === 'ai' ? ` AI: ${g.reason} (confidence ${Math.round(g.confidence * 100)}%).` : g.by === 'rule' ? ' Code: the only alternative that resolves it without side effects.' : ''}`} /> {m.applied?.[k] ? <em>applied</em> : m.stale ? <em>not current</em> : <button type="button" className="bm-link" disabled={!!busy || !onGeometry} onClick={() => onGeometry(m, k)}>Apply</button>}</li>)}</ul>}
          {m.geometry && m.stale && onGeometryAgain && m.geometry.some((_, k) => !m.applied?.[k]) && <p className="bm-prop-done"><button type="button" className="bm-link" disabled={!!busy} onClick={onGeometryAgain}>Check geometry again</button></p>}
          {m.rejected > 0 && <p className="bm-prop-done">{m.rejected} suggestion(s) failed the code checks and were dropped.</p>}
          {m.inventory && <InventoryView inv={m.inventory} />}
          {m.pending && <p className="bm-pending">{m.pending}</p>}
          {m.cta && onCta && <div className="bm-cta"><button type="button" className="bm-primary" disabled={!!busy} onClick={onCta}>Generate model</button><span>Missing items are assumed as listed. You can still add drawings or tell more first.</span></div>}
          {m.table && <table className="bm-mini"><tbody>{m.table.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>}
        </div>
      ))}
      {children}
      {busy && <div className="bm-busy">{busy}{onStop && <> <button type="button" className="bm-link" onClick={onStop} title={stopping ? 'Stops the drawing being read now; nothing from this import is kept' : 'Stops after the drawing being read; drawings already read are kept'}>{stopping ? 'Stop now' : 'Stop'}</button></>}</div>}
      <div ref={end} />
    </div>
  );
}

// Open items: compact rows, none required. The model is complete without answering any of them.
function OpenItems({ questions, edit, setUnits, disabled, onReview }) {
  const [units, setU] = useState(0.001);
  const [north, setN] = useState('');
  if (!questions.length) return null;
  return (
    <div className="bm-open">
      {questions.map((q) => (
        <div key={q.kind} className="bm-oi">
          <span className="bm-oit">{q.kind === 'units' ? 'Drawing units' : q.kind === 'north' ? 'True north' : plural(q.count, 'assumption')} <Tip text={`${q.text}${q.tip ? ' ' + q.tip : ''} Affects: ${q.affects}.`} /></span>
          {q.kind === 'units' && <><select value={units} onChange={(e) => setU(+e.target.value)} aria-label="Drawing units">{UNIT_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><button type="button" className="bm-tool" disabled={disabled} onClick={() => setUnits(units, q.files || [])}>Apply</button></>}
          {q.kind === 'north' && <form className="bm-oif" onSubmit={(e) => { e.preventDefault(); const n = num(north); if (n !== undefined) edit((a) => { a.north = ((n % 360) + 360) % 360; }, `True north ${n}° clockwise from plan up.`); }}>
            <input inputMode="decimal" value={north} onChange={(e) => setN(e.target.value)} aria-label="True north, degrees clockwise from plan up" /> °<button className="bm-tool" disabled={disabled || num(north) === undefined}>Apply</button></form>}
          {q.kind === 'assumptions' && <button type="button" className="bm-tool" onClick={onReview}>Review</button>}
        </div>
      ))}
    </div>
  );
}

// ---------------- AI allowance ----------------
// The user's own allowance, shown quietly; a discreet warning when low and a clear message when used up.
// Deterministic work (reading, schedules, checks, edits, exports) never depends on it.
export function Allowance({ a, signedIn }) {
  const q = Math.max(0, a.quick.limit - a.quick.used), adv = Math.max(0, a.advanced.limit - a.advanced.used);
  const tip = `Questions renew daily at 00:00 UTC (in ${until(a.resets?.daily)}); the monthly allowance renews on ${new Date(a.resets?.monthly).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}. Reading drawings, schedules, checks, edits and exports never use it.`;
  if (a.state === 'exhausted') return <p className="bm-allow out" role="status">{a.paused ? 'AI is paused while the monthly budget is checked.' : a.month.usedPct >= 100 ? `Your monthly AI allowance is used up; it renews on ${new Date(a.resets?.monthly).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}.` : `Today's AI questions are used up; they renew in ${until(a.resets?.daily)}.`} Everything else keeps working. <Tip text={tip} /></p>;
  return <p className={'bm-allow' + (a.state === 'low' ? ' low' : '')}>
    {a.state === 'low' ? 'AI allowance running low: ' : 'AI today: '}{q} of {a.quick.limit} questions left{a.advanced.limit ? ` · ${adv} of ${a.advanced.limit} label checks` : ''} · month {a.month.usedPct} % used <Tip text={tip} />
    {!signedIn && <span className="bm-allow-more"> Sign in for 100 questions and label checks a day.</span>}
  </p>;
}

// ---------------- workspace ----------------
function Workspace({ talk, menu, head, revise,sources,canUndo,canRedo,partial,onSave,user,account, project, chat, msgCount = 0, ai, indicator, toggleConsent, onSend, edit, answers, settings, say, busy, nav, excelInWorker }) {
  const p = project;
  const [sel, setSel] = useState({ type: 'building' });
  const [visited,setVisited]=useState(null);
  const replaceInput=useRef(null), replaceName=useRef('');
  const [assistant,setAssistant]=useState(()=>localStorage.getItem('bm-assist-open')!=='0');
  const [leftTab,setLeftTab]=useState('chat');
  const [assistW,setAssistW]=useState(()=>{const w=+localStorage.getItem('bm-assist-w');return w>=260&&w<=900?w:head?272:360;});
  const seen=useRef(msgCount);
  if(assistant) seen.current=msgCount;
  const unread=Math.max(0,msgCount-seen.current);
  useEffect(()=>{localStorage.setItem('bm-assist-open',assistant?'1':'0');},[assistant]);
  const gripAssist=(e)=>{
    e.preventDefault(); const x0=e.clientX,w0=assistW,el=e.currentTarget; el.setPointerCapture?.(e.pointerId);
    const mv=(ev)=>setAssistW(Math.round(Math.max(260,Math.min(Math.min(900,window.innerWidth*0.6),w0+(ev.clientX-x0)))));
    const up=()=>{el.removeEventListener('pointermove',mv);el.removeEventListener('pointerup',up);setAssistW((w)=>{localStorage.setItem('bm-assist-w',String(w));return w;});window.dispatchEvent(new Event(VIEWER_RESIZE));};
    el.addEventListener('pointermove',mv);el.addEventListener('pointerup',up);
  };
  // assistant status: what the button and the panel show
  const aiState=[AI_DOT[indicator.state],indicator.label];
  const canAsk=ai.consent===true&&['active','low','analysing'].includes(indicator.state);
  const [treeWidth,setTreeWidth]=useState(18);
  const [checks,setChecks]=useState(false);
  const issues=new Map();
  for(const f of p.findings) if(f.severity!=='info' && !f.resolved){
    if(!issues.has(f.code)) issues.set(f.code,[]);
    issues.get(f.code).push(f);
  }
  // independent geometry checks (floor alignment, areas belonging to no room, shafts between storeys, matching walls):
  // computed when Model Check is opened
  // independent checks: geometry (storeys, coverage, shafts) and the thermal model invariants (closure, both sides of each
  // partition, floor/top/wall conservation, openings, shell volume, orientation, exterior walls, slab registration)
  const v2=!!head, [page,setPage]=useState(''), [idle,setIdle]=useState(null);
  useEffect(()=>{if(!v2||p.building.spaces.length>1500)return;const t=setTimeout(()=>setIdle(p),250);return()=>clearTimeout(t);},[p]);
  const wantGeo=v2?page==='checks'||idle===p:checks;
  const geo=useMemo(()=>{if(!wantGeo)return null;try{const g=geometryChecks(p);let t=[];try{t=thermalFindings(p);}catch{}return {...g,findings:[...g.findings,...t]};}catch{return null;}},[p,wantGeo]);
  const geoSeen=useRef(null);if(geo)geoSeen.current=geo;const geoNow=geo||(v2?geoSeen.current:null);   // the last result stays on screen while the next is calculated
  const GEO_TITLE={'floor-alignment':'Storeys not lined up',uncovered:'Area in no room','vertical-continuity':'Shaft or stair not continuous','adjacency-reciprocity':'Wall seen from one side only','exterior-faces-room':'External wall facing a room','roof-covered':'Roof over a room below a storey',...Object.fromEntries(Object.entries(THERMAL_TITLE).map(([k,v])=>['thermal-'+k,'Thermal model: '+v]))};
  const geoGroups=new Map();for(const g of geoNow?.findings||[]){if(g.severity==='info'&&g.code==='adjacency-reciprocity')continue;if(!geoGroups.has(g.code))geoGroups.set(g.code,[]);geoGroups.get(g.code).push(g);}
  const floorIdOf=(name)=>p.building.floors.find(f=>f.name===name)?.id;
  const showGeo=(g)=>{setGeoMark({floorId:g.floorId,ring:g.ring,label:g.text});openFloor(g.floorId);setView('drawing');};
  const addUncovered=(g)=>{setGeoMark(null);edit(a=>{(a.edits||=[]).push({op:'add',room:g.floorId+'|added-'+Date.now().toString(36),floorKey:g.floorId,ring:g.ring,t:Date.now()});},'Room added over '+g.value+' m² no room covered on '+g.floor+'.');};
  const decideAlign=(keys,v)=>edit(a=>{a.alignment={...(a.alignment||{})};for(const k of keys)a.alignment[k]=v;},v==='confirmed'?'Floor alignment confirmed.':'Floor kept as drawn (alignment undone).');
  const incomplete=()=>partial.length>0&&!window.confirm('Preliminary export. Some drawings were not processed.\n'+partial.join('\n')+'\nExport completed rooms only?');
  const views=useRef(new Map());
  const camera=useRef(null);   // 3D camera kept across tab switches and when the viewer moves between windows
  const [bTab, setBTab] = useState('floors');
  // building / floor / room details open in floating windows; which are open is kept
  const [wins, setWins] = useState(() => { try { return JSON.parse(localStorage.getItem('bm-wins')) || {}; } catch { return {}; } });
  const setWin = (k) => (v) => setWins((o) => { const n = { ...o, [k]: v }; try { localStorage.setItem('bm-wins', JSON.stringify(n)); } catch { /* private mode */ } return n; });
  const [surf, setSurf] = useState(null);
  const [hi, setHi] = useState(null);
  const [geoMark, setGeoMark] = useState(null);       // geometry finding outlined on the plan (Model Check → Show)                 // room highlighted from the floor schedule
  const [planFloor, setPlanFloor] = useState(null);
  const [open, setOpen] = useState(() => new Set(['B', ...p.building.floors.slice(0,p.building.spaces.length>300?1:undefined).map((f) => f.id)]));
  const [view, setView] = useState('drawing');
  const [text, setText] = useState('');
  const space = sel.type === 'space' ? p.building.spaces.find((s) => s.id === sel.id) : null;
  const floorId = space?.floorId || (sel.type === 'floor' ? sel.id : planFloor || p.building.floors[0]?.id);
  const gb = useMemo(()=>requirements(p,'gbxml'),[p]);
  const out = useMemo(()=>outstanding(p),[p]);
  const cnt = (s) => out.filter((o) => o.st === s).length;
  useEffect(() => { if (sel.type === 'space' && !space) setSel({ type: 'building' }); }, [p]);
  // fetch the 3D viewer and three.js while the engineer reviews the plan, so the model view opens without waiting
  useEffect(() => { if (!p) return; const go = () => loadModelView().then((m) => m.preloadThree?.()).catch(() => {}); const id = window.requestIdleCallback ? requestIdleCallback(go, { timeout: 4000 }) : setTimeout(go, 1500); return () => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id)); }, [!!p]);
  useEffect(() => { if (nav) { setSel({ type: 'building' }); setBTab(nav.tab); setWin('building')(true); } }, [nav]);
  const pickSpace = (id) => { const f=p.building.spaces.find(r=>r.id===id)?.floorId;setOpen(o=>new Set([...o,'B',f]));setPlanFloor(f);setSel({ type: 'space', id }); setSurf(null); };
  const openFloor = (id) => { setVisited(id);setSurf(null);setPlanFloor(id);setSel({ type: 'floor', id }); setHi(null); setOpen((s) => new Set([...s, id])); };
  // the details open in floating windows; the strip above the drawing keeps a fixed height
  const main = useRef(null);
  const pickSurface = (spaceId, sid) => { setSel({ type: 'space', id: spaceId }); setSurf(sid); };
  // the AI gets what is selected (floor name, room, surface kind and size): never coordinates
  const focus = () => {
    const s = surf && space?.surfaces.find((x) => x.id === surf);
    return { floor: p.building.floors.find((f) => f.id === floorId)?.name || '', room: space?.id || '',
      surface: s ? `${s.boundary} ${s.kind}, net ${s.netArea.toFixed(1)} m², azimuth ${Math.round(s.azimuth)}°${s.openings.length ? `, ${s.openings.length} openings` : ''}` : '' };
  };
  const send = (q, role) => onSend(q, role, focus());
  // in the floor schedule a click in the drawing highlights the row; elsewhere it opens the room
  const planPick = (id) => (sel.type === 'floor' && (!v2 || wins.floor) ? setHi(id) : pickSpace(id));

  async function exportExcel() {
    if(incomplete())return;
    // written in the worker (the page stays responsive); on the page only if the worker cannot
    say({ role: 'checker', text: 'Preparing the Excel schedule…' });
    let buf = excelInWorker ? (await excelInWorker().catch(() => null))?.buf : null;
    if (!buf) {
      const ExcelJS = (await import('exceljs/dist/exceljs.min.js')).default;
      const { buildWorkbook } = await import('../../lib/bm/excel');
      buf = await buildWorkbook(ExcelJS, p, { transfer: exportGbxml(p).notes, answers }).xlsx.writeBuffer();
    }
    download('building-envelope-schedule.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    say({ role: 'checker', text: `Excel exported: ${plural(p.building.spaces.length, 'room')}, ${plural(p.building.spaces.reduce((s, x) => s + x.surfaces.length, 0), 'room-side surface')}.${out.length ? ` ${plural(out.length, 'open item')} in the "Assumptions register" sheet; assumed cells yellow, missing amber, conflicts red.` : ' Nothing is open.'}` });
  }
  async function exportXml() {
    if(incomplete())return;
    if (!gb.ready) { say({ role: 'checker', text: 'gbXML waits for the following (assumed values do not block it). The Excel schedule can be exported meanwhile.', table: gb.blockers.slice(0, 12).map((b) => [b]), error: true }); return; }
    const g = exportGbxml(p), v = verifyRoundTrip(p, g.xml);
    if (!v.ok) { say({ role: 'checker', text: 'gbXML not exported: the read-back check did not reproduce the model quantities.', table: v.rows.map((r) => [r.check, f2(r.model), f2(r.gbxml)]), error: true }); return; }
    // independent checks of the written file: geometry and references (own reader), then the official schema
    const geo = checkGbxml(g.xml);
    if (!geo.ok) { say({ role: 'checker', text: `gbXML not exported: the independent geometry check found ${plural(geo.errors.length, 'problem')} in the written file. Correct the rooms involved (Model Check) and export again.`, table: geo.errors.slice(0, 12).map((e) => [e]), error: true }); return; }
    say({ role: 'checker', text: 'Checking the gbXML file against the official gbXML schema…' });
    const { validateSchema, groupErrors } = await import('../../lib/bm/gbxml-validate');
    const sc = await validateSchema(g.xml).catch((e) => ({ ran: false, errors: [], why: e.message }));
    if (sc.ran && sc.errors.length) { say({ role: 'checker', text: `gbXML not exported: the file breaks the gbXML schema in ${plural(sc.errors.length, 'place')}. This is a fault in the export, not in your drawing; please report it.`, table: groupErrors(sc.errors).slice(0, 10).map((e) => [e]), error: true }); return; }
    download('building-model.xml', g.xml, 'application/xml');
    const schemaNote = sc.ran ? ' Valid against the official gbXML schema (release 7.03, version 0.37); independent geometry check passed.' : ` Independent geometry check passed; the schema check could not run (${sc.why}), so validate the file in the receiving software.`;
    const nA = cnt('assumed');
    say({ role: 'checker', text: `gbXML 0.37 exported: ${plural(g.surfaces, 'surface')}, ${plural(g.openings, 'opening')}. Read-back check passed (rooms, areas, volumes, envelope, openings).${schemaNote}${nA ? ` Includes ${plural(nA, 'unconfirmed assumption')} (Building › Assumptions).` : ''} Import into HAP, IES VE or TRACE 3D Plus and confirm there; not transferred or interpreted differently:`, table: g.notes.map((n) => [n.item, n.detail]) });
  }
  const toggle = (k) => setOpen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const pickReplacement = (name) => { replaceName.current = name; replaceInput.current.click(); };
  // what needs the engineer's attention: in the toolbar (V1) or at the end of the selection strip (V2)
  const review = <>
    <button aria-expanded={checks} onClick={()=>setChecks(!checks)}>Model Check ({issues.size+geoGroups.size})</button>
    {partial.length>0&&<button className="bm-issues" onClick={()=>setAssistant(true)}>Partial import</button>}</>;
  const openItems = out.length > 0 && <button type="button" className={'bm-outst' + (cnt('missing') || cnt('conflict') ? ' warn' : '')} onClick={() => { setSel({ type: 'building' }); setBTab('assumptions'); setWin('building')(true); }} title="Open the assumptions register">
            {[cnt('missing') && `${cnt('missing')} missing`, cnt('conflict') && `${cnt('conflict')} conflict${cnt('conflict') > 1 ? 's' : ''}`, cnt('assumed') && `${cnt('assumed')} assumed`].filter(Boolean).join(' · ')}</button>;
  const replaceFile = <input hidden ref={replaceInput} type="file" onChange={e=>{const file=e.target.files[0];e.target.value='';revise(replaceName.current,file);}}/>;
  const gbTitle = gb.ready ? '' : 'Needs: ' + gb.blockers.join(' ');
  const findings = <>
          {issues.size===0 && geoGroups.size===0 && <span>No open findings</span>}
          {[...issues].map(([code,list])=><details key={code} open={code==='plans-aligned-by-cores'}><summary>{code==='plans-aligned-by-cores'?'Storeys moved onto a shared origin':code.replaceAll('-',' ')} ({list.length})</summary>
          {list.map(x=><div key={x.id}>{x.message} {code==='plans-aligned-by-cores'&&x.floorKeys?.length>0&&<span className="bm-geo-act"><button className="bm-link" onClick={()=>{openFloor(x.floorKeys[0]);setView('drawing');}}>Show</button><button className="bm-link" disabled={!!busy} onClick={()=>decideAlign(x.floorKeys,'confirmed')}>Confirm alignment</button><button className="bm-link" disabled={!!busy} onClick={()=>decideAlign(x.floorKeys,'as-drawn')}>Keep as drawn</button><Tip text="Confirm keeps the storey moved so its stairs, lifts and shafts sit above the ones below. Keep as drawn puts it back where the drawing has it. Either choice can be undone with Undo."/></span>} {x.spaceIds?.map(id=><button className="bm-link" key={id} onClick={()=>{pickSpace(id);setSurf(x.surfaceIds?.[0]);setView('drawing');if(!v2)setChecks(false);}}>Locate {p.building.spaces.find(s=>s.id===id)?.number}</button>)}</div>)}</details>)}
          {[...geoGroups].map(([code,list])=><details key={'g-'+code}><summary>{GEO_TITLE[code]||code} ({list.length}) <Tip text="Independent geometry check, separate from how rooms were classified. Nothing is changed until you act."/></summary>
          {list.slice(0,40).map((g,i)=><div key={i}>{g.text} {g.ring&&g.floorId?<span className="bm-geo-act"><button className="bm-link" onClick={()=>showGeo(g)}>Show</button><button className="bm-link" disabled={!!busy} onClick={()=>addUncovered(g)}>Add as room</button><Tip text="Show outlines the area on the plan. Add as room makes it a room (unnamed, to be identified); Undo removes it again. If the area is a wall, void or courtyard, leave it."/></span>:g.spaceIds?.length?g.spaceIds.slice(0,4).map(id=><button className="bm-link" key={id} onClick={()=>{pickSpace(id);setView('drawing');if(!v2)setChecks(false);}}>Locate {p.building.spaces.find(s=>s.id===id)?.number||'room'}</button>):g.floor&&floorIdOf(g.floor)&&<button className="bm-link" onClick={()=>{openFloor(floorIdOf(g.floor));setView('drawing');if(!v2)setChecks(false);}}>Show floor</button>}</div>)}</details>)}
  </>;
  // ---- V2 workspace: correction cards, preview on the plan, toolbar and sidebar ----
  const reg = useMemo(() => (v2 ? register(p) : []), [p]), rev = useMemo(() => (v2 ? revisionOf(p) : ''), [p]);
  const byRoom = useMemo(() => new Map(p.building.spaces.map((x) => [x.id, x])), [p]);
  const [show, setShow] = useState({ mode: 'both', fills: true, labels: true, walls: false }), [oneFloor, setOneFloor] = useState(false);
  const [last, setLast] = useState(null), want = useRef(''), now = useRef(null);
  now.current = { ...talk, edit };   // the cards are kept between renders; what they run is always the present handler
  const nChecks = [...issues.values(), ...geoGroups.values()].reduce((n, l) => n + l.length, 0) + partial.length;
  const onFloor = (fl, rooms) => rooms.filter((s) => s.floorId === fl);
  const cards = useMemo(() => {
    if (!v2) return [];
    const out = [], added = [];
    for (const m of talk.msgs) {
      (m.geometry || []).forEach((g, k) => {
        if (m.revision !== rev || geometryApplied(g, answers)) return;
        const add = g.change.edits?.find((e) => e.op === 'add'); if (add) added.push(add.ring);
        out.push({ id: m.id + ':' + k, ...describeGeometry(g, add ? nearestRoom(add.ring, onFloor(add.floorKey, p.building.spaces)) : ''), change: g.change, apply: () => now.current.applyGeometry(m, k, { sure: true }),
          detail: `${g.message} Effect: ${g.summary}.${g.by === 'ai' ? ` AI: ${g.reason} (confidence ${Math.round(g.confidence * 100)}%).` : ''}` });
      });
      if (!m.done) (m.proposals || []).forEach((q) => {
        const merge = m.verify && q.kind === 'merge' ? m.verify.merges[q.merge] : null;
        if (merge ? answers.edits?.some((e) => e.op === 'merge' && merge.rooms.every((r) => e.rooms.includes(r))) : valuesApplied(q, byRoom)) return;
        if (!q.targets.some((id) => byRoom.has(id)) || (!m.verify && q.revision !== rev && !m.carry?.includes(rev))) return;
        out.push({ id: m.id + ':' + q.id, ...describeValues(q, byRoom), detail: q.reason, rooms: q.targets, keys: merge?.rooms, apply: () => now.current.applyOne(m, q.id) });
      });
      (m.reconcile || []).forEach((g, k) => {
        if (m.decided?.[k]) return;
        out.push({ id: m.id + ':r' + k, title: 'Two readings of the drawing differ', text: g.label.split(' · ')[0], detail: g.reason, box: g.box, floorId: g.floorKey, options: [['Use AI-assisted', () => now.current.decideRegion(m, k, 'ai')], ['Keep drawing-only', () => now.current.decideRegion(m, k, 'baseline')]] });
      });
    }
    const label = (x) => [x.number, x.rawName || (x.name || '').replace(/^Unidentified space.*/, '')].filter(Boolean).join(' ');
    for (const x of p.building.spaces) {
      if (x.maybeShower) { const b = p.building.spaces.find((y) => y.source.file + '|' + y.source.entity === x.maybeShower);
        if (b) out.push({ id: 's:' + x.id, title: 'Join shower to ' + (label(b) || 'the bathroom'), text: `${label(x)} · ${x.floorArea.toFixed(1)} m²`, detail: 'Only a line (a screen or a tray edge) separates this small area from the bathroom. Dismiss it if it is a shaft or a room of its own.', rooms: [b.id, x.id],
          apply: () => now.current.edit((a) => { (a.edits ||= []).push({ op: 'merge', rooms: [x.maybeShower, x.source.file + '|' + x.source.entity], t: Date.now() }); }, `${label(x)} joined with ${label(b)}.`, undefined, { sure: true }) }); }
      if (x.maybeOutdoor) out.push({ id: 'o:' + x.id, title: 'Outdoor area?', text: `${label(x)} · ${x.floorArea.toFixed(1)} m²`, detail: `${x.maybeOutdoor[0].toUpperCase() + x.maybeOutdoor.slice(1)}. Apply makes it an outdoor area: the walls facing it become external walls. Dismiss it if it is a room.`, rooms: [x.id],
        apply: () => now.current.edit((a) => { a.spaces[x.id] = { ...(a.spaces[x.id] || {}), type: 'none-outdoor', category: 'outdoor' }; }, `${label(x)} set as an outdoor area.`, undefined, { sure: true }) });
    }
    for (const g of (geoNow?.findings || []).filter((x) => x.code === 'uncovered' && x.ring && x.floorId).sort((a, b) => b.value - a.value)) {
      if (added.some((r) => sameArea(r, g.ring))) continue;
      const at = nearestRoom(g.ring, onFloor(g.floorId, p.building.spaces));
      out.push({ id: 'u:' + g.floorId + g.ring[0].map((x) => x.toFixed(1)).join(','), title: 'Add missing room', text: `Uncovered area${at ? ' at ' + at : ''} · ${g.value} m²`, detail: 'Enclosed by rooms but belongs to none. Dismiss it if it is a wall, void or courtyard.', ring: g.ring, floorId: g.floorId, wait: !geo,
        apply: () => now.current.edit((a) => { (a.edits ||= []).push({ op: 'add', room: g.floorId + '|added-' + Date.now().toString(36), floorKey: g.floorId, ring: g.ring, t: Date.now() }); }, `Room added over ${g.value} m² on ${g.floor}.`, undefined, { sure: true }) });
    }
    return out;
  }, [v2, talk.msgs, p, answers, geoNow, geo, rev]);
  const openOld = (m) => m.geometry && m.revision !== rev && m.geometry.some((g) => !geometryApplied(g, answers));
  const staleCards = v2 && talk.msgs.some(openOld) && !talk.msgs.some((m) => m.geometry && m.revision === rev);
  const preview = geoMark?.card || '';
  const endPreview = () => { want.current = ''; setGeoMark(null); };
  useEffect(() => { if (v2) endPreview(); }, [p]);   // a change of the model ends the preview made for the earlier one
  // the "applied" row stays while that change is the latest one (the parent's change number tells)
  const applyCard = async (c) => { endPreview(); const ok = await c.apply(); if (ok === true) setLast({ title: c.title }); };
  useEffect(() => { if (last && last.stamp === undefined) setLast({ title: last.title, stamp: talk.stamp }); }, [last]);
  const applied = last && last.stamp === talk.stamp && canUndo ? last : null;
  const previewCard = async (c) => {
    if (preview === c.id || want.current === c.id) { endPreview(); return; }
    want.current = c.id; let mark = null, note = c.text;
    const named = (c.rooms || []).map((id) => byRoom.get(id)).filter(Boolean);
    if (c.keys) for (const x of p.building.spaces) if (c.keys.includes(x.source.file + '|' + x.source.entity) && !named.includes(x)) named.push(x);
    if (named.length) mark = { floorId: named[0].floorId, rings: onFloor(named[0].floorId, named).map((x) => x.rings[0]) };
    else if (c.box) { const [x0, y0, x1, y1] = c.box; mark = { floorId: c.floorId, rings: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] }; }
    else if (c.ring) mark = { floorId: c.floorId, rings: [c.ring] };
    else {
      const d = await talk.simulate(c.change).then((q) => affectedRooms(p, q)).catch(() => null);
      if (want.current !== c.id) return;
      if (!d) { want.current = ''; say({ role: 'checker', text: `${c.title}: this change does not alter a room outline, so there is nothing to show on the plan.`, error: true }); return; }
      const da = d.area[1] - d.area[0]; mark = { floorId: d.floorId, rings: d.rings, gone: d.gone };
      note = `${d.rooms[0]} → ${d.rooms[1]} rooms${Math.abs(da) >= 0.05 ? `, ${da > 0 ? '+' : '−'}${Math.abs(da).toFixed(1)} m²` : ''}`;
    }
    if (floorId !== mark.floorId) openFloor(mark.floorId);
    setView('drawing'); setGeoMark({ ...mark, card: c.id, title: c.title, note, label: c.title });
  };
  const shown = cards.find((c) => c.id === preview);
  const banner = geoMark && v2 ? <div className={'bw-banner' + (shown ? ' pv' : '')} role="status"><b>{shown ? 'Preview' : 'Shown'}</b><span>{shown ? `${geoMark.title} · ${geoMark.note}` : geoMark.label}</span>{shown && !shown.options && <button type="button" className="go" disabled={!!busy} onClick={() => applyCard(shown)}>Apply</button>}<button type="button" onClick={endPreview}>Close</button></div> : null;
  const flr = p.building.floors.find((f) => f.id === floorId), here = onFloor(floorId, p.building.spaces), walls = !!p.architecture?.some((a) => a.floorKey === floorId);
  const flip = (k) => () => setShow((s) => ({ ...s, [k]: !s[k] }));
  const surfs = (() => { const w = surf && space?.surfaces.find((x) => x.id === surf); if (!w || !isOutsideWall(w)) return surf; const f = wallFacing(space), d = f.get(w.id); return space.surfaces.filter((x) => x.boundary === w.boundary && f.get(x.id) === d).map((x) => x.id); })();   // an outside wall is shown whole
  const picked = space?.id || (sel.type === 'floor' ? hi : null);
  const viewer = v2 && <Viewer v2>{(controls) => <>
    <div className="bw-bar">
      <span className="bw-segm" role="tablist" aria-label="View">{[['drawing', 'Plan', 'plan'], ['model', '3D model', 'cube']].map(([v, l, i]) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}><Ico n={i} />{l}</button>)}</span>
      <span className="bw-vr" />
      <Drop icon="floors" text={flr?.name || 'Floor'} label="Floor" title="Floor shown" items={[...p.building.floors.map((f) => [f.id, f.name, { on: f.id === floorId && sel.type !== 'building', run: () => openFloor(f.id) }]),
        ['B', 'Whole building summary', { sep: true, on: sel.type === 'building', run: () => { setSel({ type: 'building' }); setSurf(null); setHi(null); } }]]} />
      <span className="bm-sp" />
      {view === 'drawing' && <Drop icon="overlay" text="Overlay" label="Overlay" title="Drawing and extracted rooms" right items={[['both', 'Both'], ['original', 'Original drawing'], ['extracted', 'Extracted rooms']].map(([k, l]) => [k, l, { on: show.mode === k, run: () => setShow((s) => ({ ...s, mode: k })) }])} />}
      <Drop icon="layers" text="Layers" label="Layers" title="What is shown" right items={view === 'drawing' ? [['fills', 'Conditioning colours', { kind: 'check', on: show.fills, disabled: show.mode === 'original', run: flip('fills') }],
        ['labels', 'Room labels', { kind: 'check', on: show.labels, disabled: show.mode === 'original', run: flip('labels') }],
        ['walls', 'Walls and openings', { kind: 'check', on: show.walls && walls, disabled: !walls, title: walls ? undefined : 'Not available for this drawing', run: flip('walls') }]]
        : [['one', 'Selected floor only', { kind: 'check', on: oneFloor, disabled: p.building.floors.length < 2, run: () => setOneFloor(!oneFloor) }]]} />
      <span className="bw-vr" />{controls}
    </div>
    {view === 'drawing' ? <PlanView v2 show={show} banner={banner} views={views} onCorrection={(op, label) => edit((a) => { (a.edits ||= []).push({ ...op, t: Date.now() }); }, label)} onNorth={(v) => edit((a) => { a.north = v; }, `True north ${v}° clockwise from plan up.`)} project={p} floorId={floorId} selSpace={picked} selSurface={surfs} onPick={planPick} mark={geoMark} />
      : <Suspense fallback={<p className="bm-note">Loading 3D view…</p>}><ModelView v2 project={p} camera={camera} onlyFloor={oneFloor ? floorId : ''} selSpace={picked} selSurface={surfs} onPick={pickSurface} floorOnly={false} /></Suspense>}
    <StatusBar view={view} spaces={here} fills={show.fills && show.mode !== 'original'} hasLines={p.drawing.some((d) => d.floorKey === floorId)} />
  </>}</Viewer>;
  const unitsQ = v2 ? talk.questions.filter((q) => q.kind === 'units') : [];
  const side = v2 && (assistant ? <AssistantPanel tab={leftTab} setTab={setLeftTab} collapse={() => setAssistant(false)}
    grip={<div className="bm-assist-grip" role="separator" aria-orientation="vertical" aria-label="Resize the assistant" tabIndex={0} onPointerDown={gripAssist} onKeyDown={(e) => { if (e.key === 'ArrowRight') setAssistW((w) => Math.min(900, w + 20)); if (e.key === 'ArrowLeft') setAssistW((w) => Math.max(260, w - 20)); }} />}
    tree={{ p, space, open, toggle, pickSpace, openFloor, sel, home: () => setSel({ type: 'building' }) }} scope={talk.uid}
    summary={`${flr?.name || p.building.name} · ${here.reduce((t, s) => t + s.floorArea, 0).toFixed(1)} m²`} partial={partial} checks={findings} nChecks={nChecks} checksReady={!!geoNow || p.building.spaces.length > 1500}
    register={reg} onRegister={() => { setSel({ type: 'building' }); setBTab('assumptions'); setWin('building')(true); }} page={page} setPage={setPage}
    units={unitsQ.length > 0 && <OpenItems questions={unitsQ} edit={edit} setUnits={talk.setUnits} disabled={!!busy} />}
    cards={cards} preview={preview} onPreview={previewCard} onApply={applyCard} stale={staleCards} onRefresh={talk.recheck} applied={applied} onUndoApplied={() => edit(null, 'Undo', 'undo')}
    talk={talk} ai={ai} indicator={indicator} toggleConsent={toggleConsent} canAsk={canAsk} user={user} onSend={send}
    chips={[...(space ? [[`Explain ${space.number || 'this room'}`, `Explain the areas, volume and envelope quantities of room ${space.number} ${space.name || ''}.`]] : []), ['What is open?', 'Summarise the open items and assumptions in this model and what each affects.'], ...(user ? [['Check labels', 'Check room labels and categories.', 'architect']] : [])]} />
    : <PanelRail unread={unread} onOpen={(t) => { setLeftTab(t); setAssistant(true); }} />);
  return (
    <div className={'bm-ws'+(assistant?' bm-assist-on':' bm-wide')} style={{'--tree':treeWidth+'%','--assist':assistW+'px'}}>
      {menu}
      {head && <ProductHeader {...head} save={account || <button type="button" className="bm-ph-btn" aria-label="Save" disabled={!!busy} onClick={onSave} title="Save the project to your device"><Icon n="save" /><span>Save</span></button>}
        actions={{ undo: () => edit(null,'Undo','undo'), redo: () => edit(null,'Redo','redo'), canUndo, canRedo, busy: !!busy, excel: exportExcel, xml: exportXml, xmlTitle: gbTitle, replace: sources.map((f) => [f.name, () => pickReplacement(f.name)]) }} />}
      {head && replaceFile}
      <section className="bm-right">
        {!head && <div className="bm-top">
          {review}
          {space && <button onClick={()=>openFloor(space.floorId)}>← Floor</button>}
          <button disabled={!canUndo||!!busy} onClick={()=>edit(null,'Undo','undo')}>Undo</button>
          <button disabled={!canRedo||!!busy} onClick={()=>edit(null,'Redo','redo')}>Redo</button>
          <span className="bm-sp" />
          {account}
          {openItems}
          {!!sources.length&&<>
            <select aria-label="Replace drawing" disabled={!!busy} value="" onChange={e=>pickReplacement(e.target.value)}>
              <option value="" disabled>Replace drawing…</option>
              {sources.map(f=><option key={f.name} value={f.name}>{f.name}</option>)}
            </select>
            {replaceFile}
          </>}
          <button type="button" disabled={!!busy} onClick={onSave} title="Save the project to your device (extracted geometry, edits, settings; not the drawings). Open it later with ＋ Attach.">Save project</button>
          <button type="button" className="bm-primary" disabled={!!busy} onClick={exportExcel}>Export Building Excel</button>
          <button type="button" className={'bm-primary' + (gb.ready ? '' : ' wait')} disabled={!!busy} onClick={exportXml} title={gbTitle}>Export gbXML</button>
        </div>}
        {checks&&!v2&&<div className="bm-findings">{findings}</div>}
        <div className={'bm-body'+(assistant||v2?' notree':'')}>
          {!assistant&&!v2&&<ModelNavigation {...{p,space,open,toggle,pickSpace,openFloor,sel}} home={()=>setSel({type:'building'})}/>}
          {!assistant&&!v2&&<input className="bm-tree-size" title="Navigation width" aria-label="Navigation width" type="range" min="14" max="35" value={treeWidth} onChange={e=>setTreeWidth(+e.target.value)}/>}
          <div className="bm-main" ref={main}>
            <div className={head?'bm-headrow':'bm-headrow plain'}>
            {head && space && <button type="button" className="bm-back" aria-label="Back to the floor" title="Back to the floor" onClick={()=>openFloor(space.floorId)}><Ico n="left"/></button>}
            <div className="bm-sched room head">
              {sel.type === 'building' && <BuildingPanel p={p} answers={answers} settings={settings} edit={edit} tab={bTab} setTab={setBTab} openFloor={openFloor} pickFloor={setPlanFloor} openSpace={pickSpace} win={!!wins.building} setWin={setWin('building')} />}
              {(sel.type === 'floor'||(space&&visited===floorId)) && <div style={{display:space?'none':'contents'}}><FloorPanel p={p} answers={answers} floorId={floorId} edit={edit} onPick={setHi} onOpen={pickSpace} hi={hi} win={!!wins.floor} setWin={setWin('floor')} /></div>}
              {space && <SpacePanel key={space.id} p={p} answers={answers} s={space} edit={edit} surf={surf} setSurf={setSurf} win={!!wins.room} setWin={setWin('room')} />}
            </div>
            </div>
            {v2 ? viewer : <Viewer>{(controls) => <>
              <div className="bm-tabs" role="tablist">
                {[['drawing', 'Drawing'], ['model', '3D model']].map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{l}</button>)}
                <span className="bm-floorname">{p.building.floors.find((f) => f.id === floorId)?.name}</span>
                {controls}
              </div>
              {view === 'drawing' && <PlanView views={views} onCorrection={(op,label)=>edit(a=>{(a.edits||=[]).push({...op,t:Date.now()});},label)} onNorth={(v) => edit((a) => { a.north = v; }, `True north ${v}° clockwise from plan up.`)} project={p} floorId={floorId} selSpace={space?.id || (sel.type === 'floor' ? hi : null)} selSurface={surf} onPick={planPick} mark={geoMark} />}
              {view === 'model' && <Suspense fallback={<p className="bm-note">Loading 3D view…</p>}><ModelView project={p} camera={camera} selSpace={space?.id || (sel.type === 'floor' ? hi : null)} selSurface={surf} onPick={pickSurface} floorOnly={false} /></Suspense>}
            </>}</Viewer>}
          </div>
        </div>
      </section>
      {v2 ? side : <><aside className="bm-left bm-assist" hidden={!assistant} aria-label="Assistant">
        <div className="bm-assist-grip" role="separator" aria-orientation="vertical" aria-label="Resize the assistant" tabIndex={0} onPointerDown={gripAssist} onKeyDown={(e)=>{if(e.key==='ArrowRight')setAssistW((w)=>Math.min(900,w+20));if(e.key==='ArrowLeft')setAssistW((w)=>Math.max(260,w-20));}}/>
        <div className="bm-assist-head">
          <div className="bm-ltabs" role="tablist" aria-label="Left panel">
            <button type="button" role="tab" aria-selected={leftTab==='chat'} onClick={()=>setLeftTab('chat')}><span className={'bm-dot '+aiState[0]} aria-hidden="true"/>Assistant</button>
            <button type="button" role="tab" aria-selected={leftTab==='rooms'} onClick={()=>setLeftTab('rooms')}>Rooms</button>
          </div>
          <span className="bm-assist-st">{leftTab==='chat'?aiState[1]:''}</span>
          <button type="button" className="bm-link" onClick={()=>setAssistant(false)} title="Hide the panel; the conversation is kept">Hide</button></div>
        {leftTab==='rooms'&&<div className="bm-ltree"><ModelNavigation {...{p,space,open,toggle,pickSpace,openFloor,sel}} home={()=>setSel({type:'building'})}/></div>}
        <div className="bm-lchat" hidden={leftTab!=='chat'}>
        {ai.enabled && ai.allow && <Allowance a={ai.allow} signedIn={!!user} />}
        {chat}
        {canAsk && !busy && <div className="bm-chips-ctx" aria-label="Suggested questions">
          {(space?[[`Explain the quantities of ${space.number}`,`Explain the areas, volume and envelope quantities of room ${space.number} ${space.name||''}.`],[`Check ${space.number} category`,`Check the label and space category of room ${space.number}.`]]:[]).concat([['What is still open?','Summarise the open items and assumptions in this model and what each affects.']]).map(([l,q])=><button key={l} type="button" className="bm-chip" onClick={()=>send(q,'assistant')}>{l}</button>)}
        </div>}
        <form className="bm-compose" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { send(text.trim(), 'assistant'); setText(''); } }}>
          {ai.enabled ? <>
            <ModePicker ind={indicator} up mode={ai.consent === true ? 'advanced' : 'standard'} onMode={(k) => { if ((k === 'advanced') !== (ai.consent === true)) toggleConsent(); }} />
            <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={canAsk ? 'Ask a question or for a change' : indicator.state === 'declined' ? 'Standard model: choose Advanced AI model to ask questions' : indicator.label} disabled={!canAsk || !!busy} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }} />
            <button type="button" className="bm-tool" disabled={!canAsk || !!busy || !user} title={user ? 'The recognition agent checks room labels and categories against the label texts in each room' : 'Sign in to use AI recognition'} onClick={() => send(text.trim() || 'Check room labels and categories.', 'architect')}>Check labels</button>
          </> : ai.enabled === false && <p className="bm-aioff">AI conversation is off. Edit values in the schedules; the model recalculates. <Tip text="The AI service needs the site owner's approval for its running cost. Geometry, classification, schedules, calculations and exports do not depend on it." /></p>}
        </form>
        </div>
      </aside>
      {!assistant && <button type="button" className="bm-fab" onClick={()=>setAssistant(true)} aria-label={'Open the assistant'+(unread?`, ${unread} new`:'')} title={aiState[1]}><span className={'bm-dot '+aiState[0]} aria-hidden="true"/>Assistant · Rooms{unread>0&&<span className="bm-badge">{unread}</span>}</button>}</>}
    </div>
  );
}
