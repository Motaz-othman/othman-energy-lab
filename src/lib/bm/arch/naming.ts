// Room names and size tags read from the labels of a room, and the per-room findings (also used again after corrections
// and after every re-solve of a floor).
import type { RawRoom, RawImport } from "../types";
import * as G from "../geom";
import { parseLabel, classifySpace, isRoomNo, roomNoOf } from "../classify";
import { sizeArea } from "./prims";

export function nameRoom(r: RawRoom) {
  const labels = r.labels || [];
  let nm = labels.filter((l) => l.kind === 'name').sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0]);
  // a room holding a proper name label (recognised, or a short capitalised title): notes, remarks and title-block marks
  // printed inside it are not names
  const known = (t: string) => classifySpace(t).cat.id !== 'other';
  const note = (t: string) => /[a-z]/.test(t) || t.replace(/\([^)]*\)?/g, ' ').replace(/\//g, ' ').trim().split(/\s+/).length > 3 || /[·:=]|\bCC BY\b|NOT FOR CONSTRUCTION|\bORIGIN \(/i.test(t);
  if (nm.length > 1 && nm.some((l) => known(l.text) || !note(l.text))) nm = nm.filter((l) => known(l.text) || !note(l.text));
  if (nm.length) { const L = parseLabel(nm.map((l) => l.text)); r.number = L.number;
    // several labels in one room: names joined (each label parsed on its own, so tag numbers stay out of the name)
    // the same name written twice (a tag and a plain text, or with different spacing) is listed once
    const key = (s: string) => s.replace(/[^A-Za-z0-9؀-ۿ]/g, '').toUpperCase();
    const parts = nm.map((l) => parseLabel([l.text]).name).filter((s): s is string => !!s);
    const uniq = parts.filter((s, i) => !parts.some((o, j) => j !== i && key(o).includes(key(s)) && (key(o) !== key(s) || j < i)));
    // a part ending in '/' or '-' continues on the next line ("ICU/" + "SECURITY/" + "ACCESS" reads ICU/SECURITY/ACCESS)
    const joined = uniq.reduce((a, s) => (!a ? s : /[/-]$/.test(a) ? a + s : a + ' / ' + s), '');
    r.name = nm.length > 1 ? joined || undefined : L.name; r.labelRef = { file: r.ref.file, entity: nm.map((l) => l.ref).join(','), layer: 'label' }; }
  else { r.name = undefined; r.number = undefined; r.labelRef = undefined; }
  const sz = labels.filter((l) => l.kind === 'size');
  r.nominal = undefined;
  if (sz.length === 1 && nm.length <= 1) { const a = sizeArea(sz[0].text); if (a) r.nominal = { area: a, text: sz[0].text, ref: sz[0].ref }; }
}
export function roomFindings(r: RawRoom, out: RawImport['findings'], file: string) {
  const nm = (r.labels || []).filter((l) => l.kind === 'name');
  const area = G.ringsArea([r.ring, ...(r.holes || [])]);
  const src = { file, entity: r.ref.entity };
  // several labels are several rooms only if they carry more than one number, or more than one name that is not just a
  // number (a number written on its own line beside the name is the same room's tag)
  const ids = new Set(nm.map((l) => roomNoOf(l.text) ?? parseLabel([l.text]).number).filter(Boolean)), names = nm.filter((l) => !isRoomNo(l.text));
  if (nm.length > 1 && (ids.size > 1 || names.length > 1)) out.push({ severity: 'warning', code: 'merged-rooms', message: `${nm.map((l) => l.text).join(', ')} are not separated by walls in the drawing and form one zone of ${area.toFixed(1)} m². Split it in the plan if they are separate rooms.`, roomRef: r.ref.entity, source: src });
  else if (!nm.length && area >= 2) out.push({ severity: 'info', code: 'unnamed', message: `Enclosed area of ${area.toFixed(1)} m² has no room name.`, roomRef: r.ref.entity, source: src });
  if (r.nominal) {
    const dev = (area - r.nominal.area) / r.nominal.area;
    if (Math.abs(dev) > 0.1) out.push({ severity: 'warning', code: 'size-tag', message: `Area ${area.toFixed(2)} m² differs from the size tag ${r.nominal.text} (${r.nominal.area.toFixed(2)} m²) by ${(dev * 100).toFixed(0)} %.`, roomRef: r.ref.entity, source: { file, entity: r.nominal.ref } });
  }
}
