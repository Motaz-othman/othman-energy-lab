// URL policy for vercel.json: one canonical form per page (https://www.oenergylab.com/<path>/), reached in a single
// permanent (308) redirect from every other form. Writes the "redirects" and "headers" sections of vercel.json and
// simulates them with @vercel/routing-utils, the library Vercel uses to turn vercel.json into routes.
//
//   node scripts/seo/redirects.mjs --write    regenerate vercel.json (the SEO check fails if it is out of date)
//
// Rule order (first match wins):
//   1. production alias hosts (ALIAS_HOSTS): every non-canonical form goes straight to ORIGIN + canonical path,
//      then anything else on that host goes to the same path on ORIGIN. Absolute destinations, host-conditioned.
//   2. all other hosts (www and preview deployments): relative destinations, so a preview never sends testers to
//      production. Legacy pages, then <dir>/index.html, then the missing trailing slash.
// Headers: content-hashed build assets are immutable; every host except PROD_HOST gets X-Robots-Tag: noindex.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { ORIGIN, PROD_HOST, ALIAS_HOSTS, LEGACY, IMMUTABLE_DIR, IMMUTABLE_VALUE } from './config.mjs';

const require = createRequire(import.meta.url);

// Paths without a trailing slash whose last segment has no dot (not a file); paths starting with "_" are
// platform routes (/_vercel/insights, /_assets) and are never redirected.
const NO_SLASH = '/:path((?!_)(?:[^/]+/)*[^/.]+)';

function rulesTo(dest) {
  const r = [];
  for (const [from, to, opt] of LEGACY) {
    r.push({ source: from, destination: `${dest}${to}/` });
    r.push({ source: `${from}/`, destination: `${dest}${to}/` });
    r.push({ source: `${from}/index.html`, destination: `${dest}${to}/` });
    r.push({ source: `${from}/:path+`, destination: opt?.retired ? `${dest}${to}/` : `${dest}${to}/:path+` });   // files that lived under the old folder
  }
  r.push({ source: '/index.html', destination: `${dest}/` });
  r.push({ source: '/:path+/index.html', destination: `${dest}/:path+/` });
  r.push({ source: NO_SLASH, destination: `${dest}/:path/` });
  return r.map((x) => ({ ...x, permanent: true }));
}

export function buildRedirects() {
  const out = [];
  for (const host of ALIAS_HOSTS) {
    const has = [{ type: 'host', value: host }];
    for (const r of rulesTo(ORIGIN)) out.push({ ...r, has });
    out.push({ source: '/:path(.*)', has, destination: `${ORIGIN}/:path`, permanent: true });   // everything else, root and trailing slash included
  }
  out.push(...rulesTo(''));
  return out;
}

export function buildHeaders() {
  return [
    { source: `/${IMMUTABLE_DIR}/(.*)`, headers: [{ key: 'Cache-Control', value: IMMUTABLE_VALUE }] },
    { source: '/(.*)', missing: [{ type: 'host', value: PROD_HOST }], headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
  ];
}

export function expectedVercelJson(current) {
  return { ...current, redirects: buildRedirects(), headers: buildHeaders() };
}

// ---- simulation -------------------------------------------------------------------------------------------
const condOk = (conds, host, want) => (conds || []).every((c) => {
  if (c.type !== 'host') throw new Error('simulation supports host conditions only');
  return new RegExp(`^${c.value}$`).test(host) === want;
});

export function compile(vercel) {
  const { getTransformedRoutes } = require('@vercel/routing-utils');
  const { routes, error } = getTransformedRoutes({ redirects: vercel.redirects, headers: vercel.headers });
  if (error) throw new Error(error.message);
  return routes;
}

// One request: returns { status, location?, headers }. `exists(path)` tells whether out/ has a file for a path.
// Query strings are carried over to the Location when the destination has none (Vercel behaviour; the live
// verification script confirms it on the deployed preview).
export function simulate(routes, host, pathAndQuery, exists) {
  const [p, q = ''] = pathAndQuery.split(/\?(.*)/s);
  const headers = {};
  for (const r of routes) {
    if (!condOk(r.has, host, true) || !condOk(r.missing, host, false)) continue;
    const m = p.match(new RegExp(r.src));
    if (!m) continue;
    const sub = (v) => v.replace(/\$(\d+|[A-Za-z_]\w*)/g, (_, k) => (/^\d+$/.test(k) ? m[+k] : m.groups?.[k]) ?? '');
    if (r.status >= 300 && r.status < 400) {
      let loc = sub(r.headers.Location);
      if (q && !loc.includes('?')) loc += '?' + q;
      return { status: r.status, location: loc, headers };
    }
    for (const [k, v] of Object.entries(r.headers || {})) headers[k.toLowerCase()] = sub(v);
  }
  const file = p.endsWith('/') ? p + 'index.html' : p;
  return { status: exists(file) ? 200 : 404, headers };
}

// Follow redirects (max 5) and report the chain.
export function follow(routes, startUrl, exists) {
  const hops = [];
  let url = new URL(startUrl);
  for (let i = 0; i < 6; i++) {
    const r = simulate(routes, url.host, url.pathname + url.search, exists);
    if (!r.location) return { hops, final: url.href, status: r.status, headers: r.headers };
    hops.push({ from: url.href, status: r.status, to: new URL(r.location, url).href });
    url = new URL(r.location, url);
  }
  return { hops, final: url.href, status: 'loop', headers: {} };
}

if (process.argv.includes('--write')) {
  const cur = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  fs.writeFileSync('vercel.json', JSON.stringify(expectedVercelJson(cur), null, 2) + '\n');
  console.log(`vercel.json: ${buildRedirects().length} redirects, ${buildHeaders().length} header rules`);
}
