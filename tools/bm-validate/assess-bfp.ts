// Accuracy assessment on the Big Floor Plans take-offs (tests/bm/bench/gt-*.json) with the bench's own measure(): rooms,
// area, volume, external wall by orientation, openings found and placed, adjacency, roof and ground floor, plus the
// warnings the engineer sees and silent wrong rooms. Same settings as tests/bm/bench.test.ts (floor-to-floor 3.0 m,
// clear 2.7 m, ground below, exterior above, north 0). Runs unchanged in any code tree.
// Usage: vite-node tools/bm-validate/assess-bfp.ts <out.json> <TP-0n>=<drawing.dxf | saved.oelbm>... [--engine v2]
(globalThis as any).__BM_GEOM_OFF__ = process.env.BM_GEOM_OFF;
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build'; import { parseProject } from '../../src/lib/bm/projectfile';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { measure } from '../../tests/bm/bench/metrics';

const argv = process.argv.slice(2), out = argv.shift()!; const ei = argv.indexOf('--engine'); const engine = ei >= 0 ? argv.splice(ei, 2)[1] : undefined;
const opt2 = async (m: string) => { const u = new URL(m + '.ts', import.meta.url); if (!fs.existsSync(u)) return null; try { return await import(u.href); } catch { return null; } };
const chk = await opt2('../../src/lib/bm/ai/verify/checks'), th = await opt2('../../src/lib/bm/thermal/verify');
const FTF = 3.0, CLEAR = 2.7, res: Record<string, any> = {};
for (const a of argv) {
  const [tp, file] = a.split('='); const gt = JSON.parse(fs.readFileSync(new URL(`../../tests/bm/bench/gt-BFP-${tp}.json`, import.meta.url), 'utf8'));
  let c: any, ans: any = emptyAnswers(), settings: any;
  if (file.endsWith('.oelbm')) { const pf = parseProject(fs.readFileSync(file, 'utf8')); c = pf.coordinated; ans = { ...emptyAnswers(), ...pf.answers }; settings = pf.settings; }
  else { const text = fs.readFileSync(file, 'utf8'); const o: any = { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length }; if (engine) o.engine = engine; c = coordinate([readDxf(text, path.basename(file), path.basename(file), o)]); }
  ans.floors = Object.fromEntries(c.floors.map((f: any) => [f.key, { elevation: 0, floorToFloor: FTF, ceilingHeight: CLEAR }]));
  Object.assign(ans, { below: 'ground', above: 'exterior', north: 0 });
  let p = buildProject(c, ans, settings);
  // BM_GEOM_RULE=1: the app's geometry check without AI; reliable corrections applied as the app does
  if (process.env.BM_GEOM_RULE) { const ses = await opt2('../../src/lib/bm/ai/geometry/session');
    if (ses?.geometrySession) { const g = await ses.geometrySession(c, ans, settings, undefined, undefined, { maxIssues: 60, timeMs: 600000 }, p);
      const ov = g.proposals.filter((x: any) => x.auto).flatMap((x: any) => x.change.overrides || []);
      if (ov.length) { ans = { ...ans, overrides: [...(ans.overrides || []), ...ov] }; p = buildProject(c, ans, settings); }
      console.error(`${tp}: geometry check ${g.investigated} issues (${g.unresolved.filter((u: any) => u.type === 'incorrect-boundary').length + g.proposals.filter((x: any) => x.type === 'incorrect-boundary').length} boundary), ${g.proposals.length} proposals, ${ov.length} applied: ${g.proposals.map((x: any) => x.message + ' -> ' + x.label + (x.auto ? ' [auto]' : '')).join(' || ')}`);
      for (const u of g.unresolved.filter((u: any) => u.type === 'incorrect-boundary')) console.error('  unresolved: ' + u.message + ' | ' + u.why); } }
  const ops = (c.arch || []).flatMap((f: any) => f.openings).map((o: any) => ({ at: [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], type: o.type, width: o.width }));
  const m = measure(p, ops as any, gt, { ftf: FTF, clear: CLEAR, windowH: DEFAULT_SETTINGS.windowHeight, doorH: DEFAULT_SETTINGS.doorHeight });
  // warnings by room name, and wrong rooms (merged, or area off > 10 % as measure() counts them) without a warning
  const flagged = new Set<string>(); const warn = p.findings.filter((x: any) => x.severity !== 'info' && !x.resolved);
  for (const x of warn as any[]) for (const id of x.spaceIds || []) flagged.add(id);
  for (const s of p.building.spaces as any[]) if ((s.findings || []).some((id: string) => warn.some((q: any) => q.id === id))) flagged.add(s.id);
  let checks = 0, thermal = 0;
  if (chk?.geometryChecks) { const f = chk.geometryChecks(p).findings; checks = f.length; for (const x of f) for (const id of x.spaceIds || []) flagged.add(id); }
  if (th?.thermalFindings) { try { const f = th.thermalFindings(p); thermal = f.length; for (const x of f) for (const id of x.spaceIds || []) flagged.add(id); } catch {} }
  const gtNames = new Set(gt.rooms.map((r: any) => r.name));
  const rows = p.building.spaces.map((s: any) => { const names = gtNames.has(s.name) ? [s.name] : String(s.name).split(' / ').filter((n) => gtNames.has(n));
    const g = names.length === 1 ? gt.rooms.find((r: any) => r.name === names[0]) : null; const ga = g ? (g.area_m2 ?? g.area_sf * 0.09290304) : 0;
    const wrong = names.length > 1 || (g && Math.abs(s.floorArea - ga) > 0.1 * ga) || !names.length;
    return { name: s.name, category: s.category, conditioning: s.conditioning, st: s.st?.category || null, review: !!s.review, area: s.floorArea, names: names.length, wrong: !!wrong, flagged: flagged.has(s.id) }; });
  res[tp + ' ' + path.basename(file)] = { m, warnings: warn.length, checks, thermal, spaces: rows,
    silent: rows.filter((r) => r.wrong && !r.flagged).length, wrong: rows.filter((r) => r.wrong).length, okFlagged: rows.filter((r) => !r.wrong && r.flagged).length, ok: rows.filter((r) => !r.wrong).length,
    ai: { answered: Object.keys(ans.ai || {}).length, overrides: (ans.overrides || []).length } };
  const r = res[tp + ' ' + path.basename(file)];
  console.log(`${tp} ${path.basename(file)}: rooms ${m.rooms.tp}/${m.rooms.gt} (found ${m.rooms.detected}, merged ${m.rooms.merged.length}, missing ${m.rooms.missing.length}, extra ${m.rooms.extra.length}) | area ${m.area.meanAbsPct.toFixed(1)}% | adj P ${(100 * m.adjacency.precision).toFixed(0)} R ${(100 * m.adjacency.recall).toFixed(0)} | roof ${m.roof.errPct.toFixed(1)}% floor ${m.groundFloor.errPct.toFixed(1)}% | ext ${m.extWall.map((e: any) => e.dir + ':' + e.model.toFixed(0) + '/' + e.gt.toFixed(0)).join(' ')} | open ${m.openings.map((o: any) => o.type + ' ' + o.found + '/' + o.gt).join(', ')} | warn ${r.warnings}+${checks}+${thermal} silent ${r.silent}/${r.wrong} okFlagged ${r.okFlagged}/${r.ok}`);
}
fs.writeFileSync(out, JSON.stringify(res, null, 1));
