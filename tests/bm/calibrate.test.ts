import { describe, it, expect } from 'vitest';
import { fit, calibrated, ece, outcomesFromAnswers, type Outcome } from '../../src/lib/bm/ai/calibrate';
import { planDecisions } from '../../src/lib/bm/ai/review';
import { emptyAnswers } from '../../src/lib/bm/build';

// a skill that says 0.9 but is right 60 % of the time, and says 0.6 and is right 50 %
const synth = (n: number): Outcome[] => Array.from({ length: n }, (_, i) => { const hi = i % 2 === 0; return { key: 'k' + i, skill: 'name-reading', confidence: hi ? 0.9 : 0.6, correct: hi ? i % 10 < 6 : i % 4 === 1, source: 'reference' as const }; });
describe('confidence calibration', () => {
  it('without history trusts a skill less than it says, never more', () => {
    for (const c of [0.55, 0.7, 0.9, 0.99]) expect(calibrated(undefined, 'boundary', c)).toBeLessThan(c);
  });
  it('learns an overconfident skill, stays monotone and lowers the calibration error', () => {
    const o = synth(400), cal = fit(o), m = cal['name-reading'];
    expect(calibrated(cal, 'name-reading', 0.9)).toBeGreaterThan(0.55); expect(calibrated(cal, 'name-reading', 0.9)).toBeLessThan(0.68);
    for (let i = 1; i < m.bins.length; i++) expect(m.bins[i].rate).toBeGreaterThanOrEqual(m.bins[i - 1].rate - 1e-12);
    expect(ece(o, cal).ece).toBeLessThan(ece(o).ece / 3);
  });
  it('reads engineer outcomes from the answers: same value right, other value wrong, unset not counted', () => {
    const a: any = { ...emptyAnswers(), ai: { r1: { category: 'office', confidence: 0.8, skill: 'name-reading' }, r2: { name: 'Store', confidence: 0.9 }, r3: { category: 'toilet', confidence: 0.7 } }, spaces: { r1: { category: 'office' }, r2: { name: 'Plant' } } };
    const o = outcomesFromAnswers(a, 'p');
    expect(o.map((x) => [x.key, x.correct])).toEqual([['p|r1|category', true], ['p|r2|name', false]]);
  });
  it('the plan compares the calibrated value when a calibration is given', () => {
    const rv: any = { items: [{ id: 'I1', kind: 'classify', room: 'r1', options: ['category', 'keep'], skill: 'name-reading' }], rooms: new Map() };
    const d: any = [{ item: 'I1', option: 'category', category: 'office', confidence: 0.9, reason: 'x' }];
    expect(planDecisions(d, rv, new Map()).auto).toHaveLength(1);
    expect(planDecisions(d, rv, new Map(), undefined, fit(synth(400))).auto).toHaveLength(0);
  });
});

describe('extent before function', () => {
  it('a decision on a room with an open geometric issue is asked, not applied', async () => {
    const { extentBlocked } = await import('../../src/lib/bm/ai/review');
    const p: any = { building: { spaces: [{ id: 'r1', number: '1', name: 'A / B', category: 'office', st: { category: 'extracted' } }, { id: 'r2', number: '2', name: 'C', category: 'office', st: {} }] } };
    const blocked = extentBlocked(p, [{ spaceIds: ['r1'], type: 'merged-space' }]);
    expect([...blocked]).toEqual(['r1']);
    const rv: any = { items: [{ id: 'I1', kind: 'classify', room: 'r1', options: ['category', 'keep'], skill: 'name-reading' }], rooms: new Map() };
    const d: any = [{ item: 'I1', option: 'category', category: 'storage', confidence: 0.95, reason: 'x' }];
    const plan = planDecisions(d, rv, new Map(), undefined, undefined, blocked);
    expect(plan.auto).toHaveLength(0); expect(plan.ask).toHaveLength(1);
  });
});
