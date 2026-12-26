# 2020 DXF import — round 8: import the skipped items as custom parts

Ahmad wants the items we currently list under "Not imported" brought in as **custom parts**, using the Furniture Builder (`furniture` app: a custom design attached to the room, `related_name='custom_designs'`, shaped panels, cladding).

Items in the test file (DXF coordinates; apply the same Y-flip as cabinets):

| DXF id | Size (mm) | What it is | Import as |
|---|---|---|---|
| WTESP-17, -22, -26 | 1300 × 36 × 300, at 1760 / 2165 / 2640 on wall A | floating shelves (LED) | open shelf of **two 18 mm layers glued (36)** with a wide front band, front material, per Ahmad's open-box rule |
| WTESP-29 | 1580 × 1800 × 20, at 1470 on wall A | back cladding panel behind the shelves | wall cladding panel (تصفيح), front material, 18 mm |
| WTESP-40, -71, -82 | 220 thick: 1020 × 300, 3750 × 450, 1560 × 750 | bulkheads to the ceiling (3050 → 3270) | box made of panels: front face + bottom (+ ends where open), front material |
| WTESP-69 | 130 × 450 × 1580 at the corner on wall C | filler block in the wall-unit zone | filler box of panels |
| WTESP-87 + WT-153 peninsula wing | 700 × 870 × 25 end panel + worktop wing ~2100 × 700 | peninsula waterfall end + worktop | waterfall end panel in worktop material, joined to the worktop |

Rules:
- One custom design per import, named "2020 import – extras", attached to the room, with each part placed at its DXF position and height and shown in 3D with the planner's cabinets.
- Parts appear in the BOM / cut list with real sizes, material and banding (Ahmad's rules: part sizes are finished sizes, banding 1 mm, grain along the long side).
- In the preview, these move from "Not imported" to a new section **"Custom parts"**, each with a checkbox (default on) to include or skip it.
- Keep `test-dxf2020.mjs` passing, and add a check that the custom-part count and sizes match this table.
