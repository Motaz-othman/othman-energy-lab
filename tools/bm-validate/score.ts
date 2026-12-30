// Scores the drawing reader on plan cuts of public IFC models against their IfcSpace answer key. Every IfcSpace counts
// (the reference methodology is fixed: no space is excluded to improve a score).
// Usage: vite-node tools/bm-validate/score.ts <dxfDir> <keyDir> <out.json> <prefix>... [--engine v1|v2|v2-parity] [--aggregate]
//   <keyDir>/key-<prefix>.json from ifc-key.ts, <dxfDir>/<prefix>-manifest.json and plan DXFs from ifc-plan.ts.
//   --aggregate: totals only (blind set): no per-space lines are printed or written.
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import * as G from '../../src/lib/bm/geom';

const args = process.argv.slice(2);
const flag = (k: string) => { const i = args.indexOf(k); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
let aggregate = args.includes('--aggregate'); if (aggregate) args.splice(args.indexOf('--aggregate'), 1);
const engine = (flag('--engine') || 'v1') as 'v1' | 'v2' | 'v2-parity';
const rcf = flag('--reconsider'); if (rcf != null) (globalThis as any).__BM_RECONSIDER__ = Number(rcf);   // experimental: weak walls reconsidered
const [dir, keyDir, out, ...prefixes] = args;
// blind protection: a blind set (tests/bm/corpus/manifest.json) is scored only on its own, as totals, and every run is
// logged next to the keys, so the number of looks at the blind set is on record
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
const blind = new Set<string>(manifest.sets.filter((x: any) => x.split === 'blind' && x.prefix).map((x: any) => x.prefix));
const isBlind = prefixes.filter((x) => blind.has(x));
if (isBlind.length && isBlind.length !== prefixes.length) { console.error('blind sets are scored on their own: ' + isBlind.join(', ')); process.exit(2); }
if (isBlind.length) aggregate = true;
const norm = (s?: string) => (s || '').toUpperCase().replace(/[^A-Z0-9ÄÖÜ]+/g, '');
const area = (ring: [number, number][], holes: [number, number][][] = []) => Math.abs(G.signedArea(ring)) - holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);
type T = { spaces: number; found: number; area5: number; merged: number; number: number; name: number; refArea: number; absErr: number; ms: number; heapMB: number; floors: number };
const zero = (): T => ({ spaces: 0, found: 0, area5: 0, merged: 0, number: 0, name: 0, refArea: 0, absErr: 0, ms: 0, heapMB: 0, floors: 0 });
const tot = zero(), per: Record<string, T> = {}, lines: string[] = [];
for (const pf of prefixes) {
  const key = JSON.parse(fs.readFileSync(`${keyDir}/key-${pf}.json`, 'utf8')), man = JSON.parse(fs.readFileSync(`${dir}/${pf}-manifest.json`, 'utf8'));
  const t = (per[pf] = zero());
  for (const m of man) {
    const b = new Uint8Array(fs.readFileSync(`${dir}/${m.file}`)); const t0 = Date.now();
    const r = readDxf(b, m.file, m.file, { arcTol: 0.02, bytes: b.length, engine });
    t.ms += Date.now() - t0; t.floors++; t.heapMB = Math.max(t.heapMB, process.memoryUsage().heapUsed / 2 ** 20);
    const spaces = key.rooms.filter((x: any) => x.floorKey === m.floorKey);
    spaces.forEach((g: any, i: number) => {
      t.spaces++; const at = m.labels[i].at as [number, number], ga = area(g.ring, g.holes); t.refArea += ga;
      const d = r.rooms.find((x) => G.pointInRings(at, [x.ring, ...(x.holes || [])]));
      if (!d) { t.absErr += ga; lines.push(`${pf}\t${m.floor}\t${g.number || ''}\t${g.name || ''}\t${ga.toFixed(2)}\t-\tmissing`); return; }
      t.found++;
      const da = area(d.ring as any, d.holes as any); t.absErr += Math.abs(da - ga);
      const others = m.labels.filter((L: any, k: number) => k !== i && G.pointInRings(L.at, [d.ring, ...(d.holes || [])])).length; if (others) t.merged++;
      const ok = Math.abs(da - ga) <= 0.05 * ga; if (ok) t.area5++;
      if (norm(d.number) === norm(g.number)) t.number++;
      if (norm(d.name) === norm(g.name)) t.name++;
      lines.push(`${pf}\t${m.floor}\t${g.number || ''}\t${g.name || ''}\t${ga.toFixed(2)}\t${da.toFixed(2)}\t${ok ? 'ok' : others ? 'merged+' + others : 'area'}`);
    });
  }
  for (const k of Object.keys(tot) as (keyof T)[]) tot[k] = k === 'heapMB' ? Math.max(tot[k], t[k]) : tot[k] + t[k];
}
const pc = (a: number, n: number) => (n ? (100 * a) / n : 0).toFixed(1) + '%';
const row = (n: string, t: T) => `${n}: spaces ${t.spaces} | found ${pc(t.found, t.spaces)} | area±5% ${pc(t.area5, t.spaces)} | merged ${t.merged} | number ${pc(t.number, t.spaces)} | name ${pc(t.name, t.spaces)} | abs area error ${pc(t.absErr, t.refArea)} | ${t.floors} floors ${(t.ms / 1000).toFixed(1)} s | heap ${t.heapMB.toFixed(0)} MB`;
if (!aggregate) for (const [k, t] of Object.entries(per)) console.log(row(k, t));
console.log(row(`ALL (${engine})`, tot));
fs.writeFileSync(out, JSON.stringify({ engine, total: tot, ...(aggregate ? {} : { per, spaces: lines }) }, null, 1));
if (isBlind.length) fs.appendFileSync(keyDir + '/blind-runs.log', JSON.stringify({ at: new Date().toISOString(), engine, sets: isBlind, total: tot }) + '\n');
