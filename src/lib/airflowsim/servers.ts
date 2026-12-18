// Server inlet sampling, shared by the results (field.ts) and the convergence monitor (ffdrunner.ts).
// Type-only imports, so the solver worker does not load the model builder.
import type { FfdModel, HallInput } from './ffdmodel';

/** Servers per rack: from the rack units per server when given (42 U rack), else the count (default 10). */
export const serverCount = (inp: Pick<HallInput, 'servers' | 'ruPerServer'>) =>
  inp.ruPerServer && inp.ruPerServer > 0 ? Math.max(1, Math.floor(42 / inp.ruPerServer)) : Math.max(1, Math.round(inp.servers ?? 10));

/** One server's inlet as a linear sampling of the temperature field: tIn = Σ w[q]·T[cells[q]] + rise. */
export interface ServerProbe { rackIdx: number; n: number; z0: number; z1: number; cells: number[]; w: number[] }

/** Sampling weights of every server inlet (or of `bands` equal-height bands): the air in front of the rack face, averaged over each share of
 *  the face height (vertical profile interpolated between the cell centres, width-weighted across the face). */
export function serverProbes(m: Pick<FfdModel, 'racks' | 'nx' | 'ny' | 'fz' | 'input'>, bands?: number): ServerProbe[] {
  const N = bands ?? serverCount(m.input), IJMAX = (m.nx + 2) * (m.ny + 2);
  const out: ServerProbe[] = [];
  m.racks.forEach((r, idx) => {
    // columns of front cells: key (i, j) -> list of [zc, cell], width weight
    const cols = new Map<number, { w: number; p: Array<[number, number]> }>();
    r.cells.forEach((c, q) => {
      const k = Math.floor(c / IJMAX), key = c % IJMAX, dz = m.fz[k] - m.fz[k - 1], zc = (m.fz[k] + m.fz[k - 1]) / 2;
      const col = cols.get(key) ?? { w: r.areas[q] / dz, p: [] };
      col.p.push([zc, c]); cols.set(key, col);
    });
    const top = Math.max(...r.cells.map((c) => m.fz[Math.floor(c / IJMAX)]));
    for (const col of cols.values()) col.p.sort((a, b) => a[0] - b[0]);
    const wsum = [...cols.values()].reduce((a, c) => a + c.w, 0);
    for (let n = 0; n < N; n++) {
      const z0 = (top * n) / N, z1 = (top * (n + 1)) / N, acc = new Map<number, number>();
      const add = (c: number, w: number) => acc.set(c, (acc.get(c) ?? 0) + w);
      for (const col of cols.values()) {
        const p = col.p, cw = col.w / wsum / 6;
        for (let q = 0; q < 6; q++) {
          const z = z0 + ((q + 0.5) * (z1 - z0)) / 6;
          if (z <= p[0][0]) { add(p[0][1], cw); continue; }
          let a = 1;
          while (a < p.length && z > p[a][0]) a++;
          if (a === p.length) { add(p[p.length - 1][1], cw); continue; }
          const t = (z - p[a - 1][0]) / (p[a][0] - p[a - 1][0]);
          add(p[a - 1][1], cw * (1 - t)); add(p[a][1], cw * t);
        }
      }
      out.push({ rackIdx: idx, n: n + 1, z0, z1, cells: [...acc.keys()], w: [...acc.values()] });
    }
  });
  return out;
}

/** Rise of the server intake above the air in front of the rack from rack-internal recirculation, K. */
export const serverRise = (m: Pick<FfdModel, 'input' | 'blankLeak'>) => ((m.blankLeak ?? 0) / (1 - (m.blankLeak ?? 0))) * m.input.dT;
