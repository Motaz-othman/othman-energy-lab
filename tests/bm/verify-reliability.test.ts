// Verification reliability (brief sections 14–16): no silent truncation, honest counts, one caption per image, refused
// reply ids, a model revision that sees geometry, and decision caches isolated by project and fingerprint.
import { describe, it, expect } from 'vitest';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { buildReview } from '../../src/lib/bm/ai/review';
import { runVerification, runExtracts, storageCache, cacheKey, reportLine, type SendResult } from '../../src/lib/bm/ai/verify/orchestrate';
import { modelRevision, itemFingerprint, fingerprintKey } from '../../src/lib/bm/ai/verify/fingerprint';
import { revisionOf } from '../../src/lib/bm/ai/client';
import type { RawImport, RawRoom, P2 } from '../../src/lib/bm/types';

const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function grid(n: number, cols = 25, file = 'g.ifc', shape?: (i: number) => P2[]): RawImport {
  const rooms: RawRoom[] = [];
  for (let i = 0; i < n; i++) { const x = (i % cols) * 4, y = Math.floor(i / cols) * 4; rooms.push({ ref: { file, entity: 'E' + i }, floorKey: file, ring: shape?.(i) ?? rect(x, y, x + 4, y + 4), name: 'ZXQ' + i }); }
  return { floors: [{ key: file, name: 'Level 1', order: 0, elevation: 0, floorToFloor: 3.5, src: {}, file }], rooms, openings: [], levelMarks: [], findings: [], drawing: [], sources: [{ file, kind: 'ifc', role: 'plan', bytes: 1 }] };
}
const okAll = async (b: any): Promise<SendResult> => ({ ok: true, status: 200, decisions: b.items.map((it: any) => ({ item: it.id, option: 'category', category: 'storage', confidence: 0.9, reason: 'r' })), usd: 0 });
const mem = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('every eligible room is accounted for (section 15)', () => {
  const p = buildProject(coordinate([grid(525)]), emptyAnswers());
  it('525 eligible rooms: 500 checked, 25 deferred and resumed by the next run', async () => {
    const r = await runVerification(p, emptyAnswers(), { projectId: 'p', revision: 'r', send: okAll });
    expect(r.report.eligible).toBe(525); expect(r.report.items).toBe(500); expect(r.report.deferred).toBe(25); expect(r.next).toBe(500);
    expect(r.report.states.verified).toBe(500);
    const r2 = await runVerification(p, emptyAnswers(), { projectId: 'p', revision: 'r', send: okAll, startAt: r.next });
    expect(r2.report.items).toBe(25); expect(r2.report.deferred).toBe(0); expect(r2.next).toBeUndefined();
    const ids = new Set([...r.decisions, ...r2.decisions].map((d) => d.item)); expect(ids.size).toBe(525);
    expect(reportLine(r.report).text).toMatch(/25 deferred to the next run/);
  });
  it('a successful transport with zero decisions verifies nothing: the rooms stay unresolved', async () => {
    const r = await runVerification(p, emptyAnswers(), { projectId: 'p', revision: 'r', maxItems: 40, send: async () => ({ ok: true, status: 200, decisions: [], usd: 0 }) });
    expect(r.report.states.verified).toBe(0); expect(r.report.states.unresolved).toBe(40); expect(r.report.responses.missing).toBeGreaterThanOrEqual(40);
    expect(reportLine(r.report).text).toMatch(/^AI decided 0 of 40 rooms.*40 still open/);
  });
  it('replies for unknown items and second replies for one item are refused and counted', async () => {
    const send = async (b: any): Promise<SendResult> => ({ ok: true, status: 200, usd: 0, decisions: [
      { item: b.items[0].id, option: 'keep', confidence: 0.9, reason: 'a' }, { item: b.items[0].id, option: 'category', category: 'office', confidence: 0.9, reason: 'b' },
      { item: 'I9999', option: 'keep', confidence: 0.9, reason: 'c' }] });
    const r = await runVerification(p, emptyAnswers(), { projectId: 'p', revision: 'r', maxItems: 3, batchSize: 3, send });
    const n = r.report.batches.length; expect(n).toBeGreaterThan(0);   // one duplicate and one unknown id per request (round 2 re-asks the unsure ones)
    expect(r.report.responses).toMatchObject({ duplicate: n, unexpected: n });
    expect(r.decisions.find((d) => d.item === r.review.items[0].id)!.option).toBe('keep');   // the first answer stands
    expect(r.report.states.verified).toBe(n);   // each request decides only its first item
  });
});

describe('drawing extracts carry their item, and a failed crop never shifts the pairing (section 15)', () => {
  const p = buildProject(coordinate([grid(8)]), emptyAnswers()), rv = buildReview(p, emptyAnswers());
  const ids = rv.items.slice(0, 7).map((x) => x.id), rooms = rv.items.slice(0, 7).map((x) => x.room);
  for (const fail of [[0], [3], [0, 3]]) it(`crop ${fail.map((i) => i + 1).join(' and ')} fails`, async () => {
    const bodies: any[] = [];
    const extract = async (room: string) => (fail.includes(rooms.indexOf(room)) ? null : { mediaType: 'image/png' as const, data: 'QUJD' + rooms.indexOf(room) });
    const r = await runExtracts(rv, ids, { projectId: 'p', revision: 'r', extract, send: async (b: any) => { bodies.push(b); return okAll(b); } });
    const sent = bodies.flatMap((b) => b.items.map((x: any) => x.id)), imgs = bodies.flatMap((b) => b.images);
    expect(imgs.map((im: any) => im.item)).toEqual(sent);                                   // one image per sent item, same order
    for (const im of imgs) expect(im.data).toBe('QUJD' + ids.indexOf(im.item));             // and it is that item's crop
    for (const i of fail) expect(sent).not.toContain(ids[i]);
    expect(r.report.images).toEqual({ requested: 7, attempted: 7, attached: 7 - fail.length, failed: fail.length, deferred: 0 });
    expect(r.report.states['needs-evidence']).toBe(fail.length); expect(r.report.states.verified).toBe(7 - fail.length);
  });
});

describe('revision and fingerprints see geometry; caches are isolated (section 16)', () => {
  const sq = buildProject(coordinate([grid(3)]), emptyAnswers());
  it('changing a room from 16 to 14 m² changes the model revision (metadata unchanged)', () => {
    const shrunk = buildProject(coordinate([grid(3, 25, 'g.ifc', (i) => (i === 0 ? rect(0, 0, 3.5, 4) : rect(i * 4, 0, i * 4 + 4, 4)))]), emptyAnswers());
    expect(shrunk.building.spaces[0].floorArea).toBeCloseTo(14, 6);
    expect(revisionOf(shrunk)).not.toBe(revisionOf(sq)); expect(modelRevision(shrunk)).not.toBe(modelRevision(sq));
  });
  it('equal area and metadata with a different shape gives a different fingerprint; an unaffected room keeps its own', () => {
    const L: P2[] = [[0, 0], [5, 0], [5, 2], [3, 2], [3, 4], [0, 4]];   // 16 m² as well, different outline
    const other = buildProject(coordinate([grid(3, 25, 'g.ifc', (i) => (i === 0 ? L : rect(i * 4 + 1, 0, i * 4 + 5, 4)))]), emptyAnswers());
    const a = buildReview(sq, emptyAnswers()), b = buildReview(other, emptyAnswers());
    const fa = (rv: any, p: any, k: number) => fingerprintKey(itemFingerprint(rv.items.find((x: any) => p.building.spaces.find((s: any) => s.id === x.room).rawName === 'ZXQ' + k), rv, p, { projectId: 'p' }));
    expect(other.building.spaces[0].floorArea).toBeCloseTo(16, 6);
    expect(fa(a, sq, 0)).not.toBe(fa(b, other, 0));
  });
  it('the same room in another project, or for another user, is not reused; the same project reuses it', async () => {
    const store = mem(); let calls = 0;
    const send = async (b: any) => { calls += b.items.length; return okAll(b); };
    await runVerification(sq, emptyAnswers(), { projectId: 'A', revision: 'r', send, cache: storageCache(store, 'u:1|p:A') });
    await new Promise((ok) => setTimeout(ok, 0)); const first = calls;
    const again = await runVerification(sq, emptyAnswers(), { projectId: 'A', revision: 'r', send, cache: storageCache(store, 'u:1|p:A') });
    expect(again.report.cached).toBe(first); expect(calls).toBe(first);
    const otherProject = await runVerification(sq, emptyAnswers(), { projectId: 'B', revision: 'r', send, cache: storageCache(store, 'u:1|p:B') });
    expect(otherProject.report.cached).toBe(0);
    const otherUser = await runVerification(sq, emptyAnswers(), { projectId: 'A', revision: 'r', send, cache: storageCache(store, 'u:2|p:A') });
    expect(otherUser.report.cached).toBe(0);
    expect([...store.m.keys()].every((k) => k.startsWith('bm-ai-decisions-v2:'))).toBe(true);
  });
  it('the legacy device-wide store is discarded', () => {
    const store = mem(); store.setItem('bm-ai-decisions-v1', '{"x":{}}');
    storageCache(store, 'u:1|p:A'); expect(store.getItem('bm-ai-decisions-v1')).toBeNull();
  });
  it('cache keys still ignore item ids', () => {
    const rv = buildReview(sq, emptyAnswers()), it = rv.items[0];
    expect(cacheKey({ ...it, id: 'I99' }, rv, sq, { projectId: 'p' })).toBe(cacheKey(it, rv, sq, { projectId: 'p' }));
  });
});

import { handle, type Deps } from '../../src/lib/bm/ai/endpoint';
import { MemoryLedger, type ModelAdapter, type ModelTurn } from '../../src/lib/bm/ai/controller';
describe('the server pairs each image with its caption and drops images for unknown items', () => {
  it('captions precede their images; an image naming an item outside the batch is not sent', async () => {
    let content: any[] = [];
    const adapter: ModelAdapter = { async call(req) { content = req.messages[0].content as any[]; return { text: '', toolCalls: [{ id: 't', name: 'decide', input: { decisions: [{ item: 'I1', option: 'keep', confidence: 0.9, reason: 'ok' }, { item: 'I1', option: 'keep', confidence: 0.9, reason: 'again' }] } }], usage: { input: 1, output: 1 }, stop: 'tool_use' } as ModelTurn; } };
    const deps: Deps = { enabled: true, verifyToken: async () => 'u1', guestId: async () => 'g', ledger: new MemoryLedger(), adapter: () => adapter };
    const body = { consent: true, role: 'verifier', project: 'p', revision: 'r', requestId: 'reqimg123456', skill: 'boundary', level: 2, review: 'I1 untagged R1 | name:- \nI2 untagged R2 | name:-',
      items: [{ id: 'I1', kind: 'untagged', options: ['keep'] }, { id: 'I2', kind: 'untagged', options: ['keep'] }],
      images: [{ item: 'I2', room: 'R2', mediaType: 'image/png', data: 'QUJD' }, { item: 'I1', room: 'R1', mediaType: 'image/png', data: 'REVG' }, { item: 'I7', mediaType: 'image/png', data: 'R0hJ' }] };
    const d = await (await handle(new Request('https://x/api', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }), deps)).json();
    const seq = content.map((c) => (c.type === 'text' ? c.text.slice(0, 40) : 'IMG:' + c.source.data));
    expect(seq.slice(0, 4)).toEqual(['Drawing extract for item I2 (room R2):', 'IMG:QUJD', 'Drawing extract for item I1 (room R1):', 'IMG:REVG']);
    expect(seq.join(' ')).not.toContain('R0hJ');
    expect(d.decisions).toHaveLength(1); expect(d.rejected.map((r: any) => r.why)).toEqual(['I1: item already decided']);
  });
});
