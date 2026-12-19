# Proposal: weekly SEO and performance monitoring (next phase, not in this branch)

Goal: find regressions and opportunities each week without manual checks, using what this branch already produces.

## What this branch already provides

| Piece | Output | Used for |
|---|---|---|
| `npm run build` → `scripts/seo/postbuild.mjs` | `seo-report.json`: every indexable page with title, description, H1, word count, content hash; all errors and warnings | page inventory and on-page regressions |
| `scripts/seo/verify-live.mjs --production --json f` | every URL mapping row requested on the live site, headers, caching, llms.txt coverage | redirects, canonical, noindex, caching on the real domain |
| `scripts/seo/lastmod.json` | content-change dates | relate traffic changes to content changes |
| `docs/seo/url-mapping.md` | expected URL behaviour | reference for alerts |

## Proposed weekly job (GitHub Actions, Monday 06:00 Gulf time)

1. **Build check:** `npm ci && npm run build`. Fails → issue "SEO build errors".
2. **Live check:** `node scripts/seo/verify-live.mjs --production --json live.json`.
3. **Lighthouse (mobile):** home, the seven tools, one article; median of 3 runs each; store LCP, CLS, TBT, total
   bytes. Airflow page measured as loaded (the solver starts only on Run).
4. **Search Console API** (read-only service account, key in GitHub Secrets, never in the repository): clicks,
   impressions, CTR and average position per page and per query for the last 7 and 28 days; index coverage and
   Core Web Vitals report status; sitemap read status.
5. **GA4 Data API** (same account, read-only): sessions, engaged sessions, `tool_run` and `report_export` events per
   tool page; landing pages from organic search.
6. **Report:** one Markdown summary committed to a `monitoring` branch (or posted as an issue), with week-on-week
   changes and flags:
   - any build or live-check error (always reported);
   - a page dropping out of the index, or not in the sitemap read by Google;
   - clicks or impressions down more than 30 % week on week for a page with ≥ 50 weekly impressions;
   - queries with high impressions and low CTR (title or description to review);
   - LCP above 2.5 s, CLS above 0.1 or TBT above 300 ms on mobile;
   - `tool_run` rate per landing page falling more than 30 %.
7. Results stored as JSON per week (history for trends).

## Agent assistance (optional, later)

A scheduled Claude task could read the weekly JSON and draft suggestions (title for a low-CTR query, a missing
internal link, a page to update). Drafts only, as a pull request for your review; never published automatically.
Engineering content changes stay with you.

## What you need to set up

- Google Cloud service account with read-only access: Search Console property (Restricted user) and GA4 property (Viewer).
- GitHub secrets: `GSC_SA_KEY`, `GA4_PROPERTY_ID`; no key in the repository.
- Optional: Vercel bypass secret only if production protection is ever enabled.

## Cost and effort

GitHub Actions minutes: about 10 minutes per week (build + Lighthouse). APIs: free quotas. Implementation: one
workflow file, two small API scripts, one report script; reuse `verify-live.mjs` and `seo-report.json` as they are.
