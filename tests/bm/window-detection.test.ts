// Window detection independent of layer naming (accuracy stage, 2026-12-31). Three mechanisms established on the
// assessment drawings: (1) a glazing layer with a meaningless name read as wall from its pair geometry; (2) glazing
// cut into pieces so that no single segment covers the gap; (3) glazed façades and curtain walls drawn with no wall gap.
// The opaque drawings are generated here from the openly licensed BFP DXFs: only the layer names (group code 8) change.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf } from './dxf-writer';

type P = [number, number];
const read = (text: string, n: string) => coordinate([readDxf(text, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2' } as any)]);
const windows = (c: any) => (c.arch || []).flatMap((f: any) => f.openings).filter((o: any) => o.type === 'window');
const opaque = (text: string) => {
  const lines = text.split(/\r?\n/), map = new Map<string, string>();
  for (let i = 0; i + 1 < lines.length; i++) if (lines[i].trim() === '8') {
    const k = lines[i + 1].trim(); if (k === '0') continue;
    if (!map.has(k)) map.set(k, 'L' + String(map.size + 1).padStart(2, '0'));
    lines[i + 1] = map.get(k)!;
  }
  return lines.join('\n');
};

describe('windows found with meaningless layer names', () => {
  for (const tp of ['01', '02', '03', '04']) it(`BFP TP-${tp}: the opaque drawing finds the same windows as the named one`, () => {
    const clean = fs.readFileSync(`tests/bm/real/BFP-TP-${tp}-clean.dxf`, 'utf8');
    const a = windows(read(clean, `TP${tp}-clean.dxf`)), b = windows(read(opaque(clean), `TP${tp}-opaque.dxf`));
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBe(a.length);
    const w = (l: any[]) => l.map((o) => o.width).sort((x, y) => x - y);
    w(b).forEach((x, i) => expect(x).toBeCloseTo(w(a)[i], 2));
  });
});

// A 6 x 4 m room (mm, 200 mm walls) whose north side is a curtain wall: two glazing lines with no wall gap.
const W = 'A-WALL', G = 'A-GLAZ', L = (a: P, b: P, l = W): [P, P, string] => [a, b, l];
const curtain = (glazCut: boolean) => dxf({
  units: 4, rooms: [],
  lines: [
    L([-200, 4100], [-200, -200]), L([-200, -200], [6200, -200]), L([6200, -200], [6200, 4100]),
    L([0, 4000], [0, 0]), L([0, 0], [6000, 0]), L([6000, 0], [6000, 4000]),
    L([-200, 4100], [0, 4100]), L([6000, 4100], [6200, 4100]),
    ...(glazCut
      ? [[0, 1700], [1700, 3100], [3100, 6000]].flatMap(([x0, x1]) => [L([x0, 4000], [x1, 4000], G), L([x0, 4100], [x1, 4100], G)])
      : [L([0, 4000], [6000, 4000], G), L([0, 4100], [6000, 4100], G)]),
    L([0, 4000], [0, 4100], G), L([6000, 4000], [6000, 4100], G),
  ],
  texts: [{ at: [3000, 2000], text: '101\\POFFICE', layer: 'A-AREA-IDEN' }],
});

describe('glazed façade with no wall gap', () => {
  for (const cut of [false, true]) it(`the curtain wall is a window on the room's north wall${cut ? ' (glazing in pieces)' : ''}`, () => {
    const c = read(curtain(cut), 'cw.dxf'); const w = windows(c);
    const glazed = w.reduce((t: number, o: any) => t + o.width, 0);
    expect(glazed).toBeGreaterThan(5.5); expect(glazed).toBeLessThan(6.3);
    const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { 'cw.dxf': { elevation: 0, floorToFloor: 3, ceilingHeight: 3 } } } as Answers;
    const p = buildProject(c, a);
    expect(p.building.spaces).toHaveLength(1);
    const win = p.building.spaces[0].surfaces.flatMap((s: any) => s.openings || []).filter((o: any) => o.type === 'window');
    expect(win.length).toBeGreaterThan(0);
  });
});

// A 4 x 4 m room whose south wall is two leaves (100 mm inner leaf, 50 mm cavity, 100 mm outer leaf), each drawn as its
// own body with its own 1.2 m gap; only the outer leaf's gap holds the glazing. The room bounds the inner leaf: it must get
// a window, not an open passage in its external wall.
const R = (x0: number, y0: number, x1: number, y1: number, l = W): [P, P, string][] => [L([x0, y0], [x1, y0], l), L([x1, y0], [x1, y1], l), L([x1, y1], [x0, y1], l), L([x0, y1], [x0, y0], l)];
const leaves = dxf({
  units: 4, rooms: [],
  lines: [
    ...R(-200, -250, 0, 4200), ...R(4000, -250, 4200, 4200), ...R(0, 4000, 4000, 4200),
    ...R(0, -100, 1400, 0), ...R(2600, -100, 4000, 0), ...R(0, -250, 1400, -150), ...R(2600, -250, 4000, -150),
    L([1400, -225], [2600, -225], G), L([1400, -175], [2600, -175], G),
  ],
  texts: [{ at: [2000, 2000], text: '101\\POFFICE', layer: 'A-AREA-IDEN' }],
});

describe('window through a wall drawn as several leaves', () => {
  it('the inner leaf gap is the same window; no open passage in the external wall', () => {
    const c = read(leaves, 'lv.dxf');
    const ops = (c.arch || []).flatMap((f: any) => f.openings);
    expect(ops.filter((o: any) => o.type === 'opening')).toHaveLength(0);
    const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { 'lv.dxf': { elevation: 0, floorToFloor: 3, ceilingHeight: 3 } } } as Answers;
    const p = buildProject(c, a);
    expect(p.building.spaces).toHaveLength(1);
    const op = p.building.spaces[0].surfaces.flatMap((s: any) => s.openings || []);
    expect(op.some((o: any) => o.type === 'window')).toBe(true);
    expect(op.some((o: any) => o.type === 'passage' || o.type === 'opening')).toBe(false);
  });
  it('the window found in both leaves is used once and reported as information, not a warning', () => {
    const c = read(leaves, 'lv.dxf');
    const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { 'lv.dxf': { elevation: 0, floorToFloor: 3, ceilingHeight: 3 } } } as Answers;
    const p = buildProject(c, a);
    const win = p.building.spaces[0].surfaces.flatMap((s: any) => s.openings || []).filter((o: any) => o.type === 'window');
    expect(win).toHaveLength(1);
    expect(p.findings.filter((f: any) => f.code === 'opening-overlap' && f.severity === 'warning')).toHaveLength(0);
  });
});
