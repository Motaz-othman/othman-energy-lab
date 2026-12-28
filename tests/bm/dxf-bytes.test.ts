// The DXF reader works line by line on the file's bytes (large files): same result as from text, CRLF, skipped sections,
// UTF-8 names, and the DWG entity check.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { dxf, rect } from './dxf-writer';

const plan = dxf({ rooms: [{ pts: rect(0, 0, 5000, 4000), label: ['101', 'غرفة الاجتماعات'] }, { pts: rect(5000, 0, 9000, 4000), label: ['102', 'STORE'] }] });
const opts = { arcTol: 0.01, bytes: plan.length };
const sig = (r: any) => r.rooms.map((x: any) => [x.number, x.name, Math.round(Math.abs(x.ring.reduce((s: number, p: number[], i: number, a: number[][]) => s + p[0] * a[(i + 1) % a.length][1] - a[(i + 1) % a.length][0] * p[1], 0) / 2) * 1000)].join('|')).sort();

describe('DXF read from bytes', () => {
  const fromText = readDxf(plan, 'p.dxf', 'p.dxf', opts);
  it('gives the same rooms as from text, with UTF-8 names', () => {
    const fromBytes = readDxf(new TextEncoder().encode(plan), 'p.dxf', 'p.dxf', opts);
    expect(sig(fromBytes)).toEqual(sig(fromText));
    expect(fromBytes.rooms.some((r) => r.name === 'غرفة الاجتماعات')).toBe(true);
  });
  it('reads CRLF line ends', () => {
    expect(sig(readDxf(new TextEncoder().encode(plan.replace(/\n/g, '\r\n')), 'p.dxf', 'p.dxf', opts))).toEqual(sig(fromText));
  });
  it('skips sections and entity types it does not use', () => {
    const pad = '0\nHATCH\n5\nAA\n8\nA-HATCH\n10\n1\n20\n1\n0\nDIMENSION\n5\nAB\n8\nA-DIMS\n1\n<>\n';
    const withPad = plan.replace('0\nENDSEC\n0\nEOF', pad.repeat(50) + '0\nENDSEC\n0\nSECTION\n2\nOBJECTS\n0\nDICTIONARY\n5\nC\n3\nACAD_GROUP\n0\nENDSEC\n0\nEOF');
    expect(sig(readDxf(new TextEncoder().encode(withPad), 'p.dxf', 'p.dxf', opts))).toEqual(sig(fromText));
  });
  it('refuses binary DXF from bytes', () => {
    expect(() => readDxf(new TextEncoder().encode('AutoCAD Binary DXF\r\n\x1a\x00'), 'b.dxf', 'b.dxf', opts)).toThrow(/binary DXF/);
  });
});
