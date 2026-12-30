// Domain knowledge (RAG layer 3): general architectural and thermal-zoning facts per room category. Nothing here names a
// project, a drawing or a room: the ranges are typical of building types in general (net internal areas, m²), used by the
// consistency checks to raise doubt, never to change a result on their own. The same cards are given to the verification
// agent as the stable part of its system prompt, which is what makes the prompt cache effective across batches.
import { ALL_CATEGORIES } from '../../classify.js';

export interface Card {
  id: string;
  typ: [number, number];        // typical net area
  hard: [number, number];       // outside this range the category is doubtful for a single room
  access: 'door' | 'any' | 'none';   // door: an occupied room is reached through a door or an open passage
  narrow?: boolean;             // long and narrow is normal (corridor, gallery, shaft)
  note: string;
}

const C = (id: string, typ: [number, number], hard: [number, number], access: Card['access'], note: string, narrow = false): Card => ({ id, typ, hard, access, note, narrow });

export const CARDS: Card[] = [
  C('lift', [2, 12], [1, 45], 'none', 'lift well, one or more cars; repeats on every floor it serves; reached from a lobby, no door in its plan outline'),
  C('shaft', [0.1, 8], [0.02, 30], 'none', 'riser or duct; repeats floor to floor; may have an access door or panel; not occupied', true),
  C('void', [1, 2000], [0.5, 1e5], 'none', 'open to the floor below; no floor of its own on this level'),
  C('atrium', [30, 3000], [10, 1e5], 'any', 'multi-storey open space; one zone over several levels'),
  C('stair', [6, 40], [2.5, 150], 'door', 'stair or escalator enclosure; repeats on every floor it serves'),
  C('toilet', [1.5, 40], [0.8, 90], 'door', 'WC, shower, changing; group toilets reach about 60 m²'),
  C('cold', [2, 60], [1, 2000], 'door', 'refrigerated store or cold room'),
  C('server', [3, 80], [1, 5000], 'door', 'IT, comms, UPS or battery room'),
  C('electrical', [3, 60], [1, 600], 'door', 'switch, transformer, generator or meter room; a small cupboard is also possible'),
  C('mechanical', [3, 200], [1, 5000], 'door', 'plant, pump, AHU, boiler or lift machine room'),
  C('parking', [100, 20000], [12, 1e5], 'any', 'car park; garages from about 15 m²'),
  C('warehouse', [30, 20000], [8, 1e5], 'any', 'loading, receiving, bulk store'),
  C('storage', [1, 40], [0.3, 400], 'door', 'store, cleaner, linen, closet; a supply room named by what it holds or dispatches (clean or sterile material, supplies, records, equipment holding) is a store'),
  C('laundry', [2, 60], [1, 600], 'door', 'laundry, utility, soiled or clean utility, soiled holding, sluice'),
  C('meeting', [8, 80], [4, 400], 'door', 'meeting, conference, training'),
  C('office', [6, 300], [3, 5000], 'door', 'cellular office from about 6 m²; open plan much larger'),
  C('kitchen', [3, 80], [1.5, 1000], 'door', 'pantry, kitchenette, commercial kitchen'),
  C('dining', [15, 500], [6, 5000], 'any', 'restaurant, cafe, canteen'),
  C('retail', [10, 3000], [3, 1e5], 'any', 'shop, showroom, kiosk'),
  C('classroom', [20, 150], [8, 1000], 'door', 'classroom, lecture, library, laboratory'),
  C('healthcare', [6, 60], [3, 600], 'door', 'patient, consultation, treatment, procedure rooms'),
  C('assembly', [50, 3000], [20, 1e5], 'any', 'hall, auditorium, gym, multipurpose'),
  C('prayer', [6, 200], [3, 2000], 'door', 'prayer or quiet room'),
  C('lobby', [5, 300], [1.5, 5000], 'any', 'lobby, reception, waiting, vestibule; a vestibule is a small enclosed space between two doors'),
  C('circulation', [3, 500], [0.8, 1e4], 'any', 'corridor or passage: long and narrow, links many rooms', true),
  C('bedroom', [7, 30], [4, 90], 'door', 'bedroom or guest room'),
  C('living', [10, 80], [5, 400], 'any', 'living, lounge, majlis'),
  C('outdoor', [2, 500], [0.5, 1e5], 'any', 'balcony, terrace, courtyard: outside the thermal envelope'),
];
export const cardOf = (id: string) => CARDS.find((c) => c.id === id);

// Thermal zoning principles for ambiguous architectural boundaries (general HVAC modelling practice).
export const ZONING_RULES = [
  'An enclosed space (walls all round, reached through a door) stays a separate zone, however small: a store, a vestibule, a riser.',
  'An open alcove, recess or bay with no door of its own, open to one room over a wide opening, belongs to that room.',
  'A thermally insignificant detail (a sliver, a column recess, a nib, under about 1 m² or under 0.6 m wide) belongs to the room it opens onto.',
  'A corridor is split only where a door or a wall closes it; an open widening of a corridor is part of the corridor.',
  'A space open to several rooms over wide openings, with no door, is usually circulation or a lobby, not part of one room.',
  'Shafts, lifts and stairs repeat floor to floor in the same plan position; one present on a single floor only is doubtful.',
];

export function knowledgeText(): string {
  const label = new Map(ALL_CATEGORIES.map((c) => [c.id, c.label]));
  return [
    'Category reference (code: label; typical net area m²; access; note):',
    ...CARDS.map((c) => `${c.id}: ${label.get(c.id) || c.id}; ${c.typ[0]}-${c.typ[1]} m²; ${c.access === 'door' ? 'door' : c.access === 'none' ? 'no door expected' : 'open or door'}; ${c.note}`),
    'other: Unclassified; use when the name and facts cannot tell.',
    'Thermal zoning rules:',
    ...ZONING_RULES.map((r, i) => `${i + 1}. ${r}`),
  ].join('\n');
}
