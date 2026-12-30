// Brief sections 12 and 13: several skills per room in dependency order, and issue-specific retrieval evaluated on
// questions whose evidence is known (relevant evidence found, wrong-source items excluded, budget respected).
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { planFor, roomPlan, SKILL_REGISTRY } from '../../src/lib/bm/ai/verify/plan';
import { isSkill } from '../../src/lib/bm/ai/verify/skills';
import { retrieveEvidence } from '../../src/lib/bm/ai/retrieval/retrieve';
import { geometryIssues } from '../../src/lib/bm/ai/geometry/issues';
import { MULTI, SIMPLE } from './fixtures';
import { STUB_PLAN } from './fixture-stub';

const build = (files: Record<string, string>, ans: Partial<Answers> = {}) => {
  const c = coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
  const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, ...ans } as Answers;
  for (const k of Object.keys(files)) a.floors[k] ??= { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 };
  return { c, a, p: buildProject(c, a) };
};

describe('engineering skills and plan', () => {
  it('every model skill named in the registry is a verifier skill', () => {
    for (const s of SKILL_REGISTRY) if (s.model) expect(isSkill(s.model)).toBe(true);
  });
  it('an unclassified room with a size discrepancy and no access triggers every relevant check, extent before function', () => {
    const { p } = build({ 's.dxf': SIMPLE });
    const s = { ...p.building.spaces[0], category: 'other' };
    const r = roomPlan(s as any, [{ code: 'size-tag', weight: 1, text: '' }, { code: 'access', weight: 0.6, text: '' }], [], { thermal: true });
    expect(r.plan).toEqual(expect.arrayContaining(['thermal-validation', 'topology', 'classification']));
    expect(r.plan[0]).toBe('thermal-validation');                                  // deterministic first
    expect(r.plan.indexOf('topology')).toBeLessThan(r.plan.indexOf('classification'));   // extent before function
    expect(r.calls).toEqual(['boundary', 'name-reading']);                         // one call per distinct model skill
  });
  it('issues resolved by the same evidence share one call; unrelated triggers add nothing', () => {
    expect(planFor(['missing-space', 'duplicate-space', 'outside-footprint']).map((s) => s.id)).toEqual(['missing-space']);
    expect(planFor([])).toEqual([]);
  });
  it('a geometric issue on a room adds its skill to that room without changing its classification state', () => {
    const { p } = build({ 'stub.dxf': STUB_PLAN });
    const issues = geometryIssues(p), s = p.building.spaces[0];
    const r = roomPlan(s, [], issues);
    expect(r.triggers).toContain('virtual-division'); expect(r.plan).toContain('functional-separation');
  });
});

describe('retrieval with known evidence', () => {
  it('a room: its own label inside, its neighbour through the door, the category card; ranked, with references and revision', () => {
    const { p, a } = build({ 's.dxf': SIMPLE });
    const r101 = p.building.spaces.find((s) => s.number === '101')!;
    const ev = retrieveEvidence(p, a, { roomId: r101.id, tokenBudget: 400 });
    const inside = ev.filter((e) => e.kind === 'label' && /inside/.test(e.text));
    expect(inside.some((e) => /OFFICE|101/.test(e.text))).toBe(true);
    expect(inside.every((e) => e.untrusted)).toBe(true);
    expect(ev.find((e) => e.kind === 'neighbour' && /door/.test(e.text))?.text).toMatch(/102/);
    expect(ev.some((e) => e.kind === 'knowledge')).toBe(true);
    expect(ev.every((e) => e.revision === ev[0].revision && e.ref)).toBe(true);
    for (let i = 1; i < ev.length; i++) expect(ev[i - 1].relevance).toBeGreaterThanOrEqual(ev[i].relevance);
  });
  it('no wrong-source items: labels from other floors are never retrieved', () => {
    const { p, a } = build(MULTI);
    const f0 = p.building.floors[0].id, room = p.building.spaces.find((s) => s.floorId === f0 && /OFFICE/i.test(s.name))!;
    const ev = retrieveEvidence(p, a, { roomId: room.id, tokenBudget: 2000, radius: 100 });
    const otherFloorNumbers = p.building.spaces.filter((s) => s.floorId !== f0).map((s) => s.number);
    expect(ev.filter((e) => e.kind === 'label' && otherFloorNumbers.some((n) => e.text.includes(`"${n}`) && !room.number.startsWith(n.slice(0, 1)))).length).toBe(0);
  });
  it('project memory: an engineer decision on a room of the same name is retrieved for the next one', () => {
    const { c, a: a0, p: p0 } = build(MULTI);
    const meetings = p0.building.spaces.filter((s) => /OPEN PLAN OFFICE/i.test(s.name));
    expect(meetings.length).toBeGreaterThan(1);
    const a = { ...a0, spaces: { [meetings[0].id]: { conditioning: 'ac' as const } } };
    const p = buildProject(c, a);
    const ev = retrieveEvidence(p, a, { roomId: meetings[1].id, tokenBudget: 400 });
    expect(ev.find((e) => e.kind === 'decision')?.text).toMatch(/conditioning ac/);
  });
  it('the token budget bounds the result', () => {
    const { p, a } = build({ 's.dxf': SIMPLE });
    const ev = retrieveEvidence(p, a, { roomId: p.building.spaces[0].id, tokenBudget: 20 });
    expect(ev.reduce((t, e) => t + e.text.length + 12, 0)).toBeLessThanOrEqual(80);
  });
});
