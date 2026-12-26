# 2020 Design DXF Import — Spec (Phase 1)

## Goal

A WoodCalc customer (manufacturer) uploads **one DXF file exported from 2020 Design**. WoodCalc reads it **in the browser**, rebuilds the kitchen in the Kitchen Planner (walls, openings, cabinets, appliances), and the customer continues in WoodCalc: materials → pricing → costing → BOM / cut list → manufacturing.

The 2020 file is only used for **layout and cabinet intent** (type, size, position, doors, drawers, glass, shelves). All parts, cut list and costing come from WoodCalc's own formula engine and the company's construction standard — never from the 2020 panel sizes.

## Hard rules

- The DXF is **never uploaded** to Django/Railway. It is parsed client-side in a Web Worker. Only a small JSON summary (target < 500 KB) is sent to the backend.
- Must handle a **275 MB** DXF (real test file `Design_final.dxf`) without freezing the UI or crashing the tab: streaming read, no full-file string in memory.
- Do not commit the test DXF to git (add `*.dxf` under a test-fixtures path to `.gitignore`). Test locally only.
- Do not touch Railway/production. Test backend changes locally.
- Tenant-scoped like the rest of the app (`TenantScopedMixin`, `HasActiveCompany`).

## User flow

1. Room → Kitchen Planner → **Import from 2020 (DXF)** button.
2. File picker (`.dxf`). Parsing starts in a Web Worker with a progress bar (bytes read / file size) and a Cancel button.
3. **Preview screen**:
   - Summary: cabinets found, walls, openings, appliances, skipped items (decor), warnings.
   - Table grouped by wall: 2020 code → mapped WoodCalc type (editable dropdown), W × H × D, elevation, doors / drawers / glass doors / shelves, warnings.
   - Unmapped codes highlighted; user picks a WoodCalc type; mapping is saved for the company.
   - Material step: choose carcass and front material (the DXF has no materials — see below). Defaults = Project Setup values.
4. **Import** → planner is populated, saved through the normal planner save, and an `ImportJob` record is stored.
5. User continues normally (edit, price, BOM, production).

## What the 2020 DXF contains (verified on the test file)

- ASCII DXF, `$ACADVER = AC1015` (R2000), units mm, Z up. `$INSUNITS` may be missing → assume mm, sanity-check that base cabinets come out ~700–900 high.
- `ENTITIES` holds only `INSERT`s (155 in the test file), each at (0,0,0), scale 1, rotation 0 — block geometry is already in world coordinates. Still apply the full INSERT transform (10/20/30, 41/42/43, 50) in case other exports differ.
- Each item is a **block** named `<CODE>-<n>`: `BF90-7`, `BFC90-9`, `BP90-46`, `BO90-44`, `BF60-45`, `TAS60-OV-80`, `WE60-140`, `WM30-149`, `WTESP-17`, `WT-153`, `PLS-154`, `WALL-2`, `WIN-SQ-MUL-WH-136`, `DOOR-INT-P-42`, `SINK-1TUB-HYDE79-14`, `24--DISHW-DR-4`, `S25DRSS33-78`, `WIZ-KOOKPLAAT-51`, … Code = name with the trailing `-<n>` removed. (The 2020 CSV writes the same codes with a space: `BF 90`.)
- Inside blocks, geometry is `POLYLINE` polyface meshes + `VERTEX` records:
  - `VERTEX` flag (70) with bit 64 set (`192`) = mesh vertex → use.
  - flag `128` = face record → ignore.
  - flag `32` = 3D polyline vertex = **2D plan outline at z = 0** (footprints of worktops, plinths, walls) → use for outlines.
- **Every panel is its own mesh**, so one mesh ≈ one board. Layer is on each POLYLINE/VERTEX (group 8). All colour 253 → **no material info**.
- Layers seen:

| Layer | Use |
|---|---|
| `3D-BASE CABINETS` | base cabinets, also `WTESP` panels and the hob block |
| `3D-WALL CABINETS` | wall cabinets |
| `3D-TALL CABINETS` | tall units |
| `3D-COUNTERTOPS` | worktops (`WT-*`) |
| `3D-TOE KICKS` | plinth (`PLS-*`) |
| `3D-WALL - CONSTRUCTION LINES` | room walls (`WALL-*`) |
| `3D-OPENINGS - OBSTACLES` | windows, doors |
| `3D-SINKS`, `3D-DISHWASHERS`, `3D-REFRIGERATORS` | appliances |
| `3D-OTHER`, `3D-FLOOR DECORATIONS`, `3D-LIGHTINGS`, `3D-FLOOR MOUNTED ITEMS`, `3D-TILES` | decor → skip (≈ 216 MB of the 275 MB) |

- Panel thickness in this catalog: **front 19**, carcass 16, back 13, drawer-box bottom 13, glass 3. Doors are drawn as **two meshes**: main panel + a 51 mm strip (handle/profile) on top, e.g. `447×679` at z 132 + `447×51` at z 811 → one door 447 × 730.

## Parser (Web Worker)

- `file.stream().pipeThrough(new TextDecoderStream())`, split into lines, read DXF as (group code, value) pairs with a small state machine: current section, current block name, current entity type, current entity's group values.
- For each mesh keep only: block name, layer, vertex count and **bounding box** (min/max x,y,z). Do not keep vertices (except flag-32 outline points for `WT-*`, `PLS-*`, `WALL-*`, openings).
- Skip decor layers as early as possible (still must scan their bytes).
- Post progress every ~1 MB. Support cancel.
- Reject binary DXF (`AutoCAD Binary DXF` header) and DWG with a clear message: "Export as ASCII DXF from 2020".
- Target: 275 MB in under ~20 s on a mid laptop, worker memory < 300 MB. Must work in Safari on iPad (File.stream is supported).

## Turning meshes into a cabinet

Per cabinet block (cabinet layers, code not `WTESP`/`WT`/`PLS`/appliance):

1. **Front panels** = meshes whose thinnest dimension ≈ front thickness (19, configurable) and lie in one outer face plane of the block.
2. **Facing / rotation** = the side of the block's bbox where the fronts are. Facing −Y, +Y, −X or +X → planner rotation 0/180/90/270 (match the planner's convention). If no fronts (open unit), use the side away from the nearest wall.
3. **Carcass box** = bbox of all non-front meshes → W (across the front), H, D (front→back), elevation z0. Base z0 = leg height (130 in test file).
4. **Merge front pieces**: stack front meshes that share the same horizontal span (±2 mm) and touch vertically (gap ≤ 2 mm) into one front (handles the 679 + 51 pattern).
5. **Glass**: a mesh ≤ 4 mm thick behind a front → that front is a **glass door** (frame + glass).
6. **Drawer vs door**: a front is a **drawer** when a drawer box sits behind it — a horizontal 13 mm panel (box bottom) inside the carcass within the front's z-range, plus two box sides. Otherwise door. Two doors side by side = pair.
7. **Shelves** = horizontal carcass-thickness meshes between bottom and top that are not full depth or not at the bottom/top.
8. **Back present** = thin vertical mesh at the rear plane. (Info only; WoodCalc's own rules decide the back.)

Output per cabinet: code, mapped type, W, H, D, x, y, z0, rotation, wall, doors (count + widths), drawers (count + heights), glass doors, shelves, back present, front sizes from 2020 (for the report only), warnings.

## Other items

- **`WTESP-*` (panels)** by thickness: ≤ 25 vertical → side panel / end panel (`acc_sidepanel`) or filler; 36 horizontal → floating/open shelf; ≥ 100 → bulkhead / filler block. Import what WoodCalc supports; list the rest under "Not imported" in the report with size and position.
- **Worktops `WT-*`**: read the flag-32 outline (polygon, including seam lines and sink/hob cut-outs). Phase 1: take thickness (40) and front overhang into the room's worktop settings and let WoodCalc regenerate worktops on the imported cabinets. Flag peninsula / waterfall end panels in the report.
- **Plinth `PLS-*`**: height (150) → skirting height setting.
- **Walls `WALL-*`**: build wall segments (centre line + thickness) from the flag-32 outline; use the room-drawing tools' data model. If the outline can't be turned into clean segments, import cabinets by coordinates and warn "Draw the walls".
- **Openings**: `WIN-*` → window, `DOOR-*` → door, placed on the nearest wall with width, height and sill height.
- **Appliances**: sink (`SINK-*` / `3D-SINKS`), dishwasher (`*DISHW*`), fridge (`3D-REFRIGERATORS`), hob (`*KOOKPLAAT*` or mapping), oven (inside `TAS…-OV`, `BO…`) → existing WoodCalc sink / appliance subtypes, excluded from BOM as today.
- **Decor**: skipped, counted in the report.

## Code mapping (per company)

- New tenant-scoped model `ImportCodeMap` (or a section of `CompanySettings`): `source = "2020"`, `code`, `woodcalc_type`, optional defaults (fixed shelves, door style).
- Seed defaults (editable):

| 2020 code | WoodCalc type |
|---|---|
| `BF…` | base, doors |
| `BFC…` | base corner L-shape |
| `BO…` | base oven + hob (no back by company rule) |
| `BP…` | base drawers |
| `TAS…-OV` | tall oven housing |
| `WE…` | wall, doors |
| `WM…` | wall (above fridge / oven tower) |
| `WTESP` | panel / shelf / bulkhead (by thickness) |
| `WT` | worktop |
| `PLS` | plinth |

- Unknown codes → "Unmapped" in the preview; user choice is saved.
- Door/drawer/glass/shelf counts come from geometry, so the mapping only sets the cabinet family.

## Special cases

- **Stacked boxes**: several cabinets on the same footprint at different z (test file: `BF60-45/48/49` = 370 + 180 + 190 = 740). Preview offers "Merge into one unit with 3 fronts" (default on) or keep separate.
- **Two-tier wall units** (1080 + 500 top box to ceiling): keep as two wall cabinets at their own heights; must respect per-company height standards.
- **Units set forward** (e.g. wall unit over fridge, back 310 mm off the wall): keep exact position.
- **Shallow units** (depth 443): keep depth.

## Backend

- `POST /api/crm/rooms/<id>/import-2020/` with the JSON summary → validates, creates planner data via the existing planner save path (reuse the neutral-layout `import_layout` importer if it is on main; otherwise add it), returns the room.
- `ImportJob` model (tenant FK): room, source `2020-dxf`, file name, file size, SHA-256 (computed in the browser), parser version, counts, warnings, mapping used, created_by, created_at. No file stored in Phase 1.

## Materials and construction

- The DXF has no material names. After import, carcass/front materials = what the user picked in the preview (defaults from Project Setup).
- WoodCalc's formula engine and the company's construction standard generate all parts, banding, fronts, BOM and cut list. The 2020 front sizes are shown in the report only, with a note where they differ from WoodCalc's.

## Acceptance test (test file `Design_final.dxf`, 275 MB)

Parses in the browser without freezing; Railway receives only the JSON. Preview shows **28 cabinet boxes** (or 26 after merging the BF60 stack), 3 walls, 1 window (2200 wide, sill 910), 1 door (980), sink, dishwasher, hob, fridge, oven; decor skipped.

Expected cabinets (W × H × D carcass, wall: A = sink/window wall, B = fridge/oven wall, C = hob wall; offset from run start):

| # | Code | Type | W | H | D | Wall | Offset | Elev. | Doors | Glass | Drawers | Shelves |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | BF90 | base 2 doors | 700 | 740 | 590 | A | 28 | 130 | 2 | 0 | 0 | 2 |
| 2 | BF90 | base 2 doors | 900 | 740 | 590 | A | 728 | 130 | 2 | 0 | 0 | 2 |
| 3 | BF90 | base 2 doors (sink) | 1200 | 740 | 590 | A | 2268 | 130 | 2 | 0 | 0 | 2 |
| 4 | BFC90 | base corner L | 900×900 | 740 | 590 | A/C | 3468 | 130 | 2 | 0 | 0 | 2 |
| 5 | BF90 | base 2 doors (shallow) | 1000 | 740 | 443 | B | 20 | 130 | 2 | 0 | 0 | 2 |
| 6 | BF90 | base 1 door | 580 | 740 | 590 | C | 900 | 130 | 1 | 0 | 0 | 2 |
| 7 | BO90 | oven + hob | 900 | 740 | 590 | C | 1480 | 130 | 0 | 0 | 1 | 0 |
| 8–10 | BF60 ×3 | stacked boxes | 450 | 370/180/190 | 590 | C | 2380 | 130/500/680 | 1 each | 0 | 0 | 1/0/0 |
| 11 | BP90 | base drawers | 900 | 740 | 590 | C | 2830 | 130 | 0 | 0 | 2 | 0 |
| 12 | TAS60-OV | tall oven | 600 | 1500 | 590 | B | 1040 | 130 | 1 | 0 | 0 | 2 + 2 fixed |
| 13–14 | WE60 | wall 2 doors | 1000 | 1080 / 500 | 300 | B | 20 | 1470 / 2550 | 2 | 0 | 0 | 3 |
| 15–19 | WE60 | wall (900 / 450 / 900 / 450 / 900) | — | 1080 | 450 | C | 130 → 2830 | 1470 | 2/1/2/1/2 | 0/1/0/1/0 | 0 | 3 |
| 20–24 | WE60 | wall top boxes (900 / 450 / 900 / 450 / 900) | — | 500 | 450 (#22: 280) | C | 130 → 2830 | 2550 | 2/1/2/1/2 | 0/1/2/1/0 | 0 | 3/0/0/0/3 |
| 25, 27 | WM30 | wall over fridge | 920 | 720 / 500 | 300 | B | 1640 | 1830 / 2550 | 2 | 0 | 0 | 2 / 1 |
| 26, 28 | WM90 | wall over oven tower | 600 | 920 / 500 | 590 | B | 1040 | 1630 / 2550 | 1 | 0 | 0 | 2 / 1 |

Totals: 41 doors (6 glass), 3 drawers, 48 adjustable shelves. Worktop 40 mm U-shape (~10 m incl. 1020 on wall B), plinth 150.

Front check: base door 730 high (679 + 51 merged); BP90 drawer fronts 896 × 358 and 896 × 370.

## Out of scope (Phase 1)

- The 2020 XML export (password-protected ZIP in the sample).
- Reading materials, handles, hinge sides from 2020.
- Storing the original DXF (Phase 2: browser gzips it, ~275 → 18 MB, direct upload to object storage).
- Curved / angled cabinets, non-90° walls.
