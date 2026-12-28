import type {Project,Space} from './types';
import type {Answers} from './build';

export type Delta={kind:'added'|'deleted'|'modified'; before?:Space; after?:Space; fields:string[]; review:boolean};
const key=(s:Space)=>JSON.stringify([s.source.file,s.source.entity]);
const encode=(v:unknown)=>JSON.stringify(v,(_k,x)=>typeof x==='number'?Math.round(x*1e5)/1e5:x);
const signature=(s:Space)=>({
  label:[s.rawName,s.name,s.number],
  outline:s.rings,
  levels:[s.floorId,s.z0,s.top,s.clearHeight,s.enclosedVolume],
  boundaries:s.surfaces.map(x=>[x.kind,x.boundary,x.adjacentSpaceId,x.grossArea,x.azimuth]),
  openings:s.surfaces.flatMap(x=>x.openings.map(o=>[x.id,o.type,o.t0,o.width,o.height,o.sill]))
});
export function changes(before:Project,after:Project,answers:Answers):Delta[]{
  const index=(spaces:Space[])=>{
    const map=new Map(spaces.map(s=>[key(s),s]));
    if(map.size!==spaces.length)throw Error('Duplicate source identities. Resolve matching before replacing this drawing.');
    return map;
  };
  const old=index(before.building.spaces),next=index(after.building.spaces);
  const result:Delta[]=[];
  for(const [id,a] of old){
    const b=next.get(id);
    const review=!!(answers.spaces[a.id]||answers.comments?.[a.id]);
    if(!b){result.push({kind:'deleted',before:a,fields:['removed or unmatched'],review});continue;}
    const x=signature(a),y=signature(b);
    const fields=(Object.keys(x) as (keyof typeof x)[]).filter(k=>encode(x[k])!==encode(y[k]));
    if(before.north.deg!==after.north.deg)fields.push('boundaries');
    if(fields.length)result.push({kind:'modified',before:a,after:b,fields:[...new Set(fields)],review:review||fields.includes('label')});
  }
  for(const [id,b] of next)if(!old.has(id))result.push({kind:'added',after:b,fields:['new or unmatched'],review:false});
  return result;
}
