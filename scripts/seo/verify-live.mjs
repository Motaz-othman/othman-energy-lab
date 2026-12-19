// Verify a deployment over HTTP: every row of the URL mapping (single 308 hop, query kept, final 200), canonical
// tags, X-Robots-Tag, caching of hashed assets vs engine files, robots.txt / sitemap.xml / llms.txt.
//
//   node scripts/seo/verify-live.mjs --preview https://<preview-host>   path rules on a preview (stays on that host)
//   node scripts/seo/verify-live.mjs --production                      www, the production alias and the apex domain
//   options: --json <file>  write the result (for scheduled monitoring); --limit <n> pages (default all)
// Protected previews: set VERCEL_AUTOMATION_BYPASS_SECRET (sent as x-vercel-protection-bypass) or VERCEL_OIDC_TOKEN
// from `vercel env pull` (sent as x-vercel-trusted-oidc-idp-token). Never commit either.
// Page list: the live sitemap of the target (so it also checks that the sitemap is served).
import fs from 'node:fs';
import { ORIGIN, ALIAS_HOSTS, IMMUTABLE_VALUE, ENGINE_SAMPLES } from './config.mjs';
import { buildCases, PREVIEW_HOST } from './urlmap.mjs';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const preview = arg('--preview'), production = process.argv.includes('--production');
if (!preview && !production) { console.error('usage: --preview <url> | --production'); process.exit(2); }
const base = preview ? new URL(preview).origin : ORIGIN;
const headers = {};
if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers['x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (process.env.VERCEL_OIDC_TOKEN) headers['x-vercel-trusted-oidc-idp-token'] = process.env.VERCEL_OIDC_TOKEN;   // local dev token (vercel env pull), same-project previews

async function get(url, method = 'GET') {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { redirect: 'manual', method, headers });
      return { status: r.status, location: r.headers.get('location'), h: r.headers, body: method === 'GET' && r.status === 200 ? await r.text() : '' };
    } catch (e) { if (i === 2) return { status: 'error', error: e.message, h: new Headers() }; }
  }
}
async function chain(url) {
  const hops = []; let u = url, r;
  for (let i = 0; i < 6; i++) {
    r = await get(u);
    if (!r.location || !(r.status >= 300 && r.status < 400)) break;
    const next = new URL(r.location, u).href; hops.push({ from: u, status: r.status, to: next }); u = next;
  }
  return { hops, final: u, res: r };
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

const fails = [], passes = [];
const fail = (what, msg) => fails.push({ what, msg });

// pages from the target's sitemap
const sm = await get(base + '/sitemap.xml');
if (sm.status !== 200) { console.error(`sitemap.xml: HTTP ${sm.status}`); process.exit(1); }
let urls = [...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(ORIGIN, ''));
if (arg('--limit')) urls = urls.slice(0, +arg('--limit'));

let cases = buildCases(urls);
if (preview) {
  // path rules only, moved onto the preview host; alias rows do not apply to a preview

  cases = cases.filter((c) => !['alias', 'preview'].includes(c.kind) && c.from.startsWith(ORIGIN)).map((c) => ({ ...c, from: c.from.replace(ORIGIN, base), to: c.to.replace(ORIGIN, base), noindex: true }));
  cases.push(...buildCases(urls).filter((c) => c.kind === 'preview').map((c) => ({ ...c, from: c.from.replace(`https://${PREVIEW_HOST}`, base), to: c.to.replace(`https://${PREVIEW_HOST}`, base) })));
} else {
  cases = cases.filter((c) => c.kind !== 'preview');
  for (const u of urls) { cases.push({ kind: 'apex', from: `https://oenergylab.com${u}`, to: ORIGIN + u }); cases.push({ kind: 'apex', from: `http://oenergylab.com${u}`, to: ORIGIN + u }); }
}

const results = await pool(cases, 8, async (c) => {
  const s = await chain(c.from);
  const want = c.from === c.to ? 0 : 1;
  const xr = s.res.h.get('x-robots-tag');
  const problems = [];
  if (s.final !== c.to) problems.push(`ends at ${s.final}`);
  if (s.res.status !== 200) problems.push(`final status ${s.res.status}`);
  if (s.hops.length !== want && c.kind !== 'apex') problems.push(`${s.hops.length} hops (expected ${want})`);
  // apex: Vercel domain layer (runs before vercel.json): https apex -> www in 1 hop; http apex -> https -> www in 2
  if (c.kind === 'apex' && s.hops.length > (c.from.startsWith('http:') ? 2 : 1)) problems.push(`${s.hops.length} hops`);
  if (s.hops.some((h) => h.status !== 308 && h.status !== 301)) problems.push(`non-permanent hop ${s.hops.map((h) => h.status)}`);
  if (c.noindex && xr !== 'noindex') problems.push(`x-robots-tag ${xr}`);
  if (!c.noindex && s.final.startsWith(ORIGIN) && xr) problems.push(`x-robots-tag ${xr} on production`);
  if (s.res.status === 200 && s.res.body && (c.kind === 'canonical' || c.kind === 'preview')) {
    const canon = s.res.body.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    const expectCanon = ORIGIN + new URL(c.to).pathname;
    if (canon !== expectCanon) problems.push(`canonical ${canon}, expected ${expectCanon}`);
  }
  return { ...c, hops: s.hops, final: s.final, status: s.res.status, problems };
});
for (const r of results) (r.problems.length ? fail(`${r.kind} ${r.from}`, r.problems.join('; ')) : passes.push(r.from));

// caching: a hashed asset is immutable; engine files and pages are revalidated
const home = await get(base + '/');
const asset = home.body.match(/\/_assets\/[^"'\s)]+\.(?:js|css)/)?.[0];
if (!asset) fail('cache', 'no /_assets/ file referenced by the home page');
else { const a = await get(base + asset, 'HEAD'); if (a.h.get('cache-control') !== IMMUTABLE_VALUE) fail('cache', `${asset}: Cache-Control ${a.h.get('cache-control')}`); else passes.push(asset); }
for (const f of [...ENGINE_SAMPLES, '/', '/hvac/duct-sizing/']) {
  const r = await get(base + f, 'HEAD');
  const cc = r.h.get('cache-control') || '';
  if (r.status !== 200) fail('engine', `${f}: HTTP ${r.status}`);
  else if (/immutable/.test(cc) || !/max-age=0|no-cache|must-revalidate/.test(cc)) fail('engine', `${f}: Cache-Control "${cc}" (must revalidate)`);
  else passes.push(f);
}
for (const f of ['/robots.txt', '/llms.txt']) { const r = await get(base + f); if (r.status !== 200) fail('file', `${f}: HTTP ${r.status}`); else passes.push(f); }
const ll = await get(base + '/llms.txt');
for (const u of urls) if (!ll.body.includes(`(${ORIGIN}${u})`)) fail('llms', `${u} missing from llms.txt`);

console.log(`verify-live ${base}: ${cases.length} URL cases, ${passes.length} passed, ${fails.length} failed`);
for (const f of fails.slice(0, 60)) console.log(`  FAIL ${f.what}: ${f.msg}`);
if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify({ base, checked: new Date().toISOString(), cases: results, fails }, null, 2));
process.exit(fails.length ? 1 : 0);
