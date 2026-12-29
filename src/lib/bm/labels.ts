// Room labels on the plan: room numbers at a constant screen size, placed in priority order (selected, hovered, then
// larger rooms) and suppressed where they would overlap another label or not fit inside their room at the current zoom.
// Zooming in reveals more labels progressively. Names and properties are shown for the selected and hovered room only.
import type { P2 } from './types';
import { centroid, pointInRings } from './geom';

export interface LabelAnchor { id: string; text: string; at: P2; w: number; h: number; area: number }

// A point inside the room for its label: the area centroid when it lies inside, otherwise the middle of the widest
// interior span on the horizontal line through the centroid (L, U and courtyard shapes).
export function labelPoint(rings: P2[][]): P2 {
  const r = rings[0]; if (!r?.length) return [0, 0];
  const c = centroid(r);
  if (pointInRings(c, rings)) return c;
  const y = c[1], xs: number[] = [];
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[j], [x2, y2] = ring[i];
    if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
  }
  xs.sort((a, b) => a - b);
  let best: P2 | null = null, bw = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > bw) { bw = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y]; }
  return best || r[0];
}

export function anchorsFor(spaces: { id: string; number?: string; rings: P2[][]; floorArea: number }[]): LabelAnchor[] {
  return spaces.map((s) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of s.rings[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { id: s.id, text: s.number || '', at: labelPoint(s.rings), w: x1 - x0, h: y1 - y0, area: s.floorArea };
  });
}

// view: [x0, y0, x1, y1] in plan coordinates; k: plan metres per screen pixel; fontPx: label size on screen
export function placeLabels(anchors: LabelAnchor[], view: [number, number, number, number], k: number, opts: { fontPx?: number; pinned?: (string | null | undefined)[]; max?: number } = {}): LabelAnchor[] {
  const fs = (opts.fontPx ?? 11) * k, h = fs * 1.15, pad = 3 * k;
  const pinned = (opts.pinned || []).filter(Boolean) as string[];
  const rank = (a: LabelAnchor) => { const i = pinned.indexOf(a.id); return i < 0 ? pinned.length : i; };
  const inView = anchors.filter((a) => a.text && a.at[0] >= view[0] - fs * 4 && a.at[0] <= view[2] + fs * 4 && a.at[1] >= view[1] - fs && a.at[1] <= view[3] + fs);
  inView.sort((a, b) => rank(a) - rank(b) || b.area - a.area || (a.id < b.id ? -1 : 1));
  const cell = Math.max(fs * 6, 1e-9), grid = new Map<string, [number, number, number, number][]>(), out: LabelAnchor[] = [];
  const max = opts.max ?? 2000;
  for (const a of inView) {
    if (out.length >= max) break;
    const w = fs * 0.6 * a.text.length + pad, isPinned = rank(a) < pinned.length;
    // a label wider or taller than its room on screen would cover the walls: shown again when zoomed in
    if (!isPinned && (a.w < w * 0.9 || a.h < h * 0.9)) continue;
    const box: [number, number, number, number] = [a.at[0] - w / 2, a.at[1] - h / 2, a.at[0] + w / 2, a.at[1] + h / 2];
    const cx0 = Math.floor(box[0] / cell), cx1 = Math.floor(box[2] / cell), cy0 = Math.floor(box[1] / cell), cy1 = Math.floor(box[3] / cell);
    let hit = false;
    for (let cx = cx0; cx <= cx1 && !hit; cx++) for (let cy = cy0; cy <= cy1 && !hit; cy++)
      for (const b of grid.get(cx + ',' + cy) || []) if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) { hit = true; break; }
    if (hit && !isPinned) continue;
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const key = cx + ',' + cy; const l = grid.get(key); if (l) l.push(box); else grid.set(key, [box]); }
    out.push(a);
  }
  return out;
}
