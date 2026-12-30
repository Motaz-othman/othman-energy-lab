# Building Model: integrated system validation report (overnight, 30–31 December 2026)

**Branch:** `bm-v2-engine`. It is frozen at **0d3204f** (tag `bm-freeze-2026-12-31`).

**Production is unchanged:** main 0a709fe, rollback tag prod-rollback-2026-12-29-bm5. Nothing was merged or published.

**Preview:** https://othman-energy-lab1-git-bm-v2-engine-mutaz-othmans-projects.vercel.app/hvac/building-model/

- Add `?engine=v2` to the address to use the topology engine.
- The page needs the signed-in account, as before.

**How to read this report**
- **[M]** means measured tonight, with the tool named.
- **[E]** means an estimate or judgement.
- **[U]** means implemented but not verified against independent reference data.

---

## 1. Summary

**Completion and accuracy**
- **The system is integrated end to end.** Drawing upload, room detection and the thermal model connect through checks and the real AI to Excel and gbXML export. All of it runs in the app on the preview.
- **About 75 % of the agreed architecture is complete [E].** See section 2.
- **The 98 % engineering accuracy target is far away.** On the independent blind set, rooms whose area is within 5 % of the reference are:
  - production: 30.3 % [M];
  - redesigned engine, default v1: 27.3 % [M];
  - topology engine v2: 31.1 % [M].
- **The redesigned engine is clearly better on the development set (82.2 % vs 69.5 %), but this does not carry over to the blind set.**

**AI results [M]**
- **AI is a net gain with no false corrections observed.**
  - Room classification: 60 % right for the deterministic engine alone, 76–86 % with AI, and **97 %** after one engineer review of the AI suggestions.
  - AI-applied changes broke nothing: 0 wrong results in 102 applied categories over four runs, and 0 in 19 engineer-accepted suggestions.
- **The AI geometry investigation proposed no correction on the real plans.** It was correctly cautious, but it fixed nothing, so geometric errors remain the dominant gap.

**Readiness [E]**
- **The branch is not ready to replace production yet.**
  - It is better on development and validation drawings, worse on blind drawings with the default engine, and has much better AI, exports and scale.
  - See section 10.

## 2. Completion against the agreed architecture [E]

| Component | State | Estimate |
|---|---|---|
| Drawing-set interpretation | <ul><li>Reads DXF, DWG, IFC, gbXML and PDF.</li><li>Coordinates storeys.</li><li>Live in the app.</li></ul> | 85 % |
| Drafting profiles | <ul><li>Layer roles, symbols and wall thickness modes are implemented.</li><li>There is no learned per-office profile.</li></ul> | 55 % |
| Topology reconstruction and constraint solving | <ul><li>The v2 engine runs in the app via `?engine=v2`.</li><li>The second-stage implied boundaries are off.</li><li>It is not the default.</li></ul> | 70 % |
| Independent engineering verification | <ul><li>Live: Model Check geometry checks, thermal invariants (now in Model Check), gbXML read-back, independent structural check and schema check.</li><li>The schema check cannot run above about 10 MB.</li></ul> | 85 % |
| Calibrated confidence | <ul><li>Per-skill monotone maps.</li><li>Auto-apply threshold.</li><li>"Extent before function" rule (an AI decision on a room with an open geometric issue is asked, never applied).</li><li>Fitted from very few outcomes.</li></ul> | 60 % |
| Tool-equipped AI investigation | <ul><li>Live and demonstrated: it proposed one supported correction on the development case.</li><li>It made 0 corrections on the real plans.</li></ul> | 75 % |
| One authoritative 2.5D thermal model | <ul><li>Live.</li><li>Cross-storey partitions of multi-storey spaces are still paired incorrectly.</li></ul> | 85 % |
| Controlled learning | <ul><li>A per-user outcome store feeds calibration.</li><li>There is no shared learning loop.</li></ul> | 50 % |
| Localised recalculation | Live: one room's clear height at 10,000 rooms recalculates in 0.63 s, against 3.76 s for a full build. | 90 % |

**Connected in the app since yesterday's audit**
- the v2 engine (URL parameter);
- thermal invariants in Model Check;
- the extent-before-function rule;
- Excel generation in the worker.

**Still not connected**
- The full skill registry in `verify/plan.ts` is only partly used.
- v2's second-stage separators are off by design (measured worse on dev).

## 3. Production versus redesigned engine (room geometry, deterministic) [M]

| Set | Metric | Production 0a709fe | Branch v1 (default) | Branch v2 |
|---|---|---|---|---|
| Dev: Clinic, 269 spaces | area ±5 % | 69.5 % | **82.2 %** | 82.2 % |
| Dev: Clinic | merged | 57 | 6 | 6 |
| Dev: Clinic | number / name read | 0.4 % / 80.7 % | 95.5 % / 94.1 % | same |
| Validation: Duplex + Molio, 138 spaces | area ±5 % | 31.9 % | 33.3 % | 33.3 % |
| **Blind: 4 sets, 575 spaces, 19 floors** | found | 73.6 % | 58.8 % | 64.5 % |
| **Blind** | **area ±5 %** | **30.3 %** | **27.3 %** | **31.1 %** |
| **Blind** | merged | 175 | 79 | 96 |
| **Blind** | number / name | 45.7 % / 44.2 % | 39.3 % / 44.7 % | 42.6 % / 49.4 % |
| **Blind** | absolute area error (share of the reference area) | 69.3 % | 65.6 % | 66.7 % |

The 4 blind sets are esplanades, digitalhub, taltech and tuwien. Schependomlaan is in the blind split but has no room answer key, so it is not scored.

**How "found" reads.** A room counts as "found" when a detected room contains the reference label. Production finds more rooms because many are merged into large regions (175 merged). The real measure of geometric accuracy is area within ±5 %.

**Blind integrity**
- The blind numbers are totals only.
- Blind data was not used for debugging or tuning.
- Every look is logged in `keys/blind-runs.log`. There have been 7 looks in all: 4 earlier and 3 tonight, taken after the freeze.

**Key finding: development and validation decisions do not carry over to blind drawings [M]**
- The earlier blind looks (30 December, with the slender-face filter of 1379466 in place) gave v1 35.8 % on the same 575 spaces.
- Tonight's reader fix 112ce80 removed that filter because it improved dev (+0.8 pp) and validation (+2.1 pp, 3 spaces).
- With it in place, blind is 27.3 %.
- The validation set (138 spaces, 74 of them with no drawn boundary) is too small and too unlike the blind drawings to steer decisions.
- **I did not change the code based on this result.** That would tune against blind.
- Recommended next step: a larger, representative validation set before the next decision. The current blind set has now been looked at 7 times; its results are still untuned, but a fresh blind set is advisable for the final claim.

## 4. Deterministic versus AI-assisted (real AI, signed-in test account) [M]

These runs used the preview, the signed-in test account and the real provider (`tools/bm-validate/ai-pilot.mjs`). Scoring used `project-score.ts` on the saved project files, on identical inputs.

| Drawing (split) | Scenario | Category right | Area ±5 % | AI-made changes: fixed / broken | Time | AI cost |
|---|---|---|---|---|---|---|
| Clinic first floor, 154 rooms (dev) | Deterministic alone | 59.9 % | 85.1 % | – | – | – |
| | With AI checks and investigation | **76.3 %** | 85.1 % | 25 / **0** | 175 s | $0.277 |
| Clinic second floor, 109 rooms (dev) | Deterministic alone | 61.7 % | 81.7 % | – | – | – |
| | With AI checks (and investigation in run 1) | **85.0 %** | 81.7 % | 25 / **0** | 136–167 s | $0.068–0.299 |
| | **AI plus engineer accepting the 19 suggestions (one review)** | **97.2 %** | **82.6 %** | 13 categories and 1 geometry / **0** | +1 click | – |
| Duplex level 1, 10 rooms (validation) | Deterministic, AI, engineer | 50 → 50 → 60 % | 20 % | 1 / 0 | 138 s | $0.104 |
| Duplex level 2, 10 rooms (validation) | Deterministic (AI found nothing to check) | 100 % | 70 % | – | 97 s | $0 |

**Scenario 3 (engineer corrections):** no real engineer was available. The "engineer" accepted the AI's pending suggestions exactly as offered, and confirmed the merge dialog. No answers were taken from the reference.

**What the AI did and did not do**
- **False corrections: 0** [M]. That is 0 broken out of 102 AI-applied categories over four runs, and 0 out of 19 engineer-accepted suggestions.
- **Confidently wrong decisions (confidence ≥ 0.8 and wrong): 0** [M]. Stated confidence averaged 88–91 % while observed precision was 100 %, so the AI is somewhat under-confident on auto-applied items. The sample is too small for a meaningful calibration error figure.
- **Missed errors** [M]:
  - The investigation proposed no geometry correction on the Clinic floors (5 and 4 steps) or Duplex level 1 (5 steps).
  - 15–18 % of Clinic rooms and 80 % of Duplex level 1 rooms remain geometrically wrong.
  - The Duplex level 1 errors are rooms whose boundaries are not drawn ("evidence unavailable"), so declining was correct.
- **Interventions:** one review of 18–19 suggestions per floor. 1–2 rooms per floor wait for a "look at the drawing" consent.

**Silent-error detection (deterministic warnings and checks, `silent.ts`)** [M]
- Clinic: 36 of 39 wrong rooms are flagged (92 %), leaving **3 silent errors**.
- Duplex: 11 of 11 are flagged.
- **But 62 % of correct Clinic rooms are flagged too.** The warnings are not yet discriminative.

## 5. Engineering accuracy by metric [M unless marked]

**Room classification without AI (`classify-score.ts`)**
- Clinic: 60.8 %, with 100 rooms deliberately left "other" for the AI.
- Validation: 60.9 %. Danish names are missing from the vocabulary.

**Windows and doors against the IFC (`openings.ts`)**
- Clinic:
  - windows found 98.3 % (57 of 58), doors 92.4 % (231 of 250);
  - of those found, type right 99.0 %, width within ±5 cm 97.9 %;
  - 282 drawing openings have no IFC counterpart; these are open passages, about 100 of them narrow (under 0.5 m) gaps between wall pieces.
- Duplex: windows 33 %, doors 100 %.
- Molio: windows 0 %, doors 49 %.
  - On the upper floors the plan cut runs at sill height, which is an artefact of the cut.
  - On the ground floor the glazing lies outside the wall gaps.
  - The app reports this rather than staying silent: "N glazing lines are not in a wall opening; those windows are not in the model".
  - Tested placing glazing that lies inside a wall's band: it found no windows and added 5 unmatched openings, so it was reverted.

**External walls against the IFC space boundaries**
- Clinic: 79.2 %.
- Duplex: 52.4 %. The reference includes sloped roof faces, so it is unreliable.
- Molio: 64.7 %.

**Thermal invariants (Clinic plans, 265 rooms)**
- All hold, except reciprocity at 2,688 of 2,730: 42 junction slivers, 0.34 % of interior wall area.
- The openings invariant had 65 false violations on air boundaries; this was fixed.
- Duplex IFC: 3.1 % of partition area unmatched, all from the multi-storey stair. This is the known cross-storey pairing defect and is not fixed.

**Areas and volumes**
- Room areas (the area ±5 % figures) are in section 3.
- The volume invariant (a watertight shell) holds for every room of the Clinic plans and the Duplex.
- Excel and gbXML totals reproduce the model exactly.

**Floor alignment, partial roof, ceiling and floor exposure**
- The exterior and top invariants hold: 278 of 278 exterior surfaces.
- Not measured against an independent reference [U].

**Shafts, atriums, courtyards and voids**
- Covered by synthetic edge-case tests (an atrium with a void above, slab reported).
- Not measured on real reference drawings [U].

## 6. Export integrity [M] (`export-check.ts`)

| Project | gbXML schema 7.03 / 0.37 | Structure check | Model ↔ file read-back | Re-import | Excel read back |
|---|---|---|---|---|---|
| Duplex IFC, 21 spaces | valid / valid | ok | ok | 21/21 spaces, area exact | rows and area exact |
| Molio IFC, 117 spaces | valid / valid | 4 open shells | refused (correctly) | 117/117 spaces, area +0.34 % | rows and area exact |
| Clinic plans, 265 rooms | validator out of memory (9.8 MB) | ok | **ok after fix** (production refuses it) | exact | exact |
| Synthetic, 10,000 rooms | validator out of memory (114 MB) | ok | ok after fix | 10,000/10,000 rooms, area exact | rows and area exact |

**Molio refusal:** the Molio input has overlapping IfcSpace volumes, so the read-back correctly refuses the export.

**Schema validator memory limit:** the schema validator (xmllint-wasm) runs out of memory above about 10 MB. The app then exports and says that the schema check could not run. This is a known limit.

## 7. Browser performance (preview, installed Chrome, AI off, analytics blocked) [M] (`browser-app.mjs`)

These figures are for the synthetic test building: 4 storeys × 2,500 rooms = **10,000 rooms**, from 4 DXF files of 0.6 MB each.

| Step | Time | Longest main-thread stall | Browser memory (all processes) |
|---|---|---|---|
| Import 4 drawings and build the thermal model | 8.5 s | 1.0 s | 1.4 GB (the browser at rest was 0.8 GB) |
| At rest, 5 s | – | 18 ms (smooth) | 1.4 GB |
| Edit one room's category (full recalculation path, by design) | 4.1 s | 0.57 s | 2.5 GB |
| Undo / redo | 4.2 / 4.5 s | 0.67 s | 2.7–2.9 GB |
| Save project (6.1 MB) | 0.5 s | 0.5 s | 3.0 GB |
| Excel export (14.9 MB, written in the worker) | 20.3 s | **0.42 s** (was 11.1 s) | peak 4.3 GB |
| gbXML export (109 MB, checks on the page) | 8.7 s | **5.4 s** | peak 5.2 GB |
| Reopen the saved project | 4.7 s | 1.0 s | 3.0 GB |

**Incremental recalculation (Node, same 10,000 rooms):**
- one room's clear height takes 0.63 s and rebuilds 12 rooms;
- a full build takes 3.76 s.

**Assessment [E]**
- Up to a few thousand rooms the app is comfortable.
- At 10,000 rooms it works end to end, but:
  - the gbXML export freezes the page for about 5 s;
  - memory climbs to 3–5 GB after several edits and exports;
  - it should not be advertised for 10,000 rooms on 8 GB machines.

## 8. Defects found tonight and corrected

Each fix was investigated to its root cause, fixed in a general way, given a regression test that fails before and passes after, and checked against the full suite (437 tests pass).

1. **gbXML export refused for valid drawings** (Clinic plans; production has the same fault).
   - Shell closure used an absolute 1e-6 m² limit; micrometre vertex quantisation leaves 2–12e-6 m² on rooms of 17–98 m².
   - Opening sizes on the two sides of a partition were compared bit for bit.
   - Now: closure within 1 ppm of shell area, openings within 1 µm. An open shell is still refused. (c7f2852)
2. **gbXML refused at 10,000 rooms.**
   - Two unrelated partitions shared one 32-bit hash ID.
   - Physical IDs now use a 64-bit hash.
   - Room IDs keep their stored value, with a deterministic suffix for the rare collision (about 1 % of 10,000-room projects). Incremental recalculation rebuilds in full when a collision exists. (edb0b8c)
3. **Excel export froze the page for 11 s at 10,000 rooms.**
   - Excel is now written in the worker, with the page path kept as a fallback.
   - A follow-up bug (ExcelJS returns a byte view, not an ArrayBuffer) is fixed and checked in Chromium on the built worker. (edb0b8c, e75c736)
4. **The per-investigation cost limit was reported as "AI investigation step failed".**
   - It is now reported as reaching the cost limit.
   - The app's budget matches the server's $0.50 cap. (30e302b)
5. **Applying AI suggestions while another change was being calculated was refused silently** and reported as "could not be recalculated".
   - The app now says so and keeps the suggestions open.
   - The success check no longer relies on the undo history length. That history keeps 20 steps, so after 20 edits the check also hid auto-applied AI results. (30e302b)
6. **Cancelling a merge confirmation was reported as a recalculation failure.** It is now reported as cancelled. (17f755a)

**Fixed earlier in this session**
- Reader regression bisected to 1379466. See the blind caveat in section 3.
- Thermal-openings false violations.
- Integration of the v2 engine, thermal findings and the extent rule.

## 9. Remaining limitations and risks

- **Blind accuracy is about 27–31 % against a 98 % target [M].** This is the main risk. Room boundaries in unfamiliar drawings are the bottleneck: merging, open plans, boundaries not drawn and wall-gap closures.
- **The validation set is too small to steer the reader.** One justified change cost about 8 pp on blind. A larger, representative validation set is needed before more reader work.
- **The AI investigation corrected no real geometry.** The pilot evidence (0 wrong) suggests its caution is correct, but its value on geometry is not yet shown beyond the development case.
- **Warnings are not discriminative.** 62 % of correct rooms carry a warning, so the confidence display cannot yet tell engineers which rooms to check.
- **Not fixed:**
  - cross-storey partition pairing for multi-storey spaces (double-counted area in export);
  - 19 Clinic identification cases;
  - 42 junction slivers;
  - Danish vocabulary;
  - windows drawn over continuous wall lines are not placed (reported to the user).
- **Large projects:**
  - the gbXML export freezes the page for about 5 s at 10,000 rooms;
  - schema validation is unavailable above about 10 MB;
  - memory reaches 3–5 GB.
- **Unverified against references [U]:** floor alignment, partial exposures, shafts, atriums and courtyards on real drawings.

## 10. AI expenditure [M]

- **This pilot phase:** US$1.36 of the US$10 pilot budget, summed from the cost each AI response reports.
  - 11 runs, 68 AI calls.
  - Today's runs: Clinic first floor $0.28; Clinic second floor four runs $0.52; Duplex $0.10.
  - The earlier investigation demos are included.
- **Building Model AI overall since the start:** about US$3.95 [E, from the run logs]. The server ledger is the authority.
- No Studio allowance, subscriptions or services were used.
- No private drawings were sent; only openly licensed files were used.

## 11. Readiness for production [E]

**Ready, and worth releasing on their own after your review:**
- the export fixes (1–3), which production also suffers from;
- the AI workflow fixes (4–6);
- the AI room classification with engineer review: +16 to +23 pp on categories with AI, +36 pp with engineer review, 0 false corrections observed.

**Not ready:**
- **making the redesigned room detection the default.** It is better on development (82 vs 70 %) and validation (33 vs 32 %), but on blind drawings v1 is worse than production (27.3 vs 30.3 %) and v2 is only level with it (31.1 vs 30.3 %).

**Distance from the 98 % target:**
- development drawings: about 82 %;
- unfamiliar drawings: about 30 %.

**Recommended next phase:**
- a larger validation corpus that resembles real office drawings;
- reader work on boundary closure and open-plan division, measured there;
- a fresh blind set for the final claim.

## 12. Evidence and rollback

**Evidence**
- Tools are in `tools/bm-validate/`: `score`, `causes`, `classify-score`, `project-score`, `openings`, `export-check`, `silent`, `thermal`, `ai-pilot`, `browser-app`.
- Run outputs are local only: scratchpad `corpus/night`, `corpus/ai` and `perf`, plus the blind log `corpus/keys/blind-runs.log`.
- Pilot outputs are content-free call logs plus the saved projects of openly licensed drawings.
- Private drawings were not used, and their scratch copies were deleted earlier.

**Rollback**
- Production is untouched at 0a709fe, with tag prod-rollback-2026-12-29-bm5.
- The branch freeze is tagged `bm-freeze-2026-12-31`.
