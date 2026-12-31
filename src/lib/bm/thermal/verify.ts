// Thermal model invariants: checks any built project against identities that must hold whatever the drawing was, so the
// thermal layer can be measured without an answer key. Each check counts the cases it examined and lists violations.
//   closure       every space polygon is a valid ring with positive area; spaces of one floor do not overlap
//   reciprocity   an interior surface has one twin: the other space, same physical id, equal area, opposite normal
//   floor         the floor pieces of a space add up to its floor area (ground + over other spaces + exposed)
//   top           the ceiling/roof pieces of a space, projected, add up to its floor area
//   walls         a space's wall surfaces add up, along the plan, to its perimeter
//   openings      the openings of a surface fit in it and net = gross - openings
//   resolved      no surface left 'unresolved'
//   volume        the surfaces of a space close a watertight shell whose volume (divergence theorem) is its shell volume
//   orientation   a wall's normal points out of its space, and true azimuth = plan azimuth + one north offset for all walls
//   exterior      no other space lies within a partition thickness behind an exterior wall
//   registration  a slab and its twin lie at one level, between spaces of different storeys, over the same plan area
import type { Project, Space, Surface, P2, P3 } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import * as G from '../geom';

export interface Check { name: string; examined: number; violations: { spaceId?: string; surfaceId?: string; what: string; value?: number }[] }
export interface ThermalReport { checks: Check[]; ok: boolean; summary: string }

const AREA_TOL = 0.005, ABS_TOL = 0.02;   // 0.5 % or 0.02 m2
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(ABS_TOL, AREA_TOL * Math.max(Math.abs(a), Math.abs(b)));
const projArea = (s: Surface) => { const v = s.vertices; let a = 0; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
// area vector of a planar polygon (Newell): its direction is the normal of the vertex order, its length the area
const newell = (v: P3[]): P3 => { let x = 0, y = 0, z = 0; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); } return [x / 2, y / 2, z / 2]; };
const topAt = (s: Space, q: P2) => G.topZ(s.top, q);
const planLen = (s: Surface) => { let L = 0; const v = s.vertices; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; if (Math.abs(p[2] - q[2]) < 1e-6) L = Math.max(L, Math.hypot(q[0] - p[0], q[1] - p[1])); } return L; };

export function verifyThermal(p: Project, maxWall = DEFAULT_SETTINGS.maxWall, angleTol = DEFAULT_SETTINGS.angleTolDeg): ThermalReport {   // the builder's matching tolerances
  const sp = p.building.spaces, byId = new Map(sp.map((s) => [s.id, s] as const));
  const mk = (name: string): Check => ({ name, examined: 0, violations: [] });
  const closure = mk('closure'), recip = mk('reciprocity'), floor = mk('floor'), top = mk('top'), walls = mk('walls'), open = mk('openings'), res = mk('resolved');
  const vol = mk('volume'), orient = mk('orientation'), ext = mk('exterior'), reg = mk('registration');
  let north: number | null = null;

  // closure: valid rings, no overlaps within a floor (bounding-box pairs only)
  const byFloor = new Map<string, Space[]>(); for (const s of sp) (byFloor.get(s.floorId) || byFloor.set(s.floorId, []).get(s.floorId)!).push(s);
  for (const list of byFloor.values()) {
    const polys = list.map((s) => G.mpFromRings(s.rings)), boxes = list.map((s) => { const xs = s.rings[0].map((q) => q[0]), ys = s.rings[0].map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; });
    list.forEach((s, i) => {
      closure.examined++;
      const a = G.mpArea(polys[i]);
      if (!(s.rings[0]?.length >= 3) || a <= 0) closure.violations.push({ spaceId: s.id, what: 'invalid polygon' });
      else if (!close(a, s.floorArea)) closure.violations.push({ spaceId: s.id, what: 'polygon area differs from floor area', value: a - s.floorArea });
      for (let j = i + 1; j < list.length; j++) { const b = boxes[i], c = boxes[j]; if (b[2] <= c[0] || c[2] <= b[0] || b[3] <= c[1] || c[3] <= b[1]) continue;
        const o = G.mpArea(G.mpIntersect(polys[i], polys[j])); if (o > ABS_TOL) closure.violations.push({ spaceId: s.id, what: 'overlaps ' + list[j].id, value: o }); }
    });
  }
  for (const s of sp) {
    const surf = s.surfaces;
    // reciprocity
    for (const f of surf) {
      if (f.boundary === 'unresolved') res.violations.push({ spaceId: s.id, surfaceId: f.id, what: f.kind + ' unresolved', value: f.grossArea });
      res.examined++;
      open.examined++;
      const oa = f.openings.reduce((q, o) => q + o.area, 0);
      if (oa > f.grossArea + ABS_TOL) open.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'openings exceed the surface', value: oa - f.grossArea });
      // a virtual division (no wall drawn) is an air boundary: no opaque area at all
      else if (f.origin === 'virtual-division' ? f.netArea !== 0 : !close(f.netArea, f.grossArea - oa)) open.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'net area is not gross minus openings', value: f.netArea - (f.grossArea - oa) });
      if (f.boundary !== 'interior') continue;
      recip.examined++;
      const o = f.adjacentSpaceId ? byId.get(f.adjacentSpaceId) : undefined;
      if (!o) { recip.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'interior surface without an adjacent space' }); continue; }
      const twins = o.surfaces.filter((g) => g.physicalId === f.physicalId && g.adjacentSpaceId === s.id);
      if (twins.length !== 1) { recip.violations.push({ spaceId: s.id, surfaceId: f.id, what: twins.length ? 'several twins' : 'no twin in ' + o.id }); continue; }
      const t = twins[0];
      // each side covers its own room-side length, so the two sides of a partition differ by the wall ends at junctions
      // (up to a wall thickness at each end); more than that is a mismatch
      const hgt = f.kind === 'wall' && f.edge ? f.edge.z1 - f.edge.z0 : 0;
      const allow = f.kind === 'wall' ? 2 * maxWall * hgt : 0;
      if (Math.abs(t.grossArea - f.grossArea) > allow + Math.max(ABS_TOL, AREA_TOL * f.grossArea)) recip.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'twin area differs beyond the wall ends', value: t.grossArea - f.grossArea });
      const pair = (f.kind === 'wall' && t.kind === 'wall') || (f.kind === 'floor' && t.kind === 'ceiling') || (f.kind === 'ceiling' && t.kind === 'floor') || (f.kind === 'roof' && t.kind === 'floor') || (f.kind === 'floor' && t.kind === 'roof');
      if (!pair) recip.violations.push({ spaceId: s.id, surfaceId: f.id, what: `twin kind ${f.kind}/${t.kind}` });
      else if (f.kind === 'wall' && !/proximity/.test(f.note || '') && (() => { const d = (((f.azimuth - t.azimuth + 180) % 360) + 360) % 360; return Math.min(d, 360 - d) > angleTol; })()) recip.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'twin normal not opposite', value: f.azimuth - t.azimuth });
    }
    // floor and top conservation
    const fl = surf.filter((f) => f.kind === 'floor'), tp = surf.filter((f) => f.kind === 'ceiling' || f.kind === 'roof');
    floor.examined++; const fa = fl.reduce((q, f) => q + projArea(f), 0);
    if (!close(fa, s.floorArea)) floor.violations.push({ spaceId: s.id, what: `floor pieces ${fa.toFixed(2)} vs floor area ${s.floorArea.toFixed(2)}`, value: fa - s.floorArea });
    top.examined++; const ta = tp.reduce((q, f) => q + projArea(f), 0);
    if (!close(ta, s.floorArea)) top.violations.push({ spaceId: s.id, what: `ceiling/roof pieces ${ta.toFixed(2)} (plan) vs floor area ${s.floorArea.toFixed(2)}`, value: ta - s.floorArea });
    // walls along the plan = perimeter (wall pieces split along an edge and in height: count each edge interval once)
    walls.examined++;
    // per height band (walls are split in height where the neighbour changes): each band runs the whole perimeter
    const band = new Map<string, Map<string, number>>();
    for (const f of surf) if (f.kind === 'wall' && f.edge) { const z = f.edge.z0.toFixed(3); const m = band.get(z) || band.set(z, new Map()).get(z)!; m.set(`${f.edge.ring}:${f.edge.index}:${f.edge.t0.toFixed(4)}`, f.edge.t1 - f.edge.t0); }
    // only the lowest band must run the whole perimeter (above a sloped top's low edge a band covers part of it)
    const low = band.size ? [...band.keys()].sort((a, b) => +a - +b)[0] : '';
    const lens = band.size ? [band.get(low)!].map((m) => [...m.values()].reduce((q, x) => q + x, 0)) : [surf.filter((f) => f.kind === 'wall').reduce((q, f) => q + planLen(f), 0)];
    const bad = lens.find((wl) => Math.abs(wl - s.perimeter) > Math.max(0.05, 0.005 * s.perimeter));
    if (bad != null) walls.violations.push({ spaceId: s.id, what: `walls along the plan ${bad.toFixed(2)} m vs perimeter ${s.perimeter.toFixed(2)} m (${band.size} height bands)`, value: bad - s.perimeter });
  }
  // volume, orientation, exterior, registration
  const floorSpaces = new Map<string, { s: Space; box: number[] }[]>();
  for (const s of sp) { const xs = s.rings[0].map((q) => q[0]), ys = s.rings[0].map((q) => q[1]); (floorSpaces.get(s.floorId) || floorSpaces.set(s.floorId, []).get(s.floorId)!).push({ s, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }); }
  const inside = (s: Space, q: P2) => G.pointInRing(q, s.rings[0]) && !s.rings.slice(1).some((h) => G.pointInRing(q, h));
  for (const s of sp) {
    vol.examined++;
    let V = 0; for (const f of s.surfaces) { const n = newell(f.vertices); V += (f.vertices[0][0] * n[0] + f.vertices[0][1] * n[1] + f.vertices[0][2] * n[2]) / 3; }
    if (!close(V, s.shellVolume)) vol.violations.push({ spaceId: s.id, what: `shell volume from surfaces ${V.toFixed(2)} vs ${s.shellVolume.toFixed(2)} m³`, value: V - s.shellVolume });
    for (const f of s.surfaces) {
      if (f.kind !== 'wall' || f.grossArea < 0.05) continue;
      const n = newell(f.vertices), L = Math.hypot(n[0], n[1]); if (L < 1e-9) continue;
      const u: P2 = [n[0] / L, n[1] / L], c = f.vertices.reduce((q, v) => [q[0] + v[0] / f.vertices.length, q[1] + v[1] / f.vertices.length] as P2, [0, 0] as P2);
      orient.examined++;
      const az = (Math.atan2(u[0], u[1]) * 180) / Math.PI, off = ((((f.azimuth - az) % 360) + 540) % 360) - 180;
      if (north === null) north = off;
      const dn = Math.abs(((((off - north) % 360) + 540) % 360) - 180);
      if (dn > angleTol) orient.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'azimuth does not match the wall normal', value: dn });
      else if (!inside(s, [c[0] - u[0] * 0.02, c[1] - u[1] * 0.02]) && inside(s, [c[0] + u[0] * 0.02, c[1] + u[1] * 0.02])) orient.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'normal points into the space' });
      if (f.boundary !== 'exterior' || s.category === 'outdoor') continue;
      ext.examined++;
      // a point just behind the wall, at the wall's mid-height: the space behind must span that height (a wall above a
      // lower neighbour's top is exterior)
      const q: P2 = [c[0] + u[0] * (maxWall - 0.02), c[1] + u[1] * (maxWall - 0.02)], zc = f.vertices.reduce((t, v) => t + v[2], 0) / f.vertices.length;
      // an outdoor space (balcony, terrace) behind it is outdoor air
      const o = (floorSpaces.get(s.floorId) || []).find((x) => x.s !== s && x.s.category !== 'outdoor' && zc > x.s.z0 + 0.01 && zc < topAt(x.s, q) - 0.01 && q[0] >= x.box[0] && q[0] <= x.box[2] && q[1] >= x.box[1] && q[1] <= x.box[3] && inside(x.s, q));
      if (o) ext.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'exterior wall with space ' + o.s.id + ' behind it' });
    }
    for (const f of s.surfaces) {
      if (f.kind === 'wall' || f.boundary !== 'interior' || !f.adjacentSpaceId) continue;
      const o = byId.get(f.adjacentSpaceId), t = o?.surfaces.find((g) => g.physicalId === f.physicalId && g.adjacentSpaceId === s.id); if (!o || !t) continue;
      reg.examined++;
      const z = (x: Surface) => x.vertices.reduce((a, v) => a + v[2], 0) / x.vertices.length;
      if (o.floorId === s.floorId) reg.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'slab between spaces of one storey' });
      else if (f.tilt % 180 === 0 && t.tilt % 180 === 0 && Math.abs(z(f) - z(t)) > 0.01) reg.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'slab twins at different levels', value: z(f) - z(t) });
      else if (!close(projArea(f), projArea(t))) reg.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'slab twins over different plan areas', value: projArea(f) - projArea(t) });
    }
  }
  const checks = [closure, recip, floor, top, walls, open, res, vol, orient, ext, reg];
  const ok = checks.every((c) => !c.violations.length);
  return { checks, ok, summary: checks.map((c) => `${c.name} ${c.examined - new Set(c.violations.map((v) => v.surfaceId || v.spaceId)).size}/${c.examined}`).join(' | ') };
}

// violations as Model Check findings (one group per invariant), naming rooms by number and name
export const THERMAL_TITLE: Record<string, string> = {
  closure: 'Room outline invalid or overlapping', reciprocity: 'Partition not matched on both sides', floor: 'Floor pieces do not add up',
  top: 'Ceiling or roof pieces do not add up', walls: 'Walls do not run the whole perimeter', openings: 'Openings larger than their wall',
  resolved: 'Boundary left unresolved', volume: 'Room shell not closed', orientation: 'Wall orientation inconsistent',
  exterior: 'External wall with a room behind it', registration: 'Slab not lined up between storeys',
};
// a reciprocity residue under 0.5 m2 (a wall piece under about 0.1 m at a junction, present on one face only) is shown as
// information: the invariant still counts it, the engineer is not asked to act on it
const RESIDUE_M2 = 0.5;
export function thermalFindings(p: Project, r = verifyThermal(p)) {
  const by = new Map(p.building.spaces.map((s) => [s.id, s] as const));
  const area = (sid?: string, fid?: string) => (sid && fid ? by.get(sid)?.surfaces.find((x) => x.id === fid)?.grossArea : undefined);
  return r.checks.flatMap((c) => c.violations.map((v) => { const s = v.spaceId ? by.get(v.spaceId) : undefined;
    const ar = c.name === 'reciprocity' ? area(v.spaceId, (v as any).surfaceId) : undefined;
    return { code: 'thermal-' + c.name, severity: (ar != null && ar < RESIDUE_M2 ? 'info' : 'warning') as 'info' | 'warning', floorId: s?.floorId, spaceIds: v.spaceId ? [v.spaceId] : [], text: `${s ? `${s.number} ${s.name}`.trim() + ': ' : ''}${v.what.replace(/\bS[0-9a-z]{6,}\b/g, (id) => { const o = by.get(id); return o ? `${o.number} ${o.name}`.trim() : 'another room'; })}` }; }));
}
