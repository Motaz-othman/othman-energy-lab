// Accuracy assessment on drawings kept on this computer (never committed or uploaded): their reference is a per-tag area
// take-off (tag -> { tags, area, edge }) prepared from the drawing itself, so it is diagnostic, not independent.
//   tags:  vite-node tools/bm-validate/assess-private.ts tags <plan.dxf> <ref.json> <out.json>
//          the position of each reference tag in the drawing (texts are drawing data, the same for every configuration)
//   score: vite-node tools/bm-validate/assess-private.ts score <out.json> (<tags.json> <ref.json>)... + <label>=<dump.json>...
// Rules as .scan/cmpx.ts: a tag drawn more than once is skipped; a reference room with several tags or on the drawing
// edge is ambiguous and scored on its own; area is right within 5 % or 0.25 m2; a model space holding another reference
// tag is a merge. Output holds counts and tag ids only (no room names).
import fs from 'node:fs'; import path from 'node:path';
import * as G from '../../src/lib/bm/geom';

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'tags') {
  const { readDxf } = await import('../../src/lib/bm/dxf');
  const [dxf, refFile, out] = rest; const b = new Uint8Array(fs.readFileSync(dxf)); const ref = JSON.parse(fs.readFileSync(refFile, 'utf8'));
  const r: any = readDxf(b, path.basename(dxf), path.basename(dxf), { arcTol: 0.02, bytes: b.length });
  const tags = (r.arch?.[0]?.tags || []).filter((t: any) => ref[t.text]).map((t: any) => ({ text: t.text, at: t.at }));
  fs.writeFileSync(out, JSON.stringify({ file: path.basename(dxf), tags }));
  console.log(`${path.basename(dxf)}: ${tags.length} reference tags placed of ${Object.keys(ref).length}`);
} else if (mode === 'score') {
  const out = rest.shift()!; const k = rest.indexOf('+'); const sets: { tags: any; ref: any }[] = [];
  for (let i = 0; i < k; i += 2) sets.push({ tags: JSON.parse(fs.readFileSync(rest[i], 'utf8')), ref: JSON.parse(fs.readFileSync(rest[i + 1], 'utf8')) });
  const res: Record<string, any> = {};
  for (const cf of rest.slice(k + 1)) {
    const [label, file] = cf.split('='); const d = JSON.parse(fs.readFileSync(file, 'utf8')); const T: Record<string, number> = {}; const inc = (x: string, n = 1) => (T[x] = (T[x] || 0) + n);
    const failTags: Record<string, string[]> = {};
    for (const { tags, ref } of sets) {
      const sp = d.spaces.filter((s: any) => s.floorId === tags.file || d.floors.length === 1);
      const cnt: Record<string, number> = {}; for (const t of tags.tags) cnt[t.text] = (cnt[t.text] || 0) + 1;
      const pos = new Map<string, any>(tags.tags.map((t: any) => [t.text, t.at]));
      const holder = (t: string) => { const at = pos.get(t); return at ? sp.find((s: any) => G.pointInRings(at, s.rings)) : undefined; };
      const tagsIn = (s: any) => tags.tags.filter((t: any) => cnt[t.text] === 1 && G.pointInRings(t.at, s.rings)).map((t: any) => t.text);
      for (const [t, g] of Object.entries<any>(ref)) {
        if (cnt[t] > 1) { inc('dupTag'); continue; } if (!pos.has(t)) { inc('tagNotInDrawing'); continue; }
        const amb = g.tags.length > 1 || g.edge; const pre = amb ? 'amb.' : ''; inc(pre + 'n');
        const s = holder(t); if (!s) { inc(pre + 'missing'); (failTags[pre + 'missing'] ||= []).push(t); continue; }
        inc(pre + 'found');
        if (amb) { const ks = new Set(g.tags.map((u: string) => holder(u)).filter(Boolean)); const sum = [...ks].reduce((q: number, x: any) => q + x.floorArea, 0); if (Math.abs(sum - g.area) <= 0.05 * g.area) inc('amb.ok'); continue; }
        const others = tagsIn(s).filter((u: string) => u !== t);
        if (others.length) { inc('merged'); (failTags.merged ||= []).push(t); }
        const ok = !others.length && (Math.abs(s.floorArea - g.area) <= 0.05 * g.area || Math.abs(s.floorArea - g.area) <= 0.25);
        if (ok) inc('area5'); else if (!others.length) { inc('areaOff'); (failTags.areaOff ||= []).push(t); }
        if (String(s.number || '').trim() === t || String(s.name || '').includes(t)) inc('tagAsNumber');
        if (s.category && s.category !== 'other') inc('classified');
        if (s.st?.category === 'ai-inferred') inc('catAi');
        const fl = s.flagged.length > 0; if (ok) { inc('okN'); if (fl) inc('okFlagged'); } else { inc('wrong'); if (fl) inc('wrongFlagged'); else inc('silent'); }
        // which warnings flag wrong and correct rooms (codes only)
        for (const c of s.flagged) inc((ok ? 'flagOk.' : 'flagWrong.') + c);
        // info-level reciprocity residues per room (checks + thermal), bucketed: their power to separate wrong rooms
        { const n = Math.max(s.info?.['check:adjacency-reciprocity'] || 0, s.info?.['thermal:thermal-reciprocity'] || 0); inc((ok ? 'resOk.' : 'resWrong.') + (n >= 4 ? '4+' : String(n)));
          if (!s.flagged.length && n >= 1) inc((ok ? 'silentRes1.ok' : 'silentRes1.wrong')); if (!s.flagged.length && n >= 2) inc((ok ? 'silentRes2.ok' : 'silentRes2.wrong')); }
        inc('absErr', Math.abs(s.floorArea - g.area)); inc('refArea', g.area);
      }
      T['modelSpaces'] = (T['modelSpaces'] || 0) + sp.length;
      T['spacesWithoutTag'] = (T['spacesWithoutTag'] || 0) + sp.filter((s: any) => s.floorArea >= 1 && !tagsIn(s).length).length;
    }
    T['warnings'] = d.findings.filter((x: any) => x.severity !== 'info' && !x.resolved).length; T['checks'] = d.checks?.length ?? NaN; T['thermal'] = d.thermal?.length ?? NaN;
    res[label] = { T, failTags };
    const pc = (a = 0, n = 0) => (n ? ((100 * a) / n).toFixed(1) : '-') + '%';
    console.log(`${label}: tags ${T.n} | found ${pc(T.found, T.n)} | area5 ${pc(T.area5, T.n)} | merged ${T.merged || 0} | missing ${T.missing || 0} | area off ${T.areaOff || 0} | abs err ${pc(T.absErr, T.refArea)} | ambiguous ${T['amb.ok'] || 0}/${T['amb.n'] || 0} | tag as number ${pc(T.tagAsNumber, T.found)} | silent ${T.silent || 0}/${T.wrong || 0} | okFlagged ${T.okFlagged || 0}/${T.okN || 0} | spaces w/o tag ${T.spacesWithoutTag} | warnings ${T.warnings}`);
  }
  fs.writeFileSync(out, JSON.stringify(res, null, 1));
}
