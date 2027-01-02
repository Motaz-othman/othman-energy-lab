// Room detection for architectural plans drawn without room boundaries: the orchestrator of the interpretation stages.
// Input: every line, arc, polyline, text and block of one plan, already in metres. No coordinate is invented: rooms are
// regions enclosed by drawn walls and boundaries; every decision that could be wrong is reported against the room.
//
// Stages (each independently callable):
//  B  raw entities (interpret/raw.ts: layer and block summary, rendered sheet for the AI when allowed)
//  C  drafting conventions (interpret/conventions.ts): layer roles from names, geometry and the AI's reading; wall
//     thickness modes; label and room-separation layers. Runs first and drives every detection stage below.
//  -  labels (arch/labelread.ts): room names, numbers and size tags on the label layers the conventions name
//  D  vector interpretation (arch/vector.ts): wall bodies, columns, openings and their type, door leaves, glazed fronts
//  v1 (production): rooms are the holes of the union of the solids and closed openings (classic(), below)
//  v2: G evidence model (interpret/fuse.ts) of every wall-like candidate (incl. the line work v1 ignores,
//      interpret/candidates.ts), opening, label, stated area, the AI's reading of the sheet and schedules;
//      H boundary candidates with evidence costs (interpret/boundaries.ts); I topology solver (topo/solve.ts) choosing
//      walls, partitions, openings and implied divisions together; J room polygons (interpret/rooms.ts).
//      The evidence model is kept with the floor so overrides re-solve it (interpret/resolve.ts).
import { applySpaceRules, sanitaryPoints } from './spacerules';
import { crossMarks } from './fillspace';
import type { P2, ArchFloor, ArchBody, ArchRoom, RawImport, RawOpening, RawRoom, RoomLabel } from '../types';
import * as G from '../geom';
import { followLeaders, movedPositions, settleMoves } from './leaders';
import { partitionByCuts } from './partition';
import { solveRooms, type Separator, type Label as TLabel } from '../topo/solve';
import { draftingProfile } from '../topo/profile';
import { type Prims, type PText, bbox, segDist, sizeArea, layerRoleByName } from './prims';
import { readLabels, type LabelReader } from './labelread';
import { interpretVector, type VectorResult } from './vector';
import { nameRoom, roomFindings } from './naming';
import { identifyConventions, layerPairShare } from '../interpret/conventions';
import { lineCandidates } from '../interpret/candidates';
import { fuseEvidence } from '../interpret/fuse';
import { boundaryProblem } from '../interpret/boundaries';
import { assembleRooms, solutionHoles } from '../interpret/rooms';
import type { Conventions, FloorAi, Override, ScheduleEntry } from '../interpret/types';
import { isRoomNo } from '../classify';
import { geomOn } from './geomflags';
import { sheetKind } from './sheet';
import { interpretPrep, type InterpretPrep } from '../interpret/raw';

export type { PSeg, PPoly, PArc, PText, PIns, Prims } from './prims';
export { layerRoleByName, joinCollinear, parseLength, sizeArea } from './prims';
export { nameRoom, roomFindings } from './naming';

// engine: 'v1' classic rooms; 'v2' the evidence pipeline; 'v2-parity' runs the topology solver with v1's decisions as
// fixed costs (it must give v1's rooms: a regression guard for the solver)
// ai: the AI's reading of the conventions and of the rendered sheet (v2); schedule: room areas stated in schedules
// (v2); overrides: decisions about candidates by the engineer or an approved AI investigation (v2)
export interface DetectOpts { pref: [number, number]; arcTol: number; units: string; engine?: 'v1' | 'v2' | 'v2-parity'; debug?: (what: string, data: unknown) => void; ai?: FloorAi; schedule?: ScheduleEntry[]; overrides?: Override[]; prep?: boolean; tryWalls?: string[] }
export interface DetectResult { rooms: RawRoom[]; openings: RawOpening[]; arch: ArchFloor; findings: RawImport['findings']; maxWall: number; prep?: InterpretPrep }

export function detectRooms(P: Prims, file: string, floorKey: string, o: DetectOpts): DetectResult {
  const findings: RawImport['findings'] = [];
  const src = (entity: string, note?: string) => ({ file, entity, note });
  // C conventions (with the AI's reading when given)
  const conv = identifyConventions(P, o.pref, o.engine === 'v2' ? o.ai?.conventions : undefined, o.tryWalls);
  if (conv.ai?.applied.length) findings.push({ severity: 'info', code: 'ai-conventions', message: `Drafting conventions read with AI (checked against the geometry): ${conv.ai.applied.slice(0, 6).join('; ')}${conv.ai.applied.length > 6 ? '; …' : ''}.`, source: src('-'), resolved: 'auto' });
  if (conv.ai?.rejected.length) findings.push({ severity: 'info', code: 'ai-conventions-refused', message: `AI statements about the conventions not taken (the geometry disagrees): ${conv.ai.rejected.slice(0, 4).join('; ')}${conv.ai.rejected.length > 4 ? '; …' : ''}.`, source: src('-'), resolved: 'auto' });
  const layers = conv.layers;
  o.debug?.('conventions', conv); o.debug?.('prims', P);
  const wallLayers = layers.filter((l) => l.role === 'wall');
  if (!wallLayers.length) {
    // bounded second reading (v2): walls drawn on a layer named for furniture or fixtures. The layer with the strongest
    // wall pattern (then the longest closed-outline layer) is read as walls, at most two layers, one reading each; a reading is kept only when it encloses the drawing's room labels in rooms of
    // their own (furniture outlines do not), otherwise the first result stands with a diagnostic naming what was tried
    if (o.engine === 'v2' && !o.tryWalls && geomOn('furnWalls')) {
      const outl = (n: string) => P.polys.filter((p) => p.layer === n && p.closed && p.pts.length >= 3).length;
      const cand = layers.filter((l) => l.role === 'furniture' && l.length >= 20 && P.segs.filter((s) => s.layer === l.name).length <= 20000)
        .map((l) => ({ l, share: layerPairShare(P, l.name, l.length, o.pref), outlines: outl(l.name) })).filter((x) => x.share >= 0.6 || x.outlines > 0)
        .sort((x, y) => (y.share >= 0.6 ? 1 : 0) - (x.share >= 0.6 ? 1 : 0) || y.share * y.l.length - x.share * x.l.length || y.l.length - x.l.length || x.l.name.localeCompare(y.l.name)).slice(0, 2);
      const tags = cand.length ? readLabels(P, conv).roomTags().length : 0, tried: string[] = [];
      for (const c of cand) {
        const alt = detectRooms(P, file, floorKey, { ...o, tryWalls: [c.l.name] });
        const named = alt.rooms.filter((r) => (r.labels || []).some((x) => x.kind !== 'size')).length;
        if (named >= 2 && named >= 0.5 * tags) {
          alt.findings.unshift({ severity: 'warning', code: 'walls-misnamed-layer', message: `${file}: no wall layer was found; layer ${c.l.name} (named as furniture) was read as walls in a second reading (${c.share >= 0.6 ? Math.round(c.share * 100) + ' % of its lines are parallel wall pairs' : 'drawn as closed outlines'}) and it encloses ${named} labelled rooms. Check the walls; genuine furniture on that layer would be read as walls too.`, source: src('-') });
          return alt;
        }
        tried.push(`${c.l.name} (${named} of ${tags} room labels enclosed)`);
      }
      if (tried.length) findings.push({ severity: 'info', code: 'walls-retry-refused', message: `${file}: layers named as furniture were tried as walls and not used: ${tried.join('; ')}.`, source: src('-') });
    }
    findings.push({ severity: 'error', code: 'no-walls', message: `${file}: no wall layer found (by name, by parallel wall lines${conv.ai ? ' or by the AI reading' : ''}). Rooms cannot be detected.`, source: src('-') });
    const none: DetectResult = { rooms: [], openings: [], findings, maxWall: 0, arch: { floorKey, file, units: o.units, layers, thicknesses: [], bodies: [], openings: [], rooms: [], outside: [] } };
    // the AI may still read the conventions (its reading can identify the wall layer when names and geometry do not)
    if (o.engine === 'v2' && o.prep) { const lab = readLabels(P, conv); none.prep = interpretPrep(P, conv, file, floorKey, [...lab.roomTags(), ...lab.labelText.filter((t) => lab.isName(t)).map((t) => ({ text: t.text, at: t.at }))]); }
    return none;
  }
  const byGeo = wallLayers.filter((l) => l.basis === 'geometry' || l.basis === 'ai');
  const misnamed = byGeo.filter((l) => l.basis === 'geometry' && layerRoleByName(l.name) !== 'other'), plain = byGeo.filter((l) => !misnamed.includes(l));
  if (plain.length) findings.push({ severity: 'warning', code: 'walls-by-geometry', message: `Walls were taken from layer ${plain.map((l) => l.name).join(', ')} by their parallel-line pattern${plain.some((l) => l.basis === 'ai') ? ' and the AI reading' : ''} (no layer is named as walls).`, source: src('-') });
  // a layer named for something else (annotation, furniture) holding the walls: the drawing's layer names mislead
  if (misnamed.length) findings.push({ severity: 'warning', code: 'walls-misnamed-layer', message: `Layer ${misnamed.map((l) => `${l.name} (named as ${layerRoleByName(l.name)})`).join(', ')} holds the walls: no layer is named as walls and its lines are mostly parallel wall pairs. Check that the walls and rooms are right; the drawing's layer names do not describe its content.`, source: src('-') });
  const lab = readLabels(P, conv);                       // labels
  // a section sheet (room labels in one horizontal band per storey) is used for its level marks only: it is recognised
  // here from its labels, before the boundary search, which on section hatching is slow and finds no floor plan
  if (o.engine === 'v2' && geomOn('earlySection')) {
    const tags = lab.roomTags();
    if (sheetKind(tags).kind === 'section') {
      const none: DetectResult = { rooms: [], openings: [], findings, maxWall: 0, arch: { floorKey, file, units: o.units, layers, thicknesses: conv.modes, bodies: [], openings: [], rooms: [], outside: [], tags } as ArchFloor };
      if (o.prep) none.prep = interpretPrep(P, conv, file, floorKey, [...tags, ...lab.labelText.filter((t) => lab.isName(t)).map((t) => ({ text: t.text, at: t.at }))]);
      return none;
    }
  }
  const vec = interpretVector(P, conv, lab, o);          // D
  // glazing that is in no opening (windows drawn over a continuous wall)
  const covered = (s: { a: P2; b: P2 }) => vec.openings.some((op) => segDist([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], op.a, op.b) < Math.max(0.3, op.thickness));
  const stray = vec.glazSegs.filter((s) => G.dist(s.a, s.b) > 0.3 && !covered(s));
  const glazingNote = stray.length ? { severity: 'warning' as const, code: 'glazing-unplaced', message: `${stray.length} glazing line${stray.length > 1 ? 's are' : ' is'} not in a wall opening; those windows are not in the model.`, source: src(stray.slice(0, 5).map((s) => s.ref).join(',')) } : null;
  if (o.engine === 'v2') { const r = evidencePipeline(P, file, floorKey, o, conv, lab, vec, findings, glazingNote);
    // B: what the AI may read about this drawing (conventions summary, label positions for the sheet, tables), on request
    if (o.prep) r.prep = interpretPrep(P, conv, file, floorKey, [...lab.roomTags(), ...lab.labelText.filter((t) => lab.isName(t)).map((t) => ({ text: t.text, at: t.at }))]);
    return r; }
  return classic(P, file, floorKey, o, conv, lab, vec, findings, glazingNote);
}

// ---------- v2: evidence model, boundary candidates, topology solver, room polygons ----------
function evidencePipeline(P: Prims, file: string, floorKey: string, o: DetectOpts, conv: Conventions, lab: LabelReader, vec: VectorResult, findings: RawImport['findings'], glazingNote: RawImport['findings'][number] | null): DetectResult {
  const src = (entity: string, note?: string) => ({ file, entity, note });
  const lines = lineCandidates(P, conv, vec.bodies);
  const ev = fuseEvidence({ file, floorKey, P, conv, vec, lab, lines, visual: o.ai?.visual, crops: o.ai?.crops, schedule: o.schedule });
  if (ev.visualEffect) { const e = ev.visualEffect;
    findings.push({ severity: 'info', code: 'ai-visual', message: `AI sheet reading${ev.crops?.length ? ` (with ${ev.crops.length} close-up region${ev.crops.length > 1 ? 's' : ''})` : ''}: ${e.supported.length} drawn walls confirmed, ${e.added.length} boundary candidates added from drawn lines vector detection had missed, ${e.challenged.length} drawn candidates challenged, ${e.rejected.length} walls seen but not drawn (kept for review, not used).`, source: src('(ai-visual)') }); }
  let prob = boundaryProblem(ev, o.overrides);
  let sol = solveRooms(prob.solids, prob.seps, prob.labels, prob.opts);
  // labels written outside their room with a leader line are read where the leader ends; the floor is solved again with
  // them in place (an identity the solver did not see would leave its room unnamed in the decision)
  let holes = solutionHoles(sol);
  const hb = holes.holeList.map((h) => bbox(h.ring));
  const inB = (q: P2, b: number[]) => q[0] >= b[0] - 1e-9 && q[0] <= b[2] + 1e-9 && q[1] >= b[1] - 1e-9 && q[1] <= b[3] + 1e-9;
  const roomish = (p: P2) => holes.holeList.some((h, hi) => h.area >= 1.5 && inB(p, hb[hi]) && G.pointInRing(p, h.ring) && !holes.islandsOf[hi].some((pi) => G.pointInRing(p, holes.polys[pi][0])));
  const labelLayers = new Set(conv.labelLayers), roleOf = new Map(conv.layers.map((l) => [l.name, l.role] as const));
  const moves = settleMoves(followLeaders(lab.roomTags(), lab.labelText, P.segs, { annotation: (l) => roleOf.get(l) === 'annotation' || labelLayers.has(l) }), roomish);
  if (moves.length) {
    const movedAt = movedPositions(moves, lab.labelText);
    ev.leaderMoved = [...movedAt.keys()];
    ev.labelTexts = ev.labelTexts.map((t) => (movedAt.has(t.ref) ? { ...t, at: movedAt.get(t.ref)! } : t));
    ev.tags = ev.tags.map((t) => (movedAt.has(t.ref) ? { ...t, at: movedAt.get(t.ref)! } : t));
    ev.labels = ev.labels.map((l) => (movedAt.has(l.id) ? { ...l, at: movedAt.get(l.id)!, box: undefined } : l));
    prob = boundaryProblem(ev, o.overrides);
    sol = solveRooms(prob.solids, prob.seps, prob.labels, prob.opts);
    holes = solutionHoles(sol);
    findings.push({ severity: 'info', code: 'leader-labels', message: `${moves.length} room labels written outside their rooms were read at the end of their leader lines (${moves.slice(0, 6).map((m) => m.tag).join(', ')}${moves.length > 6 ? ', …' : ''}).`, source: src('-'), resolved: 'auto' });
  }
  o.debug?.('topology', { solids: prob.solids, seps: prob.seps, labels: prob.labels, solution: sol, evidence: ev });
  const A = assembleRooms(ev, prob, sol, holes);
  findings.push(...A.findings);
  if (glazingNote) findings.push(glazingNote);
  const arch: ArchFloor = { floorKey, file, units: o.units, layers: conv.layers, thicknesses: conv.modes, bodies: A.bodies, openings: A.archOpenings, rooms: A.archRooms, outside: A.outside, tags: A.tags,
    evidence: ev, solution: { decisions: sol.decisions, alternatives: sol.alternatives, cost: sol.cost } };
  arch.profile = draftingProfile(P, arch);
  arch.fixtures = sanitaryPoints(P); arch.crosses = crossMarks(P.segs);
  const ruled = applySpaceRules(A.rooms, A.openings, arch);
  findings.push(...ruled.findings);
  return { rooms: ruled.rooms, openings: ruled.openings, arch: ruled.arch, findings, maxWall: conv.tMax };
}

// ---------- v1 (and the v2-parity regression guard): rooms from the union of solids and closed openings ----------
function classic(P: Prims, file: string, floorKey: string, o: DetectOpts, conv: Conventions, lab: LabelReader, vec: VectorResult, findings: RawImport['findings'], glazingNote: RawImport['findings'][number] | null): DetectResult {
  const src = (entity: string, note?: string) => ({ file, entity, note });
  const { bodies, openings, closures, closureOf, reopen, external, alcove } = vec;
  const { labelText, isName, fallbackName, nameLayerExists, roomTags, pairTags, isSize, blockDist } = lab;
  const roleOf = new Map(conv.layers.map((l) => [l.name, l.role] as const)), role = (l: string) => roleOf.get(l) || 'other';
  const labelLayers = new Set(conv.labelLayers), layers = conv.layers, modes = conv.modes, tMax = conv.tMax;
  let polys: P2[][][];
  const holeList: { ring: P2[]; area: number; poly: number; virtual?: ArchRoom['virtual'] }[] = [];
  let islandsOf: number[][];
  const placed = new Map<string, P2>();   // v2: labels read inside the space their text covers (insertion point in a wall)
  let topo: { decisions: { sep: string; active: boolean; margin: number }[]; seps: Separator[] } | null = null;
  if (o.engine === 'v2-parity') {
    const parity = true;
    const solids = bodies.filter((b) => b.kind !== 'closure').map((b) => ({ id: b.id, ring: G.cleanRing(b.ring, 1e-5), kind: (b.kind === 'column' ? 'column' : 'wall') as 'wall' | 'column' }));
    const seps: Separator[] = [];
    closures.forEach((q, ci) => { const op = openings[closureOf[ci]], open = reopen.has(ci);
      const kind: Separator['kind'] = op.type === 'door' ? 'door' : op.type === 'window' ? 'window' : op.basis === 'cased opening (jamb marks)' ? 'cased' : 'opening';
      const cost = parity ? (open ? 10 : -10) : kind === 'door' || kind === 'window' ? -2 : kind === 'cased' ? -1 : external.has(op.id) ? -1
        // a gap of doorway width is a doorway even without a symbol; a wider one is evidence of an open-plan link, the
        // more so the wider it is
        // an unnamed recess open across most of its front onto one larger named room (no door of its own) is evidence for
        // an alcove of that room, also through a doorway-wide gap
        : alcove.has(ci) ? 0.5 : op.width <= 1.6 ? -1 : 0.25 + 0.25 * Math.min(op.width, 4);
      seps.push({ id: 'C' + (ci + 1), ring: G.cleanRing(q, 1e-5), kind, cost, why: op.basis }); });
    for (const b of bodies) if (b.kind === 'closure' && !/^C\d/.test(b.id)) seps.push({ id: b.id, ring: G.cleanRing(b.ring, 1e-5), kind: b.layer === '(glazed partition)' ? 'glazed' : b.layer === '(door across)' ? 'leaf' : 'door', cost: parity ? -10 : -2, why: b.layer });
    const ext = (t: PText): P2[] => { const ls = t.text.trim().split(/\r?\n/), h = t.h > 0 ? t.h : 0.25, w = 0.6 * h * Math.max(...ls.map((l) => l.length)), y0 = t.at[1] - (ls.length - 1) * 1.5 * h - 0.2 * h;
      return [[t.at[0] - 0.5 * w, y0], [t.at[0] + w, y0], [t.at[0] + w, t.at[1] + h], [t.at[0] - 0.5 * w, t.at[1] + h]]; };
    // one identity per room: a room number, and a name written near a number (within 1.5 m) is that number's; a name
    // without a number is its own identity, shared only with the same text written within 3 m (one label written twice:
    // two "OPEN TO BELOW" or "CORRIDOR" texts further apart are two spaces)
    const rt = roomTags(), byRef = new Map(P.texts.map((t) => [t.ref, t] as const));
    const tl: TLabel[] = rt.map((t) => { const pt = byRef.get(t.ref); return { id: t.ref, at: t.at, text: '#' + t.text, box: pt ? ext(pt) : undefined, room: true }; });
    const tagRef = new Set(rt.map((t) => t.ref));
    for (const t of labelText) { if (!isName(t) || tagRef.has(t.ref)) continue;
      const first = t.text.trim().split(/\r?\n/)[0].trim();
      let id = isRoomNo(first) ? '#' + first : '', bd = 1.5;
      if (!id) for (const g of rt) { const d = blockDist(t, g.at); if (d < bd) { bd = d; id = '#' + g.text; } }
      if (!id) { const u = t.text.trim().toUpperCase(), twin = tl.find((l) => l.text.startsWith(u + '@') && G.dist(l.at, t.at) <= 3); id = twin ? twin.text : u + '@' + t.ref; }
      tl.push({ id: t.ref, at: t.at, text: id, box: ext(t), room: true }); }
    // implied-boundary cuts stay with the partitioner below (its shape and stated-area evidence chooses better, measured
    // on the dev set); the solver decides the openings
    const sol = solveRooms(solids, seps, tl, { cuts: false });
    o.debug?.('topology', { solids, seps, labels: tl, solution: sol });
    tl.forEach((l, i) => { const p = sol.labelAt[i]; if (p && (p[0] !== l.at[0] || p[1] !== l.at[1])) placed.set(l.id, p); });
    topo = { decisions: sol.decisions, seps: sol.seps };
    // each region polygon is a "hole" (an enclosed area, as in v1); each of its inner rings an island inside it (as the
    // outline of a solid, CCW)
    polys = []; islandsOf = [];
    for (const r of sol.regions) for (const rs of r.rings) {
      // inferred boundaries the solver chose (continuations of wall faces), kept as virtual divisions as in v1
      const virtual = r.cuts.map((c) => ({ id: c.id, a: c.a, b: c.b, origin: 'virtual-division' as const, sourceRefs: r.labels, confidence: Math.max(0.3, Math.min(0.9, 0.5 + 0.2 * c.margin)), inferred: true }));
      holeList.push({ ring: G.cleanRing(rs[0], 1e-4), area: Math.abs(G.signedArea(rs[0])), poly: -1, ...(virtual.length ? { virtual } : {}) });
      islandsOf.push(rs.slice(1).map((h) => { polys.push([h.slice().reverse()]); return polys.length - 1; }));
    }
    // decisions changed by the evidence (v2 only): reported for review with their margins
    if (!parity) { const kindOf = new Map(sol.seps.map((x) => [x.id, x] as const));
      const ch = sol.decisions.filter((d) => { const s = kindOf.get(d.sep)!; return s.kind !== 'virtual' && (s.cost < 0) !== d.active; });
      if (ch.length) findings.push({ severity: 'info', code: 'topology-decisions', message: `${ch.length} openings were decided by the room labels around them (${ch.slice(0, 6).map((d) => d.sep + (d.active ? ' closed' : ' left open')).join(', ')}${ch.length > 6 ? ', …' : ''}).`, source: src('-'), resolved: 'auto' }); }
  } else {
    const union = G.mpUnion(bodies.map((b) => G.mpFromRings([G.cleanRing(b.ring, 1e-5)])));
    polys = G.mpRings(union);
    polys.forEach((rs, pi) => rs.slice(1).forEach((h) => holeList.push({ ring: G.cleanRing(h, 1e-4), area: Math.abs(G.signedArea(h)), poly: pi })));
    islandsOf = holeList.map(() => [] as number[]);
  }
  // bounding boxes only skip points that cannot be inside (same result, without testing every pair on large floors)
  const inBB = (q: P2, b: number[]) => q[0] >= b[0] - 1e-9 && q[0] <= b[2] + 1e-9 && q[1] >= b[1] - 1e-9 && q[1] <= b[3] + 1e-9;
  const holeBB = holeList.map((h) => bbox(h.ring));
  if (!topo) polys.forEach((rs, pi) => {
    const p0 = rs[0][0];
    let best = -1, ba = Infinity;
    holeList.forEach((h, hi) => { if (h.poly !== pi && h.area < ba && inBB(p0, holeBB[hi]) && G.pointInRing(p0, h.ring)) { best = hi; ba = h.area; } });
    if (best >= 0) islandsOf[best].push(pi);
  });
  const rooms: ArchRoom[] = [];
  // labels written outside their room with a leader line are read where the leader ends
  // a point inside an enclosed area big enough to be a room (not a cavity, not inside an island)
  const roomish = (p: P2) => holeList.some((h, hi) => h.area >= 1.5 && inBB(p, holeBB[hi]) && G.pointInRing(p, h.ring) && !islandsOf[hi].some((pi) => G.pointInRing(p, polys[pi][0])));
  const leaderMoves = settleMoves(followLeaders(roomTags(), labelText, P.segs, { annotation: (l) => role(l) === 'annotation' || labelLayers.has(l) }), roomish);
  const movedAt = movedPositions(leaderMoves, labelText);
  for (const [ref, p] of placed) if (!movedAt.has(ref)) movedAt.set(ref, p);
  const tagList = roomTags().map((t) => (movedAt.has(t.ref) ? { ...t, at: movedAt.get(t.ref)! } : t));
  const labelTextM = labelText.map((t) => (movedAt.has(t.ref) ? { ...t, at: movedAt.get(t.ref)! } : t));
  if (leaderMoves.length) findings.push({ severity: 'info', code: 'leader-labels', message: `${leaderMoves.length} room labels written outside their rooms were read at the end of their leader lines (${leaderMoves.slice(0, 6).map((m) => m.tag).join(', ')}${leaderMoves.length > 6 ? ', …' : ''}).`, source: src('-'), resolved: 'auto' });
  let slivers = 0;
  holeList.forEach((h, hi) => {
    if (h.area < 0.3) return;
    const isl = islandsOf[hi].map((pi) => polys[pi]);
    const holes = isl.filter((rs) => Math.abs(G.signedArea(rs[0])) >= 2).map((rs) => G.cleanRing(rs[0], 1e-4, false));
    const columns = isl.filter((rs) => Math.abs(G.signedArea(rs[0])) < 2).map((rs) => rs[0]);
    const inRoom = (p: P2) => inBB(p, holeBB[hi]) && G.pointInRing(p, h.ring) && !holes.some((x) => G.pointInRing(p, x));
    let named = labelTextM.filter((t) => inRoom(t.at) && isName(t));
    if (!named.length && nameLayerExists) named = labelTextM.filter((t) => inRoom(t.at) && fallbackName(t));
    // an unlabelled sliver (wall cavity, small duct space between walls) is not a room
    if (!named.length && h.area < 1.5) { slivers++; return; }
    // an unnamed long strip between parallel lines (ramp edges, route lines, trenches) is not a room
    { const per = G.perimeter(h.ring), wd = (2 * h.area) / per; if (!named.length && wd < 1.3 && per / 2 > 15) { slivers++; return; } }
    const labels: RoomLabel[] = [
      ...pairTags(named, tagList.filter((t) => inRoom(t.at))),
      ...P.texts.filter((t) => role(t.layer) !== 'furniture' && inRoom(t.at) && isSize(t.text)).map((t) => ({ text: t.text.trim(), at: t.at, ref: t.ref, kind: 'size' as const })),
    ];
    const c = G.centroid(h.ring);
    rooms.push({ id: 'R' + Math.round(c[0] * 100).toString(36) + '_' + Math.round(c[1] * 100).toString(36), ring: G.cleanRing(h.ring, 1e-4), holes, labels, columns, ...(h.virtual ? { virtual: h.virtual } : {}) });
  });
  // a lift, shaft or riser tag written beside its small enclosure (in the lobby in front of the shaft) belongs to that
  // enclosure: moved when the room it fell in carries other tags too, to the nearest untagged room up to 25 m², 2.5 m away
  {
    const SHAFT = /\b(LIFTS?|ELEV(ATOR)?S?|SHAFTS?|RISERS?|DUCTS?|DUMB ?WAITER|HOIST|M\.?E\.?P|PLUMBING SHAFT)\b/i;
    const ringDist = (p: P2, r: P2[]) => { let m = Infinity; for (let k = 0; k < r.length; k++) m = Math.min(m, segDist(p, r[k], r[(k + 1) % r.length])); return m; };
    for (const R of rooms) {
      const nm = R.labels.filter((l) => l.kind === 'name'); if (nm.length < 2) continue;
      for (const l of nm.filter((x) => SHAFT.test(x.text))) {
        let best: ArchRoom | null = null, bd = 2.5;
        for (const S of rooms) { if (S === R || S.labels.some((x) => x.kind === 'name') || Math.abs(G.signedArea(S.ring)) > 25) continue;
          const dd = ringDist(l.at, S.ring); if (dd < bd) { bd = dd; best = S; } }
        if (best) { best.labels.push(l); R.labels.splice(R.labels.indexOf(l), 1); }
      }
    }
  }
  // an enclosure holding several room tags, divided by a screen, stub or column line that stops short of the opposite
  // wall: divided along the continuation of that element; each implied boundary is reported for confirmation
  {
    const out: ArchRoom[] = []; const names: string[] = [];
    for (const R of rooms) {
      const inR = (p: P2) => G.pointInRing(p, R.ring) && !R.holes.some((x) => G.pointInRing(p, x));
      const tg = tagList.filter((t) => inR(t.at)), uniq = tg.filter((t, i) => tg.findIndex((u) => u.text === t.text) === i);
      // a size or area tag printed beside a room tag (within 2.5 m, the nearest one) is evidence for where that room ends
      const sizes = R.labels.filter((l) => l.kind === 'size').map((l) => ({ at: l.at, a: sizeArea(l.text) })).filter((x): x is { at: P2; a: number } => !!x.a);
      const areas = uniq.map((t) => { let b: { d: number; a: number } | null = null; for (const z of sizes) { const d = G.dist(z.at, t.at); if (d <= 2.5 && (!b || d < b.d)) b = { d, a: z.a }; } return b?.a; });
      const parts = uniq.length >= 2 ? partitionByCuts([R.ring, ...R.holes], uniq.map((t) => t.at), { areas, maxCut: 8 }) : null;
      if (uniq.length >= 2) o.debug?.('partition', { rings: [R.ring, ...R.holes], tags: uniq, parts });
      if (!parts) { out.push(R); continue; }
      names.push(uniq.map((t) => t.text).join('/'));
      // each inferred cut is kept on both parts with one id, its endpoints and the tags that called for it, so the
      // builder can tell this boundary from a drawn wall all the way to the export
      const vb = (a: P2, b: P2) => { const k = [a, b].map((p) => p.map((x) => Math.round(x * 1000)).join(',')).sort().join('|'); return { id: 'VB' + k.split('').reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261).toString(36), a, b, origin: 'virtual-division' as const, sourceRefs: [...new Set(uniq.map((t) => t.ref))], confidence: 0.6, inferred: true }; };
      for (const pt of parts) {
        const rs = pt.rings, inP = (p: P2) => G.pointInRing(p, rs[0]) && !rs.slice(1).some((x) => G.pointInRing(p, x)), c = G.centroid(rs[0]);
        out.push({ id: 'R' + Math.round(c[0] * 100).toString(36) + '_' + Math.round(c[1] * 100).toString(36), ring: rs[0], holes: rs.slice(1), labels: R.labels.filter((l) => inP(l.at)), columns: R.columns.filter((q) => inP(q[0])), virtual: [...(R.virtual || []), ...pt.cuts.map((x) => vb(x.a, x.b))] });
      }
    }
    rooms.splice(0, rooms.length, ...out);
    if (names.length) findings.push({ severity: 'warning', code: 'implied-boundary', message: `${names.length} enclosures holding several room tags were divided where a screen, wall end or column line stops short of the opposite wall (${names.slice(0, 5).join(', ')}${names.length > 5 ? ', …' : ''}). Check these boundaries.`, source: src('-') });
  }
  if (slivers) findings.push({ severity: 'info', code: 'slivers', message: `${slivers} enclosed spaces without a name: under 1.5 m² (cavities between walls, small ducts) and unnamed long strips (ramp or route lines) were not modelled as rooms.`, source: src('-'), resolved: 'auto' });
  const tags = tagList;
  const outside: RoomLabel[] = labelText.filter((t) => isName(t) && !rooms.some((r) => G.pointInRing(t.at, r.ring))).map((t) => ({ text: t.text.trim(), at: t.at, ref: t.ref, kind: 'name' }));

  // ---------- importer output ----------
  const rawRooms: RawRoom[] = rooms.map((r) => {
    const raw: RawRoom = { ref: { file, entity: 'arch:' + r.id, layer: '(detected)' }, floorKey, ring: r.ring, holes: r.holes, labels: r.labels, ...(r.virtual?.length ? { virtual: r.virtual } : {}) };
    nameRoom(raw);
    return raw;
  });
  for (const r of rawRooms) roomFindings(r, findings, file);
  // two or more room numbers in one enclosed area: nothing is drawn between them (an open-plan zone, or a partition or
  // room separation line missing from the drawing); kept as one room and reported, never split by guesswork
  { const tagSet = new Set(tagList.map((t) => t.text));
    for (const r of rooms) {
      const nums = [...new Set(r.labels.filter((l) => l.kind === 'name').map((l) => l.text.split('\n')[0].trim()).filter((t) => tagSet.has(t)))];
      if (nums.length > 1) findings.push({ severity: 'warning', code: 'rooms-undivided', message: `Room numbers ${nums.join(', ')} are in one enclosed area: no wall or room boundary is drawn between them (open plan, or a partition or room separation line missing from the drawing). Modelled as one room. To separate them, draw the partition or boundary in the drawing, or export from Revit as gbXML or IFC, which carries the room boundaries.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id) });
    } }
  for (const r of rooms) if (r.columns.length) findings.push({ severity: 'info', code: 'columns-in-room', message: `${r.columns.length} free-standing column${r.columns.length > 1 ? 's' : ''} inside; floor area is gross of columns.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id), resolved: 'auto' });
  const rawOpenings: RawOpening[] = [];
  for (const op of openings) {
    if (!op.closed) {
      findings.push({ severity: 'info', code: 'open-gap', message: `Opening ${op.width.toFixed(2)} m wide without a door or window symbol was left open (rooms on both sides are one zone).`, source: src(op.id, op.basis) });
      continue;
    }
    const at: P2 = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2], ax = G.unit(G.sub(op.b, op.a));
    rawOpenings.push({ ref: { file, entity: op.id, layer: '(detected)', note: op.basis }, floorKey, type: op.type === 'opening' ? 'passage' : op.type, at, dir: ax, width: op.width });
    if (op.type === 'opening' && external.has(op.id)) findings.push({ severity: 'warning', code: 'external-gap', message: `Opening ${op.width.toFixed(2)} m wide in an external wall has no door leaf or glazing (${op.basis}); modelled as an open passage. Confirm whether it is a door or open to outdoors, and its height.`, source: src(op.id, op.basis) });
    else if (op.type === 'opening' && op.basis === 'cased opening (jamb marks)') { /* drawn deliberately: nothing to report */ }
    else if (op.type === 'opening' && op.width <= 1.6) findings.push({ severity: 'info', code: 'doorway-no-symbol', message: `Gap ${op.width.toFixed(2)} m wide with no door symbol was closed as a doorway.`, source: src(op.id, op.basis), resolved: 'auto' });
    if (op.type === 'window' && op.width >= 3) findings.push({ severity: 'warning', code: 'wide-glazing', message: `Glazing ${op.width.toFixed(2)} m wide: confirm the head height, or whether it is a full-height curtain wall.`, source: src(op.id, op.basis) });
  }
  if (glazingNote) findings.push(glazingNote);
  for (const t of outside) findings.push({ severity: 'warning', code: 'label-outside', message: `"${t.text}" is not inside an enclosed room: an outdoor area, or a room whose walls do not close.`, source: src(t.ref) });
  if (!rooms.length) findings.push({ severity: 'error', code: 'no-rooms', message: `${file}: walls were found but they enclose no rooms.`, source: src('-') });

  const arch: ArchFloor = { floorKey, file, units: o.units, layers, thicknesses: modes, bodies, openings, rooms, outside, tags };
  arch.profile = draftingProfile(P, arch);
  return { rooms: rawRooms, openings: rawOpenings, arch, findings, maxWall: tMax };
}
