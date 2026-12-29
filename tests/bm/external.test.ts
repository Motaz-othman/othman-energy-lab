// External-drawing measurement run. Drawings are never committed: point BM_EXT at a folder of legitimately sourced files
// (DXF, IFC, vector PDF; optional <file>.json sidecar with { "scale": metres per PDF unit, "unit": "mm" }). For each file:
// import, build with the default answers an engineer would start from, gbXML gate, export, read-back, independent
// geometry check and official schema check. Writes BM_EXT/REPORT.json. Skipped when BM_EXT is not set.
import { describe, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as W from 'web-ifc';
import { readDxf } from '../../src/lib/bm/dxf';
import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { checkGbxml } from '../../src/lib/bm/gbxml-check';
import { validateSchema, loadSchema, groupErrors } from '../../src/lib/bm/gbxml-validate';
import { requirements } from '../../src/lib/bm/schedule';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';

const DIR = process.env.BM_EXT;
const CACHE = path.join(__dirname, '../../node_modules/.cache/gbxml/GreenBuildingXML_Ver7.03.xsd');

describe.skipIf(!DIR)('external drawings', () => {
  it('measures every drawing', async () => {
    const xsd = fs.existsSync(CACHE) ? fs.readFileSync(CACHE, 'utf8') : await loadSchema();
    const api = new (W as any).IfcAPI(); await api.Init();
    const files = fs.readdirSync(DIR!).filter((f) => /\.(dxf|ifc|pdf)$/i.test(f)).sort();
    const report: any[] = [];
    for (const f of files) {
      const r: any = { file: f }; const t0 = performance.now();
      try {
        const buf = fs.readFileSync(path.join(DIR!, f));
        const side = fs.existsSync(path.join(DIR!, f + '.json')) ? JSON.parse(fs.readFileSync(path.join(DIR!, f + '.json'), 'utf8')) : {};
        const ext = f.toLowerCase().split('.').pop();
        let parts: any[] = [];
        if (ext === 'dxf') parts = [readDxf(new Uint8Array(buf), f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: buf.length, scale: side.scale })];
        else if (ext === 'ifc') parts = [readIfc(W as any, api, new Uint8Array(buf), f)];
        else {
          const { readPdf } = await import('../../src/lib/bm/pdf');
          const res = await readPdf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), f, async (sheet: any) => side.scale ?? sheet.suggested ?? null, () => false);
          parts = res.parts; if (res.errors.length) r.importErrors = res.errors;
        }
        const c = coordinate(parts);
        r.readMs = Math.round(performance.now() - t0);
        const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 } as Answers;
        for (const fl of c.floors) ans.floors[fl.key] ??= { floorToFloor: 3.0, ceilingHeight: 2.7, ...(fl.elevation == null ? { elevation: 3.0 * (fl.order ?? 0) } : {}) };
        const p = buildProject(c, ans);
        r.buildMs = Math.round(performance.now() - t0) - r.readMs;
        r.floors = p.building.floors.length; r.rooms = p.building.spaces.length;
        r.area = +p.building.spaces.reduce((s, x) => s + x.floorArea, 0).toFixed(1);
        r.openings = p.building.spaces.reduce((s, x) => s + x.surfaces.reduce((q, y) => q + y.openings.length, 0), 0);
        r.findings = p.findings.filter((x) => !x.resolved && x.severity === 'error').map((x) => x.code);
        const gate = requirements(p, 'gbxml'); r.gate = gate.ready ? 'ready' : gate.blockers.slice(0, 5);
        if (r.rooms) {
          const g = exportGbxml(p);
          const v = verifyRoundTrip(p, g.xml); r.readBack = v.ok ? 'pass' : v.rows.filter((x) => x.diff >= 1e-4).slice(0, 5).map((x) => x.check);
          const geo = checkGbxml(g.xml); r.geometry = geo.ok ? 'pass' : geo.errors.slice(0, 6);
          const sc = await validateSchema(g.xml, xsd); r.schema = sc.errors.length ? groupErrors(sc.errors).slice(0, 5) : 'pass';
          r.surfaces = g.surfaces;
        }
      } catch (e) { r.error = (e as Error).message.slice(0, 300); if (process.env.BM_EXT_STACK) console.log((e as Error).stack?.split("\n").slice(0, 12).join("\n")); }
      r.ms = Math.round(performance.now() - t0);
      report.push(r); console.log(JSON.stringify(r));
    }
    fs.writeFileSync(path.join(DIR!, 'REPORT.json'), JSON.stringify(report, null, 1));
  }, 1800000);
});
