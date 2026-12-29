// What a drawing shows, from its room tags: sections (storey bands with their own level codes) versus plans, the storey
// of a plan, and storey levels from a section's level marks.
import { describe, it, expect } from 'vitest';
import { sheetKind, storeyFromTags, sectionStoreys, levelFamily, familyOrder } from '../../src/lib/bm/arch/sheet';
import type { P2 } from '../../src/lib/bm/types';

const row = (prefix: string, y: number, n: number, x0 = 0) => Array.from({ length: n }, (_, i) => ({ text: prefix + String(100 + i), at: [x0 + i * 4, y] as P2 }));
describe('sheet kind and storeys', () => {
  it('level codes', () => {
    expect(['B1172', 'GF038', 'L1146', 'L2138', '101', '2.05', 'G12'].map(levelFamily)).toEqual(['B1', 'GF', 'L1', 'L2', '1', '2', 'G1']);
    expect(['B1', 'B2', 'GF', 'L1', '3', 'LG', 'M'].map(familyOrder)).toEqual([-1, -2, 0, 1, 3, -0.5, 0.5]);
  });
  it('a section: one band per storey, each with its own level code', () => {
    const tags = [...row('B1', 1, 6), ...row('GF', 6, 5), ...row('L1', 11.5, 5), ...row('L2', 17, 4)];
    const k = sheetKind(tags);
    expect(k.kind).toBe('section'); expect(k.bands.map((b) => b.family)).toEqual(['B1', 'GF', 'L1', 'L2']);
  });
  it('a double-loaded corridor plan (two rows, one level code) stays a plan', () => {
    expect(sheetKind([...row('GF0', 0, 8), ...row('GF1', 6, 8)].map((t) => ({ ...t, text: 'GF' + t.text.slice(3) }))).kind).toBe('plan');
  });
  it('a plan with tags spread over both directions stays a plan', () => {
    const tags = Array.from({ length: 40 }, (_, i) => ({ text: 'L2' + String(100 + i), at: [(i % 8) * 5, Math.floor(i / 8) * 4.3] as P2 }));
    expect(sheetKind(tags).kind).toBe('plan');
  });
  it('the storey of a plan from its room numbers', () => {
    expect(storeyFromTags(row('L1', 0, 10))).toMatchObject({ order: 1, family: 'L1' });
    expect(storeyFromTags([...row('L1', 0, 3), ...row('GF', 3, 3)])).toBeNull();
  });
  it('storey levels from a section drawn to scale; a storey without a mark is estimated from the band spacing', () => {
    const y0 = 100, bands = [{ y: y0 - 2, family: 'B1' }, { y: y0 + 2, family: 'GF' }, { y: y0 + 7.5, family: 'L1' }, { y: y0 + 13, family: 'L2' }];
    const marks = [0, 5.5, 11, 16.35].map((v) => ({ y: y0 + v, value: v }));
    const s = sectionStoreys(bands, marks);
    expect(s.find((x) => x.family === 'GF')).toEqual({ family: 'GF', elevation: 0 });
    expect(s.find((x) => x.family === 'L1')!.elevation).toBe(5.5);
    expect(s.find((x) => x.family === 'L2')!.elevation).toBe(11);
    expect(s.find((x) => x.family === 'B1')).toEqual({ family: 'B1', elevation: -4, estimated: true });
  });
});
