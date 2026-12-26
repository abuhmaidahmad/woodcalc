# 2020 DXF import — fixes round 4 (browser test after aee4703)

## 1. Base units float 130 mm above the floor with no legs and no skirting

Cause: `build_cabinet` in `crm/dxf2020_importer.py` sets `elevation = z0`. For base and tall units, z0 is 130 because 2020 draws the carcass on top of 130 mm legs. In WoodCalc, `elevation` means "lift above the normal floor position". So the importer lifts the units another 130 mm, and then `if category == 'wall' or elevation > 0: cab['skirtingSides'] = []` removes the skirting. The new legs rule (`elevation > legH → 0 legs`) also drops their legs.

Fix:
- Floor units (base, corner, tall, oven, drawers, dishwasher, fridge): `elevation = max(0, z0 − legHeight)`, where legHeight is the base units' common z0 (130 in this file). So normal base units get elevation 0, legs and skirting.
- Set the room's leg/plinth height from the DXF (130) if the planner has that setting, so the carcass sits where 2020 has it and the worktop stays at 870 + 40.
- Stacked BF60 boxes at 500 and 680 keep their elevation (500 − 130 = 370, 680 − 130 = 550) and get no legs or skirting.
- Wall units keep their absolute elevation as now.
- Keep the skirting on floor units, following the room's skirting setting (the "Skirting: Countertop" dropdown).

## 2. Side/end panels float away from the cabinets and lean the wrong way

The imported end panels (`WTESP` 20–25 mm, for example the 443 × 740 at the left of the shallow 1000 unit on wall B, the 610 × 2420 tall panel next to the oven tower, the 652 × 740 end panel of the hob run, and the 590 × 740 at the left end of the sink run) stand away from the cabinet sides, some turned at an angle.

Cause to check: the importer places the panel from the DXF centre, swaps W/D and forces rotation 0 for 90/270. That doesn't match how WoodCalc stores its own side panel (`acc_sidepanel`: thickness from the material, magnetic snapping to a cabinet side).

Fix:
- Add one side panel by hand against a cabinet in the planner, and compare its stored fields (width / depth / thickness, x / y, rotation). Write imported panels in exactly that form.
- Snap each imported end panel **flush to the cabinet side it touches** in the DXF (gap 0), facing the same way as that cabinet. Same depth as the DXF panel and same height/elevation (tall panels from the floor, wall-zone panels at 1470 / 2550). Use the panel's thickness from the front material, like a hand-placed panel.
- If no cabinet side is within 30 mm in the DXF, place it from the DXF position with the correct orientation and list a warning.

## 3. Check after the fix

Re-import into a new empty room and check:
- Base units stand on legs with skirting, with the carcass bottom at 130 and the worktop top at 910, like 2020.
- Stacked BF60 boxes sit on top of each other, with no gaps and no legs on the upper two.
- Every end panel touches its cabinet side, parallel to it, with no gap and no angle.
- `test-dxf2020.mjs` passes 28/28 plus the orientation and opening checks. Add a check that floor units import with elevation 0 and end panels are within 1 mm of their cabinet side.
