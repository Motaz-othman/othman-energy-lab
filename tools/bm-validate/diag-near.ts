import fs from 'node:fs'; import { readDxf } from '../../src/lib/bm/dxf';
const [f, x, y, r] = process.argv.slice(2); const b = new Uint8Array(fs.readFileSync(f)); const o: any = readDxf(b, 'x', 'x', { arcTol: 0.02, bytes: b.length, engine: 'v2' as any });
const P = [Number(x), Number(y)], R = Number(r);
for (const s of o.drawing[0].segs) { const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; if (Math.hypot(m[0] - P[0], m[1] - P[1]) < R) console.log(s.layer, s.a.map((v: number) => v.toFixed(3)).join(','), '->', s.b.map((v: number) => v.toFixed(3)).join(',')); }
