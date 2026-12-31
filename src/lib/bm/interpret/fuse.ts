// Stage G: the shared evidence model of one floor. Vector interpretation (wall bodies, openings, closures, labels), the
// line-work candidates v1 discards, the drafting conventions, the AI's reading of the rendered sheet and the stated areas
// of schedules and size tags all become weighted, referenced evidence on the same candidates. AI evidence never adds
// geometry: a wall the AI sees supports the drawn candidate it lies on; a pair of rooms the AI reads as open or separated
// weighs the solver's choice between candidates that exist in the drawing.
import type { P2, ArchLayer } from '../types';
import * as G from '../geom';
import { type Prims, type PText, sizeArea } from '../arch/prims';
import { isRoomNo } from '../classify';
import type { LabelReader } from '../arch/labelread';
import type { VectorResult } from '../arch/vector';
import type { AiVisual, Conventions, EvItem, FloorEvidence, ScheduleEntry, SepCand, TLabel, WallCand } from './types';

export interface FuseInput { file: string; floorKey: string; P: Prims; conv: Conventions; vec: VectorResult; lab: LabelReader; lines: WallCand[]; visual?: AiVisual; schedule?: ScheduleEntry[] }

const r3 = (p: P2): P2 => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];
const rr = (r: P2[]) => G.cleanRing(r.map(r3), 1e-5);

// evidence for a wall body read from the drawing: how its layer was identified, and whether its thickness is one of the
// drawing's wall thicknesses
export function bodyEvidence(layer: ArchLayer | undefined, thickness: number | undefined, conv: Conventions): EvItem[] {
  const ev: EvItem[] = [];
  const basis = layer?.basis;
  if (layer?.role === 'wall') ev.push(basis === 'name' ? { source: 'convention', note: `wall layer by its name (${layer.name})`, weight: 4 }
    : basis === 'ai' ? { source: 'ai-convention', note: `wall layer by the AI's reading of the conventions, confirmed by its paired lines (${layer.name})`, weight: 3 }
    : { source: 'convention', note: `wall layer by its parallel-line pattern (${layer?.name})`, weight: 2.5 });
  else ev.push({ source: 'vector', note: `wall-like outline on layer ${layer?.name || '?'}`, weight: 2 });
  if (basis === 'name' && conv.ai?.applied.some((a) => a.startsWith(layer!.name + ': wall'))) ev.push({ source: 'ai-convention', note: 'the AI reads this layer as walls too', weight: 0.5 });
  if (thickness != null && conv.modes.length) {
    const tMin = Math.min(...conv.modes.map((m) => m.t));
    if (conv.modes.some((m) => Math.abs(thickness - m.t) <= Math.max(0.015, m.t * 0.06))) ev.push({ source: 'vector', note: `${thickness.toFixed(3)} m thick: one of the drawing's wall thicknesses`, weight: 1 });
    else if (thickness < 0.5 * tMin) ev.push({ source: 'vector', note: `${thickness.toFixed(3)} m thick: under half the thinnest wall thickness of the drawing`, weight: -1.5 });
  }
  return ev;
}

export function fuseEvidence(x: FuseInput): FloorEvidence {
  const { P, conv, vec, lab } = x;
  const layerOf = new Map(conv.layers.map((l) => [l.name, l] as const));
  // ---- walls and columns (vector) + line-work candidates ----
  const walls: WallCand[] = [];
  for (const b of vec.bodies) {
    if (b.kind === 'closure') continue;
    if (b.kind === 'column') { walls.push({ id: b.id, kind: 'column', ring: rr(b.ring), layer: b.layer, refs: b.refs, ev: [{ source: 'vector', note: 'column', weight: 6 }], status: 'candidate' }); continue; }
    walls.push({ id: b.id, kind: 'wall', ring: rr(b.ring), layer: b.layer, refs: b.refs, thickness: b.thickness, ev: bodyEvidence(layerOf.get(b.layer), b.thickness, conv), status: 'candidate' });
  }
  walls.push(...x.lines.map((c) => ({ ...c, ring: rr(c.ring) })));
  // ---- openings and closures ----
  const seps: SepCand[] = [], sepOfOpening: Record<string, string> = {}, external: string[] = [];
  vec.closures.forEach((q, ci) => {
    const op = vec.openings[vec.closureOf[ci]];
    const kind: SepCand['kind'] = op.type === 'door' ? 'door' : op.type === 'window' ? 'window' : op.basis === 'cased opening (jamb marks)' ? 'cased' : 'opening';
    if (vec.external.has(op.id)) external.push(op.id);
    const ev: EvItem = kind === 'door' || kind === 'window' ? { source: 'vector', note: op.basis, weight: 2 }
      : kind === 'cased' ? { source: 'vector', note: op.basis, weight: 1 }
      : vec.external.has(op.id) ? { source: 'vector', note: 'gap in an external wall', weight: 1 }
      // an unnamed recess open across most of its front onto one larger named room is evidence for an alcove of that room
      : vec.alcove.has(ci) ? { source: 'vector', note: 'alcove of a named room (open across most of its front)', weight: -0.5 }
      // a gap of doorway width is a doorway even without a symbol; a wider one is evidence of an open-plan link
      : op.width <= 1.6 ? { source: 'vector', note: `doorway-wide gap (${op.width.toFixed(2)} m) without a symbol`, weight: 1 }
      : { source: 'vector', note: `${op.width.toFixed(2)} m gap without a door or window symbol`, weight: -(0.25 + 0.25 * Math.min(op.width, 4)) };
    const id = 'C' + (ci + 1); sepOfOpening[op.id] = id;
    seps.push({ id, kind, ring: rr(q), ev: [{ ...ev, ref: op.id }], opening: op.id, why: op.basis });
  });
  for (const b of vec.bodies) if (b.kind === 'closure' && !/^C\d/.test(b.id))
    seps.push({ id: b.id, kind: b.layer === '(glazed partition)' ? 'glazed' : b.layer === '(door across)' ? 'leaf' : 'door', ring: rr(b.ring), ev: [{ source: 'vector', note: b.layer, weight: 2, ref: b.refs[0] }], why: b.layer });

  // ---- labels: one identity per room ----
  const ext = (t: PText): P2[] => { const ls = t.text.trim().split(/\r?\n/), h = t.h > 0 ? t.h : 0.25, w = 0.6 * h * Math.max(...ls.map((l) => l.length)), y0 = t.at[1] - (ls.length - 1) * 1.5 * h - 0.2 * h;
    return [[t.at[0] - 0.5 * w, y0], [t.at[0] + w, y0], [t.at[0] + w, t.at[1] + h], [t.at[0] - 0.5 * w, t.at[1] + h]]; };
  // a room number, and a name written near a number (within 1.5 m) is that number's; a name without a number is its own
  // identity, shared only with the same text written within 3 m (one label written twice)
  const rt = lab.roomTags(), byRef = new Map(P.texts.map((t) => [t.ref, t] as const));
  const labels: TLabel[] = rt.map((t) => { const pt = byRef.get(t.ref); return { id: t.ref, at: t.at, text: '#' + t.text, box: pt ? ext(pt) : undefined, room: true }; });
  const tagRef = new Set(rt.map((t) => t.ref)), byText = new Map<string, string>();
  for (const t of rt) byText.set(t.text.trim().toUpperCase(), '#' + t.text);
  for (const t of lab.labelText) { if (!lab.isName(t) || tagRef.has(t.ref)) continue;
    const first = t.text.trim().split(/\r?\n/)[0].trim();
    let id = isRoomNo(first) ? '#' + first : '', bd = 1.5;
    if (!id) for (const g of rt) { const d = lab.blockDist(t, g.at); if (d < bd) { bd = d; id = '#' + g.text; } }
    if (!id) { const u = t.text.trim().toUpperCase(), twin = labels.find((l) => l.text.startsWith(u + '@') && G.dist(l.at, t.at) <= 3); id = twin ? twin.text : u + '@' + t.ref; }
    labels.push({ id: t.ref, at: t.at, text: id, box: ext(t), room: true });
    const k = t.text.trim().toUpperCase(); if (!byText.has(k)) byText.set(k, id); const f1 = first.toUpperCase(); if (!byText.has(f1)) byText.set(f1, id); }
  const identity = (s: string) => byText.get(s.trim().toUpperCase()) || byText.get(s.trim().split(/\r?\n/)[0].trim().toUpperCase());

  // ---- stated areas: a size or area tag beside a room tag (within 2.5 m, the nearest), then schedules (preferred) ----
  const areas: FloorEvidence['areas'] = [];
  const sizes = P.texts.filter((t) => t.text && (layerOf.get(t.layer)?.role || 'other') !== 'furniture' && lab.isSize(t.text)).map((t) => ({ t, a: sizeArea(t.text) })).filter((z): z is { t: PText; a: number } => !!z.a);
  for (const g of rt) { let b: { d: number; a: number; ref: string } | null = null;
    for (const z of sizes) { const d = G.dist(z.t.at, g.at); if (d <= 2.5 && (!b || d < b.d)) b = { d, a: z.a, ref: z.t.ref }; }
    if (b && !areas.some((a) => a.identity === '#' + g.text)) areas.push({ identity: '#' + g.text, area: b.a, source: 'size-tag', ref: b.ref }); }
  for (const s of x.schedule || []) { if (!(s.area && s.area > 0)) continue; const id = '#' + s.number; if (!labels.some((l) => l.text === id)) continue;
    const k = areas.findIndex((a) => a.identity === id); const e = { identity: id, area: s.area, source: s.source, ref: s.ref } as const;
    if (k >= 0) areas[k] = e; else areas.push(e); }

  // ---- the AI's reading of the rendered sheet ----
  const pairs: FloorEvidence['pairs'] = [];
  if (x.visual) {
    const T = x.visual.transform, toPlan = (q: [number, number]): P2 => [q[0] / T.s + T.x0, T.y1 - q[1] / T.s];
    for (const [list, separate] of [[x.visual.open, false], [x.visual.separate, true]] as const)
      for (const p of list) { const a = identity(p.labels[0]), b = identity(p.labels[1]); if (a && b && a !== b) pairs.push({ a, b, separate, w: Math.min(1, Math.max(0, p.confidence)) * 1.2, source: 'ai-visual' }); }
    // a candidate lying along a wall the AI sees on the sheet is supported by it (within 6 px or 0.3 m, parallel within 15°)
    const vw = x.visual.walls.map((w) => ({ a: toPlan(w.a), b: toPlan(w.b), c: Math.min(1, Math.max(0, w.confidence)) })).filter((w) => G.dist(w.a, w.b) > 0.3);
    const tol = Math.max(0.3, 6 / T.s);
    for (const c of walls) {
      if (c.kind === 'column' || c.status !== 'candidate') continue;
      const ax = axisOf(c.ring); if (!ax || ax.L < 0.5) continue;
      const u = G.unit(G.sub(ax.b, ax.a)); let hit = 0, conf = 0;
      for (let k = 1; k <= 5; k++) { const p = G.add(ax.a, G.mul(G.sub(ax.b, ax.a), k / 6));
        for (const w of vw) { const d = G.unit(G.sub(w.b, w.a)); if (Math.abs(G.cross(u, d)) > Math.sin(Math.PI / 12)) continue;
          if (segDist(p, w.a, w.b) <= tol) { hit++; conf = Math.max(conf, w.c); break; } } }
      if (hit >= 3) c.ev.push({ source: 'ai-visual', note: 'drawn as a wall on the rendered sheet (AI reading)', weight: 1.5 * conf });
    }
  }
  return { v: 1, floorKey: x.floorKey, file: x.file, conventions: conv, walls, seps, openings: vec.openings, sepOfOpening, external, labels,
    labelTexts: lab.judged(P.texts), tags: rt, leaderMoved: [], areas, pairs, ...(x.visual ? { visual: x.visual } : {}), ...(x.schedule?.length ? { schedule: x.schedule } : {}) };
}

// the centre line of a wall-like ring: its longest edge moved onto the ring's middle
export function axisOf(r: P2[]): { a: P2; b: P2; L: number } | null {
  if (r.length < 3) return null;
  let k = 0, L = 0; for (let i = 0; i < r.length; i++) { const d = G.dist(r[i], r[(i + 1) % r.length]); if (d > L) { L = d; k = i; } }
  const a = r[k], b = r[(k + 1) % r.length], u = G.unit(G.sub(b, a)), n: P2 = [-u[1], u[0]], c = G.centroid(r), off = G.dot(G.sub(c, a), n);
  return { a: G.add(a, G.mul(n, off)), b: G.add(b, G.mul(n, off)), L };
}
function segDist(p: P2, a: P2, b: P2) { const ab = G.sub(b, a), L2 = G.dot(ab, ab); const t = L2 ? Math.max(0, Math.min(1, G.dot(G.sub(p, a), ab) / L2)) : 0; return G.dist(p, G.add(a, G.mul(ab, t))); }
