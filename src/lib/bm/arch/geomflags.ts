// Switches for the geometry-accuracy corrections of the bm-v2-geometry stage. Every correction is on by default and
// can be turned off one by one (globalThis.__BM_GEOM_OFF__ = 'leafOwn,flushEnd'; or 'all') to compare the engine with
// and without it on identical inputs. The frozen behaviour is tag bm-v2-geom-freeze-2026-12-31.
//  leafOwn    folding-door leaves: door lines lying inside another wall gap belong to that gap's door, not to this one
//  flushEnd   a wall end whose face lies along a continuing face of another wall is a T-junction, not an opening jamb
//  facade     a wall end stopping short of a glazing band (curtain wall, glazed screen) is continued to it as a
//             candidate boundary, so the strip between the walls and the glazing does not join the rooms along a façade
//  reveal    a gap without a symbol in an external wall, in line with a window or door further out in the same wall, is
//             the mouth of that opening's reveal: evidence against a boundary there, so the room runs up to the window
//  altPair    the wall-end pairings lost to a shorter gap are kept as competing closures for the topology solver
//  boundaryCheck  geometry check: a room whose area disagrees with its stated area, or a named sliver, is an
//             'incorrect-boundary' issue; the solver's own competing decisions next to it are its candidate corrections
//  cutSwap    topology solver: an inferred (virtual) cut is exchanged for a cheaper one dividing the same region, so the
//             division does not depend on the order of the separators (local search alone stops at the first cut found)
//  furnWalls  no wall layer at all: a furniture-named layer with a strong wall pattern is read as walls in a bounded
//             second reading, kept only if it encloses the room labels in rooms of their own
//  fixtureLayer  with no named walls, a further layer paired less than walls (< 85 %) is walls only if its main thickness
//             is a thickness of the first wall layer found (cabinets and counters pair at depths that are no wall thickness)
//  divisionCheck  warning on a room whose inferred division could equally lie elsewhere (small swap margin)
//  earlySection  a section sheet is recognised from its room labels before the boundary search and read for its level
//             marks only (the search is slow on section hatching and finds no floor plan there)
//  pdfFaces   vector PDF: a second reading of the rooms as the areas enclosed by the drawn wall faces, the line classes
//             (weight and colour) chosen by how well they enclose the room names; kept only when clearly better
//  virtualThin  a virtual boundary added by the engineer or an approved AI correction takes no floor area (2 mm band)
//  fillFloor  every enclosed part of the floor belongs to a room: closures and loose lines that separate nothing are given
//             back to the floor, small unnamed enclosures are kept as spaces, a column face and a wall face beside it are no wall
//  spaceRules  a shower belongs to its bathroom, an outdoor area is no room (arch/spacerules.ts)
//  fillWhite  a column, boxed corner or small unnamed box at a wall belongs to its room (arch/fillspace.ts)
export type GeomFlag = 'fillWhite' | 'spaceRules' | 'fillFloor' | 'leafOwn' | 'flushEnd' | 'facade' | 'reveal' | 'altPair' | 'boundaryCheck' | 'cutSwap' | 'furnWalls' | 'fixtureLayer' | 'divisionCheck' | 'virtualThin' | 'earlySection' | 'pdfFaces';
export function geomOn(f: GeomFlag): boolean {
  const off = (globalThis as { __BM_GEOM_OFF__?: string }).__BM_GEOM_OFF__ ?? (typeof process !== 'undefined' ? process.env?.BM_GEOM_OFF : undefined);
  if (!off) return true;
  const set = off.split(',').map((s) => s.trim());
  return !(set.includes('all') || set.includes(f));
}
