// A model can hold two sets of spaces on one storey: the rooms, and department or area-plan zones laid over them. Read
// together they count the same floor twice. The sets are told apart by their numbering: the zones are the smaller set,
// numbered another way, and most of their area lies on rooms of the larger one.
import * as G from './geom';
import type { RawRoom, Finding } from './types';

const family = (n?: string) => (n || '').trim().replace(/\d+/g, '9').toUpperCase();
const poly = (r: RawRoom) => G.mpFromRings([r.ring, ...(r.holes || [])]);

export function dropZones(rooms: RawRoom[], floorName: (key: string) => string): { rooms: RawRoom[]; findings: Omit<Finding, 'id'>[] } {
  const findings: Omit<Finding, 'id'>[] = [], drop = new Set<RawRoom>();
  for (const key of new Set(rooms.map((r) => r.floorKey))) {
    const on = rooms.filter((r) => r.floorKey === key), fam = new Map<string, RawRoom[]>();
    for (const r of on) { const k = family(r.number); if (!k) continue; const l = fam.get(k); if (l) l.push(r); else fam.set(k, [r]); }
    const sets = [...fam.values()].sort((a, b) => b.length - a.length), main = sets[0]; if (!main || main.length < 5) continue;
    for (const z of sets.slice(1)) {
      if (z.length < 2 || z.length > main.length / 2) continue;
      const level = (a: RawRoom, b: RawRoom) => a.z0 === undefined || b.z0 === undefined || Math.abs(a.z0 - b.z0) < 0.5;
      let area = 0, over = 0;
      for (const r of z) { const P = poly(r), under = main.filter((m) => level(r, m)); area += G.mpArea(P); if (under.length) over += G.mpArea(G.mpIntersect(P, G.mpUnion(under.map(poly)))); }
      if (over < 0.5 * area) continue;
      z.forEach((r) => drop.add(r));
      findings.push({ severity: 'warning', code: 'zone-spaces', floorKeys: [key], message: `${floorName(key)}: ${z.length} department zones (${z.slice(0, 4).map((r) => `${r.number} ${r.name || ''}`.trim()).join(', ')}${z.length > 4 ? ', …' : ''}; ${area.toFixed(0)} m²) lie over the ${main.length} numbered rooms and were left out, so the floor is not counted twice. ${(area - over).toFixed(0)} m² of them is not covered by a room.` } as Omit<Finding, 'id'>);
    }
  }
  return { rooms: drop.size ? rooms.filter((r) => !drop.has(r)) : rooms, findings };
}
