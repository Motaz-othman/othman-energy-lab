// Windows and doors read from plan cuts against the IFC model they were cut from (IfcWindow / IfcDoor, same coordinates).
// An IFC opening counts as found when a drawing opening lies within 0.6 m of it; type and width are then compared.
// Not for blind sets. Usage: vite-node tools/bm-validate/openings.ts <model.ifc> <dxfDir> <prefix> [--engine v1|v2]
import fs from 'node:fs'; import path from 'node:path'; import * as W from 'web-ifc';
import { readDxf } from '../../src/lib/bm/dxf'; import { readIfc } from '../../src/lib/bm/ifc';
const args = process.argv.slice(2); const ei = args.indexOf('--engine'); const engine = (ei >= 0 ? args.splice(ei, 2)[1] : 'v1') as any;
const [ifc, dir, prefix] = args;
const manifest = JSON.parse(fs.readFileSync(new URL('../../tests/bm/corpus/manifest.json', import.meta.url), 'utf8'));
if (manifest.sets.some((x: any) => x.split === 'blind' && x.prefix === prefix)) { console.error('not for blind sets'); process.exit(2); }
const api = new (W as any).IfcAPI(); await api.Init();
const model = readIfc(W as any, api, new Uint8Array(fs.readFileSync(ifc)), path.basename(ifc));
const man = JSON.parse(fs.readFileSync(`${dir}/${prefix}-manifest.json`, 'utf8'));
const tot: Record<string, number> = { ifcWin: 0, ifcDoor: 0, foundWin: 0, foundDoor: 0, typeOk: 0, width5: 0, width10: 0, drawn: 0, extra: 0 };
for (const m of man) {
  const ref = model.openings.filter((o) => o.floorKey === m.floorKey);
  const b = new Uint8Array(fs.readFileSync(`${dir}/${m.file}`));
  const got = readDxf(b, m.file, m.file, { arcTol: 0.02, bytes: b.length, engine }).openings;
  const used = new Set<number>(); let f = { win: 0, door: 0, typeOk: 0, w5: 0, w10: 0 };
  for (const o of ref) {
    if (o.type === 'window') tot.ifcWin++; else tot.ifcDoor++;
    let k = -1, best = 0.6;
    got.forEach((g, i) => { if (used.has(i)) return; const d = Math.hypot(g.at[0] - o.at[0], g.at[1] - o.at[1]); if (d < best) { best = d; k = i; } });
    if (k < 0) continue; used.add(k); const g = got[k];
    if (o.type === 'window') f.win++; else f.door++;
    if (g.type === o.type) f.typeOk++;
    const dw = Math.abs(g.width - o.width); if (dw <= 0.05) f.w5++; if (dw <= 0.10) f.w10++;
  }
  const extra = got.length - used.size;
  console.log(`${m.floor}: IFC windows ${ref.filter((o) => o.type === 'window').length}, doors ${ref.filter((o) => o.type !== 'window').length} | found windows ${f.win}, doors ${f.door} | type right ${f.typeOk} | width ±5 cm ${f.w5}, ±10 cm ${f.w10} | drawing openings ${got.length} (${extra} with no IFC opening)`);
  tot.foundWin += f.win; tot.foundDoor += f.door; tot.typeOk += f.typeOk; tot.width5 += f.w5; tot.width10 += f.w10; tot.drawn += got.length; tot.extra += extra;
}
const pc = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : '-') + ' %', found = tot.foundWin + tot.foundDoor;
console.log(`ALL ${prefix} (${engine}): windows found ${pc(tot.foundWin, tot.ifcWin)} (${tot.foundWin}/${tot.ifcWin}), doors found ${pc(tot.foundDoor, tot.ifcDoor)} (${tot.foundDoor}/${tot.ifcDoor}) | of found: type right ${pc(tot.typeOk, found)}, width ±5 cm ${pc(tot.width5, found)}, ±10 cm ${pc(tot.width10, found)} | drawing openings with no IFC opening ${tot.extra}/${tot.drawn}`);
