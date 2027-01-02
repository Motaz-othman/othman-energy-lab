// Unified building model: Project → Building → Floor → Space → Surface → Opening (+ adjacent space).
// Independent of the uploaded format (DXF, IFC, gbXML). All lengths in metres, areas m², volumes m³.
// Plan coordinates: x east (plan), y north (plan); true azimuth = plan azimuth − north.deg (north.deg = angle of true
// north measured clockwise from plan +Y). Azimuth 0 = N, 90 = E, 180 = S, 270 = W. Tilt 90 = vertical, 0 = facing up, 180 = facing down.

export type P2 = [number, number];
export type P3 = [number, number, number];

// Status of every input and quantity: where it comes from. Missing values are never shown or exported as numbers.
//   extracted  read from the drawings or model file      calculated  derived by code from extracted/confirmed inputs
//   assumed    a stated default or an inference           missing     not known: quantities that depend on it are missing
//   confirmed  stated by the engineer                    conflict    inputs contradict each other (value kept, flagged)
//   ai-inferred  suggested by the AI verifier (kept apart from the engineer's answers; confirmed only when accepted)
//   unresolved   the evidence does not decide it; a provisional value is used and reported as such
export type Status = 'extracted' | 'calculated' | 'assumed' | 'missing' | 'confirmed' | 'conflict' | 'ai-inferred' | 'unresolved';
export const STATUS_LABEL: Record<Status, string> = { extracted: 'Extracted', calculated: 'Calculated', assumed: 'Assumed', missing: 'Missing', confirmed: 'Confirmed', conflict: 'Conflict', 'ai-inferred': 'AI inferred', unresolved: 'Unresolved' };
// a derived quantity: missing if any input is missing, conflict if any input conflicts, assumed if any input is assumed
// (an AI inference or an unresolved provisional value is not confirmed: what depends on it counts as assumed)
export const derive = (...s: Status[]): Status => (s.includes('missing') ? 'missing' : s.includes('conflict') ? 'conflict' : s.some((x) => x === 'assumed' || x === 'ai-inferred' || x === 'unresolved') ? 'assumed' : 'calculated');
// fallback heights where nothing better is known (preliminary assumptions, configurable per project)
export const FALLBACK = { floorToFloor: 3.6, ceilingHeight: 3.0 };
// placeholder floor-to-floor height used internally, only so that plan geometry (walls, adjacency, boundaries) can be built
// while the height is missing; every quantity that depends on it is reported as missing, and it is never exported
export const PROVISIONAL_FTF = 3.0;

export interface SourceRef { file: string; entity: string; layer?: string; note?: string }

export type Conditioning = 'ac' | 'heating' | 'cooling' | 'special' | 'ventilated' | 'unconditioned' | 'excluded';
export const CONDITIONING_LABEL: Record<Conditioning, string> = {
  ac: 'Air-conditioned', heating: 'Heating only', cooling: 'Dedicated cooling', special: 'Special conditioning', ventilated: 'Ventilation only', unconditioned: 'Unconditioned', excluded: 'Excluded',
};
export const CONDITIONING_SHORT: Record<Conditioning, string> = { ac: 'AC', heating: 'HT', cooling: 'DC', special: 'SP', ventilated: 'V', unconditioned: 'UC', excluded: 'EX' };
export const isConditioned = (c: Conditioning) => c === 'ac' || c === 'heating' || c === 'cooling' || c === 'special';

// Ceiling/top of an analytical space: flat at z, or one plane z = a + b·x + c·y (mono-pitch sloped roof).
export type Top = { kind: 'flat'; z: number } | { kind: 'plane'; a: number; b: number; c: number };

// Thermal boundary of one room-side surface.
export type Boundary =
  | 'exterior'        // outdoor air
  | 'ground'          // ground contact
  | 'interior'        // another modelled space (see adjacentSpaceId)
  | 'unconditioned-external' // a non-modelled unconditioned zone stated by the user (e.g. parking below not drawn)
  | 'adiabatic'       // same conditions beyond, stated by the user
  | 'unresolved';     // could not be determined: blocks export until answered

export type SurfaceKind = 'wall' | 'floor' | 'ceiling' | 'roof';

// Physical origin of a room boundary, carried from detection to export. A virtual division (an inferred functional line
// where nothing is drawn, e.g. the continuation of a wall stub between two tagged zones) bounds two rooms but is not a
// wall: it has no opaque area and no thermal resistance (exported as an Air opening filling the interval).
export type BoundaryOrigin = 'physical-wall' | 'glazed-partition' | 'virtual-division' | 'open-passage' | 'thermal-zone' | 'unresolved';
export interface BoundaryEvidence { origin: BoundaryOrigin; sourceRefs: string[]; confidence: number; inferred: boolean }
export interface VirtualEdge extends BoundaryEvidence { id: string; a: P2; b: P2; swap?: number; alt?: { a: P2; b: P2 } }   // swap/alt: the cheapest other implied cut for the same rooms and its extra cost   // id shared by both rooms it bounds

// open passage: an opening in a wall without a door leaf or glazing (cased opening, archway, open link)
export type OpeningType = 'window' | 'door' | 'passage';
export const OPENING_LABEL: Record<OpeningType, string> = { window: 'Window', door: 'Door', passage: 'Open passage' };

export interface Opening {
  id: string;
  type: OpeningType;
  width: number; height: number; sill: number; area: number;
  t0: number;            // position along the parent wall edge (m from edge start)
  source: SourceRef;
  heightSource: 'drawing' | 'user' | 'default';
  conflict?: string;     // head above the room's clear height or top: kept, flagged
}

export interface Surface {
  id: string;
  physicalId: string;   // shared by both sides of an interior partition or slab: counted once at building level
  spaceId: string;
  kind: SurfaceKind;
  boundary: Boundary;
  adjacentSpaceId?: string;
  azimuth: number;      // true azimuth of the outward normal (deg); horizontal surfaces: 0
  tilt: number;
  vertices: P3[];       // ordered counter-clockwise seen from outside the space
  grossArea: number;
  openings: Opening[];
  netArea: number;
  edge?: { ring: number; index: number; t0: number; t1: number; z0: number; z1: number }; // walls: edge-local extent
  note?: string;
  origin?: BoundaryOrigin;                      // set where it is not an ordinary drawn wall
  evidence?: BoundaryEvidence & { id: string }; // why (virtual divisions: the inferred cut and its source references)
}

export interface Space {
  id: string;           // stable: derived from the source element id
  number: string;
  name: string;
  category: string;     // internal category id (classify.ts): defaults and checks
  spaceType: string;    // ASHRAE 170 or 62.1 space type id (spacetypes.ts): the classification shown to the engineer
  subtype?: { id: string; label: string; evidence: string };   // functional subtype read from the label (no values set by it)
  conditioning: Conditioning;
  floorId: string;
  rings: P2[][];        // ring 0 outer (CCW), others holes (CW)
  z0: number;           // floor level (m)
  top: Top;             // analytical top (floor-to-floor unless stated)
  clearHeight: number;  // floor to finished ceiling (air volume)
  floorArea: number;    // net internal area of the room polygon
  shellVolume: number;  // analytical volume (floor to top)
  airVolume: number;    // clear room volume used for ACH
  enclosedVolume: number; // air to the underside of construction, including any plenum
  enclosedStatus: Status;
  ceiling: 'suspended' | 'not-applicable' | 'unknown';
  achBasis: 'clear' | 'enclosed';
  perimeter: number;
  surfaces: Surface[];
  shaftGroup?: string;  // vertical shaft continuity across floors
  source: SourceRef;
  labelSource?: SourceRef;
  findings: string[];   // finding ids
  st: { name: Status; category: Status; conditioning: Status; clearHeight: Status; top: Status };
  rawName: string;      // the architectural name as drawn (the engineering category is kept apart)
  review?: string[];    // reasons to review the automatic classification or its defaults
  maybeOutdoor?: string;  // why it may be an outdoor area (undecided)
  maybeShower?: string;   // source key (file|entity) of the bathroom it may belong to (undecided)
  clearBasis: string;   // where the clear height comes from (room, category, floor, project, fallback)
  // reserved for later stages (occupancy, lighting, equipment, ventilation, constructions, loads): not used in Stage 1
  future?: Record<string, unknown>;
}

export interface Floor {
  id: string; name: string; index: number;
  elevation: number; floorToFloor: number; ceilingHeight: number;
  belowGrade: boolean;
  heightSource: { elevation: string; floorToFloor: string; ceilingHeight: string };
  st: { elevation: Status; floorToFloor: Status; ceilingHeight: Status };
  sourceFile: string;
  missingAbove?: boolean;
}

export interface Building { id: string; name: string; floors: Floor[]; spaces: Space[]; use: import('./spacetypes').BuildingUse; useSt: Status }

export type Severity = 'error' | 'warning' | 'info';
export interface Finding {
  id: string; severity: Severity; code: string; message: string;
  floorKeys?: string[]; spaceIds?: string[]; surfaceIds?: string[]; source?: SourceRef; resolved?: 'auto' | 'user';
  roomRef?: string;      // importer finding about one detected room (raw room entity), attached to its space by the engine
}

export interface Assumption { id: string; text: string; source: 'user' | 'default' | 'drawing' }

export interface NorthInfo { deg: number; source: 'drawing' | 'user' | 'unset'; ref?: SourceRef }

export interface Project {
  schema: 'oel-building-model/1';
  id: string; name: string;
  createdAt: string;
  units: 'm';
  north: NorthInfo;
  building: Building;
  findings: Finding[];
  assumptions: Assumption[];
  sources: { file: string; kind: string; role: string; bytes: number }[];
  drawing: DrawingLayer[];
  architecture?: ArchFloor[];   // architectural geometry as found in the drawing, kept apart from the thermal model
  coverage?: Record<string, FloorCoverage>;   // per floor: the footprint drawn by the walls against the rooms (independent of the rooms)
  corrections?: { count: number; firstAt?: number; lastAt?: number };
  // status of the building-wide inputs
  basis: { north: Status; below: Status; above: Status; gaps?: Status; units: Status; windowHeight?: Status; doorHeight?: Status };
  settings: Settings;
}

export interface Settings {
  snapTol: number;       // vertex snapping between rooms (minor gaps), m
  maxWall: number;       // maximum partition thickness for adjacency, m
  angleTolDeg: number;
  minSegment: number;    // shorter wall pieces merge into neighbours, m
  arcTol: number;        // chord error for curves, m
  windowHeight: number; windowSill: number; doorHeight: number;
  topFloorParapet: number; // roof allowance above the top floor clear ceiling when no floor-to-floor is given
  wallPref: [number, number]; // preferred wall thickness range for detection (m): a preference, not a limit
}
export const DEFAULT_SETTINGS: Settings = {
  snapTol: 0.02, maxWall: 0.75, angleTolDeg: 2, minSegment: 0.05, arcTol: 0.01,
  windowHeight: 1.5, windowSill: 0.9, doorHeight: 2.1, topFloorParapet: 0, wallPref: [0.05, 0.6],
};

// Original drawing linework per floor for the comparison view (plan coordinates, m).
export interface DrawingLayer { floorKey: string; file: string; segs: { a: P2; b: P2; ref: string; layer: string }[]; texts: { at: P2; text: string; h: number }[] }

// ------- importer output (before the geometry engine) -------
export interface RawFloor {
  key: string; name: string; order?: number;
  elevation?: number; floorToFloor?: number; ceilingHeight?: number;
  elevationEstimated?: boolean;   // level estimated (e.g. from the storey spacing in a section), not read from a mark
  src: { elevation?: string; floorToFloor?: string; ceilingHeight?: string };
  file: string;
}
export interface RawRoom {
  ref: SourceRef; floorKey: string; ring: P2[]; holes?: P2[][];
  number?: string; name?: string; labelRef?: SourceRef;
  z0?: number; top?: Top; clearHeight?: number;
  suspendedCeiling?: boolean;
  undersideHeight?: number; // above the room floor, excluding solid slab or roof
  conditioning?: Conditioning;
  hint?: string; // importer note (e.g. "approximated from mesh")
  labels?: RoomLabel[];  // texts found inside a detected room (names and size tags), used again after corrections
  nominal?: { area: number; text: string; ref: string };  // stated size tag (e.g. 16'-0" x 12'-0")
  virtual?: VirtualEdge[];  // parts of the outline that are inferred divisions, not drawn walls
  maybeShower?: string;      // room key of the bathroom this small unnamed area lies open to (not joined: the evidence is not complete)
  maybeOutdoor?: { why: string; indoorName: boolean };    // the area may be outdoors: kept as a space, not air-conditioned unless an indoor name says so; the engineer decides
}
export interface RoomLabel { text: string; at: P2; ref: string; kind: 'name' | 'size' }
export interface RawOpening {
  ref: SourceRef; floorKey: string; type: OpeningType;
  at: P2; dir?: P2; width: number; height?: number; sill?: number;
  note?: string;
}
export interface LevelMark { name: string; elevation: number; ref: SourceRef }
export interface RawImport {
  floors: RawFloor[]; rooms: RawRoom[]; openings: RawOpening[];
  north?: { deg: number; ref: SourceRef };
  levelMarks: LevelMark[];
  findings: Omit<Finding, 'id'>[];
  drawing: DrawingLayer[];
  sources: { file: string; kind: string; role: string; bytes: number }[];
  arch?: ArchFloor[];
  maxWallHint?: number;  // thickest wall found by detection (m): partition matching uses at least this
  storeys?: { family: string; elevation: number; file: string; estimated?: boolean }[];   // storey levels read from a section (level code of the room numbers)
  schedule?: import('./interpret/types').ScheduleEntry[];   // room schedule entries read from drawing tables (evidence for v2)
  openingSchedule?: import('./interpret/types').OpeningScheduleEntry[];   // door and window schedules read from drawing tables
  documents?: { links: import('./interpret/types').DocLink[] };   // schedules, sections and elevations linked to plans, spaces and openings
  prep?: import('./interpret/raw').InterpretPrep[];        // v2, transient: what the AI interpretation may read (not saved)
}

// ------- architectural geometry (detected from drawings without room boundaries) -------
export type LayerRole = 'wall' | 'glazing' | 'door' | 'column' | 'annotation' | 'furniture' | 'other';
export interface ArchLayer { name: string; role: LayerRole; basis: 'name' | 'geometry' | 'ai' | 'none'; length: number; pairShare: number }
export interface ArchBody { id: string; kind: 'wall' | 'column' | 'closure'; ring: P2[]; thickness?: number; layer: string; refs: string[]; weak?: boolean }   // weak: perhaps only the space between a wall face and another line
export interface ArchOpening {
  id: string; type: 'window' | 'door' | 'opening'; a: P2; b: P2;   // a, b: centres of the two jambs
  width: number; thickness: number; closed: boolean; symbols: string[]; basis: string;
}
export interface ArchRoom { id: string; ring: P2[]; holes: P2[][]; labels: RoomLabel[]; columns: P2[][]; virtual?: VirtualEdge[] }
// what the space rules decided about an area (arch/spacerules.ts)
export interface SpaceRule { kind: 'shower' | 'maybe-shower' | 'outdoor' | 'maybe-outdoor' | 'filled' | 'trimmed' | 'shaft'; room: string; area: number; ring: P2[]; holes?: P2[][]; why?: string; share?: number }
export interface ArchFloor {
  floorKey: string; file: string; units: string;
  layers: ArchLayer[]; thicknesses: { t: number; share: number }[];
  bodies: ArchBody[]; openings: ArchOpening[]; rooms: ArchRoom[];
  outside: RoomLabel[];   // names that are in no enclosed region (outdoor areas or open boundaries)
  tags?: RoomLabel[];     // room-number tags (one per room in a tagged drawing): used to check that every tagged room is enclosed on its own
  profile?: import('./topo/profile').DraftingProfile;   // how this drawing is drafted (no geometry): evidence, AI context, cache key
  evidence?: import('./interpret/types').FloorEvidence;   // v2: the shared evidence model the rooms were solved from (solved again for overrides)
  fixtures?: P2[];      // where sanitary fixtures are drawn
  crosses?: P2[];       // centres of crossed boxes (shaft and duct signs)
  rules?: SpaceRule[];  // showers joined with their bathroom, areas read as outdoors
  solution?: { decisions: { sep: string; active: boolean; margin: number }[]; alternatives: import('./topo/solve').Alternative[]; cost: number };
}

// floor coverage (independent footprint): where the floor area enclosed by the walls went
export interface FloorCoverage {
  footprint: number; rooms: number; walls: number; exclusions: number; unexplained: number; unexplainedPct: number;
  pieces: { kind: 'uncovered' | 'courtyard' | 'shaft' | 'void'; area: number; at: P2; labels: string[]; why: string; rings?: P2[][] }[];
  outside: { id: string; area: number }[]; duplicates: { a: string; b: string; area: number }[];
}
