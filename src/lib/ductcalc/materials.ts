// Duct materials and their absolute roughness ε (ASHRAE Fundamentals, Duct Design chapter).
// One list, so the values can be tuned against reference cases.

export interface Material { id: string; name: string; epsMm: number }

export const MATERIALS: Material[] = [
  { id: 'smooth', name: 'Smooth (PVC, aluminium, stainless steel)', epsMm: 0.03 },
  { id: 'galv', name: 'Galvanized steel (GI)', epsMm: 0.09 },
  { id: 'avg', name: 'Galvanized steel (GI), 0.76 m (2.5 ft) joints', epsMm: 0.15 },
  { id: 'galvRough', name: 'Rough galvanized steel (GI)', epsMm: 0.21 },
  { id: 'liner', name: 'Fibrous glass duct liner / duct board', epsMm: 0.9 },
  { id: 'concrete', name: 'Rough concrete', epsMm: 3.0 },
  { id: 'flex', name: 'Flexible duct, fully extended', epsMm: 3.0 },
];

export const CUSTOM_ID = 'custom';

/** Absolute roughness in metres for a material id, or the custom value (mm) when id is "custom". */
export function roughnessM(id: string, customMm?: number): number {
  if (id === CUSTOM_ID) {
    if (customMm == null || !(customMm >= 0)) throw new Error('Enter a roughness of zero or more.');
    return customMm / 1000;
  }
  const m = MATERIALS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown duct material: ${id}`);
  return m.epsMm / 1000;
}
