// Brief section 11 (remainder): functional subtypes read from the label, with evidence and no values of their own;
// multi-function labels raise a merged-space check; shafts stay separate and unconditioned by default.
import { describe, it, expect } from 'vitest';
import { dxf, rect } from './dxf-writer';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { subtypeOf, multiFunction, categoryById } from '../../src/lib/bm/classify';
import { geometryIssues } from '../../src/lib/bm/ai/geometry/issues';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';

describe('functional subtypes', () => {
  it.each([
    ['OPERATING THEATRE 2', 'healthcare', 'operating-theatre'],
    ['Consultation Room', 'healthcare', 'consultation'],
    ['CSSD', 'healthcare', 'sterile-processing'],
    ['Open Plan Office', 'office', 'open-plan-office'],
    ['Tea Point', 'kitchen', 'pantry'],
  ])('%s → %s / %s, with the matched words as evidence', (name, cat, id) => {
    const s = subtypeOf(name, cat)!; expect(s.id).toBe(id); expect(s.evidence.length).toBeGreaterThan(0);
  });
  it('no subtype without supporting words, nor across categories', () => {
    expect(subtypeOf('Room 12', 'healthcare')).toBeUndefined();
    expect(subtypeOf('Consultation Room', 'office')).toBeUndefined();
  });
});

describe('multi-function labels', () => {
  it('parts of different categories are a possible merged space; one category is one room', () => {
    expect(multiFunction('Office / Store')).toEqual(expect.arrayContaining(['office']));
    expect(multiFunction('Office / Store')!.length).toBe(2);
    expect(multiFunction('WC & Shower')).toBeNull();
    expect(multiFunction('Pump Room')).toBeNull();
  });
  it('a room labelled with several uses gets a finding and a merged-space issue; a plain name does not', () => {
    const plan = dxf({ units: 4, rooms: [
      { pts: rect(0, 0, 6000, 5000), label: ['201', 'OFFICE / STORE'] },
      { pts: rect(6100, 0, 12000, 5000), label: ['202', 'CONSULTATION ROOM'] },
      { pts: rect(12100, 0, 14000, 2000), label: ['203', 'RISER'] },
    ] });
    const c = coordinate([readDxf(plan, 'm.dxf', 'm.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: plan.length })]);
    const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { 'm.dxf': { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 } } } as Answers;
    const p = buildProject(c, a);
    const by = (n: string) => p.building.spaces.find((s) => s.number === n)!;
    expect(p.findings.filter((f) => f.code === 'multi-function-label').flatMap((f) => f.spaceIds)).toEqual([by('201').id]);
    expect(geometryIssues(p).filter((i) => i.type === 'merged-space').map((i) => i.spaceIds[0])).toEqual([by('201').id]);
    expect(by('202').subtype).toMatchObject({ id: 'consultation' });
    // shafts: separate spaces, unconditioned by default
    expect(by('203').category).toBe('shaft'); expect(by('203').conditioning).toBe(categoryById('shaft').conditioning); expect(by('203').conditioning).toBe('unconditioned');
  });
});
