// What the attached drawings provide (upload page): the three headings read on the device, and the light AI check that may
// only add missing or incomplete items.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { inventoryOf, inventoryPayload, mergeInventory } from '../../src/lib/bm/inventory';
import { interpreterCall } from '../../src/lib/bm/ai/interpreter/server';
import { MemoryLedger, type ModelAdapter } from '../../src/lib/bm/ai/controller';
import { parseStated, applyStated, statedList } from '../../src/lib/bm/stated';

const plan = () => { const f = 'tests/bm/real/BFP-TP-03-clean.dxf'; return coordinate([readDxf(new Uint8Array(fs.readFileSync(f)), 'BFP-TP-03-clean.dxf', 'BFP-TP-03-clean.dxf', { wallPref: DEFAULT_SETTINGS.wallPref, arcTol: DEFAULT_SETTINGS.arcTol, engine: 'v2' })]); };

describe('upload inventory', () => {
  it('a plan alone: layout available, section and elevation missing with the assumed values', () => {
    const inv = inventoryOf(plan());
    expect(inv.layout[0]).toMatchObject({ status: 'available' });
    expect(inv.layout[0].text).toMatch(/1 floor plan/);
    expect(inv.layout.some((p) => /12 rooms/.test(p.text))).toBe(true);
    expect(inv.sections).toEqual([{ status: 'missing', text: expect.stringMatching(/No section.*3\.6 m.*3 m will be assumed/) }]);
    expect(inv.layout.some((p) => /5 windows \(widths from the plan\)/.test(p.text))).toBe(true);
    expect(inv.elevations).toEqual([{ status: 'partial', text: expect.stringMatching(/^Window widths from the plans; heights assumed 1\.5 m with a 0\.9 m sill/) }]);
  });
  it('window symbols on a section sheet are not counted as plan windows', () => {
    const c = plan(); const w = c.openings.find((o) => o.type === 'window')!;
    const withSection = { ...c, openings: [...c.openings, { ...w, floorKey: 'AR301.dxf' }, { ...w, floorKey: 'AR301.dxf' }] };
    expect(inventoryOf(withSection as any).layout.some((p) => /5 windows \(widths from the plan\)/.test(p.text))).toBe(true);
  });
  it('nothing readable: the plan is reported missing', () => {
    const inv = inventoryOf({ floors: [], rooms: [], openings: [], levelMarks: [], findings: [], drawing: [], sources: [{ file: 'notes.dxf', kind: 'DXF', role: 'other', bytes: 10 }] });
    expect(inv.layout).toEqual([{ status: 'missing', text: expect.stringMatching(/No floor plan/) }]);
  });
  it('a section with level marks fills the section heading', () => {
    const c = { ...plan() };
    c.sources = [...c.sources, { file: 'Section A-A.dxf', kind: 'DXF', role: 'section/elevation', bytes: 10 }];
    c.levelMarks = [{ name: 'FFL', elevation: 3.5, ref: { file: 'Section A-A.dxf', entity: '1' } }];
    const inv = inventoryOf(c);
    expect(inv.sections[0]).toMatchObject({ status: 'available', text: 'Levels from Section A-A: +3.50 m.' });
    // a level note on the plan itself is not a section
    const p2 = { ...plan() }; p2.levelMarks = [{ name: '9. THE F.F.L. LEVEL', elevation: 0, ref: { file: 'BFP-TP-03-clean.dxf', entity: '2' } }];
    expect(inventoryOf(p2).sections[0].status).toBe('missing');
  });
  it('the AI check adds only missing or incomplete items, tagged, never a repeat', () => {
    const inv = inventoryOf(plan());
    const m = mergeInventory(inv, { layout: [{ text: 'Level 1 is named in the sheet titles but has no plan: upload it, or the model has one storey.', status: 'missing' }], sections: [{ text: inv.sections[0].text, status: 'missing' }], elevations: [] });
    expect(m.layout.at(-1)).toMatchObject({ by: 'ai', status: 'missing' });
    expect(m.sections).toHaveLength(1);
    const p = inventoryPayload(plan(), inv, 'Floor height 4 m');
    expect(p.instructions).toBe('Floor height 4 m');
    expect(JSON.stringify(p)).not.toMatch(/"ring"|"segs"/);   // no geometry
  });
  it('the inventory task runs on the light model, with a small output limit, and drops anything but missing or partial', async () => {
    let seen: any = null;
    const adapter: ModelAdapter = { async call(x: any) { seen = x; return { text: '', toolCalls: [{ id: 't', name: 'record_missing', input: { reply: 'The upper floor will be added when you upload its plan.', layout: [{ text: 'Upper floor plan referred to but not uploaded: upload it.', status: 'available' }, { text: 'x', status: 'missing' }], sections: [], elevations: [] } }], usage: { input: 900, output: 80 }, stop: 'tool_use', raw: [] } as any; } };
    const r = await interpreterCall({ user: { id: 'u:1', tier: 'registered' }, project: 'upload', requestId: 'iv-000001', model: 'claude-haiku-5-5', task: 'inventory', payload: { files: [], found: {}, titles: {}, instructions: '' } }, adapter, new MemoryLedger());
    expect(r.ok).toBe(true);
    expect(seen.model).toBe('claude-haiku-5-5');
    expect(seen.maxTokens).toBe(1200);
    expect(seen.noThinking).toBe(true);   // thinking off: the output goes to the reply (it used up the limit before)
    expect((r.result as any).layout).toEqual([{ text: 'Upper floor plan referred to but not uploaded: upload it.', status: 'missing' }]);
    expect((r.result as any).reply).toBe('The upper floor will be added when you upload its plan.');
    expect(r.usd).toBeLessThan(0.01);
  });
  it('values stated in the chat are read by rules and settle the missing lines', () => {
    const st = parseStated(['Floor height 4 m please', 'ceiling 2700 mm; sill 900mm', 'north is 15°', 'window height 1.8 m', 'floor-to-floor 4.2 m']);
    expect(st).toEqual({ floorToFloor: 4.2, ceilingHeight: 2.7, windowSill: 0.9, north: 15, windowHeight: 1.8 });
    expect(parseStated(['the building has 3 floors'])).toEqual({});
    expect(statedList({ floorToFloor: 4 })).toEqual(['floor-to-floor 4 m']);
    const inv = applyStated(inventoryOf(plan()), st);
    expect(inv.sections).toEqual([{ status: 'available', text: 'Floor-to-floor 4.2 m, ceiling 2.7 m (from your message).' }]);
    expect(inv.elevations).toEqual([{ status: 'available', text: 'Window widths from the plans; window height 1.8 m, sill 0.9 m (from your message).' }]);
    expect(inv.layout.some((p) => /North 15°/.test(p.text))).toBe(true);
  });
  it('a plain-text answer from the light model is the chat reply (no failure)', async () => {
    const adapter: ModelAdapter = { async call() { return { text: 'Sure, attach the other floor plans and I will update the check.', toolCalls: [], usage: { input: 700, output: 30 }, stop: 'end_turn', raw: [] } as any; } };
    const r = await interpreterCall({ user: { id: 'u:1', tier: 'registered' }, project: 'upload', requestId: 'iv-000002', model: 'claude-haiku-5-5', task: 'inventory', payload: { message: 'i need to upload more drawings' } }, adapter, new MemoryLedger());
    expect(r.ok).toBe(true);
    expect(r.result).toEqual({ reply: 'Sure, attach the other floor plans and I will update the check.', layout: [], sections: [], elevations: [] });
  });
});
