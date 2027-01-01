import type { Space } from './types';

// Floor order is the building schedule order, independent of names and room numbers.
type Target = Pick<Space,'id'|'floorId'|'category'|'ceiling'> & {spaceType?: string; st: Pick<Space['st'],'clearHeight'>};
export function heightRange(floors: {id:string}[], spaces: Target[], overrides: Record<string,{clearHeight?:number}>,
  category:string, first:string, last:string) {
  const start=floors.findIndex(f=>f.id===first), end=floors.findIndex(f=>f.id===last);
  if(start<0 || end<start) return null;
  const ids=new Set(floors.slice(start,end+1).map(f=>f.id));
  const matches=spaces.filter(s=>(s.spaceType===category || s.category===category) && ids.has(s.floorId));
  const targets=matches.filter(s=>s.ceiling!=='not-applicable' && overrides[s.id]?.clearHeight==null &&
    ['assumed','missing'].includes(s.st.clearHeight)).map(s=>s.id);
  return {targets, kept:matches.length-targets.length};
}
