// Record the current content hash of every indexable page in scripts/seo/lastmod.json (run after `npm run build`).
// Pages whose content changed (or that are new) get today's date; unchanged pages keep their date.
// Commit the updated file with the content change.
import fs from 'node:fs';
import { readPages, isIndexable } from './pages.mjs';
import { LASTMOD_FILE, readLastmod, today } from './generate.mjs';

const snap = readLastmod(), next = {};
let changed = 0;
for (const p of readPages('out').filter(isIndexable)) {
  const s = snap[p.url];
  if (s && s.hash === p.hash) next[p.url] = s;
  else { next[p.url] = { hash: p.hash, lastmod: today() }; changed++; console.log(`  ${s ? 'changed' : 'new    '} ${p.url}`); }
}
const removed = Object.keys(snap).filter((u) => !next[u]);
removed.forEach((u) => console.log(`  removed ${u}`));
fs.writeFileSync(LASTMOD_FILE, JSON.stringify(next, null, 2) + '\n');
console.log(`${LASTMOD_FILE}: ${Object.keys(next).length} pages, ${changed} updated, ${removed.length} removed`);
