// Diagnostic: what readDxf returns for one drawing (v2): keys, findings, floors, rooms, arch summary.
import fs from 'node:fs'; import path from 'node:path'; import { readDxf } from '../../src/lib/bm/dxf';
const f = process.argv[2]; const text = fs.readFileSync(f, 'utf8'); const n = path.basename(f);
const r: any = readDxf(text, n, n, { arcTol: 0.02, bytes: text.length, engine: 'v2' } as any);
console.log('keys', Object.keys(r).join(','));
console.log('findings', (r.findings || []).map((x: any) => x.severity + ':' + x.code + ' ' + String(x.message).slice(0, 120)).join('\n  '));
console.log('floors', (r.floors || []).length, 'rooms', (r.rooms || []).length, 'arch', (r.arch || []).length, 'drawing', (r.drawing || []).length);
