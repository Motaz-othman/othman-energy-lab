// Module worker: file reading and the geometry engine run off the main thread, entirely in the browser.
// Messages: {id, type:'import', files:[{name, buf}]} → {coordinated}; {id, type:'build', coordinated, answers, settings} → {project, questions}
import { readDxf } from './dxf';
import { dwgVersion, dwgRejection, dwgToDxf } from './dwg';
import { readGbxml } from './gbxml';
import { readIfc } from './ifc';
import { coordinate, type Coordinated } from './coordinate';
import { buildProject } from './build';
import { essentialQuestions } from './questions';
import { DEFAULT_SETTINGS, type RawImport } from './types';

let ifcApi: any = null, W: any = null;
async function ifcLib() {
  if (ifcApi) return;
  W = await import('web-ifc');
  const wasm = (await import('web-ifc/web-ifc.wasm?url')).default;
  ifcApi = new W.IfcAPI();
  await ifcApi.Init(() => wasm, true);
}

const LIMIT = { files: 20, bytes: 60 * 1024 * 1024 };

self.onmessage = async (ev: MessageEvent) => {
  const { id, type } = ev.data;
  try {
    if (type === 'import') {
      const files: { name: string; buf: ArrayBuffer }[] = ev.data.files;
      if (files.length > LIMIT.files) throw new Error(`At most ${LIMIT.files} files per building.`);
      if (files.reduce((s, f) => s + f.buf.byteLength, 0) > LIMIT.bytes) throw new Error('Files exceed 60 MB in total.');
      const parts: RawImport[] = [];
      const conditions: Record<string, string> = {};
      const errors: string[] = [];
      for (const f of files) {
        const ext = f.name.toLowerCase().split('.').pop();
        try {
          if (ext === 'dxf') { const t = new TextDecoder('utf-8').decode(f.buf); parts.push(readDxf(t, f.name, f.name, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: f.buf.byteLength, scale: ev.data.scales?.[f.name] })); }
          else if (ext === 'dwg') {
            const v = dwgVersion(f.buf);
            if (!v?.accepted) throw new Error(dwgRejection(f.name, v));
            const d = await dwgToDxf(f.buf, f.name);
            const r = readDxf(d.text, f.name, f.name, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: f.buf.byteLength, scale: ev.data.scales?.[f.name] });
            r.findings.push({ severity: 'info', code: 'dwg-converted', message: `${f.name}: DWG (${v.label}) converted to DXF in the browser with LibreDWG${d.skipped ? '; some objects it does not support were skipped' : ''}. Check the extracted drawing against the original.`, source: { file: f.name, entity: 'DWG' } } as any);
            parts.push(r);
          }
          else if (ext === 'xml' || ext === 'gbxml') { const r = readGbxml(new TextDecoder('utf-8').decode(f.buf), f.name, f.buf.byteLength); Object.assign(conditions, r.conditions); parts.push(r); }
          else if (ext === 'ifc') { await ifcLib(); parts.push(readIfc(W, ifcApi, new Uint8Array(f.buf), f.name)); }
          else errors.push(`${f.name}: not read. Supported: DXF, DWG (AutoCAD 2018 format), IFC, gbXML (.xml).`);
        } catch (e: any) { errors.push(e?.message || String(e)); }
      }
      const c: Coordinated & { conditions?: Record<string, string>; errors?: string[] } = coordinate(parts);
      c.conditions = conditions; c.errors = errors;
      (self as any).postMessage({ id, ok: true, coordinated: c });
    } else if (type === 'build') {
      const project = buildProject(ev.data.coordinated, ev.data.answers, ev.data.settings || DEFAULT_SETTINGS, ev.data.name);
      const questions = essentialQuestions(ev.data.coordinated, ev.data.answers, project);
      (self as any).postMessage({ id, ok: true, project, questions });
    }
  } catch (e: any) {
    (self as any).postMessage({ id, ok: false, error: e?.message || String(e) });
  }
};
