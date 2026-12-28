// Save As / Open: a project reopens without the source drawings and gives the same model and exports; edits survive.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { exportGbxml } from '../../src/lib/bm/gbxml';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { serializeProject, parseProject } from '../../src/lib/bm/projectfile';

const b = new Uint8Array(fs.readFileSync('tests/bm/real/BFP-TP-01-clean.dxf'));
const c: any = coordinate([readDxf(b, 'TP-01.dxf', 'TP-01.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length })]);
const strip = (x: string) => x.replace(/date="[^"]*"/, '');

describe('local project file', () => {
  it('reopens without the drawing: same rooms, quantities and gbXML, with the edits kept', () => {
    const a = emptyAnswers();
    const p0 = buildProject(c, a, DEFAULT_SETTINGS);
    const sid = p0.building.spaces[0].id;
    a.spaces[sid] = { ...(a.spaces[sid] || {}), clearHeight: 2.8 } as any;
    const p1 = buildProject(c, a, DEFAULT_SETTINGS);
    const text = serializeProject({ name: 'Building 01', coordinated: c, answers: a, settings: DEFAULT_SETTINGS });
    const f = parseProject(text);
    const p2 = buildProject(f.coordinated, f.answers, f.settings);
    expect(p2.building.spaces.length).toBe(p1.building.spaces.length);
    expect(p2.building.spaces.find((s) => s.id === sid)!.clearHeight).toBe(2.8);
    expect(strip(exportGbxml(p2).xml)).toBe(strip(exportGbxml(p1).xml));
    expect(f.sources[0].file).toBe('TP-01.dxf');
    expect(text.length).toBeLessThan(2e6);
  });
  it('refuses other files and incomplete or newer project files with a clear reason', () => {
    expect(() => parseProject('<gbXML/>')).toThrow(/not an OEnergy Lab/);
    expect(() => parseProject(JSON.stringify({ schema: 'oel-bm-project/9' }))).toThrow(/newer version/);
    expect(() => parseProject(JSON.stringify({ schema: 'oel-bm-project/1', coordinated: { floors: [] } }))).toThrow(/incomplete/);
  });
});
