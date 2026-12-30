import { solveRooms } from '../../../src/lib/bm/topo/solve';
import { readDxf } from '../../../src/lib/bm/dxf';
const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
(globalThis as any).synth = (n: number) => {
  const s = 4, solids: any[] = [], seps: any[] = [], labels: any[] = [];
  for (let i = 0; i <= n; i++) solids.push({ id: 'V' + i, ring: box(i * s - 0.1, -0.1, i * s + 0.1, n * s + 0.1), kind: 'wall' });
  for (let j = 0; j <= n; j++) for (let i = 0; i < n; i++) {
    solids.push({ id: `H${i}_${j}a`, ring: box(i * s + 0.1, j * s - 0.1, i * s + 1.5, j * s + 0.1), kind: 'wall' });
    solids.push({ id: `H${i}_${j}b`, ring: box(i * s + 2.5, j * s - 0.1, i * s + s - 0.1, j * s + 0.1), kind: 'wall' });
    seps.push({ id: `D${i}_${j}`, ring: box(i * s + 1.5, j * s - 0.1, i * s + 2.5, j * s + 0.1), kind: j === 0 || j === n ? 'door' : 'opening', cost: j === 0 || j === n ? -2 : -1 });
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) labels.push({ id: `L${i}_${j}`, at: [i * s + 2, j * s + 2], text: `#${i}.${j}`, room: true });
  const t = performance.now(); const sol = solveRooms(solids, seps, labels); (globalThis as any).keep = sol;
  return { ms: Math.round(performance.now() - t), regions: sol.regions.length };
};
(globalThis as any).dxf = (b64: string, engine: string) => {
  const bin = atob(b64), b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  const t = performance.now(); const r = readDxf(b, 'x.dxf', 'F', { arcTol: 0.02, bytes: b.length, engine: engine as any }); (globalThis as any).keep = r;
  return { ms: Math.round(performance.now() - t), rooms: r.rooms.length };
};
