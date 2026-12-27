// Room categories from room names (deterministic keyword rules). The proposed conditioning is only a starting point:
// the user confirms it per category in step 3 before the model is built.
import type { Conditioning } from './types';

export interface Category { id: string; label: string; words: RegExp; conditioning: Conditioning; shaft?: boolean }

export const CATEGORIES: Category[] = [
  { id: 'lift', label: 'Lift shafts', words: /\b(lift|elevator|elev)\b/i, conditioning: 'excluded', shaft: true },
  { id: 'shaft', label: 'Service shafts and risers', words: /\b(shaft|riser|duct\s*shaft|pipe\s*shaft|chase|ds|ps|es|ms)\b/i, conditioning: 'excluded', shaft: true },
  { id: 'void', label: 'Voids', words: /\b(void|open\s*to\s*below|otb)\b/i, conditioning: 'excluded', shaft: true },
  { id: 'stair', label: 'Staircases', words: /\b(stair|staircase|stairs|stairwell|escape)\b/i, conditioning: 'unconditioned' },
  { id: 'toilet', label: 'Toilets and bathrooms', words: /\b(toilet|wc|w\.c\.|bath|bathroom|washroom|restroom|shower|ablution|lavatory)\b/i, conditioning: 'ventilated' },
  { id: 'electrical', label: 'Electrical rooms', words: /\b(elec|electrical|lv|mv|hv|switch\s*room|substation|transformer|ups|battery|telecom|idf|mdf)\b/i, conditioning: 'cooling' },
  { id: 'server', label: 'Server and IT rooms', words: /\b(server|data\s*(room|centre|center)|it\s*room|comms|ict)\b/i, conditioning: 'cooling' },
  { id: 'mechanical', label: 'Mechanical rooms', words: /\b(mech|mechanical|plant|ahu|pump|boiler|chiller|fan\s*room|hvac)\b/i, conditioning: 'ventilated' },
  { id: 'store', label: 'Stores', words: /\b(store|storage|stor|archive|janitor|cleaner|jc|file)\b/i, conditioning: 'unconditioned' },
  { id: 'parking', label: 'Parking', words: /\b(parking|car\s*park|garage)\b/i, conditioning: 'unconditioned' },
  { id: 'meeting', label: 'Meeting rooms', words: /\b(meeting|conference|board|training|seminar|mtg)\b/i, conditioning: 'ac' },
  { id: 'office', label: 'Offices', words: /\b(office|manager|director|workstation|open\s*plan|work\s*area|admin|ceo|gm|staff)\b/i, conditioning: 'ac' },
  { id: 'pantry', label: 'Pantries and kitchens', words: /\b(pantry|kitchen|kitchenette|tea|coffee|canteen)\b/i, conditioning: 'ac' },
  { id: 'prayer', label: 'Prayer rooms', words: /\b(prayer|musalla|mosque)\b/i, conditioning: 'ac' },
  { id: 'circulation', label: 'Corridors and lobbies', words: /\b(corridor|corr|lobby|hall|passage|foyer|entrance|reception|waiting|circulation)\b/i, conditioning: 'ac' },
  { id: 'residential', label: 'Residential rooms', words: /\b(bed|bedroom|living|dining|majlis|family|maid|guest)\b/i, conditioning: 'ac' },
  { id: 'retail', label: 'Retail', words: /\b(shop|retail|showroom|store\s*front)\b/i, conditioning: 'ac' },
];
export const UNCLASSIFIED: Category = { id: 'other', label: 'Unclassified rooms', words: /$^/, conditioning: 'ac' };

export const categoryById = (id: string) => CATEGORIES.find((c) => c.id === id) || UNCLASSIFIED;
export function classifyName(name: string): Category {
  const n = (name || '').replace(/[_\-./]+/g, ' ');
  for (const c of CATEGORIES) if (c.words.test(n)) return c;
  return UNCLASSIFIED;
}

// "101", "G-01", "1.05", "B12A", "R101": room numbers; everything else in the label is the name
const NUM = /^(?:[A-Z]{0,2}[-.]?)?\d{1,4}(?:[-.]\d{1,3})?[A-Z]?$/i;
export function parseLabel(texts: string[]): { number?: string; name?: string } {
  const parts = texts.flatMap((t) => t.split(/\r?\n|\\P/)).map((t) => t.replace(/\{\\[^;]*;|\}|\\[A-Za-z][^;]*;/g, '').trim()).filter(Boolean);
  const nums: string[] = [], names: string[] = [];
  for (const p of parts) {
    if (/^\d+(\.\d+)?\s*(m2|m²|sqm|sq\.?\s*m)$/i.test(p)) continue;               // area tags are not names
    if (/^[+-]?\d+(\.\d+)?$/.test(p) && p.includes('.') && !NUM.test(p)) continue;
    const m = p.match(/^([A-Z]{0,2}[-.]?\d{1,4}(?:[-.]\d{1,3})?[A-Z]?)\s+(.+)$/i);
    if (NUM.test(p)) nums.push(p);
    else if (m && /\d/.test(m[1]) && !/\d\s*(m2|m²)$/i.test(p)) { nums.push(m[1]); names.push(m[2]); }
    else names.push(p);
  }
  return { number: nums[0], name: names.join(' ').replace(/\s+/g, ' ').trim() || undefined };
}
