# Round 6: L-shape corner cabinet (BFC90), arm depth, orientation and parts

Seen after importing into a new room. The corner now imports as `Corner – L-Shape 900` (900 × 740 × 900), but:

## 1. Arm (leg) depth must match the neighbouring base units

`lShape.js` uses `legDepth` with the default `L_LEG_DEPTH = 560`. The imported corner has no `legDepth`, so its arms are 560 deep while the base units on both sides are 590 deep (2020 side panels: 590 × 740). The corner doors therefore sit 30 mm behind the doors of the cabinets left and right of it.

Fix (importer): set `legDepth` on an imported L-shape to the carcass depth of the base units next to it on both walls (590 here, the same value the BFC90 side panels have in the DXF). If the two neighbours differ, use the DXF side-panel depth of the corner itself. The doors on both arms must then be **flush** with the doors of the cabinets on the left and right.

## 2. Orientation: the notch must face the room

The corner sits in the top-right corner of the plan (sink wall A on top, hob wall C on the right). The L's notch has to open toward the room (bottom-left in the plan), with one arm along wall A and one along wall C, backs against both walls. Set `rotation` and `blindSide` (left/right) so that's true. It currently comes in the wrong way round.
Add a check: after import, both arms' front faces line up with the front faces of the base units next to them (± 1 mm).

## 3. Cut list parts of the L-shape (formula engine)

The BOM for `BFC90 L-Shape 900` shows:
- **Side panel × 2: 740 × 900.** Wrong. The two sides of an L-shape corner are the end panels of the two arms, so each is **740 × legDepth** (740 × 590), the same as the sides of the regular base units.
- **Back panel × 1: 880 × 738.** An L-shape against two walls needs **two backs**, one per wall, and the second one overlaps or butts the first. 2020 has 884 × 740 and 871 × 740.
- **Front rail + back rail × 1 each, 864 long.** An L-shape needs rails on both arms.
- **Shelf × 1** (863 × 857, full square). 2020 has 2. Keep the full square with the "cut-out needed" note (Ahmad's rule), and use the DXF's shelf count.
- **Doors 337 × 737** come from `W − leg − 3` with leg 560. **Ahmad's rule for L-corner doors: width = W − legDepth − front thickness − 3**, so with W 900, leg 590 and 18 mm fronts that's **289**, the same as 2020. Both doors are 289. Apply this in the formula engine for every L-shape (not only imported ones). Door height is unchanged.

Bottom / top / shelf stay listed as full rectangles with the cut-out note, which is already Ahmad's rule.

## 4. Still red in the plan

- The **BP90 drawers** unit on the hob wall is red: the end panels at the end of the hob run (`WTESP-47` 652 × 740 × 20, and the wall-zone `WTESP-70` 450 × 1580 × 20) are drawn overlapping it. After snapping they must sit **outside** the cabinet's side, not inside it.
- The **fridge** is still red against the side panel next to it (`WTESP-79`). There's a 10 mm gap in the DXF.

## Done when

- Corner arms are 590 deep, the notch faces the room, and the corner doors are flush with the neighbours on both sides.
- The L-shape cut list has sides 740 × 590 (× 2), two backs and rails on both arms.
- No red hatching on BP90 or the fridge.
- `test-dxf2020.mjs` passes 28/28 + all checks.

## 5. Merge the stacked BF60 boxes into one cabinet (default on)

On the hob wall, the 450 spot has three BF60 boxes stacked (370 at 130, 180 at 500, 190 at 680 → 740 in total), each with one front (446 × 360, 446 × 170, 446 × 180). That's how the 2020 designer drew a three-front unit. In the workshop it's **one 450 × 740 base cabinet with 3 fronts**.
- In the preview, merge stacked boxes on the same footprint into one unit, **on by default**, with a checkbox to keep them separate. The merged unit gets 3 fronts in the DXF order and sizes (bottom 360, middle 170, top 180), legs and skirting like any base unit, and no extra tops/bottoms between the boxes.
- Type: **drawer unit with 3 drawers**, if Ahmad confirms they're drawers (typical drawer bank: 2 small + 1 deep). Otherwise one door + 2 fixed fronts. Make it a choice in the preview, with "3 drawers" as the default for this pattern.
- After merging, the spec's cabinet count becomes 26 (the test should accept 28 unmerged / 26 merged).
