import { describe, it, expect } from 'vitest';
import { isRoomNo, parseLabel } from '../../src/lib/bm/classify';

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
