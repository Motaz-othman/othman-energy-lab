// Stage C: the drafting conventions of one drawing, identified from its raw entities BEFORE any wall, opening, glazing or
// label is detected, and passed into every detection stage. Sources: layer names (AIA/ISO and common local names), the
// geometry of each layer (share of its length drawn as parallel wall-like pairs), and, when allowed, the AI's reading of
// the layer list, blocks and text samples. An AI statement is taken only where the geometry does not contradict it (a
// layer the AI calls walls must show wall-like geometry); refused statements are kept with the reason.
import type { ArchLayer, LayerRole } from '../types';
import * as G from '../geom';
import { isRoomNo } from '../classify';
import { type Prims, layerRoleByName, findPairs, softPref, thicknessModes } from '../arch/prims';
import type { AiConventions, Conventions } from './types';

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

export function identifyConventions(P: Prims, pref: [number, number], ai?: AiConventions): Conventions {
  const layerLen = new Map<string, number>();
  P.segs.forEach((s) => layerLen.set(s.layer, (layerLen.get(s.layer) || 0) + G.dist(s.a, s.b)));
  const names = [...new Set([...P.segs.map((s) => s.layer), ...P.texts.map((t) => t.layer), ...P.arcs.map((a) => a.layer), ...P.inserts.map((i) => i.layer)])];
  const layers: ArchLayer[] = names.map((name) => ({ name, role: layerRoleByName(name), basis: layerRoleByName(name) === 'other' ? 'none' : 'name', length: layerLen.get(name) || 0, pairShare: 0 }));
  const byName = new Map(layers.map((l) => [l.name, l] as const));
  const pairShareOf = (L: ArchLayer) => layerPairShare(P, L.name, L.length, pref);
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
    // walls on an unnamed layer: taken by their parallel-line pattern; next to named wall layers only when the layer is a
    // substantial share of the drawing (>= the named wall length) or mostly paired lines (>= 80 %, >= 20 m)
    if (L.pairShare >= 0.6 && L.length >= 10 && (!namedWall || (L.pairShare >= 0.7 && L.length >= namedWall) || (L.pairShare >= 0.8 && L.length >= 20))) { L.role = 'wall'; L.basis = 'geometry'; }
  }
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
