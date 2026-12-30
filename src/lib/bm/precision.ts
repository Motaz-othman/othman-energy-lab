// One precision policy for openings and their host walls (brief section 17).
//
//   snap      1 µm   drift between an opening and its host (from clipping, projection, unit conversion) at or below this
//                    is not an error: the opening is snapped into the host in the wall's local coordinates, silently
//   readback  0.1 µm tolerance of the gbXML read-back containment check (after snapping, an opening on its host's edge
//                    serialises to the same coordinates as the edge, so a strict read-back still holds)
//   output    1 nm   resolution of written coordinates (xsd:decimal, 9 places)
// Overhang beyond the snap tolerance is a genuine discrepancy: the opening is clipped to its host and reported.
export const PRECISION = { snap: 1e-6, readback: 1e-7, output: 1e-9 } as const;

export interface HostInterval { t0: number; t1: number; z0: number; z1: number }
export interface Fitted { t0: number; width: number; z0: number; height: number; clipped: boolean; overhang: number }

// fit an opening (local position t0 along the wall, width, bottom z0, height) to its host interval
export function fitToHost(t0: number, width: number, z0: number, height: number, h: HostInterval): Fitted {
  const a0 = Math.max(t0, h.t0), a1 = Math.min(t0 + width, h.t1), b0 = Math.max(z0, h.z0), b1 = Math.min(z0 + height, h.z1);
  const overhang = Math.max(a0 - t0, t0 + width - a1, b0 - z0, z0 + height - b1, 0);
  return { t0: a0, width: a1 - a0, z0: b0, height: b1 - b0, clipped: overhang > PRECISION.snap, overhang };
}
