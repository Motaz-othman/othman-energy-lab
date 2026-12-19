# SEO branch: final report (19 December 2026)

Branch `seo-technical`, PR #1. Status: SEO quality gate conditionally approved by the owner; this report answers the conditions. Next step: independent review. Not merged, not deployed to production.

Detailed companions: [page-report.md](page-report.md) (page by page), [search-intent.md](search-intent.md) (intent per page, generated), [core-web-vitals.md](core-web-vitals.md) (deferred CWV plan), [proposals-for-approval.md](proposals-for-approval.md).

## Conditions from the approval

| # | Condition | Result |
|---|---|---|
| 1 | Accept the four metadata length warnings | Kept as warnings, not errors: titles of 72 characters on the airflow article, ride-through article and roadmap step 1; benchmarks description of 177 characters. The build does not fail on them. |
| 2 | Airflow UI unchanged; methodology article indexable and linked | UI unchanged apart from the in-app heading tag h1 → h2 with the same CSS rule (one h1 per page; no visual change in the main vs branch browser comparison). `/articles/how-the-airflow-simulation-works/` is self-canonical, has no robots meta or header on production, has 1,580 words, and is in sitemap.xml and llms.txt. It links to the simulator, and the simulator links to it from the static page HTML, the visible Help menu item "Engineering methodology article", llms.txt (documentation pointer), `/`, `/articles/`, `/data-centers/` and the duct article. |
| 3 | Keep the corrected DuctSizer validation statement | Kept: "42 automated tests … There is no comparison with an independent duct calculator yet." `tests/reference_cases.json` holds 0 cases, so that test skips. |
| 4 | Keep the Cooling Plant limitation only if documented | Reworded. The earlier text said vendor data show optimism at low lift and part load, but that comparison is not documented in the repository, so it is no longer stated. The limitation now states only what the model code documents: the COP cap at low lift (14 by default, an input) and the generic variable-speed part-load curve calibrated to ASHRAE 90.1-2025 Path B full-load COP and IPLV, with advice to check the selected chiller's data. |
| 5 | Complementary intents, no unnecessary keyword competition | Verified, see below. |
| 6 | Production does not inherit preview noindex | Verified, see below. |
| 7 | Core Web Vitals in a separate update | Not implemented here. The causes and proposed fixes are in core-web-vitals.md. |
| 8 | Final report and independent review | This document; PR #1 is updated for review. |

## 5. Tool pages vs supporting articles

Each tool page answers "do the calculation" (tool, calculator). Its article answers "learn the method or how to use it" (how to, method, guide). Each pair links both ways (checked on the build output).

| Tool page title | Article title | Overlap | Mutual links |
|---|---|---|---|
| Compare data center cooling plants by city | How to use the Cooling Plant Selector | low | yes |
| Data center cooling CO₂ footprint calculator | How to use the Low-Carbon Cooling Selector | low | yes |
| Chilled-water storage sizing for peak shaving | How to use the Peak Shaving Tank | low | yes |
| Ride-through tank sizing calculator for data centers | How to size a ride-through chilled-water tank | medium: same topic; calculator vs method | yes |
| Liquid-cooled GPU rack flow and CDU requirements | NVIDIA GB300 NVL72 liquid cooling requirements | low: rack platforms in general vs one platform | yes |
| Data hall airflow simulation: free browser-based CFD | Data hall airflow simulation method: FFD, RCI, RTI | medium: tool vs method | yes |
| Duct sizing calculator: round and rectangular | How to use the Duct Sizing Calculator | highest (word overlap 0.50) | yes |

The highest overlap is between the duct pair. The article targets "how to use" queries and refers readers to the calculator, so the two pages support each other rather than compete. Merging them or renaming further is not justified on current evidence. If Search Console later shows both pages ranking for the same duct sizing calculator queries, the article title can move to a method angle ("How duct sizing works: ASHRAE friction method").

No two indexable pages share a title. The other overlaps (0.25–0.40) are between hub levels (`/`, `/data-centers/`, `/hvac/`, `/learn/`, roadmap), where the scope differs by level.

## 6. Preview noindex does not reach production

- The noindex header is a host rule in vercel.json: `X-Robots-Tag: noindex` when the host is not `www.oenergylab.com`.
- A routing simulation over the 26 sitemap URLs shows the rule applies as intended:
  - www.oenergylab.com: 26 indexable, 0 noindex;
  - preview host: 26 noindex;
  - othman-energy-lab1.vercel.app: 26 redirected to www;
  - the apex oenergylab.com: Vercel's domain layer redirects it with a 308 to www before this rule runs.
- The current production pages return 200 without X-Robots-Tag.
- In the build, only `404.html` carries a robots meta (`noindex`), which is correct.
- After the merge, `node scripts/seo/verify-live.mjs --production` fails if any canonical production URL returns X-Robots-Tag.

## Checks at the final commit

- Build: 27 pages (26 indexable), 278 redirect cases, 0 errors, and the 4 accepted warnings.
- Tests: 16 files passed and 2 skipped; 163 tests passed and 2 skipped. The two skipped tests also skip on main: the reference duct cases, and the OpenFOAM run, which needs WSL.
- Earlier on the preview deployment: verify-live passed all 204 checks with 0 failures.
- In a local browser, main vs branch, 26 pages at 390 px and 1366 px:
  - 0 page errors and 0 overflow;
  - the tool areas are pixel-identical;
  - results are identical for all 7 tools.

## Open items, not in this branch

- Core Web Vitals fixes (separate update; plan in core-web-vitals.md).
- An independent duct reference comparison, and validation of the cooling plant model against measured data. Until these exist, both pages state their absence.
- The Search Console and GA4 audit, which waits for the read-only service account.
- The monitoring and agent proposal (prepared separately; not implemented).
