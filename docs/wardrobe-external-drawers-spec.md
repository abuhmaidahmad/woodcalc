# External drawers on wall closets and wardrobes

## Goal

Let a wall closet unit (walk-in closet mode) and a wardrobe (Wardrobe mode) use external, full-overlay drawers with visible drawer fronts, so a cabinet can be built as: drawers at the bottom, open shelves in the middle, a hinged door cabinet at the top.

Real job: room 33, "master bedroom", unit U1 (530 × 450 × 2400). Zones top to bottom: Shelves h 700 with 1 shelf; Shelves fill rest with 3 shelves; Drawers × 3. Fronts: Custom, row 1 Door (single, hinge chosen), row 2 Open, row 3 Open over the external drawers.

## What exists today

- `wardrobeEngine.js` already builds external drawers when `design.drawerStyle === 'external'` (branch at `z.type === 'drawers' && externalDrawers`): full-width fronts that overlay half the fixed shelf next to them, runners on the side walls, no spacers, correct parts and hardware.
- Only the island editor in `ClosetEditor.jsx` shows the Drawer style toggle (`DRAWER_STYLES`, labels `wardrobe.closet.drawerStyle` / `wardrobe.closet.drawerStyles.*`). Wall units and `pages/WardrobeBuilder.jsx` have no toggle, so their drawers are always internal behind spacers.
- `FrontsEditor.jsx` custom rows support Door, Fixed and Open. `rowsFromZones` cuts rows at the middle of each fixed shelf, which matches how external drawer fronts overlay the shelf.

## Changes

1. **Toggle on wall units and wardrobes.** Show the same Drawer style toggle (Internal, behind spacers / External, full overlay) in the wall-unit block of `ClosetEditor.jsx` (next to the Drawer system picker) and in `pages/WardrobeBuilder.jsx`. For these two, a missing `drawerStyle` means `internal`, so saved designs don't change. The island keeps its current default (external).
2. **Sliding doors.** When `doorType` is `sliding`, disable the External option and treat the design as internal. If a saved design has external + sliding, the engine uses internal and adds a warning.
3. **Doors must not cover external drawers.**
   - Hinged, Auto door layout, and a section has an external drawer zone: error `externalDrawersBehindDoor` ("{{section}}: external drawers need Door layout set to Custom with an Open row in front of them.").
   - Hinged, Custom layout: if a Door or Fixed item in any row overlaps the height range of an external drawer zone (zone bottom − T/2 to zone top + T/2, with doorGap tolerance), error `frontCoversDrawers` ("{{section}}: a front in row {{row}} covers the external drawers. Set that row to Open.").
   - Doors None: no check needed.
4. **Match zones.** When the design is external, `matchZones` in `FrontsEditor.jsx` sets every row that lines up with a drawer zone to a single `open` item instead of a door.
5. **Elevation and 3D.** Make sure external drawer fronts draw in `WardrobeElevation.jsx` and `Wardrobe3D.jsx`/`Closet3D.jsx` for wall units and wardrobes, the same way they do on the island, and that they stay visible when doors are hidden or opened.
6. **i18n.** Add the two warning texts under `wardrobe.warn` in both `en.json` and `ar.json`. Arabic: 
   - `externalDrawersBehindDoor`: "{{section}}: الجوارير الخارجية تحتاج توزيع الأبواب «مخصص» مع صف مفتوح أمامها."
   - `frontCoversDrawers`: "{{section}}: واجهة في الصف {{row}} تغطي الجوارير الخارجية. اجعل هذا الصف مفتوحاً."

## Tests (write the regression test first)

- Saved wall-unit and wardrobe designs with no `drawerStyle` give exactly the same parts, hardware, geometry and warnings as today.
- The U1 job above: no errors; cut list has 3 drawer fronts at full section width minus doorGap, no Drawer spacer parts, 1 door, hinges for 1 door, 3 runner pairs, 3 drawer handles.
- External + hinged + Auto layout → `externalDrawersBehindDoor` error.
- External + Custom with a Door row over the drawers → `frontCoversDrawers` error.
- Match zones on an external design → the drawer row is Open.
- External + sliding → treated as internal, warning shown.

## Working rules

- New branch `claude/wardrobe-external-drawers` from `main`.
- No code comments.
- Run `npm test` and `npm run build` in `woodcalc_frontend` before each commit. Small commits.
- No backend change should be needed (`planner_data` is JSON); confirm that in the PR.
- Open a PR at the end with a short summary and screenshots of U1's front view and 3D.
