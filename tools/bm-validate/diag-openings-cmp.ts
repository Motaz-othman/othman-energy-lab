// Diagnostic: the openings of each drawing (v2): id, type, width, closed or open, position, basis.
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { coordinate } from '../../src/lib/bm/coordinate'; import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
for (const f of process.argv.slice(2)) { const text = fs.readFileSync(f, 'utf8'); const n = path.basename(f);
  const c: any = coordinate([readDxf(text, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2' } as any)]);
  console.log('##', n, 'rooms', c.rooms.length);
  for (const o of (c.arch || []).flatMap((a: any) => a.openings)) console.log(' ', o.id.padEnd(6), o.type.padEnd(8), o.width.toFixed(2), o.closed ? 'closed' : 'open  ', `(${((o.a[0] + o.b[0]) / 2).toFixed(2)}, ${((o.a[1] + o.b[1]) / 2).toFixed(2)})`, o.basis); }
