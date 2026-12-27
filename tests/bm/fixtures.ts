// Synthetic reference buildings with hand-computed quantities (mm drawings). No third-party drawings are used.
import { dxf, rect } from './dxf-writer';

// 1) simple single-floor building, 20 × 10 m outside, 200 mm external walls, 100 mm partitions
export const SIMPLE = dxf({
  units: 4,
  rooms: [
    { pts: rect(200, 200, 9950, 9800), label: ['101', 'OFFICE'] },
    { pts: rect(10050, 5050, 19800, 9800), label: ['102', 'MEETING ROOM'] },
    { pts: rect(10050, 200, 19800, 4950), label: ['103', 'TOILET'] },
  ],
  inserts: [
    { block: 'WIN-1', at: [4000, 0], sx: 2000 },                    // south wall of 101, 2.0 m
    { block: 'WIN-1', at: [16000, 10000], sx: 1500, rot: 180 },     // north wall of 102, 1.5 m (block placed from the outside face)
    { block: 'DOOR-900', at: [10000, 7000], rot: 90 },              // 101 ↔ 102
    { block: 'NORTH-ARROW', at: [-3000, 0], rot: 30 },              // north 30° anticlockwise from plan up → 330° clockwise
  ],
});

// 2) multi-floor building with a lift shaft and a riser running through all floors, a store and a stair,
// one floor per file; levels from a section drawing (FFL marks)
const core = (lvl: number) => [
  { pts: rect(200, 200, 11950, 11800), label: [`${lvl}01`, 'OPEN PLAN OFFICE'] },
  { pts: rect(12050, 6050, 14950, 11800), label: [`${lvl}02`, 'LIFT'] },
  { pts: rect(12050, 4050, 14950, 5950), label: [`${lvl}03`, 'ELECTRICAL RISER'] },
  { pts: rect(15050, 200, 19800, 11800), label: [`${lvl}04`, lvl === 0 ? 'STORE' : 'MEETING ROOM'] },
  { pts: rect(12050, 200, 14950, 3950), label: [`${lvl}05`, 'STAIR'] },
];
export const MULTI = {
  'Ground floor.dxf': dxf({ units: 4, rooms: core(0), inserts: [{ block: 'NORTH-ARROW', at: [-3000, 0], rot: 0 }, { block: 'WIN-1', at: [2000, 0], sx: 3000 }] }),
  'First floor.dxf': dxf({ units: 4, rooms: core(1), inserts: [{ block: 'WIN-1', at: [2000, 0], sx: 3000 }, { block: 'WIN-1', at: [16000, 0], sx: 2000, attrs: { HEIGHT: '1800', SILL: '600' } }] }),
  'Second floor.dxf': dxf({ units: 4, rooms: core(2).filter((r) => !r.label[1].startsWith('MEETING')), inserts: [] }),
  'Section A-A.dxf': dxf({ units: 4, rooms: [], texts: [
    { at: [0, 0], text: 'GROUND FLOOR FFL +0.000' }, { at: [0, 4000], text: 'FIRST FLOOR FFL +4.000' },
    { at: [0, 7600], text: 'SECOND FLOOR FFL +7.600' }, { at: [0, 11200], text: 'ROOF SSL +11.200' },
  ] }),
};

// 3) irregular plan: L-shaped room, a curved (semicircular) glazed bay, and a room under a mono-pitch roof (via answers)
const R = 3000;
export const CURVED = dxf({
  units: 4,
  rooms: [
    // L-shape: 10 × 8 minus 4 × 4 corner
    { pts: [[0, 0], [10000, 0], [10000, 4000], [6000, 4000], [6000, 8000], [0, 8000]], label: ['001', 'OFFICE'] },
    // semicircular bay on the east side of a 6 × 6 room: straight edge 6 m + half circle radius 3 m
    { pts: [[10100, 4100], [16100, 4100], [16100, 10100], [10100, 10100]], bulges: [0, 1, 0, 0], label: ['002', 'LOBBY'] },
  ],
});
