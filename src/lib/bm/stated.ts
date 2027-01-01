// Values the engineer states in the chat before the model is generated, read by rules (the same in both modes):
// floor-to-floor height, ceiling height, window height, sill height and north. A later message overrides an earlier one.
// They are applied when the model is generated and shown in the upload inventory as available.
import type { Inventory, InvPoint } from './inventory';

export interface Stated { floorToFloor?: number; ceilingHeight?: number; windowHeight?: number; windowSill?: number; north?: number }

const NUM = String.raw`(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b`;
const metres = (v: string, u: string) => { const x = parseFloat(v.replace(',', '.')); return u === 'mm' ? x / 1000 : u === 'cm' ? x / 100 : x; };
const RULES: [keyof Stated, RegExp, number, number][] = [
  ['floorToFloor', new RegExp(String.raw`(?:floor[- ]to[- ]floor|floor height|storey height|story height|level height)[^0-9\n]{0,20}` + NUM, 'i'), 2, 12],
  ['ceilingHeight', new RegExp(String.raw`(?:ceiling height|ceiling|clear height)[^0-9\n]{0,20}` + NUM, 'i'), 2, 10],
  ['windowHeight', new RegExp(String.raw`(?:window height|windows? (?:are |is )?\w*\s?high|glazing height)[^0-9\n]{0,20}` + NUM, 'i'), 0.3, 5],
  ['windowSill', new RegExp(String.raw`(?:sill height|sill|cill)[^0-9\n]{0,20}` + NUM, 'i'), 0, 3],
];

export function parseStated(texts: string[]): Stated {
  const out: Stated = {};
  for (const t of texts) {
    for (const [k, re, lo, hi] of RULES) { const m = t.match(re); if (m) { const v = metres(m[1], m[2].toLowerCase()); if (v >= lo && v <= hi) out[k] = +v.toFixed(3); } }
    const n = t.match(/north[^0-9\n-]{0,20}(-?\d+(?:\.\d+)?)\s*(?:°|deg|degrees?)/i);
    if (n) { const v = ((parseFloat(n[1]) % 360) + 360) % 360; out.north = +v.toFixed(1); }
  }
  return out;
}

export const statedList = (s: Stated) => [
  s.floorToFloor !== undefined && `floor-to-floor ${s.floorToFloor} m`, s.ceilingHeight !== undefined && `ceiling ${s.ceilingHeight} m`,
  s.windowHeight !== undefined && `window height ${s.windowHeight} m`, s.windowSill !== undefined && `sill ${s.windowSill} m`, s.north !== undefined && `north ${s.north}°`,
].filter(Boolean) as string[];

// the inventory with the stated values: the "missing" lines they settle become available ("from your message")
export function applyStated(inv: Inventory, s: Stated): Inventory {
  const out: Inventory = { ...inv, layout: [...inv.layout], sections: [...inv.sections], elevations: [...inv.elevations] };
  const mine = (t: string): InvPoint => ({ status: 'available', text: t + ' (from your message).' });
  if (s.floorToFloor !== undefined || s.ceilingHeight !== undefined) {
    const t = [s.floorToFloor !== undefined && `Floor-to-floor ${s.floorToFloor} m`, s.ceilingHeight !== undefined && `ceiling ${s.ceilingHeight} m`].filter(Boolean).join(', ');
    out.sections = out.sections.filter((p) => !(p.status === 'missing' && /^No section/.test(p.text)));
    out.sections.push(mine(t));
  }
  if (s.windowHeight !== undefined || s.windowSill !== undefined) {
    const t = [s.windowHeight !== undefined && `Window height ${s.windowHeight} m`, s.windowSill !== undefined && `sill ${s.windowSill} m`].filter(Boolean).join(', ');
    const widths = out.elevations.some((p) => /^Window widths from the plans/.test(p.text));
    out.elevations = out.elevations.filter((p) => !(p.status !== 'available' && /^(No elevation|Window widths from the plans)/.test(p.text)));
    if (widths) { out.elevations.push(mine(`Window widths from the plans; ${t.charAt(0).toLowerCase() + t.slice(1)}`)); return finishNorth(out, s); }
    out.elevations.push(mine(t));
  }
  return finishNorth(out, s);
}
function finishNorth(out: Inventory, s: Stated): Inventory {
  if (s.north !== undefined) { out.layout = out.layout.filter((p) => !/^No north point/.test(p.text)); out.layout.push({ status: 'available', text: `North ${s.north}° (from your message).` }); }
  return out;
}
