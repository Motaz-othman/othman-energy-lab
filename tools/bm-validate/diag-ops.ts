// Diagnostic: detected openings and bodies near a point. Usage: vite-node tools/bm-validate/diag-ops.ts <plan.dxf> x y r
import fs from 'node:fs'; import { readDxf } from '../../src/lib/bm/dxf';
const [f, x, y, r] = process.argv.slice(2); const b = new Uint8Array(fs.readFileSync(f)); const o: any = readDxf(b, 'x', 'x', { arcTol: 0.02, bytes: b.length, engine: 'v2' as any });
const P = [Number(x), Number(y)], R = Number(r), A = o.arch[0];
for (const op of A.openings) { const m = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2]; if (Math.hypot(m[0] - P[0], m[1] - P[1]) < R) console.log('opening', op.id, op.type, op.basis, 'w', op.width.toFixed(2), 'at', m.map((v: number) => v.toFixed(2)).join(','), 'closed', op.closed); }
for (const B of A.bodies) { const xs = B.ring.map((p: any) => p[0]), ys = B.ring.map((p: any) => p[1]); const c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; if (Math.hypot(c[0] - P[0], c[1] - P[1]) < R) console.log('body', B.id, B.kind, B.layer, 'box', Math.min(...xs).toFixed(2), Math.min(...ys).toFixed(2), Math.max(...xs).toFixed(2), Math.max(...ys).toFixed(2)); }
