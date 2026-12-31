// Label detection (a stage of interpretation): which texts are room names, room numbers (tags) and size tags, judged with
// the drawing's conventions (its label layers). Moved out of detectRooms unchanged in behaviour; it no longer depends on
// the walls, so it runs before them and its result is part of the evidence model.
import type { P2, RoomLabel } from '../types';
import * as G from '../geom';
import { isRoomNo } from '../classify';
import { type Prims, type PText, SIZE_RX, AREA_RX } from './prims';
import type { Conventions, LabelText } from '../interpret/types';

// a text as label assembly needs it (a drawing text, or a judged label text kept in the evidence model)
export interface TextLike { at: P2; text: string; h: number; ref: string }
// one label written as separate text lines (each line its own entity, stacked one text line apart and aligned) is one
// label: its lines are joined top to bottom when the block carries exactly one room number (a room tag); unnumbered
// labels close together in an open space (zones, equipment) stay separate
function stackLines(ts: TextLike[], NUMLINE: { test: (s: string) => boolean }): TextLike[] {
  if (ts.length < 2) return ts;
  const s = [...ts].sort((a, b) => b.at[1] - a.at[1]), out: TextLike[][] = [];
  const hOf = (t: TextLike) => (t.h > 0 ? t.h : 0.25), tagLine = (t: TextLike) => !/[a-z:=·]/.test(t.text) && t.text.trim().split(/\r?\n/).every((l) => l.trim().split(/\s+/).length <= 4), numbered = (g: TextLike[]) => g.filter((t) => NUMLINE.test(t.text.trim().split(/\r?\n/)[0].trim())).length;
  for (const t of s) {
    const g = out.find((g) => { const u = g[g.length - 1], h = Math.max(hOf(u), hOf(t)), dy = u.at[1] - t.at[1];
      return tagLine(u) && tagLine(t) && dy >= 0 && dy <= 2.2 * h && Math.abs(u.at[0] - t.at[0]) <= 4 * h && numbered([...g, t]) <= 1; });
    if (g) g.push(t); else out.push([t]);
  }
  // the room number line first (as in a single-entity tag), then the name lines in reading order
  const join = (g: TextLike[]) => { const l = g.flatMap((t) => t.text.trim().split(/\r?\n/).map((x) => x.trim())); return [...l.filter((x) => NUMLINE.test(x)), ...l.filter((x) => !NUMLINE.test(x))].join('\n'); };
  // a block without any room number is not a tag: its lines stay separate labels
  return out.flatMap((g) => (g.length === 1 ? [g[0]] : !numbered(g) ? g : [{ ...g[0], text: join(g), ref: g.map((t) => t.ref).join(',') }]));
}
// distance from a point to a text block of several lines (lines run down from the insertion point, about 1.5 heights apart)
export function blockDist(t: TextLike, p: P2) { const k = t.text.trim().split(/\r?\n/).length, h = t.h > 0 ? t.h : 0.25, y0 = t.at[1] - (k - 1) * 1.5 * h;
  return Math.hypot(t.at[0] - p[0], p[1] > t.at[1] ? p[1] - t.at[1] : p[1] < y0 ? y0 - p[1] : 0); }
// a room number written as its own text next to the name (GF038 under ATRIUM LOBBY) is one label with it
export function pairTags(named: TextLike[], tagsIn: RoomLabel[]): RoomLabel[] {
  const NUMLINE = { test: isRoomNo };
  const names = named.filter((t) => !NUMLINE.test(t.text.trim())).map((t) => ({ ...t, text: t.text.trim() }));
  const nums = tagsIn.filter((t) => !names.some((n) => n.text.split(/\r?\n/)[0].trim() === t.text));
  const taken = new Set<number>(), lone: RoomLabel[] = [];
  for (const n of nums) {
    let bi = -1, bd = 1.5;
    names.forEach((t, i) => { const dd = blockDist(t, n.at); if (!taken.has(i) && dd < bd && !NUMLINE.test(t.text.split('\n')[0])) { bd = dd; bi = i; } });
    if (bi >= 0) { taken.add(bi); names[bi] = { ...names[bi], text: n.text.trim() + '\n' + names[bi].text, ref: n.ref + ',' + names[bi].ref }; }
    else lone.push({ text: n.text.trim(), at: n.at, ref: n.ref, kind: 'name' });
  }
  // numbers first, then the lines of one tag: a tag's number is often its own text, joined to the nearest line above
  return [...stackLines(names, NUMLINE).map((t) => ({ text: t.text, at: t.at, ref: t.ref, kind: 'name' as const })), ...lone];
}

export interface LabelReader {
  labelText: PText[];
  nameLayerExists: boolean;
  isSize: (s: string) => boolean;
  nameLike: (t: PText) => boolean;
  isName: (t: PText) => boolean;
  fallbackName: (t: PText) => boolean;
  roomTags: () => RoomLabel[];
  blockDist: (t: PText, p: P2) => number;
  pairTags: (named: TextLike[], tagsIn: RoomLabel[]) => RoomLabel[];
  judged: (texts: PText[]) => LabelText[];
}

export function readLabels(P: Prims, conv: Conventions): LabelReader {
  const roleOf = new Map(conv.layers.map((l) => [l.name, l.role] as const));
  const role = (l: string) => roleOf.get(l) || 'other';
  const labelLayers = new Set(conv.labelLayers);
  const nameLayerExists = labelLayers.size > 0;
  const onNameLayer = (layer: string) => labelLayers.has(layer);
  // a layer identified as carrying room labels (by name or by the AI reading) is read whatever its name or drawn role
  const labelText = P.texts.filter((t) => t.text && (onNameLayer(t.layer) || (!/dim/i.test(t.layer) && role(t.layer) !== 'furniture')));
  const isSize = (s: string) => SIZE_RX.test(s) && !/[a-z]{3,}/i.test(s.replace(SIZE_RX, '')) || AREA_RX.test(s) && s.replace(AREA_RX, '').trim().length < 3;
  // a name: letters, not a size or level mark; a leading room-number line (tag) does not count towards its length
  const nameLike = (t: PText) => {
    const s = t.text.trim().replace(/^[A-Z]{0,3}[-.]?\d{1,4}[A-Z]?\s*\n/i, '');
    if ((s.match(/[A-Za-z؀-ۿ]/g) || []).length < 2 || isSize(s) || s.length > 60 || s.split(/\s+/).length > 8) return false;
    return !/\b(FFL|SSL|TOS|TOW|FL)\b/i.test(s) && !/\d\s*%|\b(SLOPES?|FALLS?|GRADIENT)\b/i.test(s) && !/^[+±-]?\s?\d/.test(s) && !/^(TRENCH|PIT|RAMP|SLOPE|OPENING ABOVE|MATCH ?LINE|ROUTE)\b/i.test(s);
  };
  const isName = (t: PText) => nameLike(t) && (nameLayerExists ? onNameLayer(t.layer) : true);
  // a room with no label on the name layers may still carry a plain name text (shafts, plant, rooms without a tag)
  const fallbackName = (t: PText) => { const b = t.layer.replace(/^.*\$0\$/, ''); return nameLike(t) && !/axis|grid|dim|level|lvl/i.test(b) && (role(t.layer) !== 'annotation' || /text|txt|note/i.test(b)); };

  // room-number tags: a text on the name layers that is a room number, or a label whose first line is one; the same number
  // written twice close together (tag and plain text) counts once
  let tagCache: RoomLabel[] | null = null;
  function roomTags(): RoomLabel[] {
    if (tagCache) return tagCache;
    const NUMLINE = { test: isRoomNo };
    const out: RoomLabel[] = [];
    const seen = new Map<string, P2[]>();
    for (const t of P.texts) {
      if (!t.text || (nameLayerExists ? !onNameLayer(t.layer) : role(t.layer) === 'annotation' && !/text|txt|note/i.test(t.layer)) || (!onNameLayer(t.layer) && /dim|axis|grid|level/i.test(t.layer))) continue;
      const first = t.text.split(/\r?\n|\\P/)[0].trim();
      if (!NUMLINE.test(first) || /^\d{1,2}$/.test(first)) continue;
      const same = seen.get(first);
      if (same?.some((a) => G.dist(a, t.at) < 1.5)) continue;
      if (same) same.push(t.at); else seen.set(first, [t.at]);
      out.push({ text: first, at: t.at, ref: t.ref, kind: 'name' });
    }
    if (nameLayerExists) return (tagCache = out);
    // no room-name layer: numbers on general text layers count only as a numbering scheme (three or more of the same form,
    // e.g. 101, 102, 103), not one-off sheet numbers, levels or dates
    const shape = (t: string) => t.toUpperCase().replace(/\d/g, '9');
    const n = new Map<string, number>(); for (const t of out) n.set(shape(t.text), (n.get(shape(t.text)) || 0) + 1);
    return (tagCache = out.filter((t) => (n.get(shape(t.text)) || 0) >= 3));
  }
  // every label text judged once (the floor can then be solved again without its primitives)
  // (names only among the label texts: not on dimension or furniture layers; size tags on any non-furniture layer)
  const judged = (texts: PText[]): LabelText[] => texts.filter((t) => t.text && (onNameLayer(t.layer) || role(t.layer) !== 'furniture')).map((t) => { const lab = onNameLayer(t.layer) || !/dim/i.test(t.layer);
    return { ref: t.ref, text: t.text, at: t.at, h: t.h, layer: t.layer, name: lab && isName(t), fallback: lab && fallbackName(t), size: isSize(t.text) }; }).filter((x) => x.name || x.fallback || x.size);
  return { labelText, nameLayerExists, isSize, nameLike, isName, fallbackName, roomTags, blockDist, pairTags, judged };
}
