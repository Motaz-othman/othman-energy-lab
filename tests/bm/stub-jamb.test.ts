// A doorway beside a wall corner whose jamb is drawn as its own small closed outline (accuracy stage, 2026-12-31).
// Mechanism established on the Clinic first floor (1C13): the jamb piece read as a column, a column face is never a wall
// end, so the 0.92 m gap had one jamb only, no opening was found, and the solver joined the room to a corridor strip
// through it. A stub attached to the walls is a jamb opposite a true wall end of the same thickness, in line, across a
// doorway-wide gap; a free-standing column is not.
import { describe, it, expect } from 'vitest';
import { readDxf } from '../../src/lib/bm/dxf';
import { coordinate } from '../../src/lib/bm/coordinate';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import { dxf, lwpoly } from './dxf-writer';

type P = [number, number];
const read = (text: string) => coordinate([readDxf(text, 'stub.dxf', 'stub.dxf', { arcTol: DEFAULT_SETTINGS.arcTol, bytes: text.length, engine: 'v2' } as any)]);
// office (0..2506) west of a corridor (2630..4630), mm, 124 mm walls drawn as loose lines; the party wall stops 920 mm
// short of the north wall, and the jamb north of the gap is a separate 124 x 154 outline on the column layer (a pier at the
// doorway; on the Clinic sheet the jamb piece read as a column from its loose lines). Its width differs from the wall's by
// drawing noise (0.4 µm), as on the Clinic sheet
const W = 'A-WALL', L = (a: P, b: P): [P, P, string] => [a, b, W];
const plan = () => dxf({
  units: 4, rooms: [],
  lines: [
    L([-124, -124], [4754, -124]), L([4754, -124], [4754, 4248]), L([4754, 4248], [-124, 4248]), L([-124, 4248], [-124, -124]),
    L([0, 0], [2506, 0]), L([2506, 0], [2506, 3050]), L([2506, 3050], [2630, 3050]), L([2630, 3050], [2630, 0]), L([2630, 0], [4630, 0]),
    L([4630, 0], [4630, 4124]), L([4630, 4124], [0, 4124]), L([0, 4124], [0, 0]),
  ],
  raw: [lwpoly([[2506.0004, 3970], [2630, 3970], [2630, 4124], [2506.0004, 4124]], 'A-COLS')],
  texts: [{ at: [1200, 2000], text: '101\\POFFICE', layer: 'A-AREA-IDEN' }, { at: [3600, 2000], text: '102\\PCORRIDOR', layer: 'A-AREA-IDEN' }],
});

describe('doorway jamb drawn as a separate outline beside a corner', () => {
  it('the gap is a doorway between two rooms', () => {
    const c: any = read(plan());
    const ops = (c.arch || []).flatMap((a: any) => a.openings).filter((o: any) => o.closed && Math.abs(o.width - 0.92) < 0.03);
    expect(ops).toHaveLength(1);
    expect(c.rooms).toHaveLength(2);
    const area = (n: string) => c.rooms.find((r: any) => r.labels.some((l: any) => l.text.includes(n)));
    expect(area('101')).toBeTruthy(); expect(area('102')).toBeTruthy();
  });
});
