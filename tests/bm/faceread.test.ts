// Second reading of vector PDFs: rooms as the areas enclosed by the drawn wall faces (arch/faceread.ts). Synthetic plans only.
import { describe, it, expect } from 'vitest';
import { readFaces, faceNames, doorSwings, textureClasses, encloseScore, doorwayGaps, crossedShafts, wallsInClutter, type ClassSeg, type FaceName } from '../../src/lib/bm/arch/faceread';
import * as G from '../../src/lib/bm/geom';
import type { P2 } from '../../src/lib/bm/types';

const WALL = '0.48 pt #252525', DIM = '0.24 pt #000000', GLASS = '0.24 pt #454545';
const rect = (x0: number, y0: number, x1: number, y1: number, cls: string): ClassSeg[] => { const p: P2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; return p.map((a, i) => ({ a, b: p[(i + 1) % 4], cls })); };
const name = (x: number, y: number, text: string, known = true): FaceName => ({ at: [x, y], text, ref: text, known });
const area = (r: { ring: P2[] }) => Math.abs(G.signedArea(r.ring));

// three rooms 4 x 5 m between walls 0.2 m thick and a 1.0 m core; the south side is closed by glazing of another class
function plan(): ClassSeg[] {
  const s: ClassSeg[] = [...rect(-1, -0.2, 14.6, 6, WALL)];
  for (const x of [0, 4.2, 9.2]) s.push({ a: [x, 0], b: [x, 5], cls: WALL }, { a: [x, 5], b: [x + 4, 5], cls: WALL }, { a: [x + 4, 5], b: [x + 4, 0], cls: WALL }, { a: [x, 0], b: [x + 4, 0], cls: GLASS });
  // dimension lines and furniture run across walls and rooms
  for (let k = 0; k < 12; k++) s.push({ a: [-3, 0.4 + 0.37 * k], b: [17, 0.4 + 0.37 * k], cls: DIM });
  for (let k = 0; k < 12; k++) s.push({ a: [-0.5 + 1.17 * k, -3], b: [-0.5 + 1.17 * k, 9], cls: DIM });
  return s;
}
const names = [name(2, 2.5, 'BEDROOM'), name(6, 2.5, 'KITCHEN'), name(11, 2.5, 'LIVING')];

describe('rooms enclosed by drawn faces', () => {
  it('chooses the wall and glazing classes, not the dimension lines, and gives exact areas', () => {
    const r = readFaces(plan(), names)!;
    expect(r.classes).toContain(WALL); expect(r.classes).toContain(GLASS); expect(r.classes).not.toContain(DIM);
    const named = r.rooms.filter((x) => x.names);
    expect(named).toHaveLength(3);
    for (const x of named) expect(area(x)).toBeCloseTo(20, 2);
  });
  it('bridges drawing gaps of a few centimetres without changing the area', () => {
    const s = plan().map((x) => (x.cls === GLASS ? { ...x, a: [x.a[0] + 0.03, x.a[1]] as P2 } : x));
    expect(readFaces(s, names)!.rooms.filter((x) => x.names).map((x) => +area(x).toFixed(1))).toEqual([20, 20, 20]);
  });
  it('closes a doorway between two wall ends and reports the door once', () => {
    const W = 0.2, s: ClassSeg[] = [...rect(0, 0, 4, 4, WALL).filter((_, i) => i !== 1), ...rect(4 + W, 0, 8 + W, 4, WALL).filter((_, i) => i !== 3)];
    for (const [y0, y1] of [[0, 1.5], [2.4, 4]]) s.push({ a: [4, y0], b: [4, y1], cls: WALL }, { a: [4 + W, y0], b: [4 + W, y1], cls: WALL });
    s.push({ a: [4, 1.5], b: [4 + W, 1.5], cls: WALL }, { a: [4, 2.4], b: [4 + W, 2.4], cls: WALL });
    s.push(...rect(8 + 2 * W, 0, 12, 4, WALL));
    const r = readFaces(s, [name(2, 2, 'OFFICE'), name(6, 2, 'MEETING'), name(10, 2, 'STORE')])!, n = r.rooms.filter((x) => x.names);
    expect(n).toHaveLength(3);
    expect(r.doors).toHaveLength(1);
    expect(G.dist(r.doors[0].a, r.doors[0].b)).toBeCloseTo(0.9, 2);
  });
  it('a closed shape standing away from the named rooms is not a room', () => {
    const r = readFaces([...plan(), ...rect(18, 1, 20.5, 3.5, WALL)], names)!;
    expect(r.rooms.some((x) => x.ring.some((p) => p[0] > 17))).toBe(false);
  });
  it('gives nothing without three room names, and nothing when no line encloses them', () => {
    expect(readFaces(plan(), names.slice(0, 2))).toBeNull();
    expect(readFaces([{ a: [0, 0], b: [10, 0], cls: WALL }], names)?.rooms ?? []).toEqual([]);
  });
});

describe('helpers', () => {
  it('a quarter-circle swing gives its hinge and radius', () => {
    const s: ClassSeg[] = []; for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI / 2, b = ((k + 1) / 12) * Math.PI / 2; s.push({ a: [0.9 * Math.cos(a), 0.9 * Math.sin(a)], b: [0.9 * Math.cos(b), 0.9 * Math.sin(b)], cls: DIM }); }
    const [d, ...rest] = doorSwings(s);
    expect(rest).toEqual([]); expect(d.r).toBeCloseTo(0.9, 2); expect(Math.hypot(...d.c)).toBeLessThan(0.02);
  });
  it('reads a dashed swing with coordinates rounded to the centimetre', () => {
    const s: ClassSeg[] = [], at = (t: number): P2 => [+(1.05 * Math.cos(t)).toFixed(2), +(1.05 * Math.sin(t)).toFixed(2)];
    for (let k = 0; k < 7; k++) { const t = 0.03 + k * 0.22; s.push({ a: at(t), b: at(t + 0.06), cls: DIM }, { a: at(t + 0.06), b: at(t + 0.13), cls: DIM }); }
    const d = doorSwings(s); expect(d).toHaveLength(1); expect(d[0].r).toBeCloseTo(1.05, 1);
  });
  const wallEnds = (gap: number, t: number): ClassSeg[] => [[0, -3], [gap, gap + 3]].flatMap(([e, o]) => [{ a: [o, 0], b: [e, 0], cls: WALL }, { a: [e, 0], b: [e, t], cls: WALL }, { a: [e, t], b: [o, t], cls: WALL }] as ClassSeg[]);
  it('closes a 1.3 m lift door, and a 1.9 m opening only in a thick wall', () => {
    expect(doorwayGaps(wallEnds(1.3, 0.2)).length).toBeGreaterThan(0);
    expect(doorwayGaps(wallEnds(1.9, 0.2))).toEqual([]);
    expect(doorwayGaps(wallEnds(1.9, 0.6)).length).toBeGreaterThan(0);
  });
  it('a cross from corner to corner is a shaft where walls run around it', () => {
    const x: ClassSeg[] = [{ a: [0, 0], b: [2.6, 5.4], cls: DIM }, { a: [2.6, 0], b: [0, 5.4], cls: DIM }];
    expect(crossedShafts(x, [])).toEqual([]);
    expect(crossedShafts(x, rect(0, 0, 2.6, 5.4, WALL).slice(0, 3))).toHaveLength(4);
  });
  it('finds the wall drawn in the dimension class, not the dimension line beside it', () => {
    const w = rect(0, 0, 8, 4, WALL); w.splice(0, 1, { a: [0, 0], b: [4, 0], cls: WALL }, { a: [4, 0], b: [8, 0], cls: WALL }); w.push({ a: [4, 4], b: [4, 3.8], cls: WALL });
    const wall: ClassSeg = { a: [4, 0], b: [4, 3.8], cls: DIM }, dim: ClassSeg = { a: [0, 2], b: [8, 2], cls: DIM };
    expect(wallsInClutter(w, [wall, dim])).toEqual([wall]);
  });
  it('joins the lines of one label, keeps two rooms apart and ignores dimensions and notes', () => {
    const t = (text: string, x: number, y: number) => ({ text, at: [x, y] as P2, h: 0.2, w: 0.12 * text.length, ref: text });
    const n = faceNames([t('POWDER', 0, 10), t('ROOM', 0.1, 9.7), t('LIVING', 5, 10), t('KITCHEN', 5, 9.7), t('4100', 8, 10), t('SHAFT', 8, 9.7), t('CONTRACTOR TO VERIFY ALL DIMENSIONS IN THE KITCHEN ON SITE', 0, 0)]).filter((x) => x.known).map((x) => x.text);
    expect(n.sort()).toEqual(['KITCHEN', 'LIVING', 'POWDER ROOM', 'SHAFT']);
  });
  it('a class of thousands of tiny strokes is a texture; a wall class is not', () => {
    const l = [...Array(1000)].map(() => ({ len: 0.05, cls: 'stone' })).concat([...Array(500)].map(() => ({ len: 2, cls: 'wall' })));
    expect([...textureClasses(l, 1)]).toEqual(['stone']);
  });
  it('rooms of their own score higher than one area holding every name', () => {
    const at = names.map((n) => n.at), one = [{ ring: [[0, 0], [13, 0], [13, 5], [0, 5]] as P2[] }], three = [0, 4.2, 9.2].map((x) => ({ ring: [[x, 0], [x + 4, 0], [x + 4, 5], [x, 5]] as P2[] }));
    expect(encloseScore(three, at)).toBeGreaterThan(encloseScore(one, at));
  });
});
