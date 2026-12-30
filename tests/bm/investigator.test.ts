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
  it('inspects, simulates, proposes a checked split; the proposal applies', async () => {
    const c = load(), st = startInvestigation(c, emptyAnswers(), DEFAULT_SETTINGS, name);
    let issue: any, box: number[] = [], key = '';
    const script = [
      () => [{ type: 'tool_use', id: 't0', name: 'list_issues', input: {} }],
      (r: any) => { issue = r.issues[0]; key = issue.rooms[0].key; box = issue.rooms[0].box; return [{ type: 'text', text: 'Reading the zone.' }, { type: 'tool_use', id: 't1', name: 'inspect_region', input: { floor: issue.floor, x0: box[0] - 1, y0: box[1] - 1, x1: box[2] + 1, y1: box[3] + 1 } }]; },
      () => [{ type: 'tool_use', id: 't2', name: 'simulate', input: { issue: issue.id, label: 'Split CLOSET 2 from HALL', edits: [{ op: 'split', room: key, a: [12.45, box[1] - 1], b: [12.45, box[3] + 1] }] } }],
      (r: any) => [{ type: 'tool_use', id: 't3', name: 'propose', input: { simulation: r.simulation, confidence: 0.8, reason: 'closet dimension 6\'-8"', evidence: [] } }],
      () => [{ type: 'text', text: 'Done.' }],
    ];
    let last: any = null, posted = 0;
    const run = await runInvestigation({ project: 'test', budgetUsd: 1,
      post: async (b: any) => { expect(checkMessages(b.messages)).toBe(true); const content = script[posted++](last); return { ok: true, content, usd: 0.01 }; },
      tool: async (n, input) => { last = runInvestigatorTool(st, n, input); return { result: last, proposals: st.proposals }; } });
    expect(run.stopped).toBe('done');
    expect(run.steps.length).toBe(5);
    expect(run.proposals).toHaveLength(1);
    const p = buildProject(c, proposalAnswers(emptyAnswers(), run.proposals[0]), DEFAULT_SETTINGS, name);
    expect(p.building.spaces.length).toBe(st.project.building.spaces.length + 1);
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
