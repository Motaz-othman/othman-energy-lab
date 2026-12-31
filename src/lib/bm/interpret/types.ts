// The shared evidence model of the v2 interpretation pipeline (one per floor). Every source of evidence (the drawing's
// own conventions, vector interpretation, AI interpretation of the conventions and of the rendered sheet, schedules and
// sections, the engineer, the AI investigator) contributes weighted, referenced items to the same candidates; the
// boundary generator turns them into costs and the topology solver chooses. Nothing here is geometry an AI produced:
// AI evidence only weighs candidates the deterministic engine built from drawn lines.
import type { P2, ArchLayer, ArchOpening, LayerRole, RoomLabel } from '../types.js';

export type EvSource = 'convention' | 'vector' | 'ai-convention' | 'ai-visual' | 'schedule' | 'ai-schedule' | 'size-tag' | 'engineer' | 'investigator';
// weight: log-odds contribution for "this is a boundary" (+ for, - against)
export interface EvItem { source: EvSource; note: string; weight: number; ref?: string }

export type CandKind = 'wall' | 'column' | 'partition-line' | 'paired-lines';
export interface WallCand {
  id: string; kind: CandKind; ring: P2[]; layer: string; refs: string[]; thickness?: number;
  ev: EvItem[];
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
  ai?: { applied: string[]; rejected: string[] };   // AI convention statements taken, and refused with the reason
}

// ---- AI interpretation results (validated before use; coordinates of the visual reading are image pixels) ----
export interface AiConventions { layers: { name: string; role: LayerRole | 'separation' | 'label'; confidence: number; why?: string }[]; notes?: string }
export interface RenderTransform { x0: number; y1: number; s: number; w: number; h: number }   // plan (x, y) -> pixel ((x - x0)s, (y1 - y)s)
export interface AiVisual {
  transform: RenderTransform;
  rooms: { label: string; box: [number, number, number, number]; kind?: string; confidence: number }[];
  walls: { a: [number, number]; b: [number, number]; confidence: number }[];
  open: { labels: [string, string]; confidence: number }[];       // two labels in one open space (no boundary between them)
  separate: { labels: [string, string]; confidence: number }[];   // two labels the drawing separates (even by a thin line)
}
export interface ScheduleEntry { number: string; name?: string; area?: number; source: 'schedule' | 'ai-schedule'; ref: string }
export interface StoreyEntry { name: string; elevation: number; source: 'section' | 'ai-schedule'; ref: string }
export interface FloorAi { conventions?: AiConventions; visual?: AiVisual }

// ---- engineer / investigator overrides of candidate decisions (part of the answers: one authoritative model) ----
export type Override =
  | { floorKey: string; candidate: string; set: 'boundary' | 'no-boundary'; by: 'engineer' | 'ai'; reason?: string }
  | { floorKey: string; add: { a: P2; b: P2 }; by: 'engineer' | 'ai'; reason?: string };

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
  pairs: { a: string; b: string; separate: boolean; w: number; source: EvSource }[];
  visual?: AiVisual;
  schedule?: ScheduleEntry[];
}
