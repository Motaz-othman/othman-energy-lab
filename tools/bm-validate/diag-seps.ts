// Diagnostic: the boundary candidates within a box of one drawing (v2): kind, evidence, cost, decision and margin.
// usage: diag-seps.ts <dxf> x0 y0 x1 y1 [scale]   (box in model metres, after the drawing's scale)
(globalThis as any).__BM_GEOM_OFF__ = process.env.BM_GEOM_OFF;
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
const [f, ...b] = process.argv.slice(2); const [x0, y0, x1, y1] = b.map(Number);
const text = fs.readFileSync(f, 'utf8'); const n = path.basename(f); let dbg: any = null;
readDxf(text, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2', debug: (k: string, v: any) => { if (k === 'topology') dbg = v; } } as any);
if (!dbg) { console.log('no topology debug'); process.exit(0); }
const dec = new Map(dbg.solution.decisions.map((d: any) => [d.sep, d]));
const inBox = (r: number[][]) => r.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
for (const s of dbg.solution.seps) if (inBox(s.ring)) { const d: any = dec.get(s.id); const xs = s.ring.map((p: number[]) => p[0]), ys = s.ring.map((p: number[]) => p[1]);
  console.log(s.id.padEnd(10), s.kind.padEnd(12), 'cost', s.cost.toFixed(2).padStart(6), d ? (d.active ? 'ACTIVE' : 'open  ') + ' margin ' + d.margin.toFixed(2) : '-', `x ${Math.min(...xs).toFixed(2)}..${Math.max(...xs).toFixed(2)} y ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)}`, '|', String(s.why || '').slice(0, 140)); }
for (const l of dbg.labels) if (l.at[0] >= x0 && l.at[0] <= x1 && l.at[1] >= y0 && l.at[1] <= y1) console.log('label', l.text, l.at.map((v: number) => v.toFixed(2)).join(','));
