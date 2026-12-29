// Browser AI client on a real public drawing: only the consented fields leave the device (no coordinates, rings or files),
// the request passes the server's own checks, approved proposals become ordinary edits and a stale one is refused.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { buildRequest, viewOf, applyApproved, revisionOf, payloadSummary } from '../../src/lib/bm/ai/client';
import { LIMITS } from '../../src/lib/bm/ai/limits';
import type { Proposal } from '../../src/lib/bm/ai/controller';

const b = new Uint8Array(fs.readFileSync('tests/bm/real/BFP-TP-02-clean.dxf'));
const raw: any = coordinate([readDxf(b, 'TP-02.dxf', 'TP-02.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length })]);
const p = buildProject(raw, emptyAnswers(), DEFAULT_SETTINGS);
const s0 = p.building.spaces[0];

describe('AI client', () => {
  it('sends only consented fields within the server limits', () => {
    const body = buildRequest({ role: 'architect', task: 'check', projectId: 'local', raw, project: p });
    const txt = JSON.stringify(body);
    expect(txt.length).toBeLessThan(LIMITS.bodyBytes);
    expect(txt).not.toMatch(/"rings"|"ring"|"at"|"segs"|"x":|\.dxf/);
    expect(body.rooms[0]).toEqual({ id: s0.id, number: s0.number || '', name: s0.name || '', category: s0.category, conditioning: s0.conditioning, floorArea: +s0.floorArea.toFixed(2), clearHeight: +s0.clearHeight.toFixed(2) });
    expect(body.entities.every((e) => /^T\d+$/.test(e.id))).toBe(true);
    expect(payloadSummary(body)).toMatch(/rooms .* your message/);
    expect(buildRequest({ role: 'assistant', task: 'x', projectId: 'local', raw, project: p }).entities).toEqual([]);
  });
  it('the selected room goes first and the selection and last chat lines are sent as text only', () => {
    const last = p.building.spaces.at(-1)!;
    const body = buildRequest({ role: 'assistant', task: 'its height?', projectId: 'local', raw, project: p, focus: { floor: 'Ground', room: last.id, surface: 'exterior wall' }, recent: Array.from({ length: 12 }, (_, i) => ({ who: 'engineer' as const, text: 'q' + i + 'x'.repeat(400) })) });
    expect(body.rooms[0].id).toBe(last.id);
    expect(body.context.room).toBe(last.id); expect(body.context.recent).toHaveLength(LIMITS.recent);
    expect(body.context.recent[0].text.length).toBe(LIMITS.recentText); expect(body.context.recent.at(-1)!.text.startsWith('q11')).toBe(true);
    expect(payloadSummary(body)).toMatch(/your selection \(floor, room, surface\), the last 8 chat lines/);
    expect(buildRequest({ role: 'assistant', task: 'x', projectId: 'local', raw, project: p, focus: { room: 'nope' } }).context.room).toBe('');
  });
  it('applies only approved, current proposals as answers', () => {
    const v = viewOf(p);
    const ok: Proposal = { id: 'assistant-1', role: 'assistant', revision: v.revision, kind: 'set-property', targets: [s0.id], evidence: [], change: { clearHeight: 2.7 }, consequential: true, reason: 'r' };
    const other: Proposal = { ...ok, id: 'assistant-2', change: { category: 'store' } };
    const r = applyApproved(emptyAnswers(), [ok, other], new Set(['assistant-1']), v);
    expect(r.applied).toEqual(['assistant-1']); expect(r.skipped[0].why).toBe('not approved');
    expect(r.answers.spaces[s0.id]).toEqual({ clearHeight: 2.7 });
    const p2 = buildProject(raw, r.answers, DEFAULT_SETTINGS);
    expect(p2.building.spaces.find((s) => s.id === s0.id)!.clearHeight).toBeCloseTo(2.7);
    expect(revisionOf(p2)).not.toBe(v.revision);
    const stale = applyApproved(r.answers, [other], new Set(['assistant-2']), viewOf(p2));
    expect(stale.applied).toEqual([]); expect(stale.skipped[0].why).toMatch(/stale/);
  });
});
