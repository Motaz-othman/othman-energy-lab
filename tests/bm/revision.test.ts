import {it,expect} from 'vitest';
import {dxf,rect} from './dxf-writer';
import {readDxf} from '../../src/lib/bm/dxf';
import {coordinate} from '../../src/lib/bm/coordinate';
import {buildProject,emptyAnswers} from '../../src/lib/bm/build';
import {changes} from '../../src/lib/bm/revision';
import {exportGbxml,verifyRoundTrip} from '../../src/lib/bm/gbxml';
const name='Ground.dxf';
const text=dxf({units:4,rooms:[{pts:rect(0,0,6000,5000),label:['101','OFFICE']}],
  inserts:[{block:'WIN-1',at:[1200,-100],sx:1000}]});
const model=coordinate([readDxf(text,name,name,{arcTol:.01,bytes:text.length})]);
it('matches source IDs, highlights modifications, keeps the previous revision intact',()=>{
 const a=emptyAnswers(),p=buildProject(model,a);
 const revised=structuredClone(model);
 revised.rooms[0].ring=revised.rooms[0].ring.map(([x,y])=>[x*2,y]);
 const id=p.building.spaces[0].id;
 a.spaces[id]={clearHeight:2.5};
 const q=buildProject(revised,a);
 const delta=changes(p,q,a);
 expect(delta.length).toBe(1);
 expect(delta[0].fields).toContain('outline');
 expect(delta[0].review).toBe(true);
 expect(q.building.spaces[0].clearHeight).toBe(2.5);
 expect(p.building.spaces[0].floorArea).toBe(30);
 expect(changes(p,p,a)).toEqual([]);
 expect(changes(p,{...q,building:{...q.building,spaces:[]}},a)[0].kind).toBe('deleted');
});
it('reclassifies an opening by entity and recalculates exported dimensions',()=>{
 const a=emptyAnswers(),o=model.openings[0];
 a.openingTypes={[o.ref.file+'|'+o.ref.entity]:'door'};
 const p=buildProject(model,a);
 expect(p.building.spaces.flatMap(s=>s.surfaces.flatMap(w=>w.openings)).map(x=>x.type)).toEqual(['door']);
 expect(verifyRoundTrip(p,exportGbxml(p).xml).ok).toBe(true);
 expect(o.type).toBe('window');
});
