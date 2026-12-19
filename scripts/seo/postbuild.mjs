// Runs after `astro build` and scripts/site-chrome.mjs (npm run build; site-chrome writes the static header, footer and breadcrumbs): writes out/sitemap.xml and out/llms.txt from the built pages, then runs
// the SEO checks. Errors fail the build (Vercel keeps the previous deployment); warnings are printed only.
// The full result is saved to seo-report.json (not deployed) for review and, later, for scheduled monitoring.
import fs from 'node:fs';
import { readPages, isIndexable } from './pages.mjs';
import { writeOutputs, readLastmod } from './generate.mjs';
import { runChecks, printReport } from './check.mjs';

const OUT = 'out';
const indexable = readPages(OUT).filter(isIndexable);
const { stale } = writeOutputs(OUT, indexable, readLastmod());
console.log(`seo: wrote sitemap.xml and llms.txt (${indexable.length} pages)`);

const r = runChecks(OUT);
for (const u of stale) r.warnings.push({ code: 'lastmod-stale', url: u, msg: 'content changed since scripts/seo/lastmod.json: run npm run seo:lastmod and commit it' });
printReport(r);
fs.writeFileSync('seo-report.json', JSON.stringify({ generated: new Date().toISOString(), commit: process.env.VERCEL_GIT_COMMIT_SHA || null, ...r }, null, 2));
if (r.errors.length) { console.error(`seo: ${r.errors.length} error(s): build stopped`); process.exit(1); }
