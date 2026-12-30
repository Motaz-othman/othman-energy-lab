// Brief sections 8 and 9: typed geometric issues, locally generated candidates, simulation, validation by candidate id
// and revision, confirmation of consequential corrections, and the bounded reasoning loop. No model is called: the
// agent is a stub that returns option ids, as the real one does through the decide tool.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { geometryIssues } from '../../src/lib/bm/ai/geometry/issues';
import { geometryCandidates, KEEP } from '../../src/lib/bm/ai/geometry/candidates';
import { investigateIssue } from '../../src/lib/bm/ai/geometry/simulate';
import { applyGeometryDecision, geometryItems, reasoningLoop } from '../../src/lib/bm/ai/geometry/investigate';
import { modelRevision } from '../../src/lib/bm/ai/verify/fingerprint';
import { runAgent, MemoryLedger, type ModelAdapter } from '../../src/lib/bm/ai/controller';
import { STUB_PLAN as PLAN } from './fixture-stub';

const setup = () => {
  const c = coordinate([readDxf(PLAN, 'stub.dxf', 'stub.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: PLAN.length })]);
  const a0: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, floors: { 'stub.dxf': { elevation: 0, floorToFloor: 3, ceilingHeight: 3 } } } as Answers;
  const full = buildProject(c, a0);
  // the engineer deletes one of the two rooms: the walls still enclose its floor
  const gone = full.building.spaces[0];
  const a: Answers = { ...a0, edits: [{ t: 1, op: 'delete', room: gone.source.file + '|' + gone.source.entity }] };
  return { c, a, p: buildProject(c, a), full, gone };
};

describe('geometric issues and candidates', () => {
  it('a deleted room is a missing-space issue on its floor region, with a stable id', () => {
    const { p, c, a, gone } = setup();
    const miss = geometryIssues(p).filter((i) => i.type === 'missing-space');
    expect(miss).toHaveLength(1);
    expect(miss[0].spaceIds).toEqual([]);
    expect(miss[0].region!.area).toBeCloseTo(gone.floorArea, 1);
    expect(geometryIssues(buildProject(c, a)).find((i) => i.type === 'missing-space')!.id).toBe(miss[0].id);
  });
  it('candidates: keep, and a room over the uncovered area carrying the drawing labels found there; never AI geometry', () => {
    const { p, c, a } = setup();
    const issue = geometryIssues(p).find((i) => i.type === 'missing-space')!;
    const cs = geometryCandidates(issue, p, c, a);
    expect(cs[0].id).toBe(KEEP);
    const add = cs.find((x) => x.change.edits?.[0].op === 'add')!;
    expect(add.consequential).toBe(true);
    expect(add.id).toMatch(/^c[0-9a-z]{8}$/);
    expect((add.change.edits![0] as any).labels.length).toBeGreaterThan(0);
  });
  it('simulation measures the effect: the issue is resolved, unexplained area falls, nothing gets worse', () => {
    const { p, c, a, gone } = setup();
    const issue = geometryIssues(p).find((i) => i.type === 'missing-space')!;
    const inv = investigateIssue(issue, p, c, a);
    const add = inv.candidates.find((x) => x.id !== KEEP)!, s = inv.assessments.get(add.id)!;
    expect(s.valid).toBe(true); expect(s.resolves).toBe(true); expect(s.improves).toBe(true);
    expect(s.delta.rooms).toBe(1); expect(s.delta.unexplained).toBeCloseTo(-gone.floorArea, 0);
    expect(inv.assessments.get(KEEP)!.summary).toBe('no change');
  });
});

describe('selecting and applying a correction', () => {
  it('a consequential correction needs confirmation; once confirmed it is an ordinary edit that records why', () => {
    const { p, c, a, full } = setup();
    const issue = geometryIssues(p).find((i) => i.type === 'missing-space')!;
    const cand = geometryCandidates(issue, p, c, a).find((x) => x.id !== KEEP)!;
    const d = { issue: issue.id, candidate: cand.id, revision: modelRevision(p), confidence: 0.8, reason: 'labels inside, walls enclose it', by: 'ai' as const };
    expect(applyGeometryDecision(d, p, c, a).status).toBe('needs-confirmation');
    const r = applyGeometryDecision(d, p, c, a, { confirmed: true, now: 5 });
    expect(r.status).toBe('applied');
    const ans = (r as any).answers as Answers;
    const e = ans.edits!.at(-1)!;
    expect(e.why).toMatchObject({ by: 'ai', issue: issue.id, candidate: cand.id, confidence: 0.8, confirmed: true });
    const after = buildProject(c, ans);
    expect(after.building.spaces).toHaveLength(full.building.spaces.length);
    expect(geometryIssues(after).some((i) => i.id === issue.id)).toBe(false);
    // undo is removing the edit: the issue comes back
    expect(geometryIssues(buildProject(c, { ...ans, edits: ans.edits!.slice(0, -1) })).some((i) => i.id === issue.id)).toBe(true);
  });
  it('stale revisions, unknown issues, unknown candidates and invented ids are refused', () => {
    const { p, c, a } = setup();
    const issue = geometryIssues(p).find((i) => i.type === 'missing-space')!;
    const cand = geometryCandidates(issue, p, c, a).find((x) => x.id !== KEEP)!;
    const ok = { issue: issue.id, candidate: cand.id, revision: modelRevision(p), confidence: 0.8, reason: 'r', by: 'ai' as const };
    expect(applyGeometryDecision({ ...ok, revision: 'r0000000' }, p, c, a)).toEqual({ status: 'rejected', why: expect.stringMatching(/stale/) });
    expect(applyGeometryDecision({ ...ok, issue: 'GIxxxx' }, p, c, a)).toEqual({ status: 'rejected', why: expect.stringMatching(/unknown/) });
    expect(applyGeometryDecision({ ...ok, candidate: 'c12345678' }, p, c, a)).toEqual({ status: 'rejected', why: 'unknown candidate' });
    expect(applyGeometryDecision({ ...ok, candidate: KEEP }, p, c, a)).toEqual({ status: 'kept' });
  });
});

describe('the reasoning loop', () => {
  it('without an agent, a rule proposes only an unambiguous candidate; issues with no alternative stay unresolved', async () => {
    const { p, c, a } = setup();
    const r = await reasoningLoop(p, c, a);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ needsConfirmation: true, decision: { by: 'rule' } });
    expect(r.unresolved.every((u) => u.issue.type !== 'missing-space')).toBe(true);
  });
  it('the agent chooses among offered ids; keep and unknown options are not proposals', async () => {
    const { p, c, a } = setup();
    const keepAll = await reasoningLoop(p, c, a, { decide: async (items) => items.map((it) => ({ item: it.id, option: KEEP, confidence: 0.9, reason: 'cannot tell' })) });
    expect(keepAll.proposals).toHaveLength(0);
    const bogus = await reasoningLoop(p, c, a, { decide: async (items) => items.map((it) => ({ item: it.id, option: 'c00000000', confidence: 0.9, reason: 'x' })) });
    expect(bogus.proposals).toHaveLength(0); expect(bogus.unresolved.some((u) => u.why === 'no decision')).toBe(true);
    const pick = await reasoningLoop(p, c, a, { decide: async (items) => items.map((it) => ({ item: it.id, option: it.options[1], confidence: 0.85, reason: 'labels inside' })) });
    expect(pick.proposals).toHaveLength(1); expect(pick.proposals[0].decision.by).toBe('ai');
  });
  it('the loop is bounded: issues beyond the limit are deferred, not dropped silently', async () => {
    const { p, c, a } = setup();
    const r = await reasoningLoop(p, c, a, { maxIssues: 0 });
    expect(r.investigated).toBe(0); expect(r.deferred).toBe(geometryIssues(p).length);
  });
  it('geometry items list measured effects and offer candidate ids only', () => {
    const { p, c, a } = setup();
    const issue = geometryIssues(p).find((i) => i.type === 'missing-space')!;
    const [it] = geometryItems([investigateIssue(issue, p, c, a)]);
    expect(it.options[0]).toBe(KEEP); expect(it.text).toMatch(/unexplained -\d/); expect(it.text).not.toMatch(/\d+\.\d+,\s*-?\d+\.\d+/);
  });
});

describe('controller validation of geometry decisions', () => {
  const run = async (decisions: any[]) => {
    const adapter: ModelAdapter = { call: async () => ({ text: '', stop: 'tool_use', usage: { input: 100, output: 50 }, toolCalls: [{ id: 't1', name: 'decide', input: { decisions } }] }) };
    return runAgent({ role: 'verifier', kind: 'quick', user: { id: 'u:1', tier: 'registered' }, project: 'p1', requestId: 'req-geom-1', model: 'claude-sonnet-5-6', system: 's', task: 't', documents: [],
      view: { revision: 'r1', entities: new Map(), rooms: new Map(), items: new Map([['G1', { kind: 'geometry', options: [KEEP, 'cabc12345'] }]]) }, consent: true }, adapter, new MemoryLedger());
  };
  it('accepts an offered candidate id; refuses ids not offered and any category, name or conditioning', async () => {
    expect((await run([{ item: 'G1', option: 'cabc12345', confidence: 0.8, reason: 'x' }])).decisions).toHaveLength(1);
    const r1 = await run([{ item: 'G1', option: 'c99999999', confidence: 0.8, reason: 'x' }]);
    expect(r1.decisions || []).toHaveLength(0); expect(r1.rejected.map((x) => x.why)).toEqual(['G1: option not offered']);
    const r2 = await run([{ item: 'G1', option: 'cabc12345', category: 'office', confidence: 0.8, reason: 'x' }]);
    expect(r2.rejected.map((x) => x.why)).toEqual(['G1: a geometry decision is a candidate id only']);
  });
});
