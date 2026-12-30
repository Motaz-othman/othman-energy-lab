// Thermal model invariants: checks any built project against identities that must hold whatever the drawing was, so the
// thermal layer can be measured without an answer key. Each check counts the cases it examined and lists violations.
//   closure       every space polygon is a valid ring with positive area; spaces of one floor do not overlap
//   reciprocity   an interior surface has one twin: the other space, same physical id, equal area, opposite normal
//   floor         the floor pieces of a space add up to its floor area (ground + over other spaces + exposed)
//   top           the ceiling/roof pieces of a space, projected, add up to its floor area
//   walls         a space's wall surfaces add up, along the plan, to its perimeter
//   openings      the openings of a surface fit in it and net = gross - openings
//   resolved      no surface left 'unresolved'
import type { Project, Space, Surface } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import * as G from '../geom';

export interface Check { name: string; examined: number; violations: { spaceId?: string; surfaceId?: string; what: string; value?: number }[] }
export interface ThermalReport { checks: Check[]; ok: boolean; summary: string }

const AREA_TOL = 0.005, ABS_TOL = 0.02;   // 0.5 % or 0.02 m2
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(ABS_TOL, AREA_TOL * Math.max(Math.abs(a), Math.abs(b)));
const projArea = (s: Surface) => { const v = s.vertices; let a = 0; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
const planLen = (s: Surface) => { let L = 0; const v = s.vertices; for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length]; if (Math.abs(p[2] - q[2]) < 1e-6) L = Math.max(L, Math.hypot(q[0] - p[0], q[1] - p[1])); } return L; };

export function verifyThermal(p: Project, maxWall = DEFAULT_SETTINGS.maxWall, angleTol = DEFAULT_SETTINGS.angleTolDeg): ThermalReport {   // the builder's matching tolerances
  const sp = p.building.spaces, byId = new Map(sp.map((s) => [s.id, s] as const));
  const mk = (name: string): Check => ({ name, examined: 0, violations: [] });
  const closure = mk('closure'), recip = mk('reciprocity'), floor = mk('floor'), top = mk('top'), walls = mk('walls'), open = mk('openings'), res = mk('resolved');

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
      else if (!close(f.netArea, f.grossArea - oa)) open.violations.push({ spaceId: s.id, surfaceId: f.id, what: 'net area is not gross minus openings', value: f.netArea - (f.grossArea - oa) });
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
  const checks = [closure, recip, floor, top, walls, open, res];
  const ok = checks.every((c) => !c.violations.length);
  return { checks, ok, summary: checks.map((c) => `${c.name} ${c.examined - new Set(c.violations.map((v) => v.surfaceId || v.spaceId)).size}/${c.examined}`).join(' | ') };
}
