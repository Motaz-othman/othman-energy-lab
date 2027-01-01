// Stage J: closed room polygons from the solver's selected boundaries. Works from the evidence model and the solution
// only (no drawing primitives), so the same code assembles the rooms of the first interpretation and of every re-solve
// (an override, an approved investigation, schedule evidence that arrived later). Implied divisions are the solver's
// own decisions (virtual edges); nothing is divided after the solver.
import type { P2, ArchBody, ArchOpening, ArchRoom, RawImport, RawOpening, RawRoom, RoomLabel, BoundaryOrigin } from '../types';
import { geomOn } from '../arch/geomflags';
import * as G from '../geom';
import { pairTags } from '../arch/labelread';
import { nameRoom, roomFindings } from '../arch/naming';
import type { Solution } from '../topo/solve';
import type { BoundaryProblem } from './boundaries';
import type { FloorEvidence, LabelText } from './types';

export interface Holes { holeList: { ring: P2[]; area: number; virtual?: ArchRoom['virtual'] }[]; polys: P2[][][]; islandsOf: number[][] }

// a cut lies on the region's face; an added thermal boundary has a band (a few cm), so its line is moved onto the
// parallel face of this region's outline it runs along, where the room's surface is
function onFace<T extends { a: P2; b: P2 }>(c: T, ring: P2[]): T {
  const d = G.sub(c.b, c.a), L = G.len(d); if (L < 1e-9) return c; const u = G.mul(d, 1 / L), n: P2 = [-u[1], u[0]];
  let best = Infinity, off = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length], e = G.sub(q, p), le = G.len(e); if (le < 1e-6) continue;
    if (Math.abs(e[0] * u[1] - e[1] * u[0]) / le > 0.02) continue;
    const o = G.dot(G.sub(p, c.a), n); if (Math.abs(o) > 0.1 || Math.abs(o) >= Math.abs(best)) continue;
    const t0 = G.dot(G.sub(p, c.a), u), t1 = G.dot(G.sub(q, c.a), u); if (Math.min(Math.max(t0, t1), L) - Math.max(Math.min(t0, t1), 0) < 0.5 * Math.min(L, le)) continue;
    best = o; off = o; }
  return best === Infinity || Math.abs(off) < 1e-6 ? c : { ...c, a: G.add(c.a, G.mul(n, off)), b: G.add(c.b, G.mul(n, off)) };
}
// each region polygon is an enclosed area; each of its inner rings an island inside it (as the outline of a solid, CCW)
export function solutionHoles(sol: Solution): Holes {
  const holeList: Holes['holeList'] = [], polys: P2[][][] = [], islandsOf: number[][] = [];
  for (const r of sol.regions) for (const rs of r.rings) {
    // inferred boundaries the solver chose (continuations of wall faces), kept as virtual divisions
    const virtual = r.cuts.map((c0) => { const c = onFace(c0, rs[0]); return { id: c.id, a: c.a, b: c.b, origin: (c.id.startsWith('OV') ? 'thermal-zone' : 'virtual-division') as BoundaryOrigin, sourceRefs: c.id.startsWith('OV') ? [c.id, ...r.labels] : r.labels, confidence: c.id.startsWith('OV') ? 0.9 : Math.max(0.3, Math.min(0.9, 0.5 + 0.2 * c.margin)), inferred: !c.id.startsWith('OV'), ...(c0.swap !== undefined ? { swap: c0.swap } : {}), ...(c0.alt ? { alt: c0.alt } : {}) }; });
    holeList.push({ ring: G.cleanRing(rs[0], 1e-4), area: Math.abs(G.signedArea(rs[0])), ...(virtual.length ? { virtual } : {}) });
    islandsOf.push(rs.slice(1).map((h) => { polys.push([h.slice().reverse()]); return polys.length - 1; }));
  }
  return { holeList, polys, islandsOf };
}

const bboxOf = (r: P2[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; } return [x0, y0, x1, y1]; };
const segD = (p: P2, a: P2, b: P2) => { const d = G.sub(b, a), L2 = G.dot(d, d); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), d) / L2)) : 0; return G.dist(p, [a[0] + d[0] * t, a[1] + d[1] * t]); };

export interface Assembled { rooms: RawRoom[]; openings: RawOpening[]; findings: RawImport['findings']; bodies: ArchBody[]; archOpenings: ArchOpening[]; archRooms: ArchRoom[]; outside: RoomLabel[]; tags: RoomLabel[] }

export function assembleRooms(ev: FloorEvidence, prob: BoundaryProblem, sol: Solution, holes: Holes = solutionHoles(sol)): Assembled {
  const file = ev.file, floorKey = ev.floorKey, findings: RawImport['findings'] = [];
  const src = (entity: string, note?: string) => ({ file, entity, note });
  const { holeList, polys, islandsOf } = holes;
  const holeBB = holeList.map((h) => bboxOf(h.ring));
  const inBB = (q: P2, b: number[]) => q[0] >= b[0] - 1e-9 && q[0] <= b[2] + 1e-9 && q[1] >= b[1] - 1e-9 && q[1] <= b[3] + 1e-9;
  // labels read where the solver placed them (insertion point in a wall: inside the space its text covers), unless they
  // were read at the end of a leader line
  const moved = new Set(ev.leaderMoved), placed = new Map<string, P2>();
  ev.labels.forEach((l, i) => { const p = sol.labelAt[i]; if (p && (p[0] !== l.at[0] || p[1] !== l.at[1]) && !moved.has(l.id)) placed.set(l.id, p); });
  const at = (ref: string, p: P2) => placed.get(ref) || p;
  const texts: LabelText[] = ev.labelTexts.map((t) => ({ ...t, at: at(t.ref, t.at) }));
  const tagList: RoomLabel[] = ev.tags.map((t) => ({ ...t, at: at(t.ref, t.at) }));
  const named0 = texts.filter((t) => t.name), fallback0 = texts.filter((t) => t.fallback), sizes = texts.filter((t) => t.size);
  const nameLayerExists = ev.conventions.labelLayers.length > 0;

  const rooms: ArchRoom[] = [];
  let slivers = 0;
  holeList.forEach((h, hi) => {
    if (h.area < 0.3) return;
    const isl = islandsOf[hi].map((pi) => polys[pi]);
    const holesIn = isl.filter((rs) => Math.abs(G.signedArea(rs[0])) >= 2).map((rs) => G.cleanRing(rs[0], 1e-4, false));
    const columns = isl.filter((rs) => Math.abs(G.signedArea(rs[0])) < 2).map((rs) => rs[0]);
    const inRoom = (p: P2) => inBB(p, holeBB[hi]) && G.pointInRing(p, h.ring) && !holesIn.some((x) => G.pointInRing(p, x));
    let named = named0.filter((t) => inRoom(t.at));
    if (!named.length && nameLayerExists) named = fallback0.filter((t) => inRoom(t.at));
    // an unlabelled sliver (wall cavity, small duct space between walls) is not a room
    // switch fillFloor: a duct or niche wide enough to be a space (0.4 m) is kept; only cavities inside walls are left out
    const fill = geomOn('fillFloor'), wd0 = (2 * h.area) / G.perimeter(h.ring);
    if (!named.length && (fill ? h.area < 0.3 || wd0 < 0.2 || (wd0 < 0.5 && h.area > 3 * wd0) : h.area < 1.5)) { slivers++; return; }
    // an unnamed long strip between parallel lines (ramp edges, route lines, trenches) is not a room
    // and an unnamed enclosure narrower than any room (mean width 2A/P under 0.6 m: a cavity between wall leaves) is not one
    { const per = G.perimeter(h.ring), wd = (2 * h.area) / per; if (!fill && !named.length && ((wd < 1.3 && per / 2 > 15) || wd < 0.6)) { slivers++; return; } }
    const labels: RoomLabel[] = [
      ...pairTags(named, tagList.filter((t) => inRoom(t.at))),
      ...sizes.filter((t) => inRoom(t.at)).map((t) => ({ text: t.text.trim(), at: t.at, ref: t.ref, kind: 'size' as const })),
    ];
    const c = G.centroid(h.ring);
    rooms.push({ id: 'R' + Math.round(c[0] * 100).toString(36) + '_' + Math.round(c[1] * 100).toString(36), ring: G.cleanRing(h.ring, 1e-4), holes: holesIn, labels, columns, ...(h.virtual ? { virtual: h.virtual } : {}) });
  });
  // a lift, shaft or riser tag written beside its small enclosure belongs to that enclosure
  {
    const SHAFT = /\b(LIFTS?|ELEV(ATOR)?S?|SHAFTS?|RISERS?|DUCTS?|DUMB ?WAITER|HOIST|M\.?E\.?P|PLUMBING SHAFT)\b/i;
    const ringDist = (p: P2, r: P2[]) => { let m = Infinity; for (let k = 0; k < r.length; k++) m = Math.min(m, segD(p, r[k], r[(k + 1) % r.length])); return m; };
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
  if (slivers) findings.push({ severity: 'info', code: 'slivers', message: `${slivers} enclosed spaces without a name: under 1.5 m² (cavities between walls, small ducts) and unnamed long strips (ramp or route lines) were not modelled as rooms.`, source: src('-'), resolved: 'auto' });
  const outside: RoomLabel[] = named0.filter((t) => !rooms.some((r) => G.pointInRing(t.at, r.ring))).map((t) => ({ text: t.text.trim(), at: t.at, ref: t.ref, kind: 'name' }));
  const rawRooms: RawRoom[] = rooms.map((r) => { const raw: RawRoom = { ref: { file, entity: 'arch:' + r.id, layer: '(detected)' }, floorKey, ring: r.ring, holes: r.holes, labels: r.labels, ...(r.virtual?.length ? { virtual: r.virtual } : {}) }; nameRoom(raw); return raw; });
  for (const r of rawRooms) roomFindings(r, findings, file);
  { const tagSet = new Set(tagList.map((t) => t.text));
    for (const r of rooms) {
      const nums = [...new Set(r.labels.filter((l) => l.kind === 'name').map((l) => l.text.split('\n')[0].trim()).filter((t) => tagSet.has(t)))];
      if (nums.length > 1) findings.push({ severity: 'warning', code: 'rooms-undivided', message: `Room numbers ${nums.join(', ')} are in one enclosed area: no wall, partition or room boundary candidate in the drawing separates them (open plan, or a boundary missing from the drawing). Modelled as one room. To separate them, draw the partition or boundary in the drawing, confirm a boundary in Model check, or export from Revit as gbXML or IFC, which carries the room boundaries.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id) });
    } }
  // an inferred division whose position is uncertain: another implied cut dividing the same rooms costs almost as little
  // (the drawing does not settle where one room ends and the next begins). Switch: divisionCheck
  if (geomOn('divisionCheck')) { const T = Number((globalThis as any).__BM_DIV_T__ ?? 0.1);   // calibrated on the development set (Clinic): 9 -> 4 silent wrong rooms for 2 more correct rooms challenged
    for (const r of rooms) { const v = (r.virtual || []).filter((x: any) => x.swap !== undefined && x.swap < T); if (!v.length) continue;
      findings.push({ severity: 'warning', code: 'division-uncertain', message: `${v.length > 1 ? v.length + ' inferred boundaries' : 'An inferred boundary'} of this room (no wall drawn) could equally lie elsewhere: another position along the drawn walls is almost as well supported. Check where this room ends; its area and neighbours depend on it.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id) }); } }
  for (const r of rooms) if (r.columns.length) findings.push({ severity: 'info', code: 'columns-in-room', message: `${r.columns.length} free-standing column${r.columns.length > 1 ? 's' : ''} inside; floor area is gross of columns.`, roomRef: 'arch:' + r.id, source: src('arch:' + r.id), resolved: 'auto' });

  // openings: closed where the solver selected their closure as a boundary
  const active = new Map(sol.decisions.map((d) => [d.sep, d.active] as const));
  const ext = new Set(ev.external);
  const archOpenings: ArchOpening[] = ev.openings.map((op) => { const s = ev.sepOfOpening[op.id]; return s && active.has(s) ? { ...op, closed: !!active.get(s) } : op; });
  const rawOpenings: RawOpening[] = [];
  for (const op of archOpenings) {
    if (!op.closed) { findings.push({ severity: 'info', code: 'open-gap', message: `Opening ${op.width.toFixed(2)} m wide without a door or window symbol was left open (rooms on both sides are one zone).`, source: src(op.id, op.basis) }); continue; }
    const p: P2 = [(op.a[0] + op.b[0]) / 2, (op.a[1] + op.b[1]) / 2], ax = G.unit(G.sub(op.b, op.a));
    rawOpenings.push({ ref: { file, entity: op.id, layer: '(detected)', note: op.basis }, floorKey, type: op.type === 'opening' ? 'passage' : op.type, at: p, dir: ax, width: op.width });
    if (op.type === 'opening' && ext.has(op.id)) findings.push({ severity: 'warning', code: 'external-gap', message: `Opening ${op.width.toFixed(2)} m wide in an external wall has no door leaf or glazing (${op.basis}); modelled as an open passage. Confirm whether it is a door or open to outdoors, and its height.`, source: src(op.id, op.basis) });
    else if (op.type === 'opening' && op.basis === 'cased opening (jamb marks)') { /* drawn deliberately: nothing to report */ }
    else if (op.type === 'opening' && op.width <= 1.6) findings.push({ severity: 'info', code: 'doorway-no-symbol', message: `Gap ${op.width.toFixed(2)} m wide with no door symbol was closed as a doorway.`, source: src(op.id, op.basis), resolved: 'auto' });
    if (op.type === 'window' && op.width >= 3) findings.push({ severity: 'warning', code: 'wide-glazing', message: `Glazing ${op.width.toFixed(2)} m wide: confirm the head height, or whether it is a full-height curtain wall.`, source: src(op.id, op.basis) });
  }
  for (const t of outside) findings.push({ severity: 'warning', code: 'label-outside', message: `"${t.text}" is not inside an enclosed room: an outdoor area, or a room whose walls do not close.`, source: src(t.ref) });
  if (!rooms.length) findings.push({ severity: 'error', code: 'no-rooms', message: `${file}: walls were found but they enclose no rooms.`, source: src('-') });
  // decisions the evidence changed against a candidate's own drawing evidence, reported for review with their margins
  { const byId = new Map(sol.seps.map((x) => [x.id, x] as const));
    const ch = sol.decisions.filter((d) => { const s = byId.get(d.sep)!; return s.kind !== 'virtual' && (s.cost < 0) !== d.active; });
    if (ch.length) findings.push({ severity: 'info', code: 'topology-decisions', message: `${ch.length} boundary candidates were decided by the evidence around them against their own drawing evidence (${ch.slice(0, 6).map((d) => d.sep + (d.active ? ' kept as a boundary' : ' left open')).join(', ')}${ch.length > 6 ? ', …' : ''}).`, source: src('-'), resolved: 'auto' }); }
  // the architectural bodies of the selected interpretation (fixed solids and the separators chosen as boundaries)
  const bodies: ArchBody[] = prob.solids.map((s) => ({ id: s.id, kind: s.kind === 'column' ? 'column' : 'wall', ring: s.ring, layer: ev.walls.find((w) => w.id === s.id)?.layer || '(wall)', refs: ev.walls.find((w) => w.id === s.id)?.refs || [] }));
  for (const s of sol.seps) if (active.get(s.id) && s.kind !== 'virtual') bodies.push({ id: s.id, kind: s.kind === 'wall' || s.kind === 'partition' || s.kind === 'weak-wall' ? 'wall' : 'closure', ring: s.ring, layer: s.kind === 'wall' || s.kind === 'partition' || s.kind === 'weak-wall' ? (ev.walls.find((w) => w.id === s.id)?.layer || '(boundary)') : '(opening)', refs: [] });
  return { rooms: rawRooms, openings: rawOpenings, findings, bodies, archOpenings, archRooms: rooms, outside, tags: tagList };
}
