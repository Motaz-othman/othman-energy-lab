// Floor levels printed on a plan sheet: the FFL / SSL schedule beside a typical plan (one row per floor), or else the
// finished floor level marks on the plan itself. Nothing is inferred: a level is given only where the sheet prints it.
import type { LevelMark } from '../types';
import { floorOrder } from '../coordinate';

export interface SheetText { str: string; x: number; y: number }
const VALUE = /^[+±-]?\s?\d{1,3}\.\d{2,3}\s*m?\.?$/i, num = (s: string) => parseFloat(s.replace(/[±\s]/g, '').replace(/m\.?$/i, ''));
const FFL = /^f\.?\s?f\.?\s?l\.?$/i, FFL_ANY = /(^|[^a-z])f\.?\s?f\.?\s?l\b/i;
const row = (s: string) => s.replace(/(\d+)\s?(st|nd|rd|th)\b/i, '$1');
const nameOf = (s: string) => { const t = row(s), m = t.match(/^\s*(\d{1,3})\s*(?:floor|level)\s*$/i); return m ? 'Level ' + m[1] : t.trim(); };

export function sheetLevels(texts: SheetText[], file: string, sheet: string): LevelMark[] {
  const values = texts.filter((t) => VALUE.test(t.str.trim())).map((t) => ({ ...t, v: num(t.str) })).filter((t) => Number.isFinite(t.v));
  if (!values.length) return [];
  const floors = texts.filter((t) => t.str.trim().length <= 30 && /floor|level|roof|basement|podium/i.test(t.str)).map((t) => ({ ...t, name: nameOf(t.str) })).filter((t) => floorOrder(t.name) !== null);
  // the schedule: a row holds the floor and its levels; the FFL column is the one under the FFL heading. Sheets are often
  // stored turned, so rows may share either coordinate
  let best: LevelMark[] = [];
  for (const h of texts.filter((t) => FFL.test(t.str.trim()))) for (const [u, w] of [['x', 'y'], ['y', 'x']] as const) {
    const out: LevelMark[] = [], seen = new Set<number>();
    for (const f of floors) { const o = floorOrder(f.name)!; if (seen.has(o)) continue;
      const v = values.filter((t) => Math.abs(t[u] - f[u]) < 5 && Math.abs(t[w] - h[w]) < 30).sort((a, b) => Math.abs(a[w] - h[w]) - Math.abs(b[w] - h[w]))[0];
      if (!v || Math.abs(f[u] - h[u]) < 5) continue; seen.add(o);
      out.push({ name: f.name, elevation: v.v, ref: { file, entity: 'level schedule', note: `${f.str.trim()} FFL ${v.str.trim()}` } }); }
    // the levels of a schedule rise with the floors; anything else is not one
    const s = out.map((m) => [floorOrder(m.name)!, m.elevation]).sort((a, b) => a[0] - b[0]);
    if (out.length > best.length && s.every((x, i) => !i || x[1] > s[i - 1][1])) best = out;
  }
  if (best.length > 1) return best;
  if (floorOrder(sheet) === null) return [];
  // the marks on the plan: the finished level printed most often (of two equal, the one nearer to zero)
  const n = new Map<number, number>();
  for (const t of texts) { if (!FFL_ANY.test(t.str) || t.str.length > 20) continue; const inline = t.str.match(/[+±-]\s?\d{1,3}\.\d{2,3}/); let v = inline ? num(inline[0]) : NaN;
    if (!inline) { const c = values.filter((x) => Math.hypot(x.x - t.x, x.y - t.y) < 22).sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y))[0]; if (c) v = c.v; }
    if (Number.isFinite(v)) n.set(v, (n.get(v) || 0) + 1); }
  const top = [...n].sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))[0];
  return top ? [{ name: sheet, elevation: top[0], ref: { file, entity: 'level mark', note: `FFL ${top[0] >= 0 ? '+' : ''}${top[0].toFixed(3)}` } }] : [];
}
