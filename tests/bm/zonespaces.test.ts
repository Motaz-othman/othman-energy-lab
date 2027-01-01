// Department zones laid over the rooms of a model (zonespaces.ts).
import { describe, it, expect } from 'vitest';
import { dropZones } from '../../src/lib/bm/zonespaces';

const room = (number: string, x0: number, x1: number, y0 = 0, z0 = 0): any => ({ ref: { file: 'm', entity: number }, floorKey: 'G', number, name: 'R', z0, ring: [[x0, y0], [x1, y0], [x1, y0 + 5], [x0, y0 + 5]] });
const rooms = [0, 1, 2, 3, 4, 5].map((i) => room(`GF-00${i}`, 5 * i, 5 * i + 4.8));
describe('zones over rooms', () => {
  it('leaves out the smaller, differently numbered set lying on the rooms, and says so', () => {
    const r = dropZones([...rooms, room('1', 0, 15), room('2', 15, 30)], () => 'Ground');
    expect(r.rooms.map((x) => x.number)).toEqual(rooms.map((x) => x.number)); expect(r.findings).toHaveLength(1); expect(r.findings[0].severity).toBe('warning');
  });
  it('keeps differently numbered rooms beside the others, on a mezzanine above them, or a single one', () => {
    for (const extra of [[room('1', 0, 15, 6), room('2', 15, 30, 6)], [room('1', 0, 15, 0, 3), room('2', 15, 30, 0, 3)], [room('1', 0, 15)]]) expect(dropZones([...rooms, ...extra], () => 'G').rooms).toHaveLength(6 + extra.length);
  });
});
