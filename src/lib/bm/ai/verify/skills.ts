// Skills of the verification agent and their automatic selection. A skill is a named method (what to look at, which
// answers fit, when to ask for more evidence) chosen by code from the kind of doubt, never by the model. Every skill's
// guide is part of the one stable system prompt (so the prompt cache serves all batches); a batch names its skill, and its
// items all need that skill, so the agent applies one method at a time.

export type SkillId = 'name-reading' | 'space-identification' | 'consistency' | 'boundary' | 'vertical' | 'geometry';
export interface Skill { id: SkillId; title: string; guide: string; firstEvidence: 'facts' | 'geometry' }

export const SKILLS: Record<SkillId, Skill> = {
  'name-reading': { id: 'name-reading', title: 'Reading room names', firstEvidence: 'facts',
    guide: 'Decide the category a room name means: expand abbreviations, read compound names by their main use (a "pump room" is mechanical, a "dirty utility" is laundry/utility), use the neighbours as context (a room off an operating suite is healthcare). A label listing several uses (\"A / B / C\", joined from several lines) is one room: choose the use that governs its thermal zone (the occupied use over passage or storage words; a hallway or receiving word alongside a store is the store). A compound or abbreviated form is not by itself a reason for low confidence: when the main use is clear, say so with a confidence that reflects it. Items of kind classify have no category yet; items of kind confirm were read as the category after "read as": keep when right.' },
  'space-identification': { id: 'space-identification', title: 'Identifying unlabelled spaces', firstEvidence: 'facts',
    guide: 'An unlabelled space is a corridor or lobby when it links several rooms through doors or passages; a shaft or duct when small, closed and between services; a store when small with one door; part of a neighbour (merge) only when it is open to that one room across a wide opening and has no door (alcove rule). Apply the thermal zoning rules: an enclosed space stays separate.' },
  consistency: { id: 'consistency', title: 'Checking a confident reading', firstEvidence: 'facts',
    guide: 'Code read this room confidently, but an independent check disagrees (listed after "doubt"): an area far outside the range of the category, no door, the proportions of a corridor. Decide whether the category is still right for this room (keep) or another category fits better. A doubt can be explained (a large group toilet, a store entered through a cupboard door): keep with a reason. Do not change a category only because of size when the name is clear.' },
  boundary: { id: 'boundary', title: 'Checking a room outline', firstEvidence: 'geometry',
    guide: 'The room outline may be wrong: two names in one enclosed zone, an area that disagrees with the size tag written in the room, or the same room number on both sides of a wall. With the outline given (local coordinates, m, and openings on its edges), decide: keep (the outline is right as drawn), merge:<ref> (the two parts are one room), or keep with needs_view when only the drawing can tell. Never split or redraw: code offers only these answers.' },
  vertical: { id: 'vertical', title: 'Checking vertical elements', firstEvidence: 'facts',
    guide: 'Lifts, shafts and stairs repeat floor to floor. One found on a single floor may be a misread name (a "lift lobby" read as a lift), a shaft that really stops here (top floor, transfer), or a space whose counterpart was missed. Keep when the name clearly names a lift or shaft; change the category when the name means a lobby, store or room.' },
  geometry: { id: 'geometry', title: 'Choosing a geometric correction', firstEvidence: 'geometry',
    guide: 'Items of kind geometry: code found a geometric issue and generated every alternative itself, each with its measured effect (rooms, unexplained floor area, overlaps, rooms losing access, new findings, whether the issue is resolved). Choose the candidate the evidence supports: labels inside an uncovered area enclosed by walls point to a missing room; an area with no room number in a numbered drawing may be outdoors (keep); two overlapping rooms with the same name are one drawn twice; several names in one zone are several rooms only when a division along drawn walls gives each a plausible room; an incorrect boundary (the area disagrees with the area stated in the drawing, or a named room is a thin strip) is corrected only by a candidate that resolves it, and a candidate that also changes another named room needs strong evidence. keep when the alternatives cannot be told apart or every alternative has side effects. Answer with a candidate id only.' },
};

// automatic selection: by the item kind, and for a doubted confident reading by the strongest doubt
export function selectSkill(it: { kind: string; doubts?: { code: string }[] }): SkillId {
  if (it.kind === 'classify' || it.kind === 'confirm') return 'name-reading';
  if (it.kind === 'untagged') return 'space-identification';
  if (it.kind === 'geometry') return 'geometry';
  const codes = (it.doubts || []).map((d) => d.code);
  if (codes.some((c) => c === 'size-tag' || c === 'several-names' || c === 'same-number')) return 'boundary';
  if (codes.includes('vertical')) return 'vertical';
  return 'consistency';
}

export function skillsText(): string {
  return 'Skills (each batch names the one it needs):\n' + Object.values(SKILLS).map((s) => `- ${s.id} (${s.title}): ${s.guide}`).join('\n');
}
export const isSkill = (s: unknown): s is SkillId => typeof s === 'string' && Object.hasOwn(SKILLS, s);
