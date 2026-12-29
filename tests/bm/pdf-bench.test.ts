// Vector PDF benchmark: the four CC BY plan sets (18-19 sheets each: guide text, the plan at several sheet sizes,
// elevations, annotated copies). Measures sheet handling (one floor per building, copies and non-plan views skipped)
// and room recognition by name against the manual take-offs (tests/bm/bench/gt-*.json), with each matched room's area
// against the take-off (BM_PDF_ROOMS=1 prints room by room).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import './pdf-node';
import { readPdf } from '../../src/lib/bm/pdf';

const REAL = path.join(__dirname, 'real'), BENCH = path.join(__dirname, 'bench');
const SF = 0.09290304;
const area = (r: [number, number][]) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
export const pdfResults: Record<string, any> = {};

describe('vector PDF plan sets', () => {
  for (const n of ['01', '02', '03', '04']) it('BFP-TP-' + n, async () => {
    const gt = JSON.parse(fs.readFileSync(path.join(BENCH, `gt-BFP-TP-${n}.json`), 'utf8'));
    const b = fs.readFileSync(path.join(REAL, `BFP-TP-${n}.pdf`));
    const t0 = performance.now();
    const r = await readPdf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), `BFP-TP-${n}.pdf`, async (s: any) => s.suggested, () => false);
    const ms = performance.now() - t0;
    expect(r.parts.length).toBe(1);                       // one building = one floor, copies and elevations skipped
    const rooms = r.parts[0].rooms;
    const tokens = (x: any) => { const n = (x.name || '').toUpperCase().trim(); return [n, ...n.split(' / ').map((s: string) => s.trim())]; };
    let found = 0; const errs: number[] = [];
    for (const g of gt.rooms) {
      const m = rooms.filter((x: any) => tokens(x).includes(g.name.toUpperCase()));
      if (!m.length) continue;
      found++;
      const truth = g.area_sf * SF, best = m.map((x: any) => area(x.ring)).sort((p: number, q: number) => Math.abs(p - truth) - Math.abs(q - truth))[0];
      errs.push(Math.abs(best - truth) / truth * 100);
      if (process.env.BM_PDF_ROOMS) console.log('  ', g.name, 'truth', truth.toFixed(2), 'got', best.toFixed(2), m.map((x: any) => x.name).join(';'));
    }
    const res = { truth: gt.rooms.length, detected: rooms.length, foundByName: found, recall: +(found / gt.rooms.length * 100).toFixed(1), areaErrMeanPct: +(errs.reduce((a, x) => a + x, 0) / (errs.length || 1)).toFixed(2), areaErrMaxPct: +Math.max(0, ...errs).toFixed(2), areaErrMedianPct: +([...errs].sort((a, b) => a - b)[Math.floor(errs.length / 2)] ?? 0).toFixed(2), within5Pct: errs.filter((e) => e <= 5).length, ms: Math.round(ms), sheets: r.parts[0].findings.find((f: any) => f.code === 'pdf-sheets')?.message };
    if (process.env.BM_PDF_ROOMS) console.log('  detected:', rooms.map((x: any) => `${x.name || '?'}=${area(x.ring).toFixed(1)}`).join(' | '));
    pdfResults[n] = res; console.log('PDF', n, JSON.stringify(res));
    // measured 2026-12-29 (dimension-string scale, linework chosen by label agreement): no regression below these
    const floor: Record<string, [number, number]> = { '01': [19, 17], '02': [4, 4], '03': [12, 12], '04': [3, 3] };
    expect(found).toBeGreaterThanOrEqual(floor[n][0]);
    expect(res.within5Pct).toBeGreaterThanOrEqual(floor[n][1]);
  }, 300000);
});

describe('small single-plan sheet', () => {
  it('the site sample (12 segments) is read, not skipped as a text page', async () => {
    const b = fs.readFileSync(path.join(__dirname, '../../public/hvac/building-model/samples/Suite.pdf'));
    let asked = false;
    const r = await readPdf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), 'Suite.pdf', async (s: any) => { asked = true; return s.suggested; }, () => false);
    expect(asked).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.parts[0].rooms.map((x: any) => x.name).sort()).toEqual(['MEETING', 'OFFICE']);
  }, 120000);
});
