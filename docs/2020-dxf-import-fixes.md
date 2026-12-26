# 2020 DXF import — fixes after first acceptance run (18/28)

Ran `woodcalc_frontend/scripts/test-dxf2020.mjs` on `test-fixtures/Design_final.dxf` at commit f928470.
Below: each failing row, what the DXF actually contains (checked mesh by mesh), and the fix.

## Root cause 1 — facing is voted by the wrong meshes

Carcass sides (16 mm) and backs (13 mm) are also "thin" and out-vote the fronts. That flips near-square units and units that contain appliance parts.

Wrong today: #7 BO90 (W 666 / D 898), #10 BF60 180-box (W 609 / D 448), #12 TAS60-OV (W 672, rot 270), #26/#28 WM90 (W 609, rot 270), and the 450 glass wall units on wall C (#16, #18, #21, #23 come out W 469 / D 448, rot 0 — they should be W 450 / D 450, rot 90; the test let these pass, see Test fixes).

Fix:
- Vote facing only with **front-thickness meshes** (19 ± 1.5 mm), weighted by area.
- Use **wall proximity as the tie-breaker and sanity check**: the back of the carcass faces the nearest wall (within 400 mm — the WM30 over the fridge is set 310 mm forward). If front vote and wall proximity disagree, trust the wall and add a warning.
- Then W = carcass size across the front, D = carcass size front→back.

## Root cause 2 — junk meshes are treated as panels

- **Zero-thickness meshes**: WM90-150 and TAS60-OV-80 each contain a `0 × 590 × h` surface at x = 7220. It is counted as glass (WM90 glass = 1, should be 0) and votes for facing. → Ignore meshes whose smallest dimension is < 1 mm.
- **Appliance geometry inside cabinet blocks**: TAS60-OV-80 (and BO90-44) contain the oven drawn as many small/odd meshes on the same layer: 3 mm strips, 6 × 6 knobs, `568 × 539 × 568` cavity, `600 × 32 × 127` trims, some protruding in front of the door plane. → Only meshes with a known panel thickness (carcass 16, front 19, back/drawer-bottom 13, glass 3, each ± 1, all configurable) count as panels. Everything else = "appliance/other": excluded from the carcass bbox, facing, fronts, drawers, shelves and glass.
- **Glass** only when: thickness 3 ± 0.5, both other dimensions ≥ 200, parallel to a front, within 30 mm behind it, and inside that front's outline.

## Root cause 3 — front merging joins two drawer fronts

#11 BP90 reports 1 drawer (spec 2). Its fronts: `896 × 307` at z 132 + `896 × 51` strip at z 439, then `896 × 319` at z 492 + `896 × 51` strip at z 811. The gap between the two drawers is exactly 2 mm, so the "touching ≤ 2 mm" rule merges everything into one front.

Fix: only merge a **strip** (height ≤ 60) into the main panel it touches (gap ≤ 1 mm). Never merge two main panels (both > 60).
Expected: BP90 = 2 drawers, 896 × 358 and 896 × 370; base doors stay 679 + 51 = 730.

## Root cause 4 — drawer detection picks up appliance parts

#12 TAS60-OV reports drawers = 1, doors = 0. There is no drawer box in it; the "box bottom" is oven geometry.

Fix: a drawer needs a horizontal **13 ± 1 mm** panel (box bottom) inside the carcass within the front's z-range **and** at least one 16 mm vertical box side shorter than the carcass depth. (BP90 boxes: bottom `458 × 806 × 13`, sides `490 × 16 × 308`.)

Oven units (`TAS…-OV`, `BO…`, via the code map): a front with no drawer box and height < 200 is a **fixed front panel**, not a door. TAS60-OV then = 1 door (596 × 737) + 1 fixed panel (596 × 161).

## Root cause 5 — corner unit has fronts on two faces

#4 BFC90: doors = 1 (spec 2), wall = C (spec A).
DXF: door `289 × 19 × 679` (+ 51 strip) facing −Y at y 6821, and door `19 × 289 × 679` (+ 51 strip) facing −X at x 9059. Sides `16 × 590 × 740` and `590 × 16 × 740`; bottom/top `871 × 871`.

Fix: for corner codes (`BFC…`) or when fronts sit on two perpendicular faces, count fronts on both faces, set `corner: true`, keep W = D = 900, and record both walls (A and C). Report it on wall A at offset 3468 like the spec.

## Shelves — split adjustable vs fixed

#12 TAS60-OV reports 4 shelves; it has 2 adjustable (`562 × 540`) + 2 fixed oven shelves (`568 × 577`).
Rule: horizontal 16 mm panel between bottom and top with depth ≥ 95 % of the bottom depth = **fixed**; shallower = **adjustable**. Report `shelves` (adjustable) and `fixedShelves` separately. Spec total 48 = adjustable only.

## Test fixes (`test-dxf2020.mjs`)

- **Match rows by wall + offset + elevation** (nearest), not by sort order. Rows #22–#24 fail only because the test paired the wrong cabinets: the analyzer output for the top boxes on wall C is already correct (900/D450, 450 glass, 900/D283 with 2 glass, 450 glass, 900/D450).
- Compare W, H, D with ± 2 mm tolerance (today #16 and #18 pass with W = 469).
- Corner row accepts wall A or C.
- List `WTESP` items under "Panels" (expected 18), not "Unmatched cabinets".
- Compare `shelves` to adjustable only; show `fixedShelves` separately.

## Expected after fixes

28/28 rows, totals: 41 doors, 6 glass, 3 drawers, 48 adjustable shelves (+ 2 fixed in TAS60-OV), 18 panels, 4 appliances, 2 openings, 3 walls.
