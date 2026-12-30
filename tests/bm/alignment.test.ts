// Storeys drawn on different origins: the cores (stairs, lifts, shafts) align them automatically; the engineer confirms
// the alignment or keeps the plan as drawn, as an ordinary undoable answer.
import { describe, it, expect } from 'vitest';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import type { RawImport, RawRoom, P2 } from '../../src/lib/bm/types';

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const plan = (file: string, name: string, order: number, elevation: number, dx: number): RawImport => {
  const room = (id: string, x0: number, y0: number, x1: number, y1: number, label: string): RawRoom =>
    ({ ref: { file, entity: id }, floorKey: file, ring: rect(x0 + dx, y0, x1 + dx, y1), name: label, labels: [{ text: label, at: [(x0 + x1) / 2 + dx, (y0 + y1) / 2], ref: 'T' + id, kind: 'name' }] });
  return {
    floors: [{ key: file, name, order, elevation, floorToFloor: 4, src: {}, file }],
    rooms: [room('A', 0, 0, 20, 10, 'OFFICE'), room('S1', 20, 0, 24, 5, 'STAIR 1'), room('S2', 20, 5, 24, 10, 'LIFT 1'), room('S3', 24, 0, 28, 5, 'SHAFT'), room('S4', 24, 5, 28, 10, 'STAIR 2')],
    openings: [], levelMarks: [], findings: [], drawing: [], sources: [{ file, kind: 'dxf', role: 'plan', bytes: 1 }],
  };
};
const xs = (p: any, floor: string) => p.building.spaces.filter((s: any) => s.floorId && s.source.file === floor).map((s: any) => Math.min(...s.rings[0].map((q: P2) => q[0])));

describe('floor alignment decided by the engineer', () => {
  const c = coordinate([plan('gf.dxf', 'Ground floor', 0, 0, 0), plan('l1.dxf', 'First floor', 1, 4, 30)]);
  it('aligns a storey drawn 30 m off by its cores and records the shift', () => {
    expect(c.alignments).toEqual([expect.objectContaining({ floorKeys: ['l1.dxf'], dx: -30, dy: 0 })]);
    const p = buildProject(c, emptyAnswers());
    expect(Math.min(...xs(p, 'l1.dxf'))).toBeCloseTo(0, 6);
    expect(p.findings.find((f) => f.code === 'plans-aligned-by-cores')).toMatchObject({ severity: 'warning' });
  });
  it('keeps the plan as drawn, and confirms, without changing the import', () => {
    const asDrawn: Answers = { ...emptyAnswers(), alignment: { 'l1.dxf': 'as-drawn' } };
    const p1 = buildProject(c, asDrawn);
    expect(Math.min(...xs(p1, 'l1.dxf'))).toBeCloseTo(30, 6);
    expect(p1.findings.find((f) => f.code === 'plans-aligned-by-cores')).toMatchObject({ resolved: 'user' });
    expect(Math.min(...c.rooms.filter((r) => r.floorKey === 'l1.dxf').map((r) => Math.min(...r.ring.map((q) => q[0]))))).toBeCloseTo(0, 6);   // import untouched
    const p2 = buildProject(c, { ...emptyAnswers(), alignment: { 'l1.dxf': 'confirmed' } });
    expect(Math.min(...xs(p2, 'l1.dxf'))).toBeCloseTo(0, 6);
    expect(p2.findings.find((f) => f.code === 'plans-aligned-by-cores')).toMatchObject({ severity: 'info', resolved: 'user' });
  });
});

import { coreShift } from '../../src/lib/bm/coordinate';
import { registerCores, uniqueMatches } from '../../src/lib/bm/registration';
describe('core registration is one-to-one (brief section 7)', () => {
  it('rejects a shift that only one reference core supports (three cores crowded onto one point)', () => {
    const r = coreShift([[0, 0], [12, 0], [25, 0]], [[40, 0], [40.4, 0], [40.8, 0]]);
    expect(r.verdict).not.toBe('shifted');
    expect(uniqueMatches([[0, 0], [12, 0], [25, 0]], [[40, 0], [40.4, 0], [40.8, 0]], [-40, 0]).length).toBe(1);
  });
  const A: [number, number][] = [[0, 0], [12, 3], [25, 0], [25, 18], [3, 20]];
  const off = (l: [number, number][], dx: number, dy: number) => l.map(([x, y]) => [x + dx, y + dy] as [number, number]);
  it('accepts a genuine shift with every core paired once, and the result does not depend on entity order', () => {
    const B = off(A, 36.8, -4.2);
    const r1 = registerCores(A, B), r2 = registerCores([...A].reverse(), [B[3], B[0], B[4], B[2], B[1]]);
    expect(r1.verdict).toBe('shifted'); expect(r1.n).toBe(5);
    expect(r1.d[0]).toBeCloseTo(-36.8, 6); expect(r1.d[1]).toBeCloseTo(4.2, 6);
    expect(r2.d[0]).toBeCloseTo(r1.d[0], 9); expect(r2.d[1]).toBeCloseTo(r1.d[1], 9);
  });
  it('keeps the plans as drawn when cores repeat on a regular grid (several shifts fit equally)', () => {
    const grid: [number, number][] = []; for (let i = 0; i < 4; i++) grid.push([i * 10, 0]);
    expect(registerCores(grid, off(grid, 10, 0.3)).verdict).not.toBe('shifted');   // as drawn already pairs 3 of 4
    // three cores on a 10 m grid against four: shifted by -100 or -90 both pair three: ambiguous, keep as drawn
    const r = registerCores(grid, [[100, 0], [110, 0], [120, 0]]); expect(r.verdict).toBe('unknown'); expect(r.why).toMatch(/another, different shift/);
  });
  it('accepts a partial basement whose cores are a subset of the ground floor cores', () => {
    const B = off([A[0], A[1], A[2]], -50, 7);
    const r = registerCores(A, B); expect(r.verdict).toBe('shifted'); expect(r.d[0]).toBeCloseTo(50, 6);
  });
  it('a rotated plan is not "fixed" by a translation', () => {
    const rot = A.map(([x, y]) => [-y + 80, x] as [number, number]);
    expect(registerCores(A, rot).verdict).not.toBe('shifted');
  });
  it('a setback storey with its cores in place stays aligned', () => {
    expect(registerCores(A, [A[0], A[1], A[2]]).verdict).toBe('aligned');
  });
});

describe('keeping a storey as drawn restores coordinates and top/bottom exposure', () => {
  const c = coordinate([plan('gf.dxf', 'Ground floor', 0, 0, 0), plan('l1.dxf', 'First floor', 1, 4, 30)]);
  const expo = (p: any) => p.building.spaces.map((s: any) => s.surfaces.filter((f: any) => f.kind !== 'wall').map((f: any) => `${f.kind}:${f.boundary}:${f.grossArea.toFixed(3)}`).sort().join(',')).join('|');
  it('as drawn: the offset storey is no longer over the ground floor; confirmed: same as the automatic alignment', () => {
    const auto = buildProject(c, emptyAnswers()), asDrawn = buildProject(c, { ...emptyAnswers(), alignment: { 'l1.dxf': 'as-drawn' } }), ok = buildProject(c, { ...emptyAnswers(), alignment: { 'l1.dxf': 'confirmed' } });
    expect(expo(ok)).toBe(expo(auto));
    expect(expo(asDrawn)).not.toBe(expo(auto));
    // undo (dropping the answer) returns exactly the automatic state
    expect(expo(buildProject(c, emptyAnswers()))).toBe(expo(auto));
  });
});
