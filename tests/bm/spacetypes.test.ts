// space types: every room ends as an ASHRAE 170 or 62.1 space type (or an unoccupied space, or to confirm); names are
// matched with abbreviations, short forms and spelling errors; conditioning follows the engineer's rule
import { describe, it, expect } from 'vitest';
import { SPACE_TYPES, matchType, buildingUse, searchTypes, typeOfCategory, standardLabel, typeById } from '../../src/lib/bm/spacetypes';
import { ALL_CATEGORIES } from '../../src/lib/bm/classify';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { byType, categorySummary } from '../../src/lib/bm/schedule';
import { coordinate } from '../../src/lib/bm/coordinate';
import type { RawImport, RawRoom } from '../../src/lib/bm/types';

const plan = (names: string[], size = 4, openings: RawImport['openings'] = []): RawImport => ({ floors: [{ key: 'L0', name: 'L0', src: { file: 'a', entity: 'f' } }], openings, levelMarks: [], findings: [], drawing: [], sources: [],
  rooms: names.map((name, i): RawRoom => ({ ref: { file: 'a', entity: 'r' + i }, floorKey: 'L0', ring: [[i * size, 0], [(i + 1) * size - 0.2, 0], [(i + 1) * size - 0.2, size], [i * size, size]], name })) } as unknown as RawImport);
const build = (names: string[], size?: number, op?: RawImport['openings'], a = emptyAnswers()) => buildProject(coordinate([plan(names, size, op)]), a);
const id = (n: string, u: 'general' | 'healthcare' | 'residential' = 'general') => matchType(n, u).type.id;

describe('space type table', () => {
  it('has one id per type, names in lower case and only known internal categories', () => {
    const ids = SPACE_TYPES.map((t) => t.id); expect(new Set(ids).size).toBe(ids.length);
    const cats = new Set(ALL_CATEGORIES.map((c) => c.id));
    for (const t of SPACE_TYPES) { expect(t.cats.every((c) => cats.has(c)), t.id).toBe(true); expect(t.names.every((n) => n === n.toLowerCase()), t.id).toBe(true); }
    for (const c of cats) if (c !== 'other') expect(typeOfCategory(c, '', 'general').id, c).not.toBe('tbc');
  });
  it('every name of the table finds its own type or one with the same name', () => {
    for (const t of SPACE_TYPES) if (t.std !== '170' && !t.use) for (const n of t.names) if (!/\d/.test(n)) { const m = matchType(n); expect(m.sure, t.id + ': ' + n).toBe(true); }
  });
});

describe('matching', () => {
  it('abbreviations, short forms, plurals and spelling errors', () => {
    expect(id('MEAT PREPARTION')).toBe('62-kitchen'); expect(id('STR.')).toBe(id('STORAGE')); expect(id('STORES')).toBe(id('STORAGE'));
    expect(id('LIVI.', 'residential')).toBe(id('LIVING ROOM', 'residential')); expect(id('ELEC. RM')).toBe('none-electrical'); expect(id('OFFICE 12')).toBe('62-office');
    expect(id('J.C.', 'healthcare')).toBe(id("JANITOR'S CLOSET", 'healthcare'));
  });
  it('a staff lounge is a break room, not a living room', () => { for (const u of ['general', 'healthcare', 'residential'] as const) expect(id('STAFF LOUNGE', u)).toBe('62-break'); });
  it('an air lock is not a locker room', () => expect(id('AIR LOCK')).not.toBe(id('LOCKERS')));
  it('ASHRAE 170 applies to health care buildings only', () => {
    expect(typeById(id('SOILED UTILITY', 'healthcare')).std).toBe('170');
    for (const u of ['general', 'residential'] as const) for (const t of SPACE_TYPES) for (const n of t.names.slice(0, 3)) expect(matchType(n, u).type.std).not.toBe('170');
  });
  it('a name without a match stays to confirm', () => { const m = matchType('XYZQ'); expect(m.type.id).toBe('tbc'); expect(m.sure).toBe(false); });
  it('the building use comes from the room names', () => {
    expect(buildingUse(['ICU', 'PATIENT ROOM', 'NURSE STATION', 'TRIAGE', 'OFFICE'])).toBe('healthcare');
    expect(buildingUse(['BEDROOM 1', 'LIVING', 'KITCHEN'])).toBe('residential'); expect(buildingUse(['OFFICE', 'MEETING'])).toBe('general');
  });
  it('the search returns only what was asked for', () => {
    expect(searchTypes('', 'general')).toEqual([]); const r = searchTypes('office', 'general'); expect(r[0].id).toBe('62-office'); expect(r.length).toBeLessThan(13); expect(r.every((t) => t.std !== '170')).toBe(true);
  });
});

describe('in the model', () => {
  it('every enclosed space is air-conditioned except stairs, shafts, tanks, parking and outdoor areas', () => {
    const p = build(['STORE', 'ELEC. ROOM', 'PUMP ROOM', 'TOILET', 'LAUNDRY', 'QQQ', '', 'STAIR', 'DUCT SHAFT', 'WATER TANK', 'BALCONY', 'COURTYARD', 'PARKING']);
    expect(p.building.spaces.map((s) => s.conditioning)).toEqual([...Array(7).fill('ac'), ...Array(5).fill('unconditioned'), 'ventilated']);
    expect(p.building.spaces[5].spaceType).toBe('tbc');
  });
  it('an unlabelled small enclosure without a door is a shaft; with a door it is a room to confirm', () => {
    const door = (x: number) => ({ ref: { file: 'a', entity: 'd' + x }, floorKey: 'L0', type: 'door', at: [x, 0], width: 0.9 });
    const p = build(['OFFICE', '', ''], 2, [door(1), door(3)] as unknown as RawImport['openings']);
    expect(p.building.spaces.map((s) => s.spaceType)).toEqual(['62-office', 'tbc', 'none-shaft']);
    expect(p.building.spaces.map((s) => s.conditioning)).toEqual(['ac', 'ac', 'unconditioned']);
  });
  it('a type set by hand stays; a category from an older project still gives a type and its rules', () => {
    const a = emptyAnswers(), s = build(['OFFICE', 'STORE']).building.spaces;
    a.spaces[s[0].id] = { type: '62-break' }; a.spaces[s[1].id] = { category: 'office' }; a.categories = { office: 'ventilated' };
    const q = build(['OFFICE', 'STORE'], undefined, undefined, a), r = q.building.spaces;
    expect(r[0]).toMatchObject({ spaceType: '62-break', st: { category: 'confirmed' } }); expect(r[1]).toMatchObject({ spaceType: '62-office', category: 'office', conditioning: 'ventilated' });
    expect(byType(r).map(([t]) => t).sort()).toEqual(['62-break', '62-office']);
    expect(categorySummary(q, a).every((c) => c.standard === standardLabel(typeById(c.id)))).toBe(true);
  });
});
