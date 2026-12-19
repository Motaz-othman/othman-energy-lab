# SEO branch: final report (19 December 2026, updated 20 December after merging main twice: Learn Step 2, then Step 3)

Branch `seo-technical`, PR #1. Status: the owner approved the final SEO quality gate. Merging and the production deploy are conditionally approved, provided the independent review leaves no unresolved material issues. That review is pending. Not merged, not deployed to production.

Independent review: ff8a9a2 was approved on 20 December 2026. Main then gained Learn Step 3 (d97ba30, 20b3067), which was merged in at `ca29192`. Only the change since ff8a9a2 needs the delta review; see "Merge of main (Learn Step 3)".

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
- A routing simulation over the sitemap URLs, re-run after each merge, shows the rule applies as intended:
  - www.oenergylab.com: all indexable, 0 noindex (28 of 28 after Step 3);
  - preview host: all noindex;
  - othman-energy-lab1.vercel.app: all redirected to www;
  - the apex oenergylab.com: Vercel's domain layer redirects it with a 308 to www before this rule runs.
- The current production pages return 200 without X-Robots-Tag.
- In the build, only `404.html` carries a robots meta (`noindex`), which is correct.
- After the merge, `node scripts/seo/verify-live.mjs --production` fails if any canonical production URL returns X-Robots-Tag.

## Merge of main (Learn Step 2), 20 December 2026

Main gained the Learn Step 2 lesson after the branch was cut. Four conflicts were resolved, in the source generator first and then by regenerating the pages:
- `tools/learn.js`: Step 2, previous/next lesson navigation, lesson thumbnails, print CSS and the PDF note are kept from main. The approved SEO changes are kept: Step 1's search title and description, and trailing-slash internal links. Main's new `index.html` links are written in trailing-slash form.
- `public/learn/data-center-cooling-roadmap/index.html` and `step-1-basis-of-design/index.html`: regenerated from the merged generator.
- `public/sitemap.xml`: stays removed. The build generates it, and it now includes Step 2.

New page covered: `/learn/data-center-cooling-roadmap/step-2-air-distribution-containment/`.
- It is in sitemap.xml and llms.txt, has a search-intent entry and a lastmod, and its canonical is its own URL.
- It has 1 h1, the heading order is correct, and the JSON-LD parses.
- It is linked from `/`, `/learn/`, the roadmap and Step 1.
- One change was needed: its meta description was 253 characters, so it was shortened to 165 using main's own wording. Step 1 had its description shortened the same way earlier.
- The lesson body and the calculator script are identical to main. Only the meta description and the JSON-LD author node differ; the author node is the same Person node used on every page.
- On the preview: the page returns 200 with `X-Robots-Tag: noindex` (preview host), the PDF returns 200, and the URL without a trailing slash returns 308.

Checks across all 27 indexable pages: no duplicate titles, no duplicate descriptions, every canonical matches its URL, every page has exactly 1 h1, all JSON-LD parses, and every internal link resolves.
- Heading-level skips exist on 4 pages: the Cooling Plant tool form (h1→h4), the `/learn/` cards (h1→h3), the roadmap (h1→h3) and the Step 1 lesson (h1→h4).
- All four are identical on main and at b3e6c38; the merge did not cause them.
- They sit in the tool or card markup, so fixing them would change the UI. They are left as they are.

## Merge of main (Learn Step 3), 20 December 2026

Main gained the Step 3 lesson (d97ba30, 20b3067) and the one-sentence Step 1 edit (fcd9b0e) after ff8a9a2. The same four files conflicted as with Step 2.
- `tools/learn.js` was resolved first: Step 3, the shared lesson print CSS (`LESSON_CSS`) and the Step 2 → Step 3 link are kept from main. The lesson links keep the trailing-slash form.
- The pages were then regenerated, and `public/sitemap.xml` stays generated by the build.

New page: `/learn/data-center-cooling-roadmap/step-3-liquid-cooling-at-the-rack/`.
- It is in sitemap.xml and llms.txt, has a search-intent entry and a lastmod, and its canonical is its own URL.
- It has 1 h1, the heading order is correct, and the JSON-LD parses.
- It is linked from `/`, `/learn/`, the roadmap and Step 2.
- One change was needed: its meta description was 328 characters, so it was shortened to 170 using main's wording, with the same technical meaning.
- The lesson body and scripts are identical to main; only the link form, the meta description and the JSON-LD differ.
- On the preview: 200 with noindex (preview host), the PDF returns 200, and the addresses without a trailing slash or with `index.html` return 308.

After this merge (`ca29192`):
- Build: 29 pages (28 indexable), 298 redirect cases, 0 errors, 4 accepted warnings.
- Tests: 163 passed, 2 skipped.
- Preview verify-live: 206 URL cases, 218 passed, 0 failed.
- Across the 28 pages: no duplicate titles or descriptions, every canonical matches its URL, every page has exactly 1 h1, all JSON-LD parses, and every internal link resolves. Only the 4 accepted heading gaps remain.

## Checks at the final commit (before the Step 3 merge)

- Build: 28 pages (27 indexable), 288 redirect cases, 0 errors, and the 4 accepted warnings.
- Tests: 16 files passed and 2 skipped; 163 tests passed and 2 skipped. The two skipped tests also skip on main: the reference duct cases, and the OpenFOAM run, which needs WSL.
- Preview deployment of 21c6c49: verify-live checked 199 URL cases with 211 passes and 0 failures. sitemap.xml has 27 URLs and includes Step 2, and so does llms.txt.
- In a local browser, main vs branch, 26 pages at 390 px and 1366 px (before the merge):
  - 0 page errors and 0 overflow;
  - the tool areas are pixel-identical;
  - results are identical for all 7 tools.
  - The merge changes no tool files.

## Open items, not in this branch

- Core Web Vitals fixes (separate update; plan in core-web-vitals.md).
- An independent duct reference comparison, and validation of the cooling plant model against measured data. Until these exist, both pages state their absence.
- The Search Console and GA4 audit, which waits for the read-only service account.
- The monitoring and agent proposal (prepared separately; not implemented).
