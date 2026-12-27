// Building Model & Area Schedule Generator: upload → workspace at once. Everything the drawings state is processed
// immediately (hierarchy, floors, rooms, schedules, areas, drawing and 3D views); quantities that depend on missing
// information show as missing and say what they wait for. Questions appear one by one in the assistant panel and
// never block the workspace; each answer or schedule edit recalculates the model without re-reading the drawings.
// All drawing processing runs in a browser worker (src/lib/bm/worker.ts); nothing is uploaded. The optional AI step
// (api/bm-ai) receives room names and the user's message only, after explicit consent, and only when the server enables it.
import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { categoryRows, categoryOptions } from '../../lib/bm/questions';
import { emptyAnswers } from '../../lib/bm/build';
import { CONDITIONING_LABEL, DEFAULT_SETTINGS, PROVISIONAL_FTF, STATUS_LABEL, OPENING_LABEL } from '../../lib/bm/types';
import { buildingSummary, roomHeader, surfaceRow, requirements, outstanding, openingArea } from '../../lib/bm/schedule';
import { exportGbxml, verifyRoundTrip } from '../../lib/bm/gbxml';
import { categoryById } from '../../lib/bm/classify';
import PlanView from './PlanView.jsx';
const ModelView = lazy(() => import('./ModelView.jsx'));

const ACCEPT = '.dxf,.ifc,.xml,.gbxml';
const COND_OPTS = ['ac', 'cooling', 'ventilated', 'unconditioned', 'excluded'];
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '–');
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '–');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fq = (x, d = 2) => (x.v === null ? 'missing' : x.v.toFixed(d));   // text form of a quantity for messages

const SAMPLES = [['BFP-TP-01-clean.dxf', 'House'], ['BFP-TP-02-clean.dxf', 'Trades bay'], ['BFP-TP-03-clean.dxf', 'Café'], ['BFP-TP-04-clean.dxf', 'Tiny house']];
const STATUS_TIP = {
  extracted: 'Read from the drawings or model file.',
  calculated: 'Computed from extracted or confirmed values.',
  assumed: 'Uses a default or a proposal (e.g. conditioning from room names). Confirm or change it.',
  missing: 'Not in the drawings and not yet stated. Quantities that depend on it have no value; everything else is calculated.',
  confirmed: 'Stated by you.',
};
const BELOW_OPTS = [['ground', 'Ground contact'], ['unconditioned', 'Unconditioned space (parking, basement)'], ['exterior', 'Outdoor air (exposed floor)'], ['adiabatic', 'Conditioned space not modelled']];
const ABOVE_OPTS = [['exterior', 'Roof (outdoor air)'], ['unconditioned', 'Unconditioned space'], ['adiabatic', 'Conditioned space not modelled']];
const GAPS_OPTS = [['conditioned', 'Conditioned'], ['unconditioned', 'Unconditioned'], ['exterior', 'Open to outdoors']];
const UNIT_OPTS = [[0.001, 'Millimetres'], [0.01, 'Centimetres'], [1, 'Metres'], [0.0254, 'Inches'], [0.3048, 'Feet']];

function Tip({ text }) {
  return <span className="bm-tip" tabIndex={0} role="note" aria-label={text}>ⓘ<span role="tooltip">{text}</span></span>;
}
// a quantity: value and status. Missing is shown as "missing", never as a number; assumed values are marked.
function V({ q, d = 2, unit }) {
  if (!q) return null;
  if (q.v === null) return q.st === 'missing' ? <span className="bm-v missing" title={q.why ? `Missing: ${q.why}` : 'Missing'}>missing</span> : <span>–</span>;
  return <span className={'bm-v ' + q.st} title={q.st === 'assumed' ? `Assumed: ${q.why || 'default'}` : STATUS_LABEL[q.st]}>{q.v.toFixed(d)}{unit && ' ' + unit}</span>;
}
function St({ st }) { return st ? <span className={'bm-st ' + st} title={STATUS_TIP[st]}>{STATUS_LABEL[st]}</span> : null; }
function Legend() {
  return <p className="bm-stlegend">{['extracted', 'calculated', 'assumed', 'missing', 'confirmed'].map((s) => <St key={s} st={s} />)} <Tip text="Every value carries its status. A missing input only affects the quantities that depend on it; they read “missing” until it is stated. Everything else is calculated normally." /></p>;
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function useWorker() {
  const ref = useRef(null), pending = useRef(new Map()), seq = useRef(0);
  useEffect(() => {
    const w = new Worker(new URL('../../lib/bm/worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => { const p = pending.current.get(e.data.id); if (!p) return; pending.current.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.error)); };
    w.onerror = (e) => { for (const [, p] of pending.current) p.rej(new Error(e.message || 'Worker error')); pending.current.clear(); };
    ref.current = w;
    return () => w.terminate();
  }, []);
  return (msg, transfer) => new Promise((res, rej) => { const id = ++seq.current; pending.current.set(id, { res, rej }); ref.current.postMessage({ ...msg, id }, transfer || []); });
}

export default function BuildingModelApp() {
  const call = useWorker();
  const [phase, setPhase] = useState('upload');      // upload | reading | workspace
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [raw, setRaw] = useState(null);
  const [answers, setAnswers] = useState(emptyAnswers());
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [project, setProject] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [ai, setAi] = useState({ enabled: false, consent: false });
  const [scales, setScales] = useState({});
  const bufs = useRef([]);
  const say = (m) => setMsgs((l) => [...l, { id: Math.random().toString(36).slice(2), ...m }]);

  useEffect(() => { fetch('/api/bm-ai/', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { enabled: false })).then((d) => setAi((a) => ({ ...a, enabled: !!d.enabled }))).catch(() => {}); }, []);

  async function importFiles(list, sc = scales) {
    const fs = await Promise.all(list.map(async (f) => ({ name: f.name, buf: f.buf ? f.buf.slice(0) : await f.arrayBuffer() })));
    bufs.current = fs.map((f) => ({ name: f.name, buf: f.buf.slice(0) }));
    const r = await call({ type: 'import', files: fs, scales: sc }, fs.map((f) => f.buf));
    return r.coordinated;
  }
  async function rebuild(c, a, s = settings) {
    const r = await call({ type: 'build', coordinated: c, answers: a, settings: s, name: 'Building 01' });
    setProject(r.project); setQuestions(r.questions);
    return r;
  }

  async function submit(e) {
    e.preventDefault();
    if (!files.length) return;
    setPhase('reading');
    say({ role: 'user', text: note.trim() || '', files: files.map((f) => f.name) });
    setBusy('Reading drawings…');
    try {
      const c = await importFiles(files);
      setRaw(c);
      if (!c.rooms.length) {
        say({ role: 'checker', text: interpretation(c, null), errors: c.errors });
        say({ role: 'checker', text: 'No rooms were found, so no model can be built. DXF plans need room boundaries (closed polylines on a ROOM, SPACE or AREA layer) or walls the detector can close; IFC files need IfcSpace elements; gbXML needs Space geometry.', error: true });
        setBusy(''); return;
      }
      let a = emptyAnswers();
      if (note.trim() && ai.enabled && ai.consent) a = await askAi(note.trim(), c, a, null);
      setBusy('Building model…');
      const r = await rebuild(c, a);
      setAnswers(a);
      say({ role: 'checker', text: interpretation(c, r.project), errors: c.errors });
      say({ role: 'checker', text: readyText(r.project, r.questions) });
      if (note.trim() && !(ai.enabled && ai.consent)) say({ role: 'checker', text: 'Your instructions are kept with the project. AI interpretation is off, so they were not applied automatically.' });
      setPhase('workspace');
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }

  async function askAi(message, c, a, p) {
    try {
      const rooms = (p ? p.building.spaces.map((s) => ({ id: s.id, number: s.number, name: s.name, category: s.category })) : c.rooms.map((r, i) => ({ id: 'r' + i, number: r.number, name: r.name, category: '' })));
      const res = await fetch('/api/bm-ai/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: true, message, rooms, floors: c.floors.map((f) => ({ key: f.key, name: f.name, elevation: f.elevation ?? null, floorToFloor: f.floorToFloor ?? null })), questions: questions.map((q) => q.kind) }) });
      const d = await res.json();
      if (!res.ok) { say({ role: 'checker', text: d.error || 'AI request failed.', error: true }); return a; }
      const out = d.result, na = structuredClone(a);
      for (const f of out.floors || []) { const cur = na.floors[f.key] || {}; for (const k of ['elevation', 'floorToFloor', 'ceilingHeight']) if (f[k] !== null && Number.isFinite(f[k]) && f[k] >= -50 && f[k] < 200) cur[k] = f[k]; na.floors[f.key] = cur; }
      for (const x of out.categoryConditioning || []) if (COND_OPTS.includes(x.conditioning)) na.categories[x.category] = x.conditioning;
      if (p) for (const x of out.roomCategories || []) if (p.building.spaces.some((s) => s.id === x.id)) na.spaces[x.id] = { ...(na.spaces[x.id] || {}), category: x.category };
      if (out.north !== null && Number.isFinite(out.north)) na.north = ((out.north % 360) + 360) % 360;
      for (const k of ['below', 'above', 'gaps']) if (out[k]) na[k] = out[k];
      say({ role: 'ai', text: out.reply });
      return na;
    } catch { say({ role: 'checker', text: 'AI request failed.', error: true }); return a; }
  }

  // every change (an answer, a schedule edit, a setting) recalculates from the coordinated drawings already read:
  // no re-extraction. The note reports which outstanding items were settled and what is now calculated.
  async function edit(fn, label) {
    const a = structuredClone(answers); const s = { ...settings };
    fn(a, s);
    setAnswers(a); setSettings(s);
    setBusy('Recalculating…');
    const before = project ? outstanding(project) : [];
    try {
      const r = await rebuild(raw, a, s);
      if (label) { say({ role: 'user', text: label }); say({ role: 'checker', text: recalcText(before, outstanding(r.project), r.project) }); }
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }
  // drawing units are the one answer that changes the geometry itself: the drawings are read again at the new scale
  async function setUnits(unit, fileList) {
    setBusy('Re-reading drawings at the new scale…');
    const before = project ? outstanding(project) : [];
    try {
      const sc = { ...scales }; for (const f of fileList) sc[f] = unit;
      setScales(sc);
      const c = await importFiles(bufs.current, sc); setRaw(c);
      const a = { ...structuredClone(answers), unitsConfirmed: true }; setAnswers(a);
      say({ role: 'user', text: `Drawing units: ${UNIT_OPTS.find((u) => u[0] === unit)?.[1].toLowerCase()}.` });
      const r = await rebuild(c, a);
      say({ role: 'checker', text: 'Units change the drawing geometry itself, so the drawings were read again at the new scale. Your other answers and edits are kept. ' + recalcText(before, outstanding(r.project), r.project) });
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }
  async function workspaceMessage(text) {
    say({ role: 'user', text });
    if (!(ai.enabled && ai.consent)) return;
    setBusy('Asking AI…');
    const a = await askAi(text, raw, answers, project);
    setAnswers(a);
    await rebuild(raw, a);
    setBusy('');
  }

  if (phase === 'upload') return <Upload files={files} setFiles={setFiles} note={note} setNote={setNote} onSubmit={submit} ai={ai} setAi={setAi} />;
  const chat = (
    <Chat msgs={msgs} busy={busy}>
      {phase === 'workspace' && project && <Questions questions={questions} raw={raw} project={project} answers={answers} edit={edit} setUnits={setUnits} disabled={!!busy} />}
    </Chat>
  );
  if (phase !== 'workspace' || !project) return <div className="bm-chatonly">{chat}</div>;
  return <Workspace project={project} chat={chat} ai={ai} setAi={setAi} onSend={workspaceMessage} edit={edit} answers={answers} settings={settings} say={say} busy={busy} />;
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
function readyText(p, qs) {
  const sm = buildingSummary(p), out = outstanding(p), miss = out.filter((o) => o.st === 'missing');
  let t = `Workspace ready: ${plural(sm.rooms, 'room')} on ${plural(sm.floors, 'floor')}, room floor area ${fq(sm.grossArea, 1)} m².`;
  if (miss.length) t += ` ${plural(miss.length, 'item')} not in the drawings (${miss.map((o) => o.item).slice(0, 4).join('; ')}${miss.length > 4 ? '; …' : ''}); only the quantities that depend on them show as missing.`;
  else t += ' All inputs the model needs were found.';
  if (qs.length) t += ' The questions below can be answered in any order, or later; you can keep working meanwhile.';
  return t;
}
// what an answer settled, in terms of the quantities that are now calculated
function recalcText(before, after, p) {
  const keys = new Set(after.map((o) => o.key + o.st));
  const settled = before.filter((o) => !keys.has(o.key + o.st));
  const rest = after.filter((o) => o.st === 'missing').length;
  const gb = requirements(p, 'gbxml').ready;
  let t = 'Recalculated.';
  if (settled.length) t += ` Now ${settled.some((o) => o.st === 'missing') ? 'calculated' : 'confirmed'}: ${[...new Set(settled.map((o) => o.affects.replace(/; required for gbXML/, '')))].join('; ')}.`;
  t += rest ? ` ${plural(rest, 'item')} still missing.` : ' Nothing is missing.';
  if (gb) t += ' gbXML export is available.';
  return t;
}

// ---------------- step 1 ----------------
function Upload({ files, setFiles, note, setNote, onSubmit, ai, setAi }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const add = (list) => { const arr = [...list]; setFiles((f) => [...f, ...arr.filter((x) => !f.some((y) => y.name === x.name && y.size === x.size))]); };   // copy first: the FileList empties when the input is reset
  return (
    <form className={'bm-upload' + (over ? ' over' : '')} onSubmit={onSubmit}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
      <h1>Upload your architectural drawings.</h1>
      <div className="bm-box">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="Instructions (optional)" aria-label="Instructions (optional)" />
        {!!files.length && <ul className="bm-chips">{files.map((f) => <li key={f.name + f.size}>{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((l) => l.filter((x) => x !== f))}>×</button></li>)}</ul>}
        <div className="bm-boxbar">
          <button type="button" className="bm-attach" onClick={() => input.current.click()} aria-label="Attach drawings">＋ Attach</button>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          <span className="bm-formats">DXF · IFC · gbXML <Tip text="DXF: ASCII, one floor per file; rooms as closed polylines on a ROOM/SPACE/AREA layer, or walls the detector can close; windows and doors as blocks; sections with level marks (FFL +3.500) give heights. IFC 2x3/IFC4 with IfcSpace. gbXML 0.37 or later. Revit: export IFC with rooms, or gbXML. DWG, RVT and PDF are not read." /></span>
          {ai.enabled && <label className="bm-consent"><input type="checkbox" checked={ai.consent} onChange={(e) => setAi({ ...ai, consent: e.target.checked })} /> Use AI <Tip text="Sends room numbers, names and your messages to the AI provider (Anthropic). Drawings and geometry are never sent." /></label>}
          <button type="submit" className="bm-primary" disabled={!files.length}>Submit</button>
        </div>
      </div>
      <p className="bm-privacy">Files are processed in your browser and are not uploaded.</p>
      <p className="bm-samples">Sample plans: {SAMPLES.map(([f, t], i) => <span key={f}>{i ? ' · ' : ''}<a href={'/hvac/building-model/samples/' + f} download>{t}</a></span>)} <Tip text="DXF plans without room boundaries, used in the Phase A benchmark. Big Floor Plans, CC BY 4.0 (bigfloorplans.com). Download, then attach." /></p>
    </form>
  );
}

// ---------------- assistant panel ----------------
function Chat({ msgs, busy, children }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy]);
  return (
    <div className="bm-chat">
      {msgs.map((m) => (
        <div key={m.id} className={`bm-msg ${m.role}${m.error ? ' err' : ''}`}>
          {m.role !== 'user' && <span className="bm-who">{m.role === 'ai' ? 'AI' : 'Model check'}</span>}
          {m.files && <ul className="bm-chips small">{m.files.map((f) => <li key={f}>{f}</li>)}</ul>}
          {m.text && <p>{m.text}</p>}
          {m.errors?.length > 0 && <ul className="bm-errs">{m.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          {m.table && <table className="bm-mini"><tbody>{m.table.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>}
        </div>
      ))}
      {children}
      {busy && <div className="bm-busy">{busy}</div>}
      <div ref={end} />
    </div>
  );
}

function num(v) { if (v === '' || v === undefined || v === null) return undefined; const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) ? x : undefined; }

// Open questions, one card at a time. None is required: "Later" moves a question to the end of the queue and the
// workspace stays fully usable. Each card says which quantities wait for the answer.
function Questions({ questions, raw, project, answers, edit, setUnits, disabled }) {
  const [later, setLater] = useState([]);
  const [hidden, setHidden] = useState(false);
  const order = [...questions.filter((q) => !later.includes(q.kind)), ...later.map((k) => questions.find((q) => q.kind === k)).filter(Boolean)];
  if (!order.length) return null;
  const q = order[0];
  if (hidden) return <div className="bm-qbar"><span>{plural(order.length, 'open question')}</span><button type="button" className="bm-link" onClick={() => setHidden(false)}>Show</button></div>;
  return (
    <div className="bm-msg checker bm-q bm-card" key={q.kind}>
      <span className="bm-who">Open question{order.length > 1 ? ` · 1 of ${order.length}` : ""}</span>
      <QuestionCard q={q} raw={raw} project={project} answers={answers} edit={edit} setUnits={setUnits} disabled={disabled}
        onLater={order.length > 1 ? () => setLater((l) => [...l.filter((k) => k !== q.kind), q.kind]) : null} onHide={() => setHidden(true)} />
    </div>
  );
}
function QuestionCard({ q, raw, project, answers, edit, setUnits, disabled, onLater, onHide }) {
  const [f, setF] = useState(() => ({
    floors: {}, units: 0.001, north: '', below: '', above: '', gaps: '',
    openings: { windowHeight: answers.openings?.windowHeight ?? DEFAULT_SETTINGS.windowHeight, windowSill: answers.openings?.windowSill ?? DEFAULT_SETTINGS.windowSill, doorHeight: answers.openings?.doorHeight ?? DEFAULT_SETTINGS.doorHeight },
  }));
  const rows = useMemo(() => (q.kind === 'conditioning' ? categoryRows(raw, answers) : []), [q.kind, raw]);
  const [map, setMap] = useState(() => Object.fromEntries(rows.map((r) => [r.id, r.proposed])));
  const setFloor = (key, k, v) => setF((s) => ({ ...s, floors: { ...s.floors, [key]: { ...(s.floors[key] || {}), [k]: v } } }));
  const L = { elevation: 'Level', floorToFloor: 'Floor to floor', ceilingHeight: 'Clear ceiling' };

  let ok = true, apply;
  if (q.kind === 'units') apply = () => setUnits(f.units, q.files || []);
  if (q.kind === 'floors') {
    const vals = Object.entries(f.floors).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([kk, x]) => [kk, num(x)]).filter(([, x]) => x !== undefined && x > -100 && x < 500))]).filter(([, v]) => Object.keys(v).length);
    ok = vals.length > 0;
    apply = () => edit((a) => { for (const [k, v] of vals) a.floors[k] = { ...(a.floors[k] || {}), ...v }; },
      vals.map(([k, v]) => `${raw.floors.find((x) => x.key === k)?.name || k}: ${Object.entries(v).map(([kk, x]) => `${L[kk].toLowerCase()} ${x} m`).join(', ')}`).join('; ') + '.');
  }
  if (q.kind === 'north') { const n = num(f.north); ok = n !== undefined; apply = () => edit((a) => { a.north = ((n % 360) + 360) % 360; }, `True north ${n}° clockwise from plan up.`); }
  for (const [k, opts, what] of [['below', BELOW_OPTS, 'Below the lowest floor'], ['above', ABOVE_OPTS, 'Above the top floor'], ['gaps', GAPS_OPTS, 'Undrawn enclosed areas']])
    if (q.kind === k) { ok = !!f[k]; apply = () => edit((a) => { a[k] = f[k]; }, `${what}: ${opts.find((o) => o[0] === f[k])?.[1].toLowerCase()}.`); }
  if (q.kind === 'openings') {
    const o = { windowHeight: num(f.openings.windowHeight), windowSill: num(f.openings.windowSill), doorHeight: num(f.openings.doorHeight) };
    ok = Object.values(o).every((x) => x !== undefined && x >= 0 && x < 20) && o.windowHeight > 0 && o.doorHeight > 0;
    apply = () => edit((a) => { a.openings = o; }, `Windows ${o.windowHeight} m high on a ${o.windowSill} m sill; doors and open passages ${o.doorHeight} m.`);
  }
  if (q.kind === 'conditioning') apply = () => edit((a) => { a.categories = { ...a.categories, ...map }; }, rows.map((r) => `${r.label}: ${CONDITIONING_LABEL[map[r.id]].toLowerCase()}`).join('; ') + '.');

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok && apply) apply(); }}>
      <p className="bm-qtext">{q.text} {q.tip && <Tip text={q.tip} />}</p>
      <p className="bm-aff"><span>Waiting for it:</span> {q.affects}</p>
      {q.kind === 'units' && <select value={f.units} onChange={(e) => setF({ ...f, units: +e.target.value })} aria-label="Drawing units">{UNIT_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
      {q.kind === 'floors' && (
        <table className="bm-qt"><thead><tr><th>Floor</th>{['elevation', 'floorToFloor', 'ceilingHeight'].map((k) => <th key={k}>{L[k]} m</th>)}</tr></thead>
          <tbody>{q.floors.map((m) => { const fl = project.building.floors.find((x) => x.id === m.key);
            return <tr key={m.key}><td>{m.name}</td>{['elevation', 'floorToFloor', 'ceilingHeight'].map((k) => <td key={k}>{m.what.includes(k)
              ? <input inputMode="decimal" value={f.floors[m.key]?.[k] ?? ''} onChange={(e) => setFloor(m.key, k, e.target.value)} aria-label={`${m.name} ${L[k]}`} />
              : <span className="bm-known">{fl && fl.st[k] !== 'missing' ? fl[k].toFixed(3) : ''}</span>}</td>)}</tr>; })}</tbody></table>)}
      {q.kind === 'north' && <label className="bm-inl"><input inputMode="decimal" value={f.north} onChange={(e) => setF({ ...f, north: e.target.value })} aria-label="True north" /> ° clockwise from plan up</label>}
      {q.kind === 'below' && <Radio name="below" value={f.below} set={(v) => setF({ ...f, below: v })} opts={BELOW_OPTS} />}
      {q.kind === 'above' && <Radio name="above" value={f.above} set={(v) => setF({ ...f, above: v })} opts={ABOVE_OPTS} />}
      {q.kind === 'gaps' && <Radio name="gaps" value={f.gaps} set={(v) => setF({ ...f, gaps: v })} opts={GAPS_OPTS} />}
      {q.kind === 'openings' && <div className="bm-inl">{[['windowHeight', 'Window height'], ['windowSill', 'Sill'], ['doorHeight', 'Door / passage']].map(([k, l]) => <label key={k}>{l} <input inputMode="decimal" value={f.openings[k]} onChange={(e) => setF({ ...f, openings: { ...f.openings, [k]: e.target.value } })} /> m</label>)}</div>}
      {q.kind === 'conditioning' && (
        <table className="bm-qt cat"><thead><tr><th>Type</th><th className="n">Rooms</th><th className="n">m²</th><th>Conditioning</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td>{r.label} <Tip text={r.names.join(', ')} /></td><td className="n">{r.count}</td><td className="n">{f1(r.area)}</td>
              <td><select value={map[r.id]} onChange={(e) => setMap({ ...map, [r.id]: e.target.value })} aria-label={`${r.label} conditioning`}>{COND_OPTS.map((c) => <option key={c} value={c}>{CONDITIONING_LABEL[c]}</option>)}</select></td></tr>))}</tbody></table>)}
      <div className="bm-qbtns">
        <button className="bm-primary" disabled={disabled || !ok}>{q.kind === 'openings' || q.kind === 'conditioning' ? 'Confirm' : 'Apply'}</button>
        {onLater && <button type="button" className="bm-link" onClick={onLater}>Later</button>}
        <button type="button" className="bm-link" onClick={onHide}>Hide questions</button>
      </div>
    </form>
  );
}
function Radio({ name, value, set, opts }) {
  return <div className="bm-radio">{opts.map(([v, l]) => <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => set(v)} /> {l}</label>)}</div>;
}

// ---------------- workspace ----------------
function Workspace({ project, chat, ai, setAi, onSend, edit, answers, settings, say, busy }) {
  const p = project;
  const [sel, setSel] = useState({ type: 'building' });
  const [surf, setSurf] = useState(null);
  const [open, setOpen] = useState(() => new Set(['B', ...p.building.floors.map((f) => f.id)]));
  const [view, setView] = useState('drawing');
  const [text, setText] = useState('');
  const space = sel.type === 'space' ? p.building.spaces.find((s) => s.id === sel.id) : null;
  const floorId = space?.floorId || (sel.type === 'floor' ? sel.id : p.building.floors[0]?.id);
  const gb = requirements(p, 'gbxml');
  const out = outstanding(p), nMiss = out.filter((o) => o.st === 'missing').length;
  const provisional = p.building.floors.filter((f) => f.st.floorToFloor === 'missing');
  useEffect(() => { if (sel.type === 'space' && !space) setSel({ type: 'building' }); }, [p]);
  const pickSpace = (id) => { setSel({ type: 'space', id }); setSurf(null); };
  // schedule / drawing divider: share of the right-hand workspace given to the schedule (default 55 %: room header ~10 %, surfaces ~45 %)
  const main = useRef(null);
  const [split, setSplit] = useState(() => { const x = parseFloat(localStorage.getItem('bm-split')); return x > 0.1 && x < 0.9 ? x : 0.55; });
  const setSplitS = (x) => { const v = Math.min(0.85, Math.max(0.15, x)); setSplit(v); try { localStorage.setItem('bm-split', String(v)); } catch { /* private mode */ } };
  const drag = (e) => { e.preventDefault(); const el = e.currentTarget; el.setPointerCapture(e.pointerId); const r = main.current.getBoundingClientRect();
    const mv = (ev) => setSplitS((ev.clientY - r.top) / r.height); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); };
  const pickSurface = (spaceId, sid) => { setSel({ type: 'space', id: spaceId }); setSurf(sid); };

  async function exportExcel() {
    const ExcelJS = (await import('exceljs/dist/exceljs.min.js')).default;
    const { buildWorkbook } = await import('../../lib/bm/excel');
    const g = exportGbxml(p);
    const wb = buildWorkbook(ExcelJS, p, { transfer: g.notes });
    const buf = await wb.xlsx.writeBuffer();
    download('building-envelope-schedule.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    say({ role: 'checker', text: `Excel exported: ${plural(p.building.spaces.length, 'room')}, ${plural(p.building.spaces.reduce((s, x) => s + x.surfaces.length, 0), 'room-side surface')}.${out.length ? ` ${[nMiss && plural(nMiss, 'missing item'), out.length - nMiss && plural(out.length - nMiss, 'assumption')].filter(Boolean).join(' and ')} listed under "Outstanding information" in the Summary sheet${nMiss ? '; cells that depend on missing items read "missing" (amber)' : ''}${out.length - nMiss ? '; assumed values are marked (yellow)' : ''}.` : ' Nothing is outstanding.'}` });
  }
  function exportXml() {
    if (!gb.ready) { say({ role: 'checker', text: 'gbXML needs complete geometry and thermal boundaries, so it waits for the following. Answer the open questions or edit Model basis and the floors; the Excel schedule can be exported meanwhile.', table: gb.blockers.slice(0, 12).map((b) => [b]), error: true }); return; }
    const g = exportGbxml(p), v = verifyRoundTrip(p, g.xml);
    if (!v.ok) { say({ role: 'checker', text: 'gbXML not exported: the read-back check did not reproduce the model quantities.', table: v.rows.map((r) => [r.check, f2(r.model), f2(r.gbxml)]), error: true }); return; }
    download('building-model.xml', g.xml, 'application/xml');
    say({ role: 'checker', text: `gbXML 0.37 exported: ${plural(g.surfaces, 'surface')}, ${plural(g.openings, 'opening')}. Read-back check passed (rooms, areas, volumes, envelope, openings).${out.length ? ` Outstanding assumptions: ${out.map((o) => o.item).join('; ')}.` : ''} Import into HAP, IES VE or TRACE 3D Plus and confirm there; not transferred or interpreted differently:`, table: g.notes.map((n) => [n.item, n.detail]) });
  }
  const toggle = (k) => setOpen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  return (
    <div className="bm-ws">
      <aside className="bm-left">
        {chat}
        <form className="bm-compose" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onSend(text.trim()); setText(''); } }}>
          {ai.enabled ? <>
            <label className="bm-consent"><input type="checkbox" checked={ai.consent} onChange={(e) => setAi({ ...ai, consent: e.target.checked })} /> Use AI <Tip text="Sends room numbers, names and your message to the AI provider (Anthropic). Drawings and geometry are never sent." /></label>
            <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={ai.consent ? 'Ask for a change' : 'Tick “Use AI” to send'} disabled={!ai.consent || !!busy} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }} />
          </> : <p className="bm-aioff">AI conversation is off on this server. Answer the questions above or edit values in the schedules; the model recalculates. <Tip text="The AI service needs the site owner's approval for its running cost. Geometry, schedules, calculations and exports do not depend on it." /></p>}
        </form>
      </aside>
      <section className="bm-right">
        <div className="bm-top">
          <button type="button" onClick={() => { setSel({ type: 'building' }); setView('model'); }}>Building model view</button>
          <span className="bm-sp" />
          {out.length > 0 && <button type="button" className={nMiss ? 'bm-outst' : ''} onClick={() => setSel({ type: 'building' })} title="Missing and assumed information">{nMiss ? `${nMiss} missing` : ''}{nMiss && out.length > nMiss ? ' · ' : ''}{out.length > nMiss ? `${out.length - nMiss} assumed` : ''}</button>}
          <button type="button" className="bm-primary" onClick={exportExcel}>Export Building Excel</button>
          <button type="button" className={'bm-primary' + (gb.ready ? '' : ' wait')} onClick={exportXml} title={gb.ready ? '' : 'Needs: ' + gb.blockers.join(' ')}>Export gbXML</button>
        </div>
        <div className="bm-body">
          <nav className="bm-tree" aria-label="Building">
            <button type="button" className={'t0' + (sel.type === 'building' ? ' on' : '')} onClick={() => { setSel({ type: 'building' }); toggle('B'); }}><b>{open.has('B') ? '▾' : '▸'}</b>{p.building.name}</button>
            {open.has('B') && p.building.floors.map((f) => (
              <div key={f.id}>
                <button type="button" className={'t1' + (sel.type === 'floor' && sel.id === f.id ? ' on' : '')} onClick={() => { setSel({ type: 'floor', id: f.id }); toggle(f.id); }}><b>{open.has(f.id) ? '▾' : '▸'}</b>{f.name}</button>
                {open.has(f.id) && p.building.spaces.filter((s) => s.floorId === f.id).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map((s) => (
                  <button type="button" key={s.id} className={'t2' + (space?.id === s.id ? ' on' : '') + (s.findings.some((id) => p.findings.find((x) => x.id === id)?.severity === 'error') ? ' bad' : '')} onClick={() => pickSpace(s.id)}>
                    {s.number}{s.name ? ' ' + s.name : ''}</button>))}
              </div>))}
          </nav>
          <div className="bm-main" ref={main}>
            <div className={'bm-sched' + (space ? ' room' : '')} style={view === 'hide' ? undefined : { flex: '0 0 ' + (split * 100).toFixed(1) + '%' }}>
              {sel.type === 'building' && <BuildingPanel p={p} answers={answers} settings={settings} edit={edit} out={out} />}
              {sel.type === 'floor' && <FloorPanel p={p} floorId={sel.id} edit={edit} onPick={pickSpace} />}
              {space && <SpacePanel p={p} s={space} edit={edit} surf={surf} setSurf={setSurf} />}
            </div>
            {view !== 'hide' && <div className="bm-split" role="separator" aria-orientation="horizontal" aria-label="Resize schedule and drawing" aria-valuenow={Math.round(split * 100)} aria-valuemin={15} aria-valuemax={85} tabIndex={0} onPointerDown={drag} onDoubleClick={() => setSplitS(0.55)} onKeyDown={(e) => { if (e.key === 'ArrowUp') setSplitS(split - 0.03); if (e.key === 'ArrowDown') setSplitS(split + 0.03); }} />}
            <div className="bm-view">
              <div className="bm-tabs" role="tablist">
                {[['drawing', 'Drawing'], ['model', '3D model'], ['hide', 'Hide']].map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{l}</button>)}
                <span className="bm-floorname">{p.building.floors.find((f) => f.id === floorId)?.name}</span>
              </div>
              {view === 'model' && provisional.length > 0 && <p className="bm-prov">Wall heights drawn at a provisional {PROVISIONAL_FTF.toFixed(1)} m: floor-to-floor height missing for {provisional.map((f) => f.name).join(', ')}. Not used in any quantity.</p>}
              {view === 'drawing' && <PlanView project={p} floorId={floorId} selSpace={space?.id} selSurface={surf} onPick={pickSpace} />}
              {view === 'model' && <Suspense fallback={<p className="bm-note">Loading 3D view…</p>}><ModelView project={p} selSpace={space?.id} selSurface={surf} onPick={pickSurface} floorOnly={false} /></Suspense>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Field({ label, children, tip, st }) { return <label className="bm-field"><span>{label}{tip && <> <Tip text={tip} /></>}{st && <> <St st={st} /></>}</span>{children}</label>; }
function NumIn({ value, onCommit, step = 'any', placeholder }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input inputMode="decimal" value={v} step={step} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => { const x = num(v); if (x !== undefined && x !== value) onCommit(x); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
function TextIn({ value, onCommit }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onCommit(v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
// a height or level: empty while missing (a missing value is never shown as a number)
const known = (x, st) => (st === 'missing' ? undefined : +x.toFixed(3));

function BuildingPanel({ p, answers, settings, edit, out }) {
  const sm = buildingSummary(p);
  const sev = { error: 'Error', warning: 'Warning', info: 'Info' };
  const pct = (x) => (x.v === null ? x : { ...x, v: x.v * 100 });
  const b = p.basis;
  const rowsKv = [['Floors', sm.floors], ['Rooms', sm.rooms], ['Room floor area', <V q={sm.grossArea} unit="m²" />], ['Conditioned area', <V q={sm.conditionedArea} unit="m²" />], ['Unconditioned / ventilated', <V q={sm.unconditionedArea} unit="m²" />], ['Excluded (shafts, voids)', <V q={sm.excludedArea} unit="m²" />],
    ['Conditioned air volume', <V q={sm.conditionedAirVolume} unit="m³" />], ['Conditioned analytical volume', <V q={sm.conditionedShellVolume} unit="m³" />],
    ['External wall gross', <V q={sm.extWallGross} unit="m²" />], ['External wall net', <V q={sm.extWallNet} unit="m²" />], ['Windows', <V q={sm.windows} unit="m²" />], ['Window-to-wall ratio', <V q={pct(sm.wwr)} d={1} unit="%" />], ['External doors', <V q={sm.extDoors} unit="m²" />], ['External open passages', <V q={sm.extPassages} unit="m²" />],
    ['Windows / doors / passages', `${sm.count.window} / ${sm.count.door} / ${sm.count.passage}`], ['Roof', <V q={sm.roof} unit="m²" />], ['Ground slab', <V q={sm.groundFloor} unit="m²" />], ['Exposed floor', <V q={sm.exposedFloor} unit="m²" />], ['Partitions (once)', <V q={sm.partitions} unit="m²" />]];
  return (
    <div>
      <h2>{p.building.name}</h2>
      <Legend />
      <div className="bm-grid">
        <table className="bm-kv"><tbody>{rowsKv.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
        <table className="bm-tbl"><thead><tr><th>{sm.plan ? <>Plan direction <Tip text="True north is missing: directions are relative to plan up (plan up = N). Wall areas are calculated; compass orientation waits for true north." /></> : 'Orientation'}</th><th>Wall m²</th><th>Window m²</th><th>Net m²</th><th>WWR %</th></tr></thead>
          <tbody>{sm.byDir.map((d) => <tr key={d.dir}><td>{sm.plan ? `plan ${d.dir}` : d.dir}</td><td className="n"><V q={d.gross} /></td><td className="n"><V q={d.windows} /></td><td className="n"><V q={d.net} /></td><td className="n"><V q={pct(d.wwr)} d={1} /></td></tr>)}</tbody></table>
      </div>
      <h3>Outstanding information</h3>
      {out.length ? <table className="bm-tbl"><thead><tr><th>Status</th><th>Item</th><th>Affects</th></tr></thead>
        <tbody>{out.map((o) => <tr key={o.key}><td><St st={o.st} /></td><td>{o.item}</td><td>{o.affects}</td></tr>)}</tbody></table>
        : <p className="bm-ok">None. Every quantity is extracted, calculated or confirmed.</p>}
      <h3>Model basis</h3>
      <div className="bm-fields">
        <Field label="True north (°)" st={b.north} tip="Clockwise from plan up. 0 when the top of the plan is north. Needed for orientation and gbXML; areas do not depend on it."><NumIn value={b.north === 'missing' ? undefined : p.north.deg} onCommit={(v) => edit((a) => { a.north = ((v % 360) + 360) % 360; }, `True north ${v}°.`)} /></Field>
        <Field label="Below lowest floor" st={b.below}><select value={answers.below || ''} onChange={(e) => edit((a) => { a.below = e.target.value; }, `Below the lowest floor: ${BELOW_OPTS.find((o) => o[0] === e.target.value)?.[1].toLowerCase()}.`)}><option value="" disabled>missing</option>{BELOW_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Above top floor" st={b.above}><select value={answers.above || ''} onChange={(e) => edit((a) => { a.above = e.target.value; }, `Above the top floor: ${ABOVE_OPTS.find((o) => o[0] === e.target.value)?.[1].toLowerCase()}.`)}><option value="" disabled>missing</option>{ABOVE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {b.gaps && <Field label="Undrawn enclosed areas" st={b.gaps} tip="Areas between rooms without a room boundary."><select value={answers.gaps || ''} onChange={(e) => edit((a) => { a.gaps = e.target.value || undefined; }, `Undrawn enclosed areas: ${e.target.value}.`)}><option value="" disabled>missing</option>{GAPS_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>}
        <Field label="Window height (m)" st={b.windowHeight} tip="Openings without a height in the drawing."><NumIn value={answers.openings?.windowHeight ?? settings.windowHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowHeight: v }; }, `Window height ${v} m.`)} /></Field>
        <Field label="Window sill (m)" st={b.windowHeight}><NumIn value={answers.openings?.windowSill ?? settings.windowSill} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowSill: v }; }, `Window sill ${v} m.`)} /></Field>
        <Field label="Door height (m)" st={b.doorHeight} tip="Doors and open passages without a height in the drawing."><NumIn value={answers.openings?.doorHeight ?? settings.doorHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), doorHeight: v }; }, `Door and passage height ${v} m.`)} /></Field>
        <Field label="Max partition thickness (m)" tip="Room faces closer than this, facing each other, are one partition."><NumIn value={settings.maxWall} onCommit={(v) => edit((a, s) => { s.maxWall = Math.min(Math.max(v, 0.05), 2); })} /></Field>
        <Field label="Vertex join (mm)" tip="Room corners closer than this are joined (drafting gaps). Larger gaps are reported, not repaired."><NumIn value={settings.snapTol * 1000} onCommit={(v) => edit((a, s) => { s.snapTol = Math.min(Math.max(v, 0), 100) / 1000; })} /></Field>
      </div>
      <h3>Floors</h3>
      <table className="bm-tbl"><thead><tr><th>Floor</th><th>Level m</th><th>Floor to floor m</th><th>Clear ceiling m</th><th>Source</th></tr></thead>
        <tbody>{p.building.floors.map((f) => <tr key={f.id}><td>{f.name}</td>
          {['elevation', 'floorToFloor', 'ceilingHeight'].map((k) => <td key={k} className="n">{f.st[k] === 'missing' ? <span className="bm-v missing">missing</span> : <span className={'bm-v ' + f.st[k]}>{f[k].toFixed(3)}</span>} <St st={f.st[k]} /></td>)}
          <td className="src">{f.heightSource.elevation}</td></tr>)}</tbody></table>
      <h3>Findings</h3>
      <table className="bm-tbl"><thead><tr><th>Level</th><th>Finding</th><th>Status</th></tr></thead>
        <tbody>{[...p.findings].sort((a, b) => ['error', 'warning', 'info'].indexOf(a.severity) - ['error', 'warning', 'info'].indexOf(b.severity)).map((f) => <tr key={f.id} className={f.severity}><td>{sev[f.severity]}</td><td>{f.message}</td><td>{f.resolved === 'auto' ? 'Resolved automatically' : f.resolved === 'user' ? 'Stated' : 'Open'}</td></tr>)}</tbody></table>
      <h3>Assumptions</h3>
      <ul className="bm-list">{p.assumptions.map((a) => <li key={a.id}>{a.text} <span className="bm-src">({a.source === 'user' ? 'stated' : a.source === 'drawing' ? 'drawing' : 'default'})</span></li>)}</ul>
    </div>
  );
}

function FloorPanel({ p, floorId, edit, onPick }) {
  const f = p.building.floors.find((x) => x.id === floorId);
  const rooms = p.building.spaces.filter((s) => s.floorId === floorId).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  if (!f) return null;
  const L = { elevation: 'Level', floorToFloor: 'Floor to floor', ceilingHeight: 'Clear ceiling' };
  const set = (k) => (v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), [k]: v }; }, `${f.name}: ${L[k].toLowerCase()} ${v} m.`);
  const hs = rooms.map((s) => roomHeader(p, s));
  const tot = (k) => hs.reduce((t, h) => (t.v === null || h[k].v === null ? { v: null, st: 'missing', why: t.why || h[k].why } : { v: t.v + h[k].v, st: t.st === 'assumed' || h[k].st === 'assumed' ? 'assumed' : 'calculated', why: t.why || h[k].why }), { v: 0, st: 'calculated' });
  return (
    <div>
      <h2>{f.name}</h2>
      <div className="bm-fields">
        <Field label="Level (m)" st={f.st.elevation}><NumIn value={known(f.elevation, f.st.elevation)} onCommit={set('elevation')} /></Field>
        <Field label="Floor to floor (m)" st={f.st.floorToFloor} tip="Wall heights, envelope areas and analytical volume. Needed for gbXML."><NumIn value={known(f.floorToFloor, f.st.floorToFloor)} onCommit={set('floorToFloor')} /></Field>
        <Field label="Clear ceiling (m)" st={f.st.ceilingHeight} tip="Air volume."><NumIn value={known(f.ceilingHeight, f.st.ceilingHeight)} onCommit={set('ceilingHeight')} /></Field>
        <Field label="Below grade"><input type="checkbox" checked={f.belowGrade} onChange={(e) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), belowGrade: e.target.checked }; }, `${f.name}: ${e.target.checked ? 'below grade' : 'above grade'}.`)} /></Field>
      </div>
      <table className="bm-tbl click"><thead><tr><th>No.</th><th>Name</th><th>Category</th><th>Conditioning</th><th>Area m²</th><th>Clear h m</th><th>Air vol m³</th><th>Ext. wall m²</th><th>Window m²</th></tr></thead>
        <tbody>{rooms.map((s, i) => { const h = hs[i];
          return <tr key={s.id} onClick={() => onPick(s.id)}><td>{s.number}</td><td>{s.name}</td><td>{h.category}</td><td><span className={'bm-v ' + s.st.conditioning} title={s.st.conditioning === 'assumed' ? 'Assumed: proposed from the room name' : STATUS_LABEL[s.st.conditioning]}>{h.conditioning}</span></td>
            <td className="n"><V q={h.area} /></td><td className="n"><V q={h.clearHeight} /></td><td className="n"><V q={h.airVolume} /></td><td className="n"><V q={h.extWall} /></td><td className="n"><V q={h.windows} /></td></tr>; })}</tbody>
        <tfoot><tr><td colSpan={4}>{plural(rooms.length, 'room')}</td><td className="n"><V q={tot('area')} /></td><td /><td className="n"><V q={tot('airVolume')} /></td><td className="n"><V q={tot('extWall')} /></td><td className="n"><V q={tot('windows')} /></td></tr></tfoot>
      </table>
    </div>
  );
}

// Room: a two-row header (identification and the editable essentials), an optional Properties strip, and the
// surface schedule as a compact spreadsheet: one row per surface, expandable into its openings, with subtotals
// per surface group and envelope / all-surface totals. Selecting a row highlights the surface in the drawing and 3D.
const OPT_COLS = [['length', 'Length m'], ['tilt', 'Tilt °'], ['azimuth', 'Azimuth °'], ['gbxml', 'gbXML type'], ['status', 'Boundary status'], ['sid', 'Surface id']];
const GROUPS = [['wall', 'Walls'], ['floor', 'Floor'], ['top', 'Ceiling / roof']];
const groupOf = (x) => (x.kind === 'wall' ? 'wall' : x.kind === 'floor' ? 'floor' : 'top');
const sumL = (l) => (l.some((x) => x.v === null) ? { ...l.find((x) => x.v === null) } : { v: l.reduce((t, x) => t + x.v, 0), st: l.some((x) => x.st === 'assumed') ? 'assumed' : 'calculated', why: l.find((x) => x.st === 'assumed')?.why });
const useStored = (key, init) => {
  const [v, setV] = useState(() => { try { const x = JSON.parse(localStorage.getItem(key)); return x ?? init; } catch { return init; } });
  return [v, (n) => { setV(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ } }];
};

function SpacePanel({ p, s, edit, surf, setSurf }) {
  const h = roomHeader(p, s);
  const fl = p.building.floors.find((f) => f.id === s.floorId);
  const [props, setProps] = useStored('bm-room-props', false);
  const [cols, setCols] = useStored('bm-room-cols', []);
  const [colMenu, setColMenu] = useState(false);
  const [openRows, setOpenRows] = useState(() => new Set());
  const body = useRef(null);
  const setSp = (k, label) => (v) => edit((a) => { a.spaces[s.id] = { ...(a.spaces[s.id] || {}), [k]: v }; }, `${s.number}: ${label} ${k === 'conditioning' ? CONDITIONING_LABEL[v].toLowerCase() : k === 'category' ? categoryById(v).label.toLowerCase() : v}${k === 'clearHeight' ? ' m' : ''}.`);
  // short ids per room: W1…, F1, C1 / R1 (the model id stays in the tooltip and the optional column)
  const rows = useMemo(() => {
    const n = { wall: 0, floor: 0, top: 0 };
    return GROUPS.flatMap(([g]) => s.surfaces.filter((x) => groupOf(x) === g).map((x) => {
      const r = surfaceRow(p, x);
      const pre = g === 'wall' ? 'W' : g === 'floor' ? 'F' : r.name === 'Roof' ? 'R' : 'C';
      return { ...r, g, sid: pre + ++n[g], surface: x };
    }));
  }, [p, s]);
  useEffect(() => { setOpenRows(new Set()); }, [s.id]);
  // a surface picked in the drawing or 3D model scrolls into view here
  useEffect(() => { if (surf) body.current?.querySelector(`tr[data-id="${surf}"]`)?.scrollIntoView({ block: 'nearest' }); }, [surf]);
  const show = (k) => cols.includes(k);
  const nOpt = OPT_COLS.filter(([k]) => show(k)).length;
  const toggleRow = (id) => setOpenRows((o) => { const x = new Set(o); x.has(id) ? x.delete(id) : x.add(id); return x; });
  const issues = h.findings.filter((f) => f.severity !== 'info');
  const env = rows.filter((r) => r.surface.boundary === 'exterior' || r.surface.boundary === 'ground');
  const Num = ({ q, blank }) => <td className="n">{blank && q.v === 0 ? '' : <V q={q} />}</td>;
  const totals = (l, label, cls) => (
    <tr className={cls} key={label}><td colSpan={4}>{label}<span className="bm-cnt">{plural(l.length, 'surface')}</span></td>
      <Num q={sumL(l.map((r) => r.gross))} /><Num q={sumL(l.map((r) => r.windows))} blank /><Num q={sumL(l.map((r) => r.doors))} blank /><Num q={sumL(l.map((r) => r.passages))} blank /><Num q={sumL(l.map((r) => r.net))} />
      {nOpt > 0 && <td colSpan={nOpt} />}</tr>);

  return (
    <div className="bm-room">
      <div className="bm-rhead">
        <div className="bm-rrow">
          <b className="bm-rid">{s.number}</b><span className="bm-rname">{s.name}</span>
          <span className="bm-rmeta">{h.floor} · {h.category}</span>
          <label className="bm-rf">Conditioning <select value={s.conditioning} onChange={(e) => setSp('conditioning', 'conditioning')(e.target.value)} className={'st-' + s.st.conditioning} title={STATUS_LABEL[s.st.conditioning] + (s.st.conditioning === 'assumed' ? ': proposed from the room name' : '')}>{COND_OPTS.map((c) => <option key={c} value={c}>{CONDITIONING_LABEL[c]}</option>)}</select></label>
          <label className="bm-rf">Clear h <span className={'bm-rin st-' + s.st.clearHeight} title={STATUS_LABEL[s.st.clearHeight]}><NumIn value={known(s.clearHeight, s.st.clearHeight)} onCommit={setSp('clearHeight', 'clear height')} /></span> m</label>
        </div>
        <div className="bm-rrow">
          <span className="bm-rf">Area <V q={h.area} unit="m²" /></span>
          <span className="bm-rf">Air volume <V q={h.airVolume} unit="m³" /></span>
          <span className="bm-rf">Perimeter <V q={h.perimeter} unit="m" /></span>
          {issues.length > 0 && <button type="button" className="bm-rissue" onClick={() => setProps(true)}>{plural(issues.length, 'finding')}</button>}
          <span className="bm-sp" />
          <button type="button" className={'bm-tool' + (props ? ' on' : '')} aria-expanded={props} onClick={() => setProps(!props)}>Properties</button>
          <span className="bm-colwrap">
            <button type="button" className={'bm-tool' + (colMenu ? ' on' : '')} aria-expanded={colMenu} onClick={() => setColMenu(!colMenu)}>Columns{nOpt ? ` +${nOpt}` : ''}</button>
            {colMenu && <div className="bm-colmenu" onMouseLeave={() => setColMenu(false)}>{OPT_COLS.map(([k, l]) => <label key={k}><input type="checkbox" checked={show(k)} onChange={(e) => setCols(e.target.checked ? [...cols, k] : cols.filter((x) => x !== k))} /> {l}</label>)}</div>}
          </span>
        </div>
      </div>
      {props && (
        <div className="bm-rprops">
          <table className="bm-pt"><tbody>
            <tr><th>Number</th><td><TextIn value={s.number} onCommit={setSp('number', 'number')} /></td><th>Name <St st={s.st.name} /></th><td><TextIn value={s.name} onCommit={setSp('name', 'name')} /></td><th>Category <St st={s.st.category} /></th><td><select value={s.category} onChange={(e) => setSp('category', 'category')(e.target.value)}>{categoryOptions().map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></td></tr>
            <tr><th>Level</th><td>{fl.st.elevation === 'missing' ? <span className="bm-v missing">missing</span> : <span className={'bm-v ' + fl.st.elevation} title={fl.st.elevation === 'assumed' ? 'Assumed: datum 0.000' : ''}>{s.z0.toFixed(3)} m</span>}</td>
              <th>Analytical volume <Tip text="Floor to the analytical top (floor above or roof plane)." /></th><td><V q={h.shellVolume} unit="m³" /></td><th>Analytical height</th><td>{s.top.kind === 'flat' ? <V q={h.shellHeight} unit="m" /> : 'Sloped plane'}</td></tr>
            <tr><th>Envelope gross / net</th><td><V q={h.envGross} unit="m²" /> / <V q={h.envNet} unit="m²" /></td><th>Status</th><td>Conditioning <St st={s.st.conditioning} /> Clear h <St st={s.st.clearHeight} /></td><th>Vertical shaft</th><td>{h.shaft || '–'}</td></tr>
            <tr><th>Source</th><td colSpan={5} className="src">{h.source}{h.labelSource && ` · label ${h.labelSource}`}</td></tr>
            {h.findings.map((f) => <tr key={f.id} className={f.severity}><th>{f.severity === 'error' ? 'Error' : f.severity === 'warning' ? 'Warning' : 'Info'}</th><td colSpan={5}>{f.message}</td></tr>)}
          </tbody></table>
        </div>
      )}
      <div className="bm-sbody" ref={body}>
        <table className="bm-sheet">
          <thead><tr><th className="id">ID</th><th>Surface</th><th>Exposure / Adjacent</th><th>Orientation</th><th className="n">Gross m²</th><th className="n">Glass m²</th><th className="n">Door m²</th><th className="n" title="Open passages: openings without a door leaf">Openings m²</th><th className="n">Net m²</th>
            {OPT_COLS.filter(([k]) => show(k)).map(([k, l]) => <th key={k} className={k === 'gbxml' || k === 'status' || k === 'sid' ? '' : 'n'}>{l}</th>)}</tr></thead>
          <tbody>
            {GROUPS.map(([g, label]) => {
              const l = rows.filter((r) => r.g === g); if (!l.length) return null;
              return [
                ...l.flatMap((r) => {
                  const ops = r.surface.openings, isOpen = openRows.has(r.id);
                  return [
                    <tr key={r.id} data-id={r.id} className={'srow' + (r.id === surf ? ' on' : '')} onClick={() => setSurf(r.id === surf ? null : r.id)}>
                      <td className="id" title={r.id}>{ops.length ? <button type="button" className="bm-exp" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} openings of ${r.sid}`} onClick={(e) => { e.stopPropagation(); toggleRow(r.id); }}>{isOpen ? '▾' : '▸'}</button> : <span className="bm-exp" />}{r.sid}</td>
                      <td>{r.name}{r.note && <> <Tip text={r.note} /></>}</td>
                      <td>{r.boundarySt === 'missing' ? <span className="bm-v missing" title={`Missing: ${r.boundaryWhy}`}>missing</span> : r.adjacentRoom ? <span title={r.adjacentCond}>{r.adjacentRoom}</span> : r.boundary}</td>
                      <td>{r.azimuth.st === 'missing' ? <span className="bm-v plan" title="True north missing: direction relative to plan up">{r.orientation}</span> : r.orientation}</td>
                      <Num q={r.gross} /><Num q={r.windows} blank /><Num q={r.doors} blank /><Num q={r.passages} blank /><Num q={r.net} />
                      {show('length') && <td className="n">{r.length !== null ? r.length.toFixed(2) : ''}</td>}
                      {show('tilt') && <td className="n">{r.tilt.toFixed(0)}</td>}
                      {show('azimuth') && <td className="n">{r.azimuth.v === null ? <span className="bm-v missing" title="Missing: true north">missing</span> : r.azimuth.v.toFixed(0)}</td>}
                      {show('gbxml') && <td>{r.type}</td>}
                      {show('status') && <td><St st={r.boundarySt} /></td>}
                      {show('sid') && <td className="src">{r.id}</td>}
                    </tr>,
                    ...(isOpen ? ops.map((o, i) => { const a = openingArea(o);
                      return <tr key={o.id} className="orow" onClick={() => setSurf(r.id)}>
                        <td className="id">{r.sid}.{i + 1}</td><td>{OPENING_LABEL[o.type]}</td>
                        <td title={`${o.source.file} · ${o.source.entity}`}>{o.width.toFixed(2)} × <span className={o.heightSource === 'default' ? 'bm-v assumed' : ''} title={o.heightSource === 'default' ? 'Assumed: default opening height' : ''}>{o.height.toFixed(2)}</span> m{o.type === 'window' ? `, sill ${o.sill.toFixed(2)}` : ''}</td><td />
                        <td className="n" /><td className="n">{o.type === 'window' ? <V q={a} /> : ''}</td><td className="n">{o.type === 'door' ? <V q={a} /> : ''}</td><td className="n">{o.type === 'passage' ? <V q={a} /> : ''}</td><td className="n" />
                        {nOpt > 0 && <td colSpan={nOpt} />}</tr>; }) : []),
                  ];
                }),
                l.length > 1 ? totals(l, `${label} subtotal`, 'sub') : null,
              ];
            })}
          </tbody>
          <tfoot>
            {totals(env, 'Envelope (outdoor air and ground)', 'tot')}
            {totals(rows, 'All surfaces', 'tot')}
          </tfoot>
        </table>
      </div>
    </div>
  );
}
