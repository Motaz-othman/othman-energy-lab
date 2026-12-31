// Accuracy assessment, step 2: scores assess-dump.ts outputs against an assess-ref.ts reference with one set of
// measurement conventions for every configuration (production, frozen v2 without AI, frozen v2 with AI).
// Conventions (fixed before results were seen):
//   matching       a reference space is matched to the model space holding its label position (as score.ts); a model
//                  space holding several labels is a merge; a model space >= 1 m2 holding none is a fragment of a split
//                  (its interior point lies in a reference space) or a false room (it does not)
//   geometry       on spaces matched one to one: area and perimeter within 5 %; IoU of the footprints
//   walls          external / internal wall length within 0.5 m or 10 % of IfcRelSpaceBoundary (physical walls)
//   adjacency      horizontal: reference footprints facing across <= 0.6 m over >= 0.5 m; vertical: overlap >= 1 m2 with
//                  the storey directly above, only where that storey has a plan; exposed roof / floor area within
//                  1 m2 or 10 % of the space's area
//   openings       an IFC window or door is found if a drawing opening lies within 0.6 m; glazing = window width x height
//   identification number and name compared after removing spaces and punctuation; category against the reviewer
//                  reference (several accepted); conditioning against the category default of the reference category
//   warnings       a matched space is wrong if merged or its area is off by > 5 %; it is flagged if any warning, Model
//                  Check finding or thermal invariant names it
//   causes         failures take the first of: incompatible reference / evidence unavailable (assess-ref, as causes.ts)
//                  / identification (a model footprint has IoU >= 0.8 but does not hold the label) / geometric
// Usage: vite-node tools/bm-validate/assess-score.ts <ref.json> <categoryRef.json> <out.json> <label>=<dump.json>...
import fs from 'node:fs';
import * as G from '../../src/lib/bm/geom'; import { categoryById } from '../../src/lib/bm/classify';

const [refFile, catFile, outFile, ...cfgs] = process.argv.slice(2);
const ref = JSON.parse(fs.readFileSync(refFile, 'utf8')), cat: Record<string, string> = JSON.parse(fs.readFileSync(catFile, 'utf8'));
const norm = (s?: string) => (s || '').toUpperCase().replace(/[^A-Z0-9ÄÖÜÆØÅ]+/g, '');
const mp = (rings: any[]) => G.mpFromRings(rings);
const inside = (p: any, rings: any[]) => G.pointInRings(p, rings);
const within = (a: number, b: number, abs: number, rel: number) => Math.abs(a - b) <= Math.max(abs, rel * Math.abs(b));
const fileOf = new Map<string, string>(ref.rooms.map((r: any) => [r.floorKey, r.file]));
const interior = (rings: any[]) => {   // a point inside the first ring and outside the holes (centroid, else grid search)
  const r = rings[0]; let cx = 0, cy = 0; r.forEach((p: any) => { cx += p[0]; cy += p[1]; }); cx /= r.length; cy /= r.length;
  if (inside([cx, cy], rings)) return [cx, cy];
  const xs = r.map((p: any) => p[0]), ys = r.map((p: any) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let n = 4; n <= 64; n *= 2) for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) { const q = [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n]; if (inside(q, rings)) return q; }
  return [cx, cy];
};
const results: Record<string, any> = {};
for (const cf of cfgs) {
  const [label, file] = cf.split('='); const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const sp = d.spaces as any[], byId = new Map(sp.map((s) => [s.id, s]));
  const T: Record<string, number> = {}; const inc = (k: string, n = 1) => (T[k] = (T[k] || 0) + n);
  const fail: { metric: string; ref?: string; cause: string; detail?: string }[] = [];
  const F = (metric: string, r: any | null, cause: string, detail?: string) => fail.push({ metric, ref: r ? `${r.number} ${r.name}`.trim() : undefined, cause, detail });
  // ---- matching
  const hit = ref.rooms.map((r: any) => sp.find((s) => s.floorId === r.file && inside(r.at, s.rings)) || null);
  const cnt = new Map<string, number>(); hit.forEach((s: any) => s && cnt.set(s.id, (cnt.get(s.id) || 0) + 1));
  const one = ref.rooms.map((r: any, i: number) => (hit[i] && cnt.get(hit[i].id) === 1 ? hit[i] : null));
  // a room sharing a boundary the drawing does not show (< 50 % drawn) with a neighbour: where that boundary lies is
  // inferred by the model and drawn by the IFC author; an area difference there is missing architectural information
  const undrawnNb = (i: number) => (ref.hAdj as any[]).some((h) => (h[0] === i || h[1] === i) && h[3] != null && h[3] < 0.5);
  // a model room more than 10 % larger than a reference space with a long undrawn edge of its own (>= 2.5 m: a slab
  // opening over a stair, a curtain wall outside the cut) extends over what the drawing does not show
  const openEdge = (i: number) => { const r = ref.rooms[i], S = one[i]; return !!S && (r.undrawnRun ?? 0) >= 2.5 && S.floorArea > 1.1 * r.area; };
  const areaCause = (i: number, why: string) => { const c = causeOf(i, why); if (!/^genuine/.test(c)) return c;
    if (undrawnNb(i)) return 'missing architectural information (shared boundary not drawn: its location is inferred)';
    return openEdge(i) ? 'missing architectural information (part of the room boundary not drawn: 2.5 m or more)' : c; };
  const refOf = new Map<string, number>(); one.forEach((s: any, i: number) => s && refOf.set(s.id, i));
  const polyR = ref.rooms.map((r: any) => mp([r.ring, ...r.holes]));
  const polyS = new Map(sp.map((s) => [s.id, mp(s.rings)]));
  const causeOf = (i: number, why: string) => { const r = ref.rooms[i]; if (r.pre) return r.pre.split(':')[0] === 'incompatible' ? 'reference incompatibility' : 'missing architectural information';
    const idn = sp.some((s) => { if (s.floorId !== r.file) return false; const I = G.mpArea(G.mpIntersect(polyR[i], polyS.get(s.id)!)); return I / (r.area + s.floorArea - I) >= 0.8 && s.id !== hit[i]?.id; });
    return idn ? 'identification (outline found, label in another room)' : 'genuine engineering error'; };
  ref.rooms.forEach((r: any, i: number) => {
    inc('ref.spaces'); if (r.pre) inc('ref.pre.' + r.pre.split(':')[0]);
    if (!hit[i]) { inc('det.missing'); F('room detection', r, causeOf(i, 'missing'), 'missing'); return; }
    inc('det.found');
    if (!one[i]) { inc('det.merged'); const mates = ref.rooms.map((_: any, k: number) => k).filter((k: number) => k !== i && hit[k] && hit[k].id === hit[i].id); // the group merged into one model space is connected through boundaries the drawing does not show (< 50 % drawn),
      // possibly through a space whose own boundary is not drawn
      const grp = new Set<number>([i, ...mates]), seen = new Set<number>([i]), todo = [i]; while (todo.length) { const x = todo.pop()!; for (const h of ref.hAdj as any[]) { const y = h[0] === x ? h[1] : h[1] === x ? h[0] : -1; if (y >= 0 && (grp.has(y) || /^evidence/.test(ref.rooms[y].pre || '')) && !seen.has(y) && h[3] != null && h[3] < 0.5) { seen.add(y); todo.push(y); } } }
      F('merged rooms', r, !r.pre && mates.length && mates.every((k: number) => seen.has(k)) ? 'missing architectural information (shared boundary not drawn)' : causeOf(i, 'merged'), `merged with ${cnt.get(hit[i].id)! - 1} other`); }
  });
  // fragments and false rooms
  for (const s of sp) { if (s.floorArea < 1 || ref.rooms.some((r: any) => r.file === s.floorId && inside(r.at, s.rings))) continue;
    const q = interior(s.rings); const host = ref.rooms.findIndex((r: any) => r.file === s.floorId && inside(q, [r.ring, ...r.holes]));
    if (host >= 0) { inc('det.fragments'); F('split rooms', ref.rooms[host], ref.rooms[host].pre ? causeOf(host, '') : 'genuine engineering error', `fragment ${s.floorArea.toFixed(1)} m2`); }
    else { inc('det.false'); inc('det.falseArea', s.floorArea); F('false rooms', null, !(s.rawName || '').trim() ? 'reference incompatibility (unnamed enclosure with no IFC space: shaft, duct or chase; modelled unconditioned with a note)' : 'genuine engineering error', `${s.name || s.number || s.id} ${s.floorArea.toFixed(1)} m2 outside every reference space`); } }
  T['det.modelSpaces'] = sp.length;
  // overlapping model spaces on a floor
  let ovPairs = 0, ovArea = 0;
  for (let a = 0; a < sp.length; a++) for (let b = a + 1; b < sp.length; b++) { if (sp[a].floorId !== sp[b].floorId) continue; const I = G.mpArea(G.mpIntersect(polyS.get(sp[a].id)!, polyS.get(sp[b].id)!)); if (I > 0.1) { ovPairs++; ovArea += I; } }
  T['geo.overlapPairs'] = ovPairs; T['geo.overlapArea'] = ovArea;
  // ---- geometry on one-to-one rooms
  let iouSum = 0, refA = 0, absErr = 0;
  ref.rooms.forEach((r: any, i: number) => { refA += r.area; const s = hit[i]; absErr += s ? Math.abs(s.floorArea - r.area) : r.area; if (!one[i]) return; const S = one[i];
    inc('geo.n'); const I = G.mpArea(G.mpIntersect(polyR[i], polyS.get(S.id)!)), iou = I / (r.area + S.floorArea - I); iouSum += iou; if (iou >= 0.9) inc('geo.iou90');
    if (within(S.floorArea, r.area, 0, 0.05)) inc('geo.area5'); else F('room area', r, areaCause(i, 'area'), `${S.floorArea.toFixed(1)} vs ${r.area.toFixed(1)} m2`);
    if (within(S.perimeter, r.perimeter, 0, 0.05)) inc('geo.perim5'); else F('room perimeter', r, causeOf(i, 'perimeter'), `${S.perimeter.toFixed(1)} vs ${r.perimeter.toFixed(1)} m`);
    // volume under the stated heights: air volume vs reference area x the room's clear height
    if (within(S.airVolume, r.area * S.clearHeight, 0, 0.05)) inc('geo.vol5');
    if (r.height != null) { inc('geo.hRef'); if (within(S.clearHeight, r.height, 0.1, 0)) inc('geo.h10'); }
  });
  T['geo.iouMean'] = T['geo.n'] ? iouSum / T['geo.n'] : 0; T['geo.absAreaErrPct'] = (100 * absErr) / refA;
  // ---- walls
  const extLen = (S: any) => { const walls = S.surfaces.filter((f: any) => f.k === 'wall' && f.len != null); if (!walls.length) return { ext: 0, int: 0 }; const low = Math.min(...walls.map((f: any) => f.z0 ?? 0));
    let ext = 0, int = 0; for (const f of walls) if (Math.abs((f.z0 ?? 0) - low) < 1e-3) { if (f.b === 'exterior' || f.b === 'ground') ext += f.len; else int += f.len; } return { ext, int }; };
  ref.rooms.forEach((r: any, i: number) => { const S = one[i]; if (!S || r.ext == null) return; const m = extLen(S);
    inc('wall.n'); const okI = within(m.ext, r.ext, 0.5, 0.1), okG = within(m.ext, r.extGeo, 0.5, 0.1); if (okG) inc('wall.extGeo');
    if (okI) inc('wall.ext'); else { inc(m.ext > r.ext ? 'wall.extMore' : 'wall.extLess'); F('external walls', r, okG ? 'reference incompatibility' : causeOf(i, 'ext'), `${m.ext.toFixed(1)} vs IFC ${r.ext.toFixed(1)} / outline ${r.extGeo.toFixed(1)} m${okG ? ' (agrees with the outline: IFC boundary flag differs)' : ''}`); }
    if (okI || okG) inc('wall.extEither');
    if (within(m.int, r.int, 0.5, 0.1)) inc('wall.int'); else F('internal partitions', r, causeOf(i, 'int'), `${m.int.toFixed(1)} vs ${r.int.toFixed(1)} m`);
    inc('wall.extModel', m.ext); inc('wall.extRef', r.ext); });
  // ---- horizontal adjacency between one-to-one rooms
  const pairKey = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a);
  const refH = new Set<string>(ref.hAdj.filter(([a, b]: number[]) => one[a] && one[b]).map(([a, b]: number[]) => pairKey(a, b)));
  const modH = new Set<string>(); for (const [id, i] of refOf) for (const f of byId.get(id).surfaces) if (f.k === 'wall' && f.adj && refOf.has(f.adj)) { const j = refOf.get(f.adj)!; if (j !== i) modH.add(pairKey(i, j)); }
  let tp = 0; for (const k of modH) if (refH.has(k)) tp++;
  T['hadj.ref'] = refH.size; T['hadj.model'] = modH.size; T['hadj.tp'] = tp;
  for (const k of refH) if (!modH.has(k)) { const [a, b] = k.split(':').map(Number); F('horizontal adjacency', ref.rooms[a], ref.rooms[a].pre || ref.rooms[b].pre ? 'missing architectural information' : 'genuine engineering error', `not adjacent to ${ref.rooms[b].number} ${ref.rooms[b].name}`); }
  for (const k of modH) if (!refH.has(k)) { const [a, b] = k.split(':').map(Number); F('horizontal adjacency', ref.rooms[a], 'genuine engineering error', `false adjacency to ${ref.rooms[b].number} ${ref.rooms[b].name}`); }
  // ---- vertical adjacency and exposure
  let vRef = 0, vMod = 0, vTp = 0;
  ref.vert.forEach((v: any, i: number) => { const S = one[i]; if (!S) return; const r = ref.rooms[i];
    if (v.abovePlanned) { const rp = new Set<number>(v.abovePairs.filter((p: number[]) => p[1] >= 1 && one[p[0]]).map((p: number[]) => p[0]));
      const shared = new Map<number, number>(); for (const f of S.surfaces) if ((f.k === 'ceiling' || f.k === 'roof') && f.adj && refOf.has(f.adj)) { const j = refOf.get(f.adj)!; shared.set(j, (shared.get(j) || 0) + f.g); }
      const mpairs = new Set<number>([...shared].filter(([, a]) => a >= 1).map(([j]) => j));   // the same 1 m2 threshold as the reference
      vRef += rp.size; vMod += mpairs.size; for (const j of mpairs) if (rp.has(j)) vTp++; }
    const roof = S.surfaces.filter((f: any) => (f.k === 'roof' || f.k === 'ceiling') && (f.b === 'exterior')).reduce((q: number, f: any) => q + f.g, 0);
    const flo = S.surfaces.filter((f: any) => f.k === 'floor' && (f.b === 'ground' || f.b === 'exterior')).reduce((q: number, f: any) => q + f.g, 0);
    const partialR = v.roofExposed > 1 && v.roofExposed < r.area - 1, partialF = v.floorExposed > 1 && v.floorExposed < r.area - 1;
    const hasAbove = ref.floors.findIndex((f: any) => f.key === r.floorKey) < ref.floors.length - 1;
    // the storey above has spaces but no plan: the model cannot see them (reference beyond the supplied drawings)
    const roofSeen = v.abovePlanned || v.aboveCovered < 1;
    inc('vexp.n');
    if (within(roof, v.roofExposed, Math.max(1, 0.1 * r.area), 0)) inc('vexp.roof');
    else F('roof exposure', r, !roofSeen ? 'missing architectural information' : r.pre ? causeOf(i, '') : Math.abs(S.floorArea - r.area) > Math.max(1, 0.1 * r.area) ? (/^missing/.test(areaCause(i, 'area')) ? 'propagated: ' + areaCause(i, 'area') : 'propagated: genuine engineering error (room boundary: area off by more than 10 %)') : (() => { const up = v.abovePairs.filter((p: number[]) => p[1] >= 1).map((p: number[]) => p[0]); const lost = up.filter((j: number) => !one[j]); return lost.length ? 'propagated: ' + (ref.rooms[lost[0]].pre ? causeOf(lost[0], '') : 'genuine engineering error') + ' (space above not modelled)' : 'genuine engineering error'; })(), `${roof.toFixed(1)} vs ${v.roofExposed.toFixed(1)} m2${partialR ? ' (partial)' : ''}`);
    if (within(flo, v.floorExposed, Math.max(1, 0.1 * r.area), 0)) inc('vexp.floor'); else F('floor exposure', r, !(v.belowPlanned || v.belowCovered < 1) ? 'missing architectural information' : r.pre ? causeOf(i, '') : Math.abs(S.floorArea - r.area) > Math.max(1, 0.1 * r.area) ? (/^missing/.test(areaCause(i, 'area')) ? 'propagated: ' + areaCause(i, 'area') : 'propagated: genuine engineering error (room boundary: area off by more than 10 %)') : (() => { const dn = v.belowPairs.filter((p: number[]) => p[1] >= 1).map((p: number[]) => p[0]); const lost = dn.filter((j: number) => !one[j]); return lost.length ? 'propagated: ' + (ref.rooms[lost[0]].pre ? causeOf(lost[0], '') : 'genuine engineering error') + ' (space below not modelled)' : 'genuine engineering error'; })(), `${flo.toFixed(1)} vs ${v.floorExposed.toFixed(1)} m2${partialF ? ' (partial)' : ''}`);
    if (partialR) { inc('vexp.partialRoofN'); if (within(roof, v.roofExposed, Math.max(1, 0.1 * r.area), 0)) inc('vexp.partialRoof'); }
    if (partialF) { inc('vexp.partialFloorN'); if (within(flo, v.floorExposed, Math.max(1, 0.1 * r.area), 0)) inc('vexp.partialFloor'); }
    if (!roofSeen) inc('vexp.roofUnseen'); void hasAbove; });
  T['vadj.ref'] = vRef; T['vadj.model'] = vMod; T['vadj.tp'] = vTp;
  // ---- openings (drawing openings vs IFC)
  const got = (d.openings as any[]).map((o, k) => ({ ...o, k })); const used = new Set<number>();
  // openings stacked in elevation at one plan position (a high window over a low one): one plan opening in any drawing.
  // The widest of each cluster within 0.3 m is the plan opening; the others are a reference convention, not misses.
  ref.openings.forEach((o: any, i: number) => { o.stacked = ref.openings.some((q: any, j: number) => j !== i && q.floorKey === o.floorKey && Math.hypot(q.at[0] - o.at[0], q.at[1] - o.at[1]) < 0.3 && (q.width > o.width || (q.width === o.width && j < i))); });
  T['op.stacked'] = ref.openings.filter((o: any) => o.stacked).length;
  // a visible door not found where no room is modelled on either side (no model space within 0.6 m): its walls were not
  // recognised and a door is found only as a gap in a wall, so the miss takes the cause of the reference rooms there that
  // were not detected. Not for windows: glazing lines alone make a window (added 2026-12-31)
  const sd = (p: number[], a: number[], b: number[]) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  const ringNear = (p: number[], rings: number[][][], tol: number) => rings.some((g) => g.some((q, k) => sd(p, q, g[(k + 1) % g.length]) < tol));
  const missCause = (o: any, file: string | undefined) => { if (sp.some((x) => x.floorId === file && ringNear(o.at, x.rings, 0.6))) return 'genuine engineering error';
    const around = ref.rooms.map((r: any, i: number) => i).filter((i: number) => ref.rooms[i].file === file && !hit[i] && ringNear(o.at, [ref.rooms[i].ring, ...ref.rooms[i].holes], 0.6));
    if (!around.length) return 'genuine engineering error';
    return around.some((i: number) => /^genuine/.test(causeOf(i, ''))) ? 'propagated: genuine engineering error (no room modelled on either side)' : 'propagated: missing architectural information (no room modelled on either side)'; };
  for (const o of [...ref.openings].sort((x: any, y: any) => Number(!!x.stacked) - Number(!!y.stacked))) { const file = fileOf.get(o.floorKey); const vis = o.visible !== false && !o.stacked; inc(o.type === 'window' ? 'op.refWin' : 'op.refDoor'); if (vis) inc(o.type === 'window' ? 'op.visWin' : 'op.visDoor');
    if (o.kind === 'curtain wall') { inc('op.refCW'); const inside = got.filter((g) => !used.has(g.k) && g.type === 'window' && (!g.file || g.file === file || g.floorKey === file) && Math.hypot(g.at[0] - o.at[0], g.at[1] - o.at[1]) <= o.width / 2 + 0.1);
      const cov = inside.reduce((t, g) => t + Math.min(g.width, o.width), 0);
      if (cov < 0.5 * o.width) { F('windows', null, o.stacked ? 'reference incompatibility (stacked in elevation at one plan position)' : o.exterior === false && o.type === 'window' ? 'reference incompatibility (interior glazing: a glazed partition in the model)' : o.visible === false ? 'missing architectural information (not in the drawing: outside the cut)' : 'genuine engineering error', `curtain wall ${o.width.toFixed(2)} m not found (${cov.toFixed(2)} m covered)`); continue; }
      for (const g of inside) used.add(g.k); inc('op.foundWin'); inc('op.foundCW'); if (vis) inc('op.foundVisWin'); inc('op.type'); if (Math.abs(cov - o.width) <= 0.1) { inc('op.w5'); inc('op.w10'); } continue; }
    let best = 0.6, k = -1; got.forEach((g) => { if (used.has(g.k) || (g.file && g.file !== file && g.floorKey !== file)) return; const dd = Math.hypot(g.at[0] - o.at[0], g.at[1] - o.at[1]); if (dd < best) { best = dd; k = g.k; } });
    if (k < 0) { F(o.type === 'window' ? 'windows' : 'doors', null, o.stacked ? 'reference incompatibility (stacked in elevation at one plan position)' : o.exterior === false && o.type === 'window' ? 'reference incompatibility (interior glazing: a glazed partition in the model)' : vis && o.type === 'window' && got.some((g) => g.type === 'window' && g.width >= 1.5 * o.width && Math.hypot(g.at[0] - o.at[0], g.at[1] - o.at[1]) <= (g.width - o.width) / 2 + 0.1) ? 'reference incompatibility (abutting windows read as one opening, same glazed area)' : vis ? (o.type === 'door' ? missCause(o, file) : 'genuine engineering error') : 'missing architectural information (not in the drawing: outside the cut)', `${o.type} ${o.width.toFixed(2)} m not found`); continue; }
    used.add(k); inc(o.type === 'window' ? 'op.foundWin' : 'op.foundDoor'); if (vis) inc(o.type === 'window' ? 'op.foundVisWin' : 'op.foundVisDoor'); const g = got[k];
    if (g.type === o.type) inc('op.type'); else F('opening type', null, 'genuine engineering error', `${o.type} read as ${g.type}`);
    if (Math.abs(g.width - o.width) <= 0.05) inc('op.w5'); if (Math.abs(g.width - o.width) <= 0.1) inc('op.w10'); }
  T['op.model'] = got.length; T['op.extra'] = got.length - used.size;
  // glazing area: IFC windows (width x height) vs windows placed on the model's walls
  T['glz.ref'] = ref.openings.filter((o: any) => o.type === 'window').reduce((q: number, o: any) => q + o.width * o.height, 0);
  T['glz.refVis'] = ref.openings.filter((o: any) => o.type === 'window' && o.visible !== false).reduce((q: number, o: any) => q + o.width * o.height, 0);
  T['glz.refVisExt'] = ref.openings.filter((o: any) => o.type === 'window' && o.visible !== false && !o.stacked && o.exterior !== false).reduce((q: number, o: any) => q + o.width * o.height, 0);
  T['glz.modelExt'] = sp.reduce((q, s) => q + s.surfaces.filter((f: any) => f.b === 'exterior').reduce((a: number, f: any) => a + f.op.filter((o: any) => o.t === 'window').reduce((b: number, o: any) => b + o.a, 0), 0), 0);
  T['glz.model'] = sp.reduce((q, s) => q + s.surfaces.reduce((a: number, f: any) => a + f.op.filter((o: any) => o.t === 'window').reduce((b: number, o: any) => b + o.a, 0), 0), 0) / 1;
  // glazing on the rooms both sides found: IFC windows on the boundary (within 0.5 m) of a matched reference room, against the
  // windows the model placed on those rooms. The same IFC widths at the model's default window height separate the height
  // convention (a plan carries no sill or head) from association and width errors.
  { const sd = (p: number[], a: number[], b: number[]) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    const mh = sp.flatMap((x) => x.surfaces.flatMap((f: any) => f.op.filter((o: any) => o.t === 'window' && o.h).map((o: any) => o.h)))[0] ?? 1.5;
    let refM = 0, refMh = 0; const hostS = new Set<any>();
    for (const o of ref.openings as any[]) { if (o.type !== 'window' || o.visible === false || o.stacked || o.exterior === false) continue;
      const host = ref.rooms.map((r: any, i: number) => ({ i, d: r.floorKey !== o.floorKey ? 1e9 : Math.min(...[r.ring, ...r.holes].flatMap((g: any) => g.map((p: any, k: number) => sd(o.at, p, g[(k + 1) % g.length])))) })).filter((h: any) => h.d < 0.5);
      const m = host.filter((h: any) => one[h.i]); if (!m.length) continue; refM += o.width * o.height; refMh += o.width * mh; for (const h of m) hostS.add(one[h.i]); }
    T['glz.refMatched'] = refM; T['glz.refMatchedModelH'] = refMh;
    T['glz.modelMatched'] = [...hostS].reduce((q, x: any) => q + x.surfaces.filter((f: any) => f.b === 'exterior').reduce((a: number, f: any) => a + f.op.filter((o: any) => o.t === 'window').reduce((b: number, o: any) => b + o.a, 0), 0), 0); }
  // placed windows are counted once per wall side: windows in walls between two model spaces would count twice (rare)
  // ---- identification
  ref.rooms.forEach((r: any, i: number) => { const S = one[i]; if (!S) return; inc('id.n');
    if (norm(S.number) === norm(r.number)) inc('id.number'); else F('room number', r, 'genuine engineering error', `"${S.number}"`);
    if (norm(S.name) === norm(r.name)) inc('id.name'); else F('room name', r, 'genuine engineering error', `"${S.name}"`);
    const ok = cat[(r.name || '').trim().toUpperCase()]; if (!ok) return; inc('cls.n'); const acc = ok.split('|');
    const settled = !S.review; if (S.st?.category === 'ai-inferred') inc('cls.ai');
    if (acc.includes(S.category)) inc('cls.right'); else { inc('cls.wrong'); if (settled) inc('cls.wrongSettled'); if (S.st?.category === 'ai-inferred') inc('cls.wrongAi');
      F('classification', r, S.st?.category === 'ai-inferred' ? 'unsupported interpretation (AI category)' : norm(S.name) === norm(r.name) ? 'genuine engineering error (classifier)' : 'propagated: name read wrong', `${S.category} (ref ${ok})${settled ? ', no review prompt' : ''}`); }
    const condOk = acc.map((c) => categoryById(c).conditioning);
    if (condOk.includes(S.conditioning)) inc('cond.right'); else { inc('cond.wrong'); F('conditioning', r, acc.includes(S.category) ? (S.st?.conditioning === 'ai-inferred' ? 'unsupported interpretation (AI conditioning)' : 'genuine engineering error (conditioning rule)') : 'propagated: category wrong', `${S.conditioning} (ref ${[...new Set(condOk)].join('|')})`); } });
  // ---- warnings: silent errors, unnecessary warnings
  ref.rooms.forEach((r: any, i: number) => { const s = hit[i]; if (!s) return; const bad = !one[i] || !within(s.floorArea, r.area, 0, 0.05), fl = s.flagged.length > 0;
    { const n = Math.max(s.info?.['check:adjacency-reciprocity'] || 0, s.info?.['thermal:thermal-reciprocity'] || 0); inc((bad ? 'res.wrong.' : 'res.ok.') + (n >= 4 ? '4+' : String(n))); if (!fl && n >= 2) inc(bad ? 'res.silent2.wrong' : 'res.silent2.ok'); }
    if (bad) { inc('warn.wrong'); if (fl) inc('warn.wrongFlagged'); else { inc('warn.silent'); F('silent errors', r, one[i] ? areaCause(i, '') : causeOf(i, ''), !one[i] ? 'merged, no warning' : 'area off, no warning'); } }
    else { inc('warn.ok'); if (fl) { inc('warn.okFlagged'); F('unnecessary warnings', r, 'warning on a correct room', s.flagged.join(', ')); } } });
  const falseSp = sp.filter((s) => s.floorArea >= 1 && !ref.rooms.some((r: any) => r.file === s.floorId && inside(r.at, s.rings)));
  T['warn.falseRooms'] = falseSp.length; T['warn.falseFlagged'] = falseSp.filter((s) => s.flagged.length).length;
  T['warn.findings'] = d.findings.filter((x: any) => x.severity !== 'info' && !x.resolved).length; T['warn.checks'] = d.checks ? d.checks.filter((x: any) => x.severity !== 'info').length : NaN; T['warn.thermal'] = d.thermal ? d.thermal.filter((x: any) => x.severity !== 'info').length : NaN;
  T['warn.flaggedSpaces'] = sp.filter((s) => s.flagged.length).length;
  // ---- engineer intervention: corrections actually needed vs prompts shown
  T['eng.geomFixes'] = (T['det.missing'] || 0) + (T['det.merged'] ? new Set(hit.filter((s: any, i: number) => s && !one[i]).map((s: any) => s.id)).size : 0) + falseSp.length + ref.rooms.filter((r: any, i: number) => one[i] && !within(one[i].floorArea, r.area, 0, 0.05)).length;
  T['eng.idFixes'] = (T['cls.wrong'] || 0) + (T['cond.wrong'] || 0);
  T['eng.prompts'] = T['warn.findings'] + (Number.isFinite(T['warn.checks']) ? T['warn.checks'] : 0);
  T['ai.answered'] = d.ai?.answered || 0; T['ai.overrides'] = d.ai?.overrides || 0;
  const byCause: Record<string, Record<string, number>> = {}; for (const f of fail) ((byCause[f.metric] ||= {})[f.cause] = (byCause[f.metric][f.cause] || 0) + 1);
  results[label] = { file, T, byCause, fail };
}
fs.writeFileSync(outFile, JSON.stringify({ ref: refFile, results }, null, 1));
const pc = (a = 0, n = 0) => (n ? ((100 * a) / n).toFixed(1) : '-') + '%';
for (const [label, { T }] of Object.entries(results) as any) {
  console.log(`${ref.prefix} ${label}: found ${pc(T['det.found'], T['ref.spaces'])} | merged ${T['det.merged'] || 0} | missing ${T['det.missing'] || 0} | fragments ${T['det.fragments'] || 0} | false ${T['det.false'] || 0} | 1:1 ${T['geo.n'] || 0} area5 ${pc(T['geo.area5'], T['ref.spaces'])} (${T['geo.area5'] || 0}/${T['ref.spaces']}) IoU ${(T['geo.iouMean'] || 0).toFixed(3)} absErr ${(T['geo.absAreaErrPct'] || 0).toFixed(1)}% | ext IFC ${pc(T['wall.ext'], T['wall.n'])} outline ${pc(T['wall.extGeo'], T['wall.n'])} int ${pc(T['wall.int'], T['wall.n'])} | hadj P ${pc(T['hadj.tp'], T['hadj.model'])} R ${pc(T['hadj.tp'], T['hadj.ref'])} | vadj P ${pc(T['vadj.tp'], T['vadj.model'])} R ${pc(T['vadj.tp'], T['vadj.ref'])} | roof ${pc(T['vexp.roof'], T['vexp.n'])} floor ${pc(T['vexp.floor'], T['vexp.n'])} | win ${pc(T['op.foundWin'], T['op.refWin'])} door ${pc(T['op.foundDoor'], T['op.refDoor'])} glz ${(T['glz.model'] || 0).toFixed(1)}/${(T['glz.ref'] || 0).toFixed(1)} | num ${pc(T['id.number'], T['id.n'])} name ${pc(T['id.name'], T['id.n'])} cat ${pc(T['cls.right'], T['cls.n'])} cond ${pc(T['cond.right'], T['cls.n'])} | silent ${T['warn.silent'] || 0}/${T['warn.wrong'] || 0} okFlagged ${T['warn.okFlagged'] || 0}/${T['warn.ok'] || 0}`);
}
