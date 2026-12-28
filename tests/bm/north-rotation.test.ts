// North applied exactly once: gbXML coordinates are rotated to true north and each wall's stated azimuth matches the
// direction recomputed from its exported coordinates (independent parse); turning north by 30° turns every wall by 30°.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import { exportGbxml } from '../../src/lib/bm/gbxml';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';

const b = new Uint8Array(fs.readFileSync('tests/bm/real/BFP-TP-02-clean.dxf'));
const c: any = coordinate([readDxf(b, 'TP-02.dxf', 'TP-02.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length })]);
const walls = (xml: string) => [...xml.matchAll(/<Surface id="([^"]+)" surfaceType="ExteriorWall"[\s\S]*?<Azimuth>([-\d.]+)<\/Azimuth>[\s\S]*?<PlanarGeometry>([\s\S]*?)<\/PlanarGeometry>/g)].map((m) => {
  const pts = [...m[3].matchAll(/<CartesianPoint><Coordinate>([-\d.e]+)<\/Coordinate><Coordinate>([-\d.e]+)<\/Coordinate><Coordinate>([-\d.e]+)<\/Coordinate>/g)].map((q) => q.slice(1, 4).map(Number));
  // Newell normal of the exported polygon, horizontal part → azimuth clockwise from +Y (true north)
  let nx = 0, ny = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); }
  return { id: m[1], stated: Number(m[2]), fromCoords: ((Math.atan2(nx, ny) * 180) / Math.PI + 360) % 360 };
});
const d = (a: number, b: number) => { const x = ((a - b) % 360 + 540) % 360 - 180; return Math.abs(x); };

describe('true north applied once', () => {
  const at = (north: number) => { const a = emptyAnswers(); a.north = north; return walls(exportGbxml(buildProject(c, a, DEFAULT_SETTINGS)).xml); };
  const w0 = at(0), w30 = at(30);
  it('stated azimuth agrees with the exported coordinates (same winding on every wall)', () => {
    expect(w0.length).toBeGreaterThan(3);
    for (const w of [...w0, ...w30]) expect(Math.min(d(w.stated, w.fromCoords), d(w.stated, w.fromCoords + 180))).toBeLessThan(0.01);
    const flip = (w: any) => d(w.stated, w.fromCoords) > 90;
    expect(new Set([...w0, ...w30].map(flip)).size).toBe(1);
  });
  it('north 30° turns every wall by exactly 30° (not 60°: no double rotation)', () => {
    const by = new Map(w0.map((w) => [w.id, w]));
    for (const w of w30) { const o = by.get(w.id)!; expect(d(o.stated - 30, w.stated)).toBeLessThan(0.01); expect(d(o.fromCoords - 30, w.fromCoords)).toBeLessThan(0.01); }
  });
});
