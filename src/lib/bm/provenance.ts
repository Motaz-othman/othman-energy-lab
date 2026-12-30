// Engineering-value provenance. Every resolved room value (name, category, conditioning, heights) has an origin. A
// proposed value replaces the current one only when its origin ranks higher, or equal for a repeated inference of the
// same kind; a lower-ranked proposal that disagrees is kept as a reported conflict, never applied. Engineer decisions
// rank first, then drawing data, then AI inferences, then rules and defaults, then unresolved provisional values.
// Called when AI proposals are generated and again when they are applied (the answers may have changed in between).
import type { Status } from './types';

export const ORIGIN_RANK: Record<Status, number> = { confirmed: 5, extracted: 4, 'ai-inferred': 3, calculated: 2, assumed: 2, unresolved: 1, missing: 0, conflict: 0 };
export const isProtected = (o: Status) => o === 'confirmed' || o === 'extracted';

export interface Resolution<T> { value: T; origin: Status; accepted: boolean; conflict?: string }
export function resolveEngineeringValue<T>(currentValue: T, currentOrigin: Status, proposedValue: T | undefined, proposedOrigin: Status, evidence = ''): Resolution<T> {
  if (proposedValue === undefined || proposedValue === null as unknown) return { value: currentValue, origin: currentOrigin, accepted: false };
  const same = JSON.stringify(proposedValue) === JSON.stringify(currentValue);
  const rc = ORIGIN_RANK[currentOrigin] ?? 0, rp = ORIGIN_RANK[proposedOrigin] ?? 0;
  if (rp > rc || (rp === rc && currentOrigin === proposedOrigin && proposedOrigin === 'ai-inferred')) return { value: proposedValue, origin: proposedOrigin, accepted: true };
  if (same) return { value: currentValue, origin: currentOrigin, accepted: false };
  return { value: currentValue, origin: currentOrigin, accepted: false, conflict: `${proposedOrigin} value ${String(proposedValue)} disagrees with the ${currentOrigin} value ${String(currentValue)}${evidence ? ` (${evidence})` : ''}` };
}
