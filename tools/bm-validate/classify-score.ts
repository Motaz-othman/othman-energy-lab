// Room classification on plan cuts of public IFC models: each reference space (IfcSpace) is matched to the detected room
// holding its label position; that room's category is compared with a category reference (room name -> acceptable
// categories, prepared separately and kept with the keys). Not for blind sets.
// Usage: vite-node tools/bm-validate/classify-score.ts <dxfDir> <keyDir> <categoryRef.json> <prefix>... [--project file.bmproj --prefix p]
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf'; import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build'; import * as G from '../../src/lib/bm/geom';
const [dir, keyDir, refFile, ...prefixes] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
if (prefixes.some((p) => manifest.sets.some((x: any) => x.split === 'blind' && x.prefix === p))) { console.error('not for blind sets'); process.exit(2); }
const ref: Record<string, string> = JSON.parse(fs.readFileSync(refFile, 'utf8'));
const norm = (s: string) => s.trim().toUpperCase();
let n = 0, found = 0, right = 0, other = 0; const wrong = new Map<string, number>();
for (const pf of prefixes) {
  const key = JSON.parse(fs.readFileSync(`${keyDir}/key-${pf}.json`, 'utf8')), man = JSON.parse(fs.readFileSync(`${dir}/${pf}-manifest.json`, 'utf8'));
  for (const m of man) {
    const b = new Uint8Array(fs.readFileSync(`${dir}/${m.file}`)); const raw = readDxf(b, m.file, m.file, { arcTol: 0.02, bytes: b.length });
    const p = buildProject(coordinate([raw]), emptyAnswers());
    key.rooms.filter((x: any) => x.floorKey === m.floorKey).forEach((g: any, i: number) => {
      const ok = ref[norm(g.name || '')]; if (!ok) return; n++;
      const s = p.building.spaces.find((x) => G.pointInRings(m.labels[i].at, x.rings)); if (!s) return; found++;
      if (ok.split('|').includes(s.category)) right++; else {
        if (process.env.SHOWNAME) console.log('    ', norm(g.name), '=> detected name:', JSON.stringify(s.name), 'number:', s.number, 'cat:', s.category, 'st:', s.st?.category); if (s.category === 'other') other++; const k = `${norm(g.name)} -> ${s.category} (ref ${ok})`; wrong.set(k, (wrong.get(k) || 0) + 1); }
    });
  }
}
console.log(`${prefixes.join('+')}: reference spaces ${n} | matched to a room ${found} | category right ${right}/${found} = ${(100 * right / found).toFixed(1)} % | unclassified ${other}`);
for (const [k, c] of [...wrong].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log('  ', c, k);
