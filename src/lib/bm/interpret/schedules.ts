// Stage F (deterministic): room schedules and area tables in the drawing text. Texts are grouped into rows (same baseline
// within half a text height) and columns; a table is a header row naming a room number column and an area column, or,
// without a header, at least three rows of the form <room number> <name> <area with unit>. Every entry keeps its source
// text references. Areas are evidence for the solver (a region holding exactly that room should have about that area);
// they never set geometry. The AI reads tables code cannot (ai/interpreter), into the same entries.
import type { P2 } from '../types';
import { isRoomNo } from '../classify';
import type { ScheduleEntry } from './types';

interface T { at: P2; text: string; h: number; ref: string }
const AREA = /^(\d{1,5}(?:[.,]\d{1,2})?)\s*(m²|m2|sq\.?\s?m|sqm)?$/i;

export function tableRows(texts: T[]): T[][] {
  const ts = texts.filter((t) => t.text && t.text.trim() && !/\n/.test(t.text.trim())).sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]);
  const rows: T[][] = [];
  for (const t of ts) {
    const h = t.h > 0 ? t.h : 0.25, r = rows.find((row) => Math.abs(row[0].at[1] - t.at[1]) <= 0.5 * h && Math.abs(row[row.length - 1].at[0] - t.at[0]) <= 40 * h);
    if (r) r.push(t); else rows.push([t]);
  }
  for (const r of rows) r.sort((a, b) => a.at[0] - b.at[0]);
  return rows.filter((r) => r.length >= 2);
}

export function extractSchedule(texts: T[]): ScheduleEntry[] {
  const rows = tableRows(texts), out: ScheduleEntry[] = [];
  const num = (s: string) => parseFloat(s.replace(',', '.'));
  // with a header: columns by the header's x positions
  for (let i = 0; i < rows.length; i++) {
    const hd = rows[i], ci = hd.findIndex((c) => /^(room\s*)?(no\.?|number|nr\.?|ref\.?|#)$|^room$/i.test(c.text.trim())), ca = hd.findIndex((c) => /area|m²|m2/i.test(c.text));
    if (ci < 0 || ca < 0 || ci === ca) continue;
    const cn = hd.findIndex((c, k) => k !== ci && k !== ca && /name|description|use|function/i.test(c.text));
    const xs = hd.map((c) => c.at[0]), col = (x: number) => xs.reduce((b, v, k) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? k : b), 0);
    const h = hd[0].h > 0 ? hd[0].h : 0.25;
    for (let j = i + 1; j < rows.length; j++) {
      const r = rows[j]; if (hd[0].at[1] - r[0].at[1] > 200 * h) break;
      const cell = (k: number) => r.find((c) => col(c.at[0]) === k);
      const n = cell(ci)?.text.trim(), a = cell(ca)?.text.trim();
      if (!n || !isRoomNo(n)) continue;
      const m = a ? AREA.exec(a) : null; if (!m) continue;
      out.push({ number: n, name: cn >= 0 ? cell(cn)?.text.trim() : undefined, area: num(m[1]), source: 'schedule', ref: r.map((c) => c.ref).join(',') });
    }
  }
  if (out.length) return dedupe(out);
  // without a header: <number> … <area with unit>
  const loose: ScheduleEntry[] = [];
  for (const r of rows) {
    const n = r[0].text.trim(), last = r[r.length - 1].text.trim(), m = /^(\d{1,5}(?:[.,]\d{1,2})?)\s*(m²|m2|sqm)$/i.exec(last);
    if (r.length >= 2 && isRoomNo(n) && m) loose.push({ number: n, name: r.length > 2 ? r.slice(1, -1).map((c) => c.text.trim()).join(' ') : undefined, area: num(m[1]), source: 'schedule', ref: r.map((c) => c.ref).join(',') });
  }
  return loose.length >= 3 ? dedupe(loose) : [];
}
const dedupe = (l: ScheduleEntry[]) => l.filter((e, i) => l.findIndex((x) => x.number === e.number) === i);
