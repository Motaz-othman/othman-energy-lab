import { describe, it, expect } from 'vitest';
import { isRoomNo, parseLabel, roomNoOf } from '../../src/lib/bm/classify';
import { roomFindings } from '../../src/lib/bm/arch/naming';

describe('room numbers in unfamiliar schemes', () => {
  it('usual and code forms are numbers', () => {
    for (const s of ['101', 'A-101', '1.04', 'G02A', '2D05', '1AC1', '3R04', '02.1.3', 'B1-04', 'WC-05-1', 'L1016']) expect(isRoomNo(s), s).toBe(true);
  });
  it('names, sizes and words are not', () => {
    for (const s of ['OFFICE', 'FLUR-02-2', 'LOBBY-A', '600x600', '1200 X 600', 'WC', 'TECH. OFFICE', 'Besprechungsraum']) expect(isRoomNo(s), s).toBe(false);
  });
  it('a label reads number and name', () => {
    expect(parseLabel(['2D05', 'MAIN MECHANICAL ROOM'])).toEqual({ number: '2D05', name: 'MAIN MECHANICAL ROOM' });
    expect(parseLabel(['02.1.3', 'FLUR-02-2'])).toEqual({ number: '02.1.3', name: 'FLUR-02-2' });
    expect(parseLabel(['1AC1 CENTRAL WAITING'])).toEqual({ number: '1AC1', name: 'CENTRAL WAITING' });
    expect(parseLabel(['FLUR-02 STORE'])).toEqual({ number: undefined, name: 'FLUR-02 STORE' });
  });
});

describe('room numbers written with their word (accuracy stage, 2026-12-31)', () => {
  it('the number follows the word', () => {
    for (const [s, n] of [['Rum nr. K12', 'K12'], ['Room No. 101', '101'], ['Raum Nr. 2.04', '2.04'], ['No. 5', '5'], ['#12', '12'], ['Rm 3A', '3A']]) expect(roomNoOf(s), s).toBe(n);
    for (const s of ['Room', 'Rum nr.', 'Normal room', 'No smoking', 'Rumpus room']) expect(isRoomNo(s), s).toBe(false);
  });
  it('a number line and a name line are one room, not a merge', () => {
    expect(parseLabel(['Rum nr. K12', 'Omklædning - Herre'])).toEqual({ number: 'K12', name: 'Omklædning - Herre' });
    const r: any = { ref: { file: 'f', entity: 'e' }, ring: [[0, 0], [4, 0], [4, 4], [0, 4]], holes: [], labels: [{ kind: 'name', text: 'Rum nr. K12', at: [2, 3], ref: 'a' }, { kind: 'name', text: 'Omklædning - Herre', at: [2, 2], ref: 'b' }] };
    const out: any[] = []; roomFindings(r, out, 'f');
    expect(out.filter((x) => x.code === 'merged-rooms')).toHaveLength(0);
    const two: any = { ...r, labels: [{ kind: 'name', text: '101 OFFICE', at: [1, 1], ref: 'a' }, { kind: 'name', text: '102 STORE', at: [3, 3], ref: 'b' }] }, o2: any[] = [];
    roomFindings(two, o2, 'f'); expect(o2.filter((x) => x.code === 'merged-rooms')).toHaveLength(1);
  });
});
