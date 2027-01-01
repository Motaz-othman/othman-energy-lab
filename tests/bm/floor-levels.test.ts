// Floors without a level mark: datum 0.000 for the lowest floor, except under a floor whose known level leaves too
// little height for the floors below it (a basement under a ground floor at -0.10 m): those are placed downwards.
import { describe, it, expect } from 'vitest';
import { resolveFloors, emptyAnswers } from '../../src/lib/bm/build';
const F = (key: string, order: number, elevation?: number) => ({ key, name: key, order, elevation, src: elevation === undefined ? {} : { elevation: 'section' }, file: key + '.dxf' });
describe('floor levels', () => {
  it('places a basement without a level below a ground floor at -0.10', () => {
    const { floors } = resolveFloors([F('B1', -1), F('GF', 0, -0.1), F('L1', 1, 5.5), F('L2', 2, 11)], emptyAnswers());
    expect(floors[0].elevation).toBeCloseTo(-3.7, 6);
    expect(floors[0].st.elevation).toBe('assumed');
    expect(floors[0].st.floorToFloor).not.toBe('conflict');
    expect(floors.map((f) => f.elevation)).toEqual([...floors.map((f) => f.elevation)].sort((a, b) => a - b));
  });
  it('keeps the datum 0.000 when the floor above leaves room for it', () => {
    const { floors } = resolveFloors([F('GF', 0), F('L1', 1, 4.2)], emptyAnswers());
    expect(floors[0].elevation).toBe(0);
    expect(floors[0].st.elevation).toBe('assumed');
  });
  it('keeps the datum 0.000 when no floor has a level', () => {
    const { floors } = resolveFloors([F('GF', 0), F('L1', 1)], emptyAnswers());
    expect(floors.map((f) => f.elevation)).toEqual([0, 3.6]);
  });
  it('a level estimated from a section\'s storey spacing is assumed, not extracted', () => {
    const { floors } = resolveFloors([{ ...F('B1', -1, -3.96), elevationEstimated: true }, F('GF', 0, 0)], emptyAnswers());
    expect(floors[0].st.elevation).toBe('assumed');
    expect(floors[1].st.elevation).toBe('extracted');
  });
});
