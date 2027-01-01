import { describe, expect, it } from 'vitest';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { classifySpace } from '../../src/lib/bm/classify';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildingSummary, confirmItem, floorSummary, register, requirements, roomQ, surfaceRow } from '../../src/lib/bm/schedule';
import type { RawRoom, P2 } from '../../src/lib/bm/types';

function room(level: number, name = 'Office', width = 10, x = 0): RawRoom {
  const floorKey = 'Level ' + level;
  const ring: P2[] = [[x, 0], [x + width, 0], [x + width, 10], [x, 10]];
  return { ring, floorKey, name, ref: { file: floorKey, entity: String(x) } };
}
function plans(...rooms: RawRoom[]) {
  return coordinate([{ floors: [], rooms, openings: [], drawing: [], sources: [], findings: [], levelMarks: [] }]);
}

describe('thermal space policies', () => {
  it('retains vertical spaces and gives every label a space type or leaves it to confirm', () => {
    const names = ['Lift shaft', 'Service riser', 'Stairs', 'Lift lobby', 'Atrium', 'Parking', 'Void', 'Staff', 'Office Kitchen', 'Lift machine room', ''];
    const p = buildProject(plans(...names.map((n, i) => room(0, n, 4, i * 4))), emptyAnswers());
    const S = p.building.spaces;
    expect(S.map(s => s.conditioning)).toEqual(['unconditioned', 'unconditioned', 'unconditioned', 'ac', 'ac', 'ventilated', 'unconditioned', 'ac', 'ac', 'ac', 'ac']);
    expect(S.slice(7, 9).map(s => s.category)).toEqual(['office', 'kitchen']);
    expect(classifySpace('Office Kitchen').alternatives).toEqual(['office', 'kitchen']);
    expect(S[9].review?.length).toBeTruthy();
    expect(S[10].spaceType).toBe('tbc');
    expect(S[10].name).toBe('Unidentified space ' + S[10].id);
    expect(S.every(s => s.surfaces.some(x => x.kind === 'floor'))).toBe(true);
    expect(p.basis.north).toBe('assumed');
    expect(p.north.deg).toBe(0);
    expect(requirements(p, 'gbxml').ready).toBe(true);
  });

  it('limits assumptions, preserves overrides and leaves the upper level alone', () => {
    const c = plans(room(0, 'Plant'), room(1));
    const a = emptyAnswers();
    a.floors['Level 0'] = { floorToFloor: 2.6 };
    const [first, next] = buildProject(c, a).building.spaces;
    expect(first.clearHeight).toBe(2.6);
    expect(first.st.clearHeight).toBe('assumed');
    a.spaces[first.id] = { clearHeight: 3.8, conditioning: 'heating' };
    const p = buildProject(c, a);
    expect(p.building.spaces[0]).toMatchObject({ clearHeight: 3.8, st: { clearHeight: 'conflict' } });
    expect(p.building.spaces[1].z0).toBe(next.z0);
    expect(buildingSummary(p).conditionedArea.v).toBe(200);
    for (const row of register(p)) confirmItem(p, a, row.key);
    expect(buildProject(c, a).building.spaces[0].st.clearHeight).toBe('conflict');
  });

  it('uses actual underside for an open ceiling and separates clear, enclosed and analytical volumes', () => {
    const c = plans({ ...room(0), undersideHeight: 3.3, clearHeight: 2.8 });
    const a = emptyAnswers();
    const p = buildProject(c, a), s = p.building.spaces[0];
    expect(roomQ(p, s)).toMatchObject({ airVolume: { v: 280 }, enclosedVolume: { v: 330 }, shellVolume: { v: 360 }, achBasis: 'clear' });
    a.spaces[s.id] = { suspendedCeiling: false };
    expect(buildProject(c, a).building.spaces[0]).toMatchObject({ ceiling: 'not-applicable', airVolume: 330, achBasis: 'enclosed' });
  });

  it('uses selected fallbacks only in gaps and keeps review items through bulk confirmation', () => {
    const a = emptyAnswers();
    a.reused = { categories: { office: 'ventilated' }, ceilingHeight: 2.6 };
    const c = plans(room(0), room(0, 'Kitchen', 10, 10));
    const p = buildProject(c, a);
    expect(p.building.spaces[0]).toMatchObject({ conditioning: 'ventilated', clearHeight: 2.6, st: { conditioning: 'assumed', clearHeight: 'assumed' } });
    c.rooms[0].clearHeight = 2.9;
    c.rooms[0].conditioning = 'heating';
    const revised = buildProject(c, a);
    for (const row of register(revised)) confirmItem(revised, a, row.key);
    const after = buildProject(c, a);
    expect(after.building.spaces[0]).toMatchObject({ clearHeight: 2.9, conditioning: 'heating', st: { clearHeight: 'extracted', conditioning: 'extracted' } });
    expect(register(after).some(r => r.review?.includes('kitchen') && !r.confirmable)).toBe(true);
  });
});

describe('horizontal thermal boundaries', () => {
  it('splits nested setbacks, counting each paired slab once', () => {
    const p = buildProject(plans(room(0, 'Parking', 100), room(1, 'Office', 80), room(2, 'Office', 60)), emptyAnswers());
    expect(p.building.floors.map(f => floorSummary(p, f).roof.v)).toEqual([200, 200, 600]);
    const slabs = p.building.spaces.flatMap(s => s.surfaces.filter(x => x.kind !== 'wall' && x.adjacentSpaceId));
    expect(slabs).toHaveLength(4);
    expect(new Set(slabs.map(x => x.physicalId)).size).toBe(2);
    expect(buildingSummary(p).netRoomArea.v).toBe(2400);
  });
  it('keeps narrow overhangs and both adjacent conditions on a split floor', () => {
    const c = plans(room(0, 'Parking', 4), room(0, 'Office', 6, 4), room(1, 'Office', 10.2));
    const a = emptyAnswers();
    const p = buildProject(c, a);
    const floors = p.building.spaces[2].surfaces.filter(x => x.kind === 'floor');
    expect(floors.map(x => x.grossArea)).toEqual([40, 60, expect.closeTo(2)]);
    expect(floors[2].boundary).toBe('exterior');
    a.spaces[p.building.spaces[0].id] = { conditioning: 'heating' };
    const q = buildProject(c, a);
    expect(surfaceRow(q, q.building.spaces[2].surfaces.find(x => x.kind === 'floor')!).adjacentCond).toBe('Heating only');
    expect(q.building.spaces[0].name).toBe('Parking');
  });
  it('does not infer outdoor exposure or adjacency across a missing plan', () => {
    const p = buildProject(plans(room(0), room(2)), emptyAnswers());
    const [low, high] = p.building.spaces;
    expect(high.z0).toBeCloseTo(7.2);
    expect(low.surfaces.find(x => x.kind === 'ceiling')?.boundary).toBe('unconditioned-external');
    expect(high.surfaces.find(x => x.kind === 'floor')?.boundary).toBe('unconditioned-external');
    expect(p.findings.filter(f => f.code === 'floor-coverage')).toHaveLength(2);
    expect(requirements(p, 'gbxml').ready).toBe(true);
  });
});

describe('partial evidence', () => {
  it('keeps an isolated upper floor provisional until the engineer states what is below', () => {
    const c = plans(room(7));
    const a = emptyAnswers();
    const p = buildProject(c, a);
    expect(p.basis.below).toBe('missing');
    expect(buildingSummary(p).groundFloor).toMatchObject({ v: null, st: 'missing' });
    expect(register(p).find(r => r.key === 'below')?.confirmable).toBe(false);
    a.below = 'exterior';
    expect(buildingSummary(buildProject(c, a)).exposedFloor.v).toBe(100);
  });

  it('does not double-deduct a shaft already represented by a hole', () => {
    const outer = room(0);
    const core = room(0, 'Lift', 2, 3);
    core.ring = [[3,3],[5,3],[5,5],[3,5]];
    outer.holes = [core.ring];
    const p = buildProject(plans(outer, core), emptyAnswers());
    expect(p.building.spaces.map(s => s.floorArea)).toEqual([96, 4]);
    expect(buildingSummary(p).netRoomArea.v).toBe(100);
  });

  it('keeps conflicting levels visible and blocks only invalid geometry', () => {
    const c = plans(room(0), room(1));
    const a = emptyAnswers();
    a.floors['Level 0'] = { floorToFloor: 3 };
    a.floors['Level 1'] = { elevation: 4 };
    const p = buildProject(c, a);
    expect(p.building.floors[0].st.floorToFloor).toBe('conflict');
    expect(requirements(p, 'gbxml').ready).toBe(true);
    a.floors['Level 0'].floorToFloor = 0;
    const invalid = buildProject(c, a);
    expect(requirements(invalid, 'gbxml').ready).toBe(false);
    expect(requirements(invalid, 'excel').ready).toBe(true);
  });
});
