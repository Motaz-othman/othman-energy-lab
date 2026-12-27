// Phase A benchmark metrics: model (built from the drawing) against the manual take-off (ground truth JSON).
import type { Project, Space } from '../../../src/lib/bm/types';
export interface FoundOpening { at: [number, number]; type: string; width: number; area?: number }

export interface GT {
  file: string; method: string; unit: 'in' | 'mm' | 'm';
  rooms: { name: string; area_sf?: number; area_m2?: number; ext: Record<string, number> }[];
  outdoor: string[];
  openings: { type: 'window' | 'door' | 'opening'; at: [number, number]; width: number; external?: boolean; note?: string }[];
  adjacent: [string, string][];
  corrections: { op: 'split'; in: [number, number]; a: [number, number]; b: [number, number]; why: string }[];
}
export const SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const sector = (az: number) => SECTORS[Math.round((((az % 360) + 360) % 360) / 45) % 8];
const SF = 0.09290304;

export interface Metrics {
  rooms: { gt: number; detected: number; tp: number; precision: number; recall: number; merged: string[][]; missing: string[]; extra: string[] };
  area: { n: number; meanAbsPct: number; maxAbsPct: number; worst: string; totalModel: number; totalGt: number };
  volume: { n: number; meanAbsPct: number; maxAbsPct: number };
  extWall: { dir: string; gt: number; model: number; errPct: number }[];
  openings: { type: string; gt: number; found: number; recall: number; typeOk: number; widthMeanAbsPct: number; widthMaxAbsPct: number; areaErrPct: number; extra: number }[];
  placed: { type: string; gt: number; found: number; recall: number; typeOk: number; widthMeanAbsPct: number; widthMaxAbsPct: number; areaErrPct: number; extra: number }[];
  adjacency: { gt: number; model: number; tp: number; precision: number; recall: number };
  roof: { gt: number; model: number; errPct: number }; groundFloor: { gt: number; model: number; errPct: number }; exposedFloor: { gt: number; model: number };
  surfaces: { checked: number; missingExt: string[]; extraExt: string[]; unresolved: number };
}

export function measure(p: Project, openings: FoundOpening[], gt: GT, opts: { ftf: number; clear: number; windowH: number; doorH: number }): Metrics {
  const u = gt.unit === 'in' ? 0.0254 : gt.unit === 'mm' ? 0.001 : 1;
  const gtNames = new Set(gt.rooms.map((r) => r.name));
  const gtArea = (r: GT['rooms'][number]) => r.area_m2 ?? r.area_sf! * SF;
  const spaces = p.building.spaces;
  const namesOf = (s: Space): string[] => (gtNames.has(s.name) ? [s.name] : s.name.split(' / ').filter((n) => gtNames.has(n)));
  const pct = (m: number, g: number) => (g ? ((m - g) / g) * 100 : m ? 100 : 0);

  // rooms: a detected room is correct when it holds exactly one ground-truth room and its area is within 10 %
  const match = new Map<string, Space>(), merged: string[][] = [], extra: string[] = [];
  for (const s of spaces) {
    const n = namesOf(s);
    if (n.length === 1) { const g = gt.rooms.find((r) => r.name === n[0])!; if (Math.abs(pct(s.floorArea, gtArea(g))) <= 10) match.set(n[0], s); else extra.push(`${s.name} (${s.floorArea.toFixed(2)} m²)`); }
    else if (n.length > 1) merged.push(n);
    else extra.push(`${s.name || s.number} (${s.floorArea.toFixed(2)} m²)`);
  }
  const tp = match.size;
  const areaErr = [...match].map(([n, s]) => ({ n, e: pct(s.floorArea, gtArea(gt.rooms.find((r) => r.name === n)!)) }));
  const volErr = [...match].map(([n, s]) => pct(s.airVolume, gtArea(gt.rooms.find((r) => r.name === n)!) * opts.clear));
  const worst = areaErr.reduce((w, x) => (Math.abs(x.e) > Math.abs(w.e) ? x : w), { n: '-', e: 0 });

  // external walls by orientation (model: exterior wall surfaces; truth: room-side lengths × floor-to-floor)
  const extModel: Record<string, number> = {}, extGt: Record<string, number> = {};
  for (const s of spaces) for (const f of s.surfaces) if (f.kind === 'wall' && f.boundary === 'exterior') extModel[sector(f.azimuth)] = (extModel[sector(f.azimuth)] || 0) + f.grossArea;
  for (const r of gt.rooms) for (const [d, L] of Object.entries(r.ext)) extGt[d] = (extGt[d] || 0) + L * u * opts.ftf;
  const extWall = SECTORS.filter((d) => extGt[d] || extModel[d]).map((d) => ({ dir: d, gt: extGt[d] || 0, model: extModel[d] || 0, errPct: pct(extModel[d] || 0, extGt[d] || 0) }));

  // openings: located when an opening's centre lies within max(0.3 m, half the width) of the true centre.
  // Detection: the architectural list (window / door / opening). Model: openings placed on wall surfaces (window / door;
  // an opening without a leaf is modelled as a door), areas against truth width × the same default heights.
  const matchOps = (list: FoundOpening[], two: boolean) => {
    const used = new Set<number>();
    const found = gt.openings.map((o) => {
      const at = [o.at[0] * u, o.at[1] * u], w = o.width * u;
      let best = -1, bd = Infinity;
      list.forEach((d, i) => { if (used.has(i)) return; const dd = Math.hypot(d.at[0] - at[0], d.at[1] - at[1]); if (dd < bd) { bd = dd; best = i; } });
      if (best >= 0 && bd <= Math.max(0.3, w / 2)) { used.add(best); return { o, d: list[best], w }; }
      return { o, d: null as FoundOpening | null, w };
    });
    const tEq = (d: FoundOpening, t: string) => d.type === t || (t === 'opening' && d.type === 'passage');  // model name of a leafless opening
    void two;
    const H = (t: string) => (t === 'window' ? opts.windowH : opts.doorH);
    const r: Metrics['openings'] = (['window', 'door', 'opening'] as const).map((t) => {
      const L = found.filter((x) => x.o.type === t), F = L.filter((x) => x.d);
      const we = F.map((x) => pct(x.d!.width, x.w));
      const areaG = L.reduce((s, x) => s + x.w * H(t), 0), areaM = F.reduce((s, x) => s + (x.d!.area ?? x.d!.width * H(t)), 0);
      return { type: t, gt: L.length, found: F.length, recall: L.length ? F.length / L.length : 1, typeOk: F.filter((x) => tEq(x.d!, t)).length,
        widthMeanAbsPct: we.length ? we.reduce((s, e) => s + Math.abs(e), 0) / we.length : 0, widthMaxAbsPct: we.length ? Math.max(...we.map(Math.abs)) : 0,
        areaErrPct: pct(areaM, areaG), extra: 0 };
    });
    r.push({ type: 'not in truth', gt: 0, found: list.length - used.size, recall: 0, typeOk: 0, widthMeanAbsPct: 0, widthMaxAbsPct: 0, areaErrPct: 0, extra: list.length - used.size });
    return r;
  };
  const openingsM = matchOps(openings, false);
  // openings in the thermal model: once per opening (both sides of a partition carry the same id); an opening divided
  // between walls (pieces with the same source entity) is joined again, its centre the width-weighted mean
  const seen = new Map<string, FoundOpening>(), joined = new Map<string, FoundOpening & { m: number }>();
  for (const s of spaces) for (const f of s.surfaces) for (const o of f.openings) {
    if (seen.has(o.id) || !f.edge) continue;
    const ring = s.rings[f.edge.ring], a = ring[f.edge.index], b = ring[(f.edge.index + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = o.t0 + o.width / 2;
    const at: [number, number] = [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L];
    seen.set(o.id, { at, type: o.type, width: o.width, area: o.area });
    const k = o.source.file + '|' + o.source.entity, j = joined.get(k);
    if (!j) joined.set(k, { at, type: o.type, width: o.width, area: o.area, m: 1 });
    else { const W = j.width + o.width; j.at = [(j.at[0] * j.width + at[0] * o.width) / W, (j.at[1] * j.width + at[1] * o.width) / W]; j.width = W; j.area! += o.area; j.m++; }
  }
  const placedM = matchOps([...joined.values()], true);

  // adjacency (partitions) between rooms, by name
  const key = (a: string, b: string) => [a, b].sort().join(' | ');
  const truth = new Set(gt.adjacent.map(([a, b]) => key(a, b)));
  const model = new Set<string>();
  const byId = new Map(spaces.map((s) => [s.id, s]));
  for (const s of spaces) for (const f of s.surfaces) if (f.kind === 'wall' && f.boundary === 'interior' && f.adjacentSpaceId && f.grossArea > 0.05) {
    const A = namesOf(s), B = namesOf(byId.get(f.adjacentSpaceId)!);
    for (const a of A) for (const b of B) if (a !== b) model.add(key(a, b));
  }
  const adjTp = [...model].filter((k) => truth.has(k)).length;

  // roof, ground floor, exposed floor
  const sumK = (pred: (k: string, b: string) => boolean) => spaces.reduce((t, s) => t + s.surfaces.filter((f) => pred(f.kind, f.boundary)).reduce((q, f) => q + f.grossArea, 0), 0);
  const gtTotal = gt.rooms.reduce((t, r) => t + gtArea(r), 0);
  const roofM = sumK((k, b) => k === 'roof' || (k === 'ceiling' && b === 'exterior')), groundM = sumK((k, b) => k === 'floor' && b === 'ground'), expM = sumK((k, b) => k === 'floor' && b === 'exterior');

  // surface classification on correctly detected rooms: outdoor-facing orientations
  const missingExt: string[] = [], extraExt: string[] = [];
  for (const [n, s] of match) {
    const g = gt.rooms.find((r) => r.name === n)!;
    const m = new Set(s.surfaces.filter((f) => f.kind === 'wall' && f.boundary === 'exterior' && f.grossArea > 0.1).map((f) => sector(f.azimuth)));
    for (const d of Object.keys(g.ext)) if (!m.has(d)) missingExt.push(`${n} ${d}`);
    for (const d of m) if (!(d in g.ext)) extraExt.push(`${n} ${d}`);
  }
  const unresolved = spaces.reduce((t, s) => t + s.surfaces.filter((f) => f.boundary === 'unresolved').length, 0);

  return {
    rooms: { gt: gt.rooms.length, detected: spaces.length, tp, precision: spaces.length ? tp / spaces.length : 0, recall: tp / gt.rooms.length, merged, missing: gt.rooms.filter((r) => !match.has(r.name) && !merged.some((m) => m.includes(r.name))).map((r) => r.name), extra },
    area: { n: areaErr.length, meanAbsPct: mean(areaErr.map((x) => Math.abs(x.e))), maxAbsPct: Math.max(0, ...areaErr.map((x) => Math.abs(x.e))), worst: `${worst.n} ${worst.e.toFixed(2)} %`, totalModel: spaces.reduce((t, s) => t + s.floorArea, 0), totalGt: gtTotal },
    volume: { n: volErr.length, meanAbsPct: mean(volErr.map(Math.abs)), maxAbsPct: Math.max(0, ...volErr.map(Math.abs)) },
    extWall, openings: openingsM, placed: placedM,
    adjacency: { gt: truth.size, model: model.size, tp: adjTp, precision: model.size ? adjTp / model.size : 0, recall: truth.size ? adjTp / truth.size : 1 },
    roof: { gt: gtTotal, model: roofM, errPct: pct(roofM, gtTotal) }, groundFloor: { gt: gtTotal, model: groundM, errPct: pct(groundM, gtTotal) }, exposedFloor: { gt: 0, model: expM },
    surfaces: { checked: match.size, missingExt, extraExt, unresolved },
  };
}
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
