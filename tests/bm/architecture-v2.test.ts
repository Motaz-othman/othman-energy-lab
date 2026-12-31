// The v2 interpretation architecture end to end on development drawings and synthetic inputs: conventions first (with
// AI statements checked against the geometry), candidates with evidence (rejected ones kept), the shared evidence model,
// the solver choosing among competing boundaries (stated areas, AI pairs, alternatives), one authoritative model with
// overrides, schedule evidence, the interpreter role (mock model, real cost controls) and the investigator surveying,
// opening its own investigation, simulating candidate changes and proposing through the approval path.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { emptyAnswers, buildProject } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { identifyConventions } from '../../src/lib/bm/interpret/conventions';
import { boundaryProblem, LOCK } from '../../src/lib/bm/interpret/boundaries';
import { withOverrides, applyScheduleEvidence } from '../../src/lib/bm/interpret/resolve';
import { extractSchedule } from '../../src/lib/bm/interpret/schedules';
import { solveRooms, type Solid, type Separator, type Label } from '../../src/lib/bm/topo/solve';
import { interpreterCall } from '../../src/lib/bm/ai/interpreter/server';
import { MemoryLedger, type ModelAdapter } from '../../src/lib/bm/ai/controller';
import { startInvestigation, runInvestigatorTool, proposalAnswers, segInBox } from '../../src/lib/bm/ai/investigator/tools';
import { checkMessages } from '../../src/lib/bm/ai/investigator/server';
import type { P2 } from '../../src/lib/bm/types';

const read = (n: string, x: Record<string, unknown> = {}) => { const b = new Uint8Array(fs.readFileSync('tests/bm/real/' + n)); return readDxf(b as any, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length, engine: 'v2', ...x } as any); };
const N1 = 'BFP-TP-01-clean.dxf';

describe('v2 pipeline stages', () => {
  it('conventions come first: AI statements are checked against the geometry before they count', () => {
    const r = read(N1), conv = (r.arch![0] as any).evidence.conventions;
    const wall = conv.layers.find((l: any) => l.role === 'wall');
    expect(wall).toBeTruthy();
    // an AI claim that a text layer is a wall layer is refused (no paired lines, no outlines on it); a label claim on a
    // layer with texts is taken
    const P = { segs: [], polys: [], arcs: [], texts: [{ at: [0, 0] as P2, text: '101', h: 0.25, layer: 'NOTES', ref: 't1', rot: 0 }], inserts: [] } as any;
    const c2 = identifyConventions(P, [0.05, 0.6], { layers: [{ name: 'NOTES', role: 'wall', confidence: 0.9 }, { name: 'NOTES', role: 'label', confidence: 0.9 }] } as any);
    expect(c2.ai?.rejected.some((x) => /NOTES/.test(x))).toBe(true);
    expect(c2.labelLayers).toContain('NOTES');
  });

  it('the evidence model keeps every candidate with its evidence; the solver decides; v2 does not take v1 walls as given', () => {
    const r = read(N1), a = r.arch![0] as any, ev = a.evidence;
    expect(ev.walls.length).toBeGreaterThan(30);
    expect(ev.walls.every((w: any) => w.ev.length > 0 && (w.status === 'candidate' || w.status === 'rejected'))).toBe(true);
    const prob = boundaryProblem(ev);
    // only overwhelming, uncontested walls are fixed; every other wall is a separator the solver decides
    expect(prob.seps.some((s) => s.kind === 'wall')).toBe(true);
    for (const id of prob.locked) { const w = ev.walls.find((x: any) => x.id === id); expect(w.ev.reduce((t: number, e: any) => t + e.weight, 0)).toBeGreaterThanOrEqual(LOCK); }
    expect(a.solution.decisions.length).toBe(prob.seps.length);
    expect(a.solution.alternatives.length).toBeGreaterThan(0);
    expect(r.rooms.length).toBeGreaterThanOrEqual(18);
  });

  it('prep for the AI interpretation is produced from raw entities without geometry', () => {
    const r = read(N1, { prep: true });
    const p = r.prep![0];
    expect(p.summary.layers.length).toBeGreaterThan(0);
    expect(p.labels.length).toBeGreaterThan(10);
    expect(JSON.stringify(p.summary)).not.toMatch(/"segs"|"ring"/);
  });
});

describe('topology solver: competing interpretations', () => {
  const box = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const frame = (): Solid[] => [
    { id: 'S', ring: box(0, 0, 10, 0.2), kind: 'wall' }, { id: 'N', ring: box(0, 4.8, 10, 5), kind: 'wall' },
    { id: 'W', ring: box(0, 0, 0.2, 5), kind: 'wall' }, { id: 'E', ring: box(9.8, 0, 10, 5), kind: 'wall' },
    { id: 'X1', ring: box(4.9, 0.2, 5.1, 2), kind: 'wall' }, { id: 'X2', ring: box(4.9, 3, 5.1, 4.8), kind: 'wall' },
  ];
  const gap = (cost: number): Separator => ({ id: 'gap', ring: box(4.9, 2, 5.1, 3), kind: 'opening', cost });
  const lab = (id: string, at: P2): Label => ({ id, at, text: id, room: true });
  it('a stated area decides between one room and two', () => {
    // evidence for an open link (cost 1.6) merges A and B; the stated area of A (one half) separates them again
    const open = solveRooms(frame(), [gap(1.6)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])]);
    expect(open.regions.length).toBe(1);
    const stated = solveRooms(frame(), [gap(1.6)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])], { areas: { A: 21.6 } });
    expect(stated.regions.length).toBe(2);
  });
  it('the AI reading of one open space joins two labels', () => {
    const s = solveRooms(frame(), [gap(0.5)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])], { pairs: [{ a: 'A', b: 'B', separate: false, w: 1.2 }] });
    expect(s.regions.length).toBe(1);
  });
  it('alternatives report the decision taken and the rooms each way', () => {
    const s = solveRooms(frame(), [gap(0.5)], [lab('A', [2, 2.5]), lab('B', [7, 2.5])], { alternatives: 3 });
    expect(s.alternatives[0]).toMatchObject({ sep: 'gap', active: true });
    expect(s.alternatives[0].before.length).toBe(2);
    expect(s.alternatives[0].after.length).toBe(1);
  });
});

describe('one authoritative model', () => {
  it('an override re-solves the floor from its evidence; build, thermal model and investigator all see it', () => {
    const c = coordinate([read(N1)]), fk = c.floors[0].key;
    const base = buildProject(c, emptyAnswers(), DEFAULT_SETTINGS, N1);
    const ans = { ...emptyAnswers(), overrides: [{ floorKey: fk, candidate: 'C29', set: 'no-boundary' as const, by: 'engineer' as const }] };
    const p = buildProject(c, ans, DEFAULT_SETTINGS, N1);
    expect(p.building.spaces.length).toBe(base.building.spaces.length - 1);
    // the import is never modified: the override lives in the answers
    expect(withOverrides(c, undefined)).toBe(c);
    expect(c.rooms.length).toBe(base.building.spaces.length);
    const st = startInvestigation(c, ans, DEFAULT_SETTINGS, N1);
    expect(st.project.building.spaces.length).toBe(p.building.spaces.length);
  });

  it('schedule tables become stated-area evidence for the floors whose rooms they name', () => {
    const t = (x: number, y: number, text: string) => ({ at: [x, y] as P2, text, h: 0.25, layer: 'SCHED', ref: `s${x}.${y}` });
    const rows = [t(0, 3, 'ROOM'), t(2, 3, 'NAME'), t(4, 3, 'AREA'), t(0, 2, '101'), t(2, 2, 'OFFICE'), t(4, 2, '12.5'), t(0, 1, '102'), t(2, 1, 'STORE'), t(4, 1, '6.0'), t(0, 0, '103'), t(2, 0, 'WC'), t(4, 0, '3.2')];
    const s = extractSchedule(rows as any);
    expect(s.map((x) => [x.number, x.area])).toEqual([['101', 12.5], ['102', 6], ['103', 3.2]]);
    const c = coordinate([read(N1)]);
    expect(applyScheduleEvidence(c, s).floors).toBe(0);   // no room of this plan is numbered 101-103
  });
});

describe('interpreter role (mock model, real ledger and limits)', () => {
  const user = { id: 'u:1', tier: 'registered' as const };
  const adapter = (input: unknown): ModelAdapter => ({ async call() { return { text: '', toolCalls: [{ id: 't', name: 'record_conventions', input }], usage: { input: 2000, output: 300 }, stop: 'tool_use', raw: [] } as any; } });
  it('validates the reading against what was sent and settles its cost', async () => {
    const ledger = new MemoryLedger();
    const r = await interpreterCall({ user, project: 'p:1', requestId: 'req-000001', model: 'claude-sonnet-5-6', task: 'conventions', payload: { layers: [{ name: 'A-WALL' }], blocks: [], texts: [] } },
      adapter({ layers: [{ name: 'A-WALL', role: 'wall', confidence: 0.9 }, { name: 'INVENTED', role: 'wall', confidence: 0.9 }] }), ledger);
    expect(r.ok).toBe(true);
    expect((r.result as any).layers.map((l: any) => l.name)).toEqual(['A-WALL']);
    expect(r.usd).toBeGreaterThan(0);
  });
  it('reserves under a key the database admission accepts (db/bm/0004: "<id>#<step>")', async () => {
    const sql = fs.readFileSync('db/bm/0004_bm_admission.sql', 'utf8'), pat = new RegExp(sql.match(/p_key ~ '([^']+)'/)![1]);
    const ledger = new MemoryLedger(), keys: string[] = []; const reserve = ledger.reserve.bind(ledger);
    (ledger as any).reserve = (r: any, ...x: any[]) => { keys.push(r.key); return (reserve as any)(r, ...x); };
    await interpreterCall({ user, project: 'p:1', requestId: 'ipmjx1x0', model: 'claude-sonnet-5-6', task: 'conventions', payload: { layers: [{ name: 'A-WALL' }], blocks: [], texts: [] } }, adapter({ layers: [] }), ledger);
    expect(keys.length).toBe(1);
    expect(keys[0]).toMatch(pat);
  });
  it('refuses guests, oversized payloads and a visual task without an image', async () => {
    const ledger = new MemoryLedger(), a = adapter({ layers: [] });
    expect((await interpreterCall({ user: { id: 'g', tier: 'guest' }, project: 'p', requestId: 'req-000002', model: 'claude-sonnet-5-6', task: 'conventions', payload: {} }, a, ledger)).error).toBe('sign-in-required');
    expect((await interpreterCall({ user, project: 'p', requestId: 'req-000003', model: 'claude-sonnet-5-6', task: 'conventions', payload: { x: 'y'.repeat(100_000) } }, a, ledger)).error).toBe('request-too-large');
    expect((await interpreterCall({ user, project: 'p', requestId: 'req-000004', model: 'claude-sonnet-5-6', task: 'visual', payload: {} }, a, ledger)).error).toBe('invalid-request');
  });
});

describe('investigator beyond flagged issues', () => {
  it('segments crossing a window are retrieved even with both ends outside it', () => {
    expect(segInBox([-5, 1], [5, 1], [0, 0, 2, 2])).toBe(true);
    expect(segInBox([-5, 3], [5, 3], [0, 0, 2, 2])).toBe(false);
  });

  it('surveys, opens its own investigation, simulates a candidate change, compares and proposes; approval applies it', () => {
    const c = coordinate([read(N1)]), fk = c.floors[0].key;
    const st = startInvestigation(c, emptyAnswers(), DEFAULT_SETTINGS, N1);
    const sv: any = runInvestigatorTool(st, 'survey', { floor: fk });
    const s0 = sv.survey[0];
    expect(s0.closeDecisions.length).toBeGreaterThan(0);
    expect(s0.severalIdentities.some((x: any) => x.ids.includes('HALL') && x.ids.includes('CLOSET 2'))).toBe(true);
    // an alternative the solver reports (no code issue needed): open an investigation around it
    const alt = s0.closeDecisions.find((x: any) => x.candidate === 'C28');
    expect(alt).toBeTruthy();
    const [x, y] = alt.at;
    const ins: any = runInvestigatorTool(st, 'inspect_region', { floor: fk, x0: x - 3, y0: y - 3, x1: x + 3, y1: y + 3 });
    expect(ins.candidates.length).toBeGreaterThan(0);
    expect(ins.openings.some((o: any) => o.id === 'C28')).toBe(true);
    const inv: any = runInvestigatorTool(st, 'open_investigation', { floor: fk, x0: x - 3, y0: y - 3, x1: x + 3, y1: y + 3, hypothesis: 'the coat closet opening is a cased opening into the living room' });
    expect(inv.investigation).toBe('INV1');
    // a change that makes the region worse (two named rooms merged) is simulated and compared but cannot be proposed
    const sim: any = runInvestigatorTool(st, 'simulate', { investigation: 'INV1', label: 'open C28', changes: [{ candidate: 'C28', set: 'no-boundary' }] });
    expect(sim.valid).toBe(true);
    expect(sim.compare.after.merged).toBe(sim.compare.before.merged + 1);
    expect(sim.improves).toBe(false);
    expect((runInvestigatorTool(st, 'propose', { simulation: sim.simulation, confidence: 0.5, reason: 'x' }) as any).accepted).toBe(false);
    // unknown and rejected candidates are refused before anything is solved
    expect((runInvestigatorTool(st, 'simulate', { investigation: 'INV1', label: 'bad', changes: [{ candidate: 'NOPE', set: 'boundary' }] }) as any).error).toMatch(/unknown candidate/);
  });

  it('a partition between drawn walls separates the merged zone; the proposal carries it as an override', () => {
    const c = coordinate([read(N1)]), fk = c.floors[0].key;
    const st = startInvestigation(c, emptyAnswers(), DEFAULT_SETTINGS, N1);
    const issue: any = (runInvestigatorTool(st, 'list_issues', {}) as any).issues.find((i: any) => i.type === 'merged-space');
    const bx = issue.rooms[0].box;
    // a partition off the drawn walls is refused
    expect((runInvestigatorTool(st, 'simulate', { issue: issue.id, label: 'floating', changes: [{ add: { a: [bx[0] - 20, bx[1] - 20], b: [bx[0] - 18, bx[1] - 20] } }] }) as any).error).toMatch(/within 0.5 m/);
    const sim: any = runInvestigatorTool(st, 'simulate', { issue: issue.id, label: 'closet partition', changes: [{ add: { a: [12.45, bx[1]], b: [12.45, bx[3]] } }] });
    expect(sim.valid).toBe(true);
    expect(sim.compare.after.merged).toBeLessThan(sim.compare.before.merged);
    expect(sim.improves).toBe(true);
    const pr: any = runInvestigatorTool(st, 'propose', { simulation: sim.simulation, confidence: 0.8, reason: 'closet wall line', evidence: [] });
    if (sim.wallEvidence >= 0.6) {
      expect(pr.accepted).toBe(true);
      const ans = proposalAnswers(emptyAnswers(), st.proposals[0]);
      expect(ans.overrides?.[0]).toMatchObject({ floorKey: fk, by: 'ai' });
      const p = buildProject(c, ans, DEFAULT_SETTINGS, N1);
      expect(p.building.spaces.length).toBe(st.project.building.spaces.length + 1);
    } else expect(pr.why).toMatch(/engineering validation failed: .*physical-wall/);
  });

  it('the conversation check knows the new tools', () => {
    expect(checkMessages([{ role: 'user', content: 'x' }, { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'survey', input: {} }, { type: 'tool_use', id: 'b', name: 'open_investigation', input: {} }] }])).toBe(true);
  });
});
