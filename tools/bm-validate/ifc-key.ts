// Answer key from a public IFC (independent of the drawing reader): IfcSpace footprints, numbers and names per storey -> json
// Usage: vite-node tools/bm-validate/ifc-key.ts model.ifc key.json
import fs from 'node:fs'; import * as W from 'web-ifc'; import { readIfc } from '../../src/lib/bm/ifc'; import * as G from '../../src/lib/bm/geom';
const [inp, out] = process.argv.slice(2);
const api = new (W as any).IfcAPI(); await api.Init();
const r = readIfc(W as any, api, new Uint8Array(fs.readFileSync(inp)), inp.split(/[\\/]/).pop()!);
const fl = new Map<string, number>(); for (const s of r.rooms) fl.set(s.floorKey, (fl.get(s.floorKey) || 0) + 1);
console.log(r.floors.map((f) => `${f.key} ${f.name} z=${f.elevation} rooms=${fl.get(f.key) || 0}`).join('\n'));
console.log('rooms', r.rooms.length, 'named', r.rooms.filter((s) => s.name).length, 'sample', r.rooms.slice(0, 6).map((s) => `${s.number}|${s.name}|${Math.abs(G.signedArea(s.ring)).toFixed(1)}`).join('  '));
fs.writeFileSync(out, JSON.stringify({ floors: r.floors, rooms: r.rooms.map((s) => ({ floorKey: s.floorKey, number: s.number, name: s.name, ring: s.ring, holes: s.holes, z0: s.z0 })) }));
