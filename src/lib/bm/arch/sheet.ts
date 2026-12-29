// What a drawing shows, from its room tags rather than its title or file name: in a section each storey's rooms are cut
// along one line, so their tags sit in narrow horizontal bands, one band per storey, each band carrying its own level
// code (B1…, GF…, L1…, L2…, or 1xx, 2xx). A plan spreads its tags over both directions; a double-loaded corridor plan
// has two rows of tags but one level code. A section is used for level marks only, never as a floor plan.
import type { P2 } from '../types';

export interface SheetKind { kind: 'plan' | 'section'; bands: { y: number; family: string; n: number }[]; why: string }

// the level part of a room number: its letters, with the first digit when the letters alone cannot tell storeys apart
export function levelFamily(tag: string): string {
  const m = tag.toUpperCase().match(/^([A-Z]*)[-.]?(\d)/);
  if (!m) return '';
  return m[1].length >= 2 ? m[1] : m[1] + m[2];
}

export function sheetKind(tags: { text: string; at: P2 }[]): SheetKind {
  const none: SheetKind = { kind: 'plan', bands: [], why: '' };
  if (tags.length < 6) return none;
  const s = [...tags].sort((a, b) => a.at[1] - b.at[1]);
  const groups: { text: string; at: P2 }[][] = [];
  for (const t of s) { const g = groups[groups.length - 1]; if (g && t.at[1] - g[g.length - 1].at[1] <= 0.8) g.push(t); else groups.push([t]); }
  const bands = groups.filter((g) => {
    const ys = g.map((t) => t.at[1]), xs = g.map((t) => t.at[0]);
    return g.length >= 3 && Math.max(...ys) - Math.min(...ys) <= 2 && Math.max(...xs) - Math.min(...xs) >= 8;
  }).map((g) => {
    const n = new Map<string, number>(); for (const t of g) { const f = levelFamily(t.text); n.set(f, (n.get(f) || 0) + 1); }
    const [family, k] = [...n].sort((a, b) => b[1] - a[1])[0];
    return { y: g.reduce((q, t) => q + t.at[1], 0) / g.length, family, n: g.length, pure: k / g.length };
  });
  const inBands = bands.reduce((q, b) => q + b.n, 0);
  const families = new Set(bands.filter((b) => b.pure >= 0.6).map((b) => b.family));
  if (bands.length >= 2 && families.size >= 2 && inBands >= 0.7 * tags.length)
    return { kind: 'section', bands: bands.map(({ y, family, n }) => ({ y, family, n })), why: `room tags in ${bands.length} horizontal bands, one per storey (${[...families].join(', ')})` };
  return none;
}

// the storey a level code names: B1/B2 basements, LG lower ground, G/GF ground, UG upper ground, M mezzanine, L1/F1/1 first …
export function familyOrder(f: string): number | null {
  const s = f.toUpperCase(); let m: RegExpMatchArray | null;
  if ((m = s.match(/^(?:B|BL|BS)(\d)$/))) return -+m[1];
  if (s === 'B') return -1;
  if (s === 'LG' || s === 'LGF') return -0.5;
  if (s === 'G' || s === 'GF' || s === 'G0' || s === 'GR') return 0;
  if (s === 'UG' || s === 'UGF') return 0.25;
  if (s === 'M' || s === 'MZ' || s === 'M1') return 0.5;
  if (s === 'R' || s === 'RF') return 1000;
  if ((m = s.match(/^(?:L|F|LV)?(\d)$/))) return +m[1];
  return null;
}
// the storey of a plan from its room numbers, when most of them share one level code
export function storeyFromTags(tags: { text: string }[]): { order: number; family: string; share: number } | null {
  if (tags.length < 5) return null;
  const n = new Map<string, number>(); for (const t of tags) { const f = levelFamily(t.text); n.set(f, (n.get(f) || 0) + 1); }
  const [family, k] = [...n].sort((a, b) => b[1] - a[1])[0];
  const order = familyOrder(family);
  return order !== null && k >= 0.6 * tags.length ? { order, family, share: k / tags.length } : null;
}

// Storey levels from a section: level marks are drawn at their height, so value ≈ y − y0 for one offset y0 (a section
// is drawn to scale). Each storey's tag band sits above its floor: the storey level is the highest level value at least
// 0.3 m below the band. Returned only when most marks agree on the offset.
export function sectionStoreys(bands: { y: number; family: string }[], marks: { y: number; value: number }[]): { family: string; elevation: number; estimated?: boolean }[] {
  if (marks.length < 3 || !bands.length) return [];
  const off = marks.map((m) => m.y - m.value).sort((a, b) => a - b), y0 = off[Math.floor(off.length / 2)];
  const fit = marks.filter((m) => Math.abs(m.y - m.value - y0) < 0.3);
  if (fit.length < 0.5 * marks.length || fit.length < 3) return [];
  const values = [...new Set(fit.map((m) => Math.round(m.value * 1000) / 1000))].sort((a, b) => a - b);
  const out: { family: string; elevation: number; estimated?: boolean; y?: number }[] = [];
  for (const b of bands) {
    const below = values.filter((v) => v + y0 <= b.y - 0.3);
    if (below.length && familyOrder(b.family) !== null && !out.some((o) => o.family === b.family)) out.push({ family: b.family, elevation: below[below.length - 1], y: b.y });
  }
  // a storey band with no level mark below it (a basement under ±0.00 drawn without its own mark): its level is the next
  // storey up less the band spacing in the section, stated as an estimate
  const byY = [...bands].sort((a, b) => a.y - b.y);
  for (let i = byY.length - 2; i >= 0; i--) {
    const b = byY[i], up = byY[i + 1], got = out.find((o) => o.family === up.family);
    if (!got || out.some((o) => o.family === b.family) || familyOrder(b.family) === null || got.estimated) continue;
    // the mark of the storey above sat directly under its band; the same spacing applies below
    const markUp = got.elevation + y0, gap = up.y - markUp;
    out.push({ family: b.family, elevation: Math.round((got.elevation - (up.y - b.y)) * 100) / 100, estimated: true, y: b.y }); void gap;
  }
  return out.map(({ y, ...o }) => o);
}
