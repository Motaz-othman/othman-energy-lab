// Diagnostic: findings and Model Check items of one drawing built alone (v2), by severity and code.
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build'; import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
const f = process.argv[2]; const text = fs.readFileSync(f, 'utf8'); const n = path.basename(f);
const c: any = coordinate([readDxf(text, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2' } as any)]);
console.log('import findings:', c.findings.map((x: any) => `${x.severity}:${x.code}`).join(' '));
for (const x of c.findings.filter((x: any) => x.severity !== 'info')) console.log('  ', x.severity, x.code, String(x.message).slice(0, 200));
const ans: any = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: Object.fromEntries(c.floors.map((q: any) => [q.key, { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 }])) };
try { const p: any = buildProject(c, ans); console.log('spaces', p.building.spaces.length, 'project findings:', p.findings.filter((x: any) => x.severity !== 'info').map((x: any) => `${x.severity}:${x.code}`).join(' ')); } catch (e) { console.log('build threw', String(e).slice(0, 200)); }
