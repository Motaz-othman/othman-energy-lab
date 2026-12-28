// Building Model & Area Schedule Generator: upload → a complete engineering model at once. Everything the drawings state
// is extracted; everything they do not state gets a preliminary engineering assumption (space categories from room
// names, category / floor / project heights, boundary conditions), marked Assumed so the engineer can review it later.
// Nothing blocks the workspace: the assumptions register lists every assumed, missing or conflicting item for
// individual or bulk confirmation. Each edit recalculates the model without re-reading the drawings.
// All drawing processing runs in a browser worker (src/lib/bm/worker.ts); nothing is uploaded. The optional AI step
// (api/bm-ai) receives room names and the user's message only, after explicit consent, and only when the server enables it.
import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { emptyAnswers } from '../../lib/bm/build';
import { DEFAULT_SETTINGS } from '../../lib/bm/types';
import { buildingSummary, requirements, outstanding } from '../../lib/bm/schedule';
import { exportGbxml, verifyRoundTrip } from '../../lib/bm/gbxml';
import { Tip, plural, num, COND_OPTS } from './bm-ui.jsx';
import { FILE_LIMIT_BYTES } from '../../lib/bm/limits';
import { serializeProject, parseProject, PROJECT_EXT } from '../../lib/bm/projectfile';
import { BuildingPanel, FloorPanel, SpacePanel } from './BuildingSheets.jsx';
import PlanView from './PlanView.jsx';
const ModelView = lazy(() => import('./ModelView.jsx'));

const ACCEPT = '.dxf,.dwg,.ifc,.xml,.gbxml,.oelbm';
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '–');
const fq = (x, d = 2) => (x.v === null ? 'missing' : x.v.toFixed(d));   // text form of a quantity for messages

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
  call.cancel = () => { for (const id of pending.current.keys()) ref.current.postMessage({ type: 'cancel', target: id }); };
  // stop now: the worker is replaced; the current import is abandoned
  call.stopNow = () => { ref.current?.terminate(); for (const [, p] of pending.current) p.rej(new Error('Reading stopped. Nothing from this import was kept; add the drawings again, a few at a time if one is very large.')); pending.current.clear(); start(); };
  return call;
}

export default function BuildingModelApp() {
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
  const [ai, setAi] = useState({ enabled: false, consent: false });
  const [scales, setScales] = useState({});
  const [nav, setNav] = useState(null);              // navigation request from the assistant panel (e.g. open the register)
  const bufs = useRef([]);
  const say = (m) => setMsgs((l) => [...l, { id: Math.random().toString(36).slice(2), ...m }]);

  useEffect(() => { fetch('/api/bm-ai/', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { enabled: false })).then((d) => setAi((a) => ({ ...a, enabled: !!d.enabled }))).catch(() => {}); }, []);

  async function importFiles(list, sc = scales) {
    // checked before anything is read; the File objects are kept (read again from disk when units change), not copies
    const total = list.reduce((t, f) => t + f.size, 0);
    if (total > FILE_LIMIT_BYTES) throw new Error(`The files total ${(total / 1e6).toFixed(total > FILE_LIMIT_BYTES * 0.98 ? 1 : 0)} MB; at most ${FILE_LIMIT_BYTES / 1e6} MB can be read in one go in the browser. Read the floors in smaller groups, or save very large drawings as one floor per file.`);
    // the File handles go to the worker (no bytes copied); it reads one drawing at a time
    bufs.current = list;
    const r = await call({ type: 'import', files: list.map((f) => ({ name: f.name, file: f })), scales: sc }, [], (p) => setBusy(`Reading drawing ${p.index + 1} of ${p.total}: ${p.file} (${(p.bytes / 1e6).toFixed(p.bytes < 1e7 ? 1 : 0)} MB)…`));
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
    const proj = files.filter((f) => f.name.toLowerCase().endsWith(PROJECT_EXT));
    if (proj.length) return openProject(proj[0], files.length > 1);
    setPhase('reading');
    say({ role: 'user', text: note.trim() || '', files: files.map((f) => f.name) });
    setBusy('Reading drawings…'); setStopping(false);
    try {
      const c = await importFiles(files);
      setRaw(c);
      if (!c.rooms.length) {
        say({ role: 'checker', text: interpretation(c, null), errors: c.errors });
        const why = (c.findings || []).filter((f) => f.severity === 'error').map((f) => f.message);
        say({ role: 'checker', text: `No rooms were found, so no model can be built. ${why.length ? why.slice(0, 3).join(' ') : 'DXF plans need room boundaries (closed polylines on a ROOM, SPACE or AREA layer) or walls the detector can close; IFC files need IfcSpace elements; gbXML needs Space geometry.'}`, error: true });
        setBusy(''); return;
      }
      let a = emptyAnswers();
      if (note.trim() && ai.enabled && ai.consent) a = await askAi(note.trim(), c, a, null);
      setBusy('Building model…');
      const r = await rebuild(c, a);
      setAnswers(a);
      say({ role: 'checker', text: interpretation(c, r.project), errors: c.errors });
      say({ role: 'checker', text: readyText(r.project) });
      if (note.trim() && !(ai.enabled && ai.consent)) say({ role: 'checker', text: 'Your instructions are kept with the project. AI interpretation is off, so they were not applied automatically.' });
      setPhase('workspace');
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }

  // Open a saved project: the model is rebuilt from the saved extraction and edits; no drawing is needed
  async function openProject(file, extra) {
    setPhase('reading'); say({ role: 'user', text: '', files: [file.name] }); setBusy('Opening project…');
    try {
      const f = parseProject(await file.text());
      bufs.current = []; setRaw(f.coordinated); setAnswers(f.answers); setSettings(f.settings); setScales(f.scales || {});
      const r = await rebuild(f.coordinated, f.answers, f.settings);
      say({ role: 'checker', text: `Project opened (saved ${new Date(f.savedAt).toLocaleString()}): ${plural(r.project.building.spaces.length, 'room')} from ${f.sources.map((x) => x.file).join(', ') || 'no source list'}. The original drawings are not part of the project file; schedules, edits and exports work without them.${extra ? ' Only the project file was opened; to add drawings, start a new import.' : ''}` });
      setPhase('workspace');
    } catch (err) { say({ role: 'checker', text: err.message, error: true }); }
    setBusy('');
  }
  function saveProject() {
    const text = serializeProject({ name: 'Building 01', coordinated: raw, answers, settings, scales });
    const base = (raw.sources?.[0]?.file || 'building-model').replace(/\.[^.]+$/, '');
    download(base + PROJECT_EXT, text, 'application/json');
    say({ role: 'checker', text: `Project saved to your device (${(text.length / 1e6).toFixed(text.length < 1e6 ? 2 : 1)} MB): extracted geometry, your edits and settings. Drawings are not included; open the file here later with ＋ Attach.` });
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
  // no re-extraction. A short note reports what was settled.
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
    if (!bufs.current.length) { say({ role: 'checker', text: 'Changing the drawing units re-reads the drawings, which are not part of a saved project. Start a new import with the drawings to change the units.', error: true }); return; }
    setBusy('Re-reading drawings at the new scale…');
    const before = project ? outstanding(project) : [];
    try {
      const sc = { ...scales }; for (const f of fileList) sc[f] = unit;
      setScales(sc);
      const c = await importFiles(bufs.current, sc); setRaw(c);
      const a = { ...structuredClone(answers), unitsConfirmed: true }; setAnswers(a);
      say({ role: 'user', text: `Drawing units: ${UNIT_OPTS.find((u) => u[0] === unit)?.[1].toLowerCase()}.` });
      const r = await rebuild(c, a);
      say({ role: 'checker', text: 'Drawings read again at the new scale; your other edits are kept. ' + recalcText(before, outstanding(r.project), r.project) });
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
    <Chat msgs={msgs} busy={busy} stopping={stopping} onStop={busy.startsWith('Reading drawing') ? () => { if (stopping) call.stopNow(); else { setStopping(true); call.cancel(); } } : null}>
      {phase === 'workspace' && project && <OpenItems questions={questions} edit={edit} setUnits={setUnits} disabled={!!busy} onReview={() => setNav({ t: Date.now(), tab: 'assumptions' })} />}
    </Chat>
  );
  if (phase !== 'workspace' || !project) return <div className="bm-chatonly">{chat}</div>;
  return <Workspace onSave={saveProject} project={project} chat={chat} ai={ai} setAi={setAi} onSend={workspaceMessage} edit={edit} answers={answers} settings={settings} say={say} busy={busy} nav={nav} />;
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
  const sm = buildingSummary(p), out = outstanding(p);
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
          <span className="bm-formats">DXF · DWG · IFC · gbXML <Tip text="DXF: ASCII, one floor per file; rooms as closed polylines on a ROOM/SPACE/AREA layer, or walls the detector can close; windows and doors as blocks; sections with level marks (FFL +3.500) give heights. IFC 2x3/IFC4 with IfcSpace. gbXML 0.37 or later. Revit (RVT is not read): File → Export → gbXML with Use Room/Space Volumes and export category Rooms; or File → Export → IFC, IFC4 Reference View or IFC2x3 Coordination View 2.0, Space boundaries 1st Level, rooms exported. Rooms must be placed and bounded. DWG: AutoCAD 2018 format only (written by AutoCAD 2018 and later), converted to DXF in your browser with LibreDWG; older DWG files are refused, save them as 2018 DWG or DXF. A saved project (.oelbm) reopens here without the drawings. Size: up to 500 MB in total; a DWG up to 40 MB (larger drawings: save as DXF, which is read up to 500 MB). PDF is not read." /></span>
          {ai.enabled && <label className="bm-consent"><input type="checkbox" checked={ai.consent} onChange={(e) => setAi({ ...ai, consent: e.target.checked })} /> Use AI <Tip text="Sends room numbers, names and your messages to the AI provider (Anthropic). Drawings and geometry are never sent." /></label>}
          <button type="submit" className="bm-primary" disabled={!files.length}>Submit</button>
        </div>
      </div>
      <p className="bm-privacy">Files are processed in your browser and are not uploaded. <span className="bm-lic">DWG reading: <a href="https://github.com/mlightcad/libredwg-web/tree/v0.10.1" target="_blank" rel="noopener">LibreDWG (libredwg-web 0.10.1)</a>, <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">GPL-3.0</a>, loaded as a separate module only when a DWG is attached.</span></p>
    </form>
  );
}

// ---------------- assistant panel ----------------
function Chat({ msgs, busy, onStop, stopping, children }) {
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

// ---------------- workspace ----------------
function Workspace({ onSave, project, chat, ai, setAi, onSend, edit, answers, settings, say, busy, nav }) {
  const p = project;
  const [sel, setSel] = useState({ type: 'building' });
  const [bTab, setBTab] = useState('floors');
  const [surf, setSurf] = useState(null);
  const [hi, setHi] = useState(null);                 // room highlighted from the floor schedule
  const [planFloor, setPlanFloor] = useState(null);
  const [open, setOpen] = useState(() => new Set(['B', ...p.building.floors.map((f) => f.id)]));
  const [view, setView] = useState('drawing');
  const [text, setText] = useState('');
  const space = sel.type === 'space' ? p.building.spaces.find((s) => s.id === sel.id) : null;
  const floorId = space?.floorId || (sel.type === 'floor' ? sel.id : planFloor || p.building.floors[0]?.id);
  const gb = requirements(p, 'gbxml');
  const out = outstanding(p);
  const cnt = (s) => out.filter((o) => o.st === s).length;
  useEffect(() => { if (sel.type === 'space' && !space) setSel({ type: 'building' }); }, [p]);
  useEffect(() => { if (nav) { setSel({ type: 'building' }); setBTab(nav.tab); } }, [nav]);
  const pickSpace = (id) => { setSel({ type: 'space', id }); setSurf(null); };
  const openFloor = (id) => { setSel({ type: 'floor', id }); setHi(null); setOpen((s) => new Set([...s, id])); };
  // schedule / drawing divider: share of the right-hand workspace given to the schedule (default 55 %)
  const main = useRef(null);
  const [split, setSplit] = useState(() => { const x = parseFloat(localStorage.getItem('bm-split')); return x > 0.1 && x < 0.9 ? x : 0.55; });
  const setSplitS = (x) => { const v = Math.min(0.85, Math.max(0.15, x)); setSplit(v); try { localStorage.setItem('bm-split', String(v)); } catch { /* private mode */ } };
  const drag = (e) => { e.preventDefault(); const el = e.currentTarget; el.setPointerCapture(e.pointerId); const r = main.current.getBoundingClientRect();
    const mv = (ev) => setSplitS((ev.clientY - r.top) / r.height); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); };
  const pickSurface = (spaceId, sid) => { setSel({ type: 'space', id: spaceId }); setSurf(sid); };
  // in the floor schedule a click in the drawing highlights the row; elsewhere it opens the room
  const planPick = (id) => (sel.type === 'floor' ? setHi(id) : pickSpace(id));

  async function exportExcel() {
    const ExcelJS = (await import('exceljs/dist/exceljs.min.js')).default;
    const { buildWorkbook } = await import('../../lib/bm/excel');
    const g = exportGbxml(p);
    const wb = buildWorkbook(ExcelJS, p, { transfer: g.notes, answers });
    const buf = await wb.xlsx.writeBuffer();
    download('building-envelope-schedule.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    say({ role: 'checker', text: `Excel exported: ${plural(p.building.spaces.length, 'room')}, ${plural(p.building.spaces.reduce((s, x) => s + x.surfaces.length, 0), 'room-side surface')}.${out.length ? ` ${plural(out.length, 'open item')} in the "Assumptions register" sheet; assumed cells yellow, missing amber, conflicts red.` : ' Nothing is open.'}` });
  }
  function exportXml() {
    if (!gb.ready) { say({ role: 'checker', text: 'gbXML waits for the following (assumed values do not block it). The Excel schedule can be exported meanwhile.', table: gb.blockers.slice(0, 12).map((b) => [b]), error: true }); return; }
    const g = exportGbxml(p), v = verifyRoundTrip(p, g.xml);
    if (!v.ok) { say({ role: 'checker', text: 'gbXML not exported: the read-back check did not reproduce the model quantities.', table: v.rows.map((r) => [r.check, f2(r.model), f2(r.gbxml)]), error: true }); return; }
    download('building-model.xml', g.xml, 'application/xml');
    const nA = cnt('assumed');
    say({ role: 'checker', text: `gbXML 0.37 exported: ${plural(g.surfaces, 'surface')}, ${plural(g.openings, 'opening')}. Read-back check passed (rooms, areas, volumes, envelope, openings).${nA ? ` Includes ${plural(nA, 'unconfirmed assumption')} (Building › Assumptions).` : ''} Import into HAP, IES VE or TRACE 3D Plus and confirm there; not transferred or interpreted differently:`, table: g.notes.map((n) => [n.item, n.detail]) });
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
          </> : <p className="bm-aioff">AI conversation is off. Edit values in the schedules; the model recalculates. <Tip text="The AI service needs the site owner's approval for its running cost. Geometry, classification, schedules, calculations and exports do not depend on it." /></p>}
        </form>
      </aside>
      <section className="bm-right">
        <div className="bm-top">
          <button type="button" onClick={() => { setSel({ type: 'building' }); setView('model'); }}>Building model view</button>
          <span className="bm-sp" />
          {out.length > 0 && <button type="button" className={'bm-outst' + (cnt('missing') || cnt('conflict') ? ' warn' : '')} onClick={() => { setSel({ type: 'building' }); setBTab('assumptions'); }} title="Open the assumptions register">
            {[cnt('missing') && `${cnt('missing')} missing`, cnt('conflict') && `${cnt('conflict')} conflict${cnt('conflict') > 1 ? 's' : ''}`, cnt('assumed') && `${cnt('assumed')} assumed`].filter(Boolean).join(' · ')}</button>}
          <button type="button" onClick={onSave} title="Save the project to your device (extracted geometry, edits, settings; not the drawings). Open it later with ＋ Attach.">Save project</button>
          <button type="button" className="bm-primary" onClick={exportExcel}>Export Building Excel</button>
          <button type="button" className={'bm-primary' + (gb.ready ? '' : ' wait')} onClick={exportXml} title={gb.ready ? '' : 'Needs: ' + gb.blockers.join(' ')}>Export gbXML</button>
        </div>
        <div className="bm-body">
          <nav className="bm-tree" aria-label="Building">
            <button type="button" className={'t0' + (sel.type === 'building' ? ' on' : '')} onClick={() => { setSel({ type: 'building' }); toggle('B'); }}><b>{open.has('B') ? '▾' : '▸'}</b>{p.building.name}</button>
            {open.has('B') && p.building.floors.map((f) => (
              <div key={f.id}>
                <button type="button" className={'t1' + (sel.type === 'floor' && sel.id === f.id ? ' on' : '')} onClick={() => { if (sel.type === 'floor' && sel.id === f.id) toggle(f.id); else openFloor(f.id); }}><b>{open.has(f.id) ? '▾' : '▸'}</b>{f.name}</button>
                {open.has(f.id) && p.building.spaces.filter((s) => s.floorId === f.id).sort((a, b) => (!a.name - !b.name) || a.number.localeCompare(b.number, undefined, { numeric: true })).map((s) => (
                  <button type="button" key={s.id} className={'t2' + (space?.id === s.id ? ' on' : '') + (s.findings.some((id) => p.findings.find((x) => x.id === id)?.severity === 'error') ? ' bad' : '')} onClick={() => pickSpace(s.id)}>
                    {s.number} {s.name || <span className="bm-unnamed" title="No room name in the drawing: name it in the room or floor schedule">Unnamed space</span>}</button>))}
              </div>))}
          </nav>
          <div className="bm-main" ref={main}>
            <div className="bm-sched room" style={view === 'hide' ? undefined : { flex: '0 0 ' + (split * 100).toFixed(1) + '%' }}>
              {sel.type === 'building' && <BuildingPanel p={p} answers={answers} settings={settings} edit={edit} tab={bTab} setTab={setBTab} openFloor={openFloor} pickFloor={setPlanFloor} openSpace={pickSpace} />}
              {sel.type === 'floor' && <FloorPanel p={p} answers={answers} floorId={sel.id} edit={edit} onPick={setHi} onOpen={pickSpace} hi={hi} />}
              {space && <SpacePanel p={p} s={space} edit={edit} surf={surf} setSurf={setSurf} />}
            </div>
            {view !== 'hide' && <div className="bm-split" role="separator" aria-orientation="horizontal" aria-label="Resize schedule and drawing" aria-valuenow={Math.round(split * 100)} aria-valuemin={15} aria-valuemax={85} tabIndex={0} onPointerDown={drag} onDoubleClick={() => setSplitS(0.55)} onKeyDown={(e) => { if (e.key === 'ArrowUp') setSplitS(split - 0.03); if (e.key === 'ArrowDown') setSplitS(split + 0.03); }} />}
            <div className="bm-view">
              <div className="bm-tabs" role="tablist">
                {[['drawing', 'Drawing'], ['model', '3D model'], ['hide', 'Hide']].map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{l}</button>)}
                <span className="bm-floorname">{p.building.floors.find((f) => f.id === floorId)?.name}</span>
              </div>
              {view === 'drawing' && <PlanView onNorth={(v) => edit((a) => { a.north = v; }, `True north ${v}° clockwise from plan up.`)} project={p} floorId={floorId} selSpace={space?.id || (sel.type === 'floor' ? hi : null)} selSurface={surf} onPick={planPick} />}
              {view === 'model' && <Suspense fallback={<p className="bm-note">Loading 3D view…</p>}><ModelView project={p} selSpace={space?.id || (sel.type === 'floor' ? hi : null)} selSurface={surf} onPick={pickSurface} floorOnly={false} /></Suspense>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
