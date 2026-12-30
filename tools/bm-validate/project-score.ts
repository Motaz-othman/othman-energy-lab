// Scores a saved project (.oelbm, from the app's Save project) against the public IFC answer key and the category
// reference, twice on identical inputs: as the deterministic engine built it (no answers) and with the project's
// answers (AI-inferred values, AI geometry corrections, engineer edits). Spaces are matched by their label position as in
// score.ts. Per-space lines are written only to the output file. Not for blind sets.
// Usage: vite-node tools/bm-validate/project-score.ts <project.oelbm> <dxfDir> <keyDir> <categoryRef.json> <prefix> [out.json]
import fs from 'node:fs';
import { parseProject } from '../../src/lib/bm/projectfile';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import * as G from '../../src/lib/bm/geom';
import type { Project } from '../../src/lib/bm/types';

const [file, dir, keyDir, refFile, prefix, out] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
if (manifest.sets.some((x: any) => x.split === 'blind' && x.prefix === prefix)) { console.error('not for blind sets'); process.exit(2); }
const pf = parseProject(fs.readFileSync(file, 'utf8'));
const key = JSON.parse(fs.readFileSync(`${keyDir}/key-${prefix}.json`, 'utf8')), man = JSON.parse(fs.readFileSync(`${dir}/${prefix}-manifest.json`, 'utf8'));
const ref: Record<string, string> = JSON.parse(fs.readFileSync(refFile, 'utf8'));
const area = (ring: [number, number][], holes: [number, number][][] = []) => Math.abs(G.signedArea(ring)) - holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);

function score(p: Project, tag: string) {
  const t = { spaces: 0, found: 0, area5: 0, merged: 0, catN: 0, catRight: 0, unclassified: 0 }; const lines: string[] = []; const recs: { ok5: boolean; cat?: boolean; ai?: { conf: number; skill?: string } }[] = [];
  for (const m of man) {
    const floor = p.building.floors.find((f) => f.sourceFile === m.file || f.id === m.file);
    if (!floor) continue;
    const sp = p.building.spaces.filter((s) => s.floorId === floor.id);
    const refs = key.rooms.filter((x: any) => x.floorKey === m.floorKey);
    const hits = new Map<string, number>();
    const found = refs.map((g: any, i: number) => { const s = sp.find((x) => G.pointInRings(m.labels[i].at, x.rings)); if (s) hits.set(s.id, (hits.get(s.id) || 0) + 1); return s; });
    refs.forEach((g: any, i: number) => {
      t.spaces++; const s = found[i], ga = area(g.ring, g.holes);
      if (!s) { recs.push({ ok5: false }); lines.push(`${tag}\t${m.floor}\t${g.number}\t${g.name}\tmissing`); return; }
      t.found++; const merged = (hits.get(s.id) || 0) > 1; if (merged) t.merged++;
      const ok5 = !merged && Math.abs(s.floorArea - ga) <= 0.05 * ga; if (ok5) t.area5++;
      const acc = ref[(g.name || '').trim().toUpperCase()];
      const av = pf.answers.ai?.[s.id]; recs.push({ ok5, cat: acc ? acc.split("|").includes(s.category) : undefined, ...(av?.category && s.st?.category === "ai-inferred" ? { ai: { conf: av.confidence ?? NaN, skill: av.skill } } : {}) });
      if (acc) { t.catN++; if (acc.split('|').includes(s.category)) t.catRight++; else if (s.category === 'other') t.unclassified++; }
      lines.push(`${tag}\t${m.floor}\t${g.number}\t${g.name}\t${s.floorArea.toFixed(2)}/${ga.toFixed(2)}\t${ok5 ? 'ok' : merged ? 'merged' : 'area'}\t${s.category}\t${acc || ''}\t${s.st?.category}`);
    });
  }
  const pc = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : '-') + ' %';
  console.log(`${tag}: spaces ${t.spaces} | found ${pc(t.found, t.spaces)} | area±5% ${pc(t.area5, t.spaces)} | merged ${t.merged} | category right ${pc(t.catRight, t.catN)} (${t.catRight}/${t.catN}) | unclassified ${t.unclassified}`);
  return { t, lines, recs };
}
const ans: Answers = pf.answers;
const det = score(buildProject(pf.coordinated, emptyAnswers(), pf.settings, pf.name), 'deterministic');
const withAns = score(buildProject(pf.coordinated, ans, pf.settings, pf.name), 'with answers');
const cmp = (a: typeof det, b: typeof det, tag: string) => { let cf = 0, cb = 0, gf = 0, gb = 0; a.recs.forEach((r, i) => { const q = b.recs[i]; if (r.cat === false && q.cat) cf++; if (r.cat && q.cat === false) cb++; if (!r.ok5 && q.ok5) gf++; if (r.ok5 && !q.ok5) gb++; });
  console.log(`${tag}: category fixed ${cf}, broken ${cb} | geometry fixed ${gf}, broken ${gb}`); };
cmp(det, withAns, "deterministic → with answers");
let pre: typeof det | undefined; const preFile = process.env.BEFORE;
if (preFile) { const q = parseProject(fs.readFileSync(preFile, "utf8")); pre = score(buildProject(q.coordinated, q.answers, q.settings, q.name), "before engineer"); cmp(det, pre, "deterministic → AI alone"); cmp(pre, withAns, "AI alone → after engineer"); }
{ const r = withAns.recs.filter((x) => x.ai && x.cat !== undefined), ok = r.filter((x) => x.cat).length, mc = r.reduce((q, x) => q + (x.ai!.conf || 0), 0) / (r.length || 1);
  console.log(`AI-inferred categories scored: ${r.length}; right ${ok} (${((100 * ok) / (r.length || 1)).toFixed(1)} %); mean stated confidence ${(100 * mc).toFixed(1)} %; confidently wrong (≥0.8) ${r.filter((x) => !x.cat && x.ai!.conf >= 0.8).length}`);
  if (out) fs.writeFileSync(out.replace(/\.json$/, "") + "-ai.json", JSON.stringify(r.map((x) => ({ conf: x.ai!.conf, skill: x.ai!.skill, right: x.cat })))); }
const aiVals = Object.values(ans.ai || {}), aiEdits = (ans.edits || []).filter((e: any) => e.why?.by === 'ai');
console.log(`answers: AI-inferred rooms ${aiVals.length} (fields ${aiVals.reduce((q, v: any) => q + ['name', 'category', 'conditioning'].filter((k) => v[k] !== undefined).length, 0)}), AI geometry edits ${aiEdits.length}, engineer edits ${(ans.edits || []).length - aiEdits.length}, engineer-set rooms ${Object.keys(ans.spaces || {}).length}`);
if (out) fs.writeFileSync(out, JSON.stringify({ file: file.split(/[\\/]/).pop(), det: det.t, withAnswers: withAns.t, lines: [...det.lines, ...withAns.lines] }, null, 1));
