import { expect, it } from 'vitest';
import { splitRoom } from '../../src/lib/bm/arch/edit';
import { ringsArea } from '../../src/lib/bm/geom';
import type { RawRoom } from '../../src/lib/bm/types';

const room: RawRoom = { ref: {file:'test',entity:'hall'}, floorKey:'1', ring:[[0,0],[10,0],[10,2],[0,2]] };

it('cuts a narrow hall exactly twice without clipping off a corner on a tilted stroke',()=>{
  const parts=splitRoom(room,[8,0],[8.25,2]);
  expect(parts).toHaveLength(2);
  expect(parts.map(p=>ringsArea(p)).sort((a,b)=>a-b)).toEqual([3.75,16.25]);
});
it('rejects a short interior stroke, a tiny leftover and a cut across two arms',()=>{
  expect(splitRoom(room,[8,.8],[8,1.2])).toEqual([]);
  expect(splitRoom(room,[.01,0],[.01,2])).toEqual([]);
  const u:RawRoom={...room,ring:[[0,0],[6,0],[6,4],[4,4],[4,2],[2,2],[2,4],[0,4]]};
  expect(splitRoom(u,[0,3],[6,3])).toEqual([]);
});
