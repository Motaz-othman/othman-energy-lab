// Module worker: file reading and the geometry engine run off the main thread, entirely in the browser.
// Messages: {id, type:'import', files:[{name, buf}]} → {coordinated}; {id, type:'build', coordinated, answers, settings} → {project, questions}
import { readDxf } from './dxf';
import { dwgVersion, dwgRejection, dwgToDxf } from './dwg';
import { readGbxml, exportGbxml } from './gbxml';
import { readIfc } from './ifc';
import { coordinate, type Coordinated } from './coordinate';
import { buildFull, rebuild, type ThermalState } from './thermal/incremental';
import { essentialQuestions } from './questions';
import { geometrySession } from './ai/geometry/session';
import { startInvestigation, runInvestigatorTool, type InvState } from './ai/investigator/tools';
import { DEFAULT_SETTINGS, type RawImport } from './types';
import { applyScheduleEvidence } from './interpret/resolve';
import { renderSheet } from './interpret/raw';
import { linkDocuments } from './interpret/crossdoc';
import type { ScheduleEntry } from './interpret/types';
import { reconcile } from './interpret/reconcile';
import { stampAi } from './interpret/trace';

let ifcApi: any = null, W: any = null;
async function ifcLib() {
  if (ifcApi) return;
  W = await import('web-ifc');
  const wasm = (await import('web-ifc/web-ifc.wasm?url')).default;
  ifcApi = new W.IfcAPI();
  await ifcApi.Init(() => wasm, true);
}

import { FILE_LIMIT_BYTES, DWG_LIMIT_BYTES, checkBatch, checkMemory } from './limits';
const calibration = new Map<number,(v:number|null)=>void>();
const paused = new Set<number>();
// One drawing at a time: each file is read from disk only when its turn comes and its bytes are dropped after extraction,
// so peak memory is one drawing, not the whole set. 'cancel' stops before the next drawing; drawings already read are kept.
const cancelled = new Set<number>();
// the last thermal model, kept so that an edit (engineer or AI correction) recalculates only the spaces it affects. The
// drawing arrives as a copy with every message, so it is recognised by a fingerprint of what the build reads from it
let thermal: { key: string; st: ThermalState } | null = null;
const fingerprint = (c: Coordinated) => { const s = JSON.stringify([c.floors, c.rooms, c.openings, (c as any).conditions, c.maxWallHint, c.findings, c.notes]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return s.length + ':' + (h >>> 0).toString(36); };
// the AI investigation in progress: the model calls tools, the tools run here on the device against this state
let inv: { key: string; st: InvState } | null = null;
// the model already built for these inputs (the incremental state equals a full build), copied so a check cannot alter it
const current = (c: Coordinated, ans: unknown, settings: unknown, name?: string) => {
  if (!thermal || thermal.key !== fingerprint(c) + '|' + (name || '') || JSON.stringify(thermal.st.ans) !== JSON.stringify(ans) || JSON.stringify(thermal.st.settings) !== JSON.stringify(settings)) return undefined;
  const p = structuredClone(thermal.st.project); delete (p as any).recalc; return p;
};
const sizeOf = (f: { buf?: ArrayBuffer; file?: Blob }) => (f.buf ? f.buf.byteLength : f.file?.size || 0);

// one read of the drawings (also called again by the reconciliation, with some AI statements withdrawn)
// reads kept between the quick read before Generate and Generate itself: the same file read with the same settings gives
// the same result, so it is not read twice. DXF, DWG and IFC only (a PDF's scale may be confirmed differently at Generate);
// only the latest batch is kept, and only while its files stay small enough for the copy to be affordable.
let readCache = new Map<string, RawImport>();
const CACHE_MAX_BYTES = 120e6;
async function importAll(id: number, data: any): Promise<Coordinated & { conditions?: Record<string, string>; errors?: string[] }> {
  const files: { name: string; buf?: ArrayBuffer; file?: Blob }[] = data.files;
  checkBatch(files.map(f=>({name:f.name,size:sizeOf(f)})));
  const parts: RawImport[] = [];
  const conditions: Record<string, string> = {};
  const errors: string[] = [];
  const stats: { file: string; bytes: number; readMs: number; parseMs: number; ok: boolean }[] = [];
  const skipped: string[] = [];
  const keep = files.reduce((t, f) => t + sizeOf(f), 0) <= CACHE_MAX_BYTES, nextCache = new Map<string, RawImport>();
  for (let k = 0; k < files.length; k++) {
    const src = files[k];
    await new Promise(r=>setTimeout(r,10));
    while(paused.has(id)) await new Promise(r=>setTimeout(r,100));
    if (cancelled.has(id)) { skipped.push(src.name); continue; }
    (self as any).postMessage({ id, progress: { index: k, total: files.length, file: src.name, bytes: sizeOf(src) } });
    const ext = src.name.toLowerCase().split('.').pop();
    const t0 = performance.now(); let t1 = t0, ok = false;
    const ck = ['dxf', 'dwg', 'ifc'].includes(ext || '') ? JSON.stringify([src.name, sizeOf(src), (src.file as File | undefined)?.lastModified ?? 0, data.engine === 'v2' ? 'v2' : 'v1', data.pref, data.scales?.[src.name] ?? null, !!data.prep, data.ai?.[src.name] ?? null]) : '';
    const hit = ck ? readCache.get(ck) : undefined;
    if (hit) { parts.push(structuredClone(hit)); nextCache.set(ck, hit); stats.push({ file: src.name, bytes: sizeOf(src), readMs: 0, parseMs: 0, ok: true }); src.buf = undefined; continue; }
    const n0 = parts.length;
    try {
      if(ext==='dwg' && sizeOf(src)>DWG_LIMIT_BYTES) throw Error(src.name+' exceeds the DWG limit of '+DWG_LIMIT_BYTES/1e6+' MB. Save as DXF.');
      checkMemory(src.name,sizeOf(src),(performance as any).memory);
      const f = { name: src.name, buf: src.buf || (await src.file!.arrayBuffer()) };
      t1 = performance.now();
      if (ext === 'dxf') { parts.push(readDxf(new Uint8Array(f.buf), f.name, f.name, { wallPref: data.pref, arcTol: DEFAULT_SETTINGS.arcTol, bytes: f.buf.byteLength, scale: data.scales?.[f.name], engine: data.engine === 'v2' ? 'v2' : 'v1', ai: data.ai?.[f.name], prep: !!data.prep })); }
      else if (ext === 'dwg') {
        const v = dwgVersion(f.buf);
        if (!v?.accepted) throw new Error(dwgRejection(f.name, v));
        if (f.buf.byteLength > DWG_LIMIT_BYTES) throw new Error(`${f.name}: the DWG is ${(f.buf.byteLength / 1e6).toFixed(0)} MB; DWG files are converted in the browser up to ${DWG_LIMIT_BYTES / 1e6} MB (conversion needs about 85 times the file size in memory). Save the plan as DXF from your CAD program; DXF is read up to ${FILE_LIMIT_BYTES / 1e6} MB.`);
        const d = await dwgToDxf(f.buf, f.name);
        const r = readDxf(d.bytes, f.name, f.name, { wallPref: data.pref, arcTol: DEFAULT_SETTINGS.arcTol, bytes: f.buf.byteLength, scale: data.scales?.[f.name], engine: data.engine === 'v2' ? 'v2' : 'v1', ai: data.ai?.[f.name], prep: !!data.prep });
        r.findings.push({ severity: 'info', code: 'dwg-converted', message: `${f.name}: DWG (${v.label}) converted to DXF in the browser with LibreDWG${d.skipped ? '; some objects it does not support were skipped' : ''}. Check the extracted drawing against the original.`, source: { file: f.name, entity: 'DWG' } } as any);
        parts.push(r);
      }
      else if (ext === 'xml' || ext === 'gbxml') { const r = readGbxml(new TextDecoder('utf-8').decode(f.buf), f.name, f.buf.byteLength); Object.assign(conditions, r.conditions); parts.push(r); }
      else if (ext === 'pdf') {
        const {readPdf}=await import('./pdf');
        const result=await readPdf(f.buf,f.name,sheet=>new Promise(resolve=>{
          // the quick read before Generate never asks: the detected scale, or the sheet waits for Generate
          if (data.noAsk) return resolve(sheet?.suggested || null);
          calibration.set(id,resolve); self.postMessage({id,progress:{sheet}});
        }),()=>cancelled.has(id),data.pref,data.engine==='v2'?'v2':'v1');
        parts.push(...result.parts); errors.push(...result.errors);
        if (!result.parts.length) continue;
      }
      else if (ext === 'ifc') { await ifcLib(); parts.push(readIfc(W, ifcApi, new Uint8Array(f.buf), f.name)); }
      else { errors.push(`${f.name}: not read. Supported: vector PDF, DXF, DWG (AutoCAD 2018 format), IFC, gbXML (.xml).`); continue; }
      ok = true;
      if (ck && keep && parts.length === n0 + 1) nextCache.set(ck, structuredClone(parts[n0]));
    } catch (e: any) { errors.push(e instanceof RangeError || /out of memory|allocation failed|Array buffer allocation/i.test(e?.message || '') ? `${src.name}: the browser ran out of memory reading this file. Close other tabs and try again, or split the drawing (one floor per file).` : e?.message || String(e)); }
    finally { stats.push({ file: src.name, bytes: sizeOf(src), readMs: Math.round(t1 - t0), parseMs: Math.round(performance.now() - t1), ok }); src.buf = undefined; }
  }
  if (skipped.length) errors.push(`Stopped before ${skipped.join(', ')}: not read. Add them again to continue; the drawings already read are kept.`);
  cancelled.delete(id); paused.delete(id);
  readCache = nextCache;
  let c: Coordinated & { conditions?: Record<string, string>; errors?: string[] } = coordinate(parts);
  // schedule evidence (tables in the drawings, and the AI's reading of tables) for the v2 floors whose rooms they name
  const sched = [...(c.schedule || []), ...((data.aiSchedule || []) as ScheduleEntry[])];
  if (sched.length) { const r = applyScheduleEvidence(c, sched); if (r.floors) { c = Object.assign(r.c, { conditions: c.conditions, errors: c.errors }); c.notes.push(`Room schedule: stated areas of ${r.matched} rooms used as evidence on ${r.floors} floor${r.floors > 1 ? 's' : ''}.`); } }
  // schedules, sections and elevations linked to the plans, spaces and openings (conflicts and unresolved entries kept)
  { const r = linkDocuments(c, { aiRooms: data.aiSchedule, aiOpenings: data.aiOpenings, aiLevels: data.aiLevels }); if (r.links.length) c = Object.assign(r.c, { conditions: c.conditions, errors: c.errors }); }
  // sheets rendered for the AI's visual reading, only when the engineer allowed it (images stay on the device otherwise)
  if (c.prep?.length && data.images) for (const p of c.prep as any[]) {
    const d = c.drawing.find((x) => x.floorKey === p.floorKey), arch = c.arch?.find((a) => a.floorKey === p.floorKey), roles = new Map((arch?.layers || []).map((l) => [l.name, l.role] as const));
    if (d) { try { const img = await renderSheet(d, (l) => roles.get(l) || 'other', p.labels); if (img) p.image = img; } catch { /* no image: the visual reading is skipped */ } }
  }
  c.conditions = conditions; c.errors = errors; (c as any).stats = stats; (c as any).skipped = skipped;
  return c;
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, type } = ev.data;
  if (type === 'scale') { calibration.get(id)?.(ev.data.value); calibration.delete(id); return; }
  if (type === 'pause') { paused.add(id); return; }
  if (type === 'resume') { paused.delete(id); return; }
  if (type === 'cancel') { cancelled.add(ev.data.target); paused.delete(ev.data.target); calibration.get(ev.data.target)?.(null); calibration.delete(ev.data.target); return; }
  try {
    if (type === 'import') {
      const c = await importAll(id, ev.data);
      (self as any).postMessage({ id, ok: true, coordinated: c });
    } else if (type === 'inventory') {
      // what the attached drawings provide (upload page), read on the device; no AI preparation, no images
      const c = await importAll(id, { ...ev.data, noAsk: true, prep: !!ev.data.prep, images: false });
      const { inventoryOf, inventoryPayload } = await import('./inventory');
      const inv = inventoryOf(c);
      (self as any).postMessage({ id, ok: true, inventory: inv, payload: inventoryPayload(c, inv, String(ev.data.note || '')) });
    } else if (type === 'interpret') {
      // the AI-assisted reading, reconciled with the drawing-only baseline the app kept (interpret/reconcile.ts)
      const files = ev.data.files, ai = Object.fromEntries(Object.entries(ev.data.ai || {}).map(([k, v]) => [k, stampAi(v as any)!]));
      const run = (a: any, sch: any) => importAll(id, { ...ev.data, files: files.map((x: any) => ({ ...x })), ai: a, aiSchedule: sch });
      const assisted = await run(ai, ev.data.aiSchedule || []);
      const { c, report } = await reconcile({ baseline: ev.data.baseline, assisted, ai, schedule: ev.data.aiSchedule || [], rebuild: run, decisions: ev.data.decisions, lastValid: ev.data.lastValid });
      (self as any).postMessage({ id, ok: true, coordinated: Object.assign(c, { conditions: assisted.conditions, errors: assisted.errors }), assisted, report });
    } else if (type === 'render') {
      // a targeted close-up of one plan region for the AI's visual reading (only regions the app selected)
      const roles = new Map<string, string>(ev.data.roles || []);
      const img = await renderSheet(ev.data.drawing, (l) => roles.get(l) || 'other', ev.data.labels || [], 1568, ev.data.box);
      (self as any).postMessage({ id, ok: true, image: img });
    } else if (type === 'build') {
      const settings = ev.data.settings || DEFAULT_SETTINGS, key = fingerprint(ev.data.coordinated) + '|' + (ev.data.name || '');
      let st: ThermalState, local = false;
      if (thermal?.key === key) { const r = rebuild(thermal.st, thermal.st.c, ev.data.answers, settings); st = r.state; local = !r.full; }
      else st = buildFull(ev.data.coordinated, ev.data.answers, settings, ev.data.name);
      thermal = { key, st };
      const project = st.project; (project as any).recalc = local ? 'local' : 'full';
      const questions = essentialQuestions(ev.data.coordinated, ev.data.answers, project);
      (self as any).postMessage({ id, ok: true, project, questions });
    } else if (type === 'excel') {
      // the schedule is written here, off the page: at 10,000 rooms it takes many seconds and would freeze the page
      const settings = ev.data.settings || DEFAULT_SETTINGS, key = fingerprint(ev.data.coordinated) + '|' + (ev.data.name || '');
      const same = thermal?.key === key && JSON.stringify(thermal.st.ans) === JSON.stringify(ev.data.answers) && JSON.stringify(thermal.st.settings) === JSON.stringify(settings);
      const p = same ? thermal!.st.project : buildFull(ev.data.coordinated, ev.data.answers, settings, ev.data.name).project;   // read only
      const ExcelJS = (await import('exceljs/dist/exceljs.min.js' as any)).default;
      const { buildWorkbook } = await import('./excel');
      // ExcelJS gives a byte view (Buffer / Uint8Array), not an ArrayBuffer: its exact bytes are transferred
      const u8 = new Uint8Array(await buildWorkbook(ExcelJS, p, { transfer: exportGbxml(p).notes, answers: ev.data.answers }).xlsx.writeBuffer());
      const buf = u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer;
      (self as any).postMessage({ id, ok: true, buf }, [buf]);
    } else if (type === 'geometry') {
      // geometric issues, local candidates and their simulated effects; with decisions, the checked proposals
      const settings = ev.data.settings || DEFAULT_SETTINGS;
      const geometry = await geometrySession(ev.data.coordinated, ev.data.answers, settings, ev.data.name, ev.data.decisions, {}, current(ev.data.coordinated, ev.data.answers, settings, ev.data.name));
      (self as any).postMessage({ id, ok: true, geometry });
    } else if (type === 'investigate') {
      // op start: build the model and list its issues; op tool: run one tool the agent called (inspect, simulate, propose)
      if (ev.data.op === 'start') { const settings = ev.data.settings || DEFAULT_SETTINGS;
        const st = startInvestigation(ev.data.coordinated, ev.data.answers, settings, ev.data.name, current(ev.data.coordinated, ev.data.answers, settings, ev.data.name)); inv = { key: String(ev.data.key), st };
        (self as any).postMessage({ id, ok: true, issues: st.issues.size }); }
      else { if (!inv || inv.key !== String(ev.data.key)) throw new Error('The investigation is no longer current.');
        const result = runInvestigatorTool(inv.st, String(ev.data.name), ev.data.input);
        (self as any).postMessage({ id, ok: true, result, proposals: inv.st.proposals }); }
    }
  } catch (e: any) {
    (self as any).postMessage({ id, ok: false, error: e?.message || String(e) });
  }
};
