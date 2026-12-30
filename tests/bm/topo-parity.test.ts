// The topology engine with v1's decisions as fixed costs ('v2-parity') must give v1's rooms on every public sample
// plan: same count, same floor areas (to 0.01 m²) and the same labels. Guards the switch of the room-forming step.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { readDxf } from '../../src/lib/bm/dxf';
import { DEFAULT_SETTINGS } from '../../src/lib/bm/types';
import * as G from '../../src/lib/bm/geom';

const plans = ['BFP-TP-01', 'BFP-TP-02', 'BFP-TP-03', 'BFP-TP-04'];
const rooms = (file: string, engine: 'v1' | 'v2-parity' | 'v2') => {
  const b = new Uint8Array(fs.readFileSync(`tests/bm/real/${file}-clean.dxf`));
  const r = readDxf(b, file + '.dxf', file, { arcTol: DEFAULT_SETTINGS.arcTol, bytes: b.length, engine });
  return r.rooms.map((x) => `${(G.ringsArea([x.ring, ...(x.holes || [])])).toFixed(2)}|${(x.labels || []).filter((l) => l.kind === 'name').map((l) => l.text.replace(/\s+/g, ' ')).sort().join('/')}`).sort();
};

describe('topology engine parity with v1', () => {
  for (const f of plans) it(f, () => { expect(rooms(f, 'v2-parity')).toEqual(rooms(f, 'v1')); });
});
