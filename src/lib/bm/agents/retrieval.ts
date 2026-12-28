import type { Project, Space } from '../types';
import type { RevisionView } from '../ai/controller';
import { ringsArea, selfIntersects } from '../geom';

export interface Evidence {
  id: string; room: string; sheet: string; entity: string; revision: string;
  kind: 'plan' | 'section' | 'schedule' | 'opening' | 'decision';
  text: string; expectedOpenings?: number; clearHeight?: number;
}

const concepts = new Map([['glazing','window'],['fenestration','window'],['lavatory','toilet'],
  ['washroom','toilet'],['workplace','office'],['conference','meeting'],['elevation','section']]);
const terms = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(t => concepts.get(t) ?? t);

export function geometryOK(s: Space, rooms: Map<string, Space>) {
  return s.rings.length > 0 && s.rings.every(r => r.length >= 3 && !selfIntersects(r))
    && s.floorArea > 0 && Math.abs(ringsArea(s.rings) - s.floorArea) < 1e-5
    && Number.isFinite(s.airVolume) && s.airVolume > 0 && s.airVolume <= s.shellVolume + 1e-6
    && s.surfaces.length > 0 && s.surfaces.every(f => f.spaceId === s.id && f.netArea >= 0
      && f.boundary !== 'unresolved' && f.openings.every(o => !o.conflict)
      && (f.boundary !== 'interior' || (!!f.adjacentSpaceId && f.adjacentSpaceId !== s.id
        && rooms.get(f.adjacentSpaceId)?.surfaces.some(t => t.adjacentSpaceId === s.id && t.physicalId === f.physicalId))));
}

// One index per owner/project/revision. Never mix source documents across projects.
export class EvidenceIndex {
  rooms = new Map<string, Space>();
  byRoom = new Map<string, Evidence[]>();
  conflicts = new Set<string>();
  private tokens = new Map<string, Set<string>>();
  constructor(project: Project, readonly revision: string, sources: Evidence[] = []) {
    for (const s of project.building.spaces) {
      if (this.rooms.has(s.id)) throw Error('ambiguous-room');
      this.rooms.set(s.id, s);
      const ref = s.labelSource ?? s.source;
      const records: Evidence[] = [{ id: 'plan:' + s.id, room: s.id, sheet: ref.file, entity: ref.entity,
        revision, kind: 'plan', text: s.rawName }];
      if (s.st.category === 'confirmed') records.push({ ...records[0], kind: 'decision', id: 'decision:' + s.id, text: s.category });
      for (const f of s.surfaces) for (const o of f.openings)
        records.push({ id: 'opening:' + s.id + ':' + o.id, room: s.id, sheet: o.source.file, entity: o.source.entity,
          revision, kind: 'opening', text: o.type });
      this.byRoom.set(s.id, records);
    }
    for (const e of sources) {
      const records = this.byRoom.get(e.room);
      if (!records) continue;
      if (e.revision !== revision) { this.conflicts.add(e.room); continue; }
      records.push(e);
    }
    for (const [room, records] of this.byRoom) {
      for (const key of ['clearHeight','expectedOpenings'] as const)
        if (new Set(records.map(e => e[key]).filter(v => v !== undefined)).size > 1) this.conflicts.add(room);
      for (const e of records) {
        if (this.tokens.has(e.id) || !e.id || !e.sheet || !e.entity) throw Error('ambiguous-source');
        this.tokens.set(e.id, new Set(terms(e.kind + ' ' + e.text.slice(0,160))));
      }
    }
  }
  adjacent(id: string) {
    return [...new Set(this.rooms.get(id)?.surfaces.flatMap(f => f.adjacentSpaceId ? [f.adjacentSpaceId] : []))];
  }
  search(query: string, focus?: string) {
    const words = terms(query.slice(0,120)), near = new Set(focus ? this.adjacent(focus) : []);
    const hits: { score: number; evidence: Evidence }[] = [];
    for (const [id, records] of this.byRoom) for (const e of records) {
      const exact = query && [id,e.id,e.entity,this.rooms.get(id)?.number].includes(query);
      const score = (exact ? 100 : 0) + (id === focus ? 10 : near.has(id) ? 2 : 0)
        + words.filter(w => this.tokens.get(e.id)!.has(w)).length * 4;
      if (score) hits.push({ score, evidence: e });
    }
    return hits.sort((a,b) => b.score-a.score).slice(0,20).map(h => h.evidence);
  }
  inspect(id: string) {
    const room = this.rooms.get(id);
    if (!room) throw Error('unknown-room');
    const records = this.byRoom.get(id)!;
    const section = records.find(e => e.kind === 'section' && e.clearHeight !== undefined);
    const schedule = records.find(e => e.kind === 'schedule' && e.expectedOpenings !== undefined);
    const openings = room.surfaces.reduce((n,f) => n + f.openings.length,0);
    const valid = geometryOK(room,this.rooms);
    const conflict = this.conflicts.has(id);
    const mismatch = section && Math.abs(section.clearHeight! - room.clearHeight) > 0.005;
    const missing = schedule && schedule.expectedOpenings! > openings;
    return { id, floor: room.floorId, adjacent: this.adjacent(id), openings,
      section: conflict ? 'conflict' : !section ? 'insufficient evidence' : mismatch ? 'height mismatch' : 'matches',
      schedule: conflict ? 'conflict' : !schedule ? 'insufficient evidence' : missing ? 'missing opening' :
        schedule.expectedOpenings === openings ? 'matches' : 'unexpected opening',
      provisional: !valid || conflict || !!mismatch || !!missing || room.st.clearHeight !== 'confirmed' && room.st.clearHeight !== 'extracted',
      reviewSurfaces: room.surfaces.filter(f => f.boundary === 'unresolved' || f.openings.some(o => o.conflict)).map(f => f.id),
      quantity: { floorAreaM2: room.floorArea, clearHeightM: room.clearHeight, airVolumeM3: room.airVolume,
        formula: room.top.kind === 'flat' ? 'floor area × clear height' : 'enclosed shell volume' },
      citations: records.map(({id,sheet,entity,revision}) => ({id,sheet,entity,revision})) };
  }
  // Exact disclosure used both by consent preview and by the adapter. Keep drawing names, coordinates and files local.
  view(ids: string[]): RevisionView {
    const view: RevisionView = { revision: this.revision, rooms: new Map(), entities: new Map() };
    for (const id of ids) {
      const room = this.rooms.get(id);
      if (!room || this.conflicts.has(id)) continue;
      view.rooms.set(id, { category: room.category });
      for (const e of this.byRoom.get(id)!.filter(e => e.kind !== 'opening').slice(0,5))
        view.entities.set(e.id, { kind:e.kind, text:e.text.slice(0,100) });
    }
    return view;
  }
}
