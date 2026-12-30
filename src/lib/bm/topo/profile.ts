// Drafting profile of one drawing (v2 engine, Phase 1): how this project draws walls, openings and room labels, derived
// from the drawing itself. It is evidence for interpretation (room-number formats, which layers carry walls, how doors are
// drawn), compact context for AI investigation, and the key for caching and controlled learning across sheets of the same
// project. It holds no coordinates or geometry: only counts, names and measured conventions.
import type { ArchFloor, ArchLayer } from '../types';
import type { Prims } from '../arch/detect';
import { isRoomNo } from '../classify';

export interface DraftingProfile {
  units: string;
  layers: { name: string; role: ArchLayer['role']; basis: ArchLayer['basis']; length: number }[];   // drawn length in m, longest first
  wallThickness: { t: number; share: number }[];
  numbers: { shape: string; count: number; examples: string[] }[];   // room-number formats (digits as 9, letters as A)
  nameLayers: string[];                                                // layers carrying room names or numbers
  tagHeight: number | null;                                            // median text height of room numbers (m)
  doors: { swings: number; blocks: { name: string; count: number }[]; byBasis: Record<string, number> };
  glazing: { lines: number; blocks: { name: string; count: number }[] };
  openings: Record<string, number>;                                    // openings found, by type
}

export const shapeOf = (t: string) => t.toUpperCase().replace(/\d/g, '9').replace(/[A-Z]/g, 'A');

export function draftingProfile(P: Prims, arch: ArchFloor): DraftingProfile {
  const role = (l: string) => arch.layers.find((x) => x.name === l)?.role || 'other';
  const nums = new Map<string, { count: number; examples: string[] }>(), nameLayers = new Map<string, number>(), heights: number[] = [];
  for (const t of P.texts) {
    const first = (t.text || '').split(/\r?\n|\\P/)[0].trim();
    if (!first || !isRoomNo(first) || role(t.layer) === 'annotation' && !/iden|room|name|area|space|text|txt/i.test(t.layer)) continue;
    if (/dim|axis|grid|level/i.test(t.layer)) continue;
    const k = shapeOf(first), e = nums.get(k) || { count: 0, examples: [] };
    e.count++; if (e.examples.length < 3 && !e.examples.includes(first)) e.examples.push(first); nums.set(k, e);
    nameLayers.set(t.layer, (nameLayers.get(t.layer) || 0) + 1); if (t.h > 0) heights.push(t.h);
  }
  heights.sort((a, b) => a - b);
  const count = (names: string[]) => { const m = new Map<string, number>(); for (const n of names) m.set(n, (m.get(n) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, c]) => ({ name, count: c })); };
  const byType: Record<string, number> = {}, byBasis: Record<string, number> = {};
  for (const o of arch.openings) { byType[o.type] = (byType[o.type] || 0) + 1; if (o.type === 'door') byBasis[o.basis] = (byBasis[o.basis] || 0) + 1; }
  return {
    units: arch.units,
    layers: arch.layers.filter((l) => l.length > 0 || l.role !== 'other').sort((a, b) => b.length - a.length).slice(0, 40).map((l) => ({ name: l.name, role: l.role, basis: l.basis, length: +l.length.toFixed(1) })),
    wallThickness: arch.thicknesses.map((m) => ({ t: +m.t.toFixed(3), share: +m.share.toFixed(3) })),
    numbers: [...nums].sort((a, b) => b[1].count - a[1].count).slice(0, 12).map(([shape, v]) => ({ shape, ...v })),
    nameLayers: [...nameLayers].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n),
    tagHeight: heights.length ? +heights[Math.floor(heights.length / 2)].toFixed(3) : null,
    doors: { swings: P.arcs.filter((a) => role(a.layer) === 'door').length, blocks: count(P.inserts.filter((i) => role(i.layer) === 'door' || /door|^dr/i.test(i.name)).map((i) => i.name)), byBasis },
    glazing: { lines: P.segs.filter((s) => role(s.layer) === 'glazing').length, blocks: count(P.inserts.filter((i) => role(i.layer) === 'glazing' || /win|wdw|glaz/i.test(i.name)).map((i) => i.name)) },
    openings: byType,
  };
}
