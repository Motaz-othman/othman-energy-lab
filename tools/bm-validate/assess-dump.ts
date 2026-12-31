// Accuracy assessment, step 1: builds the thermal model of one drawing set with fixed answers and writes a normalised dump
// that assess-score.ts scores. Runs unchanged in any code tree (production, frozen v1/v2): features a tree does not
// have (engine switch, schedule evidence, Model Check, thermal invariants) are simply absent from its dump.
// Not for blind sets.
// Usage: vite-node tools/bm-validate/assess-dump.ts <out.json> --set <name> [--engine v1|v2] [--ftf m --clear m]
//          (--dxf <file> [--floor-key k --elev m --ftf m])... | --project <saved.oelbm> [--floors <manifest-like.json>]
//   --dxf with --floor-key/--elev/--ftf: the floor's stated heights (the same values for every configuration).
//   --project: a model saved by the browser (e.g. after the AI-assisted reading); its answers are kept except the floor
//   heights, the boundary conditions below/above and north, which are replaced by the same standard values.
(globalThis as any).__BM_GEOM_OFF__ = process.env.BM_GEOM_OFF; if (process.env.BM_DIV_T) (globalThis as any).__BM_DIV_T__ = process.env.BM_DIV_T;
import fs from 'node:fs'; import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf'; import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build'; import { parseProject } from '../../src/lib/bm/projectfile';

const argv = process.argv.slice(2), out = argv.shift()!;
const opt = (k: string) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv[i + 1]; };
const engine = opt('--engine'), set = opt('--set') || '?', defFtf = Number(opt('--ftf') ?? 3), defClear = opt('--clear');
const corpus = fs.existsSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url)) ? JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8')) : { sets: [] };
if (corpus.sets.some((x: any) => x.split === 'blind' && x.prefix === set)) { console.error('not for blind sets'); process.exit(2); }
const opt2 = async (m: string) => { const u = new URL(m + ".ts", import.meta.url); if (!fs.existsSync(u)) return null; try { return await import(u.href); } catch (e: any) { if (process.env.DBG) console.error(m, e?.message); return null; } };
const files: { file: string; floorKey?: string; elev?: number; ftf?: number }[] = [];
for (let i = 0; i < argv.length; i++) if (argv[i] === '--dxf') {
  const f: any = { file: argv[i + 1] };
  for (let j = i + 2; j < argv.length && argv[j] !== '--dxf'; j += 2) { if (argv[j] === '--floor-key') f.floorKey = argv[j + 1]; if (argv[j] === '--elev') f.elev = Number(argv[j + 1]); if (argv[j] === '--ftf') f.ftf = Number(argv[j + 1]); }
  files.push(f);
}
let c: any, ans: any = emptyAnswers(), settings: any, name = set, source: string;
const t0 = Date.now();
if (opt('--project')) {
  const pf = parseProject(fs.readFileSync(opt('--project')!, 'utf8')); c = pf.coordinated; ans = { ...emptyAnswers(), ...pf.answers }; settings = pf.settings; name = pf.name; source = 'saved project ' + path.basename(opt('--project')!);
  if (opt('--floors')) for (const f of JSON.parse(fs.readFileSync(opt('--floors')!, 'utf8'))) files.push(f);
} else {
  const parts = files.map((f) => { const b = new Uint8Array(fs.readFileSync(f.file)); const o: any = { arcTol: 0.02, bytes: b.length }; if (engine) o.engine = engine; return readDxf(b, path.basename(f.file), path.basename(f.file), o); });
  c = coordinate(parts as any); source = 'drawings read here' + (engine ? ' (engine ' + engine + ')' : '');
  // the browser's import adds these when the tree has them (worker.ts): schedule evidence and linked documents
  const res = await opt2('../../src/lib/bm/interpret/resolve'), cross = await opt2('../../src/lib/bm/interpret/crossdoc');
  if (res?.applyScheduleEvidence && c.schedule?.length) { const r = res.applyScheduleEvidence(c, c.schedule); if (r.floors) c = r.c; }
  if (cross?.linkDocuments) { const r = cross.linkDocuments(c, {}); if (r.links.length) c = r.c; }
}
// the standard answers: stated floor heights, ground below, exterior above, north up
const byFile = new Map(files.map((f) => [path.basename(f.file), f] as const));
ans.floors = {};
for (const f of c.floors) {
  const s = byFile.get(f.file || f.src?.file || f.key) || byFile.get(f.key) || (files.length === 1 ? files[0] : undefined);
  const ftf = s?.ftf ?? defFtf, v = { elevation: s?.elev ?? 0, floorToFloor: ftf, ceilingHeight: defClear !== undefined ? Number(defClear) : Math.min(2.7, ftf - 0.3) };
  ans.floors[f.key] = v;
}
Object.assign(ans, { below: 'ground', above: 'exterior', north: 0 });
// BM_REPLAY=<saved.oelbm>: replay a saved project's AI and engineer answers (AI values, per-space settings, edits) onto
// this reading: recorded decisions, no new AI call; decisions about rooms that no longer exist are skipped by the build
if (process.env.BM_REPLAY) { const pf = parseProject(fs.readFileSync(process.env.BM_REPLAY, 'utf8')); const a: any = pf.answers;
  // decisions are keyed by generated space ids, which move when a polygon changes: re-key them by floor and room number
  // (or name when unnumbered) through the saved project's own model; unmatched ids are kept as they are
  const old = buildProject(pf.coordinated, { ...pf.answers, ai: {}, spaces: {}, edits: [] } as any, pf.settings, pf.name);
  const now = buildProject(c, ans, settings, name);
  const idn = (s: any) => s.floorId + '|' + (s.number || s.name || s.id);
  const byKey = new Map<string, string[]>(); for (const s of now.building.spaces as any[]) (byKey.get(idn(s)) || byKey.set(idn(s), []).get(idn(s))!).push(s.id);
  const map = new Map<string, string>(); for (const s of old.building.spaces as any[]) { const n = byKey.get(idn(s)); if (n?.length === 1) map.set(s.id, n[0]); }
  const rekey = (o: any) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [map.get(k) || k, v]));
  ans = { ...ans, ai: rekey(a.ai), spaces: rekey(a.spaces), categories: a.categories, edits: a.edits, overrides: a.overrides };
  console.error('replay: ' + map.size + ' saved spaces matched by floor and number, ' + [...map].filter(([x, y]) => x !== y).length + ' with a new id');
  source += ' + replayed answers of ' + path.basename(process.env.BM_REPLAY); }
let p = buildProject(c, ans, settings, name);
// BM_GEOM_RULE=1: the app's geometry check without AI (rule decisions only), reliable corrections applied as the app does
let geomAuto: any[] | null = null;
if (process.env.BM_GEOM_RULE) { const ses = await opt2('../../src/lib/bm/ai/geometry/session');
  if (ses?.geometrySession) { const g = await ses.geometrySession(c, ans, settings, name, undefined, { maxIssues: Number(process.env.BM_GEOM_MAX || 40), timeMs: 600000 }, p);
    geomAuto = [...g.proposals.map((x: any) => ({ message: x.message, label: x.label, summary: x.summary, auto: x.auto })), ...g.unresolved.map((u: any) => ({ type: u.type, message: u.message, why: u.why }))];
    const ov = g.proposals.filter((x: any) => x.auto).flatMap((x: any) => x.change.overrides || []);
    if (ov.length) { ans = { ...ans, overrides: [...(ans.overrides || []), ...ov] }; p = buildProject(c, ans, settings, name); }
    console.error(`geometry check: ${g.investigated} issues, ${g.proposals.length} proposals, ${ov.length} applied; ${g.unresolved.length} unresolved`); } }
// BM_SIMREVIEW=<reference.json>: SIMULATED engineer review (an oracle, not a real engineer and not an AI): for each geometry
// item the code raises, it picks among the code's own candidates (keep included) the one that matches the reference
// room areas best, and accepts it only if it is strictly better; reports how many items were accepted. Measures the
// ceiling of the assisted path; never used for the automatic results.
if (process.env.BM_SIMREVIEW) { const gi = await opt2('../../src/lib/bm/ai/geometry/issues'), gc = await opt2('../../src/lib/bm/ai/geometry/candidates'), gs = await opt2('../../src/lib/bm/ai/geometry/simulate');
  const ref = JSON.parse(fs.readFileSync(process.env.BM_SIMREVIEW, 'utf8')); const refA = new Map<string, number>(); for (const r of ref.rooms) if (r.number) refA.set(String(r.number), r.area);
  const good = (q: any) => (q.building.spaces as any[]).filter((s) => { const a = refA.get(String(s.number)); return a !== undefined && Math.abs(s.floorArea - a) <= 0.05 * a; }).length;
  let acc = 0, seen = 0; const done = new Set<string>();
  for (let round = 0; round < 3; round++) { let changed = false;
    for (const i of gi.geometryIssues(p) as any[]) { if (done.has(i.id)) continue; done.add(i.id); seen++;
      const cands = gc.geometryCandidates(i, p, c, ans).filter((x: any) => x.id !== gc.KEEP); let best: any = null, bv = good(p);
      for (const cd of cands) { try { const a2 = gs.withCandidate(ans, cd), q = buildProject(c, a2, settings, name), v = good(q); if (v > bv) { bv = v; best = a2; } } catch { /* candidate fails to build */ } }
      if (best) { ans = best; p = buildProject(c, ans, settings, name); acc++; changed = true; } }
    if (!changed) break; }
  console.error('SIMULATED review: ' + seen + ' geometry items seen, ' + acc + ' candidates accepted by the reference oracle');
  source += ' + SIMULATED engineer review (reference oracle over code candidates)'; }
const buildMs = Date.now() - t0;
// warnings the engineer sees: model findings (not info, not resolved); Model Check and thermal invariants where present
const flagged: Record<string, string[]> = {}; const fl = (id: string, why: string) => { (flagged[id] ||= []).includes(why) || flagged[id].push(why); };
// info-level items per space (counts by code): diagnostic features, not warnings the engineer sees
const infoN: Record<string, Record<string, number>> = {}; const fi = (id: string, why: string) => { const m = (infoN[id] ||= {}); m[why] = (m[why] || 0) + 1; };
for (const x of p.findings as any[]) if (x.severity === 'info') for (const id of x.spaceIds || []) fi(id, 'finding:' + x.code);
const warn = p.findings.filter((x: any) => x.severity !== 'info' && !x.resolved);
for (const x of warn as any[]) for (const id of x.spaceIds || []) fl(id, 'finding:' + x.code);
for (const s of p.building.spaces as any[]) for (const id of s.findings || []) { const x = warn.find((q: any) => q.id === id); if (x) fl(s.id, 'finding:' + (x as any).code); }
let checks: any[] | null = null, thermal: any[] | null = null;
const chk = await opt2('../../src/lib/bm/ai/verify/checks'), th = await opt2('../../src/lib/bm/thermal/verify');
if (chk?.geometryChecks) { checks = chk.geometryChecks(p).findings; for (const x of checks!) for (const id of x.spaceIds || []) (x.severity !== 'info' ? fl : fi)(id, 'check:' + (x.code || x.kind || 'geometry')); }
if (th?.thermalFindings) { try { thermal = th.thermalFindings(p); for (const x of thermal!) for (const id of x.spaceIds || []) (x.severity !== 'info' ? fl : fi)(id, 'thermal:' + (x.code || 'invariant')); } catch { thermal = null; } }
// floor shifts applied by the automatic core alignment: rings are moved back so they compare with the drawing's labels
const shift: Record<string, [number, number]> = {};
for (const a of c.alignments || []) for (const k of a.floorKeys) if (ans.alignment?.[k] !== 'as-drawn') shift[k] = [a.dx, a.dy];
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const floors = p.building.floors.map((f: any) => ({ id: f.id, name: f.name, file: f.sourceFile, elevation: f.elevation, floorToFloor: f.floorToFloor }));
const fkey = new Map(p.building.floors.map((f: any) => [f.id, f.id]));
const spaces = p.building.spaces.map((s: any) => {
  const d = shift[fkey.get(s.floorId) as string] || [0, 0];
  const rings = s.rings.map((r: any) => r.map((q: any) => [r3(q[0] - d[0]), r3(q[1] - d[1])]));
  const surf = s.surfaces.map((f: any) => ({ k: f.kind, pid: f.physicalId ?? null, b: f.boundary, adj: f.adjacentSpaceId || null, az: f.azimuth == null ? null : Math.round(f.azimuth), g: r3(f.grossArea), n: r3(f.netArea), len: f.edge ? r3(f.edge.t1 - f.edge.t0) : null, z0: f.edge?.z0 ?? null,
    op: (f.openings || []).map((o: any) => ({ t: o.type, w: r3(o.width), h: r3(o.height), a: r3(o.area) })) }));
  return { id: s.id, floorId: s.floorId, number: s.number || '', name: s.name || '', rawName: s.rawName || '', category: s.category, conditioning: s.conditioning, st: s.st || null, review: s.review || null,
    ai: ans.ai?.[s.id] || null, rings, floorArea: r3(s.floorArea), perimeter: r3(s.perimeter), z0: s.z0, clearHeight: s.clearHeight, airVolume: r3(s.airVolume), shellVolume: r3(s.shellVolume), surfaces: surf, flagged: flagged[s.id] || [], info: infoN[s.id] || {} };
});
const openings = (c.openings || []).map((o: any) => { const d = shift[o.floorKey] || [0, 0]; return { floorKey: o.floorKey, file: o.ref?.file, type: o.type, at: [r3(o.at[0] - d[0]), r3(o.at[1] - d[1])], width: r3(o.width || 0), height: o.height ?? null }; });
const archOpenings = (c.arch || []).flatMap((a: any) => (a.openings || []).map((o: any) => { const d = shift[a.floorKey] || [0, 0]; const m = o.at || (o.a && o.b ? [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2] : null); return m ? { floorKey: a.floorKey, type: o.type || o.kind, at: [r3(m[0] - d[0]), r3(m[1] - d[1])], width: r3(o.width || (o.a && o.b ? Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) : 0)) } : null; }).filter(Boolean));
const dump = { set, source, engine: engine || null, tree: path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), buildMs,
  floors, shift, spaces, openings, archOpenings, ...(geomAuto ? { geomAuto } : {}),
  findings: p.findings.map((x: any) => ({ id: x.id, severity: x.severity, code: x.code, resolved: !!x.resolved, spaceIds: x.spaceIds || [], message: String(x.message || '').slice(0, 240) })),
  checks: checks?.map((x: any) => ({ code: x.code || x.kind, severity: x.severity, spaceIds: x.spaceIds || [], message: String(x.message || '').slice(0, 200) })) ?? null,
  thermal: thermal?.map((x: any) => ({ code: x.code, severity: x.severity, spaceIds: x.spaceIds || [] })) ?? null,
  assumptions: (p.assumptions || []).length, questions: (p as any).questions?.length ?? null,
  ai: { answered: Object.keys(ans.ai || {}).length, overrides: (ans.overrides || []).length, reconcile: (c as any).reconcile || null } };
fs.writeFileSync(out, JSON.stringify(dump));
console.log(`${set} [${source}]: ${floors.length} floors, ${spaces.length} spaces, ${openings.length} openings, ${warn.length} warnings${checks ? `, ${checks.length} checks` : ''}${thermal ? `, ${thermal.length} thermal` : ''} | ${buildMs} ms`);
