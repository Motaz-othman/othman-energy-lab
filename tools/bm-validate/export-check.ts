// End-to-end export integrity on built projects: gbXML (official 7.03 and 0.37 schemas, structural check, model ↔ file
// round trip, re-import of the written file) and the Excel workbook (written, read back, row counts and area totals
// against the model). Usage: vite-node tools/bm-validate/export-check.ts [--engine v1|v2] file.ifc | a.dxf b.dxf ...
import fs from 'node:fs'; import path from 'node:path'; import * as W from 'web-ifc'; import ExcelJS from 'exceljs';
import { readDxf } from '../../src/lib/bm/dxf'; import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate'; import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml, exportedSurfaces, readGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { checkGbxml } from '../../src/lib/bm/gbxml-check'; import { validateSchema, groupErrors } from '../../src/lib/bm/gbxml-validate';
import { buildWorkbook } from '../../src/lib/bm/excel';

const args = process.argv.slice(2); const ei = args.indexOf('--engine'); const engine = (ei >= 0 ? args.splice(ei, 2)[1] : 'v1') as any;
const XSD = fs.readFileSync('node_modules/.cache/gbxml/GreenBuildingXML_Ver7.03.xsd', 'utf8'), XSD037 = fs.readFileSync('node_modules/.cache/gbxml/GreenBuildingXML_Ver0.37.xsd', 'utf8');
const api = new (W as any).IfcAPI(); await api.Init();
const parts = args.map((f) => { const b = new Uint8Array(fs.readFileSync(f)); return f.toLowerCase().endsWith('.ifc') ? readIfc(W as any, api, b, path.basename(f)) : readDxf(b, path.basename(f), path.basename(f), { arcTol: 0.02, bytes: b.length, engine }); });
const c = coordinate(parts);
const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 } as Answers;
c.floors.forEach((fl: any, i: number) => (ans.floors[fl.key] ??= { floorToFloor: 3.5, ceilingHeight: 2.7, ...(fl.elevation == null ? { elevation: 3.5 * i } : {}) }));
const p = buildProject(c, ans); const S = p.building.spaces;
const name = path.basename(args[0]) + (args.length > 1 ? ' +' + (args.length - 1) : '');
let t0 = Date.now(); const g = exportGbxml(p); const tx = Date.now() - t0; if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, g.xml);
const safe = async (ed: any, x: string) => { try { return await validateSchema(g.xml, x, ed); } catch (e) { return { ran: true, errors: [String((e as Error).message).split("\n").slice(0, 3).join(" ")] }; } };
const s703 = await safe("7.03", XSD), s037 = await safe("0.37", XSD037);
const chk = checkGbxml(g.xml), rt = verifyRoundTrip(p, g.xml);
const back = readGbxml(g.xml, 'roundtrip.xml', g.xml.length);
const sumA = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const modelArea = sumA(S.map((s) => s.floorArea)), backArea = sumA(back.rooms.map((r: any) => Math.abs((r.ring as any[]).reduce((q: number, a: any, i: number, R: any[]) => q + a[0] * R[(i + 1) % R.length][1] - R[(i + 1) % R.length][0] * a[1], 0) / 2) - sumA((r.holes || []).map((h: any[]) => Math.abs(h.reduce((q: number, a: any, i: number, R: any[]) => q + a[0] * R[(i + 1) % R.length][1] - R[(i + 1) % R.length][0] * a[1], 0) / 2)))));
console.log(`${name}: ${S.length} spaces, gbXML ${(g.xml.length / 1e6).toFixed(2)} MB in ${tx} ms, ${g.surfaces} surfaces, ${g.openings} openings`);
console.log(`  schema 7.03: ${s703.errors.length ? groupErrors(s703.errors).slice(0, 4).join(' | ') : 'valid'}; 0.37: ${s037.errors.length ? groupErrors(s037.errors).slice(0, 4).join(' | ') : 'valid'}`);
console.log(`  structure: ${chk.ok ? 'ok' : chk.errors.slice(0, 4).join(' | ')} (${chk.stats.spaces} spaces, ${chk.stats.surfaces} surfaces, ${chk.stats.openings} openings)`);
console.log(`  round trip: ${rt.ok ? 'ok' : 'differs'}${rt.rows.filter((r) => Math.abs(r.diff) > 1e-6).map((r) => ` ${r.check} ${r.model.toFixed(2)}/${r.gbxml.toFixed(2)}`).slice(0, 6).join(';')}`);
console.log(`  re-import: ${back.rooms.length}/${S.length} spaces, floor area ${backArea.toFixed(1)}/${modelArea.toFixed(1)} m² (${((100 * (backArea - modelArea)) / modelArea).toFixed(2)} %)`);
t0 = Date.now(); const wb = buildWorkbook(ExcelJS, p, { transfer: g.notes, answers: ans }); const buf = await wb.xlsx.writeBuffer(); const tw = Date.now() - t0;
const rb = new ExcelJS.Workbook(); await rb.xlsx.load(buf);
const rows = (n: string) => { const ws = rb.getWorksheet(n); return ws ? ws.actualRowCount - 1 : -1; };
const col = (n: string, re: RegExp) => { const ws = rb.getWorksheet(n)!; let k = 0; ws.getRow(1).eachCell((c: any, i: number) => { if (!k && re.test(String(c.value))) k = i; }); let s = 0; ws.eachRow((r: any, i: number) => { if (i > 1 && typeof r.getCell(k).value === 'number') s += r.getCell(k).value; }); return { k, s }; };
const fa = col('Rooms', /floor area|^area/i), env = exportedSurfaces(p).length, ops = sumA(S.flatMap((s) => s.surfaces.map((x: any) => (x.openings || []).length)));
console.log(`  Excel ${(buf.byteLength / 1e6).toFixed(2)} MB in ${tw} ms: sheets ${rb.worksheets.length}; Rooms rows ${rows('Rooms')}/${S.length}; area column ${fa.k ? fa.s.toFixed(1) + '/' + modelArea.toFixed(1) + ' m²' : 'not found'}; Envelope rows ${rows('Envelope (all surfaces)')}/${env}; Openings rows ${rows('Openings')}/${ops}`);
