// Brief section 17: one precision policy for openings and their host walls. Negligible drift (≤ 1 µm, e.g. the G20
// case: wall start 0.23000000 m, opening start 0.22999954 m) is snapped into the host in local coordinates, so the strict
// read-back containment check (0.1 µm) holds; genuine overhang is clipped and reported; a displaced opening that reaches
// the file unclipped is still rejected by the read-back.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers, type Answers } from '../../src/lib/bm/build';
import { exportGbxml, verifyRoundTrip } from '../../src/lib/bm/gbxml';
import { fitToHost, PRECISION } from '../../src/lib/bm/precision';
import { DEFAULT_SETTINGS, type Project } from '../../src/lib/bm/types';
import { MULTI } from './fixtures';

const model = (files: Record<string, string>, north = 0): Project => {
  const c = coordinate(Object.entries(files).map(([f, t]) => readDxf(t, f, f, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: t.length })));
  const a: Answers = { ...emptyAnswers(), below: 'ground', above: 'exterior', north } as Answers;
  for (const k of Object.keys(files)) a.floors[k] = { elevation: 0, floorToFloor: 3, ceilingHeight: 2.7 };
  return buildProject(c, a);
};
const REAL = path.join(__dirname, 'real');
const fixtures: [string, Record<string, string>][] = [['MULTI', MULTI], ...fs.readdirSync(REAL).filter((f) => f.endsWith('.dxf')).map((f) => [f, { [f]: fs.readFileSync(path.join(REAL, f), 'utf8') }] as [string, Record<string, string>])];
const containment = (p: Project) => verifyRoundTrip(p, exportGbxml(p).xml).rows.filter((r) => /containment/.test(r.check) && r.diff > 0);
// a wall with one opening, set at the wall's start (both jambs testable) on a copy of the model
function oneOpening(p: Project) {
  for (const s of p.building.spaces) for (const f of s.surfaces) if (f.kind === 'wall' && f.edge && f.boundary === 'exterior' && f.openings.length === 1 && f.edge.t1 - f.edge.t0 > f.openings[0].width + 0.5) {
    const fl = p.building.floors.find((x) => x.id === s.floorId)!;
    return { f, o: f.openings[0], fl };
  }
  throw Error('no suitable wall');
}

describe('fitToHost', () => {
  const h = { t0: 0.23, t1: 4.23, z0: 0, z1: 3 };
  it.each([
    ['left jamb', 0.22999954, 1.2, 0.9, 1.5],
    ['right jamb', 3.03, 1.20000046, 0.9, 1.5],
    ['sill', 1, 1.2, -4.6e-7, 2.1],
    ['head', 1, 1.2, 0.9, 2.10000046],
  ])('drift at the %s is snapped silently', (_, t0, w, z0, ht) => {
    const f = fitToHost(t0 as number, w as number, z0 as number, ht as number, h);
    expect(f.clipped).toBe(false); expect(f.overhang).toBeLessThanOrEqual(PRECISION.snap);
    expect(f.t0).toBeGreaterThanOrEqual(h.t0); expect(f.t0 + f.width).toBeLessThanOrEqual(h.t1); expect(f.z0).toBeGreaterThanOrEqual(0);
  });
  it('a genuinely displaced opening is clipped and reported', () => {
    const f = fitToHost(0.18, 1.2, 0.9, 1.5, h);
    expect(f.clipped).toBe(true); expect(f.overhang).toBeCloseTo(0.05, 9); expect(f.t0).toBe(0.23); expect(f.width).toBeCloseTo(1.15, 9);
  });
});

describe('openings on their hosts after export', () => {
  it.each(fixtures)('%s: every built opening lies inside its host exactly; read-back containment passes', (_, files) => {
    for (const north of [0, 37]) {
      const p = model(files, north);
      for (const s of p.building.spaces) for (const f of s.surfaces) for (const o of f.openings) {
        const fl = p.building.floors.find((x) => x.id === s.floorId)!;
        expect(o.t0).toBeGreaterThanOrEqual(f.edge!.t0); expect(o.t0 + o.width).toBeLessThanOrEqual(f.edge!.t1 + 1e-12);
        expect(fl.elevation + o.sill + o.height).toBeLessThanOrEqual(f.edge!.z1 + 1e-12);
      }
      expect(containment(p)).toEqual([]);
    }
  });
  it.each([0, 37])('G20-type drift (0.46 µm) fails the strict read-back unless snapped (north %s°)', (north) => {
    for (const side of ['left', 'right', 'head'] as const) {
      const p = model(MULTI, north), { f, o, fl } = oneOpening(p), d = 4.6e-7;
      if (side === 'left') o.t0 = f.edge!.t0 - d;
      if (side === 'right') o.t0 = f.edge!.t1 - o.width + d;
      if (side === 'head') { o.t0 = f.edge!.t0 + 0.1; o.height = f.edge!.z1 - fl.elevation - o.sill + d; }
      o.area = o.width * o.height;
      expect(containment(p).length, side).toBeGreaterThan(0);
      const fit = fitToHost(o.t0, o.width, fl.elevation + o.sill, o.height, f.edge!);
      expect(fit.clipped).toBe(false);
      o.t0 = fit.t0; o.width = fit.width; o.sill = fit.z0 - fl.elevation; o.height = fit.height; o.area = o.width * o.height;
      expect(containment(p), side).toEqual([]);
    }
  });
  it('a displaced opening (5 cm past the jamb) that reaches the file unclipped is still rejected', () => {
    const p = model(MULTI), { f, o } = oneOpening(p);
    o.t0 = f.edge!.t0 - 0.05; o.area = o.width * o.height;
    expect(containment(p).length).toBeGreaterThan(0);
    expect(verifyRoundTrip(p, exportGbxml(p).xml).ok).toBe(false);
  });
});
