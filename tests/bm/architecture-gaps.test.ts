// The four architectural gaps closed after 0b80f83: visual evidence that can add and challenge candidates, one
// engineering validation for every correction (physical walls vs virtual thermal boundaries), cross-document links
// (room, door and window schedules, levels) with conflicts kept, and targeted high-resolution regions.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { emptyAnswers, buildProject } from '../../src/lib/bm/build';
import { DEFAULT_SETTINGS, type P2 } from '../../src/lib/bm/types';
import { visualEvidence } from '../../src/lib/bm/interpret/visual';
import { axisOf } from '../../src/lib/bm/interpret/fuse';
import { extractOpeningSchedule, linkDocuments } from '../../src/lib/bm/interpret/crossdoc';
import { detailRegions } from '../../src/lib/bm/interpret/raw';
import { parseVisual, parseSchedule } from '../../src/lib/bm/ai/interpreter/spec';
import { startInvestigation, runInvestigatorTool } from '../../src/lib/bm/ai/investigator/tools';
import type { AiVisual, Conventions, WallCand } from '../../src/lib/bm/interpret/types';

const read = (n: string, x: Record<string, unknown> = {}) => { const b = new Uint8Array(fs.readFileSync('tests/bm/real/' + n)); return readDxf(b as any, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length, engine: 'v2', ...x } as any); };
const N1 = 'BFP-TP-01-clean.dxf';
const T = { x0: -1, y1: 21, s: 50, w: 1200, h: 1200 };
const px = (p: P2): [number, number] => [(p[0] - T.x0) * T.s, (T.y1 - p[1]) * T.s];
const conv: Conventions = { pref: [0.05, 0.6], layers: [{ name: 'A-WALL', role: 'wall', basis: 'name', length: 0, pairShare: 0.8 }, { name: 'A-FURN', role: 'furniture', basis: 'name', length: 0, pairShare: 0 }], modes: [{ t: 0.1, share: 1 }], tMax: 0.3, labelLayers: [], separationLayers: [], numberShapes: [], doors: { swings: 0, blocks: 0 }, glazing: { lines: 0, blocks: 0 } };
const vis = (o: Partial<AiVisual>): AiVisual => ({ transform: T, rooms: [], walls: [], open: [], separate: [], ...o });

describe('visual evidence independence', () => {
  it('adds a candidate reconstructed from drawn lines where vector detection found none; a wall not drawn is kept as rejected', () => {
    // two faces 0.1 m apart along x = 4 (y 0..5) that vector detection did not turn into a body
    const P = { segs: [{ a: [3.95, 0], b: [3.95, 5], ref: 's1', layer: 'A-WALL' }, { a: [4.05, 0], b: [4.05, 5], ref: 's2', layer: 'A-WALL' }], polys: [], arcs: [], texts: [], inserts: [] } as any;
    const walls: WallCand[] = [];
    const out = visualEvidence([vis({ walls: [{ a: px([4, 0.2]), b: px([4, 4.8]), confidence: 0.9 }, { a: px([8, 0.2]), b: px([8, 4.8]), confidence: 0.9 }] })], walls, P, conv, [], () => undefined, axisOf);
    const ok = out.added.find((w) => w.status === 'candidate')!, no = out.added.find((w) => w.status === 'rejected')!;
    expect(ok.kind).toBe('paired-lines');
    expect(ok.thickness).toBeCloseTo(0.1, 3);
    expect(ok.refs.sort()).toEqual(['s1', 's2']);
    // the geometry is the drawing's (x = 4 exactly), not the AI's pixels
    expect(ok.ring.every((p) => Math.abs(p[0] - 4) <= 0.051)).toBe(true);
    expect(no.why).toMatch(/drawn along only 0 %/);
  });

  it('challenges vector evidence: a candidate on line work the AI reads as not bounding rooms loses its lock', () => {
    const cand: WallCand = { id: 'W1', kind: 'wall', ring: [[1, 2.95], [6, 2.95], [6, 3.05], [1, 3.05]], layer: 'A-WALL', refs: ['x'], thickness: 0.1, ev: [{ source: 'convention', note: 'wall layer', weight: 4 }, { source: 'vector', note: 't', weight: 1 }], status: 'candidate' };
    const P = { segs: [], polys: [], arcs: [], texts: [], inserts: [] } as any;
    const out = visualEvidence([vis({ notWalls: [{ a: px([1, 3]), b: px([6, 3]), confidence: 0.8 }] })], [cand], P, conv, [], () => undefined, axisOf);
    expect(out.challenged).toEqual(['W1']);
    expect(cand.ev.some((e) => e.source === 'ai-visual' && e.weight < 0)).toBe(true);
  });

  it('in the real pipeline the sheet reading changes the evidence model and is reported', () => {
    const base = read(N1), ev0 = (base.arch![0] as any).evidence;
    const w = ev0.walls.find((x: any) => x.kind === 'wall' && x.status === 'candidate' && axisOf(x.ring)!.L >= 2), ax = axisOf(w.ring)!;
    const r = read(N1, { ai: { visual: vis({ notWalls: [{ a: px(ax.a), b: px(ax.b), confidence: 0.9 }], walls: [{ a: px([12.45, 5.9]), b: px([12.45, 7.0]), confidence: 0.9 }] }) } });
    const ev = (r.arch![0] as any).evidence;
    expect(ev.visualEffect.challenged).toContain(w.id);
    expect(ev.visualEffect.rejected.length).toBe(1);   // the closet line is not drawn: not reconstructed
    expect(r.findings.some((f: any) => f.code === 'ai-visual')).toBe(true);
  });

  it('the visual reading validates not-walls and detail regions', () => {
    const v = parseVisual({ rooms: [], walls: [], open: [], separate: [], notWalls: [{ a: [1, 1], b: [50, 1], confidence: 0.7 }, { a: [1, 1], b: [99999, 1], confidence: 1 }], detail: [[10, 10, 300, 300], [0, 0, 2, 2]] }, T, new Set());
    expect(v!.notWalls).toHaveLength(1);
    expect(v!.detail).toEqual([[10, 10, 300, 300]]);
  });
});

describe('one engineering validation for every correction', () => {
  const setup = () => { const c = coordinate([read(N1)]); return { c, fk: c.floors[0].key, st: startInvestigation(c, emptyAnswers(), DEFAULT_SETTINGS, N1) }; };
  it('a virtual thermal boundary needs independent support; with the sheet reading separating the rooms it passes and is modelled as a virtual division', () => {
    const { c, fk, st } = setup();
    const issue: any = (runInvestigatorTool(st, 'list_issues', {}) as any).issues.find((i: any) => i.type === 'merged-space'), bx = issue.rooms[0].box;
    const change = { add: { a: [12.45, bx[1]], b: [12.45, bx[3]] }, virtual: true };
    const s1: any = runInvestigatorTool(st, 'simulate', { issue: issue.id, label: 'zone division', changes: [change] });
    const v1 = s1.validation.find((x: any) => x.kind === 'virtual-boundary');
    expect(v1.pass).toBe(false);
    expect(v1.measured).toMatch(/support: none/);
    // the AI sheet reading separates HALL and CLOSET 2
    const ev = (c.arch![0] as any).evidence, id = (n: string) => ev.labels.find((l: any) => l.text.startsWith(n + '@')).text;
    ev.pairs.push({ a: id('HALL'), b: id('CLOSET 2'), separate: true, w: 1, source: 'ai-visual' });
    const s2: any = runInvestigatorTool(st, 'simulate', { issue: issue.id, label: 'zone division', changes: [change] });
    expect(s2.validation.every((x: any) => x.pass)).toBe(true);
    expect((runInvestigatorTool(st, 'propose', { simulation: s2.simulation, confidence: 0.7, reason: 'sheet reading', evidence: [] }) as any).accepted).toBe(true);
    const p = buildProject(c, { ...emptyAnswers(), overrides: st.proposals[0].overrides }, DEFAULT_SETTINGS, N1);
    const closet = p.building.spaces.find((s) => /CLOSET 2/.test(s.name))!;
    expect(closet.surfaces.some((f) => f.origin === 'virtual-division')).toBe(true);
    expect(fk).toBeTruthy();
  });
  it('removing an uncontested drawn wall, opening a drawn door, or merging rooms across a drawn wall is refused', () => {
    const { c, fk, st } = setup();
    const ev = (c.arch![0] as any).evidence, prob = (c.arch![0] as any);
    const locked = ev.walls.find((w: any) => w.kind === 'wall' && w.status === 'candidate' && w.ev.reduce((t: number, e: any) => t + e.weight, 0) >= 4.5 && w.ev.every((e: any) => e.weight >= 0));
    const door = ev.seps.find((s: any) => s.kind === 'door');
    const inv: any = runInvestigatorTool(st, 'open_investigation', { floor: fk, x0: 0, y0: 0, x1: 20, y1: 20, hypothesis: 'testing the removal rules' });
    const s1: any = runInvestigatorTool(st, 'simulate', { investigation: inv.investigation, label: 'remove wall', changes: [{ candidate: locked.id, set: 'no-boundary' }] });
    expect(s1.validation[0]).toMatchObject({ kind: 'removal', pass: false });
    const s2: any = runInvestigatorTool(st, 'simulate', { investigation: inv.investigation, label: 'open door', changes: [{ candidate: door.id, set: 'no-boundary' }] });
    expect(s2.validation[0]).toMatchObject({ kind: 'removal', pass: false });
    // two rooms with a drawn wall between them
    const rooms: any[] = (runInvestigatorTool(st, 'inspect_region', { floor: fk, x0: 0, y0: 0, x1: 20, y1: 12 }) as any).rooms;
    const a = rooms.find((r) => r.name === 'POWDER'), b = rooms.find((r) => r.name === 'COAT CLOSET');
    if (a && b) { const s3: any = runInvestigatorTool(st, 'simulate', { investigation: inv.investigation, label: 'merge', edits: [{ op: 'merge', rooms: [a.key, b.key] }] });
      if (s3.valid) expect(s3.validation.find((x: any) => x.kind === 'removal')?.pass ?? false).toBe(false); }
    expect(prob).toBeTruthy();
  });
});

describe('cross-document integration', () => {
  it('reads door and window schedules from drawing tables', () => {
    const t = (x: number, y: number, text: string) => ({ at: [x, y] as P2, text, h: 0.25, ref: `t${x}.${y}` });
    const s = extractOpeningSchedule([t(0, 3, 'DOOR NO.'), t(3, 3, 'WIDTH'), t(6, 3, 'HEIGHT'), t(0, 2, 'D01'), t(3, 2, '900'), t(6, 2, '2100'), t(0, 1, 'D02'), t(3, 1, '0.8'), t(6, 1, '2.1')]);
    expect(s).toEqual([expect.objectContaining({ mark: 'D01', kind: 'door', width: 0.9, height: 2.1 }), expect.objectContaining({ mark: 'D02', width: 0.8, height: 2.1 })]);
    const ai = parseSchedule({ rooms: [], levels: [], windows: [{ mark: 'W1', width: 1.2, height: 1.5, sill: 0.9 }] }, 'ai:1')!;
    expect(ai.openings[0]).toMatchObject({ mark: 'W1', kind: 'window', sill: 0.9 });
  });
  it('links schedules to openings, spaces and storeys; applies what the plan lacks; keeps conflicts and unresolved entries', () => {
    const c = coordinate([read(N1)]);
    const o = c.openings.find((x) => x.type === 'door' && x.height === undefined)!;
    c.drawing[0].texts.push({ at: [o.at[0] + 0.3, o.at[1]] as P2, text: 'D01', h: 0.2 });
    c.openingSchedule = [{ mark: 'D01', kind: 'door', width: +o.width.toFixed(2), height: 2.25, source: 'schedule', ref: 'sched#1' }, { mark: 'D99', kind: 'door', width: 0.9, height: 2.1, source: 'schedule', ref: 'sched#2' }];
    const room = c.rooms.find((r) => r.name && c.rooms.filter((q) => q.name === r.name).length === 1)!;
    const { c: c2, links } = linkDocuments(c, { aiRooms: [{ number: 'L-01', name: room.name, area: 999, source: 'ai-schedule', ref: 'ai:1' }, { number: 'X-404', area: 10, source: 'ai-schedule', ref: 'ai:1' }], aiLevels: [{ name: 'MEZZANINE Q', elevation: 7, ref: 'ai:2' }] });
    expect(links.find((l) => l.source.text.startsWith('D01'))).toMatchObject({ status: 'matched', applied: 'height 2.25 m' });
    expect(links.find((l) => l.source.text === 'D99')).toMatchObject({ status: 'unresolved' });
    expect(links.find((l) => l.kind === 'room' && l.status === 'conflict')?.note).toMatch(/area 999/);
    expect(links.find((l) => l.source.text.startsWith('X-404'))?.status).toBe('unresolved');
    expect(links.find((l) => l.kind === 'level')?.status).toBe('unresolved');
    expect(c2.findings.some((f) => f.code === 'document-conflict')).toBe(true);
    // the thermal element carries the scheduled height
    const p = buildProject(c2, emptyAnswers(), DEFAULT_SETTINGS, N1);
    const ops = p.building.spaces.flatMap((s) => s.surfaces.flatMap((f) => f.openings));
    expect(ops.some((x) => Math.abs(x.height - 2.25) < 1e-9)).toBe(true);
    expect(c.openings.includes(o) && o.height === undefined).toBe(true);   // the import itself is unchanged
  });
});

describe('targeted high-resolution regions', () => {
  it('only regions the AI asked for, or the closest decisions when the sheet is too coarse; capped', () => {
    const r = read(N1), a: any = r.arch![0];
    // a fine sheet and no request: nothing
    expect(detailRegions({ transform: { ...T, s: 60 }, evidence: a.evidence, solution: a.solution })).toEqual([]);
    // a request is honoured
    expect(detailRegions({ transform: T, requested: [[100, 100, 300, 300]], evidence: a.evidence, solution: a.solution })).toHaveLength(1);
    // a coarse sheet (thinnest wall under 2.5 px): the solver's closest decisions, at most 3
    const coarse = detailRegions({ transform: { ...T, s: 5 }, evidence: a.evidence, solution: a.solution });
    expect(coarse.length).toBeGreaterThan(0); expect(coarse.length).toBeLessThanOrEqual(3);
  });
});
