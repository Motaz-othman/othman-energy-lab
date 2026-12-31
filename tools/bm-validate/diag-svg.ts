// Diagnostic picture of one reference room (v2): drawing lines by layer role (grey walls, orange doors, cyan glazing,
// light others), wall bodies (grey fill), separators (red active, dashed pink open), the solved region holding the
// room's label (blue) and the reference footprint (green). Writes an SVG; tools/bm-validate/svg2png.mjs renders it.
// usage: diag-svg.ts <ref.json> <plans dir> <number> <out.svg> [margin m]
(globalThis as any).__BM_GEOM_OFF__ = process.env.BM_GEOM_OFF;
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import * as G from '../../src/lib/bm/geom';
const [refF, dir, num, out, mg] = process.argv.slice(2); const M = Number(mg || 1.5);
const ref = JSON.parse(fs.readFileSync(refF, 'utf8')); const r = ref.rooms.find((x: any) => x.number === num);
const text = fs.readFileSync(path.join(dir, r.file), 'utf8'); const d: any = {};
const res: any = readDxf(text, r.file, r.file, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2', debug: (k: string, v: any) => { d[k] = v; } } as any);
const t = d.topology, sol = t.solution, dec = new Map(sol.decisions.map((x: any) => [x.sep, x.active]));
const xs = r.ring.map((p: number[]) => p[0]), ys = r.ring.map((p: number[]) => p[1]);
const b = [Math.min(...xs) - M, Math.min(...ys) - M, Math.max(...xs) + M, Math.max(...ys) + M], W = 900, s = W / Math.max(b[2] - b[0], b[3] - b[1]);
const X = (p: number[]) => ((p[0] - b[0]) * s).toFixed(1), Y = (p: number[]) => ((b[3] - p[1]) * s).toFixed(1);
const poly = (ring: number[][], st: string) => `<polygon points="${ring.map((p) => X(p) + ',' + Y(p)).join(' ')}" ${st}/>`;
const inB = (ring: number[][]) => ring.some(([x, y]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
const roles = new Map((t.evidence?.conventions?.layers || []).map((l: any) => [l.name, l.role]));
const col = (l: string) => ({ wall: '#555', door: '#e67e22', window: '#00a0c0', glazing: '#00a0c0', furniture: '#bbb', fixture: '#bbb', annotation: '#bbb' } as any)[roles.get(l) as string] || '#ccc';
const parts: string[] = [];
for (const w of t.solids) if (inB(w.ring)) parts.push(poly(w.ring, `fill="${w.kind === 'column' ? '#999' : '#ddd'}" stroke="none"`));
const seg = res.drawing?.[0]?.segs || [];
for (const g of seg) if (inB([g.a, g.b])) parts.push(`<line x1="${X(g.a)}" y1="${Y(g.a)}" x2="${X(g.b)}" y2="${Y(g.b)}" stroke="${col(g.layer)}" stroke-width="1"/>`);
for (const p of sol.seps) if (inB(p.ring)) { const a = dec.get(p.id); parts.push(poly(p.ring, a ? `fill="rgba(220,0,0,0.35)" stroke="#c00" stroke-width="1"` : `fill="none" stroke="#f6a" stroke-width="1" stroke-dasharray="3,2"`));
  const c = G.centroid(p.ring); if (p.kind !== 'virtual') parts.push(`<text x="${X(c)}" y="${Y(c)}" font-size="9" fill="${a ? '#900' : '#c48'}">${p.id}</text>`); }
const inside = (p: number[], rs: number[][][]) => G.pointInRing(p as any, rs[0] as any) && !rs.slice(1).some((h) => G.pointInRing(p as any, h as any));
for (const g of sol.regions) if (g.rings.some((rs: any) => inside(r.at, rs))) for (const rs of g.rings) parts.push(poly(rs[0], `fill="rgba(0,80,255,0.12)" stroke="#05f" stroke-width="2"`));
parts.push(poly(r.ring, `fill="none" stroke="#0a0" stroke-width="2.5" stroke-dasharray="8,4"`));
for (const q of ref.rooms) if (q.file === r.file && inB([q.at])) parts.push(`<text x="${X(q.at)}" y="${Y(q.at)}" font-size="12" fill="#070">${q.number}</text>`);
fs.writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${((b[3] - b[1]) * s).toFixed(0)}" style="background:#fff">${parts.join('')}</svg>`);
console.log('written', out, 'scale', s.toFixed(1), 'px/m');
