// Stage B: raw drawing entities, summarised for interpretation, and the sheet rendered as an image. The summary is what
// the AI may read about the drafting conventions (layer names and their entity counts, block names, short text samples);
// the image is sent only when the engineer allows AI to view rendered sheets. Both are produced on the device.
import type { P2, DrawingLayer } from '../types';
import * as G from '../geom';
import { type Prims, layerRoleByName } from '../arch/prims';
import type { Conventions, RenderTransform } from './types';
import { tableRows } from './schedules';
import { layerPairShare } from './conventions';

export interface RawSummary {
  layers: { name: string; nameRole: string; role: string; basis: string; lines: number; length: number; polys: number; arcs: number; texts: number; blocks: number; pairShare: number }[];
  blocks: { name: string; layer: string; count: number }[];
  texts: { layer: string; text: string }[];
}
export interface InterpretPrep { floorKey: string; file: string; summary: RawSummary; labels: { text: string; at: P2 }[]; tables: string[][]; extent: [number, number, number, number] }

export function rawSummary(P: Prims, conv: Conventions): RawSummary {
  const by = new Map<string, RawSummary['layers'][number]>();
  const L = (name: string) => { let x = by.get(name); if (!x) { const l = conv.layers.find((q) => q.name === name);
    x = { name, nameRole: layerRoleByName(name), role: l?.role || 'other', basis: l?.basis || 'none', lines: 0, length: 0, polys: 0, arcs: 0, texts: 0, blocks: 0, pairShare: Math.round((l?.pairShare || 0) * 100) / 100 }; by.set(name, x); } return x; };
  for (const s of P.segs) { const x = L(s.layer); x.lines++; x.length += G.dist(s.a, s.b); }
  for (const p of P.polys) L(p.layer).polys++;
  for (const a of P.arcs) L(a.layer).arcs++;
  for (const t of P.texts) L(t.layer).texts++;
  for (const i of P.inserts) L(i.layer).blocks++;
  const blocks = new Map<string, { name: string; layer: string; count: number }>();
  for (const i of P.inserts) { const k = i.name + '|' + i.layer, b = blocks.get(k); if (b) b.count++; else blocks.set(k, { name: i.name, layer: i.layer, count: 1 }); }
  // a few short texts per layer (labels, tags, notes): how the drawing writes room names and numbers
  const texts: RawSummary['texts'] = [], perLayer = new Map<string, number>();
  for (const t of P.texts) { const s = (t.text || '').replace(/\s+/g, ' ').trim(); if (!s || s.length > 40) continue; const n = perLayer.get(t.layer) || 0; if (n >= 6) continue; perLayer.set(t.layer, n + 1); texts.push({ layer: t.layer, text: s }); if (texts.length >= 150) break; }
  // the pair share the AI sees is measured for every layer with lines (conventions measure it only where they need it;
  // an unmeasured 0 would tell the AI a layer has no wall-like pairs)
  for (const x of by.values()) if (!x.pairShare && x.lines >= 4 && x.lines <= 20000) x.pairShare = Math.round(layerPairShare(P, x.name, x.length, conv.pref) * 100) / 100;
  return { layers: [...by.values()].map((x) => ({ ...x, length: Math.round(x.length * 10) / 10 })).sort((a, b) => b.length - a.length || b.texts - a.texts).slice(0, 120), blocks: [...blocks.values()].sort((a, b) => b.count - a.count).slice(0, 80), texts };
}

export function interpretPrep(P: Prims, conv: Conventions, file: string, floorKey: string, labels: { text: string; at: P2 }[]): InterpretPrep {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of P.segs) for (const p of [s.a, s.b]) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  // rows of three or more cells: tables the AI may read when code finds no schedule in them
  const tables = tableRows(P.texts).filter((r) => r.length >= 3).slice(0, 200).map((r) => r.map((c) => c.text.trim().slice(0, 40)));
  return { floorKey, file, summary: rawSummary(P, conv), labels: labels.slice(0, 400), tables, extent: [x0, y0, x1, y1] };
}

// the plan rendered for the AI's visual reading (browser worker only): wall-role layers dark and thick, other line work
// grey, room labels in their places. Long side at most `size` px. With a box, only that plan region is rendered (a
// targeted close-up at a higher resolution). Returns the image and the plan-to-pixel transform.
export async function renderSheet(d: DrawingLayer, roleOf: (layer: string) => string, labels: { text: string; at: P2 }[], size = 1568, box?: [number, number, number, number]): Promise<{ data: string; mediaType: 'image/jpeg'; transform: RenderTransform } | null> {
  const OC = (globalThis as any).OffscreenCanvas; if (!OC || !d.segs.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (box) [x0, y0, x1, y1] = box;
  else for (const s of d.segs) for (const p of [s.a, s.b]) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  const pad = box ? 0 : 1, W0 = x1 - x0 + 2 * pad, H0 = y1 - y0 + 2 * pad; if (!(W0 > 0 && H0 > 0)) return null;
  const s = size / Math.max(W0, H0), w = Math.max(64, Math.round(W0 * s)), h = Math.max(64, Math.round(H0 * s));
  const T: RenderTransform = { x0: x0 - pad, y1: y1 + pad, s, w, h };
  const cv = new OC(w, h), g = cv.getContext('2d'); if (!g) return null;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  const px = (p: P2): [number, number] => [(p[0] - T.x0) * s, (T.y1 - p[1]) * s];
  for (const pass of ['other', 'glazing', 'door', 'wall']) {
    g.beginPath();
    for (const q of d.segs) { const r = roleOf(q.layer), k = r === 'wall' || r === 'column' ? 'wall' : r === 'glazing' ? 'glazing' : r === 'door' ? 'door' : 'other'; if (k !== pass || r === 'annotation') continue;
      const a = px(q.a), b = px(q.b); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
    g.strokeStyle = pass === 'wall' ? '#000' : pass === 'glazing' ? '#1d4ed8' : pass === 'door' ? '#b45309' : '#9ca3af'; g.lineWidth = pass === 'wall' ? (s > 30 ? 3 : 2) : 1; g.stroke();
  }
  g.fillStyle = '#b91c1c'; g.font = `${Math.max(9, Math.min(14, Math.round(0.35 * s)))}px sans-serif`; g.textAlign = 'center';
  for (const l of labels) { const p = px(l.at); g.fillText(l.text.split('\n')[0].slice(0, 24), p[0], p[1]); }
  const blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
  const u8 = new Uint8Array(await blob.arrayBuffer()); let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return { data: btoa(bin), mediaType: 'image/jpeg', transform: T };
}

// Targeted close-ups (only where needed): the regions the AI said it could not read on the whole sheet, and, when the
// whole-sheet image draws the thinnest wall under 2.5 px, the places where the solver's decisions are closest (its
// alternatives) and rooms holding several identities. Each region is sized so the thinnest wall is about 4 px wide
// (8 to 40 m square), and at most `max` regions are returned, most important first. Plan coordinates.
export function detailRegions(o: { transform: RenderTransform; requested?: [number, number, number, number][]; evidence?: import('./types').FloorEvidence; solution?: { alternatives: { sep: string; delta: number }[] }; regions?: { at: P2; ids: number }[] }, max = 3): [number, number, number, number][] {
  const T = o.transform, ev = o.evidence;
  const tMin = ev?.conventions.modes.length ? Math.min(...ev.conventions.modes.map((m) => m.t)) : 0.1;
  const side = Math.max(8, Math.min(40, 1568 / Math.max(1, 4 / Math.max(0.05, tMin))));
  const pts: { at: P2; w: number }[] = [];
  for (const b of o.requested || []) pts.push({ at: [((b[0] + b[2]) / 2) / T.s + T.x0, T.y1 - ((b[1] + b[3]) / 2) / T.s], w: 10 });
  if (T.s * tMin < 2.5 && ev) {
    const ring = new Map([...ev.walls.map((w) => [w.id, w.ring] as const), ...ev.seps.map((x) => [x.id, x.ring] as const)]);
    for (const a of o.solution?.alternatives || []) { const r = ring.get(a.sep); if (r) { let cx = 0, cy = 0; for (const p of r) { cx += p[0]; cy += p[1]; } pts.push({ at: [cx / r.length, cy / r.length], w: 2 / (1 + a.delta) }); } }
    for (const r of o.regions || []) if (r.ids > 1) pts.push({ at: r.at, w: 1.5 });
  }
  pts.sort((a, b) => b.w - a.w);
  const out: [number, number, number, number][] = [], h = side / 2;
  for (const p of pts) {
    if (out.length >= max) break;
    if (out.some((b) => p.at[0] >= b[0] && p.at[0] <= b[2] && p.at[1] >= b[1] && p.at[1] <= b[3])) continue;
    out.push([p.at[0] - h, p.at[1] - h, p.at[0] + h, p.at[1] + h]);
  }
  return out;
}
