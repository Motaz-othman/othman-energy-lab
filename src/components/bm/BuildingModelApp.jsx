// AI Building Model & Area Schedule Generator (Stage 1): upload → clarification → conditioning by category → workspace.
// All drawing processing runs in a browser worker (src/lib/bm/worker.ts); nothing is uploaded. The optional AI step
// (api/bm-ai) receives room names and the user's message only, after explicit consent, and only when the server enables it.
import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { categoryRows, categoryOptions } from '../../lib/bm/questions';
import { emptyAnswers } from '../../lib/bm/build';
import { CONDITIONING_LABEL, DEFAULT_SETTINGS } from '../../lib/bm/types';
import { buildingSummary, roomHeader, surfaceRow, readiness } from '../../lib/bm/schedule';
import { exportGbxml, verifyRoundTrip } from '../../lib/bm/gbxml';
import { categoryById } from '../../lib/bm/classify';
import PlanView from './PlanView.jsx';
const ModelView = lazy(() => import('./ModelView.jsx'));

const ACCEPT = '.dxf,.ifc,.xml,.gbxml';
const COND_OPTS = ['ac', 'cooling', 'ventilated', 'unconditioned', 'excluded'];
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '–');
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '–');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const SAMPLES = [['BFP-TP-01-clean.dxf', 'House'], ['BFP-TP-02-clean.dxf', 'Trades bay'], ['BFP-TP-03-clean.dxf', 'Café'], ['BFP-TP-04-clean.dxf', 'Tiny house']];

function Tip({ text }) {
  return <span className="bm-tip" tabIndex={0} role="note" aria-label={text}>ⓘ<span role="tooltip">{text}</span></span>;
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
  const [phase, setPhase] = useState('upload');      // upload | chat | workspace
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [raw, setRaw] = useState(null);
  const [answers, setAnswers] = useState(emptyAnswers());
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [project, setProject] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [stage, setStage] = useState('questions');   // questions | categories (inside chat)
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
    setPhase('chat');
    say({ role: 'user', text: note.trim() || '', files: files.map((f) => f.name) });
    setBusy('Reading drawings…');
    try {
      const c = await importFiles(files);
      setRaw(c);
      let a = emptyAnswers();
      if (note.trim() && ai.enabled && ai.consent) a = await askAi(note.trim(), c, a, null, true);
      const r = await rebuild(c, a);
      setAnswers(a);
      say({ role: 'checker', text: interpretation(c, r.project), errors: c.errors });
      if (note.trim() && !(ai.enabled && ai.consent)) say({ role: 'checker', text: 'Your instructions are kept with the project. AI interpretation is off, so they were not applied automatically; the questions below cover what the model needs.' });
      if (!c.rooms.length) { say({ role: 'checker', text: 'No rooms were found, so no model can be built. DXF plans need closed room boundaries on a ROOM, SPACE or AREA layer; IFC files need IfcSpace elements; gbXML needs Space geometry.' }); setStage('none'); }
      else setStage(r.questions.length ? 'questions' : 'categories');
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); setStage('none'); }
    setBusy('');
  }

  async function askAi(message, c, a, p, initial = false) {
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
      void initial;
      return na;
    } catch { say({ role: 'checker', text: 'AI request failed.', error: true }); return a; }
  }

  async function answerQuestions(form) {
    setBusy('Updating model…');
    const a = structuredClone(answers);
    let c = raw;
    if (form.units) {
      const sc = { ...scales }; for (const f of questions.find((q) => q.kind === 'units')?.files || []) sc[f] = form.units;
      setScales(sc); c = await importFiles(bufs.current, sc); setRaw(c); a.unitsConfirmed = true;
    }
    for (const [k, v] of Object.entries(form.floors || {})) a.floors[k] = { ...(a.floors[k] || {}), ...v };
    if (form.north !== undefined) a.north = form.north;
    for (const k of ['below', 'above', 'gaps']) if (form[k]) a[k] = form[k];
    if (form.openings) a.openings = form.openings;
    setAnswers(a);
    say({ role: 'user', text: describeAnswers(form, c) });
    const r = await rebuild(c, a);
    if (r.questions.length) say({ role: 'checker', text: 'One more point before the model can be built.' });
    setStage(r.questions.length ? 'questions' : 'categories');
    setBusy('');
  }
  async function confirmCategories(map) {
    setBusy('Building model…');
    const a = { ...answers, categories: { ...answers.categories, ...map } };
    setAnswers(a);
    say({ role: 'user', text: Object.entries(map).map(([k, v]) => `${categoryById(k).label}: ${CONDITIONING_LABEL[v].toLowerCase()}`).join('; ') + '.' });
    const r = await rebuild(raw, a);
    const sm = buildingSummary(r.project), rd = readiness(r.project);
    say({ role: 'checker', text: `Model built: ${plural(sm.rooms, 'room')}, ${f1(sm.grossArea)} m², of which ${f1(sm.conditionedArea)} m² conditioned. ${rd.ready ? 'No blocking issues.' : `${plural(rd.blockers.length, 'issue')} to resolve before gbXML export.`}` });
    setPhase('workspace'); setBusy('');
  }
  async function edit(fn) {
    const a = structuredClone(answers); const s = { ...settings };
    fn(a, s);
    setAnswers(a); setSettings(s);
    setBusy('Recalculating…');
    try { await rebuild(raw, a, s); } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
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
      {phase === 'chat' && stage === 'questions' && raw && <QuestionForm key={questions.map((q) => q.kind).join()} questions={questions} raw={raw} answers={answers} onSubmit={answerQuestions} disabled={!!busy} />}
      {phase === 'chat' && stage === 'categories' && raw && <CategoryForm raw={raw} answers={answers} onSubmit={confirmCategories} disabled={!!busy} />}
    </Chat>
  );
  if (phase === 'chat') return <div className="bm-chatonly">{chat}</div>;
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
  const errs = p.findings.filter((f) => f.severity === 'error' && !['north-missing', 'unresolved-boundary', 'unidentified-areas'].includes(f.code));
  if (errs.length) parts.push(`${plural(errs.length, 'drawing issue')} found: ${errs.slice(0, 3).map((f) => f.message).join(' ')}${errs.length > 3 ? ' …' : ''}`);
  return parts.join(' ');
}
function describeAnswers(f, c) {
  const out = [];
  if (f.units) out.push(`units ${({ 0.001: 'mm', 0.01: 'cm', 1: 'm', 0.0254: 'in', 0.3048: 'ft' })[f.units]}`);
  for (const [k, v] of Object.entries(f.floors || {})) { const fl = c.floors.find((x) => x.key === k); out.push(`${fl?.name || k}: ${Object.entries(v).filter(([, x]) => x !== undefined && x !== false).map(([kk, x]) => (kk === 'belowGrade' ? 'below grade' : `${({ elevation: 'level', floorToFloor: 'floor to floor', ceilingHeight: 'ceiling' })[kk]} ${x} m`)).join(', ')}`); }
  if (f.north !== undefined) out.push(`north ${f.north}°`);
  const L = { ground: 'ground contact', unconditioned: 'unconditioned space', exterior: 'outdoor air', adiabatic: 'conditioned space', conditioned: 'conditioned' };
  if (f.below) out.push(`below: ${L[f.below]}`);
  if (f.above) out.push(`above: ${f.above === 'exterior' ? 'roof' : L[f.above]}`);
  if (f.gaps) out.push(`undrawn areas: ${L[f.gaps] || f.gaps}`);
  if (f.openings) out.push(`windows ${f.openings.windowHeight} m high on a ${f.openings.windowSill} m sill, doors ${f.openings.doorHeight} m`);
  return out.join('; ') + '.';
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
          <span className="bm-formats">DXF · IFC · gbXML <Tip text="DXF: ASCII, one floor per file, rooms as closed polylines on a ROOM/SPACE/AREA layer; windows and doors as blocks; sections with level marks (FFL +3.500) give heights. IFC 2x3/IFC4 with IfcSpace. gbXML 0.37 or later. Revit: export IFC with rooms, or gbXML. DWG, RVT and PDF are not read." /></span>
          {ai.enabled && <label className="bm-consent"><input type="checkbox" checked={ai.consent} onChange={(e) => setAi({ ...ai, consent: e.target.checked })} /> Use AI <Tip text="Sends room numbers, names and your messages to the AI provider (Anthropic). Drawings and geometry are never sent." /></label>}
          <button type="submit" className="bm-primary" disabled={!files.length}>Submit</button>
        </div>
      </div>
      <p className="bm-privacy">Files are processed in your browser and are not uploaded.</p>
      <p className="bm-samples">Sample plans: {SAMPLES.map(([f, t], i) => <span key={f}>{i ? ' · ' : ''}<a href={'/hvac/building-model/samples/' + f} download>{t}</a></span>)} <Tip text="DXF plans without room boundaries, used in the Phase A benchmark. Big Floor Plans, CC BY 4.0 (bigfloorplans.com). Download, then attach." /></p>
    </form>
  );
}

// ---------------- conversation ----------------
function Chat({ msgs, busy, children }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy, children]);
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
function QuestionForm({ questions, raw, answers, onSubmit, disabled }) {
  const [f, setF] = useState({ floors: {}, openings: { windowHeight: answers.openings?.windowHeight ?? DEFAULT_SETTINGS.windowHeight, windowSill: answers.openings?.windowSill ?? DEFAULT_SETTINGS.windowSill, doorHeight: answers.openings?.doorHeight ?? DEFAULT_SETTINGS.doorHeight }, units: 0.001 });
  const has = (k) => questions.some((q) => q.kind === k);
  const fq = questions.find((q) => q.kind === 'floors');
  const setFloor = (key, k, v) => setF((s) => ({ ...s, floors: { ...s.floors, [key]: { ...(s.floors[key] || {}), [k]: v } } }));
  const floorsMissing = fq ? fq.floors : [];
  const missingCells = floorsMissing.flatMap((m) => m.what.map((w) => [m.key, w]));
  const ok = missingCells.every(([k, w]) => num(f.floors[k]?.[w]) !== undefined)
    && (!has('north') || num(f.north) !== undefined) && (!has('below') || f.below) && (!has('above') || f.above) && (!has('gaps') || f.gaps);
  const send = (e) => {
    e.preventDefault();
    const floors = {};
    for (const [k, v] of Object.entries(f.floors)) floors[k] = { elevation: num(v.elevation), floorToFloor: num(v.floorToFloor), ceilingHeight: num(v.ceilingHeight), belowGrade: v.belowGrade || undefined };
    for (const k of Object.keys(floors)) for (const kk of Object.keys(floors[k])) if (floors[k][kk] === undefined) delete floors[k][kk];
    onSubmit({ floors, north: has('north') ? num(f.north) : undefined, below: f.below, above: f.above, gaps: f.gaps, openings: has('openings') ? { windowHeight: num(f.openings.windowHeight), windowSill: num(f.openings.windowSill), doorHeight: num(f.openings.doorHeight) } : undefined, units: has('units') ? f.units : undefined });
  };
  return (
    <form className="bm-msg checker bm-q" onSubmit={send}>
      <span className="bm-who">Model check</span>
      {questions.map((q) => (
        <fieldset key={q.kind}>
          <legend>{q.text} {q.tip && <Tip text={q.tip} />}</legend>
          {q.kind === 'units' && <select value={f.units} onChange={(e) => setF({ ...f, units: +e.target.value })}>{[[0.001, 'Millimetres'], [0.01, 'Centimetres'], [1, 'Metres'], [0.0254, 'Inches'], [0.3048, 'Feet']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
          {q.kind === 'floors' && (
            <table className="bm-qt"><thead><tr><th>Floor</th><th>Level (m)</th><th>Floor to floor (m)</th><th>Clear ceiling (m)</th><th>Below grade</th></tr></thead>
              <tbody>{raw.floors.map((fl) => { const m = q.floors.find((x) => x.key === fl.key); const known = (k) => fl[k] ?? answers.floors[fl.key]?.[k];
                return <tr key={fl.key}><td>{fl.name}</td>{['elevation', 'floorToFloor', 'ceilingHeight'].map((k) => <td key={k}>{m?.what.includes(k) ? <input inputMode="decimal" required value={f.floors[fl.key]?.[k] ?? ''} onChange={(e) => setFloor(fl.key, k, e.target.value)} aria-label={`${fl.name} ${k}`} /> : <span className="bm-known">{known(k) !== undefined ? (+known(k)).toFixed(3) : 'from levels'}</span>}</td>)}
                  <td><input type="checkbox" checked={!!f.floors[fl.key]?.belowGrade} onChange={(e) => setFloor(fl.key, 'belowGrade', e.target.checked)} aria-label={`${fl.name} below grade`} /></td></tr>; })}</tbody></table>)}
          {q.kind === 'north' && <label className="bm-inl"><input inputMode="decimal" value={f.north ?? ''} onChange={(e) => setF({ ...f, north: e.target.value })} aria-label="True north" /> ° clockwise from plan up</label>}
          {q.kind === 'below' && <Radio name="below" value={f.below} set={(v) => setF({ ...f, below: v })} opts={[['ground', 'Ground contact'], ['unconditioned', 'Unconditioned space (parking, basement)'], ['exterior', 'Outdoor air (exposed floor)'], ['adiabatic', 'Conditioned space not modelled']]} />}
          {q.kind === 'above' && <Radio name="above" value={f.above} set={(v) => setF({ ...f, above: v })} opts={[['exterior', 'Roof (outdoor air)'], ['unconditioned', 'Unconditioned space'], ['adiabatic', 'Conditioned space not modelled']]} />}
          {q.kind === 'gaps' && <Radio name="gaps" value={f.gaps} set={(v) => setF({ ...f, gaps: v })} opts={[['conditioned', 'Conditioned'], ['unconditioned', 'Unconditioned'], ['exterior', 'Open to outdoors']]} />}
          {q.kind === 'openings' && <div className="bm-inl">{[['windowHeight', 'Window height'], ['windowSill', 'Window sill'], ['doorHeight', 'Door height']].map(([k, l]) => <label key={k}>{l} <input inputMode="decimal" value={f.openings[k]} onChange={(e) => setF({ ...f, openings: { ...f.openings, [k]: e.target.value } })} /> m</label>)}</div>}
        </fieldset>
      ))}
      <button className="bm-primary" disabled={disabled || !ok}>Continue</button>
    </form>
  );
}
function Radio({ name, value, set, opts }) {
  return <div className="bm-radio">{opts.map(([v, l]) => <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => set(v)} /> {l}</label>)}</div>;
}

function CategoryForm({ raw, answers, onSubmit, disabled }) {
  const rows = useMemo(() => categoryRows(raw, answers), [raw]);
  const [map, setMap] = useState(() => Object.fromEntries(rows.map((r) => [r.id, r.proposed])));
  return (
    <form className="bm-msg checker bm-q" onSubmit={(e) => { e.preventDefault(); onSubmit(map); }}>
      <span className="bm-who">Model check</span>
      <p>Room types found. Confirm conditioning by type; individual rooms can be changed in the workspace. <Tip text="Shafts, lift wells and voids are excluded from conditioned area and volume; their walls stay as internal partitions. Proposals come from room names (or the model file's condition type)." /></p>
      <table className="bm-qt cat"><thead><tr><th>Type</th><th className="n">Rooms</th><th className="n">m²</th><th>Names</th><th>Conditioning</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td>{r.label}</td><td className="n">{r.count}</td><td className="n">{f1(r.area)}</td><td className="names">{r.names.join(', ')}</td>
            <td><select value={map[r.id]} onChange={(e) => setMap({ ...map, [r.id]: e.target.value })}>{COND_OPTS.map((c) => <option key={c} value={c}>{CONDITIONING_LABEL[c]}</option>)}</select></td></tr>))}</tbody></table>
      <button className="bm-primary" disabled={disabled}>Build model</button>
    </form>
  );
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
  const rd = readiness(p);
  useEffect(() => { if (sel.type === 'space' && !space) setSel({ type: 'building' }); }, [p]);
  const pickSpace = (id) => { setSel({ type: 'space', id }); setSurf(null); };
  const pickSurface = (spaceId, sid) => { setSel({ type: 'space', id: spaceId }); setSurf(sid); };

  async function exportExcel() {
    const ExcelJS = (await import('exceljs/dist/exceljs.min.js')).default;
    const { buildWorkbook } = await import('../../lib/bm/excel');
    const g = exportGbxml(p);
    const wb = buildWorkbook(ExcelJS, p, { transfer: g.notes });
    const buf = await wb.xlsx.writeBuffer();
    download('building-envelope-schedule.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    say({ role: 'checker', text: `Excel exported: ${plural(p.building.spaces.length, 'room')}, ${plural(p.building.spaces.reduce((s, x) => s + x.surfaces.length, 0), 'room-side surface')}.${rd.ready ? '' : ` It lists ${plural(rd.blockers.length, 'open issue')} in "Assumptions and findings".`}` });
  }
  function exportXml() {
    if (!rd.ready) { say({ role: 'checker', text: `gbXML not exported: ${plural(rd.blockers.length, 'blocking issue')}.`, table: rd.blockers.slice(0, 12).map((b) => [b]), error: true }); return; }
    const g = exportGbxml(p), v = verifyRoundTrip(p, g.xml);
    if (!v.ok) { say({ role: 'checker', text: 'gbXML not exported: the read-back check did not reproduce the model quantities.', table: v.rows.map((r) => [r.check, f2(r.model), f2(r.gbxml)]), error: true }); return; }
    download('building-model.xml', g.xml, 'application/xml');
    say({ role: 'checker', text: `gbXML 0.37 exported: ${plural(g.surfaces, 'surface')}, ${plural(g.openings, 'opening')}. Read-back check passed (rooms, areas, volumes, envelope, openings). Import into HAP, IES VE or TRACE 3D Plus and confirm there; not transferred or interpreted differently:`, table: g.notes.map((n) => [n.item, n.detail]) });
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
          </> : <p className="bm-aioff">AI conversation is off on this server. Edit values in the schedule; the model recalculates. <Tip text="The AI service needs the site owner's approval for its running cost. Geometry, schedules and exports do not depend on it." /></p>}
        </form>
      </aside>
      <section className="bm-right">
        <div className="bm-top">
          <button type="button" onClick={() => { setSel({ type: 'building' }); setView('model'); }}>Building model view</button>
          <span className="bm-sp" />
          {!rd.ready && <button type="button" className="bm-issues" onClick={() => setSel({ type: 'building' })}>{plural(rd.blockers.length, 'issue')}</button>}
          <button type="button" className="bm-primary" onClick={exportExcel}>Export Building Excel</button>
          <button type="button" className="bm-primary" onClick={exportXml} title={rd.ready ? '' : 'Resolve blocking issues first'}>Export gbXML</button>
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
          <div className="bm-main">
            <div className="bm-sched">
              {sel.type === 'building' && <BuildingPanel p={p} answers={answers} settings={settings} edit={edit} />}
              {sel.type === 'floor' && <FloorPanel p={p} floorId={sel.id} edit={edit} onPick={pickSpace} />}
              {space && <SpacePanel p={p} s={space} edit={edit} surf={surf} setSurf={setSurf} />}
            </div>
            <div className="bm-view">
              <div className="bm-tabs" role="tablist">
                {[['drawing', 'Drawing'], ['model', '3D model'], ['hide', 'Hide']].map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{l}</button>)}
                <span className="bm-floorname">{p.building.floors.find((f) => f.id === floorId)?.name}</span>
              </div>
              {view === 'drawing' && <PlanView project={p} floorId={floorId} selSpace={space?.id} selSurface={surf} onPick={pickSpace} />}
              {view === 'model' && <Suspense fallback={<p className="bm-note">Loading 3D view…</p>}><ModelView project={p} selSpace={space?.id} selSurface={surf} onPick={pickSurface} floorOnly={false} /></Suspense>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Field({ label, children, tip }) { return <label className="bm-field"><span>{label}{tip && <> <Tip text={tip} /></>}</span>{children}</label>; }
function NumIn({ value, onCommit, step = 'any' }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input inputMode="decimal" value={v} step={step} onChange={(e) => setV(e.target.value)} onBlur={() => { const x = num(v); if (x !== undefined && x !== value) onCommit(x); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
function TextIn({ value, onCommit }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onCommit(v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function BuildingPanel({ p, answers, settings, edit }) {
  const sm = buildingSummary(p);
  const sev = { error: 'Error', warning: 'Warning', info: 'Info' };
  return (
    <div>
      <h2>{p.building.name}</h2>
      <div className="bm-grid">
        <table className="bm-kv"><tbody>
          {[['Floors', sm.floors], ['Rooms', sm.rooms], ['Room floor area', f2(sm.grossArea) + ' m²'], ['Conditioned area', f2(sm.conditionedArea) + ' m²'], ['Unconditioned / ventilated', f2(sm.unconditionedArea) + ' m²'], ['Excluded (shafts, voids)', f2(sm.excludedArea) + ' m²'], ['Conditioned air volume', f2(sm.conditionedAirVolume) + ' m³'],
            ['External wall gross / net', `${f2(sm.extWallGross)} / ${f2(sm.extWallNet)} m²`], ['Windows', f2(sm.windows) + ' m²'], ['External doors', f2(sm.extDoors) + ' m²'], ['External open passages', f2(sm.extPassages) + ' m²'], ['Windows / doors / passages', `${sm.count.window} / ${sm.count.door} / ${sm.count.passage}`], ['Roof', f2(sm.roof) + ' m²'], ['Ground slab', f2(sm.groundFloor) + ' m²'], ['Exposed floor', f2(sm.exposedFloor) + ' m²'], ['Partitions (once)', f2(sm.partitions) + ' m²']].map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
        </tbody></table>
        <table className="bm-tbl"><thead><tr><th>Orientation</th><th>Wall m²</th><th>Window m²</th><th>Net m²</th><th>WWR</th></tr></thead>
          <tbody>{sm.byDir.filter((d) => d.gross > 0).map((d) => <tr key={d.dir}><td>{d.dir}</td><td className="n">{f2(d.gross)}</td><td className="n">{f2(d.windows)}</td><td className="n">{f2(d.net)}</td><td className="n">{(d.wwr * 100).toFixed(1)} %</td></tr>)}</tbody></table>
      </div>
      <h3>Model basis</h3>
      <div className="bm-fields">
        <Field label="True north (°)" tip="Clockwise from plan up. 0 when the top of the plan is north."><NumIn value={p.north.deg} onCommit={(v) => edit((a) => { a.north = ((v % 360) + 360) % 360; })} /></Field>
        <Field label="Below lowest floor"><select value={answers.below || ''} onChange={(e) => edit((a) => { a.below = e.target.value; })}><option value="" disabled>–</option><option value="ground">Ground contact</option><option value="unconditioned">Unconditioned space</option><option value="exterior">Outdoor air</option><option value="adiabatic">Conditioned, not modelled</option></select></Field>
        <Field label="Above top floor"><select value={answers.above || ''} onChange={(e) => edit((a) => { a.above = e.target.value; })}><option value="" disabled>–</option><option value="exterior">Roof</option><option value="unconditioned">Unconditioned space</option><option value="adiabatic">Conditioned, not modelled</option></select></Field>
        <Field label="Undrawn enclosed areas" tip="Areas between rooms without a room boundary."><select value={answers.gaps || ''} onChange={(e) => edit((a) => { a.gaps = e.target.value || undefined; })}><option value="">Not stated</option><option value="conditioned">Conditioned</option><option value="unconditioned">Unconditioned</option><option value="exterior">Open to outdoors</option></select></Field>
        <Field label="Window height (m)" tip="Openings without a height in the drawing."><NumIn value={answers.openings?.windowHeight ?? settings.windowHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowHeight: v }; })} /></Field>
        <Field label="Window sill (m)"><NumIn value={answers.openings?.windowSill ?? settings.windowSill} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), windowSill: v }; })} /></Field>
        <Field label="Door height (m)"><NumIn value={answers.openings?.doorHeight ?? settings.doorHeight} onCommit={(v) => edit((a) => { a.openings = { ...(a.openings || {}), doorHeight: v }; })} /></Field>
        <Field label="Max partition thickness (m)" tip="Room faces closer than this, facing each other, are one partition."><NumIn value={settings.maxWall} onCommit={(v) => edit((a, s) => { s.maxWall = Math.min(Math.max(v, 0.05), 2); })} /></Field>
        <Field label="Vertex join (mm)" tip="Room corners closer than this are joined (drafting gaps). Larger gaps are reported, not repaired."><NumIn value={settings.snapTol * 1000} onCommit={(v) => edit((a, s) => { s.snapTol = Math.min(Math.max(v, 0), 100) / 1000; })} /></Field>
      </div>
      <h3>Findings</h3>
      <table className="bm-tbl"><thead><tr><th>Level</th><th>Finding</th><th>Status</th></tr></thead>
        <tbody>{[...p.findings].sort((a, b) => ['error', 'warning', 'info'].indexOf(a.severity) - ['error', 'warning', 'info'].indexOf(b.severity)).map((f) => <tr key={f.id} className={f.severity}><td>{sev[f.severity]}</td><td>{f.message}</td><td>{f.resolved === 'auto' ? 'Resolved automatically' : f.resolved === 'user' ? 'Stated' : 'Open'}</td></tr>)}</tbody></table>
      <h3>Assumptions</h3>
      <ul className="bm-list">{p.assumptions.map((a) => <li key={a.id}>{a.text} <span className="bm-src">({a.source === 'user' ? 'stated' : a.source === 'drawing' ? 'drawing' : 'default'})</span></li>)}</ul>
      <h3>Floors</h3>
      <table className="bm-tbl"><thead><tr><th>Floor</th><th>Level m</th><th>Floor to floor m</th><th>Clear ceiling m</th><th>Source</th></tr></thead>
        <tbody>{p.building.floors.map((f) => <tr key={f.id}><td>{f.name}</td><td className="n">{f.elevation.toFixed(3)}</td><td className="n">{f.floorToFloor.toFixed(3)}</td><td className="n">{f.ceilingHeight.toFixed(3)}</td><td className="src">{f.heightSource.elevation}</td></tr>)}</tbody></table>
    </div>
  );
}

function FloorPanel({ p, floorId, edit, onPick }) {
  const f = p.building.floors.find((x) => x.id === floorId);
  const rooms = p.building.spaces.filter((s) => s.floorId === floorId).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  if (!f) return null;
  const set = (k) => (v) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), [k]: v }; });
  return (
    <div>
      <h2>{f.name}</h2>
      <div className="bm-fields">
        <Field label="Level (m)"><NumIn value={f.elevation} onCommit={set('elevation')} /></Field>
        <Field label="Floor to floor (m)" tip="Wall heights and analytical volume."><NumIn value={f.floorToFloor} onCommit={set('floorToFloor')} /></Field>
        <Field label="Clear ceiling (m)" tip="Air volume."><NumIn value={f.ceilingHeight} onCommit={set('ceilingHeight')} /></Field>
        <Field label="Below grade"><input type="checkbox" checked={f.belowGrade} onChange={(e) => edit((a) => { a.floors[f.id] = { ...(a.floors[f.id] || {}), belowGrade: e.target.checked }; })} /></Field>
      </div>
      <table className="bm-tbl click"><thead><tr><th>No.</th><th>Name</th><th>Category</th><th>Conditioning</th><th>Area m²</th><th>Clear h m</th><th>Air vol m³</th><th>Ext. wall m²</th><th>Window m²</th></tr></thead>
        <tbody>{rooms.map((s) => { const h = roomHeader(p, s); const win = s.surfaces.flatMap((x) => x.openings).filter((o) => o.type === 'window').reduce((q, o) => q + o.area, 0);
          return <tr key={s.id} onClick={() => onPick(s.id)}><td>{s.number}</td><td>{s.name}</td><td>{h.category}</td><td>{h.conditioning}</td><td className="n">{f2(s.floorArea)}</td><td className="n">{f2(s.clearHeight)}</td><td className="n">{f2(s.airVolume)}</td><td className="n">{f2(s.surfaces.filter((x) => x.kind === 'wall' && x.boundary === 'exterior').reduce((q, x) => q + x.grossArea, 0))}</td><td className="n">{f2(win)}</td></tr>; })}</tbody>
        <tfoot><tr><td colSpan={4}>{plural(rooms.length, 'room')}</td><td className="n">{f2(rooms.reduce((q, s) => q + s.floorArea, 0))}</td><td /><td className="n">{f2(rooms.reduce((q, s) => q + s.airVolume, 0))}</td><td /><td /></tr></tfoot>
      </table>
    </div>
  );
}

function SpacePanel({ p, s, edit, surf, setSurf }) {
  const h = roomHeader(p, s);
  const rows = s.surfaces.map((x) => surfaceRow(p, x));
  const setSp = (k) => (v) => edit((a) => { a.spaces[s.id] = { ...(a.spaces[s.id] || {}), [k]: v }; });
  const tot = (f) => rows.filter(f).reduce((q, r) => q + r.gross, 0);
  return (
    <div>
      <h2>{s.number} {s.name}</h2>
      <div className="bm-fields">
        <Field label="Number"><TextIn value={s.number} onCommit={setSp('number')} /></Field>
        <Field label="Name"><TextIn value={s.name} onCommit={setSp('name')} /></Field>
        <Field label="Category"><select value={s.category} onChange={(e) => setSp('category')(e.target.value)}>{categoryOptions().map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
        <Field label="Conditioning"><select value={s.conditioning} onChange={(e) => setSp('conditioning')(e.target.value)}>{COND_OPTS.map((c) => <option key={c} value={c}>{CONDITIONING_LABEL[c]}</option>)}</select></Field>
        <Field label="Clear height (m)"><NumIn value={+s.clearHeight.toFixed(3)} onCommit={setSp('clearHeight')} /></Field>
      </div>
      <dl className="bm-facts">
        <div><dt>Floor</dt><dd>{h.floor}</dd></div><div><dt>Level</dt><dd>{s.z0.toFixed(3)} m</dd></div><div><dt>Area</dt><dd>{f2(s.floorArea)} m²</dd></div>
        <div><dt>Air volume</dt><dd>{f2(s.airVolume)} m³</dd></div><div><dt>Analytical volume <Tip text="Floor to the analytical top (floor above or roof plane)." /></dt><dd>{f2(s.shellVolume)} m³</dd></div>
        <div><dt>Perimeter</dt><dd>{f2(s.perimeter)} m</dd></div><div><dt>Envelope gross</dt><dd>{f2(h.envGross)} m²</dd></div><div><dt>Envelope net</dt><dd>{f2(h.envNet)} m²</dd></div>
        <div><dt>Walls</dt><dd>{f2(tot((r) => r.kind === 'Wall'))} m²</dd></div><div><dt>Top</dt><dd>{s.top.kind === 'flat' ? 'Flat' : 'Sloped plane'}</dd></div>
        <div className="src"><dt>Source</dt><dd>{h.source}{h.labelSource && ` · label ${h.labelSource}`}{h.shaft && ` · vertical shaft ${h.shaft}`}</dd></div>
      </dl>
      <table className="bm-tbl click"><thead><tr><th>Surface</th><th>Type</th><th>Boundary</th><th>Adjacent</th><th>Orientation</th><th>Tilt</th><th>Gross m²</th><th>Window m²</th><th>Door m²</th><th>Passage m²</th><th>Net m²</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className={(r.id === surf ? 'on ' : '') + (r.unresolved ? 'error' : '')} onClick={() => setSurf(r.id === surf ? null : r.id)}>
          <td title={r.id}>{r.kind}</td><td>{r.type}</td><td>{r.boundary}{r.note && <> <Tip text={r.note} /></>}</td><td>{r.adjacent}</td><td>{r.orientation}</td><td className="n">{r.tilt.toFixed(0)}°</td>
          <td className="n">{f2(r.gross)}</td><td className="n">{r.windows ? f2(r.windows) : ''}</td><td className="n">{r.doors ? f2(r.doors) : ''}</td><td className="n">{r.passages ? f2(r.passages) : ''}</td><td className="n">{f2(r.net)}</td></tr>)}</tbody></table>
      {h.findings.length > 0 && <><h3>Findings</h3><ul className="bm-list">{h.findings.map((f) => <li key={f.id} className={f.severity}>{f.message}</li>)}</ul></>}
    </div>
  );
}
