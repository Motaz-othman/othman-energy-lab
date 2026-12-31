// Stage C: the drafting conventions of one drawing, identified from its raw entities BEFORE any wall, opening, glazing or
// label is detected, and passed into every detection stage. Sources: layer names (AIA/ISO and common local names), the
// geometry of each layer (share of its length drawn as parallel wall-like pairs), and, when allowed, the AI's reading of
// the layer list, blocks and text samples. An AI statement is taken only where the geometry does not contradict it (a
// layer the AI calls walls must show wall-like geometry); refused statements are kept with the reason.
import type { ArchLayer, LayerRole } from '../types';
import * as G from '../geom';
import { isRoomNo } from '../classify';
import { type Prims, layerRoleByName, findPairs, softPref, thicknessModes, Grid, bbox, segDist } from '../arch/prims';
import type { AiConventions, Conventions } from './types';
import { geomOn } from '../arch/geomflags';

export const NAME_LAYER = /(iden|room|name|area|rm-?name|space)/i;
const SEP_LAYER = /(room.?sep|rm.?sep|separat|room.?bound|area.?bound|space.?bound|bdry|boundary)/i;
const shapeOf = (t: string) => t.toUpperCase().replace(/\d/g, '9').replace(/[A-Z]/g, 'A');

// the share of a layer's line length that lies in wall-like pairs (two parallel lines a wall thickness apart)
export function layerPairShare(P: Prims, name: string, length: number, pref: [number, number]): number {
  const idx = P.segs.map((s, i) => (s.layer === name ? i : -1)).filter((i) => i >= 0);
  if (!idx.length || idx.length > 20000) return 0;
  const pr = findPairs(P.segs, idx, 1.0);
  const used = new Set<number>(); let paired = 0;
  for (const p of pr) if (softPref(p.d, pref) > 0.5) { for (const i of [p.i, p.j]) if (!used.has(i)) { used.add(i); paired += G.dist(P.segs[i].a, P.segs[i].b); } }
  return length ? paired / length : 0;
}

// the share of a layer's line length drawn as window symbols: three or more parallel lines of about the same length lying
// over one another within a wall thickness (outer face, glass, inner face), each ending on lines of another wall layer
// (the jambs that cap the window). Wall faces pair up too, but a wall is two lines and runs on past its openings; a
// cavity wall's several lines do not end on another layer's jambs
export function windowSymbolShare(P: Prims, name: string, length: number, otherWall: Set<string>): number {
  const idx = P.segs.map((s, i) => (s.layer === name ? i : -1)).filter((i) => i >= 0);
  if (!idx.length || idx.length > 20000 || !otherWall.size) return 0;
  const jam = P.segs.filter((s) => otherWall.has(s.layer)); const jg = new Grid<number>(1); jam.forEach((s, i) => jg.add(bbox([s.a, s.b]), i));
  const capped = (p: [number, number]) => [...jg.near([p[0] - 0.03, p[1] - 0.03, p[0] + 0.03, p[1] + 0.03])].some((j) => segDist(p, jam[j].a, jam[j].b) <= 0.03);
  const cand = idx.filter((i) => { const L = G.dist(P.segs[i].a, P.segs[i].b); return L >= 0.2 && L <= 4; });
  const g = new Grid<number>(1); cand.forEach((i) => g.add(bbox([P.segs[i].a, P.segs[i].b]), i));
  let hit = 0;
  for (const i of cand) {
    const s = P.segs[i], L = G.dist(s.a, s.b), d = G.unit(G.sub(s.b, s.a)), b = bbox([s.a, s.b]);
    let n = 0;
    for (const j of g.near([b[0] - 0.6, b[1] - 0.6, b[2] + 0.6, b[3] + 0.6])) { if (j === i) continue; const o = P.segs[j], Lo = G.dist(o.a, o.b);
      if (Math.abs(G.cross(d, G.unit(G.sub(o.b, o.a)))) > 0.02 || Math.abs(Lo - L) > 0.1 * L) continue;
      const lat = Math.abs(G.cross(d, G.sub(o.a, s.a))); if (lat < 0.005 || lat > 0.6) continue;
      const t = [G.dot(G.sub(o.a, s.a), d), G.dot(G.sub(o.b, s.a), d)].sort((p, q) => p - q); if (Math.min(t[1], L) - Math.max(t[0], 0) < 0.9 * L) continue;
      n++; }
    if (n >= 2 && capped(s.a) && capped(s.b)) hit += L;
  }
  return length ? hit / length : 0;
}

// tryWalls: layers to read as walls in a bounded second reading (detect.ts, when the first found no wall layer at all)
export function identifyConventions(P: Prims, pref: [number, number], ai?: AiConventions, tryWalls?: string[]): Conventions {
  const layerLen = new Map<string, number>();
  P.segs.forEach((s) => layerLen.set(s.layer, (layerLen.get(s.layer) || 0) + G.dist(s.a, s.b)));
  const names = [...new Set([...P.segs.map((s) => s.layer), ...P.texts.map((t) => t.layer), ...P.arcs.map((a) => a.layer), ...P.inserts.map((i) => i.layer)])];
  const layers: ArchLayer[] = names.map((name) => ({ name, role: layerRoleByName(name), basis: layerRoleByName(name) === 'other' ? 'none' : 'name', length: layerLen.get(name) || 0, pairShare: 0 }));
  const byName = new Map(layers.map((l) => [l.name, l] as const));
  const pairShareOf = (L: ArchLayer) => layerPairShare(P, L.name, L.length, pref);
  const layerModes = (name: string) => { const idx = P.segs.map((s, i) => (s.layer === name ? i : -1)).filter((i) => i >= 0); return idx.length && idx.length <= 20000 ? thicknessModes(findPairs(P.segs, idx, 1.0), pref) : []; };
  // AI statements first (they may name the role of a layer whose name says nothing), each checked against the geometry
  const applied: string[] = [], rejected: string[] = [], aiLabel = new Set<string>(), aiNotLabel = new Set<string>(), aiSep = new Set<string>();
  const aiRole = new Set<string>(), stmts: { id: string; layer: string; from: string; to: string }[] = [];
  (ai?.layers || []).forEach((s, i) => {
    const L = byName.get(s.name); if (!L || !(s.confidence >= 0.6)) return;
    const id = s.id || `C${i}`, from = L.role, n0 = applied.length;
    step(s, L);
    if (applied.length > n0) stmts.push({ id, layer: s.name, from, to: s.role === 'label' || s.role === 'separation' ? s.role : L.role });
  });
  function step(s: AiConventions['layers'][number], L: ArchLayer) {
    if (s.role === 'label') { if (P.texts.some((t) => t.layer === s.name)) { aiLabel.add(s.name); applied.push(`${s.name}: room labels`); } else rejected.push(`${s.name}: no texts on this layer`); return; }
    if (s.role === 'separation') { if (L.length > 0) { aiSep.add(s.name); applied.push(`${s.name}: room separation lines`); } else rejected.push(`${s.name}: no lines on this layer`); return; }
    if (s.role === L.role) { applied.push(`${s.name}: ${s.role} (confirms the layer name)`); aiRole.add(s.name); return; }
    if (s.role === 'wall') {
      L.pairShare = pairShareOf(L);
      const outlines = P.polys.some((p) => p.layer === s.name && p.closed && p.pts.length >= 3);
      if (L.pairShare >= 0.3 || outlines) { L.role = 'wall'; L.basis = 'ai'; aiRole.add(s.name); applied.push(`${s.name}: walls (${Math.round(L.pairShare * 100)} % paired lines)`); }
      else rejected.push(`${s.name}: called walls, but only ${Math.round(L.pairShare * 100)} % of its lines are wall-like pairs`);
      return;
    }
    // demoting a layer the name reads as walls needs a confident statement
    if (L.role === 'wall' && s.confidence < 0.8) { rejected.push(`${s.name}: called ${s.role} with confidence ${s.confidence}; the name reads as walls`); return; }
    L.role = s.role as LayerRole; L.basis = 'ai'; aiRole.add(s.name); applied.push(`${s.name}: ${s.role}`);
    if (s.role !== 'annotation') aiNotLabel.add(s.name);
  }
  // geometric evidence for layers without a telling name (walls on layer 0), unless the AI settled them
  const unnamed = layers.filter((l) => l.role === 'other' && l.length > 0 && !aiRole.has(l.name));
  const namedWall = layers.filter((x) => x.role === 'wall' && x.basis === 'name').reduce((s, x) => s + x.length, 0);
  for (const L of unnamed) {
    if (P.segs.filter((s) => s.layer === L.name).length > 20000) continue;
    L.pairShare = pairShareOf(L);
  }
  // the longest layer paired like walls (>= 85 %) first: with no named walls, it is the reference for the others
  let lead: { t: number }[] | null = null;
  for (const L of [...unnamed].sort((a, b) => +(b.pairShare >= 0.85) - +(a.pairShare >= 0.85) || b.length - a.length || a.name.localeCompare(b.name))) {
    if (P.segs.filter((s) => s.layer === L.name).length > 20000) continue;
    // walls on an unnamed layer: taken by their parallel-line pattern; next to named wall layers only when the layer is a
    // substantial share of the drawing (>= the named wall length) or mostly paired lines (>= 80 %, >= 20 m)
    if (L.pairShare >= 0.6 && L.length >= 10 && (!namedWall || (L.pairShare >= 0.7 && L.length >= namedWall) || (L.pairShare >= 0.8 && L.length >= 20))) {
      // a further layer next to the walls found by geometry: cabinets, counters and fixtures pair too (60-80 %), at depths
      // that are no wall thickness of the drawing; it is walls only when paired like walls (>= 85 %) or when its main
      // thickness is one of the first wall layer's thicknesses (within 10 mm). Switch: fixtureLayer
      if (!namedWall && lead && L.pairShare < 0.85 && geomOn('fixtureLayer')) {
        const m = layerModes(L.name);
        if (!m.length || !lead.some((x) => Math.abs(x.t - m[0].t) <= 0.01)) continue;
      }
      L.role = 'wall'; L.basis = 'geometry';
      if (!namedWall && !lead) lead = layerModes(L.name);
    }
  }
  // no wall layer at all (by name, AI or geometry): the walls may be on a layer whose name misleads (walls on a note or
  // dimension layer). The annotation layer with the strongest wall pattern (>= 70 % paired lines, >= 20 m, not one the
  // AI settled) is taken as walls; detection warns naming it. Furniture and fixture outlines pair too well to be tried
  if (!layers.some((l) => l.role === 'wall')) {
    const cand = layers.filter((l) => l.basis === 'name' && l.role === 'annotation' && l.length >= 20 && !aiRole.has(l.name) && P.segs.filter((s) => s.layer === l.name).length <= 20000);
    for (const L of cand) L.pairShare = pairShareOf(L);
    const best = cand.filter((l) => l.pairShare >= 0.7).sort((a, b) => b.pairShare * b.length - a.pairShare * a.length)[0];
    if (best) { best.role = 'wall'; best.basis = 'geometry'; }
  }
  if (tryWalls?.length && !layers.some((l) => l.role === 'wall')) for (const n of tryWalls) { const L = byName.get(n); if (L) { L.pairShare = pairShareOf(L); L.role = 'wall'; L.basis = 'geometry'; } }
  // a wall layer (by its geometry or the AI's statement, not its name) drawn as window symbols between the jambs of
  // another wall layer is the glazing layer
  { const wallL = layers.filter((l) => l.role === 'wall');
    for (const L of wallL) { if (L.basis === 'name') continue;
      const others = new Set(wallL.filter((x) => x !== L).map((x) => x.name)), share = windowSymbolShare(P, L.name, L.length, others);
      if (share >= 0.5) { if (L.basis === 'ai') rejected.push(`${L.name}: called walls, but ${Math.round(share * 100)} % of its lines are window symbols between the jambs of another wall layer: read as glazing`);
        L.role = 'glazing'; L.basis = 'geometry'; } } }
  const role = (l: string) => byName.get(l)?.role || 'other';
  // wall thickness modes over every wall-layer edge
  const wallIdx = P.segs.map((s, i) => (role(s.layer) === 'wall' ? i : -1)).filter((i) => i >= 0);
  const modes = wallIdx.length ? thicknessModes(findPairs(P.segs, wallIdx, Math.max(1.0, pref[1] * 2)), pref) : [];
  const tMax = Math.max(0.1, ...modes.map((m) => m.t));
  // label layers: by name, plus those the AI identified; minus those the AI placed in another role
  const labelLayers = [...new Set([...P.texts.filter((t) => NAME_LAYER.test(t.layer) && !/dim/i.test(t.layer)).map((t) => t.layer), ...aiLabel])].filter((l) => !aiNotLabel.has(l));
  const separationLayers = [...new Set([...layers.filter((l) => l.length > 0 && SEP_LAYER.test(l.name.replace(/^.*\$0\$/, '')) && l.role !== 'wall').map((l) => l.name), ...aiSep])];
  const shapes = new Map<string, number>();
  for (const t of P.texts) { const f = (t.text || '').split(/\r?\n|\\P/)[0].trim(); if (f && isRoomNo(f) && (!labelLayers.length || labelLayers.includes(t.layer))) shapes.set(shapeOf(f), (shapes.get(shapeOf(f)) || 0) + 1); }
  return {
    pref, layers, modes, tMax, labelLayers, separationLayers,
    numberShapes: [...shapes].map(([shape, count]) => ({ shape, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    doors: { swings: P.arcs.filter((a) => role(a.layer) === 'door').length, blocks: P.inserts.filter((i) => role(i.layer) === 'door' || /door|^dr/i.test(i.name)).length },
    glazing: { lines: P.segs.filter((s) => role(s.layer) === 'glazing').length, blocks: P.inserts.filter((i) => role(i.layer) === 'glazing' || /win|wdw|glaz/i.test(i.name)).length },
    ...(ai ? { ai: { applied, rejected, stmts } } : {}),
  };
}
