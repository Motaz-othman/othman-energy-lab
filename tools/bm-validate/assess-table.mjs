// Accuracy assessment, step 3: the consolidated numbers per metric and configuration from assess-score.ts outputs
// (IFC plan-cut sets, pooled) with failure counts and causes. Usage: node tools/bm-validate/assess-table.mjs <score.json>...
import fs from 'node:fs';
const files = process.argv.slice(2), pool = {}, causes = {};
for (const f of files) { const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const [label, r] of Object.entries(j.results)) { const P = (pool[label] ||= {}); for (const [k, v] of Object.entries(r.T)) if (Number.isFinite(v)) P[k] = (P[k] || 0) + v;
    const C = (causes[label] ||= {}); for (const [m, by] of Object.entries(r.byCause)) for (const [c, n] of Object.entries(by)) ((C[m] ||= {})[c] = (C[m][c] || 0) + n); } }
const pc = (a = 0, n = 0) => (n ? ((100 * a) / n).toFixed(1) + ' %' : 'n/a');
const rows = [
  ['Rooms detected (label inside a room)', (T) => pc(T['det.found'], T['ref.spaces']), (T) => (T['det.missing'] || 0), 'room detection'],
  ['Rooms not merged with another', (T) => pc((T['det.found'] || 0) - (T['det.merged'] || 0), T['ref.spaces']), (T) => T['det.merged'] || 0, 'merged rooms'],
  ['Split fragments', (T) => String(T['det.fragments'] || 0), (T) => T['det.fragments'] || 0, 'split rooms'],
  ['False rooms (outside every reference space)', (T) => String(T['det.false'] || 0), (T) => T['det.false'] || 0, 'false rooms'],
  ['Area within 5 % (all reference spaces)', (T) => pc(T['geo.area5'], T['ref.spaces']), (T) => (T['ref.spaces'] || 0) - (T['geo.area5'] || 0), 'room area'],
  ['Footprint IoU >= 0.9 (one-to-one rooms)', (T) => pc(T['geo.iou90'], T['geo.n']), (T) => (T['geo.n'] || 0) - (T['geo.iou90'] || 0), null],
  ['Perimeter within 5 % (one-to-one)', (T) => pc(T['geo.perim5'], T['geo.n']), (T) => (T['geo.n'] || 0) - (T['geo.perim5'] || 0), 'room perimeter'],
  ['Air volume within 5 % of ref. area x stated height', (T) => pc(T['geo.vol5'], T['geo.n']), (T) => (T['geo.n'] || 0) - (T['geo.vol5'] || 0), null],
  ['Overlapping model spaces (pairs > 0.1 m2)', (T) => String(T['geo.overlapPairs'] || 0), (T) => T['geo.overlapPairs'] || 0, null],
  ['External wall length vs IFC boundary (+-0.5 m/10 %)', (T) => pc(T['wall.ext'], T['wall.n']), (T) => (T['wall.n'] || 0) - (T['wall.ext'] || 0), 'external walls'],
  ['External wall length vs IFC or outline reference', (T) => pc(T['wall.extEither'], T['wall.n']), (T) => (T['wall.n'] || 0) - (T['wall.extEither'] || 0), null],
  ['Internal partition length vs IFC', (T) => pc(T['wall.int'], T['wall.n']), (T) => (T['wall.n'] || 0) - (T['wall.int'] || 0), 'internal partitions'],
  ['Horizontal adjacency precision', (T) => pc(T['hadj.tp'], T['hadj.model']), (T) => (T['hadj.model'] || 0) - (T['hadj.tp'] || 0), null],
  ['Horizontal adjacency recall', (T) => pc(T['hadj.tp'], T['hadj.ref']), (T) => (T['hadj.ref'] || 0) - (T['hadj.tp'] || 0), 'horizontal adjacency'],
  ['Vertical adjacency precision', (T) => pc(T['vadj.tp'], T['vadj.model']), (T) => (T['vadj.model'] || 0) - (T['vadj.tp'] || 0), null],
  ['Vertical adjacency recall', (T) => pc(T['vadj.tp'], T['vadj.ref']), (T) => (T['vadj.ref'] || 0) - (T['vadj.tp'] || 0), null],
  ['Roof exposure within 1 m2/10 %', (T) => pc(T['vexp.roof'], T['vexp.n']), (T) => (T['vexp.n'] || 0) - (T['vexp.roof'] || 0), 'roof exposure'],
  ['  of which partial roof exposure', (T) => pc(T['vexp.partialRoof'], T['vexp.partialRoofN']), (T) => (T['vexp.partialRoofN'] || 0) - (T['vexp.partialRoof'] || 0), null],
  ['Floor exposure within 1 m2/10 %', (T) => pc(T['vexp.floor'], T['vexp.n']), (T) => (T['vexp.n'] || 0) - (T['vexp.floor'] || 0), 'floor exposure'],
  ['  of which partial floor exposure', (T) => pc(T['vexp.partialFloor'], T['vexp.partialFloorN']), (T) => (T['vexp.partialFloorN'] || 0) - (T['vexp.partialFloor'] || 0), null],
  ['Windows found (IFC windows)', (T) => pc(T['op.foundWin'], T['op.refWin']), (T) => (T['op.refWin'] || 0) - (T['op.foundWin'] || 0), 'windows'],
  ['Windows found (visible in the drawing)', (T) => pc(T['op.foundVisWin'], T['op.visWin']), (T) => (T['op.visWin'] || 0) - (T['op.foundVisWin'] || 0), null],
  ['Doors found (visible in the drawing)', (T) => pc(T['op.foundVisDoor'], T['op.visDoor']), (T) => (T['op.visDoor'] || 0) - (T['op.foundVisDoor'] || 0), null],
  ['Doors found (IFC doors)', (T) => pc(T['op.foundDoor'], T['op.refDoor']), (T) => (T['op.refDoor'] || 0) - (T['op.foundDoor'] || 0), 'doors'],
  ['Opening type right (found)', (T) => pc(T['op.type'], (T['op.foundWin'] || 0) + (T['op.foundDoor'] || 0)), (T) => (T['op.foundWin'] || 0) + (T['op.foundDoor'] || 0) - (T['op.type'] || 0), 'opening type'],
  ['Opening width within 10 cm (found)', (T) => pc(T['op.w10'], (T['op.foundWin'] || 0) + (T['op.foundDoor'] || 0)), (T) => (T['op.foundWin'] || 0) + (T['op.foundDoor'] || 0) - (T['op.w10'] || 0), null],
  ['Drawing openings with no IFC opening', (T) => `${T['op.extra'] || 0} of ${T['op.model'] || 0}`, (T) => T['op.extra'] || 0, null],
  ['Exterior glazing: placed on exterior walls / IFC visible exterior (m2)', (T) => T['glz.refVisExt'] == null ? 'n/a' : `${(T['glz.modelExt'] || 0).toFixed(0)} / ${(T['glz.refVisExt'] || 0).toFixed(0)}`, () => '', null],
  ['Exterior glazing on matched rooms: placed / IFC widths at model height / IFC (m2)', (T) => T['glz.refMatched'] == null ? 'n/a' : `${(T['glz.modelMatched'] || 0).toFixed(0)} / ${(T['glz.refMatchedModelH'] || 0).toFixed(0)} / ${(T['glz.refMatched'] || 0).toFixed(0)}`, () => '', null],
  ['Glazing area placed / IFC visible / IFC all (m2)', (T) => `${(T['glz.model'] || 0).toFixed(0)} / ${(T['glz.refVis'] || 0).toFixed(0)} / ${(T['glz.ref'] || 0).toFixed(0)}`, () => '', null],
  ['Room number right (one-to-one)', (T) => pc(T['id.number'], T['id.n']), (T) => (T['id.n'] || 0) - (T['id.number'] || 0), 'room number'],
  ['Room name right (one-to-one)', (T) => pc(T['id.name'], T['id.n']), (T) => (T['id.n'] || 0) - (T['id.name'] || 0), 'room name'],
  ['Category right (reviewer reference)', (T) => pc(T['cls.right'], T['cls.n']), (T) => T['cls.wrong'] || 0, 'classification'],
  ['  wrong category with no review prompt', (T) => String(T['cls.wrongSettled'] || 0), (T) => T['cls.wrongSettled'] || 0, null],
  ['Conditioning right', (T) => pc(T['cond.right'], T['cls.n']), (T) => T['cond.wrong'] || 0, 'conditioning'],
  ['Wrong rooms with a warning (flagged / wrong)', (T) => pc(T['warn.wrongFlagged'], T['warn.wrong']), (T) => T['warn.silent'] || 0, 'silent errors'],
  ['Correct rooms with a warning anyway', (T) => pc(T['warn.okFlagged'], T['warn.ok']), (T) => T['warn.okFlagged'] || 0, 'unnecessary warnings'],
  ['False rooms with a warning', (T) => `${T['warn.falseFlagged'] || 0} of ${T['warn.falseRooms'] || 0}`, (T) => (T['warn.falseRooms'] || 0) - (T['warn.falseFlagged'] || 0), null],
  ['Corrections needed: geometry (rooms)', (T) => String(T['eng.geomFixes'] || 0), () => '', null],
  ['Corrections needed: category + conditioning', (T) => String(T['eng.idFixes'] || 0), () => '', null],
  ['Warnings + checks shown to the engineer', (T) => String(T['eng.prompts'] || 0), () => '', null],
];
const labels = Object.keys(pool);
console.log('| Metric | ' + labels.map((l) => l + ' (accuracy / failures)').join(' | ') + ' | Causes (' + labels.at(-1) + ') |');
console.log('|---|' + labels.map(() => '---|').join('') + '---|');
for (const [name, acc, nf, metric] of rows) {
  const c = metric && causes[labels.at(-1)]?.[metric] ? Object.entries(causes[labels.at(-1)][metric]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('; ') : '';
  console.log(`| ${name} | ${labels.map((l) => `${acc(pool[l])} / ${nf(pool[l])}`).join(' | ')} | ${c} |`);
}
console.log('\nFailures by class (' + labels.join(' / ') + '):');
const cls = (c) => /^(genuine|propagated: genuine|identification)/.test(c) ? 'genuine geometry or identification error' : /missing architectural|propagated: missing/.test(c) ? 'missing architectural information' : /reference incompat|propagated: reference/.test(c) ? 'incompatible convention or reference' : /warning on a correct/.test(c) ? 'unnecessary warning' : /unsupported/.test(c) ? 'unsupported interpretation' : 'other (' + c + ')';
const metrics = [...new Set(labels.flatMap((l) => Object.keys(causes[l] || {})))];
console.log('| Metric | ' + labels.map((l) => l + ': genuine / missing info / convention').join(' | ') + ' |'); console.log('|---|' + labels.map(() => '---|').join(''));
for (const m of metrics) console.log('| ' + m + ' | ' + labels.map((l) => { const by = {}; for (const [c, n] of Object.entries(causes[l]?.[m] || {})) by[cls(c)] = (by[cls(c)] || 0) + n; return `${by['genuine geometry or identification error'] || 0} / ${by['missing architectural information'] || 0} / ${by['incompatible convention or reference'] || 0}`; }).join(' | ') + ' |');
console.log('\nreference spaces', labels.map((l) => l + ' ' + pool[l]['ref.spaces']).join(', '));
