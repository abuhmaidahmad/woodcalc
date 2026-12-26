# 2020 DXF import — round 7: Ahmad's answers + menu placement

Do this after rounds 6 and 5.

## 1. Move "Import 2020" into the ⋯ menu

Remove the "⬆ Import 2020" button from the planner's top toolbar. Put **"Import 2020"** as an item in the **⋯ (more actions) menu**, next to History, Share 3D view and Unlock, in `KitchenPlannerModule.jsx`.
- Show it under the same conditions as today: room open, not locked, not read-only.
- The ⋯ button is currently only shown when History, Share or Unlock is available (`canSeeHistory || onShare … || locked …`). Add "can import" to that condition, so the menu also appears for a user who can only import.
- Add the label to the EN and AR translations.

## 2. Stacked boxes = 3 drawers (confirmed)

Ahmad confirmed that the three stacked BF60 fronts are **drawers: two small on top and one deep at the bottom**. Merging (round 6, item 5) defaults to a **3-drawer base unit 450 × 740** with drawer fronts in the DXF heights (180, 170, 360 from top to bottom). It uses WoodCalc's drawer system and drawer rules for boxes and runners.

## 3. Door style: Gola (confirmed)

The 51 mm black metal strip that 2020 draws on top of each door is a **Gola profile**. Imported units get **door style Gola** (not Push), so WoodCalc's Gola rules apply: door height `H − 25 − 3`, L-profile and C-channel metres per `computeGolaDrawerLayout`, no handles. Add a "Door style" choice in the preview (Gola / Handle / Push), defaulting to **Gola** for 2020 imports, and apply it to every imported cabinet. Wall units follow WoodCalc's existing Gola rule for wall units.

## 4. Glass doors: frame type unknown

Ahmad doesn't know yet whether the 6 glass wall doors are aluminium-framed or wood-framed. Import them as WoodCalc's existing glass-door option, and show a warning in the preview and on those cabinets: "Glass door frame type to confirm (aluminium / wood frame)". Don't guess a frame in the cut list.

## 5. Construction always comes from the importing company

The other company's real construction standard isn't known yet. Never use 2020's panel thicknesses (16 mm body / 13 mm back). Every imported cabinet uses the **importing company's own WoodCalc construction settings** (height standard, back, rails, banding), like a cabinet added by hand. Their settings can be filled in later without changing the importer.

## Done when

- "Import 2020" appears only in the ⋯ menu (EN + AR), with the same permissions as before.
- The stacked fronts import as one 3-drawer unit, and all imported units are Gola with correct door heights and Gola profile metres in the BOM.
- Glass doors are flagged "frame type to confirm".
- `test-dxf2020.mjs` passes, accepting 26 cabinets after merging.
