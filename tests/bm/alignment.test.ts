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
