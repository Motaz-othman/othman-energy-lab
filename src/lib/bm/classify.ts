// Space classification database and matcher (deterministic, no AI).
// Each category carries preliminary engineering defaults: conditioning, clear height and whether its defaults need
// review. Every enclosed space is air-conditioned by default, except stairs, lifts, shafts, voids, tanks, parking and
// outdoor areas (the engineer's rule). They are starting assumptions the engineer can change per project (category schedule) or per room; they are
// not standards. `design` is reserved for later HVAC parameters (occupancy, lighting, equipment, ventilation, set points).
// Matching works on the architectural name as drawn: words, abbreviations and spelling variants, with room numbers and
// digits attached to words removed ("BR2", "OFFICE-03", "WC 1"). Scores: name word 3, abbreviation 2, weak word 1.
// Weak-only evidence, or two categories with equal scores, return Unclassified and retain the candidates for review (the
// verification agent may resolve them from context); no evidence gives Unclassified (review). The original name is never changed.
import type { Conditioning } from './types.js';
import { typeById, type SpaceType } from './spacetypes.js';

export interface DesignParams { occupancyM2PerPerson?: number; lightingWm2?: number; equipmentWm2?: number; ventilationLsPerson?: number; ventilationLsM2?: number; coolingSetpointC?: number }
export interface Category {
  id: string; label: string;
  words: string[];       // full words or phrases (score 3)
  abbr?: string[];       // abbreviations, matched as whole tokens only (score 2)
  weak?: string[];       // ambiguous words (score 1: flagged for review)
  conditioning: Conditioning;
  clearHeight: number | 'floor';   // 'floor': full floor-to-floor (no suspended ceiling: stairs, shafts, voids, atria)
  review?: string;       // the defaults need an engineer's review (why)
  shaft?: boolean;       // vertical shaft: group matching levels without removing slabs
  exceptional?: string;  // double-height or high spaces: ordinary room assumptions do not apply
  floorToFloor?: number; // floor-to-floor hint when this category dominates a floor without a stated height
  design?: DesignParams;
}

export const CATEGORIES: Category[] = [
  { id: 'lift', label: 'Lift shaft', words: ['lift', 'elevator', 'lift shaft', 'lift well', 'elevator shaft'], abbr: ['elev'], conditioning: 'unconditioned', clearHeight: 'floor', shaft: true },
  { id: 'shaft', label: 'Shaft / riser', words: ['shaft', 'riser', 'duct shaft', 'pipe shaft', 'electrical riser', 'mechanical riser', 'plumbing riser', 'service riser', 'electrical shaft', 'mechanical shaft', 'chase', 'service duct', 'mep shaft', 'dumb waiter', 'dumbwaiter', 'chute', 'chutes', 'plenum', 'plenums', 'mep plenum'], abbr: ['ds', 'ps', 'es', 'sh'], conditioning: 'unconditioned', clearHeight: 'floor', shaft: true },
  { id: 'void', label: 'Void', words: ['void', 'open to below', 'open below'], abbr: ['otb'], conditioning: 'unconditioned', clearHeight: 'floor', review: 'verify vertical opening against sections and upper slabs' },
  { id: 'atrium', label: 'Atrium / double height', words: ['atrium', 'double height', 'double volume', 'galleria'], abbr: ['dbl ht', 'dh'], conditioning: 'ac', clearHeight: 'floor', review: 'multi-storey space: height and floors it spans', exceptional: 'double height' },
  { id: 'stair', label: 'Vertical circulation', words: ['stair', 'stairs', 'staircase', 'stairwell', 'fire stair', 'escape stair', 'landing', 'escalator'], abbr: ['st', 'stc', 'str case'], conditioning: 'unconditioned', clearHeight: 'floor', review: 'stair conditioning' },
  { id: 'toilet', label: 'Toilet', words: ['toilet', 'toilets', 'restroom', 'bath', 'bathroom', 'washroom', 'shower', 'ablution', 'lavatory', 'powder', 'powder room', 'ensuite', 'en suite', 'water closet', 'changing', 'change room', 'changing room', 'locker room', 'lockers', 'bathing', 'body wash'], abbr: ['wc', 'w c', 'tlt', 'tlts', 'wcs', 'gt', 'lt', 'tl', 'toi', 'tol', 'chg', 'chng', 'lkrs', 'lkr'], conditioning: 'ac', clearHeight: 2.7 },
  { id: 'cold', label: 'Refrigerated space', words: ['freezer', 'cold room', 'cold store', 'cold storage', 'refrigerated', 'walk in freezer', 'walk in cooler', 'cooler', 'chiller room', 'walk in cooler', 'body fridge', 'morgue', 'dairy cold', 'meat cold', 'fish cold', 'poultry cold', 'veg cold'], abbr: ['wif'], conditioning: 'ac', clearHeight: 3.0, review: 'refrigeration load and temperature' },
  { id: 'server', label: 'Technical space', words: ['server', 'server room', 'data room', 'data centre', 'data center', 'it room', 'comms', 'communication', 'telecom', 'ups', 'battery room', 'security room', 'bms room', 'telecom room', 'tel room', 'computer', 'bms', 'control room', 'ups room'], abbr: ['it', 'ict', 'mdf', 'idf', 'ser', 'tel', 'ups rm', 'tel'], conditioning: 'ac', clearHeight: 3.0, review: 'equipment load and dedicated cooling' },
  { id: 'electrical', label: 'Electrical room', words: ['electrical', 'electric', 'switchgear', 'switch room', 'substation', 'transformer', 'generator', 'genset', 'meter room', 'panel room', 'lv room', 'mv room', 'electrical closet', 'elec closet', 'electrical room', 'battery', 'main battery'], abbr: ['elec', 'elect', 'lv', 'mv', 'hv', 'db', 'smdb', 'mdb', 'er', 'e cl', 'ecl', 'ele cl', 'ele'], conditioning: 'ac', clearHeight: 3.5, review: 'heat rejection: ventilation or cooling' },
  { id: 'mechanical', label: 'Mechanical room', words: ['lift machine room', 'elevator machine room', 'mechanical', 'plant', 'plant room', 'pump', 'pump room', 'boiler', 'chiller', 'fan room', 'hvac', 'mep', 'compressor', 'vacuum', 'vaccum', 'pump room', 'heat exchange', 'heat exchanger', 'water treatment', 'medical gas', 'manifold', 'irrigation', 'sandtrap'], abbr: ['mech', 'ahu', 'fcu'], conditioning: 'ac', clearHeight: 4.0, review: 'plant ventilation' },
  { id: 'tank', label: 'Tank', words: ['tank', 'tank room', 'water tank', 'fire tank', 'irrigation tank', 'sump'], conditioning: 'unconditioned', clearHeight: 'floor' },
  { id: 'parking', label: 'Parking', words: ['parking', 'car park', 'garage', 'carport', 'basement parking'], abbr: ['prk', 'cp'], conditioning: 'ventilated', clearHeight: 2.7 },
  { id: 'warehouse', label: 'Warehouse', words: ['warehouse', 'loading', 'loading bay', 'depot', 'hangar', 'distribution', 'receiving', 'material management', 'deboxing', 'distribution'], abbr: ['wh', 'whse'], conditioning: 'ac', clearHeight: 'floor', review: 'high space: height and conditioning', exceptional: 'high bay', floorToFloor: 8.0 },
  { id: 'storage', label: 'Storage', words: ['store', 'storage', 'storeroom', 'archive', 'janitor', 'cleaner', 'closet', 'walk in closet', 'linen', 'wardrobe', 'dressing', 'tool crib', 'crib', 'housekeeping', 'housekeeping store', 'supplies', 'supply', 'bulk', 'consumables', 'holding', 'waste', 'garbage', 'trash', 'recycling', 'biohazard', 'disposal', 'lost and found', 'stretcher storage', 'equipment storage'], abbr: ['str', 'sto', 'stor', 'jc', 'wic', 'wir', 'hskp', 'hsk', 'j c', 'jan', 'eqpmt', 'equip', 'sto'], conditioning: 'ac', clearHeight: 3.0, review: 'storage conditioning' },
  { id: 'laundry', label: 'Laundry / utility', words: ['laundry', 'utility', 'mudroom', 'mud room', 'scullery', 'drying', 'dirty utility', 'clean utility', 'soiled', 'soiled utility', 'linen processing', 'sorting', 'folding', 'cart wash', 'bin washing', 'wash processing', 'scope wash', 'sterilizing', 'sterile', 'disinfection', 'decontamination', 'decont', 'mending', 'sewing'], abbr: ['ldry', 'util'], conditioning: 'ac', clearHeight: 2.7 },
  { id: 'meeting', label: 'Meeting room', words: ['meeting', 'conference', 'boardroom', 'board room', 'training', 'seminar', 'huddle', 'seminar room'], abbr: ['mtg', 'conf'], conditioning: 'ac', clearHeight: 3.0 },
  { id: 'office', label: 'Office', words: ['office', 'offices', 'manager', 'director', 'workstation', 'open plan', 'work area', 'admin', 'administration', 'cubicle', 'executive', 'study', 'home office', 'head nurse', 'supervisor', 'manager', 'director', 'clerical', 'workroom', 'work room', 'team work', 'dispatch', 'purchase', 'security', 'cashier', 'radiologist', 'therapist', 'anesth office', 'dr on call', 'doctor on call', 'on call', 'engineering', 'report', 'copy'], abbr: ['off', 'ofc', 'ceo', 'gm', 'adm', 'dr', 'asst', 'assist', 'reg', 'ins'], weak: ['staff'], conditioning: 'ac', clearHeight: 3.0 },
  { id: 'kitchen', label: 'Kitchen / pantry', words: ['kitchen', 'pantry', 'kitchenette', 'tea room', 'coffee', 'canteen kitchen', 'servery', 'service counter', 'dish', 'dishwash', 'dish wash', 'scullery', 'prep', 'preparation', 'cooking', 'bakery', 'pastry', 'pot wash', 'dish wash', 'tray assembly', 'tray return', 'cart staging', 'servery', 'veg wash', 'vegetables wash', 'diet prep', 'chef'], abbr: ['kit', 'ktn', 'pan', 'pty'], weak: ['tea'], conditioning: 'ac', clearHeight: 3.0, review: 'kitchen extract and conditioning' },
  { id: 'dining', label: 'Dining area', words: ['restaurant', 'dining', 'cafe', 'cafeteria', 'canteen', 'food court', 'bar', 'breakfast', 'nook'], abbr: ['din', 'dng', 'rest'], conditioning: 'ac', clearHeight: 3.2 },
  { id: 'retail', label: 'Retail', words: ['retail', 'shop', 'showroom', 'boutique', 'sales', 'store front', 'supermarket', 'kiosk'], abbr: ['ret'], conditioning: 'ac', clearHeight: 3.5 },
  { id: 'classroom', label: 'Educational', words: ['classroom', 'class', 'lecture', 'library', 'laboratory', 'lab', 'tutorial', 'kindergarten', 'nursery school'], abbr: ['cls'], conditioning: 'ac', clearHeight: 3.0 },
  { id: 'healthcare', label: 'Healthcare', words: ['patient', 'patient room', 'ward', 'clinic', 'examination', 'exam', 'consultation', 'treatment', 'icu', 'nurse station', 'recovery', 'scrub', 'procedure', 'procedure room', 'x ray', 'xray', 'ultrasound', 'ultra sound', 'isolation', 'isol', 'labor', 'delivery', 'ldr', 'c section', 'dental', 'endoscopy', 'medication', 'meds', 'nurse', 'nurse base', 'vital signs', 'blood collection', 'specimen', 'collection room', 'pharmacy', 'triage', 'radiology', 'ct scan', 'mri', 'operating', 'operating room', 'surgery', 'day surgery', 'dialysis', 'physiotherapy', 'therapy', 'cardiology', 'dermatology', 'ophthalmology', 'urology', 'pediatric', 'gynecology', 'stress test', 'pathology', 'microbiology', 'lab', 'core lab', 'laboratory', 'grossing', 'resusc', 'resuscitation', 'cast room', 'consult', 'assessment', 'anesth', 'pcr', 'medic', 'medical', 'hold patient', 'dark room', 'feeding', 'formula'], abbr: ['pt', 'cons', 'n s', 'ns', 'icu', 'ccu', 'opd', 'ent', 'e n t'], conditioning: 'ac', clearHeight: 3.0 },
  { id: 'assembly', label: 'Assembly / hall', words: ['auditorium', 'theatre', 'theater', 'cinema', 'ballroom', 'multipurpose', 'multi purpose', 'gym', 'gymnasium', 'sports hall', 'banquet', 'function hall', 'lecture hall'], conditioning: 'ac', clearHeight: 4.5, review: 'high space: height and occupancy', exceptional: 'high space' },
  { id: 'prayer', label: 'Prayer room', words: ['prayer', 'musalla', 'mosque', 'chapel', 'quiet room'], conditioning: 'ac', clearHeight: 3.0 },
  { id: 'lobby', label: 'Lobby', words: ['lift lobby', 'elevator lobby', 'lobby', 'reception', 'foyer', 'entrance', 'entry', 'entrance hall', 'waiting', 'vestibule', 'concierge', 'arrival', 'queue', 'ante room', 'anteroom', 'ante', 'air lock', 'airlock', 'fire lobby', 'gowning'], abbr: ['rec', 'recep', 'lby', 'vest'], conditioning: 'ac', clearHeight: 3.5 },
  { id: 'circulation', label: 'Circulation', words: ['corridor', 'passage', 'passageway', 'hallway', 'circulation', 'gallery', 'link', 'walkway', 'spur', 'alcove', 'stretcher alcove'], abbr: ['corr', 'cor', 'cir', 'circ', 'corri', 'crd'], weak: ['hall'], conditioning: 'ac', clearHeight: 2.7 },
  { id: 'bedroom', label: 'Residential bedroom', words: ['bedroom', 'bed room', 'master bedroom', 'primary bedroom', 'guest room', 'maid', 'maids room', 'nursery', 'dormitory', 'bunk'], abbr: ['br', 'bdr', 'bdrm', 'bed', 'mbr', 'gbr'], weak: ['suite', 'master'], conditioning: 'ac', clearHeight: 2.8 },
  { id: 'living', label: 'Living area', words: ['living', 'lounge', 'family', 'majlis', 'sitting', 'den', 'tv room', 'media room', 'great room', 'family room', 'living room'], abbr: ['liv', 'lvg', 'lng', 'fam'], conditioning: 'ac', clearHeight: 3.0 },
  { id: 'outdoor', label: 'Balcony / terrace', words: ['balcony', 'terrace', 'patio', 'porch', 'veranda', 'verandah', 'deck', 'courtyard', 'loggia', 'yard', 'roof terrace', 'roof garden'], abbr: ['balc', 'terr'], conditioning: 'unconditioned', clearHeight: 'floor', review: 'outdoor space: confirm it is not enclosed' },
];
export const UNCLASSIFIED: Category = { id: 'other', label: 'Unclassified', words: [], conditioning: 'ac', clearHeight: 3.0, review: 'no category from the name' };
export const ALL_CATEGORIES = [...CATEGORIES, UNCLASSIFIED];
export const categoryById = (id: string) => CATEGORIES.find((c) => c.id === id) || UNCLASSIFIED;

// a space type with the conditioning, clear height and review note of its internal category: the rows of the schedules
export type TypeDef = SpaceType & { cat: string; conditioning: Conditioning; clearHeight: number | 'floor'; review?: string };
export const typeDef = (id: string | undefined, category?: string): TypeDef => { const t = typeById(id), c = categoryById(category && t.cats.includes(category) ? category : t.cats[0]); return { ...t, cat: c.id, conditioning: c.conditioning, clearHeight: c.clearHeight, review: c.review }; };

const norm = (s: string) => ' ' + (s || '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ')
  .split(' ').map((t) => t.replace(/^([a-z]+)\d+[a-z]?$/, '$1').replace(/^\d+[a-z]?$/, '')).filter(Boolean).join(' ') + ' ';
const has = (n: string, w: string) => n.includes(' ' + w + ' ') || n.includes(' ' + w + 's ') || (w.length >= 5 && n.includes(' ' + w.replace(/ /g, '') + ' '));

export interface Classified { cat: Category; score: number; alternatives: string[]; review?: string; evidence: string; matched?: string[] }  // matched: every category the name matched, strongest first
export function classifySpace(name: string): Classified {
  const n = norm(name);
  const scored: { c: Category; s: number; ev: string[] }[] = [];
  for (const c of CATEGORIES) {
    let s = 0; const ev: string[] = [];
    for (const w of c.words) if (has(n, w)) { s = Math.max(s, 3 + (w.includes(' ') ? 1 : 0)); ev.push(w); }
    for (const a of c.abbr || []) if (n.includes(' ' + a + ' ')) { s = Math.max(s, 2); ev.push(a.toUpperCase()); }
    for (const w of c.weak || []) if (has(n, w)) { s = Math.max(s, 1); ev.push(w); }
    if (s) scored.push({ c, s, ev });
  }
  scored.sort((a, b) => b.s - a.s);
  if (!scored.length) return { cat: UNCLASSIFIED, score: 0, alternatives: [], review: UNCLASSIFIED.review, evidence: '' };
  const best = scored[0], ties = scored.filter((x) => x.s === best.s && x.c !== best.c);
  const review = ties.length ? `name matches ${[best, ...ties].map((t) => t.c.label.toLowerCase()).join(', ')}` : best.s < 2 ? `weak evidence (“${best.ev[0]}”)` : undefined;
  return { cat: review ? UNCLASSIFIED : best.c, score: best.s, alternatives: (review ? [best, ...ties] : []).map((t) => t.c.id), review, evidence: best.ev.join(', '), matched: scored.map((t) => t.c.id) };
}
export const classifyName = (name: string): Category => classifySpace(name).cat;

// "101", "G-01", "1.05", "B12A", "R101": room numbers; everything else in the label is the name
const NUM0 = /^(?:[A-Z]{0,3}[-.]?)?\d{1,4}(?:[-.]\d{1,3})?[A-Z]?$/i;
// A room number: the usual forms (101, A-101, 1.04, G02A), or a short code of letters and digits with up to three
// separators and no more letters than digits (2D05, 1AC1, 02.1.3, B1-04). Sizes such as 600x600 are not numbers.
// a room number written with its word ("Rum nr. K12", "Room No. 101", "Raum Nr. 2.04", "No. 5", "#12"): the number is
// what follows the word
const NO_WORD = /^(?:(?:rum|room|raum|rm|sala|salle|local|lokale?|ruimte|stanza|zimmer|pi[eè]ce)\.?\s*(?:nr|no|n°|nº|num|#)?\.?|(?:nr|no|n°|nº|#)\.?)\s*(?=\S)/i;
export function roomNoOf(s: string): string | null {
  const t = s.trim(); if (isRoomNo0(t)) return t;
  const m = NO_WORD.exec(t); if (m) { const r = t.slice(m[0].length).trim(); if (r && r !== t && isRoomNo0(r)) return r; }
  return null;
}
export function isRoomNo(s: string): boolean { return roomNoOf(s) != null; }
function isRoomNo0(s: string): boolean {
  const t = s.trim(); if (baseRoomNo(t)) return true;
  // a suffix variant of a room number (2AC1-A, 101-B, L1.02-1): sub-spaces numbered after their room
  const m = /^(.+?)[-.]([A-Z0-9]{1,2})$/i.exec(t); return !!m && t.length <= 11 && baseRoomNo(m[1]);
}
function baseRoomNo(t: string): boolean {
  if (NUM0.test(t)) return true;
  if (t.length < 2 || t.length > 9 || /\d\s*[x×]\s*\d/i.test(t) || !/^[A-Z0-9]+(?:[-.][A-Z0-9]+){0,3}$/i.test(t)) return false;
  const d = (t.match(/\d/g) || []).length, l = (t.match(/[A-Z]/gi) || []).length; return d >= 1 && l <= d;
}
const NUM = { test: isRoomNo };
export function parseLabel(texts: string[]): { number?: string; name?: string } {
  const parts = texts.flatMap((t) => t.split(/\r?\n|\\P/)).map((t) => t.replace(/\{\\[^;]*;|\}|\\[A-Za-z][^;]*;/g, '').trim()).filter(Boolean);
  const nums: string[] = [], names: string[] = [];
  for (const p of parts) {
    if (/^\d+(\.\d+)?\s*(m2|m²|sqm|sq\.?\s*m)$/i.test(p)) continue;               // area tags are not names
    if (/^[+-]?\d+(\.\d+)?$/.test(p) && p.includes('.') && !NUM.test(p)) continue;
    const m0 = p.match(/^(\S{1,9})\s+(.+)$/), m = m0 && isRoomNo(m0[1]) ? m0 : null;
    if (NUM.test(p)) nums.push(roomNoOf(p)!);
    else if (m && /\d/.test(m[1]) && !/\d\s*(m2|m²)$/i.test(p)) { nums.push(m[1]); names.push(m[2]); }
    else names.push(p);
  }
  return { number: nums[0], name: names.join(' ').replace(/\s+/g, ' ').trim() || undefined };
}

// Functional subtypes (brief section 11): a finer reading within a broad category, only where the label supports it.
// A subtype carries its name and the matched words as evidence; it sets no engineering value by itself (design values
// per subtype come from an authorised standard chosen by the engineer, with its edition).
export interface Subtype { id: string; category: string; label: string; words: string[] }
export const SUBTYPES: Subtype[] = [
  { id: 'operating-theatre', category: 'healthcare', label: 'Operating theatre', words: ['operating theatre', 'operating theater', 'operating room', 'theatre', 'theater', 'or suite', 'surgery'] },
  { id: 'consultation', category: 'healthcare', label: 'Consultation / examination', words: ['consultation', 'consulting', 'consult', 'exam room', 'examination', 'treatment room'] },
  { id: 'sterile-processing', category: 'healthcare', label: 'Sterile processing', words: ['sterile processing', 'sterile services', 'cssd', 'decontamination', 'decon', 'sterilisation', 'sterilization'] },
  { id: 'patient-room', category: 'healthcare', label: 'Patient room / ward', words: ['patient room', 'ward', 'bedroom patient', 'inpatient', 'isolation room'] },
  { id: 'intensive-care', category: 'healthcare', label: 'Intensive care', words: ['icu', 'intensive care', 'critical care', 'hdu'] },
  { id: 'imaging', category: 'healthcare', label: 'Imaging', words: ['x ray', 'xray', 'mri', 'ct scan', 'ct room', 'imaging', 'radiology', 'ultrasound'] },
  { id: 'open-plan-office', category: 'office', label: 'Open-plan office', words: ['open plan', 'open office', 'workspace', 'work area'] },
  { id: 'cellular-office', category: 'office', label: 'Cellular office', words: ['private office', 'cellular office', 'manager', 'director'] },
  { id: 'commercial-kitchen', category: 'kitchen', label: 'Commercial kitchen', words: ['commercial kitchen', 'main kitchen', 'production kitchen', 'cook', 'scullery', 'servery'] },
  { id: 'pantry', category: 'kitchen', label: 'Pantry / tea point', words: ['pantry', 'tea point', 'kitchenette', 'tea room', 'brew'] },
];
export function subtypeOf(name: string, category: string): { id: string; label: string; evidence: string } | undefined {
  const n = norm(name);
  for (const s of SUBTYPES) if (s.category === category) { const w = s.words.find((x) => has(n, x)); if (w) return { id: s.id, label: s.label, evidence: w }; }
  return undefined;
}
// a label naming several uses ("Office / Store", "WC & Shower"): its parts read as different categories. One room with a
// long name, or two rooms drawn as one: the label alone cannot tell, so it is checked as a possible merged space.
export function multiFunction(name: string): string[] | null {
  const parts = name.split(/\s*(?:\/|&|\+|\band\b|,)\s*/i).map((x) => x.trim()).filter((x) => x.length >= 2);
  if (parts.length < 2) return null;
  const cats = parts.map((x) => classifySpace(x).cat.id).filter((id) => id !== UNCLASSIFIED.id);
  return new Set(cats).size >= 2 ? [...new Set(cats)] : null;
}
