// A 10 x 6 m room (mm drawing, 100 mm walls) with a 0.1 m wall stub from the north wall down to y = 2 m at x = 5 m and
// two room tags: the detector divides it along the stub's continuation (a virtual division over the last 2 m).
import { dxf } from './dxf-writer';
type P = [number, number];
const W = 'A-WALL', L = (a: P, b: P): [P, P, string] => [a, b, W];
export const STUB_PLAN = dxf({
  units: 4, rooms: [],
  lines: [
    L([-100, -100], [10100, -100]), L([10100, -100], [10100, 6100]), L([10100, 6100], [-100, 6100]), L([-100, 6100], [-100, -100]),
    L([0, 0], [10000, 0]), L([10000, 0], [10000, 6000]), L([10000, 6000], [5050, 6000]), L([4950, 6000], [0, 6000]), L([0, 6000], [0, 0]),
    L([5050, 6000], [5050, 2000]), L([5050, 2000], [4950, 2000]), L([4950, 2000], [4950, 6000]),
  ],
  texts: [{ at: [2500, 4000], text: '101\\PSTUDIO', layer: 'A-AREA-IDEN' }, { at: [7500, 4000], text: '102\\POFFICE', layer: 'A-AREA-IDEN' }],
});
