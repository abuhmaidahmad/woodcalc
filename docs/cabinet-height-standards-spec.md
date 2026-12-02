# Company Cabinet Height Standards — Spec

## Goal

A customer company, Demadera, builds to its own height standard:

| | Demadera | WoodCalc today (H720) | WoodCalc today (H800) |
|---|---|---|---|
| Base carcass height | 740 | 720 | 800 |
| Skirting / leg height | 130 | 150 | 80 |
| Tall carcass height | 2420 | 2220 | 2220 |
| Wall carcass height | 1080 standard, plus shorter and taller units | 180-step list (180–1080) | 200-step list (200–1200) |

The planner is built on a hard choice between two presets (baseHeight === 720 ? … : …). Anything else falls into the H800 branch (80 mm legs, 200-step walls), while the formula engine snaps to the nearest preset — so a 740 base today gets 80 mm legs in 3D but 150 mm in the cut list.

Make cabinet heights a per-company setting (no Demadera-only code), so every company can define its own standard(s), and every place that reads heights reads them from that setting.

Heights are carcass heights, without the skirting. Demadera check: base 740 + 130 = carcass top at 870; tall 2420 + 130 = top at 2550; wall 1080 hung with its top at 2550 = bottom at 1470.

## Before you start

Read these first and follow their patterns:
- tenants/views.py company_settings — flags PATCH, per-key _clean_* validation (copy _clean_production_pricing)
- api/companySettings.js — loadCompanyStandards(), applyStandardFlags(), useCompanyStandards()
- pages/Settings.jsx — company settings sections, admin-only editing
- formulaEngine.js — chooseToeKickAndLegs, buildZonePresets, tall split doors, smallZoneH
- CabinetCatalog.jsx — buildLibrary(baseHeight), Project Setup modal, WallHeightFilter

## 1. Data model

New key in CompanySettings.flags: height_standards — a list of presets, plus default_height_standard (preset id).

```json
{
  "id": "demadera",
  "name": "Demadera 740",
  "base_height_mm": 740,
  "skirting_height_mm": 130,
  "tall_height_mm": 2420,
  "wall_heights_mm": [360, 540, 720, 1080, 1260],
  "default_wall_height_mm": 1080,
  "wall_mount": "top_line",
  "wall_top_mm": 2550,
  "drawer_small_mm": 185,
  "drawer_big_mm": 370
}
```

- wall_heights_mm: the company's own list of wall unit heights, any values, not a fixed step. Demadera uses 1080 as standard plus shorter units (over hood / fridge) and taller units; the list above is only an example — Demadera enters its real heights in Settings.
- wall_top_mm: top line of wall units above floor. Defaults to skirting + tall (2550 for Demadera), editable. With wall_mount "top_line", every wall unit hangs with its top on this line, elevation = wall_top_mm − its own height:
  - 1080 → bottom at 1470
  - 360 over the hood → bottom at 2190
  - 1260 → bottom at 1290
  - Per-cabinet elevation stays editable as today.
- drawer_small_mm / drawer_big_mm: default base/4 and base/2, editable. Confirmed by Demadera: 185 / 370 / 555 on a 740 base.
- A company with no height_standards gets these two built-in presets, so nothing changes for existing companies. Built-ins use wall_mount "fixed_bottom" with wall_elevation_mm (today's behavior); new presets default to "top_line".
  - H720: base 720, skirting 150, tall 2220, walls 180,360,540,720,900,1080, wall_elevation_mm 1470, drawers 180 / 360
  - H800: base 800, skirting 80, tall 2220, walls 200,400,600,800,1000,1200, wall_elevation_mm 1480, drawers 200 / 400
- Max 10 presets per company.

Backend validation (_clean_height_standards): whole mm; base 500–1000, skirting 0–250, tall 1500–3000, each wall height 150–1500, at least one wall height, default_wall_height_mm in the list, top_line walls must not drop below the base top (wall_top_mm − height ≥ skirting + base); drawer_small_mm × 2 ≤ base; drawer_big_mm ≤ base; unique ids; default_height_standard must exist. Admin/owner only.

## 2. Settings UI

New "Cabinet Heights" section in Settings.jsx:
- Presets as cards; add / edit / delete / set default.
- Derived fields (wall top line, drawer sizes) pre-filled and editable.
- Wall heights as chips: add, remove, star the default.
- Small side-view sketch showing skirting, base, worktop line, wall and tall with their heights.

## 3. Project Setup

- Replace the hard [720, 800] cards with the company's presets (default preselected).
- Stamp the chosen preset onto projectDefaults and every new cabinet, the way baseHeight is stamped today: baseHeight, skirtingHeight, tallHeight, wallTop / wallElevation, heightStandardId.
- Reopening Project Setup preselects the room's own preset.

## 4. One source of truth for skirting height

One helper (e.g. heights.js), used everywhere:

```js
legHeightFor(cab) => cab.skirtingHeight ?? (cab.baseHeight === 720 ? 150 : 80)
```

The fallback keeps every saved room rendering and pricing exactly as today. Replace:
- elevations.js legHeightFor (~line 64)
- KitchenPlanner3D.jsx legHmm (~1369, ~1787, ~2645)
- KitchenPlannerModule.jsx skirtingHeight (~1090) — skirting BOM strip height
- formulaEngine.js chooseToeKickAndLegs — use the cabinet's own skirting height, no snapping to the nearest preset

## 5. Catalog and formula engine

- buildLibrary(standard) takes the whole preset:
  - base items → base_height_mm
  - every tall item, tall fillers, Side Panel Tall → tall_height_mm (replaces all hardcoded 2220)
  - wall items → one set per height in wall_heights_mm, default highlighted; elevation per wall_mount rule; wall fillers and Diagonal Wall follow the same rule
  - resizing a placed wall unit keeps its top on the line (top_line presets), unless its elevation was edited by hand
  - Top Panel Tall elevation → tall + skirting
- WallHeightFilter lists wall_heights_mm.
- buildZonePresets and ZonePresetPicker → drawer_small_mm / drawer_big_mm and the real base height, not height >= 780 ? 800 : 720. Door zones = base − drawers. Demadera: 4 × 185, 2 × 370, 185 + 555, 2 × 185 + 370.
- smallZoneH (formulaEngine ~1309) → drawer_small_mm.
- Tall split doors: keep today's split rule, only replace config.baseHeight || 800 with the cabinet's own base height (lower door aligns with the base run; Demadera Gola lower door = 740 − 30 = 710, upper = tall − base − 3).
- GOLA_SMALL_DRAWER_MAX_MM keeps working for 185 drawers.

## 6. Other places

- crm/layout_import.py: BASE_HEIGHT = 720 and height_to default 2220 → the company's default preset.
- inventory/ai_views.py and the Designer Agent prompt: give the model the company's heights instead of "usually 720 or 800".
- Field ops snapshot / installer view: add skirting_height_mm next to base_height_mm.
- Elevation drawings: use the stamped heights.

## Confirmed decisions

Answers confirmed by the product owner during implementation; they take precedence where the sections above are less specific.

1. **Built-in presets** (used when a company has none saved; must match today exactly):
   - H720: base 720, skirting 150, tall 2220, walls [180, 360, 540, 720, 900, 1080], wall_mount "fixed_bottom", wall_elevation_mm 1470.
   - H800: base 800, skirting 80, tall 2220, walls [200, 400, 600, 800, 1000, 1200], wall_mount "fixed_bottom", wall_elevation_mm 1480.
2. **Drawers:** H720 = 180 / 360, H800 = 200 / 400, Demadera (740) = 185 / 370. New presets default to base/4 and base/2, editable. A door zone = base minus the drawers above it (Demadera: 185 + 555).
3. **Shape:** CompanySettings.flags.height_standards (as in section 1), plus default_height_standard = a preset id.
   - top_line: each wall unit's elevation = wall_top_mm − its height (1080 → 1470, 360 → 2190, 1260 → 1290). wall_top_mm defaults to skirting + tall.
   - Validation: whole mm; base 500–1000; skirting 0–250; tall 1500–3000; each wall height 150–1500; at least one wall height; default_wall_height_mm in the list; for top_line, wall_top_mm − height ≥ skirting + base; drawer_small_mm × 2 ≤ base; drawer_big_mm ≤ base; unique ids; default_height_standard must exist; owner/admin only.
4. **Max 10** height standards per company.
5. **Tall doors:** keep today's split rule. Only replace `config.baseHeight || 800` with the cabinet's own base height. Lower door = base height − Gola reduction (Demadera Gola: 740 − 30 = 710), upper door = tall − base − 3.
6. **Import and AI** use the room's own preset (the one stamped on its projectDefaults), falling back to the company's default preset only when the room has none:
   - crm/layout_import.py: replace BASE_HEIGHT = 720 and the height_to default 2220 with the target room's preset, else the company default (base, skirting, tall, wall heights).
   - inventory/ai_views.py prompt and the Designer Agent prompt: replace "height usually 720 or 800" with the room's preset values, else the company default (base, skirting, tall, wall heights, wall top line).
7. **Old saved rooms must not change:** skirting = `cab.skirtingHeight ?? (cab.baseHeight === 720 ? 150 : 80)`. All existing 720/800 tests must pass unchanged.

## 7. Tests

- All existing 720/800 tests pass unchanged.
- New Demadera tests: 740 base sides in cut list, 130 legs/skirting in 3D, elevations and skirting BOM; tall top at 2550; 1080 wall at 1470 with top at 2550; 360 and 1260 wall tops at 2550 (bottoms 2190 / 1290); resizing keeps the top on the line; drawer presets 185 / 370 / 555; saved room without skirtingHeight still gets 150 / 80.
- Backend: validation rejects bad values; non-admin can't PATCH; company without the key gets the two built-ins.

## Acceptance (Demadera)

1. Settings: create "Demadera 740" (740 / 130 / 2420, walls incl. 1080 default plus shorter and taller sizes), set as default.
2. New project: Project Setup shows it preselected.
3. Base carcass top at 870, tall and all wall tops at 2550, 1080 wall bottom at 1470, 130 mm legs and skirting in 3D.
4. Short wall over the hood and taller wall units line up at the top with the tall units.
5. Drawer cabinets offer 4 × 185, 2 × 370, 185 + 555.
6. Cut list: base sides 740, tall sides 2420, wall sides at each unit's own height; skirting 130 high.
7. Old Arabian Build Cabinetry rooms: nothing changed.
