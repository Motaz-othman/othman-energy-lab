# Building Model: engineering accuracy corrections, consolidated comparison

Branch `bm-v2-engine`. Architecture frozen at c28b422. Frozen baseline: eff231d (`docs/bm-accuracy-baseline-2026-12-31.md`).
Corrections: b4f2d6d, 7ec10d8, f9c7d52, 1937e6d, 1f80c51. Methodology: 2465598, 3aa60d1 and the scorer changes listed in §1.
Nothing merged or published. Production is unchanged (main 0a709fe). The blind sets were not opened (blind-look count still 7).

## Summary

- **Windows no longer depend on layer names.** Windows visible in the drawing and found rose from 38.3 % to 83.2 % on the IFC sets. On the BFP drawings with meaningless layer names, windows found rose from 2 to 32 of 32. Genuine window misses fell from 90 to 3.
- **Misleading layers.** Walls drawn on an annotation layer used to give an empty model, with no message. They now give the same rooms as the named drawing, plus a warning that names the layer. A plan whose walls cannot be found now reports an error.
- **Room boundaries.**
  - Genuine room-area errors fell from 18 to 13.
  - Split rooms fell from 4 to 2, and false rooms from 11 to 9; the 9 left are all unnamed shafts and chases.
  - Internal partition length agreement rose from 59.0 % to 61.7 %.
  - Horizontal adjacency recall rose from 95.7 % to 96.5 %.
- **Exposure.**
  - Roof exposure within tolerance rose from 86.3 % to 88.8 %; partial roof exposures rose from 53.3 % to 73.3 %.
  - Floor exposure rose from 95.9 % to 96.6 %.
  - Most of the remaining exposure errors propagate from room boundaries.
- **Warnings.**
  - Warnings and checks shown to the engineer fell from 756 to 537.
  - Correct rooms carrying a warning fell from 51.4 % to 23.8 %.
  - Genuine silent errors on the IFC sets: 2 at baseline, 2 now.
  - On the private drawings, silent errors rose (§4.3). The baseline warnings flagged almost every room, so their removal exposed wrong rooms they had covered by chance. Reinstating the one warning type that carried some signal was tested, and it is not worth its noise.
- **AI (step 2):** structured AI with reconciliation raised Clinic category accuracy from 61.7 % to 98.8 % and Molio from 80.0 % to 96.7 %, and fixed one opaque BFP plan. Geometry, walls and openings were unchanged by the AI. Visual interpretation cost twice as much with no net gain. Walls on a furniture-named layer remained unrecovered (§5).

## 1. Methodology corrections (step 1)

Every rule below applies to the frozen baseline and to the current engine alike. The baseline column was re-dumped from a c28b422 worktree with the current dumper, and its geometry matches the original baseline dump exactly. The original baseline results and references are kept unchanged in the assessment scratch area. The scorer changes:

1. **Vertical adjacency.**
   - The same area thresholds now apply to the reference and to the model.
   - A point within 0.35 m of a space on the next storey counts as covered (wall-strip tolerance) but not as a vertical pair.
   - Voids ("open to below") cover the space below. Only IFC "Roof" zones are excluded.
2. **Openings visible in the drawing versus openings only in the IFC.**
   - Each IFC opening is tagged visible or not visible in the plan cut.
   - Openings stacked in elevation at one plan position count as one plan opening; the widest is the primary.
   - Abutting IFC windows that the drawing shows as one opening count as one opening of the same glazed area.
   - Interior glazing that the model places as a glazed partition is a reference convention.
   - Curtain walls are added to the reference from IfcCurtainWall, with their plates and members. One counts as found when model windows cover at least 50 % of its length.
3. **Failure classes.** Every failure carries one of three classes: genuine engineering error, missing architectural information, or reference incompatibility.
   - Merges across a boundary the drawing does not draw are **missing information**. So are room-area errors where the shared boundary is inferred.
   - A model room more than 10 % larger than a reference space that has an undrawn edge of 2.5 m or more is **missing information**. Examples: the Duplex level-2 hallways over a stair opening with no stair drawn, and Clinic 3AC1, whose curtain wall is outside the plan cut.
   - A visible door missed where no room is modelled on either side takes the cause of the rooms there. Its walls are not in the cut, and a door is only found as a gap in a wall.
   - Unnamed enclosures with no IFC space (shafts, chases) are **reference incompatibility**.
   - Exposure failures caused by a wrong room boundary take that room's cause.
4. **Warnings.** Only items the engineer sees as warnings count, not info-level notes.
5. **Glazing area.** The scorer reports placed exterior glazing against visible exterior IFC glazing, both overall and on matched rooms, at model height and at IFC height.

## 2. Engineering corrections (step 3)

For each failure mechanism, I established the cause on the drawings first, then made a general correction. Each was tested with targeted tests (synthetic plans, or plans generated from the openly licensed BFP drawings) and checked for regressions before commit.

| Mechanism (where found) | Established cause | Correction | Verified |
|---|---|---|---|
| Windows lost with meaningless layer names (BFP opaque) | Glazing layer read as wall from its pair geometry. Glazing cut into pieces, so no single segment covered the gap. Glazed façades with no wall gap. | A wall layer drawn as window symbols between another layer's jambs is glazing. Coverage is the union of glass spans. Glazed runs with no gap become windows. Multi-leaf walls: a gap takes the type of the aligned gap in the next leaf. | Opaque BFP 2 → 32/32. Curtain-wall synthetic, whole and in pieces. |
| Curtain walls (Clinic) | Same as above. Most IFC curtain walls are interior or outside the cut. | As above. | 0 → 7 of 31 found. 2 genuine misses remain. |
| Opening found twice (walls drawn as several leaves) | The same opening was detected in each leaf and placed twice, giving overlap warnings. | An exact duplicate is used once (info). Clips of 5 cm or less are info. | Leaf test. Clinic warnings 484 → 243. |
| Rooms joined through wall cavities (Clinic) | Closures between stacked leaves were treated as separate walls; cavities were read as rooms. | Stacked closures are unified. Side probes reach beyond the outermost leaf. Unnamed enclosures with mean width under 0.6 m are not rooms. | Room-boundary tests. Splits 4 → 2. |
| Room numbers with prefixes ("Rum nr. K12") | The number was not recognised, so rooms were wrongly reported as merged. | Number prefix forms are read. The merged-rooms warning needs distinct numbers or distinct names. | Room-number tests. Room number right 89.4 → 99.7 %. |
| Walls on an annotation layer (BFP wallnote) | No layer was a wall by name, and the geometric test looked only at layers with no telling name. The no-walls error was dropped together with the floor, so the result was an empty model with no message. | With no wall layer at all, the annotation layer with the strongest wall pattern (≥ 70 % paired lines, ≥ 20 m) becomes the walls, with a warning naming it. A plan with doors, glazing or room numbers but no walls reports its errors. Furniture and fixture layers are not tried, because their outlines pair as well as walls do. | 0 → 38/40 rooms, identical to the named drawing. Walls on a furniture layer still give no rooms, but now with an error. |
| Doorway jamb drawn as a separate small outline (Clinic 1C13, silent error) | The jamb piece read as a column; column faces are never wall ends. The face test also skipped it, because its width equalled the wall end's only to drawing precision. The solver then joined a corridor strip to the room. | A small piece attached to the walls is a stub. Its faces are jambs only opposite a true wall end of the same thickness, in line, across a doorway-wide gap, and never duplicate an opening. Faces equal in width to 5 mm qualify. | Test fails before the fix. Clinic: genuine silent errors 7 → 4 (before the methodology update), doors found +5, partitions +2.2 points. Duplex, Molio and BFP unchanged. |

Two corrections were tried and reverted. A warning for unnamed spaces joined to named rooms caught none of the silent cases and flagged correct rooms. Reinstating the reciprocity-residue warnings is assessed in §4.3.

## 3. Test effort

- Targeted tests were run during the corrections. The full suite was run before each commit: 88 files, 1124 tests passing, 3 skipped. The browser and Airflow tests were excluded, as required.
- The comprehensive comparison was run once the corrections were integrated. An earlier intermediate run on the IFC sets served to locate the remaining silent errors.

## 4. Consolidated comparison against the frozen baseline

### 4.1 IFC sets (Duplex, Clinic, Molio; 407 reference spaces; final methodology for both columns)

| Metric | Baseline | Current |
|---|---|---|
| Rooms detected | 79.6 % | 79.9 % (73 of the 82 misses are missing architectural information, mostly Molio walls outside the cut) |
| Rooms not merged | 72.0 % | 72.5 % (no genuine merges; 16 undrawn boundaries, 14 reference conventions) |
| Area within 5 % | 62.2 % | 63.9 % (genuine 18 → 13) |
| Footprint IoU ≥ 0.9 | 89.8 % | 90.5 % |
| Air volume within 5 % | 86.3 % | 88.1 % |
| External wall length vs IFC | 72.0 % | 73.6 % |
| Internal partition length | 59.0 % | 61.7 % |
| Horizontal adjacency P / R | 94.9 / 95.7 % | 95.4 / 96.5 % |
| Vertical adjacency P / R | 92.3 / 92.7 % | 92.1 / 93.1 % |
| Roof exposure (partial) | 86.3 % (53.3 %) | 88.8 % (73.3 %) |
| Floor exposure | 95.9 % | 96.6 % |
| Windows visible in the drawing found | 38.3 % | 83.2 % (genuine misses 90 → 3) |
| Doors visible found | 80.3 % | 81.6 % (genuine 19 → 14; 55 are in rooms whose walls are outside the cut) |
| Opening type right | 98.1 % | 99.3 % |
| Exterior glazing placed / visible exterior IFC | 88 / 443 m² | 161 / 443 m² (Molio façade walls are outside the cut) |
| Exterior glazing on matched rooms (placed / IFC widths at model height) | 61 / 112 m² | 101 / 114 m² (the rest is window height: the plan gives no head heights) |
| Room number / name right | 89.4 / 96.9 % | 99.7 / 99.3 % |
| Category right | 64.8 % | 65.1 % (classifier unchanged) |
| Correct rooms with a warning | 51.4 % | 23.8 % |
| Wrong rooms with a warning | 85.9 % | 81.5 % |
| Warnings + checks shown | 756 | 537 |
| Genuine silent errors | 2 | 2 |

Vertical adjacency precision is 0.2 points lower. The two added pairs come from room shapes that changed (the 1C13 strip moved from the room to the corridor). On review, they are not a new error mechanism.

### 4.2 BFP drawings (openly licensed; 4 plans, 40 rooms, 32 windows, 38 doors per variant)

| Variant | Baseline: rooms / windows / doors | Current: rooms / windows / doors | Warnings + checks (baseline → current) |
|---|---|---|---|
| Named layers | 38 / 32 / 38 | 38 / 32 / 38 | 6 → 4 |
| Meaningless layer names | 27 / 2 / 38 | 27 / 32 / 38 | 137 → 113 |
| Walls on an annotation layer | 0 / 0 / 0, no message | 38 / 32 / 38, layer named in a warning | 0 → 8 |
| Walls on a furniture layer | 0, no message | 0, no-walls error | – → 4 |
| Walls on a door layer | – | 38 / 32 / 38 | 4 |

With meaningless layer names, the 13 wrong rooms are unchanged. They come from closures and merges that layer names had resolved, and 3 of them remain silent. Section 5 measures whether the AI interpretation recovers them.

### 4.3 Private drawings P1 and P2 (local only; reference is a take-off from the drawings, so diagnostic, not independent; no AI and no images)

| | P1 (135 tags): baseline → current | P2 (642 tags): baseline → current |
|---|---|---|
| Rooms found | 99.3 % → 99.3 % | 98.4 % → 98.4 % |
| Area within 5 % | 48.1 % → 48.1 % | 77.1 % → 77.1 % |
| Merged | 7 → 7 | 12 → 12 |
| Warnings shown | 375 → 151 | 4974 → 650 |
| Correct rooms with a warning | 37/65 → 23/65 | 386/495 → 91/495 |
| Wrong rooms with no warning (silent) | 17/69 → 43/69 | 16/137 → 71/137 |

Geometry on these drawings is unchanged. The jamb-stub and misleading-layer corrections do not trigger here, and the window corrections do not affect area or merges.

The rise in silent errors comes from warnings removed as noise. Per warning code on P2 at baseline:
- Opening-overlap flagged 74 % of wrong rooms and 69 % of correct rooms: noise.
- Small opening clips flagged 58 % against 40 %.
- Reciprocity residues under 0.5 m² flagged 34 % against 16 %.

Reinstating the residue signal as one warning per room was tested on the current engine:
- **Any residue:** P2 would catch 13 of the 71 silent wrong rooms while newly flagging 52 correct rooms; P1 6 for 3; IFC sets about 3.4× lift overall, but small among silent rooms.
- **Two or more residues:** P2 4 for 20, P1 2 for 0.

Among rooms now silent the lift is about 1.4×, so the residues stay info. At baseline, 78 % of correct P2 rooms carried a warning, so a warning carried almost no information. Now the rate is 18 % of correct rooms against 48 % of wrong rooms (66 of 137). Most remaining silent rooms on P2 are area errors: the private reference marks a room wrong when its area is off by more than 5 % or 0.25 m², which no warning available to the engine detects.

## 5. AI assessment (step 2)

### 5.1 Set-up

- **Inputs:** public drawings only.
  - BFP TP-01 to TP-04 in four variants: clean, opaque (meaningless layer names), wallnote (walls on an annotation layer) and wallfurn (walls on a furniture layer).
  - The Duplex, Clinic and Molio plan sets.
  - No private drawing or image was sent.
- **Configurations,** compared on identical inputs:
  - **det:** deterministic V2, current code.
  - **c2:** V2 with structured AI interpretation, no images.
  - **c3:** V2 with structured and visual interpretation (sheet images).
- **Two models scored per AI run:**
  - **pre:** the model saved before the engineer accepted any suggestion. It shows what the AI interpretation itself changed.
  - **acc:** the model after every suggestion was accepted as offered. The difference from pre is the contribution of reconciliation and acceptance.
- **How the runs were made:** in the preview deployment, through the real signed-in workflow (`ai-pilot.mjs`), and scored with the same tools as §4.
- **Account limits:** the daily quick allowance was raised temporarily for one test account. The owner approved this. It was done with `db/bm/9001_temp_test_override.sql`, which expires by itself after 12 h, and is reverted by `9002` before publishing.
- **Results:** 40 runs; 32 completed. The 8 wallfurn runs produced no model (§5.3).
- **Cost:** US$0.56 for c2 and US$1.15 for c3, about US$1.8 in total including the probe and the wallfurn attempts.
- **Caveat on "det":** for the IFC sets, det comes from the DXF path, while the AI runs come from projects saved by the browser. Small differences between det and pre with no AI decision behind them (Duplex area within 5 %, Molio doors +1) are due to that path difference. They are not attributed to the AI.

### 5.2 Results

**IFC sets: rooms detected, geometry, walls and openings.** The values below are the same in every configuration. The AI did not change room detection, merges, wall lengths, windows or doors.

| Set | Rooms found | Area within 5 % | Windows found | Doors found |
|---|---:|---:|---:|---:|
| Duplex | 95.2 % | 42.9 % (pre/acc 47.6 %, path) | 75.0 % (83.3 %, path) | 100 % |
| Clinic | 97.0 % | 82.2 % | 73.0 % | 94.4 % |
| Molio | 37.6 % | 25.6 % | 50.4 % | 48.7 % (49.6 %, path) |

**Identification and warnings.**

| Measure | det | c2 pre | c2 acc | c3 pre | c3 acc |
|---|---:|---:|---:|---:|---:|
| Clinic category correct | 61.7 % | 83.8 % | **98.8 %** | 81.4 % | **98.4 %** |
| Clinic conditioning correct | 66.4 % | 86.6 % | **98.8 %** | 85.0 % | **98.4 %** |
| Clinic fragments / false rooms | 2 / 3 | 2 / 3 | 1 / 1 | 2 / 3 | 1 / 1 |
| Clinic vertical adjacency P / R | 91.5 / 92.6 | 91.5 / 92.6 | 90.8 / 92.6 | 93.0 / 93.0 | 92.3 / 93.0 |
| Clinic silent errors (of 40 wrong rooms) | 10 | 10 | 9 | 11 | 10 |
| Molio category correct | 80.0 % | 96.7 % | 96.7 % | 80.0 % | 80.0 % |
| Room number / name (all sets) | 99.6–100 % | unchanged | unchanged | unchanged | unchanged |

**BFP.**
- Opaque TP-02: rooms 2/4 → 4/4 with both c2 and c3, already in the pre model. The structured interpretation of the layer conventions corrected it.
- No other BFP result changed: rooms, area, adjacency, roof, windows and doors are the same in all configurations.
- c3 added one silent error on opaque TP-01 (3 → 4 of 9).

### 5.3 Contribution of each part

- **Structured interpretation (layer conventions, schedule): 35 calls, US$0.22.**
  - The traces record 0 explicit decisions, yet the conventions reading fixed opaque TP-02.
  - It did **not** recover walls drawn on a furniture-named layer (wallfurn). The deterministic error stands, no model is built, and the workflow cannot continue. This is the clearest remaining gap the AI was expected to close.
- **Space identification + acceptance (reconciliation): the only large, measurable gain.**
  - Clinic category correct 61.7 → 98.8 % and conditioning correct 66.4 → 98.8 %. About half of the gain is in the pre model (auto-applied evidence); the rest comes from accepted suggestions.
  - Molio category correct 80.0 → 96.7 %.
  - Acceptance also removed 1 fragment and 2 false rooms in Clinic.
- **Name reading:** the most decisions (182 in c2, 157 in c3) and US$0.26 in c2. No measurable gain: deterministic numbers and names were already 99.6–100 %.
- **Boundary, consistency and vertical verifiers:** 6, 2 and 2 decisions. Effects stay within ±1 room: Clinic silent errors 10 → 9, vertical precision −0.7 points.
- **Visual interpretation (c3 against c2): 27 calls, US$0.70, 61 % of the c3 cost. No net gain.**
  - Small positive: Clinic vertical adjacency P/R +1.5/+0.4 points in the pre model.
  - Small negatives: one extra silent error in BFP opaque TP-01 and in Clinic (9 → 10). Molio received no accepted suggestion (category 96.7 → 80.0 % against c2), because fewer space-identification decisions were offered with images (8 against 20 in c2).
- **Evidence retrieval (levels):** escalation from level 0 to level 1 occurred only on small BFP plans (TP-01). It did not change any scored result. Its contribution cannot be separated with this sample.

### 5.4 Conclusions

1. On the public sets, the AI improves **identification** (category and conditioning) through space identification and reconciliation. It does not improve **geometry**: rooms, boundaries, walls, openings and exposures are the same with and without it. The geometry corrections of step 3 remain the main accuracy driver.
2. Visual interpretation costs about twice as much as structured interpretation and gives no net measured improvement on these inputs. It should stay optional, not a default, until a case shows a gain.
3. Name reading spends the most decisions for no measured gain on these inputs. Its value is limited to drawings where deterministic name reading fails; none of the public sets is such a drawing.
4. The AI did not handle walls on a furniture-named layer. The deterministic error message remains the only outcome there.

## 6. Remaining genuine errors and their causes

- **Silent (IFC sets):**
  - Clinic 2C07: the toilet vestibule behind a 0.85 m doorway-width gap is modelled as its own space, while the IFC includes it in the toilet. Both readings are defensible, and the thermal effect is nil.
  - Clinic 1B09: 4.5 vs 4.1 m², a small appendage.
- **Doors (14):**
  - Doors drawn as closed leaves in 25 mm partitions, below the minimum wall thickness, so there is no gap to find (Clinic, toilet-cubicle style; 3 of the Clinic misses). The other misses were not investigated individually.
- **Classifier:** category right 65 %. Unchanged in this stage; not in the priority list.
- **Perimeter and partition length:** most of the remaining differences are wall-face offsets against the IFC space boundaries, not room-topology errors.
- **Molio:** 73 rooms and the façade glazing are outside the plan cut. This is missing information, not an engine error.

## 7. Limits and controls

- **Private drawings:** processed locally only. They were converted in-process, scratch DXFs and dumps were deleted after each run, and only counts and tag ids were kept. No private image or private structured data was sent to an AI provider in this stage.
- **Spending:** for the AI runs, the daily quick allowance of one test account was raised temporarily, with the owner’s approval (`db/bm/9001_temp_test_override.sql`, 12 h expiry). It is reverted with `9002` before anything is published. Spend in this stage was about US$1.8, within the Building Model budget. Studio’s allowance was not touched.
- **Blind sets** (Digitalhub, Esplanades, Taltech, Tuwien, Schependomlaan): untouched, kept for final evaluation.
- **Private reference:** prepared from the drawings themselves, so it is diagnostic only.
