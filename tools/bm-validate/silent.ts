// Not for blind sets. Usage: vite-node tools/bm-validate/silent.ts <dxfDir> <keyDir> <prefix> <project.oelbm>...
// silent errors: reference spaces whose room is wrong (area off > 5 %, or merged with another reference room) and that
// no warning or check names (model findings with the room, Model Check geometry findings, thermal invariants)
import fs from 'node:fs'; import { parseProject } from '../../src/lib/bm/projectfile'; import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import * as G from '../../src/lib/bm/geom'; import { geometryChecks } from '../../src/lib/bm/ai/verify/checks'; import { thermalFindings } from '../../src/lib/bm/thermal/verify';
const [dir, keyDir, prefix, ...files] = process.argv.slice(2);
const manifestAll = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
if (manifestAll.sets.some((x: any) => x.split === 'blind' && x.prefix === prefix)) { console.error('not for blind sets'); process.exit(2); }
const key = JSON.parse(fs.readFileSync(`${keyDir}/key-${prefix}.json`, 'utf8')), man = JSON.parse(fs.readFileSync(`${dir}/${prefix}-manifest.json`, 'utf8'));
const area = (ring: any, holes: any[] = []) => Math.abs(G.signedArea(ring)) - holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);
let wrong = 0, flagged = 0, okN = 0, okFlagged = 0, missing = 0;
for (const f of files) {
  const pf = parseProject(fs.readFileSync(f, 'utf8')); const p = buildProject(pf.coordinated, emptyAnswers(), pf.settings, pf.name);
  const fl = new Set<string>();
  for (const x of p.findings) if (x.severity !== 'info' && !x.resolved) for (const id of x.spaceIds || []) fl.add(id);
  for (const s of p.building.spaces) if (s.findings?.some((id) => p.findings.find((x) => x.id === id && x.severity !== 'info' && !x.resolved))) fl.add(s.id);
  for (const x of geometryChecks(p).findings as any[]) for (const id of x.spaceIds || []) fl.add(id);
  try { for (const x of thermalFindings(p) as any[]) for (const id of x.spaceIds || []) fl.add(id); } catch {}
  for (const m of man) {
    const floor = p.building.floors.find((q) => q.sourceFile === m.file); if (!floor) continue;
    const sp = p.building.spaces.filter((s) => s.floorId === floor.id), refs = key.rooms.filter((x: any) => x.floorKey === m.floorKey);
    const hit = refs.map((g: any, i: number) => sp.find((x) => G.pointInRings(m.labels[i].at, x.rings)));
    const cnt = new Map<string, number>(); for (const s of hit) if (s) cnt.set(s.id, (cnt.get(s.id) || 0) + 1);
    refs.forEach((g: any, i: number) => { const s = hit[i]; if (!s) { missing++; return; }
      const bad = (cnt.get(s.id) || 0) > 1 || Math.abs(s.floorArea - area(g.ring, g.holes)) > 0.05 * area(g.ring, g.holes);
      if (bad) { wrong++; if (fl.has(s.id)) flagged++; } else { okN++; if (fl.has(s.id)) okFlagged++; } });
  }
}
console.log(`${prefix}: wrong rooms ${wrong}, flagged ${flagged} (${((100 * flagged) / (wrong || 1)).toFixed(1)} %), silent ${wrong - flagged} | correct rooms ${okN}, flagged anyway ${okFlagged} (${((100 * okFlagged) / (okN || 1)).toFixed(1)} %) | missing ${missing}`);
