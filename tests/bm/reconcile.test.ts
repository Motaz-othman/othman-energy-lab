// Engineering reconciliation of the AI-assisted interpretation (interpret/reconcile.ts), with the decision trace,
// correlated AI evidence and the drawing tolerance policy it relies on. Targeted functional tests only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate, type Coordinated } from '../../src/lib/bm/coordinate';
import { DEFAULT_SETTINGS, type P2, type RawRoom } from '../../src/lib/bm/types';
import * as G from '../../src/lib/bm/geom';
import { reconcile, reconciliationText, diffInterpretations } from '../../src/lib/bm/interpret/reconcile';
import { stampAi, filterAi, describeStatement } from '../../src/lib/bm/interpret/trace';
import { correlateAi, AI_CAP } from '../../src/lib/bm/interpret/correlate';
import { tolerancePolicy, drawingPrecision } from '../../src/lib/bm/interpret/tolerance';
import { buildRequest } from '../../src/lib/bm/ai/client';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import type { EvItem, FloorAi } from '../../src/lib/bm/interpret/types';

const read = (bytes: Uint8Array, n: string, ai?: FloorAi) => coordinate([readDxf(bytes as any, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: bytes.length, engine: 'v2', ...(ai ? { ai } : {}) } as any)]);
const clean = new Uint8Array(fs.readFileSync('tests/bm/real/BFP-TP-01-clean.dxf'));

// ---------- the TP-01 meaningless-layer case: real AI readings of the drawing with its layer names made opaque ----------
describe('TP-01 with meaningless layer names (real AI readings): conflicting interpretations', () => {
  // the captured AI readings were taken against the deterministic reading before the fixtures-layer rule (fixtureLayer,
  // 2027-01-01), which now reads this drawing like the clean one; it is switched off here to keep testing reconciliation
  beforeAll(() => { (globalThis as any).__BM_GEOM_OFF__ = 'fixtureLayer'; });
  afterAll(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  const fx = JSON.parse(fs.readFileSync('tests/bm/real/BFP-TP-01-opaque-ai.json', 'utf8'));
  // the opaque drawing is generated here from the openly licensed DXF: only group-code-8 values (layer names) change
  const lines = new TextDecoder().decode(clean).split(/\r?\n/);
  for (let i = 0; i + 1 < lines.length; i++) if (lines[i].trim() === '8' && fx.layers[lines[i + 1].trim()]) lines[i + 1] = fx.layers[lines[i + 1].trim()];
  const n = 'TP01-opaque.dxf', bytes = new TextEncoder().encode(lines.join('\n'));
  const ai = { [n]: stampAi({ conventions: fx.conventions, visual: fx.visual })! };

  it('the AI-assisted reading merges DINING, LIVING and ENTRY; the reconciliation rejects it on the drawing evidence, withdraws only the statements behind it and rebuilds the baseline geometry', async () => {
    const c0 = read(bytes, n), c1 = read(bytes, n, ai[n]);
    expect(c1.rooms.length).toBeLessThan(c0.rooms.length);   // the conflict exists (the room count itself is not a criterion)
    let rebuilds = 0;
    const { c, report } = await reconcile({ baseline: c0, assisted: c1, ai, rebuild: (a) => { rebuilds++; return read(bytes, n, a[n]); } });
    expect(report.regions).toHaveLength(1);
    const r = report.regions[0];
    expect(r.rooms.ai.join(' ')).toMatch(/DINING/);
    expect(r.rooms.baseline.length).toBe(3);
    expect(r.verdict).toBe('rejected');
    expect(r.criteria.find((k) => k.name === 'identity merges')).toMatchObject({ baseline: 0, favours: 'baseline' });
    expect(r.criteria.some((k) => /room/i.test(k.name) && /count/i.test(k.name))).toBe(false);
    // the boundaries the AI reading removed are physical, cross drawn passages, and are listed as such
    expect(r.boundaries.length).toBeGreaterThan(0);
    expect(r.boundaries.every((b) => b.kind === 'physical' && b.in === 'baseline' && b.opening)).toBe(true);
    // traceability: the open-space statements were the cause; the layer statements stay (other geometry depends on them)
    expect(r.trace.restoredBy).toBe('pair');
    expect(r.trace.withdrawn.sort()).toEqual(['V0o0', 'V0o1']);
    expect(r.trace.statements.find((s) => s.id === 'V0o0')).toMatchObject({ channel: 'ai-visual', group: 'pair' });
    expect(r.trace.candidates.length).toBeGreaterThan(0);
    expect(r.trace.candidates.every((x) => x.ai.every((e) => typeof e.weight === 'number'))).toBe(true);
    expect(r.trace.flipped.some((x) => x.baseline?.active && x.ai && !x.ai.active)).toBe(true);
    expect(rebuilds).toBe(1);
    expect(report.withdrawn).toEqual({ [n]: ['V0o0', 'V0o1'] });
    // the authoritative model: the decided geometry, everything both readings agreed on preserved, no new build error
    expect(r.satisfied).toBe(true);
    expect(report.preserved).toBe(true);
    expect(c.rooms.length).toBe(c0.rooms.length);
    expect(c.rooms.map((x) => x.name).sort()).toEqual(c0.rooms.map((x) => x.name).sort());
    expect(report.validation[0]).toMatch(/none new/);
    expect(reconciliationText(report)).toMatch(/1 region differs; rejected in 1/);
    // still one evidence model: the rebuilt model carries the AI readings that were kept (the layer statements)
    expect(c.arch?.[0].evidence?.conventions.ai?.applied.length).toBeGreaterThan(0);
    expect(c.reconciliation).toBe(report);
  }, 60000);
});

// ---------- synthetic interpretations on the real TP-01 drawing (the verdict rules) ----------
const n1 = 'BFP-TP-01-clean.dxf', base = read(clean, n1);
const ringOf = (m: G.MP) => { const r = m[0][0].map((p) => [p[0], p[1]] as P2); if (r.length > 1 && G.dist(r[0], r[r.length - 1]) < 1e-9) r.pop(); return r; };
// split a room by a vertical line at 30 % of its width (a boundary with nothing drawn along it)
function split(c: Coordinated, opt: { virtual?: boolean; label?: string } = {}) {
  const R = [...c.rooms].filter((r) => r.name && !(r.holes || []).length).sort((a, b) => Math.abs(G.signedArea(b.ring)) - Math.abs(G.signedArea(a.ring)))[0];
  const xs = R.ring.map((p) => p[0]), ys = R.ring.map((p) => p[1]), x = Math.min(...xs) + 0.3 * (Math.max(...xs) - Math.min(...xs));
  const y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1, mp = G.mpFromRings([R.ring]);
  const cut = (a: number, b: number) => ringOf(G.mpIntersect(mp, G.mpFromRings([[[a, y0], [b, y0], [b, y1], [a, y1]]])));
  const L = cut(Math.min(...xs) - 1, x), Rr = cut(x, Math.max(...xs) + 1);
  const e = c.arch![0].evidence!, at = e.labels.find((l) => G.pointInRings(l.at, [R.ring]))!.at, labelLeft = at[0] < x;
  const ve = { id: 'VX', a: [x, y0 + 1] as P2, b: [x, y1 - 1] as P2, origin: 'virtual-division' } as any;
  const half = (ring: P2[], k: string, own: boolean): RawRoom => ({ ...R, ring, holes: [], ref: { ...R.ref, entity: R.ref.entity + k }, name: own ? R.name : (opt.label || ''), number: own ? R.number : '', labels: own ? R.labels : [], ...(opt.virtual ? { virtual: [ve] } : {}) });
  const rooms = [...c.rooms.filter((r) => r !== R), half(L, 'a', labelLeft), half(Rr, 'b', !labelLeft)];
  // a label for the other half, read by the second reading only (an AI-read room label)
  const other = labelLeft ? Rr : L, ctr = other.reduce((s, p) => [s[0] + p[0] / other.length, s[1] + p[1] / other.length], [0, 0]) as P2;
  const labels = opt.label ? [...e.labels, { id: 'TX', at: ctr, text: opt.label, room: true }] : e.labels;
  return { room: R, c: { ...c, rooms, arch: [{ ...c.arch![0], evidence: { ...e, labels } }] } as Coordinated };
}
const visual = (separate: { labels: [string, string]; confidence: number }[] = []) => ({ transform: { x0: 0, y1: 0, s: 1, w: 1, h: 1 }, rooms: [], walls: [], open: [], separate });

describe('verdict rules: no interpretation has priority, the room count decides nothing', () => {
  it('more rooms but worse on the drawing evidence: rejected, and the statement behind it is withdrawn', async () => {
    const { c: c1, room } = split(base);
    expect(c1.rooms.length).toBe(base.rooms.length + 1);
    const ai = { [n1]: stampAi({ visual: visual([{ labels: [room.name!, room.name!], confidence: 0.8 }]) as any })! };
    // the AI reading's pair statement is attached to its evidence (as visual.ts does), so the trace can name it
    const e = c1.arch![0].evidence!; (c1.arch![0] as any).evidence = { ...e, pairs: [...e.pairs, { a: room.name!, b: room.name!, separate: true, w: 1, source: 'ai-visual', stmt: ['V0s0'] }] };
    const { c, report } = await reconcile({ baseline: base, assisted: c1, ai, rebuild: (a) => (a[n1].visual!.separate.length ? c1 : base) });
    const r = report.regions[0];
    expect(report.regions).toHaveLength(1);
    expect(r.verdict).toBe('rejected');
    expect(r.boundaries).toHaveLength(1);
    expect(r.boundaries[0]).toMatchObject({ kind: 'physical', in: 'ai', opening: false });
    expect(r.boundaries[0].drawn).toBeLessThan(0.6);
    expect(r.criteria.find((k) => k.name === 'physical boundaries with nothing drawn (m)')!.favours).toBe('baseline');
    expect(r.criteria.find((k) => k.name === 'rooms without a label')!.favours).toBe('baseline');
    expect(r.trace.withdrawn).toEqual(['V0s0']);
    expect(r.trace.restoredBy).toBe('pair');
    expect(r.satisfied).toBe(true);
    expect(c.rooms.length).toBe(base.rooms.length);
  });

  it('fewer rooms but better on the drawing evidence: accepted (the same pair of readings with the roles swapped)', async () => {
    const { c: c0 } = split(base);
    const { c, report } = await reconcile({ baseline: c0, assisted: base, ai: {}, rebuild: () => { throw new Error('nothing to withdraw'); } });
    const r = report.regions[0];
    expect(r.verdict).toBe('accepted');
    expect(r.take).toBe('ai');
    expect(r.boundaries[0]).toMatchObject({ kind: 'physical', in: 'baseline' });
    expect(r.satisfied).toBe(true);
    expect(c.rooms.length).toBe(c0.rooms.length - 1);
    expect(report.rebuilds).toBe(0);
  });
});

describe('physical walls and virtual thermal boundaries are judged differently', () => {
  it('a virtual boundary between two room identities is accepted; it is not judged as an undrawn wall', async () => {
    const { c: c1 } = split(base, { virtual: true, label: 'STUDY' });
    const { report } = await reconcile({ baseline: base, assisted: c1, ai: {}, rebuild: () => base });
    const r = report.regions[0];
    expect(r.boundaries.every((b) => b.kind === 'virtual')).toBe(true);
    expect(r.criteria.find((k) => k.name === 'physical boundaries with nothing drawn (m)')!.favours).toBe('neither');
    expect(r.criteria.find((k) => k.name === 'identity merges')).toMatchObject({ baseline: 1, ai: 0, favours: 'ai' });
    expect(r.verdict).toBe('accepted');
    expect(r.thermal.ai.length).toBeGreaterThan(0);   // the new thermal relationship is reported
  });

  it('a virtual boundary that separates no identities is not accepted', async () => {
    const { c: c1 } = split(base, { virtual: true });
    const { report } = await reconcile({ baseline: base, assisted: c1, ai: {}, rebuild: () => base });
    const r = report.regions[0];
    expect(r.boundaries.every((b) => b.kind === 'virtual')).toBe(true);
    expect(r.criteria.find((k) => k.name === 'virtual boundaries separating no identities')!.favours).toBe('baseline');
    expect(r.verdict).not.toBe('accepted');
  });
});

describe('escalation and the engineer decision', () => {
  // an opening only the AI-assisted reading has, where no independent evidence tells the readings apart
  const w = base.openings.find((o) => o.type === 'window')!;
  const far = (p: P2) => base.openings.every((o) => G.dist(o.at, p) > 1.5);
  const at = ([[0, 2.5], [0, -2.5], [2.5, 0], [-2.5, 0]] as P2[]).map((d) => G.add(w.at, d) as P2).find(far)!;
  const c1 = { ...base, openings: [...base.openings, { ...w, ref: { ...w.ref, entity: w.ref.entity + 'x' }, at }] } as Coordinated;

  it('indistinguishable readings are escalated, provisionally the drawing-only reading; when no AI statement can be withdrawn the report says the model shows the other reading until the engineer decides', async () => {
    const { report } = await reconcile({ baseline: base, assisted: c1, ai: {}, rebuild: () => base });
    const r = report.regions[0];
    expect(r.verdict).toBe('escalated');
    expect(r.take).toBe('baseline');
    expect(r.reason).toMatch(/no independent evidence distinguishes them/);
    expect(r.satisfied).toBe(false);
    expect(r.reason).toMatch(/shows the AI-assisted geometry until you decide/);
    expect(report.status).toBe('applied');
    expect(reconciliationText(report)).toMatch(/1 for your review/);
  });

  it('the engineer’s decision replaces the provisional choice', async () => {
    const id = diffInterpretations(base, c1)[0].id;
    const { c, report } = await reconcile({ baseline: base, assisted: c1, ai: {}, rebuild: () => base, decisions: { [id]: 'ai' } });
    const r = report.regions[0];
    expect(r).toMatchObject({ take: 'ai', decidedBy: 'engineer', satisfied: true });
    expect(report.status).toBe('applied');
    expect(c.openings.length).toBe(base.openings.length + 1);
  });

  it('an engineer’s decision that cannot be applied is not accepted: the last valid model is kept and the conflict stays open', async () => {
    const id = diffInterpretations(base, c1)[0].id, last = { ...c1, uid: 'last' } as Coordinated;
    const { c, report } = await reconcile({ baseline: base, assisted: c1, ai: {}, rebuild: () => base, decisions: { [id]: 'baseline' }, lastValid: last });
    expect(report.status).toBe('held');
    expect(report.held[0]).toMatch(/your decision .* could not be applied/);
    expect(c.uid).toBe('last');
    expect(report.regions[0].verdict).toBe('escalated');
  });
});

describe('safeguards: no automatic acceptance of an inconsistent result', () => {
  it('geometry outside the compared regions changed in the rebuild: held, the last valid model kept', async () => {
    const { c: c1, room } = split(base);
    const ai = { [n1]: stampAi({ visual: visual([{ labels: [room.name!, room.name!], confidence: 0.8 }]) as any })! };
    const e = c1.arch![0].evidence!; (c1.arch![0] as any).evidence = { ...e, pairs: [...e.pairs, { a: room.name!, b: room.name!, separate: true, w: 1, source: 'ai-visual', stmt: ['V0s0'] }] };
    // withdrawing the statement restores the region but the rebuild also loses a room both readings agreed on
    const other = base.rooms.find((x) => x !== room && x.name)!;
    const lossy = { ...base, rooms: base.rooms.filter((x) => x !== other) } as Coordinated;
    const { c, report } = await reconcile({ baseline: base, assisted: c1, ai, rebuild: () => lossy });
    expect(report.preserved).toBe(false);
    expect(report.status).toBe('held');
    expect(report.held[0]).toMatch(/agreed on changed/);
    expect(c.rooms.length).toBe(base.rooms.length);
    expect(c.rooms.some((x) => x.ref.entity === other.ref.entity)).toBe(true);   // the baseline, not the lossy rebuild
    expect(report.regions[0].verdict).toBe('rejected');   // the rejection itself stands: the kept baseline shows it
  });

  it('a new critical thermal finding in the rebuilt model: held and the last valid model kept', async () => {
    const { c: c1, room } = split(base);
    const ai = { [n1]: stampAi({ visual: visual([{ labels: [room.name!, room.name!], confidence: 0.8 }]) as any })! };
    const e = c1.arch![0].evidence!; (c1.arch![0] as any).evidence = { ...e, pairs: [...e.pairs, { a: room.name!, b: room.name!, separate: true, w: 1, source: 'ai-visual', stmt: ['V0s0'] }] };
    // the rebuild restores the region but brings an overlapping room (an error finding neither reading had)
    const dup = { ...base.rooms[0], ref: { ...base.rooms[0].ref, entity: base.rooms[0].ref.entity + 'dup' }, number: 'X1' };
    const broken = { ...base, rooms: [...base.rooms, dup] } as Coordinated;
    const { c, report } = await reconcile({ baseline: base, assisted: c1, ai, rebuild: () => broken });
    expect(report.validation.join(' ')).toMatch(/new error after reconciliation/);
    expect(report.status).toBe('held');
    expect(report.held.join(' ')).toMatch(/critical thermal/);
    expect(c.rooms.length).toBe(base.rooms.length);
    expect(c.rooms.some((x) => x.ref.entity.endsWith('dup'))).toBe(false);
  });
});

// ---------- correlated AI observations ----------
describe('correlated AI observations are not counted as independent support', () => {
  const ev = (source: string, weight: number, stmt: string[]): EvItem => ({ source, weight, note: 'x', stmt } as any);
  it('one AI channel counts once; the AI total is capped below the lock level; drawn evidence is untouched', () => {
    const c = { ev: [ev('vector', 2, []), ev('ai-convention', 3, ['C0']), ev('ai-visual', 1.5, ['V0w1']), ev('ai-visual', 1.2, ['V1w4'])] };
    correlateAi([c]);
    expect(c.ev[0].weight).toBe(2);
    expect(c.ev[3].weight).toBe(0);
    expect(c.ev[3].note).toMatch(/same model as V0w1: not counted again/);
    const aiSum = c.ev.slice(1).reduce((s, e) => s + e.weight, 0);
    expect(aiSum).toBeCloseTo(AI_CAP, 2);
    expect(AI_CAP).toBeLessThan(4.5);
  });
  it('AI statements for and against a boundary are capped separately and keep their sign', () => {
    const c = { ev: [ev('ai-convention', 3, ['C1']), ev('ai-visual', 2, ['V0w0']), ev('ai-visual', -0.9, ['V0n0'])] };
    correlateAi([c]);
    expect(c.ev[0].weight + c.ev[1].weight).toBeCloseTo(AI_CAP, 2);
    expect(c.ev[2].weight).toBe(-0.9);
  });
});

// ---------- tolerance policy ----------
describe('geometric tolerance from the drawing precision and its wall thicknesses', () => {
  it('measures how closely line ends meet and derives the tolerances from it and from the wall thicknesses', () => {
    const segs: { a: P2; b: P2 }[] = [];
    for (let i = 0; i < 40; i++) { const x = i * 1.0; segs.push({ a: [x, 0], b: [x + 0.5, 0] }, { a: [x + 0.5 + 0.003, 0], b: [x + 0.9, 0.2] }); }
    expect(drawingPrecision(segs).precision).toBeCloseTo(0.003, 4);
    const p = tolerancePolicy(segs, [0.1, 0.3]);
    expect(p).toMatchObject({ tMin: 0.1, tMax: 0.3, coincide: 0.006, join: 0.015, nibEnd: 0.05, lateral: 0.15 });
    const q = tolerancePolicy(segs, [0.2, 0.4]);   // thicker walls: wider nib and lateral tolerance, the same join
    expect(q.nibEnd).toBe(0.1);
    expect(q.join).toBe(0.015);
  });
  it('a drawing whose ends meet exactly gets the 1 mm floor; joins never jump across the thinnest wall', () => {
    const exact = [{ a: [0, 0] as P2, b: [1, 0] as P2 }, { a: [1, 0] as P2, b: [1, 1] as P2 }];
    expect(tolerancePolicy(exact, [0.1]).precision).toBe(0.001);
    const coarse: { a: P2; b: P2 }[] = []; for (let i = 0; i < 20; i++) coarse.push({ a: [i, 0], b: [i + 0.5, 0] }, { a: [i + 0.51, 0], b: [i + 0.9, 0] });
    const p = tolerancePolicy(coarse, [0.03]);
    expect(p.join).toBeLessThanOrEqual(0.25 * 0.03 + 1e-9 + p.coincide);
  });
  it('the evidence model of a real drawing carries its policy', () => {
    const t = base.arch![0].evidence!.tolerance!;
    expect(t.tMin).toBeGreaterThan(0);
    expect(t.nibEnd).toBeGreaterThanOrEqual(t.tMin / 2 - 1e-9);
    expect(t.basis).toMatch(/walls/);
  });
});

// ---------- local traceability ----------
describe('decision traceability stays on the device', () => {
  it('statement ids are stable under filtering and describe the statement locally', () => {
    const a = stampAi({ conventions: { layers: [{ name: 'L01', role: 'wall', confidence: 0.8 }, { name: 'L02', role: 'furniture', confidence: 0.4 }] }, visual: visual([{ labels: ['A', 'B'], confidence: 0.7 }]) as any })!;
    expect(a.conventions!.layers.map((l) => l.id)).toEqual(['C0', 'C1']);
    const f = filterAi(a, ['C0'])!;
    expect(f.conventions!.layers.map((l) => l.id)).toEqual(['C1']);
    expect(describeStatement(a, 'V0s0')).toMatchObject({ channel: 'ai-visual' });
  });
  it('requests to the AI service carry no reconciliation, region, statement or candidate ids', async () => {
    const { c: c1 } = split(base);
    const { c } = await reconcile({ baseline: base, assisted: c1, ai: {}, rebuild: () => base });
    expect(c.reconciliation?.regions.length).toBeGreaterThan(0);
    const project = buildProject(c, emptyAnswers());
    for (const role of ['architect', 'engineer'] as const) {
      const body = JSON.stringify(buildRequest({ role: role as any, task: 'check rooms', projectId: 'p1', raw: c as any, project }));
      expect(body).not.toMatch(/reconcil|RG\d+-|"V\d+[wnros]\d+"|"C\d+"|restoredBy|withdrawn|criteria/);
    }
  });
});

// ---------- a mislayered drawing: walls on a layer named as annotation (generated from the CC BY TP-01) ----------
describe('mislayered walls: a layer statement the drawing supports', () => {
  // the AI path for a drawing the deterministic reader cannot read: the deterministic second reading of furniture-named
  // layers (furnWalls, 2027-01-01) reads this one by itself, so it is switched off here to keep testing reconciliation
  beforeAll(() => { (globalThis as any).__BM_GEOM_OFF__ = 'furnWalls'; });
  afterAll(() => { delete (globalThis as any).__BM_GEOM_OFF__; });
  const txt = new TextDecoder().decode(clean).split(/\r?\n/);
  for (let i = 0; i + 1 < txt.length; i++) if (txt[i].trim() === '8' && txt[i + 1].trim() === 'A-WALL') txt[i + 1] = 'A-FURN-CASE';   // a furniture name: never promoted to walls by geometry (an annotation name now is)
  const n = 'TP01-wallnote.dxf', bytes = new TextEncoder().encode(txt.join('\n'));
  // a hand-written statement for this test (not an AI reply): the wall layer read as walls
  const ai = { [n]: stampAi({ conventions: { layers: [{ name: 'A-FURN-CASE', role: 'wall', confidence: 0.9 }] } })! };
  const rd = (a?: FloorAi) => read(bytes, n, a);
  it('with no wall layer found by name or geometry, the AI still gets the conventions to read, with measured pair shares', () => {
    const c = coordinate([readDxf(bytes as any, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: bytes.length, engine: 'v2', prep: true } as any)]);
    expect(c.rooms.length).toBe(0);
    expect(c.prep?.length).toBe(1);
    expect(c.prep![0].summary.layers.find((l) => l.name === 'A-FURN-CASE')!.pairShare).toBeGreaterThan(0.9);
  });
  it('the drawing-only reading finds no rooms; the drawn walls (from both readings’ line work) support the AI-assisted rooms; a merged-label room is escalated', async () => {
    const c0 = rd(), c1 = rd(ai[n]);
    expect(c0.rooms.length).toBe(0);
    const { c, report } = await reconcile({ baseline: c0, assisted: c1, ai, rebuild: (a) => rd(a[n]) });
    expect(report.status).toBe('applied');
    expect(report.regions.filter((r) => r.verdict === 'accepted').length).toBeGreaterThanOrEqual(15);
    expect(report.regions.every((r) => r.verdict !== 'rejected')).toBe(true);
    const esc = report.regions.filter((r) => r.verdict === 'escalated');
    expect(esc.length).toBeGreaterThanOrEqual(1);
    expect(esc[0].criteria.find((k) => k.name === 'identity merges')!.favours).toBe('baseline');
    expect(c.rooms.length).toBe(c1.rooms.length);
    // the engineer keeps the drawing-only reading there: it needs the layer statement the accepted rooms rely on, so the
    // decision is refused and the last valid model kept
    const r2 = await reconcile({ baseline: c0, assisted: c1, ai, rebuild: (a) => rd(a[n]), decisions: { [esc[0].id]: 'baseline' }, lastValid: c });
    expect(r2.report.status).toBe('held');
    expect(r2.report.held[0]).toMatch(/could not be applied \(it needs withdrawing layer A-FURN-CASE/);
    expect(r2.c.rooms).toBe(c.rooms);   // the last valid model's geometry, unchanged
    const r3 = await reconcile({ baseline: c0, assisted: c1, ai, rebuild: (a) => rd(a[n]), decisions: { [esc[0].id]: 'ai' }, lastValid: c });
    expect(r3.report.status).toBe('applied');
    expect(reconciliationText(r3.report)).toMatch(/decided by you in 1/);
  }, 60000);
});

// ---------- room names on a dimension layer (generated from the CC BY TP-03) ----------
describe('room names drawn on a dimension layer: a label statement the drawing supports', () => {
  const src = new TextDecoder().decode(new Uint8Array(fs.readFileSync('tests/bm/real/BFP-TP-03-clean.dxf'))).split(/\r?\n/);
  for (let i = 0; i + 1 < src.length; i++) if (src[i].trim() === '8' && src[i + 1].trim() === 'A-AREA-IDEN') src[i + 1] = 'A-ANNO-DIMS';
  const n = 'TP03-names-dims.dxf', bytes = new TextEncoder().encode(src.join('\n'));
  const ai = { [n]: stampAi({ conventions: { layers: [{ name: 'A-ANNO-DIMS', role: 'label', confidence: 0.9 }] } })! };   // hand-written, not an AI reply
  it('the drawing-only reading names no room; the label statement takes effect and every renamed room is accepted (a name is never matched by an empty one)', async () => {
    const c0 = read(bytes, n), c1 = read(bytes, n, ai[n]);
    expect(c0.rooms.filter((r) => r.name).length).toBe(0);
    expect(c1.rooms.filter((r) => r.name).length).toBe(c1.rooms.length);
    const { c, report } = await reconcile({ baseline: c0, assisted: c1, ai, rebuild: (a) => read(bytes, n, a[n]) });
    expect(report.regions.length).toBe(c0.rooms.length);
    expect(report.regions.every((r) => r.verdict === 'accepted' && r.labels.length === 1)).toBe(true);
    expect(c.rooms.every((r) => r.name)).toBe(true);
  }, 60000);
});
