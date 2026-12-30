// Engineering-value provenance (brief sections 10 and 11): AI inferences never overwrite engineer or drawing values,
// are kept apart from the engineer's answers, and unknown spaces are not silently classified as unconditioned.
import { describe, it, expect } from 'vitest';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { buildReview, planDecisions, applyPlan } from '../../src/lib/bm/ai/review';
import { resolveEngineeringValue } from '../../src/lib/bm/provenance';
import { register } from '../../src/lib/bm/schedule';
import { serializeProject, parseProject } from '../../src/lib/bm/projectfile';
import { DEFAULT_SETTINGS, type RawImport, type RawRoom, type P2, type Conditioning } from '../../src/lib/bm/types';

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const imp = (cond?: Conditioning): RawImport => {
  const room = (id: string, x0: number, x1: number, name: string, c?: Conditioning): RawRoom => ({ ref: { file: 'p.ifc', entity: id }, floorKey: 'p.ifc', ring: rect(x0, 0, x1, 5), name, conditioning: c });
  return { floors: [{ key: 'p.ifc', name: 'Level 1', order: 0, elevation: 0, floorToFloor: 3.5, src: {}, file: 'p.ifc' }], rooms: [room('A', 0, 5, 'ZXQ0', cond), room('B', 5, 10, 'OFFICE')], openings: [], levelMarks: [], findings: [], drawing: [], sources: [{ file: 'p.ifc', kind: 'ifc', role: 'plan', bytes: 1 }] };
};
const zx = (p: any) => p.building.spaces.find((s: any) => s.rawName === 'ZXQ0');
// the reviewer's fixture: the simulated response uses the actual generated item id
function runAi(c: any, a: Answers) {
  const p = buildProject(c, a), rv = buildReview(p, a);
  const it = rv.items.find((x) => x.room === zx(p).id)!; expect(it).toBeTruthy();
  const d = { item: it.id, option: 'category', category: 'office', conditioning: 'unconditioned' as Conditioning, confidence: 0.99, reason: 'fixture' };
  const plan = planDecisions([d], rv, new Map(p.building.spaces.map((s) => [s.id, s])));
  return { plan, after: applyPlan(a, plan) };
}

describe('AI never overwrites engineer or drawing values (section 10)', () => {
  it('source conditioning AC survives a confident AI "unconditioned", with its provenance', () => {
    const c = coordinate([imp('ac')]), a = emptyAnswers();
    expect(zx(buildProject(c, a))).toMatchObject({ conditioning: 'ac', st: { conditioning: 'extracted' } });
    const { plan, after } = runAi(c, a);
    expect(plan.conflicts).toEqual([expect.objectContaining({ field: 'conditioning', current: 'ac', proposed: 'unconditioned' })]);
    expect(after.spaces).toEqual({});                          // the engineer's answers are untouched
    const s = zx(buildProject(c, after));
    expect(s).toMatchObject({ conditioning: 'ac', st: { conditioning: 'extracted' }, category: 'office' });
    expect(s.st.category).toBe('ai-inferred');                 // the category was free: applied, but as an inference
  });
  it('a manual AC override survives too, and stays confirmed', () => {
    const c = coordinate([imp()]), a = emptyAnswers(); const id = zx(buildProject(c, a)).id;
    a.spaces[id] = { conditioning: 'ac' };
    const { plan, after } = runAi(c, a);                       // the room is still eligible for its other checks
    expect(plan.conflicts.map((x) => x.field)).toEqual(['conditioning']);
    expect(after.spaces[id]).toEqual({ conditioning: 'ac' });
    expect(zx(buildProject(c, after))).toMatchObject({ conditioning: 'ac', st: { conditioning: 'confirmed', category: 'ai-inferred' } });
  });
  it('an engineer value set after the proposal is checked again when the plan is applied', () => {
    const c = coordinate([imp()]), a = emptyAnswers(); const id = zx(buildProject(c, a)).id;
    const { plan } = runAi(c, a);
    const later: Answers = { ...structuredClone(a), spaces: { [id]: { category: 'storage' } } };
    const out = applyPlan(later, plan);
    expect(out.ai?.[id]?.category).toBeUndefined();
    expect(zx(buildProject(c, out))).toMatchObject({ category: 'storage', st: { category: 'confirmed' } });
  });
  it('an inference is confirmed only by the engineer, survives save and reopen, repeats and undo', () => {
    const c = coordinate([imp()]), a = emptyAnswers(); const id = zx(buildProject(c, a)).id;
    const { after } = runAi(c, a);
    const again = applyPlan(after, runAi(c, after).plan);      // repeated review: no change of origin, no duplication
    expect(again.ai?.[id]).toMatchObject({ category: 'office' }); expect(again.spaces).toEqual({});
    const f = parseProject(serializeProject({ name: 'x', coordinated: c, answers: again, settings: DEFAULT_SETTINGS }));
    expect(zx(buildProject(f.coordinated, f.answers)).st.category).toBe('ai-inferred');
    const accepted = structuredClone(f.answers); accepted.spaces[id] = { category: 'office' };   // engineer accepts
    expect(zx(buildProject(c, accepted)).st.category).toBe('confirmed');
    expect(zx(buildProject(c, a)).st.category).toBe('assumed');   // undo = the previous answers: the inference is gone
  });
  it('a bulk edit of the engineer replaces AI values on the rooms it covers', () => {
    const c = coordinate([imp()]), a = emptyAnswers(); const id = zx(buildProject(c, a)).id;
    const { after } = runAi(c, a); after.spaces[id] = { conditioning: 'ventilated' };
    expect(zx(buildProject(c, after))).toMatchObject({ conditioning: 'ventilated', st: { conditioning: 'confirmed' } });
  });
  it('resolveEngineeringValue ranks origins', () => {
    expect(resolveEngineeringValue('ac', 'confirmed', 'unconditioned', 'ai-inferred').accepted).toBe(false);
    expect(resolveEngineeringValue('ac', 'extracted', 'unconditioned', 'ai-inferred').conflict).toMatch(/disagrees/);
    expect(resolveEngineeringValue('unconditioned', 'unresolved', 'ac', 'ai-inferred').accepted).toBe(true);
    expect(resolveEngineeringValue('office', 'ai-inferred', 'storage', 'ai-inferred').accepted).toBe(true);
    expect(resolveEngineeringValue('ac', 'extracted', 'ac', 'ai-inferred')).toEqual({ value: 'ac', origin: 'extracted', accepted: false });
  });
});

describe('conditioning is resolved separately from the category (section 11)', () => {
  it('an unclassified space without evidence is unresolved (provisional value), and its area is reported', () => {
    const p = buildProject(coordinate([imp()]), emptyAnswers()), s = zx(p);
    expect(s.category).toBe('other');
    expect(s.st.conditioning).toBe('unresolved');
    const r = register(p).find((x) => x.key === 'condu');
    expect(r).toMatchObject({ st: 'unresolved' }); expect(r!.value).toMatch(/1 room, 25\.0 m², provisionally unconditioned/);
  });
  it('drawing data and engineer rules resolve it; a classified space keeps its category default as assumed', () => {
    expect(zx(buildProject(coordinate([imp('ac')]), emptyAnswers())).st.conditioning).toBe('extracted');
    const a = { ...emptyAnswers(), categories: { other: 'ventilated' as Conditioning } };
    expect(zx(buildProject(coordinate([imp()]), a))).toMatchObject({ conditioning: 'ventilated', st: { conditioning: 'confirmed' } });
    const office = buildProject(coordinate([imp()]), emptyAnswers()).building.spaces.find((s) => s.rawName === 'OFFICE')!;
    expect(office).toMatchObject({ conditioning: 'ac', st: { conditioning: 'assumed' } });
  });
});
