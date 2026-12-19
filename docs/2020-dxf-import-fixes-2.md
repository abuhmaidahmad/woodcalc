# 2020 DXF import — fixes round 2 (first browser test, room 6)

The analyzer passes 28/28, but the import into the Kitchen Planner has problems. Screenshots: plan view and 3D after "Import into Kitchen Planner".

## 1. The whole kitchen is mirrored (most important)

`crm/dxf2020_importer.py` says "DXF world: Y into room" and maps DXF y straight to planner y. That's wrong: DXF is a top view with **Y pointing up** (north), while the planner canvas has **y pointing down**. Copying y unchanged mirrors the plan.

Seen in the plan: the sink/window wall (DXF y ≈ 7430, the top of the 2020 plan) is drawn at the **bottom**, and the corner unit BFC90 (DXF top-right) is at the **bottom-right**. Mirroring swaps the kitchen's handedness, so left/right hinges, corner direction and the whole layout are reversed in production.

Fix:
- Planner y = (maxY − dxfY) + offset, using the same maxY for walls, cabinets, elements and appliances.
- A cabinet's top-left corner after the flip = (px, maxY − (py + D)) for the unrotated bbox. Re-check each rotation: a unit facing −Y in DXF faces +y (down) on the canvas, and so on. Rotations change direction (90 ↔ 270).
- Add a test: after the flip, the sink wall (wall A) is at the top, the hob wall (C) on the right, the fridge/oven wall (B) at the bottom, and the corner unit at the top-right — the same as the 2020 plan.

## 2. Window and door are not on their walls

The window (2200 wide, sill 910) is drawn outside the room on the left, and the door (980) outside at the top-left. In the 3D view, the window stands alone as a big glass panel.

DXF: window `WIN-SQ-MUL-WH-136` spans x 6880→9080 in wall A (y 7405→7530). Door `DOOR-INT-P-42` spans y 2620→3600 in wall C (x 9654→9830).

Fix: place each opening **on its wall** the same way a user-placed window or door is stored. Use the wall's index and angle, and the position along the wall worked out from the DXF coordinates after the same flip as the cabinets (window x 6880→9080, so it sits over the sink area), with width, height and sill from the DXF (window 2200 × 1500, sill 910; door 980 × 2094). Apply the same Y flip as in #1. Check in 3D that the window cuts a hole in wall A and the door cuts a hole in wall C.

## 3. WTESP items are all imported as "Side Panel", many lying the wrong way

All 18 `WTESP` items became Side Panels. The floating shelves (1300 × 36) lie flat in front of the base units. The bulkhead `WTESP-71` (3750 long along wall C) sticks out of the room horizontally. The back cladding (1580 × 1800) became a side panel.

Fix, by shape (thickness = smallest dimension):
- Vertical, ≤ 25 mm thick, standing against a cabinet end → **side/end panel**, rotated to the cabinet run (its long face parallel to the cabinet side).
- 36 mm horizontal → **floating shelf**, if the planner has one. If not, skip it and list it.
- ≥ 100 mm thick (bulkheads 220, filler block 130) → **skip and list** for now.
- Large flat panel against the wall (1580 × 1800 × 20 behind the shelves) → **back cladding**. If there's no element for it, skip and list.

Anything skipped appears in the preview under **"Not imported"**, with code, size, wall and height, so the user knows to add it by hand. Never place something in the wrong orientation.

## 4. Red collision hatching on almost everything

Nearly every cabinet is hatched red in the plan. Partly that's #3 (panels lying across units), but check that the collision check is **height-aware** for imported units. Wall units (1470–2550) over base units (130–870), the 500 top boxes over the 1080 wall units, and the 3 stacked BF60 boxes (130 / 500 / 680) share a footprint but don't touch in height. They must not be flagged.

## 5. Materials must come from the company's materials, not typed text

The preview has free-text fields (carcass colour / material name / finish, front colour / material name / finish). Replace them with the **same material picker the planner already uses** (`MaterialLibrary`, company Material catalog). Default to the project's current carcass and front materials. On each imported cabinet, set `carcassMaterial`, `carcassMaterialCode`, `carcassMaterialName`, colour, `frontMaterial`, `frontMaterialCode`, `frontMaterialName`, colour and `frontMaterialThickness` — exactly as a cabinet added by hand gets them (see the defaults logic around line 981 of `KitchenPlannerModule.jsx`). Then the BOM, board sizes, pricing and 3D textures come from real materials.

## 6. Type mapping

- `BFC…` → the **L-shape corner base unit**, not "Base – Standard". Keep W = D = 900.
- Check that the appliances appear: sink in the 1200 unit on wall A, the dishwasher (between the 900 and 1200 units), and the fridge on wall B. In the screenshots only the hob + oven is visible.

## Done when

- The plan looks like the 2020 plan: not mirrored, the window in wall A, the door in wall C, no units outside the room.
- No red hatching on units that only share a footprint at different heights.
- Panels and shelves are either placed correctly or listed under "Not imported".
- Materials are picked from the catalog, and BOM and Proposal show real board names and prices.
- `test-dxf2020.mjs` still passes 28/28. Add a check for #1 (the orientation of walls and the corner after the flip).
