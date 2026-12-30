// Thermal invariants (src/lib/bm/thermal/verify.ts) on built projects: IFC models (rooms from IfcSpace) and drawings
// (rooms from the drawing reader). Usage: vite-node tools/bm-validate/thermal.ts [--engine v1|v2] [--detail] file.ifc|file.dxf ...
// Several DXF files given together are one multi-storey project (in the order given).
import fs from 'node:fs'; import path from 'node:path'; import * as W from 'web-ifc';
import { readDxf } from '../../src/lib/bm/dxf'; import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate'; import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { verifyThermal } from '../../src/lib/bm/thermal/verify';
const args = process.argv.slice(2); const flag = (k: string) => { const i = args.indexOf(k); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const engine = (flag('--engine') || 'v1') as any; const detail = args.includes('--detail'); if (detail) args.splice(args.indexOf('--detail'), 1);
const api = new (W as any).IfcAPI(); await api.Init();
const groups: string[][] = []; for (const f of args) { if (f.toLowerCase().endsWith('.ifc')) groups.push([f]); else { const g = groups[groups.length - 1]; if (g && !g[0].toLowerCase().endsWith('.ifc')) g.push(f); else groups.push([f]); } }
for (const g of groups) {
  const t0 = Date.now();
  const parts = g.map((f) => { const b = new Uint8Array(fs.readFileSync(f)); return f.toLowerCase().endsWith('.ifc') ? readIfc(W as any, api, b, path.basename(f)) : readDxf(b, path.basename(f), path.basename(f), { arcTol: 0.02, bytes: b.length, engine }); });
  const c = coordinate(parts);
  const ans: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 } as Answers;
  c.floors.forEach((fl: any, i: number) => (ans.floors[fl.key] ??= { floorToFloor: 3.5, ceilingHeight: 2.7, ...(fl.elevation == null ? { elevation: 3.5 * i } : {}) }));
  const p = buildProject(c, ans); const ms = Date.now() - t0;
  const r = verifyThermal(p);
  console.log(`${path.basename(g[0])}${g.length > 1 ? ' +' + (g.length - 1) : ''}: ${p.building.spaces.length} spaces, ${p.building.spaces.reduce((s, x) => s + x.surfaces.length, 0)} surfaces, ${ms} ms | ${r.summary}`);
  for (const ck of r.checks) if (ck.violations.length) {
    const by: Record<string, number> = {}; for (const v of ck.violations) { const k = v.what.replace(/[-\d.]+/g, '#').replace(/ (in|overlaps) \S+$/, ' $1 …'); by[k] = (by[k] || 0) + 1; }
    console.log(`  ${ck.name}: ${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${n}× ${k}`).join('; ')}`);
    if (detail) for (const v of ck.violations.slice(0, 6)) console.log(`     ${v.spaceId} ${v.surfaceId || ''} ${v.what}`);
  }
}
