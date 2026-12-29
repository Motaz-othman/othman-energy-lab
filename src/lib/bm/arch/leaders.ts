// Room labels placed outside their room with a leader line. Where a room is too small for its tag (WCs, lockers, risers)
// drafters write the tag beside it, often in a corridor or a neighbouring room, and draw a line from the tag to the room.
// Reading such a tag where it is written puts it in the wrong room: two tags in one room, the real room left unnamed.
//
// The rule is geometric, not project-specific: a label group is a room-number tag, its frame (a small closed rectangle
// around it, when drawn) and the name lines written directly above it. An open line on an annotation or room-name layer
// that starts at the group (within about two text heights of its box) and ends well away from it is a leader; the group is
// read where the leader ends. Lines that are part of a closed frame, dimension, grid or level lines are never leaders.
import type { P2 } from '../types';

export interface LText { at: P2; text: string; h: number; layer: string; ref: string }
export interface LSeg { a: P2; b: P2; layer: string }
export interface LTag { at: P2; text: string; ref: string }
export interface LeaderMove { tag: string; ref: string; from: P2; to: P2; moved: string[]; path: P2[] }
// where each moved text is read: the whole group at the leader end, name lines kept above the tag in their order
export function movedPositions(moves: LeaderMove[], texts: { ref: string; at: P2 }[]): Map<string, P2> {
  const out = new Map<string, P2>(), byRef = new Map(texts.map((t) => [t.ref, t.at]));
  for (const m of moves) {
    out.set(m.ref, m.to);
    m.moved.filter((r) => r !== m.ref).sort((a, b) => (byRef.get(a)?.[1] ?? 0) - (byRef.get(b)?.[1] ?? 0)).forEach((r, i) => out.set(r, [m.to[0], m.to[1] + 0.01 * (i + 1)]));
  }
  return out;
}

type Box = [number, number, number, number];
const key = (p: P2) => Math.round(p[0] * 100) + ',' + Math.round(p[1] * 100);
const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const boxDist = (p: P2, b: Box) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[2]), Math.max(b[1] - p[1], 0, p[1] - b[3]));
const grow = (b: Box, d: number): Box => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
const inBox = (p: P2, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];

// segments joined end to end into chains; a chain is closed when its two ends meet
function chains(segs: LSeg[]): { pts: P2[]; closed: boolean }[] {
  const at = new Map<string, number[]>();
  segs.forEach((s, i) => { for (const p of [s.a, s.b]) { const k = key(p); at.set(k, [...(at.get(k) || []), i]); } });
  const used = new Uint8Array(segs.length), out: { pts: P2[]; closed: boolean }[] = [];
  const walk = (start: number) => {
    const pts: P2[] = [segs[start].a, segs[start].b]; used[start] = 1;
    for (const dir of [1, 0]) {
      for (;;) {
        const end = dir ? pts[pts.length - 1] : pts[0], nb = (at.get(key(end)) || []).filter((j) => !used[j]);
        if ((at.get(key(end)) || []).length !== 2 || nb.length !== 1) break;   // stop at a branch or a free end
        const s = segs[nb[0]]; used[nb[0]] = 1; const next = key(s.a) === key(end) ? s.b : s.a;
        if (dir) pts.push(next); else pts.unshift(next);
      }
    }
    return { pts, closed: pts.length > 3 && key(pts[0]) === key(pts[pts.length - 1]) };
  };
  segs.forEach((_, i) => { if (!used[i]) out.push(walk(i)); });
  return out;
}

export function followLeaders(tags: LTag[], texts: LText[], segs: LSeg[], o: { annotation: (layer: string) => boolean }): LeaderMove[] {
  const cand = segs.filter((s) => o.annotation(s.layer) && !/dim|grid|axis|level|sect|elev|match/i.test(s.layer) && dist(s.a, s.b) > 0.005);
  const ch = chains(cand);
  const frames = ch.filter((c) => c.closed).map((c) => {
    const xs = c.pts.map((p) => p[0]), ys = c.pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as Box;
  }).filter((b) => b[2] - b[0] < 4 && b[3] - b[1] < 1.5);
  const open = ch.filter((c) => !c.closed && c.pts.length >= 2);
  const textOf = new Map(texts.map((t) => [t.ref, t]));
  const moves: LeaderMove[] = [];
  const takenLeader = new Set<number>();
  // the label group of each tag: its frame (or a box from the text size) and the name lines directly above it
  const groups = tags.map((t) => {
    const tt = textOf.get(t.ref), h = tt?.h || 0.2;
    const frame = frames.find((b) => inBox(t.at, grow(b, 0.02)));
    const box: Box = frame || [t.at[0] - 0.2 * h, t.at[1] - 0.3 * h, t.at[0] + Math.max(3, t.text.length) * 0.9 * h, t.at[1] + 1.2 * h];
    const w = box[2] - box[0];
    const tagRefs = new Set(tags.map((u) => u.ref));
    const names = texts.filter((n) => !tagRefs.has(n.ref) && /[A-Za-z]{2}/.test(n.text) && n.at[1] >= box[1] - 0.01 && n.at[1] <= box[3] + 5 * h
      && n.at[0] >= box[0] - 0.6 * w && n.at[0] <= box[2] + 0.3 * w && !tags.some((u) => u !== t && u.at[1] > box[3] && u.at[1] < n.at[1] && Math.abs(u.at[0] - t.at[0]) < w));
    const top = Math.max(box[3], ...names.map((n) => n.at[1] + n.h));
    return { t, h, box: [Math.min(box[0], ...names.map((n) => n.at[0])), box[1], box[2], top] as Box, names };
  });
  for (const g of groups) {
    const reach = Math.max(0.35, 2 * g.h);
    let best = -1, bd = reach, far: P2 | null = null, path: P2[] = [];
    open.forEach((c, i) => {
      if (takenLeader.has(i)) return;
      const e0 = c.pts[0], e1 = c.pts[c.pts.length - 1];
      for (const [s, e] of [[e0, e1], [e1, e0]] as [P2, P2][]) {
        const d = boxDist(s, g.box);
        // the far end must lie clearly outside the group, and the line must not start at another group closer to it
        if (d < bd && boxDist(e, g.box) > Math.max(0.8, 4 * g.h) && !groups.some((o2) => o2 !== g && boxDist(s, o2.box) < d - 1e-6)) { bd = d; best = i; far = e; path = e === e1 ? c.pts : [...c.pts].reverse(); }
      }
    });
    if (best < 0 || !far) continue;
    takenLeader.add(best);
    moves.push({ tag: g.t.text, ref: g.t.ref, from: g.t.at, to: far, moved: [g.t.ref, ...g.names.map((n) => n.ref)], path });
  }
  return moves;
}

// a leader may end on a line or in a sliver that is not a room (a lift car outline, a duct cavity): the label is read at the
// nearest point that is inside a room, around the end first (up to 0.5 m), then back along the leader (up to 1 m)
export function settleMoves(moves: LeaderMove[], inside: (p: P2) => boolean): LeaderMove[] {
  return moves.map((m) => {
    if (inside(m.to)) return m;
    for (let r = 0.05; r <= 0.5 + 1e-9; r += 0.05) for (let k = 0; k < 16; k++) {
      const p: P2 = [m.to[0] + r * Math.cos((k * Math.PI) / 8), m.to[1] + r * Math.sin((k * Math.PI) / 8)];
      if (inside(p)) return { ...m, to: p };
    }
    let walked = 0;
    for (let i = m.path.length - 1; i > 0 && walked < 1; i--) {
      const a = m.path[i], b = m.path[i - 1], L = dist(a, b);
      for (let t = 0.05; t <= L && walked + t <= 1; t += 0.05) { const p: P2 = [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L]; if (inside(p)) return { ...m, to: p }; }
      walked += L;
    }
    return m;
  });
}
