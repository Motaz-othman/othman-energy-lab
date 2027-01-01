import { describe, it, expect } from 'vitest';
import { classifyAiFailure, aiIndicator, needsVisual, investigationPlan, WorkflowTrace, exhaustedText, resetDate } from '../../src/lib/bm/ai/workflow';

describe('AI refusals: the user\'s credits vs the service', () => {
  it('own allowance codes are credit exhaustion', () => {
    for (const c of ['daily-allowance', 'monthly-credits', 'user-month-cap', 'project-month-cap']) expect(classifyAiFailure(429, c)).toBe('exhausted');
  });
  it('site budget, switched off, server errors and no connection are temporary unavailability', () => {
    for (const c of ['ai-switched-off', 'product-month-cap', 'day-cap', 'unverified-budget']) expect(classifyAiFailure(429, c)).toBe('unavailable');
    expect(classifyAiFailure(503)).toBe('unavailable'); expect(classifyAiFailure(500)).toBe('unavailable'); expect(classifyAiFailure(0)).toBe('unavailable');
  });
  it('busy, sign-in and other failures only fail the call', () => {
    expect(classifyAiFailure(429, 'busy')).toBe('busy'); expect(classifyAiFailure(401)).toBe('auth'); expect(classifyAiFailure(400)).toBe('failed');
  });
});

describe('status indicator', () => {
  const base = { enabled: true, consent: true, analysing: false, signedIn: true, allow: { state: 'ok', resets: { daily: '2027-01-02T00:00:00.000Z', monthly: '2027-02-01T00:00:00.000Z' }, month: { usedPct: 10 } } };
  it('active, analysing, low, exhausted', () => {
    expect(aiIndicator(base).state).toBe('active');
    expect(aiIndicator({ ...base, analysing: true }).state).toBe('analysing');
    expect(aiIndicator({ ...base, allow: { ...base.allow, state: 'low' } }).label).toBe('AI credits running low');
    const ex = aiIndicator({ ...base, allow: { ...base.allow, state: 'exhausted' } });
    expect(ex.label).toBe('AI off — credits exhausted'); expect(ex.tip).toMatch(/2 January 2027/);
  });
  it('the site\'s monthly pause and a failed service are unavailability, not the user\'s credits', () => {
    expect(aiIndicator({ ...base, allow: { ...base.allow, state: 'exhausted', paused: true } }).state).toBe('unavailable');
    expect(aiIndicator({ ...base, unavailable: true }).state).toBe('unavailable');
    expect(aiIndicator({ ...base, enabled: false }).state).toBe('unavailable');
  });
  it('credits used up during a run show exhausted; a declined project shows AI off for this project', () => {
    expect(aiIndicator({ ...base, exhausted: true }).state).toBe('exhausted');
    expect(aiIndicator({ ...base, consent: false }).state).toBe('declined');
  });
  it('the exhaustion message names the reset date (monthly when the month is used up)', () => {
    expect(exhaustedText(base.allow)).toBe('AI credits exhausted. Standard modelling continues. Your allowance resets on 2 January 2027.');
    expect(resetDate({ ...base.allow, month: { usedPct: 100 } })).toBe('1 February 2027');
  });
});

describe('escalation to the visual reading', () => {
  const p = (n: number) => ({ file: 'a.dxf', floorKey: 'a.dxf', labels: Array.from({ length: n }, (_, i) => ({ text: String(100 + i) })), image: {} });
  const rooms = (n: number) => Array.from({ length: n }, () => ({ floorKey: 'a.dxf' }));
  const arch = (named: number, multi: number) => ({ floorKey: 'a.dxf', rooms: [...Array.from({ length: named }, (_, i) => ({ labels: [{ kind: 'name', text: 'R' + i }] })), ...Array.from({ length: multi }, (_, i) => ({ labels: [{ kind: 'name', text: 'X' + i }, { kind: 'name', text: 'Y' + i }] }))] });
  it('a drawing the structured reading explains is not sent as an image', () => {
    expect(needsVisual(p(10), arch(10, 0), rooms(10), true).need).toBe(false);
  });
  it('no rooms, most labels outside rooms, several identities per room, or a failed structured reading escalate', () => {
    expect(needsVisual(p(10), arch(0, 0), [], true)).toMatchObject({ need: true, why: 'no rooms could be closed from the line work' });
    expect(needsVisual(p(10), arch(4, 0), rooms(4), true).need).toBe(true);
    expect(needsVisual(p(12), arch(9, 3), rooms(12), true).need).toBe(true);
    expect(needsVisual(p(10), arch(10, 0), rooms(10), false).need).toBe(true);
  });
  it('nothing to send without a rendered image', () => {
    expect(needsVisual({ ...p(10), image: undefined }, arch(0, 0), [], false).need).toBe(false);
  });
});

describe('advanced investigation', () => {
  it('runs once per model for unresolved discrepancies; skipped when low, exhausted or unavailable', () => {
    expect(investigationPlan({ unresolved: 3, low: false, alreadyFor: false, stop: null }).run).toBe(true);
    expect(investigationPlan({ unresolved: 0, low: false, alreadyFor: false, stop: null }).run).toBe(false);
    expect(investigationPlan({ unresolved: 3, low: false, alreadyFor: true, stop: null }).why).toBe('already investigated for this model');
    expect(investigationPlan({ unresolved: 3, low: true, alreadyFor: false, stop: null }).run).toBe(false);
    expect(investigationPlan({ unresolved: 3, low: false, alreadyFor: false, stop: 'exhausted' }).why).toBe('AI credits exhausted');
  });
});

describe('workflow trace', () => {
  it('records every stage as ran, skipped or failed with its reason, calls and cost; a halt stops the run', () => {
    const seen: number[] = []; const t = new WorkflowTrace((x) => seen.push(x.calls));
    t.set('extract', 'ran', '10 rooms'); t.set('interpret', 'ran', 'conventions', 2, 0.01); t.halt('exhausted');
    expect(t.stop).toBe('exhausted'); t.halt('unavailable'); expect(t.stop).toBe('exhausted');
    for (const r of t.rows) if (r.status === 'pending') t.set(r.id, 'skipped', 'AI credits exhausted');
    expect(t.done()).toBe(true); expect(t.calls).toBe(2); expect(t.json().stages.map((s) => s.status)).toEqual(['ran', 'ran', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(seen.length).toBeGreaterThan(3);
  });
});
