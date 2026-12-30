// Synthetic edge cases a real project brings (no licensed sample contains them): an atrium with a void above, and a
// curtain wall glazed from corner to corner. Areas, boundaries and openings are checked by hand values, and the gbXML
// is validated independently (schema, geometry check, read-back).
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { dxf, rect } from './dxf-writer';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { checkGbxml } from '../../src/lib/bm/gbxml-check';
import { validateSchema, loadSchema } from '../../src/lib/bm/gbxml-validate';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';

const CACHE = path.join(__dirname, '../../node_modules/.cache/gbxml/GreenBuildingXML_Ver7.03.xsd');
let XSD = '';
beforeAll(async () => {
  if (fs.existsSync(CACHE)) XSD = fs.readFileSync(CACHE, 'utf8');
  else { XSD = await loadSchema(); fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, XSD); }
}, 60000);

// rooms drawn on their inner wall faces; windows in the 200 mm wall band outside them (as drawn in practice)
const files: Record<string, string> = {
  'Ground floor.dxf': dxf({ units: 4, rooms: [{ pts: rect(0, 0, 10000, 10000), label: ['G01', 'ATRIUM'] }, { pts: rect(10000, 0, 20000, 10000), label: ['G02', 'OFFICE'] }],
    inserts: [{ block: 'WIN-1', at: [0, -200], sx: 10000 }, { block: 'WIN-1', at: [10000, -200], sx: 10000 }] }),
  'First floor.dxf': dxf({ units: 4, rooms: [{ pts: rect(0, 0, 10000, 10000), label: ['101', 'VOID'] }, { pts: rect(10000, 0, 20000, 10000), label: ['102', 'OFFICE'] }],
    inserts: [{ block: 'WIN-1', at: [10000, -200], sx: 10000 }] }),
};
const c = coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
const a: any = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 };
a.floors['Ground floor.dxf'] = { elevation: 0, floorToFloor: 4, ceilingHeight: 3 };
a.floors['First floor.dxf'] = { elevation: 4, floorToFloor: 4, ceilingHeight: 3 };
const p = buildProject(c, a);
const sp = (n: string) => p.building.spaces.find((s) => s.number === n)!;

describe('atrium with a void above', () => {
  it('categories and conditioning follow the labels', () => {
    expect(sp('G01').category).toBe('atrium'); expect(sp('G01').conditioning).toBe('ac');
    expect(sp('101').category).toBe('void'); expect(sp('101').conditioning).toBe('unconditioned');
  });
  it('the slab between them is reported with its area, never silent', () => {
    const f = p.findings.filter((x) => x.code === 'void-slab');
    expect(f).toHaveLength(1);
    expect(f[0].severity).toBe('warning');
    expect(f[0].message).toMatch(/Void 101 VOID lies over G01 ATRIUM: the 100\.0 m²/);
    expect(new Set(f[0].spaceIds)).toEqual(new Set([sp('101').id, sp('G01').id]));
    const ceil = sp('G01').surfaces.find((s) => s.kind === 'ceiling')!;
    expect(ceil.boundary).toBe('interior'); expect(ceil.adjacentSpaceId).toBe(sp('101').id); expect(ceil.grossArea).toBeCloseTo(100, 6);
  });
  it('an ordinary floor over an office raises no void warning', () => {
    expect(p.findings.some((x) => x.code === 'void-slab' && x.spaceIds?.includes(sp('102').id))).toBe(false);
  });
});

describe('curtain wall glazed corner to corner', () => {
  it('each full-width window is placed on its exterior wall; net = gross - glazing', () => {
    for (const n of ['G01', 'G02', '102']) {
      const w = sp(n).surfaces.filter((s) => s.kind === 'wall' && s.openings.length);
      expect(w).toHaveLength(1);
      expect(w[0].boundary).toBe('exterior');
      const g = w[0].openings.reduce((q, o) => q + o.area, 0);
      expect(w[0].openings[0].width).toBeCloseTo(10, 3);
      expect(w[0].netArea).toBeCloseTo(w[0].grossArea - g, 6);
      expect(g).toBeLessThan(w[0].grossArea);
    }
    expect(p.findings.some((x) => x.code === 'opening-unplaced')).toBe(false);
  });
  it('the glazing height is the stated default until the engineer sets it (listed as an assumption)', () => {
    const o = sp('G02').surfaces.flatMap((s) => s.openings)[0];
    expect(o.height).toBeCloseTo(DEFAULT_SETTINGS.windowHeight, 6);
    expect(JSON.stringify(p.assumptions)).toMatch(/window/i);
  });
});

describe('gbXML for these cases', () => {
  it('passes the schema, the geometry check and the read-back', async () => {
    const xml = exportGbxml(p).xml;
    expect(checkGbxml(xml).errors).toEqual([]);
    expect(verifyRoundTrip(p, xml).ok).toBe(true);
    expect((await validateSchema(xml, XSD)).errors).toEqual([]);
  }, 60000);
});

// found on the Clinic plans (265 rooms): the read-back refused a valid model. Opening sizes computed separately for the two
// sides of a partition differ in the last bits, and micrometre vertex quantisation leaves a shell residual of ~1e-5 m²
describe('gbXML read-back tolerances', () => {
  it('accepts last-bit differences between the two sides of an opening and micrometre shell residuals', () => {
    const q = structuredClone(p), all = q.building.spaces.flatMap((x) => x.surfaces);
    const win = all.find((s) => s.openings.length)!.openings[0];
    const groups = new Map<string, any[]>(); for (const s of all) groups.set(s.physicalId, [...(groups.get(s.physicalId) || []), s]);
    const pair = [...groups.values()].find((l) => l.length === 2 && l[0].kind === 'wall')!;
    expect(pair).toBeTruthy();
    const [h, o] = pair[0].grossArea <= pair[1].grossArea ? pair : [pair[1], pair[0]];   // the exported side is the smaller one
    h.openings = [{ ...structuredClone(win), id: 'Otest' }]; o.openings = [{ ...structuredClone(win), id: 'Otest', width: win.width + 1e-12 }];
    for (const x of [h, o]) x.netArea = x.grossArea - win.area;
    // the top edge of one room's wall raised by 5 µm: shell residual ~5e-5 m² on ~200 m² of shell (0.25 ppm)
    const w = q.building.spaces[1].surfaces.find((s) => s.kind === 'wall' && s.boundary === 'exterior')!, zt = Math.max(...w.vertices.map((v) => v[2]));
    w.vertices = w.vertices.map((v) => (v[2] === zt ? [v[0], v[1], v[2] + 5e-6] : v) as any);
    const bad = verifyRoundTrip(q, exportGbxml(q).xml).rows.filter((x) => /paired|closure/.test(x.check));
    expect(bad).toEqual([]);
  });
  it('still refuses an open shell', () => {
    const q = structuredClone(p); const s = q.building.spaces[0]; s.surfaces = s.surfaces.filter((x) => x.kind !== 'ceiling' && x.kind !== 'roof');
    expect(verifyRoundTrip(q, exportGbxml(q).xml).ok).toBe(false);
  });
});

// found at 10,000 rooms in the browser: two unrelated partitions shared one physical id (32-bit hash collision), so the
// gbXML read-back refused the file; room ids collide too (~1 % of 10,000-room projects)
import { spaceIds } from '../../src/lib/bm/build';
describe('identifiers at scale', () => {
  it('partitions of a 10,000-room project have distinct physical ids, and colliding room hashes get distinct ids', () => {
    const rooms: any[] = []; for (let f = 0; f < 2; f++) for (let i = 0; i < 50; i++) for (let j = 0; j < 50; j++) rooms.push({ pts: rect(i * 4000, j * 4000, i * 4000 + 3800, j * 4000 + 3800), label: [`${f}-${i}-${j}`, 'OFFICE'] });
    const files: Record<string, string> = {}; for (let f = 0; f < 2; f++) files[`L${f}.dxf`] = dxf({ units: 4, rooms: rooms.filter((r) => r.label[0].startsWith(f + '-')) });
    const cc = coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
    const q = buildProject(cc, { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 } as any);
    const sides = new Map<string, number>(); for (const s of q.building.spaces.flatMap((x) => x.surfaces)) sides.set(s.physicalId, (sides.get(s.physicalId) || 0) + 1);
    expect(Math.max(...sides.values())).toBeLessThanOrEqual(2);
    expect(new Set(q.building.spaces.map((s) => s.id)).size).toBe(q.building.spaces.length);
    // two drawing entities whose 32-bit hashes collide (found by search) are told apart
    const pair = ['arch:R63289-1hhh6cp', 'arch:R88127-y6cz2n'], one = (e: string) => ({ ref: { file: 'L0.dxf', entity: e } });
    expect(spaceIds([one(pair[0])]).of(one(pair[0]))).toBe(spaceIds([one(pair[1])]).of(one(pair[1])));
    const S = spaceIds(pair.map((e) => ({ ref: { file: 'L0.dxf', entity: e } })));
    expect(S.collisions).toBe(1); expect(S.of(one(pair[0]))).not.toBe(S.of(one(pair[1])));
  }, 120000);
});
