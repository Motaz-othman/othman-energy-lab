// What a detected area is, once the floor has been read (engine v2, all drawing formats):
//  1. A shower, a tub niche or a cubicle belongs to its bathroom. Glass screens, door swings and tray edges are no walls:
//     the bathroom is filled up to the real walls and takes the slivers those lines had cut off. Shafts stay (solid
//     walls on every side, or a label), and so does a space with a name or a room number of its own.
//  (Then no white area is left inside a room: arch/fillspace.ts.)
//  2. An outdoor area is no room. Only walls make a room: an area whose long side is a loose line (paving, landscape,
//     floor outline) with nothing beyond it is outdoors. It is taken out only when several signs agree; otherwise it
//     stays, is marked, and the engineer decides.
// The rules work on the rooms, the wall bodies and the openings of a floor, so a floor solved again gets them again.
import * as G from '../geom';
import type { ArchBody, ArchFloor, ArchOpening, P2, RawImport, RawOpening, RawRoom, SpaceRule } from '../types';
import { classifySpace } from '../classify';
import { nameRoom } from './naming';
import { wallBetween } from './edit';
import { geomOn } from './geomflags';
import { fillRooms } from './fillspace';

const CELL = 0.04, POCKET = 3.3, WITH_COUNTER = 5.5, MIN_WALL = 0.06;
const SANITARY = /san(r|it)|plumb.*fix|\bp-?fixt|fixt.*plumb|toilet|lavator|\bwc\b|water.?closet|wash.?basin|bidet|urinal/i;
const GLASS = /glaz|glass|curtain|\(boundary\)|\(glazed|\(door across\)/i;
const SCREEN = /shower|enclosure|cubicle|screen/i;
export const SHAFT = /\b(shaft|riser|duct|void|lift|elevator|chute|flue|ahu|fcu)\b/i;

type Prims = { segs?: { a: P2; b: P2; layer: string }[]; polys?: { pts: P2[]; layer: string }[]; inserts?: { name: string; layer: string; box?: P2[] }[] };
// where sanitary fixtures are drawn (by layer or block name), one point per 0.4 m: all the rules keep of the linework
export function sanitaryPoints(P: Prims): P2[] {
  const seen = new Map<string, P2>(), put = (p: P2) => { const k = Math.round(p[0] / 0.4) + ',' + Math.round(p[1] / 0.4); if (!seen.has(k)) seen.set(k, p); };
  const memo = new Map<string, boolean>(), is = (s: string) => { let v = memo.get(s); if (v === undefined) memo.set(s, v = SANITARY.test(s)); return v; };
  for (const s of P.segs || []) if (is(s.layer)) put([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]);
  for (const p of P.polys || []) if (is(p.layer) && p.pts.length) put(p.pts.reduce((t, q) => [t[0] + q[0] / p.pts.length, t[1] + q[1] / p.pts.length] as P2, [0, 0] as P2));
  for (const i of P.inserts || []) if (i.box && (is(i.name) || is(i.layer))) put([(i.box[0][0] + i.box[2][0]) / 2, (i.box[0][1] + i.box[2][1]) / 2]);
  return [...seen.values()];
}

export type Box = [number, number, number, number];
export const boxOf = (r: P2[]): Box => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of r) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); } return [a, b, c, d]; };
export const hit = (a: Box, b: Box, m = 0) => a[0] <= b[2] + m && b[0] <= a[2] + m && a[1] <= b[3] + m && b[1] <= a[3] + m;
export const rings = (r: { ring: P2[]; holes?: P2[][] }) => [r.ring, ...(r.holes || [])];
const thick = (b: ArchBody) => b.thickness ?? (2 * Math.abs(G.signedArea(b.ring))) / Math.max(G.perimeter(b.ring), 1e-6);

export interface Ctx { rooms: RawRoom[]; box: Map<RawRoom, Box>; walls: { ring: P2[]; box: Box }[]; openings: ArchOpening[]; roomAt: (p: P2) => RawRoom | undefined }
export function context(rooms: RawRoom[], arch: ArchFloor): Ctx {
  const box = new Map(rooms.map((r) => [r, boxOf(r.ring)] as const));
  const walls = arch.bodies.filter((b) => b.kind !== 'closure' && b.ring.length >= 3 && !GLASS.test(b.layer) && thick(b) >= MIN_WALL).map((b) => ({ ring: b.ring, box: boxOf(b.ring) }));
  const roomAt = (p: P2) => rooms.find((r) => { const b = box.get(r)!; return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && G.pointInRings(p, rings(r)); });
  return { rooms, box, walls, openings: arch.openings, roomAt };
}
// the rooms on the two sides of an opening
function sides(c: Ctx, o: ArchOpening): [RawRoom | undefined, RawRoom | undefined] {
  const u = G.unit(G.sub(o.b, o.a)), n: P2 = [-u[1], u[0]], m: P2 = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
  const look = (k: number) => { for (const d of [0.1, 0.2, 0.3, 0.45]) { const r = c.roomAt(G.add(m, G.mul(n, k * (o.thickness / 2 + d)))); if (r) return r; } return undefined; };
  return [look(1), look(-1)];
}

export const pattern = (s?: string) => (s || '').replace(/\d+/g, '9').replace(/[A-Z]+/gi, 'A');
export const isNamed = (r: RawRoom) => !!r.name && /[A-Za-z؀-ۿ]{3}/.test(r.name);
export const names = (r: RawRoom) => (r.labels || []).filter((l) => l.kind === 'name').map((l) => l.text).join(' ') || r.name || '';

// how a drawing numbers its rooms: the usual form of the numbers of its named rooms (door and finish tags look different)
export function numberForm(rooms: RawRoom[]): string | undefined {
  const forms = new Map<string, number>(), n = new Map<string, number>(); for (const r of rooms) if (r.number) n.set(r.number, (n.get(r.number) || 0) + 1);
  for (const r of rooms) if (isNamed(r) && r.number && n.get(r.number) === 1) { const p = pattern(r.number).replace(/A$/, ''); forms.set(p, (forms.get(p) || 0) + 1); }
  return [...forms].sort((a, b) => b[1] - a[1])[0]?.[0];
}
export interface RuleResult { rooms: RawRoom[]; openings: RawOpening[]; arch: ArchFloor; findings: RawImport['findings'] }
export function applySpaceRules(rooms0: RawRoom[], openings: RawOpening[], arch0: ArchFloor, segs: { a: P2; b: P2 }[] = []): RuleResult {
  const same: RuleResult = { rooms: rooms0, openings, arch: arch0, findings: [] };
  if (!geomOn('spaceRules')) return same;
  same.arch = { ...arch0, rules: [] };
  if (!rooms0.length) return same;
  const rules: SpaceRule[] = [], findings: RawImport['findings'] = [];
  const a = joinShowers(rooms0, arch0, rules);
  // taking one area out can show that the one behind it lies open too
  let b = a; for (let n = -1, i = 0; n !== b.length && i < 4; i++) { n = b.length; for (let k = rules.length - 1; k >= 0; k--) if (rules[k].kind === 'maybe-outdoor') rules.splice(k, 1); b = outdoorAreas(b, arch0, segs, rules, findings); }
  if (geomOn('fillWhite')) b = fillRooms(b, arch0, segs, rules);
  if (!rules.length) return same;
  const joined = rules.filter((r) => r.kind === 'shower');
  if (joined.length) findings.push({ severity: 'info', code: 'shower-joined', message: `${joined.length} shower area${joined.length > 1 ? 's' : ''} joined with the bathroom (glass screens and door swings are not walls).`, source: { file: arch0.file, entity: '-' }, resolved: 'auto' });
  const filled = rules.filter((r) => r.kind === 'filled');
  if (filled.length) findings.push({ severity: 'info', code: 'white-filled', message: `${filled.length} column${filled.length > 1 ? 's' : ''}, boxed corners or small unnamed recesses (${filled.reduce((t, r) => t + r.area, 0).toFixed(1)} m²) are counted in their rooms: room areas are gross of them.`, source: { file: arch0.file, entity: '-' }, resolved: 'auto' });
  // openings that no longer stand in a boundary (the shower door) go; so do those of an area that is no room
  const changed = b.filter((r) => !rooms0.includes(r)), deep = (p: P2) => changed.some((r) => G.pointInRings(p, rings(r)) && !rings(r).some((g) => g.some((q, i) => G.distToSeg(p, q, g[(i + 1) % g.length]) < 0.05)));
  const keepO = arch0.openings.filter((o) => !deep([(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2]));
  const byRef = new Map(b.map((r) => [r.ref.entity, r] as const));
  const archRooms = arch0.rooms.filter((r) => byRef.has('arch:' + r.id)).map((r) => { const q = byRef.get('arch:' + r.id)!; return rooms0.includes(q) ? r : { ...r, ring: q.ring, holes: q.holes || [], labels: q.labels || [] }; });
  for (const r of b) if (rules.some((x) => x.kind === 'shaft' && x.room === r.ref.entity)) archRooms.push({ id: r.ref.entity.slice(5), ring: r.ring, holes: [], labels: [], columns: [] });
  return { rooms: b, openings: openings.filter((o) => !deep(o.at)), arch: { ...arch0, openings: keepO, rooms: archRooms, rules }, findings };
}

// ---------- 1. showers ----------
function joinShowers(rooms0: RawRoom[], arch: ArchFloor, rules: SpaceRule[]): RawRoom[] {
  let rooms = rooms0;
  const area = (r: RawRoom) => G.ringsArea(rings(r)), fx = arch.fixtures || [];
  const fixtures = (r: RawRoom) => { const b = boxOf(r.ring); return fx.filter((p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && G.pointInRings(p, rings(r))).length; };
  const isBath = (r: RawRoom) => { const A = area(r); if (A < 1 || A > 40) return false;
    if (isNamed(r)) { const k = classifySpace(names(r)); if (k.matched?.includes('toilet') || (/\bwash/i.test(names(r)) && fixtures(r) >= 2)) return true; if (k.cat.id !== 'other') return false; }
    return A <= 16 && A >= 1.2 && fixtures(r) >= (A <= POCKET ? 1 : 2); };
  const baths = rooms.filter(isBath).map((r) => ({ key: r.ref.entity, rank: (isNamed(r) ? 100 : 0) + area(r) })).sort((a, b) => b.rank - a.rank).map((x) => x.key);
  const form = numberForm(rooms);
  const gone = new Set<string>();
  for (const key of baths) {
    if (gone.has(key)) continue;
    for (let pass = 0; pass < 8; pass++) {
      const bath = rooms.find((r) => r.ref.entity === key); if (!bath) break;
      const c = context(rooms, arch), doors = c.openings.filter((o) => o.type !== 'window').map((o) => ({ o, s: sides(c, o) }));
      const own = (r: RawRoom) => isNamed(r) || SHAFT.test(names(r)) || (!!r.number && !!form && r.number !== bath.number && pattern(r.number).replace(/A$/, '') === form && rooms.filter((x) => x.number === r.number).length === 1);
      const elsewhere = (r: RawRoom) => doors.some((d) => d.s.includes(r) && d.s.some((x) => x && x !== r && x !== bath && (area(x) > POCKET || isNamed(x))));
      const loose = new Set(rooms.filter((r) => r !== bath && hit(c.box.get(r)!, c.box.get(bath)!, 2.6) && area(r) <= POCKET && !own(r) && !elsewhere(r)));
      // the rest of the same walled cell: unnamed pieces of any size that only lines cut off
      const cell = new Set(rooms.filter((r) => r !== bath && hit(c.box.get(r)!, c.box.get(bath)!, 0.3) && area(r) <= 9 && !own(r) && !doors.some((d) => d.s.includes(r) && d.s.some((x) => x && x !== r && x !== bath && !loose.has(x)))));
      const next = arch.bodies.length ? fill(c, bath, new Set([...cell, ...loose]), true) || fill(c, bath, loose) : adjoin(bath, loose);
      const walled = next ? null : walledShower(c, bath, loose, doors, area);
      for (const r of cell) if (next) loose.add(r);
      const got = next || walled; if (!got) break;
      const takes = [...loose].filter((r) => G.mpArea(G.mpIntersect(G.mpFromRings(rings(r)), got.mp)) > 0.5 * area(r));
      const main = G.mpRings(got.mp).sort((p, q) => G.ringsArea(q) - G.ringsArea(p))[0];
      const made: RawRoom = { ...bath, ring: G.cleanRing(main[0], 2e-3), holes: main.slice(1).filter((h) => Math.abs(G.signedArea(h)) > 0.02).map((h) => G.cleanRing(h, 2e-3, false)), labels: [...(bath.labels || []), ...takes.flatMap((r) => r.labels || []).filter((l) => l.kind === 'size')] };
      if (G.selfIntersects(made.ring) || area(made) < area(bath) + 0.2) break;
      if (made.labels?.length && bath.labels) { const keep = { number: bath.number, name: bath.name, labelRef: bath.labelRef }; nameRoom(made); Object.assign(made, keep); }
      for (const r of takes) gone.add(r.ref.entity);
      rules.push({ kind: 'shower', room: key, area: area(made) - area(bath), ring: got.ring });
      // a sliver cut by the filled area keeps only what is left of it, if that is still a space
      rooms = rooms.filter((r) => !takes.includes(r)).flatMap((r) => { if (r === bath) return [made]; if (!loose.has(r)) return [r];
        const left = G.mpDiff(G.mpFromRings(rings(r)), got.mp); if (area(r) - G.mpArea(left) < 0.01) return [r];
        const big = G.mpRings(left).sort((p, q) => G.ringsArea(q) - G.ringsArea(p))[0]; return big && G.ringsArea(big) >= 0.3 ? [{ ...r, ring: big[0], holes: big.slice(1) }] : []; });
    }
  }
  // small areas with only a line between them and the bathroom that were not joined: the engineer is asked
  for (const key of baths) { const bath = rooms.find((r) => r.ref.entity === key); if (!bath) continue; const bb = boxOf(bath.ring);
    for (const r of rooms) { if (r === bath || r.maybeShower || isBath(r) || isNamed(r) || SHAFT.test(names(r)) || !hit(boxOf(r.ring), bb, 0.1)) continue; const A = area(r); if (A < 0.5 || A > POCKET || !G.mpOffset(G.mpFromRings(rings(r)), -0.3).length) continue;
      if (wallBetween(bath.ring, r.ring, MIN_WALL).reduce((t, q) => t + G.dist(q[0], q[1]), 0) < 0.55) continue;
      rules.push({ kind: 'maybe-shower', room: r.ref.entity, area: A, ring: r.ring }); rooms = rooms.map((x) => (x === r ? { ...r, maybeShower: bath.ref.file + '|' + bath.ref.entity } : x)); } }
  return rooms;
}
type Got = { mp: G.MP; ring: P2[] } | null;
// a drawing read by its wall faces (no wall bodies): a small unnamed area with only a line between it and the bathroom
function adjoin(bath: RawRoom, loose: Set<RawRoom>): Got {
  for (const r of loose) { const qs = wallBetween(bath.ring, r.ring, MIN_WALL), L = qs.reduce((t, q) => t + G.dist(q[0], q[1]), 0), A = G.ringsArea(rings(r)); if (L < 0.55 || A < 0.4 || !G.mpOffset(G.mpFromRings(rings(r)), -0.3).length) continue;
    const u = G.mpUnion([G.mpFromRings(rings(bath)), G.mpFromRings(rings(r)), ...qs.map((q) => G.mpFromRings([q]))]); if (G.mpRings(u).length === 1) return { mp: u, ring: r.ring }; }
  return null;
}
// real walls all round and its only door opens into the bathroom (a shower or a WC cubicle); lines inside it are no walls
function walledShower(c: Ctx, bath: RawRoom, loose: Set<RawRoom>, doors: { o: ArchOpening; s: [RawRoom | undefined, RawRoom | undefined] }[], area: (r: RawRoom) => number): Got {
  for (const r of loose) { const mine = doors.filter((d) => d.s.includes(r) && d.s.includes(bath)); if (!mine.length || area(r) < 0.4) continue;
    const rest = new Set([...loose].filter((x) => x !== r)), whole = c.walls.length ? fill(c, r, rest, true) : null, mp = whole?.mp || G.mpFromRings(rings(r)), A = G.mpArea(mp); if (A < 0.5 || A > 3.05 || !G.mpOffset(mp, -0.3).length) continue;
    const inside = [r, ...[...rest].filter((x) => G.mpArea(G.mpIntersect(mp, G.mpFromRings(rings(x)))) > 0.5 * area(x))];
    if (doors.some((d) => d.s.some((x) => x && inside.includes(x)) && d.s.some((x) => x && x !== bath && !inside.includes(x)))) continue;
    const ring = G.mpRings(mp)[0][0], u = G.mpUnion([G.mpFromRings(rings(bath)), mp, ...wallBetween(bath.ring, ring, 0.3).map((q) => G.mpFromRings([q]))]); if (G.mpRings(u).length === 1) return { mp: u, ring }; }
  return null;
}
// (a shower is up to 3.3 m²; together with the strip under a wash counter up to 5.5 m² where walls close it all round)
// fill from the bathroom over everything that is not a wall, a window, a door or another room; what is wide enough to
// stand in, lies open to the bathroom and is otherwise closed by walls is its shower
// whole: the bathroom is everything inside its walls, when nothing else has a claim to a part of it
function fill(c: Ctx, bath: RawRoom, loose: Set<RawRoom>, whole = false): Got {
  const bb = c.box.get(bath)!, m = 2.4, x0 = bb[0] - m, y0 = bb[1] - m, W = Math.ceil((bb[2] - bb[0] + 2 * m) / CELL), H = Math.ceil((bb[3] - bb[1] + 2 * m) / CELL), view: Box = [x0, y0, x0 + W * CELL, y0 + H * CELL];
  if (W * H > 400000) return null;
  const g = new Uint8Array(W * H);   // 0 free, 1 wall, 2 other room, 3 bathroom, 4 opening
  const paint = (rs: P2[][], v: number, only0 = false) => { const b = boxOf(rs[0]), j0 = Math.max(0, Math.floor((b[1] - y0) / CELL)), j1 = Math.min(H - 1, Math.ceil((b[3] - y0) / CELL));
    for (let j = j0; j <= j1; j++) { const y = y0 + (j + 0.5) * CELL, xs: number[] = []; for (const r of rs) for (let i = 0, k = r.length - 1; i < r.length; k = i++) { const p = r[k], q = r[i]; if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + ((y - p[1]) * (q[0] - p[0])) / (q[1] - p[1])); }
      xs.sort((a, b) => a - b); for (let s = 0; s + 1 < xs.length; s += 2) for (let i = Math.max(0, Math.ceil((xs[s] - x0) / CELL - 0.5)); i < W && x0 + (i + 0.5) * CELL <= xs[s + 1]; i++) if (!only0 || !g[j * W + i]) g[j * W + i] = v; } };
  const near = c.walls.filter((w) => hit(w.box, view));
  for (const w of near) paint([w.ring], 1);
  // a gap that leads nowhere known is a gap in the drawing, not a way into the shower
  const inSet = (r?: RawRoom) => !!r && (r === bath || loose.has(r));
  for (const o of c.openings) { if (!hit(boxOf([o.a, o.b]), view) || (!o.closed && (() => { const s = sides(c, o); return s.includes(bath) || (inSet(s[0]) && inSet(s[1])); })()) || o.thickness < MIN_WALL || SCREEN.test(o.basis + ' ' + o.symbols.join(' '))) continue;
    const d = G.sub(o.b, o.a), u = G.unit(d), n: P2 = [-u[1], u[0]], h = o.thickness / 2, e = 0.03, A = G.sub(o.a, G.mul(u, e)), B = G.add(o.b, G.mul(u, e)), q: P2[] = [G.add(A, G.mul(n, h)), G.sub(A, G.mul(n, h)), G.sub(B, G.mul(n, h)), G.add(B, G.mul(n, h))]; if (hit(boxOf(q), view)) paint([q], 4); }
  const others = c.rooms.filter((r) => r !== bath && !loose.has(r) && hit(c.box.get(r)!, view));
  for (const r of others) paint(rings(r), 2);
  paint(rings(bath), 3);
  // reached cells
  const seen = new Uint8Array(W * H), st: number[] = []; for (let i = 0; i < g.length; i++) if (g[i] === 3) { seen[i] = 1; st.push(i); }
  while (st.length) { const i = st.pop()!, x = i % W; for (const k of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (k >= 0 && k < g.length && !seen[k] && !g[k]) { seen[k] = 1; st.push(k); } }
  const outline = (cells: number[], cap: number): Got => {
    const poly: G.MP[] = [], grow = 1.5 * CELL; const row = new Map<number, number[]>(); for (const i of cells) { const y = (i / W) | 0; (row.get(y) || row.set(y, []).get(y)!).push(i % W); }
    for (const [y, xs] of row) { xs.sort((a, b) => a - b); for (let a = 0; a < xs.length;) { let b = a; while (b + 1 < xs.length && xs[b + 1] === xs[b] + 1) b++; const X0 = x0 + xs[a] * CELL - grow, X1 = x0 + (xs[b] + 1) * CELL + grow, Y0 = y0 + y * CELL - grow, Y1 = y0 + (y + 1) * CELL + grow; poly.push(G.mpFromRings([[[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]]])); a = b + 1; } }
    // the walls and the other rooms give the exact outline; the strip left by the screen is closed
    const solid = G.mpUnion([...near.map((w) => G.mpFromRings([w.ring])), ...others.map((r) => G.mpFromRings(rings(r)))]), base = G.mpFromRings(rings(bath));
    let u = G.mpUnion([base, G.mpDiff(G.mpUnion(poly), solid)]);
    u = G.mpDiff(G.mpOffset(G.mpOffset(u, 0.07), -0.07), solid);
    u = G.mpUnion([base, G.mpOffset(G.mpOffset(u, -0.05), 0.05)]);
    const parts = G.mpRings(u).filter((p) => G.ringsArea(p) > 0.05); if (parts.length !== 1) return null;
    const mp = G.mpFromRings(parts[0].filter((r, i) => !i || Math.abs(G.signedArea(r)) > 0.02)), gain = G.mpArea(G.mpDiff(mp, base)); if (gain < 0.2 || gain > cap) return null;
    const only = G.mpRings(G.mpDiff(mp, base)).sort((p, q) => G.ringsArea(q) - G.ringsArea(p))[0];
    return { mp, ring: only[0] };
  };
  if (whole) { const cells: number[] = []; let link = 0, side = 0; for (let i = 0; i < g.length; i++) if (seen[i]) { const x = i % W, y = (i / W) | 0; if (x < 2 || y < 2 || x > W - 3 || y > H - 3) return null; if (g[i] !== 3) cells.push(i);
      for (const k of [i - 1, i + 1, i - W, i + W]) if (!seen[k]) { side++; if (g[k] === 2 && g[i] === 0) link++; } }
    const A = cells.length * CELL * CELL; if (A < 0.3 || A > 9 || link * CELL > 0.5 || link > 0.15 * side) return null;
    return outline(cells, 9.5); }
  // opening by a disc of 0.5 m: what is left is wide enough to stand in (bathroom cells count, a shower opens onto them)
  const R = 6, disc: [number, number][] = []; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= R * R + 1) disc.push([x, y]);
  const wide = new Uint8Array(W * H), free = (i: number) => seen[i] === 1 && g[i] === 0;
  for (let j = R; j < H - R; j++) for (let i = R; i < W - R; i++) { const k = j * W + i; if (!free(k)) continue; if (disc.every(([x, y]) => free(k + y * W + x))) for (const [x, y] of disc) wide[k + y * W + x] = 1; }
  // give the corners back
  for (let t = 0; t < 4; t++) { const add: number[] = []; for (let i = W; i < g.length - W; i++) if (!wide[i] && free(i) && (wide[i - 1] || wide[i + 1] || wide[i - W] || wide[i + W])) add.push(i); for (const i of add) wide[i] = 1; }
  const lab = new Uint8Array(W * H);
  for (let s = 0; s < g.length; s++) { if (!wide[s] || lab[s]) continue;
    const cells: number[] = [s]; lab[s] = 1; let edge = false; for (let q = 0; q < cells.length; q++) { const i = cells[q], x = i % W, y = (i / W) | 0; if (x < 2 || y < 2 || x > W - 3 || y > H - 3) edge = true; for (const k of [i - 1, i + 1, i - W, i + W]) if (k >= 0 && k < g.length && wide[k] && !lab[k]) { lab[k] = 1; cells.push(k); } }
    const A = cells.length * CELL * CELL;
    if (edge || A < 0.45 || A > WITH_COUNTER) continue;
    // its perimeter: towards the bathroom, on walls, or open to something else
    const look = (i: number, dx: number, dy: number) => { for (let t = 1; t <= 4; t++) { const v = g[i + t * (dx + dy * W)]; if (v === 3 || v === 1 || v === 4) return v; if (v === 2) return t <= 1 ? 2 : 1; } return 0; };
    let toBath = 0, wall = 0, open = 0;
    for (const i of cells) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (wide[i + dx + dy * W]) continue; const v = look(i, dx, dy); if (v === 3) toBath++; else if (v === 1 || v === 4) wall++; else open++; }
    if (toBath * CELL < 0.55 || wall < (A > POCKET ? 0.85 : 0.6) * (wall + open)) continue;
    const got = outline(cells, WITH_COUNTER + 0.3); if (got) return got;
  }
  return null;
}

// ---------- 2. outdoor areas ----------
function outdoorAreas(rooms: RawRoom[], arch: ArchFloor, segs: { a: P2; b: P2 }[], rules: SpaceRule[], findings: RawImport['findings']): RawRoom[] {
  const c = context(rooms, arch), faces = !arch.bodies.length; if (faces && !segs.length) return rooms;
  const glass = arch.bodies.filter((b) => b.kind !== 'closure' && b.ring.length >= 3 && !/\(boundary\)/.test(b.layer) && GLASS.test(b.layer)).map((b) => ({ ring: b.ring, box: boxOf(b.ring) }));
  // spatial index (2 m tiles) of what can stand behind a side
  const T = 2, tile = new Map<string, number[]>(), put = (b: Box, id: number) => { for (let x = Math.floor(b[0] / T); x <= Math.floor(b[2] / T); x++) for (let y = Math.floor(b[1] / T); y <= Math.floor(b[3] / T); y++) { const k = x + ',' + y; (tile.get(k) || tile.set(k, []).get(k)!).push(id); } };
  type Item = { k: 'wall' | 'room' | 'open' | 'seg'; ring?: P2[]; rs?: P2[][]; a?: P2; b?: P2; t?: number; r?: RawRoom; box: Box }; const items: Item[] = [];
  const add = (i: Item) => { put(i.box, items.length); items.push(i); };
  for (const w of [...c.walls, ...glass]) add({ k: 'wall', ring: w.ring, box: w.box });
  for (const r of rooms) add({ k: 'room', rs: rings(r), r, box: c.box.get(r)! });
  // (a gap without a door or a window in it is no wall)
  for (const o of arch.openings) { if (o.type === 'opening' && o.width > 1.2) continue; const b = boxOf([o.a, o.b]), m = o.thickness / 2 + 0.1; add({ k: 'open', a: o.a, b: o.b, t: m, box: [b[0] - m, b[1] - m, b[2] + m, b[3] + m] }); }
  if (faces) for (const s of segs) if (G.dist(s.a, s.b) > 0.3) add({ k: 'seg', a: s.a, b: s.b, box: boxOf([s.a, s.b]) });
  const at = (p: P2, self: RawRoom, dir: P2, prev: P2): boolean => { for (const i of tile.get(Math.floor(p[0] / T) + ',' + Math.floor(p[1] / T)) || []) { const x = items[i]; if (x.r === self || p[0] < x.box[0] - 0.05 || p[0] > x.box[2] + 0.05 || p[1] < x.box[1] - 0.05 || p[1] > x.box[3] + 0.05) continue;
    if (x.k === 'wall' ? G.pointInRing(p, x.ring!) : x.k === 'room' ? G.pointInRings(p, x.rs!) : x.k === 'open' ? G.distToSeg(p, x.a!, x.b!) <= x.t! : (Math.abs(G.dot(G.unit(G.sub(x.b!, x.a!)), dir)) < 0.05 && crosses(prev, p, x.a!, x.b!))) return true; } return false; };
  // only a drawing that names its rooms shows that an area without a name is none
  const form = numberForm(rooms), names5 = rooms.filter(isNamed).length >= 5, numbered = (r: RawRoom) => !!r.number && (!form || pattern(r.number).replace(/A$/, '') === form) && rooms.filter((x) => x.number === r.number).length === 1;
  const out: RawRoom[] = [];
  for (const r of rooms) {
    const A = G.ringsArea(rings(r)), ring = G.signedArea(r.ring) > 0 ? r.ring : [...r.ring].reverse(); let per = 0, open = 0;
    for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length], L = G.dist(p, q); if (L < 0.02) continue; per += L; const u = G.unit(G.sub(q, p)), n: P2 = [u[1], -u[0]], N = Math.max(1, Math.round(L / 0.2)), base: P2 = p;
      for (let k = 0; k < N; k++) { const s = G.add(base, G.mul(u, ((k + 0.5) * L) / N)); let back = false, prev = G.add(s, G.mul(n, 0.04)) as P2;
        for (let d = 0.04; d <= 0.55 && !back; d += 0.05) { const x = G.add(s, G.mul(n, d)) as P2; back = at(x, r, n, prev); prev = x; }
        // nothing behind it for 6 m: the line faces the open
        for (let d = 0.7; d <= 6 && !back; d += 0.15) { const x = G.add(s, G.mul(n, d)) as P2; back = !faces && at(x, r, n, prev); prev = x; }
        if (!back) open += L / N; } }
    const share = open / per, txt = names(r), k = isNamed(r) ? classifySpace(txt) : null, cat = k?.cat.id;
    // a name that cannot be this area's (a toilet of 250 m²) was written for a neighbour
    const stray = !!k && !!cat && ['toilet', 'storage', 'shaft', 'electrical', 'stair'].includes(cat) && A > 80;
    if (cat === 'outdoor' || cat === 'parking') { out.push(r); continue; }
    const named = !!k && !stray;
    const facing = new Set<RawRoom>(); if (!named) for (const o of arch.openings) if (o.type === 'window') { const s = sides(c, o); if (s[0] && s[1] && s[0] !== s[1] && s.includes(r)) facing.add(s[0] === r ? s[1]! : s[0]!); }
    const long = open >= Math.max(A < 12 ? 0.8 : 2.5, 0.2 * per);
    const signs = [long, share >= 0.4, stray, facing.size >= 1, !numbered(r) && !r.name].filter(Boolean).length;
    if (long && !named && !(numbered(r) && !stray) && names5 && signs >= 2) { rules.push({ kind: 'outdoor', room: r.ref.entity, area: A, ring: r.ring, holes: r.holes, share });
      findings.push({ severity: 'info', code: 'outdoor-area', message: `An area of ${A.toFixed(1)} m² is outdoors (${Math.round(share * 100)} % of its outline is not a wall and faces the open): it is not a room.`, source: { file: arch.file, entity: r.ref.entity }, resolved: 'auto' }); continue; }
    if ((long && share >= (named ? 0.5 : 0.25)) || (facing.size >= 2 && A >= 12)) { const why = long ? `${open.toFixed(1)} m of its outline has no wall` : `windows of ${facing.size} rooms look into it`; rules.push({ kind: 'maybe-outdoor', room: r.ref.entity, area: A, ring: r.ring, why, share }); out.push({ ...r, maybeOutdoor: { why, indoorName: named } }); continue; }
    out.push(r);
  }
  return out;
}
const crosses = (p: P2, q: P2, a: P2, b: P2) => { const s = (o: P2, u: P2, v: P2) => G.cross(G.sub(u, o), G.sub(v, o)); return s(p, q, a) * s(p, q, b) <= 0 && s(a, b, p) * s(a, b, q) <= 0; };
