# 2020 DXF import — fixes round 3 (browser test, room 7)

Round 2 worked: the plan is no longer mirrored, the material picker is in, and bulkheads and floating shelves are skipped. These are the remaining problems from the test in room 7.

## 1. Window and door land at the top-left, outside the room

Cause: unit mismatch. The planner stores an element's `x` / `y` in **mm-with-offset**, not canvas pixels. See `RoomCanvas.jsx`: when an element snaps to a wall it saves `x: mid.x / scale, y: mid.y / scale`. `layout_import.py` `add_element` does the same through `to_planner()`. `dxf2020_importer.build_element` writes **canvas px** (`world_to_canvas_px` × SCALE 0.16), so the planner scales them down again and both openings shrink toward the top-left corner.

Fix: after projecting onto the wall line in px, divide by SCALE (or project in planner-mm space), and place the point on the wall's midline like a hand-placed opening.
Expected: the window (2200 × 1500, sill 910) sits in the sink wall (A) over the sink area (DXF x 6880 → 9080). The door (980 × 2094) sits in the hob wall (C) at its bottom end next to wall B (DXF y 2620 → 3600). Both cut holes in the walls in 3D.
Add a check to `test-dxf2020.mjs` or a Python test: the element's x/y are within the room bounds and on their wall.

## 2. Corner unit maps to Blind corner — it should be the L-shape

`BFC…` now maps to `corner | Blind`. WoodCalc has a separate **L-Shape base cabinet** (shipped Dec 12, real L in the plan, full-rectangle parts with a cut-out note in the cut list). BFC90 is 900 × 900 with doors on both faces, which makes it the L-shape. Change the default mapping to the L-shape corner.

## 3. Legs: BOM shows 112, should be 40

112 = 4 × 28, so every imported box gets 4 legs, including the 16 wall units and the two stacked BF60 boxes that sit at 500 and 680.
`formulaEngine.js`: `hardware.legs = floating ? 0 : 4` doesn't look at the cabinet type. Fix: wall units = 0 legs, and any unit whose elevation is above the floor/leg height (a stacked box) = 0. This is an existing bug in the formula engine, but it shows clearly with imported kitchens.
Expected for this kitchen: 10 floor units × 4 = **40 legs**. The 10 are 3 × BF90 on wall A, the BFC90 corner, BF90 1000 on wall B, BF90 580, BO90, the bottom BF60 box and BP90 on wall C, and the TAS60-OV tall unit.

## 4. Fridge shows red collision

The fridge (`S25DRSS33`) is hatched red against the side panel `WTESP-79` (750 × 2420 × 20). In the DXF the fridge is x 7230 → 8130 (900 wide, 703 deep) and the panel is x 8140 → 8160, a 10 mm gap. Check the fridge's imported size and position. W and D may be swapped, or its origin offset. It must not overlap the panel.

## 5. Peninsula end panel stands alone in the room

`WTESP-87` (700 × 870 × 25 at DXF y 5330) is the waterfall end of the peninsula worktop. The worktop isn't imported, so the panel stands by itself in the middle of the room in 3D. Move it to **"Not imported"** with the note "peninsula waterfall end, add with the worktop".

## 6. Carcass material isn't a catalog material

In the BOM, the front banding shows the real material (`cambrian oak atlas`, SKU 03R), but the carcass banding shows `#F5F0E8`, which is a colour and not a material. Make sure the preview's carcass picker sets `carcassMaterialCode` / `carcassMaterialName` from the catalog the same way the front does. When nothing is picked, default to the project's carcass material, not a hex colour.

## 7. (Optional) Door style for imported units

All imported units come in as **Push** with 0 handles. Add a "Door style" choice in the preview (Push / Handle / Gola), defaulting to the project default, and apply it to all imported cabinets. 2020 draws a 51 mm metal strip on top of each door (a profile handle), so the user should be able to choose.

## Done when

- The window is in wall A and the door in wall C, both cutting the walls in 3D.
- The corner is the L-shape, and the BOM shows 40 legs (wall units and stacked boxes have none).
- No red on the fridge.
- The peninsula end panel is under "Not imported".
- The BOM shows real material names for both carcass and front.
- `test-dxf2020.mjs` still passes 28/28 + the orientation checks.

## 8. Dishwasher stands 130 mm higher than the cabinets (added after the first message)

`build_appliance_cabinet` sets the dishwasher height to the DXF block height (870 = floor to worktop underside). In WoodCalc, a "Freestanding Dishwasher" is drawn like a base unit, on legs/plinth with the worktop on top, and its `height` is the carcass height. So it ends up 870 + 130 legs, plus its own worktop piece above the run.
Fix: imported dishwashers (and any floor appliance under the worktop) get `height` = the neighbouring base units' carcass height (740 here) and `elevation` 0, so their top lines up with the run. Keep the 640 gap width from the DXF (or 600 + fillers). Use the rotation of the wall it stands against, not a fixed 0. The fridge on wall B faces the other way.
