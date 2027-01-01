// The shared evidence model of the v2 interpretation pipeline (one per floor). Every source of evidence (the drawing's
// own conventions, vector interpretation, AI interpretation of the conventions and of the rendered sheet, schedules and
// sections, the engineer, the AI investigator) contributes weighted, referenced items to the same candidates; the
// boundary generator turns them into costs and the topology solver chooses. Nothing here is geometry an AI produced:
// AI evidence only weighs candidates the deterministic engine built from drawn lines.
import type { P2, ArchLayer, ArchOpening, LayerRole, RoomLabel } from '../types.js';

export type EvSource = 'convention' | 'vector' | 'ai-convention' | 'ai-visual' | 'schedule' | 'ai-schedule' | 'size-tag' | 'engineer' | 'investigator';
// weight: log-odds contribution for "this is a boundary" (+ for, - against)
// stmt: the AI statements (local ids, interpret/trace.ts) an AI item comes from - for decision traceability, never logged
export interface EvItem { source: EvSource; note: string; weight: number; ref?: string; stmt?: string[] }

export type CandKind = 'wall' | 'column' | 'partition-line' | 'paired-lines';
export interface WallCand {
  id: string; kind: CandKind; ring: P2[]; layer: string; refs: string[]; thickness?: number;
  ev: EvItem[]; tryOn?: boolean;   // tryOn: tried as a boundary from the start of the search
  status: 'candidate' | 'rejected'; why?: string;   // rejected: kept for review and investigation, never given to the solver
}
export type SepKind = 'door' | 'window' | 'cased' | 'opening' | 'leaf' | 'glazed' | 'continuation' | 'virtual' | 'weak-wall' | 'wall' | 'partition';
export interface SepCand { id: string; kind: SepKind; ring: P2[]; ev: EvItem[]; opening?: string; why?: string; line?: [P2, P2] }

// room labels as the solver reads them (identity text: '#101' for a room number, NAME@ref for an unnumbered name)
export interface TLabel { id: string; at: P2; text: string; box?: P2[]; room: boolean }
// the label texts room assembly needs, already judged (so a floor can be solved again without its drawing primitives)
export interface LabelText { ref: string; text: string; at: P2; h: number; layer: string; name: boolean; fallback: boolean; size: boolean }

export interface Conventions {
  pref: [number, number];
  layers: ArchLayer[];
  modes: { t: number; share: number }[];
  tMax: number;
  labelLayers: string[];          // layers carrying room names and numbers ([]: any text layer may)
  separationLayers: string[];     // room-separation / area-boundary line layers
  numberShapes: { shape: string; count: number }[];
  doors: { swings: number; blocks: number };
  glazing: { lines: number; blocks: number };
  ai?: { applied: string[]; rejected: string[]; stmts?: { id: string; layer: string; from: string; to: string }[] };   // AI convention statements taken (stmts: the role changes, by statement id), and refused with the reason
}

// ---- AI interpretation results (validated before use; coordinates of the visual reading are image pixels) ----
// id (optional): the statement's local id (interpret/trace.ts stamps them; filtering keeps the ids of what remains)
export interface AiConventions { layers: { name: string; role: LayerRole | 'separation' | 'label'; confidence: number; why?: string; id?: string }[]; notes?: string }
export interface RenderTransform { x0: number; y1: number; s: number; w: number; h: number }   // plan (x, y) -> pixel ((x - x0)s, (y1 - y)s)
export interface AiVisual {
  transform: RenderTransform;
  rooms: { label: string; box: [number, number, number, number]; kind?: string; confidence: number; id?: string }[];
  walls: { a: [number, number]; b: [number, number]; confidence: number; id?: string }[];
  open: { labels: [string, string]; confidence: number; id?: string }[];       // two labels in one open space (no boundary between them)
  separate: { labels: [string, string]; confidence: number; id?: string }[];   // two labels the drawing separates (even by a thin line)
  notWalls?: { a: [number, number]; b: [number, number]; confidence: number; id?: string }[];   // drawn lines the AI reads as not bounding rooms
  detail?: [number, number, number, number][];   // pixel regions the AI could not read at this resolution
}
export interface ScheduleEntry { number: string; name?: string; area?: number; source: 'schedule' | 'ai-schedule'; ref: string }
export interface StoreyEntry { name: string; elevation: number; source: 'section' | 'ai-schedule'; ref: string }
// crops: readings of targeted high-resolution regions of the same sheet (each with its own transform)
export interface FloorAi { conventions?: AiConventions; visual?: AiVisual; crops?: AiVisual[] }
// door and window schedules (drawn tables or the AI's reading of them); dimensions in metres
export interface OpeningScheduleEntry { mark: string; kind: 'door' | 'window'; width?: number; height?: number; sill?: number; type?: string; source: 'schedule' | 'ai-schedule'; ref: string }
// links between documents (schedules, sections, elevations) and the plans, spaces and thermal elements they describe;
// conflicts and unresolved entries are kept, never silently dropped
export interface DocLink {
  kind: 'room' | 'door' | 'window' | 'level';
  source: { doc: 'room-schedule' | 'door-schedule' | 'window-schedule' | 'section' | 'elevation' | 'level-table'; ref: string; text: string };
  target?: { floorKey: string; id: string; text: string };
  status: 'matched' | 'conflict' | 'unresolved';
  note: string;
  applied?: string;   // what was applied to the model (e.g. opening height and sill)
}

// ---- engineer / investigator overrides of candidate decisions (part of the answers: one authoritative model) ----
export type Override =
  | { floorKey: string; candidate: string; set: 'boundary' | 'no-boundary'; by: 'engineer' | 'ai'; reason?: string }
  | { floorKey: string; add: { a: P2; b: P2 }; virtual?: boolean; by: 'engineer' | 'ai'; reason?: string };   // virtual: a thermal-zone division with nothing drawn (exported as an air boundary)

export interface FloorEvidence {
  v: 1; floorKey: string; file: string;
  conventions: Conventions;
  walls: WallCand[];                    // every wall-like candidate, rejected ones included
  seps: SepCand[];                      // opening closures, door leaves, glazed partitions
  openings: ArchOpening[];              // opening descriptions; whether each is closed is the solver's decision
  sepOfOpening: Record<string, string>; // opening id -> separator id
  external: string[];                   // openings in an external wall
  labels: TLabel[];
  labelTexts: LabelText[];
  tags: RoomLabel[];
  leaderMoved: string[];                // label refs read at the end of a leader line (positions in labelTexts / tags)
  areas: { identity: string; area: number; source: EvSource; ref: string }[];   // stated areas (size tags, schedules)
  pairs: { a: string; b: string; separate: boolean; w: number; source: EvSource; stmt?: string[] }[];
  visual?: AiVisual;
  crops?: AiVisual[];
  visualEffect?: { added: string[]; rejected: string[]; challenged: string[]; supported: string[] };   // what the visual reading did to the candidates
  schedule?: ScheduleEntry[];
  tolerance?: import('./tolerance.js').TolerancePolicy;   // geometric tolerances of this drawing (precision, wall thicknesses)
}
