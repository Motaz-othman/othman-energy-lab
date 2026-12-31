// Diagnostic (not for blind sets): for each reference window, what the reader made of the place: the nearest detected
// opening (type, basis), the bodies there, and the drawn segments within 1 m with their layer and role.
// Usage: vite-node tools/bm-validate/diag-windows.ts <plan.dxf> <refWindows.json: [{at,width}]> [--engine v2] [--n 6]
import fs from 'node:fs'; import path from 'node:path'; import { readDxf } from '../../src/lib/bm/dxf'; import * as G from '../../src/lib/bm/geom';
const a = process.argv.slice(2); const ei = a.indexOf('--engine'); const engine = ei >= 0 ? a.splice(ei, 2)[1] : 'v2'; const ni = a.indexOf('--n'); let N = ni >= 0 ? Number(a.splice(ni, 2)[1]) : 6;
const [dxf, refF] = a; const b = new Uint8Array(fs.readFileSync(dxf)); const r: any = readDxf(b, path.basename(dxf), path.basename(dxf), { arcTol: 0.02, bytes: b.length, engine: engine as any });
const ref = JSON.parse(fs.readFileSync(refF, 'utf8')); const arch = r.arch[0]; const roles = new Map(arch.layers.map((l: any) => [l.name, l.role]));
console.log('layers', arch.layers.map((l: any) => l.name + ':' + l.role).join(' '));
const segD = (p: any, s: any) => { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - s.a[0] - t * dx, p[1] - s.a[1] - t * dy); };
const segs = r.drawing[0].segs; let found = 0;
ref.forEach((w: any, k: number) => {
  const ops = arch.openings.map((o: any) => ({ o, d: Math.hypot((o.a[0] + o.b[0]) / 2 - w.at[0], (o.a[1] + o.b[1]) / 2 - w.at[1]) })).sort((x: any, y: any) => x.d - y.d);
  const near = ops[0]; const hit = near && near.d < 0.6; if (hit && near.o.type === 'window') { found++; return; }
  if (k >= 0 && (ref.indexOf(w) < 400) && N-- > 0) {
    const bod = arch.bodies.filter((B: any) => G.pointInRings(w.at, [B.ring])).map((B: any) => B.kind + ' t' + (B.thickness || 0).toFixed(2));
    const ss = segs.filter((s: any) => segD(w.at, s) < Math.max(0.6, w.width / 2 + 0.2)).map((s: any) => `${s.layer}(${roles.get(s.layer) || '?'}) L${Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]).toFixed(2)}`);
    console.log(`window w=${w.width.toFixed(2)} at ${w.at.map((x: number) => x.toFixed(2))}: nearest opening ${near ? near.o.type + ' ' + near.o.basis + ' w' + near.o.width.toFixed(2) + ' d' + near.d.toFixed(2) : '-'} | inside bodies ${bod.join(',') || '-'} | segs ${ss.length}: ${[...new Set(ss)].slice(0, 12).join(', ')}`);
  }
});
console.log('windows read as windows', found, 'of', ref.length);
