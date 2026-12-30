// Why reference spaces fail the area test (within 5 %), in four causes fixed before any result was looked at. Applied in
// this order, so each failing space has one cause:
//   1 incompatible reference  the plan cut cannot show the space: its floor is above the cut (storey + 1.0 m) or more
//                             than 0.5 m below the storey; it overlaps other reference spaces of the storey by > 20 % of
//                             its area (zones laid over rooms); or it is smaller than 0.5 m2
//   2 evidence unavailable    less than 70 % of its boundary lies within 0.35 m of any drawn line of the plan (the
//                             boundary is not drawn: open plan divided only in the model)
//   3 identification          a detected room has the space's footprint (overlap / union >= 0.8) but is not the room
//                             holding the space's label
//   4 geometric               the rest: the evidence is drawn and the reader's outline is wrong (merged, split, missing)
// Not for blind sets (refused). Usage: vite-node tools/bm-validate/causes.ts <dxfDir> <keyDir> <out.json> <prefix>... [--engine v1|v2]
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import * as G from '../../src/lib/bm/geom';

type P = [number, number];
const args = process.argv.slice(2);
const flag = (k: string) => { const i = args.indexOf(k); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const engine = (flag('--engine') || 'v2') as 'v1' | 'v2';
const [dir, keyDir, out, ...prefixes] = args;
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
const blind = new Set<string>(manifest.sets.filter((x: any) => x.split === 'blind').map((x: any) => x.prefix));
if (prefixes.some((p) => blind.has(p))) { console.error('causes.ts does not run on blind sets'); process.exit(2); }

const area = (ring: P[], holes: P[][] = []) => Math.abs(G.signedArea(ring)) - holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);
const mp = (ring: P[], holes: P[][] = []) => G.mpFromRings([ring, ...holes]);
const lines = (txt: string): [P, P][] => {   // LINE entities of our own plan cut (millimetres)
  const L = txt.split(/\r?\n/), out: [P, P][] = [];
  for (let i = 0; i + 1 < L.length; i += 2) {
    if (L[i].trim() !== '0' || L[i + 1].trim() !== 'LINE') continue;
    const v: Record<string, number> = {};
    for (let k = i + 2; k + 1 < L.length && L[k].trim() !== '0'; k += 2) v[L[k].trim()] = Number(L[k + 1]);
    out.push([[v['10'] / 1000, v['20'] / 1000], [v['11'] / 1000, v['21'] / 1000]]);
  }
  return out;
};
const segDist = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const segGrid = (segs: [P, P][], cell = 1) => {
  const g = new Map<string, number[]>();
  segs.forEach(([a, b], i) => { for (let x = Math.floor(Math.min(a[0], b[0]) / cell) - 1; x <= Math.floor(Math.max(a[0], b[0]) / cell) + 1; x++) for (let y = Math.floor(Math.min(a[1], b[1]) / cell) - 1; y <= Math.floor(Math.max(a[1], b[1]) / cell) + 1; y++) { const k = x + ':' + y; (g.get(k) || g.set(k, []).get(k)!).push(i); } });
  return (p: P, tol: number) => { for (const i of g.get(Math.floor(p[0] / cell) + ':' + Math.floor(p[1] / cell)) || []) if (segDist(p, segs[i][0], segs[i][1]) <= tol) return true; return false; };
};
const drawnShare = (rings: P[][], near: (p: P, t: number) => boolean) => {
  let n = 0, hit = 0;
  for (const r of rings) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], L = G.dist(a, b), k = Math.max(1, Math.ceil(L / 0.1));
    for (let j = 0; j < k; j++) { const t = (j + 0.5) / k; n++; if (near([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], 0.35)) hit++; } }
  return n ? hit / n : 1;
};

const result: Record<string, any> = {}, rows: string[] = [];
for (const pf of prefixes) {
  const key = JSON.parse(fs.readFileSync(`${keyDir}/key-${pf}.json`, 'utf8')), man = JSON.parse(fs.readFileSync(`${dir}/${pf}-manifest.json`, 'utf8'));
  const c = (result[pf] = { spaces: 0, ok: 0, incompatible: 0, evidence: 0, identification: 0, geometric: 0, sub: {} as Record<string, number> });
  const bump = (k: string) => (c.sub[k] = (c.sub[k] || 0) + 1);
  for (const m of man) {
    const txt = fs.readFileSync(`${dir}/${m.file}`, 'latin1'), b = new Uint8Array(Buffer.from(txt, 'latin1'));
    const r = readDxf(b, m.file, m.file, { arcTol: 0.02, bytes: b.length, engine });
    const near = segGrid(lines(txt));
    const fl = key.floors.find((f: any) => f.key === m.floorKey), cutZ = fl.elevation + 1.0;
    const spaces = key.rooms.filter((x: any) => x.floorKey === m.floorKey);
    const polys = spaces.map((g: any) => mp(g.ring, g.holes));
    const rd = r.rooms.map((x) => ({ x, poly: mp(x.ring as P[], (x.holes || []) as P[][]), a: area(x.ring as P[], (x.holes || []) as P[][]) }));
    spaces.forEach((g: any, i: number) => {
      c.spaces++; const at = m.labels[i].at as P, ga = area(g.ring, g.holes);
      const d = rd.find((q) => G.pointInRings(at, [q.x.ring as P[], ...((q.x.holes || []) as P[][])]));
      if (d && Math.abs(d.a - ga) <= 0.05 * ga) { c.ok++; return; }
      const why = d ? (m.labels.some((L: any, k: number) => k !== i && G.pointInRings(L.at, [d.x.ring as P[], ...((d.x.holes || []) as P[][])])) ? 'merged' : d.a > ga ? 'too big' : 'too small') : 'missing';
      let cause: string, detail = '';
      const ov = spaces.reduce((s: number, _: any, k: number) => (k === i ? s : s + G.mpArea(G.mpIntersect(polys[i], polys[k]))), 0);
      if (g.z0 != null && (g.z0 > cutZ || g.z0 < fl.elevation - 0.5)) { cause = 'incompatible'; detail = 'not cut by the plan'; }
      else if (ov > 0.2 * ga) { cause = 'incompatible'; detail = 'overlaps other spaces'; }
      else if (ga < 0.5) { cause = 'incompatible'; detail = 'under 0.5 m2'; }
      else if (drawnShare([g.ring, ...(g.holes || [])], near) < 0.7) { cause = 'evidence'; detail = 'boundary not drawn'; }
      else if (rd.some((q) => { const I = G.mpArea(G.mpIntersect(polys[i], q.poly)); return I / (ga + q.a - I) >= 0.8; })) { cause = 'identification'; detail = 'outline found, label elsewhere'; }
      else { cause = 'geometric'; detail = why; }
      (c as any)[cause]++; bump(cause + ': ' + detail);
      rows.push(`${pf}\t${m.floor}\t${g.number || ''}\t${ga.toFixed(2)}\t${d ? d.a.toFixed(2) : '-'}\t${cause}\t${detail}`);
    });
  }
}
const pc = (a: number, n: number) => ((100 * a) / n).toFixed(1) + '%';
let T = { spaces: 0, ok: 0, incompatible: 0, evidence: 0, identification: 0, geometric: 0 } as any; const sub: Record<string, number> = {};
for (const c of Object.values(result)) { for (const k of Object.keys(T)) T[k] += c[k]; for (const [k, v] of Object.entries(c.sub as Record<string, number>)) sub[k] = (sub[k] || 0) + v; }
console.log(`${prefixes.join('+')} (${engine}): ${T.spaces} spaces | ok ${pc(T.ok, T.spaces)} | incompatible reference ${pc(T.incompatible, T.spaces)} | evidence unavailable ${pc(T.evidence, T.spaces)} | identification ${pc(T.identification, T.spaces)} | geometric ${pc(T.geometric, T.spaces)}`);
for (const [k, v] of Object.entries(sub).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
fs.writeFileSync(out, JSON.stringify({ engine, total: T, per: result, sub, spaces: rows }, null, 1));
