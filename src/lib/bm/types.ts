// Unified building model: Project → Building → Floor → Space → Surface → Opening (+ adjacent space).
// Independent of the uploaded format (DXF, IFC, gbXML). All lengths in metres, areas m², volumes m³.
// Plan coordinates: x east (plan), y north (plan); true azimuth = plan azimuth − north.deg (north.deg = angle of true
// north measured clockwise from plan +Y). Azimuth 0 = N, 90 = E, 180 = S, 270 = W. Tilt 90 = vertical, 0 = facing up, 180 = facing down.

export type P2 = [number, number];
export type P3 = [number, number, number];

export interface SourceRef { file: string; entity: string; layer?: string; note?: string }

export type Conditioning = 'ac' | 'cooling' | 'ventilated' | 'unconditioned' | 'excluded';
export const CONDITIONING_LABEL: Record<Conditioning, string> = {
  ac: 'Air-conditioned', cooling: 'Dedicated cooling', ventilated: 'Ventilation only', unconditioned: 'Unconditioned', excluded: 'Excluded (shaft)',
};
export const isConditioned = (c: Conditioning) => c === 'ac' || c === 'cooling';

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

export interface Opening {
  id: string;
  type: 'window' | 'door';
  width: number; height: number; sill: number; area: number;
  t0: number;            // position along the parent wall edge (m from edge start)
  source: SourceRef;
  heightSource: 'drawing' | 'user' | 'default';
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
}

export interface Space {
  id: string;           // stable: derived from the source element id
  number: string;
  name: string;
  category: string;     // category id (classify.ts)
  conditioning: Conditioning;
  floorId: string;
  rings: P2[][];        // ring 0 outer (CCW), others holes (CW)
  z0: number;           // floor level (m)
  top: Top;             // analytical top (floor-to-floor unless stated)
  clearHeight: number;  // floor to finished ceiling (air volume)
  floorArea: number;    // net internal area of the room polygon
  shellVolume: number;  // analytical volume (floor to top)
  airVolume: number;    // floor area × clear height (flat) or shell volume when the top is the ceiling
  perimeter: number;
  surfaces: Surface[];
  shaftGroup?: string;  // vertical shaft continuity across floors
  source: SourceRef;
  labelSource?: SourceRef;
  findings: string[];   // finding ids
  // reserved for later stages (occupancy, lighting, equipment, ventilation, constructions, loads): not used in Stage 1
  future?: Record<string, unknown>;
}

export interface Floor {
  id: string; name: string; index: number;
  elevation: number; floorToFloor: number; ceilingHeight: number;
  belowGrade: boolean;
  heightSource: { elevation: string; floorToFloor: string; ceilingHeight: string };
  sourceFile: string;
}

export interface Building { id: string; name: string; floors: Floor[]; spaces: Space[] }

export type Severity = 'error' | 'warning' | 'info';
export interface Finding {
  id: string; severity: Severity; code: string; message: string;
  spaceIds?: string[]; source?: SourceRef; resolved?: 'auto' | 'user';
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
}
export const DEFAULT_SETTINGS: Settings = {
  snapTol: 0.02, maxWall: 0.75, angleTolDeg: 2, minSegment: 0.05, arcTol: 0.01,
  windowHeight: 1.5, windowSill: 0.9, doorHeight: 2.1, topFloorParapet: 0,
};

// Original drawing linework per floor for the comparison view (plan coordinates, m).
export interface DrawingLayer { floorKey: string; file: string; segs: { a: P2; b: P2; ref: string; layer: string }[]; texts: { at: P2; text: string; h: number }[] }

// ------- importer output (before the geometry engine) -------
export interface RawFloor {
  key: string; name: string; order?: number;
  elevation?: number; floorToFloor?: number; ceilingHeight?: number;
  src: { elevation?: string; floorToFloor?: string; ceilingHeight?: string };
  file: string;
}
export interface RawRoom {
  ref: SourceRef; floorKey: string; ring: P2[]; holes?: P2[][];
  number?: string; name?: string; labelRef?: SourceRef;
  z0?: number; top?: Top; clearHeight?: number;
  hint?: string; // importer note (e.g. "approximated from mesh")
}
export interface RawOpening {
  ref: SourceRef; floorKey: string; type: 'window' | 'door';
  at: P2; dir?: P2; width: number; height?: number; sill?: number;
}
export interface LevelMark { name: string; elevation: number; ref: SourceRef }
export interface RawImport {
  floors: RawFloor[]; rooms: RawRoom[]; openings: RawOpening[];
  north?: { deg: number; ref: SourceRef };
  levelMarks: LevelMark[];
  findings: Omit<Finding, 'id'>[];
  drawing: DrawingLayer[];
  sources: { file: string; kind: string; role: string; bytes: number }[];
}
