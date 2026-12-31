// Diagnostic: segment count, total length and extent per layer of a plan DXF (v2 reader).
import fs from 'node:fs'; import { readDxf } from '../../src/lib/bm/dxf';
const f = process.argv[2]; const b = new Uint8Array(fs.readFileSync(f)); const o: any = readDxf(b, 'x', 'x', { arcTol: 0.02, bytes: b.length, engine: 'v2' as any });
const by: Record<string, { n: number; L: number; x0: number; y0: number; x1: number; y1: number }> = {};
for (const s of o.drawing?.[0]?.segs || []) { const k = s.layer; const e = by[k] ||= { n: 0, L: 0, x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }; e.n++; e.L += Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); for (const p of [s.a, s.b]) { e.x0 = Math.min(e.x0, p[0]); e.y0 = Math.min(e.y0, p[1]); e.x1 = Math.max(e.x1, p[0]); e.y1 = Math.max(e.y1, p[1]); } }
for (const [k, e] of Object.entries(by)) console.log(k.padEnd(14), e.n, e.L.toFixed(1), [e.x0, e.y0, e.x1, e.y1].map((v) => v.toFixed(1)).join(','));
console.log('rooms', (o.rooms || []).length, 'arch openings', o.arch?.[0]?.openings?.length, 'roles', (o.arch?.[0]?.layers || []).map((l: any) => l.name + ':' + l.role).join(' '));
