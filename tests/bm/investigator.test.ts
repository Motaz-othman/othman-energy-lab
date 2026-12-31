// The tool-equipped investigation loop on a development drawing with a known ambiguity (BFP-TP-01: CLOSET 2 and HALL
// read as one zone). A scripted agent stands in for the model so the loop, the tools and the checks run without cost.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { emptyAnswers, buildProject } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { startInvestigation, runInvestigatorTool, proposalAnswers } from '../../src/lib/bm/ai/investigator/tools';
import { runInvestigation } from '../../src/lib/bm/ai/investigator/run';
import { checkMessages } from '../../src/lib/bm/ai/investigator/server';
import { geometrySession } from '../../src/lib/bm/ai/geometry/session';

const name = 'BFP-TP-01-clean.dxf', bytes = new Uint8Array(fs.readFileSync('tests/bm/real/' + name));
const load = () => coordinate([readDxf(bytes as any, name, name, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: bytes.length } as any)]);

describe('AI investigation loop', () => {
  it('inspects, simulates and proposes; an unsupported zone split (nothing drawn, no stated area, no sheet reading) is refused by engineering validation and the agent is told why', async () => {
    const c = load(), st = startInvestigation(c, emptyAnswers(), DEFAULT_SETTINGS, name);
    let issue: any, box: number[] = [], key = '';
    const script = [
      () => [{ type: 'tool_use', id: 't0', name: 'list_issues', input: {} }],
      (r: any) => { issue = r.issues[0]; key = issue.rooms[0].key; box = issue.rooms[0].box; return [{ type: 'text', text: 'Reading the zone.' }, { type: 'tool_use', id: 't1', name: 'inspect_region', input: { floor: issue.floor, x0: box[0] - 1, y0: box[1] - 1, x1: box[2] + 1, y1: box[3] + 1 } }]; },
      () => [{ type: 'tool_use', id: 't2', name: 'simulate', input: { issue: issue.id, label: 'Split CLOSET 2 from HALL', edits: [{ op: 'split', room: key, a: [12.45, box[1] - 1], b: [12.45, box[3] + 1], virtual: true }] } }],
      (r: any) => [{ type: 'tool_use', id: 't3', name: 'propose', input: { simulation: r.simulation, confidence: 0.8, reason: 'closet dimension 6\'-8"', evidence: [] } }],
      (r: any) => { refusal = r; return [{ type: 'text', text: 'Done.' }]; },
    ];
    let last: any = null, posted = 0, refusal: any = null;
    const run = await runInvestigation({ project: 'test', budgetUsd: 1,
      post: async (b: any) => { expect(checkMessages(b.messages)).toBe(true); const content = script[posted++](last); return { ok: true, content, usd: 0.01 }; },
      tool: async (n, input) => { last = runInvestigatorTool(st, n, input); return { result: last, proposals: st.proposals }; } });
    expect(run.stopped).toBe('done');
    expect(run.steps.length).toBe(5);
    expect(run.proposals).toHaveLength(0);
    expect(refusal.accepted).toBe(false);
    expect(refusal.why).toMatch(/engineering validation failed: .*support: none/);
  });
  it('refuses to propose without a simulation, and rejects foreign tools in the conversation', () => {
    const st = startInvestigation(load(), emptyAnswers(), DEFAULT_SETTINGS, name);
    expect((runInvestigatorTool(st, 'propose', { simulation: 'SIM9' }) as any).accepted).toBe(false);
    expect(checkMessages([{ role: 'user', content: 'x' }, { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'run_shell', input: {} }] }])).toBe(false);
  });
  it('the geometry check counts the issue, so the investigation is offered', async () => {
    const g = await geometrySession(load(), emptyAnswers(), DEFAULT_SETTINGS, name);
    expect(g.investigated).toBeGreaterThan(0);
  });
});

describe('development case with a known answer (BFP-TP-03-gap: partition shortened to a stub)', () => {
  it('the agent-proposed split along the stub restores WALK-IN COOLER and FREEZER', async () => {
    const n = 'BFP-TP-03-gap.dxf', b = new Uint8Array(fs.readFileSync('tests/bm/real/' + n));
    const c = coordinate([readDxf(b as any, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length } as any)]);
    const st = startInvestigation(c, emptyAnswers(), DEFAULT_SETTINGS, n);
    const is: any = (runInvestigatorTool(st, 'list_issues', {}) as any).issues.find((x: any) => /COOLER/.test(x.message));
    expect(is?.type).toBe('merged-space');
    const sim: any = runInvestigatorTool(st, 'simulate', { issue: is.id, label: 'split at the stub', edits: [{ op: 'split', room: is.rooms[0].key, a: [7.11, 8.5], b: [7.11, 10.1], virtual: true }] });
    expect(sim.resolves && !sim.newFindings.length).toBe(true);
    expect((runInvestigatorTool(st, 'propose', { simulation: sim.simulation, confidence: 0.9, reason: 'stub, labels, doors', evidence: [] }) as any).accepted).toBe(true);
    const p = buildProject(c, proposalAnswers(emptyAnswers(), st.proposals[0]), DEFAULT_SETTINGS, n);
    const got = Object.fromEntries(p.building.spaces.filter((s) => /COOLER|FREEZER/.test(s.name)).map((s) => [s.name, +s.floorArea.toFixed(2)]));
    expect(got).toEqual({ 'WALK-IN COOLER': 2.28, FREEZER: 2.29 });   // 1.83 x 1.22 m each plus half the 0.10 m partition
    // nothing is drawn along most of the line: it is a thermal-zone division, exported as an air boundary, not a wall
    const cooler = p.building.spaces.find((s) => s.name === 'WALK-IN COOLER')!;
    expect(cooler.surfaces.some((f) => f.origin === 'virtual-division' && f.evidence?.origin === 'thermal-zone')).toBe(true);
  });
});

// found in the pilot (Clinic second floor): the server refused step 4 because its worst case no longer fitted the
// per-investigation limit; the app reported "step failed" instead of the cost limit
describe('investigation cost limit', () => {
  it('a step refused by the per-investigation limit ends the run at its cost limit, not as a failure', async () => {
    let n = 0;
    const run = await runInvestigation({ project: 'test', budgetUsd: 0.5,
      post: async () => (n++ === 0 ? { ok: true, usd: 0.2, content: [{ type: 'tool_use', id: 't1', name: 'list_issues', input: {} }] } : { ok: false, code: 'request-cap', error: 'AI investigation step failed. Nothing was changed.' }),
      tool: async () => ({ result: { issues: [] }, proposals: [] }) });
    expect(run.stopped).toBe('budget'); expect(run.ok).toBe(true); expect(run.usd).toBeCloseTo(0.2);
  });
});
