# Core Web Vitals: findings and proposed fixes (not implemented)

Measured 2026-12-19 on local static builds of `main` and of this branch: Lighthouse 12 mobile (simulated and
devtools throttling, median of 3) and a layout-shift observer in Edge. A local server has no CDN, compression or
caching, so absolute values are pessimistic; the comparisons between builds and the causes are what matter. Field
data (Chrome UX Report) is not yet available for the site: the weekly monitoring proposal covers that.

None of the fixes below changes the design, the layout or any calculation. Each needs its own small PR and a
before/after measurement, so none is part of this branch.

## What this branch already changes

| Change | Effect measured |
|---|---|
| Header and footer menus in the static HTML | Ride-Through Tank layout shift (observer): 0.173 on `main` → 0.000 here. The page no longer moves when `site.js` inserts the header. |
| Documentation sections, related links | +2 to 3 KB gzip per tool page. First paint under devtools throttling: Duct Sizing 2.32 s → 2.39 s, Ride-Through 2.48 s → 2.75 s (within run-to-run spread). |
| `/_assets/*` immutable (earlier commit) | Repeat visits reuse the hashed bundles without revalidation (verified on the preview). |

## Findings by cause

| # | Cause | Pages | Metric affected | Evidence |
|---|---|---|---|---|
| 1 | Google Fonts stylesheets are render-blocking (two external CSS requests before first paint), and `display=swap` re-lays out text when the font arrives | all | FCP, LCP, CLS | Render-blocking ≈ 0.9 s per page in Lighthouse; ASHRAE MLC article shifts 0.17–0.22 on a text paragraph |
| 2 | `chart.umd.min.js` is a blocking script in the head of the Cooling Plant Selector | cooling plant | FCP, LCP, TBT | ≈ 3.0 s render-blocking; 178 KB unused at load |
| 3 | The tool shell (`tool-shell.js`) builds the input bar and tabs after first paint, moving the tool area | tool pages with `data-shell` | CLS | Observer on `main`: shift 0.128 + 0.042 at 0.7 s (`main.layout`, `p.toolfoot`) |
| 4 | The article photo, which is the LCP element, is `loading="lazy"` | 9 articles | LCP | LCP load delay 2.35 s of 3.5 s |
| 5 | The home poster image (LCP) is discovered late | home | LCP | Render delay 2.5 s of 4.4 s |
| 6 | Google Tag Manager loads on every page before the tools | all | TBT | 160–310 ms script time, 58–74 KB unused |
| 7 | Built-in weather is a 700 ms script (`shared/data/weather/dubai.js`) parsed at load | cooling plant, peak shaving, low-carbon | TBT, INP | 706 ms boot-up time |
| 8 | The airflow island ships its whole UI in one chunk | airflow | LCP, TBT | 137 KB unused JS at load; LCP render delay 7.3 s |

## Proposed fixes

| # | Fix | Risk | Expected gain |
|---|---|---|---|
| 1 | Self-host the Barlow, Barlow Semi Condensed, Inter and IBM Plex Sans files (WOFF2, latin subset) under a content-hashed path. Preload the two above-the-fold weights and use a size-adjusted fallback `@font-face` so the swap does not move text. Same fonts, same look. | Low: check the font licences (all are SIL OFL) and compare screenshots | ≈ 0.9 s FCP/LCP on mobile; removes font-swap CLS |
| 2 | Load Chart.js with `defer` (or import it in the results island) on the Cooling Plant Selector, and replace its `document.write` CDN fallback (which cannot work with `defer`) with a script-element fallback; charts draw after Run, so nothing is needed at first paint | Low: run the cooling plant browser test before and after | ≈ 3 s less render-blocking on that page |
| 3 | Render the tool-shell bar and tabs in the static HTML (the shell would then only attach handlers), or reserve their height with CSS | Medium: touches every shell tool; screenshots and the tool result tests must stay identical | CLS on tool pages to about 0 |
| 4 | In `tools/articles.js`, give the article photo `fetchpriority="high"`, `width`/`height`, and no `loading="lazy"` (keep lazy on the article index cards) | Low | ≈ 2 s LCP on articles |
| 5 | `<link rel="preload" as="image" fetchpriority="high">` for the home poster with its `srcset` | Low | ≈ 1–2 s LCP on the home page |
| 6 | Load the Google tag after first input or on idle (`requestIdleCallback`) | Medium: page views of visitors who leave within a second may be lost; decide with the analytics owner | 150–300 ms TBT |
| 7 | Serve built-in weather as JSON fetched on demand, or keep the script but load it `async` after first paint | Medium: the weather loader is shared by three tools; the hourly simulations must stay identical | ≈ 0.7 s less main-thread work |
| 8 | Split the airflow island: load the results panels and exports on demand | Medium: airflow UI is frozen; only with a separate review | LCP and TBT on the airflow page |

Suggested order: 4, 2, 5, 1 (low risk, large gain), then 3 and 7, then 6 and 8 after review.
