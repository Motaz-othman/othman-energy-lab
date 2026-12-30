// Background verification: the deterministic review queue (which rooms, which answers), the verifier's decide tool
// (only offered options, valid codes), the plan (confident changes at once, merges always approved), and the endpoint
// limits. Scripted model only: no provider calls.
import { describe, it, expect } from 'vitest';
import { buildReview, itemRows, checkDecision, planDecisions, applyPlan, type Decision } from '../../src/lib/bm/ai/review';
import { runAgent, MemoryLedger, type ModelAdapter, type ModelTurn, type RunInput } from '../../src/lib/bm/ai/controller';

const rect = (x: number, y: number, w: number, h: number): [number, number][] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const wall = (a: [number, number], b: [number, number], adj?: string, open?: 'door' | 'passage' | 'window') =>
  ({ kind: 'wall', boundary: adj ? 'interior' : 'exterior', adjacentSpaceId: adj, vertices: [a, b], openings: open ? [{ type: open }] : [] });
const space = (id: string, name: string, number: string, category: string, ring: [number, number][], surfaces: any[]) =>
  ({ id, name, rawName: name, number, category, floorId: 'F1', floorArea: Math.abs(ring.reduce((s, p, k) => { const q = ring[(k + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, rings: [ring], surfaces, source: { file: 'a.dxf', entity: 'E' + id } });

// office S1 (named), untagged S2 open to S1 through a passage, "MISC" S3 (unclassified), store S4 answered by the engineer
const project: any = { building: { floors: [{ id: 'F1', name: 'Level 1' }], spaces: [
  space('S1', 'OFFICE', '101', 'office', rect(0, 0, 5, 4), [wall([5, 0], [5, 4], 'S2', 'passage'), wall([0, 0], [5, 0])]),
  space('S2', 'Unidentified space 7', '7', 'other', rect(5, 0, 2, 4), [wall([5, 4], [5, 0], 'S1', 'passage'), wall([7, 0], [7, 4], 'S3', 'door')]),
  space('S3', 'MISC', '103', 'other', rect(7, 0, 3, 4), [wall([7, 4], [7, 0], 'S2', 'door'), wall([10, 0], [10, 4])]),
  space('S4', 'X', '104', 'other', rect(10, 0, 2, 2), []),
  space('S5', 'Unidentified space 9', '9', 'other', rect(20, 0, 0.5, 0.5), []),
] } };

describe('review queue', () => {
  const rv = buildReview(project, { spaces: { S4: { category: 'storage' } } } as any);
  it('queues unclassified and untagged rooms only, skips answered and tiny ones, classify first', () => {
    expect(rv.items.map((i) => [i.id, i.kind, i.room])).toEqual([['I1', 'classify', 'S3'], ['I2', 'untagged', 'S2']]);
  });
  it('untagged: auto numbers hidden; merge offered only to a neighbour joined by a passage', () => {
    const u = rv.items[1];
    expect(u.facts.number).toBe(''); expect(u.facts.name).toBe('');
    expect(u.options).toEqual(['keep', 'name', 'merge:' + rv.refs.get('S1')]);
    expect(u.facts.neighbours.find((n) => n.via === 'door')!.number).toBe('103');
  });
  it('rows carry no coordinates and no internal ids', () => {
    const t = itemRows(rv);
    expect(t).toContain('name:MISC'); expect(t).toContain('4 x 3 m');
    expect(t).not.toMatch(/S[1-5]\b|a\.dxf|ES\d/);
  });
  it('checks decisions against the offered options and codes', () => {
    const ok: Decision = { item: 'I1', option: 'category', category: 'storage', confidence: 0.9, reason: 'misc store' };
    expect(checkDecision(ok, rv)).toBeNull();
    expect(checkDecision({ ...ok, option: 'merge:R1' }, rv)).toBe('option not offered');
    expect(checkDecision({ ...ok, category: 'spaceship' }, rv)).toBe('category');
    expect(checkDecision({ ...ok, item: 'I9' }, rv)).toBe('unknown item');
    expect(checkDecision({ ...ok, item: 'I2', option: 'name', name: '<b>x</b>' }, rv)).toBe('name');
  });
  it('plan: confident categories applied as one step, merges wait for approval, unsure ones asked, views listed', () => {
    const sp = new Map(project.building.spaces.map((s: any) => [s.id, s]));
    const r1 = rv.refs.get('S1')!;
    const plan = planDecisions([
      { item: 'I1', option: 'category', category: 'storage', confidence: 0.9, reason: 'store' },
      { item: 'I1', option: 'keep', confidence: 1, reason: 'duplicate ignored' },
      { item: 'I2', option: 'merge:' + r1, confidence: 0.95, reason: 'alcove of the office' },
    ], rv, sp as any);
    expect(plan.auto).toEqual([{ room: 'S3', change: { category: 'storage' }, reason: 'store', confidence: 0.9, skill: expect.any(String) }]);
    expect(plan.merges[0].rooms).toEqual(['a.dxf|ES2', 'a.dxf|ES1']);
    const unsure = planDecisions([{ item: 'I1', option: 'category', category: 'storage', confidence: 0.5, reason: '?' }, { item: 'I2', option: 'keep', confidence: 0.2, reason: '?', needsView: true }], rv, sp as any);
    expect(unsure.ask.length).toBe(1); expect(unsure.views).toEqual(['I2']); expect(unsure.auto.length).toBe(0);
    const base = { spaces: { S4: { category: 'storage' } } } as any;
    expect(applyPlan(base, plan).edits).toBeUndefined();
    const a = applyPlan(base, plan, new Set([0]));
    expect(a.ai?.S3).toMatchObject({ category: 'storage' }); expect(a.spaces.S3).toBeUndefined();   // an AI inference, not an engineer answer expect(a.edits![0]).toMatchObject({ op: 'merge', rooms: ['a.dxf|ES2', 'a.dxf|ES1'] });
    expect(base.spaces.S3).toBeUndefined();
  });
});

describe('verifier agent', () => {
  const turn = (input: any): ModelTurn => ({ text: '', toolCalls: [{ id: 't1', name: 'decide', input }], usage: { input: 3000, output: 400 }, stop: 'tool_use' });
  const script = (...t: ModelTurn[]): ModelAdapter & { n: number; first?: any } => { const a: any = { n: 0, async call(r: any) { a.n++; a.first ||= r; return t.shift() || { text: 'x', toolCalls: [], usage: { input: 1, output: 1 }, stop: 'end' }; } }; return a; };
  const inp = (o: Partial<RunInput> = {}): RunInput => ({ role: 'verifier', kind: 'quick', user: { id: 'u1', tier: 'registered' }, project: 'p1', requestId: 'req-v-' + Math.random().toString(36).slice(2, 10), model: 'claude-sonnet-5-6', system: 's', task: 'Decide each item.', documents: [{ id: 'items', text: 'I1 classify R1 | …' }], consent: true, credits: 0,
    view: { revision: 'rev', entities: new Map(), rooms: new Map(), items: new Map([['I1', { kind: 'classify', options: ['keep', 'category'] }], ['I2', { kind: 'untagged', options: ['keep', 'name', 'merge:R3'] }]]) }, ...o });
  it('records valid decisions, refuses the rest, and stops after the decide call (one paid turn)', async () => {
    const a = script(turn({ decisions: [
      { item: 'I1', option: 'category', category: 'storage', confidence: 0.9, reason: 'store' },
      { item: 'I2', option: 'merge:R9', confidence: 0.9, reason: 'not offered' },
      { item: 'I2', option: 'name', name: 'Corridor', category: 'circulation', confidence: 0.8, reason: 'long and narrow' },
      { item: 'I1', option: 'category', category: 'nope', confidence: 0.9, reason: 'bad code' },
      { item: 'I7', option: 'keep', confidence: 0.9, reason: 'unknown' },
    ] }));
    const r = await runAgent(inp(), a, new MemoryLedger());
    expect(r.ok).toBe(true); expect(a.n).toBe(1);
    expect(r.decisions!.map((d) => d.item + ':' + d.option)).toEqual(['I1:category', 'I2:name']);
    expect(r.rejected.map((x) => x.why)).toEqual(['I2: option not offered', 'I1: item already decided', 'I7: unknown item']);
  });
  it('guests cannot run verification', async () => {
    const a = script();
    expect((await runAgent(inp({ user: { id: 'g', tier: 'guest' } }), a, new MemoryLedger())).error).toBe('sign-in-required');
    expect(a.n).toBe(0);
  });
  it('drawing extracts go before the text in the first message', async () => {
    const a = script(turn({ decisions: [] }));
    await runAgent(inp({ images: [{ mediaType: 'image/png', data: 'iVBORw0KGgo=' }] }), a, new MemoryLedger());
    const c = a.first.messages[0].content;
    expect(c[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/png' } }); expect(c[1].type).toBe('text');
  });
});
