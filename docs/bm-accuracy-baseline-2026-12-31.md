# Building Model: engineering accuracy baseline (frozen architecture)

Date: 2026-12-31. Frozen implementation: c28b422, tag `bm-arch-freeze-2026-12-31` (branch bm-v2-engine). Nothing under `src/` was changed. No parameters were tuned and nothing was merged or published.

## 1. What was compared

| Configuration | Code | How it was run |
|---|---|---|
| **Production** | main 0a709fe (v1 engine) | locally, from the same drawings |
| **Frozen v2, no AI** | c28b422, `engine: 'v2'` | locally, from the same drawings |
| **Frozen v2 + real AI, auto** | c28b422 preview, signed-in test account | browser pilot; model saved before any suggestion was accepted. Contains only what the app applies itself: reconciliation verdicts and AI-inferred values |
| **Frozen v2 + real AI, accept-all** | same run | the same model after an engineer accepts every pre-ticked AI suggestion as offered |

Identical inputs were used everywhere: the same DXF files and the same answers.
- Answers: stated storey elevation and floor-to-floor; clear height min(2.7 m, floor-to-floor − 0.3 m); ground below; exterior above; north 0.
- For Big Floor Plans (BFP), the bench settings: 3.0 m / 2.7 m.
- Saved browser models were rebuilt with the same answers. Their AI answers, overrides and reconciliation results were kept.
- A cross-check showed the browser path and the local path agree exactly. P1 was uploaded as DWG and converted in the page, then compared with the local v2 run from the converted DXF: identical on every metric.

## 2. Datasets

| Set | Use | Reference | Independence |
|---|---|---|---|
| Clinic (3 plan cuts, 269 spaces) | development | IfcSpace footprints, IfcRelSpaceBoundary, IfcWindow/IfcDoor | independent of the reader |
| Duplex (3 cuts, 21 spaces), Molio (8 cuts, 117 spaces) | previously evaluated validation | same | independent |
| BFP TP-01…04: clean, opaque layer names, walls on a note layer (12 drawings, 40 rooms × 3) | development | manual take-off (bench gt files) | prepared by the developer |
| Private drawing P1 (one plan, 135 tags) and private set P2 (four plan sheets, 642 tags) | your drawings, local only | per-tag area take-off made from the drawings | **diagnostic only**: not independent |

- **Blind sets were not opened.** Digitalhub, Esplanades, Taltech, Tuwien and Schependomlaan stay reserved for final validation. Blind-look count unchanged at 7.
- **Category reference:** reviewer-labelled from room names and not independent of AI. AI category gains are therefore an upper bound.

## 3. Measurement conventions

These were fixed in `tools/bm-validate/assess-score.ts` before results were read, with one exception noted below.

**Matching**
- A reference space belongs to the model space that holds its label position.
- A model space holding two labels is a merge.
- A model space of 1 m² or more holding no label is either:
  - a split fragment, if it lies inside a reference space; or
  - a false room, if it does not.

**Geometry** (one-to-one rooms)
- Area within 5 %.
- Perimeter within 5 %.
- Footprint IoU.
- Air volume within 5 % of reference area × the stated clear height. Plan cuts carry no heights, so volume is driven by area.

**Walls**
- External and internal wall length within 0.5 m or 10 % of the IFC physical wall boundaries.
- A second, geometric external reference is also used: the part of the outline facing no other space. It separates IFC boundary-flag conventions (party walls flagged EXTERNAL) from real errors.

**Adjacency and exposure**
- Horizontal adjacency: footprints facing each other across ≤ 0.6 m over ≥ 0.5 m.
- Vertical adjacency: overlap ≥ 1 m² with the storey directly above, only where that storey has a plan.
- Roof and floor exposure: exposed area within 1 m² or 10 %.
- *Adjusted after the first run:* IFC spaces named "Roof" or "Open to below" do not cover the rooms beneath them. These are roof zones and voids, such as a 1,564 m² roof zone over Clinic's upper floor and Duplex's attic. Before this adjustment they produced 152 apparent roof errors.

**Openings**
- Found if a drawing opening lies within 0.6 m of the IFC opening.
- Type and width (within 10 cm) are checked on found openings.
- Glazing: IFC window width × height, compared with windows placed on model walls.

**Identification**
- Number and name are compared after removing punctuation.
- Category is checked against the reviewer reference.
- Conditioning is checked against the reference category's default.

**Warnings**
- A matched room is *wrong* if it is merged or its area is off by more than 5 %.
- A room is *flagged* if any finding, Model Check item or thermal invariant names it.
- Production has no Model Check or thermal invariants, so for production only findings count.

**Causes**, applied in this order (rules as in causes.ts):
1. **Reference incompatibility:** the plan cut cannot show the space, or it overlaps other spaces by more than 20 %, or it is under 0.5 m².
2. **Missing architectural information:** less than 70 % of the boundary is drawn.
3. **Identification:** the outline was found but the label sits in another room.
4. **Genuine engineering error.**

Two further labels apply to categories:
- **Unsupported interpretation:** an AI-inferred value that is wrong.
- **Propagated:** an error inherited from another room or field.

## 4. Consolidated results

### 4.1 IFC plan-cut sets, pooled: Clinic + Duplex + Molio, 407 reference spaces

Each cell shows accuracy / failure count. Causes are given for v2 + AI accept-all.

| Metric | Production | v2, no AI | v2 + AI auto | v2 + AI accept-all | Root causes (v2 + AI) | Engineering significance |
|---|---|---|---|---|---|---|
| Rooms detected | 79.4 % / 84 | 79.6 % / 83 | 79.6 % / 83 | 79.6 % / 83 | missing architectural information 73 (Molio boundaries not drawn); genuine 5; reference incompatibility 5 | Excluding undrawn and incompatible spaces, detection is 98.4 %. The real misses are 5. |
| Rooms not merged | 60.0 % / 79 | 72.0 % / 31 | 72.0 % / 31 | 72.0 % / 31 | reference incompatibility 14; genuine 9; missing information 8 | v2 removes most of production's merges (Clinic 57 → 9). The remaining 9 genuine merges cause wrong loads in both rooms. |
| Split fragments | 7 | 4 | 4 | 3 | genuine | small |
| False rooms | 11 | 11 | 11 | 8 | genuine | phantom heat-loss surfaces; small area |
| Area within 5 % (all spaces) | 55.0 % / 183 | 62.2 % / 154 | 62.2 % / 154 | 62.4 % / 153 | among one-to-one rooms: genuine 38; the rest are missing, merged or undrawn rooms | Absolute area error: production 71.7 %, v2 47.3 % on Clinic. These figures include merges. |
| Footprint IoU ≥ 0.9 (one-to-one) | 95.1 % / 12 | 89.8 % / 30 | 89.8 % / 30 | 90.1 % / 29 | genuine | v2 matches more rooms one-to-one (251 vs 202 on Clinic), including harder ones |
| Perimeter within 5 % | 85.2 % / 36 | 81.9 % / 53 | 81.9 % / 53 | 81.9 % / 53 | genuine 51 | affects wall areas |
| Air volume within 5 % | 91.8 % / 20 | 86.3 % / 40 | 86.3 % / 40 | 86.7 % / 39 | follows area; heights are supplied | Heights are missing architectural information in plans. |
| Overlapping model spaces | 0 | 0 | 0 | 0 | none | none |
| External wall length vs IFC | 70.1 % / 73 | 72.0 % / 82 | 72.0 % / 82 | 72.0 % / 82 | genuine 57; reference incompatibility 24 (party walls flagged EXTERNAL in IFC) | Against either reference: 80.2 %. The fabric heat-loss path. |
| Internal partition length vs IFC | 62.3 % / 92 | 59.0 % / 120 | 59.0 % / 120 | 58.4 % / 122 | genuine 120 | affects interzone coupling, not envelope loss |
| Horizontal adjacency precision / recall | 95.8 % / 98.0 % | 94.9 % / 95.7 % | 94.9 % / 95.7 % | 95.0 % / 95.8 % | genuine 55; missing information 5 | good |
| Vertical adjacency precision / recall | 73.6 % / 98.7 % | 70.9 % / 96.9 % | 70.9 % / 96.9 % | 70.5 % / 96.9 % | over-linking: about 100 extra ceiling links | Interzone areas are split among too many rooms above. |
| Roof exposure | 88.5 % / 28 | 87.4 % / 37 | 87.4 % / 37 | 87.4 % / 37 | genuine 22; propagated from rooms above not modelled 13; missing information 2 | Partial roof exposure only 68–71 %. |
| Floor exposure | 93.4 % / 16 | 90.4 % / 28 | 90.4 % / 28 | 90.4 % / 28 | genuine 25; propagated 3 | Partial floor exposure only 44–50 %. |
| Windows found | 32.3 % / 136 | 32.3 % / 136 | 32.3 % / 136 | 32.3 % / 136 | genuine 136: Molio 0/119 (full-height façade glazing), Duplex 8/24 | **Largest envelope gap.** Glazing placed is 88 m² of 524 m². Clinic alone: 57/58 windows. |
| Doors found | 79.6 % / 78 | 79.1 % / 80 | 79.1 % / 80 | 79.1 % / 80 | genuine | moderate |
| Opening type right / width within 10 cm | 97.8 % / 98.6 % | 98.1 % / 99.5 % | same | same | genuine 7 | good when found |
| Drawing openings with no IFC opening | 386 of 756 | 299 of 667 | 299 of 667 | 299 of 667 | mostly open passages, curtain-wall bays and duplicates | inflates passage count |
| Room number right | 5.3 % / 231 | 89.4 % / 31 | 89.4 % / 31 | 89.4 % / 31 | genuine | Production reads Clinic numbers into the name field. |
| Room name right | 96.7 % / 8 | 96.9 % / 9 | 96.9 % / 9 | 96.9 % / 9 | genuine | good |
| Category right | 55.3 % / 109 | 64.8 % / 103 | **82.6 % / 51** | **98.3 % / 5** | classifier 5 | **The largest AI contribution.** The reference is not independent of AI. |
| Wrong category without a review prompt | 3 | 0 | 0 | 4 | accepted AI suggestions | 4 wrong categories became settled once accepted. |
| Conditioning right | 66.8 % / 81 | 69.3 % / 90 | 85.3 % / 43 | 98.3 % / 5 | propagated from category | follows category |
| Wrong rooms with a warning | 94.9 % (5 silent) | 85.9 % (10 silent) | 85.9 % (10) | 85.7 % (10) | genuine 9; missing information 1 | **10 incorrect results shown with no warning** in v2. Production has fewer silent errors but far more wrong rooms. |
| Correct rooms warned anyway | 55.4 % / 124 | 51.8 % / 131 | 51.8 % / 131 | 52.0 % / 132 | — | **About half of all correct rooms carry a warning: warning fatigue.** |
| Corrections needed: room geometry | 155 | 153 | 153 | 148 | — | real engineer work |
| Corrections needed: category + conditioning | 190 | 193 | 94 | 10 | — | AI removes about 95 % of this work (with the caveat above) |
| Warnings + checks shown | 874 | 761 | 768 | 770 | — | about 1.9 prompts per reference space |

Per set, v2 + AI accept-all:

| Set | Area within 5 % | External wall | Categories |
|---|---|---|---|
| Clinic | 79.9 % | 76.5 % | 98.4 % |
| Duplex | 42.9 % (8 of 21 spaces merged: open plan, 5 boundaries not drawn) | 33.3 % | 100 % |
| Molio | 25.6 % (69 of 117 boundaries not drawn in the model) | 50.0 % | 96.7 % |

### 4.2 Big Floor Plans take-offs: 4 plans × 3 variants, 40 rooms each

Rooms count as correct when a room holds exactly one take-off room and its area is within 10 % (bench rule).

| Variant | Production | v2, no AI | v2 + AI | Notes |
|---|---|---|---|---|
| Clean: rooms correct | 38/40 | 38/40 | 38/40 | CLOSET 2 + HALL (TP-01) merged in every configuration. Adjacency P/R 91.0/98.6 %; external wall by orientation exact; openings 32/32 windows, 49/49 doors and passages. |
| Opaque layer names: rooms correct | 24/40 | 27/40 | **29/40** | AI fixes TP-02 (2 → 4). TP-01 stays at 12/21: AI was **rejected** there, correctly. TP-04 stays at 1/3. |
| Opaque: windows | 3/32 | 2/32 | **0/32** | **No configuration reads windows when layer names say nothing. AI does not recover them.** |
| Opaque: wrong rooms without a warning | 4 of 15 | 3 of 13 | 3 of 11 | — |
| Wall on a note layer: rooms correct | 0/40 | 0/40 | **4/40** | AI recovers TP-02 completely (0 → 4, all applied). TP-01, TP-03 and TP-04 build **no model** in any configuration, with **no warning** in the no-AI configurations. |

### 4.3 Private drawings (local only; reference diagnostic, not independent)

| Drawing | Configuration | Tags found | Area within 5 % | Merged | Missing | Silent wrong / wrong | Correct but warned |
|---|---|---|---|---|---|---|---|
| P1 (135 tags) | Production | 96.3 % | 37.8 % | 15 | 5 | 20 / 79 | 21 / 51 |
| P1 | v2 | 99.3 % | 48.1 % | 7 | 1 | 17 / 69 | 37 / 65 |
| P1 | v2 in the browser (DWG) | identical to v2 | | | | | |
| P2 (642 tags) | Production | 96.0 % | 52.8 % | 44 | 26 | 23 / 277 | 277 / 339 |
| P2 | v2 | 98.4 % | **77.1 %** | 12 | 10 | 16 / 137 | 388 / 495 |

- **v2 + real AI was not measured on the private drawings.** The test account's daily AI allowance (`daily-allowance`) had been used by today's runs, so every AI call was refused and nothing was spent. The spending control worked as designed. I did not raise the limit, which would need your approval.
- The four-sheet P2 set also did not finish building in the browser within the pilot's 3-minute wait. Locally, v2 needs 397 s for these four sheets.
- Private runs were set to structured data only. Sheet images were forced off, and no image was sent.

## 5. AI contribution

- **Geometry:** essentially none on the IFC sets.
  - Reconciliation reported "same geometry" on Clinic, Duplex and Molio.
  - Accept-all removed 3 false rooms and 1 fragment on Clinic. Area within 5 % rose by 1 space, and internal partitions dropped by 2.
  - On drawings with unusable layers the AI matters most: TP-02 opaque 2 → 4 rooms, and TP-02 note-layer 0 → 4. Where it would have worsened the model (TP-01 opaque) it was rejected.
  - It did not help TP-01, TP-03 or TP-04 on the note layer, TP-04 opaque, or any windows.
- **Identification:** large. On the IFC sets, categories rose from 64.8 % to 82.6 % applied automatically, and to 98.3 % after accepting suggestions; conditioning followed. This number is an upper bound: the category reference was written by Claude from the names.
- **Incorrect high-confidence results:**
  - No AI-inferred category was wrong in the auto configuration.
  - After accept-all, 4 wrong categories became settled with no review prompt left.
  - Reconciliation applied no geometry it should not have. Every applied region was correct against the take-off.
- **Escalations needing an engineer:**
  - TP-02 opaque: 3 regions.
  - TP-03 opaque: 1 region (QUEUE / MOBILE PICKUP). In the earlier browser demonstration on the same drawing, this region was **rejected**. The verdict changes between runs because the AI reading itself varies.
- **Reporting inconsistency:** on Clinic and Molio, the chat says "7 rooms changed area" and "13 rooms changed area" next to "Reconciliation: the AI-assisted reading gives the same geometry". The second message uses the tolerance; the first does not. This confuses the engineer. It is related to freeze issue 2.
- **Cost:**
  - This stage: US$0.51, all on public drawings; 0 images; 0 on private drawings.
  - Pilot total: about $2.39 of $10.
  - Building Model AI overall: about $4.98.

## 6. Separation of failures (v2 + AI, IFC sets)

| Class | Count | What it means |
|---|---|---|
| Genuine engineering errors | 670 metric failures (plus 132 warnings on correct rooms). Distinct rooms: 5 missing, 9 merges, 3 fragments, 8 false rooms, 38 area-off rooms. Also 136 windows, 80 doors, about 100 extra vertical links, 57 external-wall lengths. | the calibration and correction targets |
| Reference incompatibility | 5 undetected, 14 merged, 24 external-wall cases (party walls), 4 propagated exposures | not errors of the tool; exclude from accuracy targets |
| Missing architectural information | 73 undetected (boundaries not drawn: Molio 69, Clinic 9, Duplex 5), 8 merged, 9 exposures propagated from undrawn spaces above, all storey heights | needs input from the engineer or other documents, not calibration |
| Unsupported interpretation | 0 wrong AI-inferred categories in auto mode; 4 after uncritical acceptance; 1 non-repeatable reconciliation verdict | AI governance, not geometry |

## 7. Engineer intervention, v2 + AI per 100 reference spaces

- **Geometry corrections actually needed:** about 36. Most are merged or undrawn open-plan spaces and area-off rooms.
- **Category and conditioning corrections:** 2.5.
- **Reconciliation decisions:** 0 on the IFC sets; 4 on 12 BFP drawings.
- **Prompts shown:** about 190, of which about 52 % sit on correct rooms.
- **Silent errors:** about 2.5 wrong rooms per 100 carry no warning.

## 8. The four outstanding issues from the architectural freeze

1. **"Keep drawing-only" refused for drawing-wide statements.** Not exercised in these runs: no region was escalated on a drawing-wide statement. It stays open as recorded in the freeze (TP-02 demonstration). Severity: workflow block for the engineer; no accuracy effect measured.
2. **Over-sensitive room matching in the reconciliation diff.** Measured symptom: on Clinic and Molio, 7 and 13 rooms "changed area" in the effect line while reconciliation found nothing to reconcile. On TP-02 opaque, 3 of 4 differing regions went to the engineer. Severity: unnecessary escalations and contradictory messages.
3. **Openings found by one reading only escalate as "indistinguishable"; door swings are not used as evidence.** No opening escalated in these runs. The related measured gap is larger: windows are not read at all from opaque-layer drawings (0/32) or Molio façades (0/119). Severity: the largest envelope error.
4. **TP-01 opaque: 21 versus 20 rooms (one unnamed space).** Still unresolved:
   - The opaque reading produces 21 spaces where the clean reading produces 20: one extra unnamed space, and 7 rooms whose names are not read.
   - CLOSET 2 + HALL stay merged in every configuration, including clean and production.
   - AI was rejected on TP-01, so it does not change this.

## 9. Priorities indicated by the measurements (for your decision; nothing started)

1. Window recognition without layer semantics (façade glazing, opaque layers). This is the largest envelope error.
2. Warning precision: about 52 % of correct rooms are warned, while 10 wrong rooms are silent.
3. Vertical over-linking (about 100 extra ceiling links) and partial roof/floor exposure (44–71 %).
4. Remaining genuine merges and area-off rooms (Clinic 9 merges; 38 area-off rooms).
5. No-model drawings must warn: wall on a note layer gives 0 rooms and no warning without AI.
6. Freeze issues 2 and 4; then 1 and 3.

## 10. Limitations

- **Category reference:** reviewer-labelled and not independent of AI.
- **Private reference:** from the drawing itself.
- **BFP take-offs:** prepared by the developer.
- **Heights:** stated, not measured, in every configuration.
- **AI runs:** one run per drawing, and AI readings vary between runs (the TP-03 example).
- **Private AI:** not measured (daily allowance).
- **Blind sets:** untouched, and kept for validation after calibration.

## Reproduction

All tools are in `tools/bm-validate/`. Data and outputs stay in the local scratch folder.

| Tool | What it does |
|---|---|
| `assess-ref.ts` | builds the IFC reference |
| `assess-dump.ts` | dumps any code tree or saved project |
| `assess-score.ts` | scores the dumps |
| `assess-table.mjs` | builds the pooled table |
| `assess-bfp.ts` | runs the BFP bench metrics |
| `assess-private.ts` | handles the local-only drawings |
| `ai-pilot.mjs` | browser AI runs; multiple files; sheet images explicitly off unless `--sheets`; stops on any unexpected image |
