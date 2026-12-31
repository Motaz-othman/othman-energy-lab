// The geometry check's 'incorrect-boundary' issue (geometry stage, 2027-01-01): a room whose area disagrees with the area
// stated in the drawing is suspicious even when nothing warns. Its candidate corrections are the solver's own competing
// decisions next to the room (never coordinates from the AI); a candidate that would join two named rooms is never
// offered; one that also changes another named room needs the engineer's confirmation. Switch: boundaryCheck.
import { describe, it, expect, afterEach } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { geometryIssues } from '../../src/lib/bm/ai/geometry/issues';
import { geometryCandidates, KEEP } from '../../src/lib/bm/ai/geometry/candidates';
import { dxf, lwpoly } from './dxf-writer';

type P = [number, number];
const rect = (x0: number, y0: number, x1: number, y1: number, layer = 'A-WALL') => lwpoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as P[], layer);
// room 101 (4 x 3 m) and a store east of it behind a wall with a 0.9 m gap; the size tag states 15.1 m2 (both together)
const build = () => {
  const t = dxf({ units: 4, rooms: [], lines: [], raw: [
    rect(-120, -120, 5240, 0), rect(-120, 3000, 5240, 3120), rect(-120, 0, 0, 3000), rect(5120, 0, 5240, 3000),
    rect(4000, 0, 4120, 1000), rect(4000, 1900, 4120, 3000),
  ], texts: [{ at: [2000, 1500], text: '101', layer: 'A-AREA-IDEN' }, { at: [2000, 1100], text: 'OFFICE', layer: 'A-AREA-IDEN' }, { at: [2000, 800], text: '15.1 m²', layer: 'A-AREA-IDEN' }] });
  const c: any = coordinate([readDxf(t, 'b.dxf', 'b.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length, engine: 'v2' } as any)]);
  const ans: any = emptyAnswers(); ans.floors = Object.fromEntries(c.floors.map((f: any) => [f.key, { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 }]));
  return { c, ans, p: buildProject(c, ans, DEFAULT_SETTINGS) };
};
// the same model with a disagreeing stated area and three competing decisions the solver scored close to its choice
const suspicious = () => {
  const { c, ans, p } = build(); const a: any = p.architecture![0];
  a.evidence = { ...a.evidence, areas: [{ identity: '#101', area: 12, source: 'size-tag', ref: 't' }] };
  a.solution = { ...a.solution, alternatives: [
    { sep: 'S-own', kind: 'opening', active: false, delta: 0.4, before: [['#101']], after: [['#101']] },
    { sep: 'S-join', kind: 'opening', active: true, delta: 0.2, before: [['#101'], ['#102']], after: [['#101', '#102']] },
    { sep: 'S-next', kind: 'door', active: false, delta: 0.9, before: [['#101', '#102']], after: [['#101'], ['#102']] },
  ] };
  return { c, ans, p };
};

describe('geometry check: incorrect boundary', () => {
  afterEach(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  it('a room whose area agrees with its stated area raises nothing', () => {
    const { p } = build();
    expect(p.building.spaces.length).toBe(1);
    expect(geometryIssues(p).filter((i) => i.type === 'incorrect-boundary')).toEqual([]);
  });
  it('a room whose area disagrees with its stated area is an incorrect-boundary issue, though nothing warns', () => {
    const { p } = suspicious();
    const i = geometryIssues(p).find((x) => x.type === 'incorrect-boundary');
    expect(i?.findingCodes).toEqual(['stated-area-mismatch']);
    expect(i?.message).toMatch(/15\.1 m² differs from the 12\.0 m² stated/);
  });
  it('candidates are the solver\'s own decisions: never a join of two named rooms; another named room changed needs confirmation', () => {
    const { c, ans, p } = suspicious();
    const i = geometryIssues(p).find((x) => x.type === 'incorrect-boundary')!;
    const cands = geometryCandidates(i, p, c, ans);
    expect(cands[0].id).toBe(KEEP);
    const own = cands.find((x) => x.evidence[0] === 'S-own')!, next = cands.find((x) => x.evidence[0] === 'S-next')!;
    expect(own.change.overrides).toEqual([expect.objectContaining({ candidate: 'S-own', set: 'boundary', by: 'ai' })]);
    expect(own.consequential).toBe(false);
    expect(next.consequential).toBe(true);
    expect(cands.some((x) => x.evidence[0] === 'S-join')).toBe(false);
    // no candidate carries coordinates: only a boundary decision for the solver to solve again with
    expect(cands.every((x) => !x.change.edits?.length)).toBe(true);
  });
  it('a decision the engineer or AI already overrode is not offered again', () => {
    const { c, ans, p } = suspicious();
    const i = geometryIssues(p).find((x) => x.type === 'incorrect-boundary')!;
    const cands = geometryCandidates(i, p, c, { ...ans, overrides: [{ floorKey: i.floorId!, candidate: 'S-own', set: 'no-boundary', by: 'engineer' }] });
    expect(cands.some((x) => x.evidence[0] === 'S-own')).toBe(false);
  });
  it('switched off (boundaryCheck), the issue is not raised', () => {
    (globalThis as any).__BM_GEOM_OFF__ = 'boundaryCheck';
    const { p } = suspicious();
    expect(geometryIssues(p).some((x) => x.type === 'incorrect-boundary')).toBe(false);
  });
});
