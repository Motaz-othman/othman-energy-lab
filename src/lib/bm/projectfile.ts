// Local project file (Save As / Open): the processed engineering model input (extracted geometry, levels, labels, findings),
// the engineer's answers and overrides, and the settings. The source drawings are not included; the model reopens, edits,
// recalculates and exports without them. Nothing is uploaded: the file is written to and read from the user's device.
import type { Coordinated } from './coordinate';
import type { Answers } from './build';
import type { Settings } from './types';

export const PROJECT_SCHEMA = 'oel-bm-project/1';
export const PROJECT_EXT = '.oelbm';
export interface ProjectFile { schema: typeof PROJECT_SCHEMA; savedAt: string; name: string; coordinated: Coordinated; answers: Answers; settings: Settings; scales: Record<string, string>; sources: { file: string; bytes: number }[] }

export function serializeProject(x: { name: string; coordinated: Coordinated; answers: Answers; settings: Settings; scales?: Record<string, string> }, now = new Date()): string {
  const f: ProjectFile = { schema: PROJECT_SCHEMA, savedAt: now.toISOString(), name: x.name, coordinated: x.coordinated, answers: x.answers, settings: x.settings, scales: x.scales || {},
    sources: (x.coordinated.sources || []).map((s: any) => ({ file: s.file, bytes: s.bytes })) };
  return JSON.stringify(f);
}

export function parseProject(text: string): ProjectFile {
  let o: any;
  try { o = JSON.parse(text); } catch { throw new Error('This is not an OEnergy Lab building model project file (it could not be read as a project).'); }
  if (!o || typeof o !== 'object' || typeof o.schema !== 'string' || !o.schema.startsWith('oel-bm-project/')) throw new Error('This is not an OEnergy Lab building model project file.');
  if (o.schema !== PROJECT_SCHEMA) throw new Error(`This project was saved by a newer version of the tool (${o.schema}). Reload the page to get the current version, then open it again.`);
  const c = o.coordinated;
  for (const k of ['floors', 'rooms', 'openings', 'findings', 'sources']) if (!c || !Array.isArray(c[k])) throw new Error(`The project file is incomplete (${k} missing); it may have been cut off while saving.`);
  if (!o.answers || typeof o.answers !== 'object' || !o.settings || typeof o.settings !== 'object') throw new Error('The project file is incomplete (answers or settings missing).');
  c.drawing ||= []; c.levelMarks ||= []; c.notes ||= [];
  return o as ProjectFile;
}
