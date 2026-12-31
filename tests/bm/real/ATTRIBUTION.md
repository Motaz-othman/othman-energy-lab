Benchmark drawings (Phase A baseline)

"BFP-TP-01 The Teaching House", "BFP-TP-02 The Trades Bay", "BFP-TP-03 The Corner Café", "BFP-TP-04 The Tiny House"
by Big Floor Plans, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
Source: https://www.bigfloorplans.com/sample-plans. The DXF files were extracted unchanged from the PDF attachments.

These are architect-drawn instructional plans (AIA layer names, walls as outlines, door swings, glazing lines, room
names and size tags), not drawings of built projects. They are used here as representative drawings without room
boundaries until authorised project drawings are available.

The PDF files BFP-TP-01.pdf … BFP-TP-04.pdf are the complete, unchanged plan sets of the same four plans (teacher guide,
plan sheets at several sizes, elevations and annotated copies), by Big Floor Plans, CC BY 4.0, downloaded from
https://www.bigfloorplans.com/sample-plans. They test vector PDF reading of multi-sheet, multi-view drawings.

BFP-TP-03-gap.dxf is an adapted copy of BFP-TP-03-clean.dxf ("BFP-TP-03 The Corner Café", Big Floor Plans, CC BY 4.0),
changed for testing: the partition between WALK-IN COOLER and FREEZER (LWPOLYLINE 124) was shortened from 52" to 6"
so that the room reader merges the two rooms. It is a development case with a known answer for the AI geometry
investigation (the correct correction restores the partition line); it is not a drawing of the original plan.

BFP-TP-01-opaque-ai.json holds AI readings (layer conventions and a sheet reading) of an adapted copy of
BFP-TP-01-clean.dxf ("BFP-TP-01 The Teaching House", Big Floor Plans, CC BY 4.0), changed for testing: its eight layers
were renamed L01…L08 (the mapping is in the file) so that layer names carry no meaning. The adapted DXF is generated at
test time from BFP-TP-01-clean.dxf; the readings were captured once from the AI provider for the openly licensed copy.
