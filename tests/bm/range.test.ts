import { expect, it } from 'vitest';
import { heightRange } from '../../src/lib/bm/range';
import { coordinate } from '../../src/lib/bm/coordinate';
import { buildProject, emptyAnswers } from '../../src/lib/bm/build';
import type { RawRoom } from '../../src/lib/bm/types';

it('limits height edits to offices on levels 5–34 and preserves exceptions',()=>{
  const rooms:RawRoom[]=[];
  for(let level=4;level<=35;level++){
    const floorKey='Level '+String(level).padStart(2,'0');
    for(let j=0;j<(level>=5&&level<=34?level<15?29:28:1);j++){
      const x=(j%6)*4,y=Math.floor(j/6)*4;
      rooms.push({floorKey,name:'Office',number:String(j+1),ref:{file:floorKey,entity:String(j)},
        ring:[[x,y],[x+4,y],[x+4,y+4],[x,y+4]]});
    }
  }
  rooms[2].clearHeight=2.7;
  const coordinated=coordinate([{floors:[],rooms,openings:[],drawing:[],sources:[],findings:[],levelMarks:[]}]);
  const answers=emptyAnswers();
  const {spaces,floors}=buildProject(coordinated,answers).building;
  expect(floors).toHaveLength(32);
  const exception=spaces.find(s=>s.floorId===floors[10].id)!.id;
  answers.spaces[exception]={clearHeight:2.65};
  const plan=heightRange(floors,spaces,answers.spaces,'office',floors[1].id,floors[30].id)!;
  expect(plan.targets).toHaveLength(848);
  expect(plan.kept).toBe(2);
  for(const id of plan.targets) answers.spaces[id]={clearHeight:2.8};
  const result=buildProject(coordinated,answers).building.spaces;
  expect(result.filter(s=>s.st.clearHeight==='confirmed'&&s.clearHeight===2.8)).toHaveLength(848);
  expect(result.find(s=>s.id===exception)?.clearHeight).toBe(2.65);
  expect(result.filter(s=>s.st.clearHeight==='extracted'&&s.clearHeight===2.7)).toHaveLength(1);
  expect(heightRange(floors,spaces,{},'office',floors[3].id,floors[1].id)).toBeNull();
},30000);
