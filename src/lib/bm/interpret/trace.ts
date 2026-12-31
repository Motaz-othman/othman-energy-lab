// Local decision traceability. Every AI statement gets a local id: C<i> for the i-th layer statement of the conventions
// reading, V<r><kind><i> for the sheet reading (r = 0) and its close-ups (r = 1, 2 ...; kind w wall, n not-a-wall, r room
// box, o open pair, s separated pair), and the schedule entry's own ref (ai-schedule:...). The ids travel with the
// evidence items they produce (EvItem.stmt, pair.stmt), so a geometric change can be traced to the statements, candidate
// weights and solver decisions behind it. Ids and traces stay on the device: no server log, request or report carries
// them (only counts are logged).
import type { AiConventions, AiVisual, FloorAi } from './types.js';

export const visualId = (r: number, kind: 'w' | 'n' | 'r' | 'o' | 's', i: number) => `V${r}${kind}${i}`;

// a copy of the readings with an id on every statement (an id already given is kept)
export function stampAi(ai: FloorAi | undefined): FloorAi | undefined {
  if (!ai) return ai;
  const conv: AiConventions | undefined = ai.conventions && { ...ai.conventions, layers: ai.conventions.layers.map((l, i) => ({ ...l, id: l.id || `C${i}` })) };
  const vis = (v: AiVisual, r: number): AiVisual => ({ ...v,
    walls: v.walls.map((x, i) => ({ ...x, id: x.id || visualId(r, 'w', i) })),
    notWalls: (v.notWalls || []).map((x, i) => ({ ...x, id: x.id || visualId(r, 'n', i) })),
    rooms: v.rooms.map((x, i) => ({ ...x, id: x.id || visualId(r, 'r', i) })),
    open: v.open.map((x, i) => ({ ...x, id: x.id || visualId(r, 'o', i) })),
    separate: v.separate.map((x, i) => ({ ...x, id: x.id || visualId(r, 's', i) })) });
  return { ...(conv ? { conventions: conv } : {}), ...(ai.visual ? { visual: vis(ai.visual, 0) } : {}), ...(ai.crops ? { crops: ai.crops.map((c, k) => vis(c, k + 1)) } : {}) };
}

// the readings without the given statements (stamped first, so the remaining statements keep their ids)
export function filterAi(ai: FloorAi | undefined, drop: Iterable<string>): FloorAi | undefined {
  const s = stampAi(ai); if (!s) return s;
  const d = new Set(drop); if (!d.size) return s;
  const keep = <T extends { id?: string }>(l: T[] | undefined) => (l || []).filter((x) => !d.has(x.id!));
  const vis = (v: AiVisual): AiVisual => ({ ...v, walls: keep(v.walls), notWalls: keep(v.notWalls), rooms: keep(v.rooms), open: keep(v.open), separate: keep(v.separate) });
  return { ...(s.conventions ? { conventions: { ...s.conventions, layers: keep(s.conventions.layers) } } : {}), ...(s.visual ? { visual: vis(s.visual) } : {}), ...(s.crops ? { crops: s.crops.map(vis) } : {}) };
}

// a short local description of a statement (for the engineer's trace on the device)
export function describeStatement(ai: FloorAi | undefined, id: string): { id: string; channel: 'ai-convention' | 'ai-visual' | 'ai-schedule'; what: string } {
  const s = stampAi(ai);
  if (id.startsWith('C')) { const l = s?.conventions?.layers.find((x) => x.id === id); return { id, channel: 'ai-convention', what: l ? `layer ${l.name} read as ${l.role} (confidence ${l.confidence})` : 'layer statement' }; }
  if (id.startsWith('V')) {
    const m = /^V(\d+)([wnros])(\d+)$/.exec(id), r = m ? Number(m[1]) : 0, v = r === 0 ? s?.visual : s?.crops?.[r - 1], where = r === 0 ? 'sheet' : `close-up ${r}`;
    const pick = (l: { id?: string }[] | undefined) => (l || []).find((x) => x.id === id) as any;
    switch (m?.[2]) {
      case 'w': return { id, channel: 'ai-visual', what: `${where}: wall seen (confidence ${pick(v?.walls)?.confidence ?? '?'})` };
      case 'n': return { id, channel: 'ai-visual', what: `${where}: line read as not bounding rooms (confidence ${pick(v?.notWalls)?.confidence ?? '?'})` };
      case 'r': { const x = pick(v?.rooms); return { id, channel: 'ai-visual', what: `${where}: room ${x?.label ?? '?'} placed` }; }
      case 'o': { const x = pick(v?.open); return { id, channel: 'ai-visual', what: `${where}: ${x?.labels?.join(' and ') ?? '?'} read as one open space` }; }
      case 's': { const x = pick(v?.separate); return { id, channel: 'ai-visual', what: `${where}: ${x?.labels?.join(' and ') ?? '?'} read as separated` }; }
    }
  }
  return { id, channel: 'ai-schedule', what: 'schedule entry read by the AI' };
}
