// Independent check of every gbXML the tool writes: validated against the official gbXML schema (release 7.03,
// which accepts version="0.37") with libxml2 (xmllint-wasm). The exporter's own read-back check is not enough.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { validateSchema, loadSchema, SCHEMA_URL } from '../../src/lib/bm/gbxml-validate';
import * as W from 'web-ifc';
import { readDxf } from '../../src/lib/bm/dxf';
import { readIfc } from '../../src/lib/bm/ifc';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml } from '../../src/lib/bm/gbxml';
import { checkGbxml } from '../../src/lib/bm/gbxml-check';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { MULTI, SIMPLE } from './fixtures';
import { IFC_MODEL } from './ifc-writer';

// the official schema, fetched at its pinned commit (hash-checked) and cached outside git: never redistributed
const CACHE = path.join(__dirname, '../../node_modules/.cache/gbxml/GreenBuildingXML_Ver7.03.xsd');
const CACHE037 = path.join(__dirname, '../../node_modules/.cache/gbxml/GreenBuildingXML_Ver0.37.xsd');
let XSD = '', XSD037 = '';
async function schemaErrors(xml: string) { const r = await validateSchema(xml, XSD); return r.errors; }
// the documents declare version="0.37": checked separately against the 0.37 schema itself
async function schema037Errors(xml: string) { const r = await validateSchema(xml, XSD037, '0.37'); return r.errors; }
const dxfModel = (files: Record<string, string>, ans: Partial<Answers> = {}) => {
  const c = coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
  const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0, ...ans } as Answers;
  for (const k of Object.keys(files)) a.floors[k] ??= { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 };
  return buildProject(c, a);
};
const REAL = path.join(__dirname, 'real');
const cases: [string, () => any][] = [
  
  ['fixture MULTI', () => { const a: any = { floors: {} }; for (const k of Object.keys(MULTI)) a.floors[k] = { ceilingHeight: 2.8 }; return dxfModel(MULTI, a); }],
  ...fs.readdirSync(REAL).filter((f) => f.endsWith('.dxf')).map((f) => [f, () => dxfModel({ [f]: fs.readFileSync(path.join(REAL, f), 'utf8') })] as [string, () => any]),
];
let api: any;
beforeAll(async () => {
  api = new W.IfcAPI(); await api.Init();
  if (fs.existsSync(CACHE)) XSD = fs.readFileSync(CACHE, 'utf8');
  else { XSD = await loadSchema(); fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, XSD); }
  if (fs.existsSync(CACHE037)) XSD037 = fs.readFileSync(CACHE037, 'utf8');
  else { XSD037 = await loadSchema(fetch, '0.37'); fs.mkdirSync(path.dirname(CACHE037), { recursive: true }); fs.writeFileSync(CACHE037, XSD037); }
}, 60000);

describe('gbXML schema validity', () => {
  for (const [name, mk] of cases) it(name, async () => {
    const xml = exportGbxml(mk()).xml; const errs = await schemaErrors(xml);
    const g = checkGbxml(xml); if (!g.ok) console.log(name, 'geometry', g.errors.length, '\n ' + g.errors.slice(0, 8).join('\n ')); expect(g.errors).toEqual([]);
    if (errs.length) console.log(name, errs.length, 'errors\n ' + [...new Set(errs.map((e: string) => e.replace(/line \d+/i, 'line N')))].slice(0, 8).join('\n '));
    expect(errs.length).toBe(0);
    const e37 = await schema037Errors(xml);
    if (e37.length) console.log(name, '0.37:', e37.length, 'errors\n ' + [...new Set(e37.map((e: string) => e.replace(/line \d+/i, 'line N')))].slice(0, 8).join('\n '));
    expect(e37.length).toBe(0);
  }, 60000);
  it('IFC model', async () => {
    const raw = readIfc(W as any, api, new TextEncoder().encode(IFC_MODEL), 'model.ifc');
    const p = buildProject(coordinate([raw]), { ...emptyAnswers(), below: 'ground', above: 'exterior', north: 0 } as Answers);
    const xml = exportGbxml(p).xml; const errs = await schemaErrors(xml);
    const g = checkGbxml(xml); if (!g.ok) console.log('IFC geometry', g.errors.slice(0, 8)); expect(g.errors).toEqual([]);
    if (errs.length) console.log('IFC', errs.length, 'errors\n ' + [...new Set(errs)].slice(0, 8).join('\n '));
    expect(errs.length).toBe(0);
    const e37 = await schema037Errors(xml); if (e37.length) console.log('IFC 0.37', [...new Set(e37)].slice(0, 8)); expect(e37.length).toBe(0);
  }, 60000);
});

import { STUB_PLAN } from './fixture-stub';
describe('virtual divisions (inferred, no wall drawn) are Air surfaces', () => {
  it('valid against both 7.03 and 0.37 (both list surfaceType Air)', async () => {
    const xml = exportGbxml(dxfModel({ 'stub.dxf': STUB_PLAN })).xml;
    expect(xml).toMatch(/surfaceType="Air"/);
    expect(await schemaErrors(xml)).toEqual([]);
    expect(await schema037Errors(xml)).toEqual([]);
  });
});

describe('the independent check catches broken files', () => {
  const f = 'BFP-TP-02-clean.dxf';
  const xml = exportGbxml(dxfModel({ [f]: fs.readFileSync(path.join(REAL, f), 'utf8') })).xml;
  it('clean file passes', () => expect(checkGbxml(xml).errors).toEqual([]));
  it('opening moved outside its wall', () => {
    const bad = xml.replace(/(<Opening[^>]*>[\s\S]*?<Coordinate>)(-?[\d.]+)/, (_, a, x) => a + (Number(x) + 50));
    expect(checkGbxml(bad).errors.join(' ')).toMatch(/Opening .*(outside|off the surface plane)/);
  });
  it('a shell face removed', () => {
    const bad = xml.replace(/<ClosedShell>\s*<PolyLoop>[\s\S]*?<\/PolyLoop>/, '<ClosedShell>');
    expect(checkGbxml(bad).errors.join(' ')).toMatch(/shell not closed/);
  });
  it('stated volume wrong (the swapped 30/60 m³ case)', () => {
    const bad = xml.replace(/<Volume>([\d.]+)<\/Volume>/, (_, v) => `<Volume>${Number(v) * 2}</Volume>`);
    expect(checkGbxml(bad).errors.join(' ')).toMatch(/stated volume/);
  });
  it('the 0.37 schema check runs and rejects invalid content', async () => {
    expect(XSD037).toMatch(/version="0\.37"/);
    expect(await schema037Errors(xml)).toEqual([]);
    expect((await schema037Errors(xml.replace(/surfaceType="InteriorWall"/, 'surfaceType="NotASurface"'))).length).toBeGreaterThan(0);
    expect((await schema037Errors(xml.replace(/<Coordinate>[\d.-]+<\/Coordinate>/, '<Coordinate>abc</Coordinate>'))).length).toBeGreaterThan(0);
  });
  it('dangling construction reference and scientific notation', async () => {
    expect(checkGbxml(xml.replace(/constructionIdRef="con-[A-Za-z]+"/, 'constructionIdRef="nope"')).errors.join(' ')).toMatch(/not a Construction/);
    expect((await schemaErrors(xml.replace(/<Coordinate>[\d.-]+<\/Coordinate>/, '<Coordinate>1e-7</Coordinate>'))).length).toBeGreaterThan(0);
  });
});

import { verifyRoundTrip } from '../../src/lib/bm/gbxml';
describe('read-back catches small and compensating errors per space', () => {
  const f = 'BFP-TP-01-clean.dxf';
  const p = dxfModel({ [f]: fs.readFileSync(path.join(REAL, f), 'utf8') });
  const xml = exportGbxml(p).xml;
  it('two space volumes swapped (totals unchanged) fail', () => {
    const vols = [...xml.matchAll(/<Volume>([\d.]+)<\/Volume>/g)];
    const [a, b] = [vols[0], vols.find((v) => v[1] !== vols[0][1])!];
    let i = 0; const bad = xml.replace(/<Volume>([\d.]+)<\/Volume>/g, (m) => { i++; return m === a[0] && i === 1 ? b[0] : m === b[0] && vols.indexOf(b) === i - 1 ? a[0] : m; });
    expect(bad).not.toBe(xml);
    const v = verifyRoundTrip(p, bad); expect(v.ok).toBe(false);
    expect(v.rows.filter((r) => r.diff >= 1e-4).map((r) => r.check).join(' ')).toMatch(/volume/);
  });
  it('a roof area off by 0.02 m² (143.63 vs 143.61 case) fails', () => {
    const roof = p.building.spaces.flatMap((s) => s.surfaces).find((s) => s.kind === 'roof');
    expect(roof).toBeTruthy();
    // move one roof vertex outward so the polygon area grows by ~0.02 m²
    const m = new RegExp(`(<Surface id="${roof!.id}"[\\s\\S]*?<PlanarGeometry>[\\s\\S]*?<Coordinate>)(-?[\\d.]+)`);
    const edge = Math.hypot(roof!.vertices[1][0] - roof!.vertices[0][0], roof!.vertices[1][1] - roof!.vertices[0][1]);
    const bad = xml.replace(m, (_, pre, x) => pre + (Number(x) + 0.04 / Math.max(edge, 1)).toFixed(9));
    expect(bad).not.toBe(xml);
    expect(verifyRoundTrip(p, bad).ok).toBe(false);
  });
});
