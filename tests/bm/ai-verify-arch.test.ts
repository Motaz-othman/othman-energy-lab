// Verification architecture: domain knowledge (RAG layer 3), independent consistency checks (a confident reading that
// fails one goes to the agent), skill selection, progressive evidence (facts, then simplified local geometry, then
// extracts only on request), decision cache, cache-aware pricing, the stable cached system prompt, and the building
// geometry checks that do not depend on classification. Scripted model only: no provider calls.
import { describe, it, expect } from 'vitest';
import { CARDS, knowledgeText, cardOf } from '../../src/lib/bm/ai/verify/knowledge';
import { context, suspicions, geometryChecks } from '../../src/lib/bm/ai/verify/checks';
import { selectSkill, SKILLS } from '../../src/lib/bm/ai/verify/skills';
import { outline } from '../../src/lib/bm/ai/verify/evidence';
import { runVerification, storageCache, cacheKey, reportLine, type SendResult } from '../../src/lib/bm/ai/verify/orchestrate';
import { buildReview, itemRows } from '../../src/lib/bm/ai/review';
import { categoryById } from '../../src/lib/bm/classify';
import { actualUsd, worstCaseUsd, MemoryLedger, type ModelAdapter, type ModelTurn } from '../../src/lib/bm/ai/controller';
import { handle, type Deps } from '../../src/lib/bm/ai/endpoint';

type P = [number, number];
const rect = (x: number, y: number, w: number, h: number): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const area = (r: P[]) => Math.abs(r.reduce((s, p, k) => { const q = r[(k + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const wall = (a: P, b: P, adj?: string, open?: 'door' | 'passage' | 'window') => ({ kind: 'wall', boundary: adj ? 'interior' : 'exterior', adjacentSpaceId: adj, vertices: [a, b], openings: open ? [{ type: open, width: 0.9 }] : [], physicalId: 'X' + Math.random() });
const space = (id: string, name: string, number: string, category: string, ring: P[], surfaces: any[], floorId = 'F1', extra: any = {}) =>
  ({ id, name, rawName: name, number, category, floorId, floorArea: area(ring), rings: [ring], surfaces, source: { file: 'a.dxf', entity: 'E' + id }, ...extra });

// a 120 m² "TOILET" (confident name, impossible size), an office with no door, two rooms with the same number, a normal office
const project: any = { findings: [], building: { floors: [{ id: 'F1', name: 'Level 1', index: 0 }], spaces: [
  space('T1', 'TOILET', '101', 'toilet', rect(0, 0, 12, 10), [wall([12, 0], [12, 10], 'O1', 'door')]),
  space('O1', 'OFFICE', '102', 'office', rect(12, 0, 4, 4), [wall([12, 10], [12, 0], 'T1', 'door')]),
  space('O2', 'OFFICE', '103', 'office', rect(20, 0, 4, 4), [wall([20, 0], [24, 0])]),
  space('S1', 'STORE', '104', 'storage', rect(30, 0, 3, 3), [wall([33, 0], [33, 3], 'S2', 'door')]),
  space('S2', 'STORE', '104', 'storage', rect(33, 0, 3, 3), [wall([33, 3], [33, 0], 'S1', 'door')]),
] } };

describe('domain knowledge', () => {
  it('every card is a real category with a sane range, and the text lists them all with the zoning rules', () => {
    for (const c of CARDS) { expect(categoryById(c.id).id).toBe(c.id); expect(c.hard[0]).toBeLessThanOrEqual(c.typ[0]); expect(c.hard[1]).toBeGreaterThanOrEqual(c.typ[1]); }
    const t = knowledgeText();
    for (const c of CARDS) expect(t).toContain(c.id + ':');
    expect(t).toMatch(/enclosed space .* stays a separate zone/i); expect(t).toMatch(/alcove/i);
  });
});

describe('independent consistency checks', () => {
  const cx = context(project), by = (id: string) => project.building.spaces.find((s: any) => s.id === id);
  it('a confident reading with an impossible area is doubted', () => expect(suspicions(by('T1'), cx).map((x) => x.code)).toContain('area'));
  it('an office with no door or passage is doubted', () => expect(suspicions(by('O2'), cx).map((x) => x.code)).toEqual(['access']));
  it('the same room number on both sides of a wall offers a merge', () => { const d = suspicions(by('S1'), cx).find((x) => x.code === 'same-number')!; expect(d.merge).toBe('S2'); });
  it('a normal office is not doubted', () => expect(suspicions(by('O1'), cx)).toEqual([]));
  it('skills are chosen by code from the kind of doubt', () => {
    expect(selectSkill({ kind: 'classify', doubts: [] })).toBe('name-reading');
    expect(selectSkill({ kind: 'untagged', doubts: [] })).toBe('space-identification');
    expect(selectSkill({ kind: 'suspect', doubts: [{ code: 'area', weight: 1, text: '' }] })).toBe('consistency');
    expect(selectSkill({ kind: 'suspect', doubts: [{ code: 'same-number', weight: 1, text: '' }] })).toBe('boundary');
    expect(selectSkill({ kind: 'suspect', doubts: [{ code: 'vertical', weight: 0.6, text: '' }] })).toBe('vertical');
  });
});

describe('review queue with suspects and evidence levels', () => {
  const rv = buildReview(project, { spaces: {} } as any);
  it('confidently classified rooms that fail a check are queued as suspects with the skill they need', () => {
    const k = rv.items.map((i) => [i.kind, i.room, i.skill]);
    expect(k).toContainEqual(['suspect', 'T1', 'consistency']); expect(k).toContainEqual(['suspect', 'O2', 'consistency']);
    expect(k).toContainEqual(['suspect', 'S1', 'boundary']);
    expect(rv.items.find((i) => i.room === 'O1')).toBeUndefined();
  });
  it('outline doubts carry local geometry from the first round; others carry facts only', () => {
    const s1 = rv.items.find((i) => i.room === 'S1')!, t1 = rv.items.find((i) => i.room === 'T1')!;
    expect(s1.geometry).toMatch(/^outline \(m\): 0,0 3,0 3,3 0,3/); expect(t1.geometry).toBeUndefined();
    expect(s1.options).toContain('merge:' + rv.refs.get('S2'));
    const row = itemRows(rv); expect(row).toContain('doubt:'); expect(row).not.toMatch(/\b3[03],\d/);   // no absolute coordinates
  });
  it('outlines are simplified, local and capped at 16 points', () => {
    const ring: P[] = Array.from({ length: 64 }, (_, i) => [1000 + 5 * Math.cos(i / 10), 2000 + 5 * Math.sin(i / 10)] as P);
    const o = outline({ rings: [ring] } as any);
    expect(o.length).toBeLessThanOrEqual(16); expect(Math.min(...o.map((p) => p[0]))).toBe(0); expect(Math.min(...o.map((p) => p[1]))).toBe(0);
  });
});

describe('progressive orchestration', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it('round 1 facts; unsure items again with geometry; confident answers cached and reused without a call', async () => {
    const bodies: any[] = [];
    const send = async (b: any): Promise<SendResult> => {
      bodies.push(b);
      const decisions = b.items.map((it: any) => {
        if (b.level === 0 && it.kind === 'suspect' && /TOILET/.test(b.review.split('\n').find((l: string) => l.startsWith(it.id + ' ')))) return { item: it.id, option: 'keep', confidence: 0.4, reason: 'unsure', needsView: true };
        return { item: it.id, option: it.options.includes('category') ? 'category' : 'keep', category: 'storage', confidence: 0.9, reason: 'clear' };
      });
      return { ok: true, status: 200, decisions, usd: 0.001, trace: { in: 100, out: 20, cacheRead: 2000, cacheWrite: 0, ms: 5 } };
    };
    const store = mem(), cache = storageCache(store);
    const r = await runVerification(project, { spaces: {} } as any, { projectId: 'p1', revision: 'r1', send, cache });
    expect(bodies[0].level).toBe(0); expect(bodies.some((b) => b.level === 1 && /outline \(m\)/.test(b.review))).toBe(true);
    expect(r.report.escalated.geometry).toBe(1); expect(r.report.tokens.cacheRead).toBeGreaterThan(0);
    expect(new Set(bodies.map((b) => b.skill)).size).toBeGreaterThan(1);              // one skill per batch
    for (const b of bodies) expect(new Set(b.items.map((i: any) => r.review.items.find((x) => x.id === i.id)!.skill)).size).toBe(1);
    await new Promise((ok) => setTimeout(ok, 0));
    const n = bodies.length, again = await runVerification(project, { spaces: {} } as any, { projectId: 'p1', revision: 'r1', send, cache: storageCache(store) });
    expect(again.report.cached).toBeGreaterThan(0); expect(bodies.length - n).toBeLessThan(n);
    expect(reportLine(again.report).tip).toMatch(/Reused from earlier checks: [1-9]/);
  });
  it('cache keys ignore item ids and neighbour refs', () => {
    const rv = buildReview(project, { spaces: {} } as any), it = rv.items[0];
    expect(cacheKey({ ...it, id: 'I99' }, rv)).toBe(cacheKey(it, rv));
  });
  it('a failed request stops the run and is reported', async () => {
    const r = await runVerification(project, { spaces: {} } as any, { projectId: 'p1', revision: 'r1', send: async () => ({ ok: false, status: 429, error: 'Daily AI allowance used up.' }) });
    expect(r.report.failed).toMatch(/allowance/); expect(r.report.batches.length).toBe(1);
  });
});

describe('cache-aware pricing and the cached system prompt', () => {
  it('cache reads cost 0.1x and writes 1.25x the input rate; the worst case covers a cache write', () => {
    const m = 'claude-sonnet-5-6';
    expect(actualUsd(m, { input: 0, output: 0, cacheRead: 1e6 })).toBeCloseTo(0.2);
    expect(actualUsd(m, { input: 0, output: 0, cacheWrite: 1e6 })).toBeCloseTo(2.5);
    expect(worstCaseUsd(m, 10000, 0)!).toBeGreaterThanOrEqual(actualUsd(m, { input: 0, output: 0, cacheWrite: 12000 }));
  });
  it('every verification batch sends the same system prompt (skills and knowledge inside it) and gets a trace back', async () => {
    const systems: string[] = [], tasks: string[] = [];
    const adapter: ModelAdapter = { async call(req) { systems.push(req.system); tasks.push(JSON.stringify(req.messages[0].content)); return { text: '', toolCalls: [{ id: 't1', name: 'decide', input: { decisions: [{ item: 'I1', option: 'keep', confidence: 0.9, reason: 'ok' }] } }], usage: { input: 50, output: 10, cacheRead: 2400, cacheWrite: 0 }, stop: 'tool_use' } as ModelTurn; } };
    const ledger = new MemoryLedger();
    const deps: Deps = { enabled: true, verifyToken: async () => 'u1', guestId: async () => 'g', ledger, adapter: () => adapter, evalUser: () => null };
    let n = 0;
    const post = (skill: string, level: number) => handle(new Request('https://x/api', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ consent: true, role: 'verifier', project: 'p1', revision: 'r1', requestId: 'req' + ++n + 'abcdef', skill, level, review: 'I1 suspect R1 | name:TOILET', items: [{ id: 'I1', kind: 'suspect', options: ['keep', 'category'] }] }) }), deps);
    const a = await (await post('consistency', 0)).json(), b = await (await post('boundary', 1)).json(), c = await (await post('not-a-skill', 7)).json();
    expect(systems[0]).toBe(systems[1]); expect(systems[0]).toBe(systems[2]);
    expect(systems[0]).toContain('Skills (each batch names'); expect(systems[0]).toContain('Category reference');
    expect(tasks[0]).toContain('Skill: consistency. Evidence level 0'); expect(tasks[1]).toContain('Skill: boundary. Evidence level 1'); expect(tasks[2]).toContain('Skill: name-reading. Evidence level 0');
    expect(a.trace).toMatchObject({ skill: 'consistency', level: 0, cacheRead: 2400 }); expect(b.decisions).toHaveLength(1); expect(c.trace.skill).toBeNull();
    expect(JSON.stringify(a.trace)).not.toMatch(/TOILET/);
  });
});

describe('building geometry checks (independent of classification)', () => {
  const sq = (id: string, f: string, x: number, y: number, cat = 'office', extra: any = {}) => space(id, 'R' + id, id, cat, rect(x, y, 5, 5), [], f, extra);
  it('a storey drawn with another origin is reported with the shift that would align it', () => {
    const floors = [{ id: 'A', name: 'Ground', index: 0 }, { id: 'B', name: 'First', index: 1 }];
    const sp = [sq('a1', 'A', 0, 0), sq('a2', 'A', 5, 0), sq('a3', 'A', 0, 5), sq('a4', 'A', 5, 5), sq('b1', 'B', 100, 0), sq('b2', 'B', 105, 0), sq('b3', 'B', 100, 5), sq('b4', 'B', 105, 5)];
    const g = geometryChecks({ findings: [], building: { floors, spaces: sp } } as any);
    const f = g.findings.find((x) => x.code === 'floor-alignment')!;
    expect(f.text).toContain('shifted by -100, 0 m'); expect(g.stats.alignedPairs).toBe(0);
    const ok = geometryChecks({ findings: [], building: { floors, spaces: sp.map((s: any) => s.floorId === 'B' ? { ...s, rings: [s.rings[0].map(([x, y]: P) => [x - 100, y])] } : s) } } as any);
    expect(ok.stats.alignedPairs).toBe(1); expect(ok.findings.filter((x) => x.code === 'floor-alignment')).toEqual([]);
  });
  it('floor area enclosed by rooms but in none of them is reported', () => {
    const ring = [sq('1', 'A', 0, 0), sq('2', 'A', 5.2, 0), sq('3', 'A', 10.4, 0), sq('4', 'A', 0, 5.2), sq('6', 'A', 10.4, 5.2), sq('7', 'A', 0, 10.4), sq('8', 'A', 5.2, 10.4), sq('9', 'A', 10.4, 10.4)];
    const g = geometryChecks({ findings: [], building: { floors: [{ id: 'A', name: 'G', index: 0 }], spaces: ring } } as any);
    const u = g.findings.find((x) => x.code === 'uncovered')!; expect(u.value).toBeGreaterThan(20); expect(u.value).toBeLessThan(30);
  });
  it('a lift on one storey only, and an interior face without its twin, are reported', () => {
    const floors = [{ id: 'A', name: 'G', index: 0 }, { id: 'B', name: '1', index: 1 }];
    const lift = sq('L', 'A', 0, 0, 'lift', { shaftGroup: 'V1' }); const o = sq('O', 'B', 20, 20);
    lift.surfaces = [{ kind: 'wall', boundary: 'interior', adjacentSpaceId: 'O', physicalId: 'P1', vertices: [[0, 0], [5, 0]], openings: [] }];
    const g = geometryChecks({ findings: [], building: { floors, spaces: [lift, o] } } as any);
    expect(g.findings.map((x) => x.code)).toEqual(expect.arrayContaining(['vertical-continuity', 'adjacency-reciprocity']));
    expect(g.stats.reciprocal).toBe(0); expect(g.stats.interiorSurfaces).toBe(1);
  });
  it('cards cover the categories the checks rely on', () => { expect(cardOf('toilet')!.hard[1]).toBeLessThan(120); expect(SKILLS.boundary.firstEvidence).toBe('geometry'); });
});

import { coreShift } from '../../src/lib/bm/coordinate';
describe('storeys drawn on different origins', () => {
  const cores: [number, number][] = [[0, 0], [30, 0], [30, 20], [5, 40], [50, 12]];
  it('cores that line up as drawn: aligned, never moved', () => expect(coreShift(cores, cores.map(([x, y]) => [x + 0.3, y] as [number, number])).verdict).toBe('aligned'));
  it('cores that line up only under one shift: the shift is found', () => {
    const r = coreShift(cores, cores.map(([x, y]) => [x - 36.8, y + 2] as [number, number]));
    expect(r.verdict).toBe('shifted'); expect(r.d[0]).toBeCloseTo(36.8); expect(r.d[1]).toBeCloseTo(-2); expect(r.n).toBe(5);
  });
  it('unrelated cores (different buildings or too few): no shift is invented', () => {
    expect(coreShift(cores, [[100, 100], [140, 170], [190, 120]]).verdict).toBe('unknown');
    expect(coreShift([[0, 0]], [[10, 0]]).verdict).toBe('unknown');
  });
});
