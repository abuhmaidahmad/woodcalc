# 2020 DXF import — round 5: per-cabinet materials in the preview

## 1. Main materials at the top, overrides per cabinet in the list

What Ahmad wants: pick the **main front material** and the **main carcass material** at the top of the preview, as now. Then change the front and/or carcass material for one or more specific cabinets in the "Cabinets by wall" list before importing.

Build:
- Add two columns to the cabinet list: **Front** and **Carcass**. Each shows a small swatch + the material name/code.
- By default every row shows **"Main"** (it inherits the top selection, shown lighter or in italics). If the top selection changes, every row still on "Main" follows it.
- Clicking a row's Front or Carcass cell opens the **same material picker** used at the top (My Library, search, All / Solid / Wood), as a popover or small modal. Picking a material sets an override for that row, shown in normal weight with a small "reset to main" ×.
- **Bulk change:** add a checkbox on each row plus "select all on this wall". With rows selected, show "Set front…" / "Set carcass…" buttons that apply one material to all selected rows.
- Rows that aren't cabinets (panels, appliances): side/end panels get a Front column only (panels use the front material). Appliances get neither.
- On import, each cabinet gets its own `frontMaterial*` / `carcassMaterial*` fields (code, name, colour, finish, thickness) from its override or from the main selection, exactly as a hand-placed cabinet stores them. BOM, cut list and proposal then group boards by the real material per cabinet.
- Check the BOM after import: if two rows use different fronts, both boards appear with their own m² and edge banding.

## 2. The carcass picker says "No carcass materials in your catalog yet"

Locally, the carcass picker is empty because no catalog material is marked as a carcass material, so the import falls back to the hex colour `#F5F0E8`.
- If nothing is marked as carcass, the carcass picker should still let you choose from **all 18 mm boards** in the catalog (with a note), instead of showing nothing.
- If no carcass is picked at all, use the project's carcass material. Never write a hex colour as the material.
- Ahmad will also add his real carcass board (white 18 mm) at `/catalog` locally.

## 3. Preview still lists skipped items as "Accessory – Side Panel"

The floating shelves (1300 × 36 × 300), the back cladding (1580 × 1800 × 20) and the peninsula end panel (700 × 870 × 25) still appear in the list as "Accessory – Side Panel", although they are skipped on import. Show them in a separate **"Not imported"** section at the bottom of the preview (code, size, wall, height, reason) instead of in the cabinet list with a misleading type. Only real end/side panels stay in the list.

## Done when

- Top = main front + main carcass. Any row can override front and/or carcass, one at a time or in bulk, and "reset to main" works.
- After import, each cabinet keeps its own materials, and the BOM / cut list show each board separately.
- The carcass picker is never empty when the catalog has 18 mm boards, and no hex colour is used as a material.
- Skipped items appear only under "Not imported".
- `test-dxf2020.mjs` still passes 28/28 + all checks.
