# SEO proposals for approval (B, C, E)

**Status 2026-12-19: implemented on this branch** at the owner's instruction ("proceed with the remaining SEO improvements").
What was built differs from the proposal where checking the sources required it:

- B: titles were shortened further after the build check (the 70-character guideline counts the brand suffix); the
  published titles and descriptions are listed, with the search intent of every page, in `docs/seo/search-intent.md`.
  Article H1s are unchanged; only their title tags changed.
- C: six tool pages carry the documentation section. The **airflow** page does not: its whole page body except the
  tool is hidden behind the full-screen tool on every screen size, so a section there would be hidden content. Its
  documentation went into the visible methodology article instead (verification status and references added), and
  the page's FAQPage markup was removed because the FAQ it described is not visible.
- C, duct sizing: the source inventory below claimed "reference-calculator cases within 1 %". That was wrong:
  `tests/reference_cases.json` has no cases and the test skips. The page says there is no independent comparison yet.
- C, cooling plant: the limitation on chiller efficiency states only what the model documents (`cooling-model.js`: the
  assumed low-lift COP cap, a generic part-load curve calibrated to ASHRAE 90.1 Path B). The vendor-datasheet comparison
  of 2026-12-12 (part load and low lift optimistic) is not documented in the repository, so the page does not cite it;
  to state it, record the comparison first (datasheet, conditions, model values).
- E: the header and footer menus are written into the static HTML at build time from `site.js` itself
  (`scripts/seo/menus.mjs`); tool pages, articles and the two hubs have visible related links.

The original proposal follows, unchanged except for the corrected duct line.
Implemented in this branch without visible change: A (URLs), D (structured data), F (build checks, sitemap, llms.txt),
G (caching), H (README).

---

## B. Titles and descriptions

Principle: say the engineering problem the visitor is trying to solve, in their words, then what the page gives them.
The brand suffix " · Othman Energy Lab" stays. Lengths are guidelines (about 60 characters before the suffix,
about 155 for descriptions), not limits. Every fact below is already on the page or in its article (source column).

### Tool pages

| Page | Search intent (engineering problem) | Current title | Proposed title | Proposed description | Source of each claim |
|---|---|---|---|---|---|
| /data-centers/cooling-plant/ | Which cooling plant suits a data center in this climate, and what it costs to run | Cooling Plant Selector | Data Center Cooling Plant Selector: Compare Plants by City | Compare seven data center cooling plants hour by hour over a city's measured weather year: cooling energy, pPUE and ASHRAE 90.4 MLC, peak power, water, CO₂ and cost, ranked. | 7 systems: `public/shared/js/cooling-model.js`; outputs and ranking: how-to article, current description |
| /data-centers/low-carbon-cooling/ | What is the carbon footprint of a data center cooling system, and which plant is lowest | Low-Carbon Cooling Selector | Data Center Cooling Carbon Footprint Calculator (CO₂e per Year) | Yearly CO₂e of a data center cooling plant from electricity, water supply and refrigerant leakage, with official grid factors. Compare seven plants in 33 cities or enter your own figures. | current description; grid sources in llms.txt / page |
| /data-centers/peak-shaving-tank/ | Can thermal storage lower the chiller and electrical rating set by the hottest hours | Peak Shaving Tank | Chilled-Water Storage Sizing to Cut Cooling Plant Peak Power | Size a chilled-water tank that covers a data center's rare hottest hours, so chillers and their electrical supply can be rated for a lower design temperature; checks the 12-hour night recharge. | current description, how-to article |
| /data-centers/ride-through-tank/ | How big a chilled-water tank keeps a data center cool during a power failure | Ride-Through Tank | Ride-Through Chilled-Water Tank Sizing for Data Centers | Size the chilled-water tank that keeps a data center cooled from power loss until the generators and chillers are back: volume, number and shape of tanks, indicative cost. | `ride-through-tank/js/app.js` outputs; article |
| /data-centers/rack-cooling/ | What coolant flow, supply temperature and CDU a liquid-cooled GPU rack needs | Liquid Rack Cooling | Liquid-Cooled GPU Rack Requirements: Flow, Supply Temperature, CDU | What a liquid-cooled GPU or CPU rack needs from the cooling system (NVIDIA GB300 and GB200 NVL72, AMD MI355X and others): maximum supply temperature, flow, safe minimum flow and CDU response. | `rack-cooling/js/platforms.js` (vendor data), current description |
| /data-centers/airflow-simulation/ | Will my data hall layout keep rack inlet temperatures within ASHRAE limits | Data Hall Airflow Simulation: free browser-based data center CFD | **keep** | **keep** (152 characters) | page FAQ, article |
| /hvac/duct-sizing/ | Size a round or rectangular duct for an airflow | Online Duct Sizing Calculator: round and rectangular | Duct Sizing Calculator: Round and Rectangular Ducts, SI and I-P | Fix any two of airflow, velocity, friction rate and diameter to size round and equal-friction rectangular ducts, in SI or I-P, with air temperature, altitude and duct material. | current description, `src/lib/ductcalc` |
| /data-centers/benchmarks/ | Typical cooling energy, pPUE and water use of data center cooling plants by city | Cooling Plant Benchmarks: 33 Cities | Data Center Cooling Benchmarks: Energy, pPUE and Water in 33 Cities | **keep** (177 characters) | current description |

### Hubs, learning, about

| Page | Current title | Proposed title | Proposed description |
|---|---|---|---|
| / | Othman Energy Lab · Choose the right system. Save energy. Save money. | Data Center Cooling and HVAC Engineering Tools · Othman Energy Lab | Free data center cooling and HVAC tools: compare cooling plants hour by hour on measured weather, size chilled-water storage, simulate data hall airflow and size ducts. |
| /data-centers/ | Data Centers | Data Center Cooling Design Tools | Free tools for data center cooling design: cooling plant selection, carbon comparison, chilled-water storage for peak shaving and ride-through, liquid rack cooling and airflow simulation. |
| /hvac/ | HVAC tools | HVAC Design Tools: Duct Sizing | **keep** |
| /articles/ | Articles: data center cooling guides | Data Center Cooling Articles and Worked Examples | Guides with worked examples: choosing a cooling plant, ride-through tanks, ASHRAE 90.4 MLC, cooling towers vs adiabatic vs dry coolers, liquid-cooled GPU racks, airflow and duct sizing. |
| /learn/ | Learn | Learn Data Center Cooling Design | **keep** |
| /learn/data-center-cooling-roadmap/ | Data Center Cooling Design Roadmap | **keep** | Step-by-step roadmap for designing a data center cooling system, from basis of design to construction: containment, plant and heat rejection, calculations, controls, deliverables. |
| /learn/…/step-1-basis-of-design/ | Step 1: Basis of Design and Loads | Data Center Cooling Basis of Design and Loads (Roadmap Step 1) | IT load and phasing, rack density and air/liquid split, climate and free cooling, redundancy, ASHRAE temperature limits, energy and water targets, and the Basis of Design sheet. |
| /about/ | About | About Othman Energy Lab and Eng. Mutaz Othman | **keep** |
| /contact/ | Contact | **keep** | **keep** |

### Articles (shorter, problem first)

| Page | Current title | Proposed title |
|---|---|---|
| ashrae-90-4-mlc | ASHRAE 90.4 MLC explained, with the limits by climate zone | ASHRAE 90.4 MLC: Limits by Climate Zone and How to Calculate It |
| cooling-towers-vs-adiabatic-vs-dry-coolers | Cooling towers vs adiabatic coolers vs dry coolers for data centers in hot climates | Cooling Towers vs Adiabatic vs Dry Coolers for Hot-Climate Data Centers |
| gb300-nvl72-liquid-cooling | NVIDIA GB300 NVL72 liquid cooling: coolant flow, supply temperature and minimum flow | NVIDIA GB300 NVL72 Liquid Cooling: Flow, Supply Temperature, Minimum Flow |
| how-the-airflow-simulation-works | How the Data Hall Airflow Simulation works | How the Data Hall Airflow Simulation Works: FFD Method, RCI and RTI |
| ride-through-tank-sizing | How to size a chilled-water ride-through tank for a data center | **keep** (fits once the suffix is counted as a guideline) |
| how-to-use-* (5 guides) | How to use the … | **keep titles**; descriptions shortened to ~160 characters without removing facts |

Article descriptions over 200 characters (6) would be shortened by removing repetition only; I will send the exact
text with the implementation.

### H1 (visible)

| Page | Now | Proposal |
|---|---|---|
| /data-centers/airflow-simulation/ | Two H1s: "Data Hall Airflow Simulation" (page) and "Airflow Simulation" (tool window) | Tool window heading becomes an `h2` with the same look (CSS keeps its size). No visible change. |
| / | "Energy Performance & Engineering Simulation" (approved 2026-12-19 with the redesign) | **keep**. The title tag carries the topic. |

---

## C. Engineering documentation on tool pages

### Structure (same on every tool page, plain HTML below the tool, visible, not collapsed)

1. **Engineering purpose**: the problem and the decision it supports (2–3 sentences).
2. **Design scenarios**: when to use it, and when not to.
3. **Method and assumptions**: equations or model, in words and one formula where there is one; assumptions as a list.
4. **Inputs and outputs**: two short tables (name, unit, default or range).
5. **Worked example**: only where an article or the defaults give one; numbers reproducible with the tool.
6. **Validation and accuracy**: what has been checked and how; where nothing has been validated, the section says so.
7. **Limitations**: screening level, what the model leaves out.
8. **References**: standards, datasets and papers the code or articles actually use.
9. **Related resources**: the how-to article, method article, roadmap step, benchmarks, other tools.

Rules: every statement traces to the source column below; no accuracy figure without a test or document behind
it; no new claims. Heading level `h2` per section, so the page outline stays clean.

### Source inventory and gaps

| Tool | Method source | Worked example | Validation evidence that exists | Gaps (the section will say so) |
|---|---|---|---|---|
| Cooling Plant Selector | `public/data-centers/cooling-plant/README.md`, `shared/js/cooling-model.js`, how-to and towers-vs-adiabatic articles | 100 MW Dubai (article), 20 MW defaults | none automated; model notes in README | No validation against metered plants. **Decision for you:** the chiller-curve review (vendor data shows the model's low-lift COP and part-load are optimistic, fix parked 2026-12-12). Do we name this as a limitation? I recommend yes, in one neutral sentence. |
| Low-Carbon Cooling | how-to article, grid factor sources (EPA eGRID2023, Australian NGA, OWID/Ember) | article | none automated | factors are annual averages, not hourly marginal |
| Peak Shaving Tank | how-to article, `peak-shaving-tank/js/peak.js`, `shared/js/tank.js` | article | none automated | — |
| Ride-Through Tank | article, `ride-through-tank/js/app.js`, `shared/js/tank.js` | 20 MW, 10 min → 405 m³ (article; tool defaults reproduce it) | worked example reproduced by the defaults (checked in the browser test of this branch) | no automated test |
| Liquid Rack Cooling | GB300 article, `rack-cooling/js/rack.js`, `platforms.js` (vendor data, marked by source) | GB300 article | vendor data cited per platform | CDU response is a simplified dynamic model |
| Airflow Simulation | how-it-works article, `docs/airflow-simulation-validation.md`, page FAQ | 400 kW (article) | numerical verification 2026-12-18: time-step and three-grid studies, convergence monitors, test suite | **not yet validated against measurements**; planned cases (Wibron et al. 2018, Kuzay et al. 2022) listed in the validation document |
| Duct Sizing | how-to article, `src/lib/ductcalc` | how-to article | 42 unit tests incl. ASHRAE standard atmosphere and Huebscher tables and two known-duct cases against the ASHRAE friction chart; no independent reference-calculator cases yet (`tests/reference_cases.json` is empty) | fittings are indicative |

### Full draft for approval: Ride-Through Tank

> **Engineering purpose.** When the grid fails, the generators start within seconds, but chillers need minutes to
> restart and reach full capacity. A chilled-water ride-through tank carries the cooling load through that gap.
> This tool sizes the tank for a given load and ride-through time. *(article)*
>
> **Design scenarios.** Data centers with chilled-water cooling that must keep cooling through a power transfer to
> generators and a chiller restart. Typical times: about 10 minutes with quick-restart chillers, 15–20 minutes with
> standard chillers, 15 minutes for Tier IV or liquid cooling with little thermal mass. *(article)*
>
> **Method and assumptions.** The tank stores cooling as the temperature difference between chilled-water supply and
> return:
> Volume (m³) = Load (kW) × time (h) × 3,600 / (4,180 × ΔT × η) × (1 + margin). *(article; `shared/js/tank.js`
> `tankVolume`, `ride-through-tank/js/app.js`)*
> - 4,180 kJ/m³·K: heat capacity of water.
> - η: tank (stratification) efficiency, about 85 % for a well-stratified tank.
> - Vertical tanks with height between 1 and 4 times the diameter, up to the height limit; larger volumes are split
>   into equal tanks. *(`tankShape`)*
> - Cost = volume × cost per m³ (indicative). *(app.js)*
>
> **Inputs.** Cooling load (MW, default 20); ride-through time (min, 10); supply / return temperature (°C, 30 / 40);
> tank efficiency (%, 85); safety margin (%, 20); maximum tank height (m, 15); tank cost ($/m³, 500). *(page defaults)*
> **Outputs.** Tank volume with margin; number of tanks, diameter × height and footprint; ride-through time at 75 %
> load; indicative tank cost; a minute-by-minute simulation of the changeover. *(app.js)*
>
> **Worked example.** 20 MW for 10 minutes, 30 / 40 °C, η 85 %: 3,333 kWh of cooling, 338 m³ net, about 405 m³
> with a 20 % margin. These are the tool's default inputs. *(article)*
>
> **Validation and accuracy.** The calculation is a direct energy balance; the worked example above is reproduced by
> the tool's defaults. There is no independent test dataset. *(this branch's browser check)*
>
> **Limitations.** Screening level: stratification efficiency is an input, not modelled; the chilled-water pumps and
> the CDUs or air handlers must be on UPS, or the tank cannot deliver its cooling; with liquid cooling, even 30–60 s
> without flow can trip the IT. Cost is indicative; use local quotes. *(article, page note)*
>
> **References.** NFPA 110 (Level 1: power within 10 s), cited for the generator start time. *(article)*
>
> **Related.** How to size a chilled-water ride-through tank · Peak Shaving Tank · Cooling Plant Selector ·
> Data center cooling roadmap.

If the structure and tone are approved, I will draft the other six from the same sources, list any statement I could
not trace, and send them together before publishing.

---

## E. Internal linking (visible parts)

| Change | Visible? | Detail |
|---|---|---|
| Header and footer menus in the static HTML | No visual change | Today `site.js` builds them in the browser, so crawlers that do not run JavaScript see 2–5 links on most pages. Proposal: the same markup is written into each page at build time (Astro component for Astro pages, generators for `public/` pages); `site.js` keeps the scroll shadow and analytics. Same look, same links. |
| "Related engineering resources" block on tool pages | Yes | Section 9 of the documentation (C): how-to article, method article, the matching roadmap step, benchmarks, 1–2 related tools. |
| "Related" line at the end of each article | Yes | 2–3 links: its tool, one related article, the next roadmap step. |
| HVAC hub | Yes | Add the duct sizing guide and "how it works" text that already exists in the article (one paragraph and links). |

Measured today (static HTML, no JavaScript): tool pages have 3 internal links; articles 5; the HVAC hub 2. The SEO
check already reports orphan pages; it will report link counts per page once this is approved.
