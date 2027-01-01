// What the attached drawings provide, before the model is generated: three headings (architectural layout; sections;
// elevations and glazing schedule), each point available, partial or missing. Read from the drawings on the device; a
// missing main item says what to upload or what is assumed instead (the assumed values are the ones the model uses).
// The light AI check (interpreter task 'inventory') may only add missing or incomplete main items; it never marks
// anything available, so the available points always come from the drawings.
import type { RawImport } from './types';
import { DEFAULT_SETTINGS, FALLBACK } from './types';

export type InvStatus = 'available' | 'partial' | 'missing';
export interface InvPoint { text: string; status: InvStatus; by?: 'ai' }
export type InvHeading = 'layout' | 'sections' | 'elevations';
export const INV_HEADINGS: [InvHeading, string][] = [['layout', 'Architectural layout'], ['sections', 'Sections'], ['elevations', 'Elevations and glazing schedule']];
export interface Inventory { layout: InvPoint[]; sections: InvPoint[]; elevations: InvPoint[]; files: { name: string; kind: string; role: string }[] }

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const list = (a: string[], n = 4) => (a.length > n ? a.slice(0, n).join(', ') + ` and ${a.length - n} more` : a.join(', '));
const base = (f: string) => f.replace(/\.[a-z0-9]+$/i, '');
const isElev = (f: string) => /elev|\bele\b|façade|facade/i.test(f);
const isSect = (f: string) => /sect|\bsec\b|\bss\b/i.test(f);

export function inventoryOf(c: RawImport & { errors?: string[] }): Inventory {
  const S = DEFAULT_SETTINGS, files = c.sources.map((s) => ({ name: s.file, kind: s.kind, role: s.role }));
  const models = c.sources.filter((s) => s.role === 'model'), plans = c.sources.filter((s) => s.role === 'plan');
  const other = c.sources.filter((s) => s.role !== 'model' && s.role !== 'plan');
  const layout: InvPoint[] = [], sections: InvPoint[] = [], elevations: InvPoint[] = [];
  const floorKeys = [...new Set(c.rooms.map((r) => r.floorKey))];
  const named = c.rooms.filter((r) => r.number || r.name).length;
  // openings on the plans only: window and door symbols drawn on a section or elevation sheet are not plan openings
  const planKeys = new Set(c.rooms.map((r) => r.floorKey)), onPlan = (o: { floorKey: string }) => !planKeys.size || planKeys.has(o.floorKey);
  const windows = c.openings.filter((o) => o.type === 'window' && onPlan(o)), doors = c.openings.filter((o) => o.type === 'door' && onPlan(o));

  // ---- architectural layout ----
  if (models.length) {
    const fl = c.floors.filter((f) => models.some((m) => m.file === f.file));
    layout.push({ status: 'available', text: `Model ${list(models.map((m) => m.file))}: ${plural(fl.length || floorKeys.length, 'storey')}, ${plural(c.rooms.length, 'space')}.` });
  }
  if (plans.length) {
    const pk = floorKeys.filter((k) => !models.some((m) => c.floors.some((f) => f.key === k && f.file === m.file)));
    layout.push(pk.length ? { status: 'available', text: `${plural(pk.length, 'floor plan')}: ${list(pk.map(base))}.` }
      : { status: 'partial', text: `${list(plans.map((p) => base(p.file)))}: no rooms found. Generate model detects them from the walls; check the result.` });
  }
  if (!models.length && !plans.length) layout.push({ status: 'missing', text: 'No floor plan. Upload a plan (DXF, DWG or PDF) or a model (IFC or gbXML).' });
  if (c.rooms.length) {
    const un = c.rooms.length - named;
    layout.push(un <= 0.2 * c.rooms.length ? { status: 'available', text: `${plural(c.rooms.length, 'room')}${un ? `, ${un} without a name` : ', all named'}.` }
      : { status: 'partial', text: `${plural(c.rooms.length, 'room')}, ${un} without a name or number: their space category will be assumed. Name them in the drawing or in the schedule after Generate.` });
  }
  if (c.rooms.length || models.length) layout.push(!windows.length && doors.length ? { status: 'partial', text: `No windows found; ${plural(doors.length, 'door')} on the ${models.length && !plans.length ? 'model' : 'plans'}. Glazing is missing from the model until you add the windows.` }
    : windows.length || doors.length ? { status: 'available', text: `${plural(windows.length, 'window')}${windows.length && !(models.length && !plans.length) ? ' (widths from the plan)' : ''} and ${plural(doors.length, 'door')} on the ${models.length && !plans.length ? 'model' : 'plans'}.` }
    : { status: 'missing', text: 'No windows or doors found. Upload a plan with window and door blocks, or glazing will be missing from the model.' });
  if (c.rooms.length || models.length) layout.push(c.north ? { status: 'available', text: `North point: ${c.north.deg.toFixed(0)}°.` } : { status: 'missing', text: 'No north point. Upload a plan with a north arrow, or 0° (plan up is north) will be assumed.' });

  // ---- sections: storey levels and heights ----
  const secFiles = other.filter((s) => !isElev(s.file) || isSect(s.file));
  const storeys = c.storeys || [];
  const modelHeights = c.floors.filter((f) => models.some((m) => m.file === f.file) && (f.floorToFloor || f.elevation !== undefined));
  if (storeys.length) sections.push({ status: 'available', text: `Storey levels from ${list([...new Set(storeys.map((s) => base(s.file)))])}: ${list(storeys.map((s) => `${s.family} ${s.elevation >= 0 ? '+' : ''}${s.elevation.toFixed(2)} m`), 5)}.` });
  const secSet = new Set(secFiles.map((x) => x.file));
  const marks = c.levelMarks.filter((m) => secSet.has(m.ref.file) || m.ref.entity === 'level schedule' || m.ref.entity === 'level mark');   // sections, and levels printed on PDF plans
  const lv = [...new Set(marks.map((m) => +m.elevation.toFixed(2)))].sort((a, b) => a - b);
  if (marks.length && !storeys.length) sections.push({ status: 'available', text: `Levels from ${list([...new Set(marks.map((m) => base(m.ref.file)))])}: ${list(lv.map((v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} m`), 6)}.` });
  if (secFiles.length && !storeys.length && !marks.length) sections.push({ status: 'partial', text: `${list(secFiles.map((s) => base(s.file)))}: no level marks read. Storey heights will be assumed unless the marks are readable text (FFL +3.500).` });
  if (modelHeights.length) sections.push({ status: 'available', text: `Storey heights from the model (${plural(modelHeights.length, 'storey')}).` });
  if (!storeys.length && !marks.length && !modelHeights.length) sections.push({ status: 'missing', text: `No section. Upload a section with level marks, or floor-to-floor ${FALLBACK.floorToFloor} m and ceiling ${FALLBACK.ceilingHeight} m will be assumed.` });

  // ---- elevations and glazing schedule: window heights and sills ----
  const elevFiles = other.filter((s) => isElev(s.file));
  const sch = (c.openingSchedule || []).filter((o) => o.kind === 'window');
  const sized = windows.filter((w) => w.height);
  if (elevFiles.length) elevations.push({ status: 'available', text: `${plural(elevFiles.length, 'elevation')}: ${list(elevFiles.map((s) => base(s.file)))}.` });
  if (sch.length) elevations.push({ status: 'available', text: `Window schedule: ${plural(sch.length, 'type')}${sch.some((w) => w.sill !== undefined) ? ', with sills' : ''}.` });
  if (sized.length) elevations.push(sized.length >= 0.8 * windows.length ? { status: 'available', text: `Window heights stated for ${sized.length} of ${windows.length} windows.` }
    : { status: 'partial', text: `Window heights stated for ${sized.length} of ${windows.length} windows; the others will be assumed ${S.windowHeight} m high, sill ${S.windowSill} m.` });
  if (!elevFiles.length && !sch.length && !sized.length) elevations.push(windows.length
    ? { status: 'partial', text: `Window widths from the plans; heights assumed ${S.windowHeight} m with a ${S.windowSill} m sill. Upload elevations or a window schedule for the drawn heights.` }
    : { status: 'missing', text: `No elevation or window schedule. Upload one, or windows will be assumed ${S.windowHeight} m high with a ${S.windowSill} m sill.` });

  for (const e of c.errors || []) if (/Scale unverified/i.test(e)) { layout.push({ status: 'partial', text: 'A PDF sheet needs its scale confirmed: you are asked for it when you generate the model.' }); break; }
  return { layout, sections, elevations, files };
}

// what the light AI check reads: file names and roles, the points above, the sheet titles (the largest texts of each
// drawing) and the engineer's instructions. No geometry and no images.
export function inventoryPayload(c: RawImport, inv: Inventory, note: string) {
  const titles: Record<string, string[]> = {};
  for (const d of c.drawing || []) {
    const t = [...new Set([...d.texts].sort((a, b) => b.h - a.h).map((x) => x.text.replace(/\s+/g, ' ').trim()).filter((x) => x.length >= 3 && x.length <= 80))].slice(0, 25);
    if (t.length) titles[d.file] = [...(titles[d.file] || []), ...t].slice(0, 25);
  }
  return { files: inv.files, found: { layout: inv.layout, sections: inv.sections, elevations: inv.elevations }, titles, instructions: note.slice(0, 600) };
}

// the AI's additions: only missing or incomplete items, at most three per heading, never a repeat of a point already there
export function mergeInventory(inv: Inventory, ai: Partial<Record<InvHeading, InvPoint[]>> | null): Inventory {
  if (!ai) return inv;
  const out = { ...inv } as Inventory;
  for (const [h] of INV_HEADINGS) {
    const have = new Set(inv[h].map((p) => p.text.toLowerCase()));
    out[h] = [...inv[h], ...(ai[h] || []).filter((p) => !have.has(p.text.toLowerCase())).slice(0, 3).map((p) => ({ ...p, by: 'ai' as const }))];
  }
  return out;
}
