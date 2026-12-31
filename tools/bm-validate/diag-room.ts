// Diagnostic: trace reference rooms through the v2 pipeline. For each room number: the solved region holding its
// reference label point (area, labels), the reference area, and every boundary candidate within 0.6 m of the reference
// footprint with its kind, evidence, decision and margin; plus the vector wall ends near it that no opening used.
// usage: diag-room.ts <ref.json> <plans dir> <number>...
(globalThis as any).__BM_GEOM_OFF__ = process.env.BM_GEOM_OFF;
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import * as G from '../../src/lib/bm/geom';
const [refF, dir, ...nums] = process.argv.slice(2);
const ref = JSON.parse(fs.readFileSync(refF, 'utf8'));
const cache = new Map<string, any>();
const solve = (file: string) => { if (cache.has(file)) return cache.get(file); const text = fs.readFileSync(path.join(dir, file), 'utf8'); const d: any = {};
  readDxf(text, file, file, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2', debug: (k: string, v: any) => { d[k] = v; } } as any); cache.set(file, d); return d; };
const inside = (p: number[], rs: number[][][]) => G.pointInRing(p as any, rs[0] as any) && !rs.slice(1).some((h) => G.pointInRing(p as any, h as any));
for (const n of nums) {
  const r = ref.rooms.find((x: any) => x.number === n); if (!r) { console.log(n, 'not in reference'); continue; }
  const d = solve(r.file), t = d.topology; if (!t) { console.log(n, 'no topology debug'); continue; }
  const sol = t.solution, lab = new Map((t.labels || t.problem?.labels || []).map((l: any) => [l.id, l.text]));
  const reg = sol.regions.find((g: any) => g.rings.some((rs: any) => inside(r.at, rs)));
  const others = reg ? ref.rooms.filter((x: any) => x.file === r.file && x !== r && reg.rings.some((rs: any) => inside(x.at, rs))).map((x: any) => x.number) : [];
  console.log(`\n== ${n} ${r.name}: ref ${r.area.toFixed(2)} m2 | model ${reg ? reg.area.toFixed(2) + ' m2, labels ' + reg.labels.map((i: string) => lab.get(i) || i).join(',') : 'NO REGION'}${others.length ? ' | also holds ' + others.join(',') : ''}`);
  const xs = r.ring.map((p: number[]) => p[0]), ys = r.ring.map((p: number[]) => p[1]), b = [Math.min(...xs) - 0.6, Math.min(...ys) - 0.6, Math.max(...xs) + 0.6, Math.max(...ys) + 0.6];
  console.log(`   ref bbox x ${(b[0] + 0.6).toFixed(2)}..${(b[2] - 0.6).toFixed(2)} y ${(b[1] + 0.6).toFixed(2)}..${(b[3] - 0.6).toFixed(2)}${reg ? ' | model rings ' + reg.rings.map((rs: any) => rs[0].map((p: number[]) => p.map((v) => v.toFixed(2)).join(',')).join(' ')).join(' / ') : ''}`);
  const dec = new Map(sol.decisions.map((x: any) => [x.sep, x]));
  const inB = (ring: number[][]) => ring.some(([x, y]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
  for (const s of sol.seps) if (inB(s.ring)) { const x: any = dec.get(s.id); const sx = s.ring.map((p: number[]) => p[0]), sy = s.ring.map((p: number[]) => p[1]);
    console.log('   ', s.id.slice(0, 18).padEnd(18), s.kind.padEnd(12), 'cost', s.cost.toFixed(2).padStart(6), x ? (x.active ? 'ACTIVE' : 'open  ') + ' m ' + x.margin.toFixed(2).padStart(6) : '-', `x ${Math.min(...sx).toFixed(2)}..${Math.max(...sx).toFixed(2)} y ${Math.min(...sy).toFixed(2)}..${Math.max(...sy).toFixed(2)}`, '|', String(s.why || '').slice(0, 110)); }
  for (const e of d.freeEnds || []) if (inB([e.mid])) console.log('    free end', e.mid.map((v: number) => v.toFixed(2)).join(','), 'n', e.n.map((v: number) => v.toFixed(2)).join(','), 'width', e.l.toFixed(3));
}
