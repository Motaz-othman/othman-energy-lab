// Lock rule for the four main fields: exactly two locked; locking a third unlocks the oldest.
import type { Var } from './solver';

/** Locks after the user locks k (oldest first). Locking a field that is already locked changes nothing. */
export function lock(locks: Var[], k: Var): [Var, Var] {
  if (locks.includes(k)) return locks.slice(-2) as [Var, Var];
  const next = [...locks, k];
  return next.slice(-2) as [Var, Var];
}
