// Practice-drawing conventions (synthetic drawings built to the same structure as a bound-xref hospital plan):
// bound-xref layer names, room tag blocks with attributes, annotation frames and finish outlines on "room" layers.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, lwpoly, rect } from './dxf-writer';
const read = (s: string) => readDxf(s, 'p.dxf', 'p.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: s.length });
const X = 'HD-A-01-Xrf-Pln-B1$0$';

describe('room boundaries in practice drawings', () => {
  it('reads room tags (ROOM_NAME / ROOM_NAME2 / ROOM_NO / ZONE_NO) as one label and ignores the tag frame', () => {
    const s = dxf({ units: 4, rooms: [{ pts: rect(0, 0, 6000, 4000), label: [], layer: X + 'A-ROOM-BDRY' }, { pts: rect(6000, 0, 10000, 4000), label: [], layer: X + 'A-ROOM-BDRY' }],
      blocks: [{ name: X + 'ROOM_NO-1', ents: [lwpoly(rect(-600, -300, 600, 300), '0')] }],
      inserts: [
        { block: X + 'ROOM_NO-1', at: [3000, 2000], layer: X + 'G-G-ROOM NAME', attrs: { ROOM_NAME: 'EQUIPMENT STORAGE', ROOM_NAME2: '', ROOM_NO: '005', ZONE_NO: 'BM', FLOOR_NO: 'B1' } },
        { block: X + 'ROOM_NO-1', at: [8000, 2000], layer: X + 'G-G-ROOM NAME', attrs: { ROOM_NAME: 'TELECOM', ROOM_NO: '003', ZONE_NO: 'ESH', FLOOR_NO: 'B1' } },
      ] });
    const r = read(s);
    expect(r.rooms).toHaveLength(2);
    const names = r.rooms.map((x) => `${x.number}|${x.name}`).sort();
    expect(names).toEqual(['BM-005|EQUIPMENT STORAGE', 'ESH-003|TELECOM']);
  });
  it('does not take finish outlines (BATHROOM TILING) or name layers as rooms', () => {
    const s = dxf({ units: 4, rooms: [{ pts: rect(0, 0, 3000, 3000), label: [], layer: X + 'G-P-BATHROOM TILING' }, { pts: rect(4000, 0, 7000, 3000), label: [], layer: X + 'G-G-ROOM NAME' }] });
    expect(read(s).rooms).toHaveLength(0);
  });
  it('treats a set of outlines far too small for rooms as annotation', () => {
    const rooms = Array.from({ length: 8 }, (_, i) => ({ pts: rect(i * 2000, 0, i * 2000 + 900, 500), label: [], layer: 'A-ROOM' }));
    const r = read(dxf({ units: 4, rooms }));
    expect(r.rooms).toHaveLength(0);
    expect(r.findings.some((f) => f.code === 'room-outlines-too-small')).toBe(true);
  });
});

import { nameRoom } from '../../src/lib/bm/arch/detect';
describe('room names from several labels', () => {
  const room = (texts: string[]) => { const r: any = { ref: { file: 'p', entity: 'x' }, floorKey: 'f', ring: [], labels: texts.map((text, i) => ({ text, at: [0, -i], ref: 'r' + i, kind: 'name' })) }; nameRoom(r); return r; };
  it('keeps the tag number out of the name and lists a repeated name once', () => {
    expect(room(['HK-005\nSTAFF REPORT / BREAK ROOM', 'STAFF REPORT / BREAK ROOM'])).toMatchObject({ number: 'HK-005', name: 'STAFF REPORT / BREAK ROOM' });
    expect(room(['KH-001\nDININGTERRACE', 'DINING TERRACE ( OPEN TO ABOVE)']).name).toBe('DINING TERRACE ( OPEN TO ABOVE)');
    expect(room(['ST TLT', 'LOST & FOUND', 'ST TLT']).name).toBe('ST TLT / LOST & FOUND');
  });
  it('a label line ending in / or - continues on the next line', () => {
    expect(room(['ICU/', 'SECURITY/', 'ACCESS']).name).toBe('ICU/SECURITY/ACCESS');
    expect(room(['CHECK-', 'IN', 'STORE']).name).toBe('CHECK-IN / STORE');
  });
});
