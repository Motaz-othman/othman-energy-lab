// Walls on a layer whose name misleads (accuracy stage, 2026-12-31). Mechanism established on the BFP "wallnote"
// variant: with the walls on A-ANNO-NOTE no layer was a wall by name, the geometric test looked only at layers with
// no telling name, and the no-walls error was dropped with the floor: the drawing gave an empty model without a word.
// The variants are generated here from the openly licensed BFP DXF: only the wall layer's name (group code 8) changes.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';

const read = (text: string, n: string) => readDxf(text, n, n, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2' } as any) as any;
const rename = (text: string, from: string, to: string) => text.split(/\r?\n/).map((l, i, a) => (i > 0 && a[i - 1].trim() === '8' && l.trim() === from ? to : l)).join('\n');
const clean = fs.readFileSync('tests/bm/real/BFP-TP-01-clean.dxf', 'utf8');

describe('walls on a misleadingly named layer', () => {
  it('walls on an annotation layer give the same rooms as the named drawing, with a warning naming the layer', () => {
    const a = read(clean, 'clean.dxf'), b = read(rename(clean, 'A-WALL', 'A-ANNO-NOTE'), 'note.dxf');
    expect(a.rooms.length).toBeGreaterThan(10);
    expect(b.rooms.length).toBe(a.rooms.length);
    const w = b.findings.find((f: any) => f.code === 'walls-misnamed-layer');
    expect(w?.severity).toBe('warning'); expect(w.message).toContain('A-ANNO-NOTE');
    expect(a.findings.some((f: any) => f.code === 'walls-misnamed-layer')).toBe(false);
  });
  it('a plan whose walls cannot be found reports an error, never an empty model without a word', () => {
    // the walls moved onto the door layer (never promoted to walls): door swings and room numbers remain, so the sheet is
    // a plan whose walls are missing
    const r = read(rename(clean, 'A-WALL', 'A-DOOR'), 'nowall.dxf');
    expect(r.rooms).toHaveLength(0);
    expect(r.findings.some((f: any) => f.severity === 'error' && f.code === 'no-walls')).toBe(true);
  });
  it('a sheet with no walls, rooms, doors or schedules is noted as not a plan (info), not an error', () => {
    const r = read(clean.split(/\r?\n/).map((l, i, a) => (i > 0 && a[i - 1].trim() === '8' && l.trim() !== '0' ? 'NOTES' : l)).join('\n').replace(/\n1\n[^\n]*\d[^\n]*/g, '\n1\nnote'), 'sheet.dxf');
    expect(r.rooms).toHaveLength(0);
    expect(r.findings.some((f: any) => f.severity === 'error')).toBe(false);
  });
});
