# Cabinet Accessories & Lift-Up Systems — Spec

## Goal

Customer feedback: the WoodCalc design studio is not yet at the level of 2020 Design. The first gap to close is **catalog depth**: lift-up wall cabinets and cabinet accessories (wire basket pull-outs, half-moon blind corner units, and more).

Build **one general accessory system** that any accessory plugs into, instead of hard-coding each item. Lift-ups and accessories are then just entries in that system.

Elevation drawings are the next phase and are **out of scope** for this spec.

## Before you start

Read the existing code first and follow its patterns:

- `formulaEngine.js` — BOM, hardware counts, blind corner logic (`BLIND_PANEL_WIDTH`, per-cabinet `blindWidth`)
- `KitchenPlanner3D.jsx` — cabinet 3D rendering
- `CabinetCatalog.jsx` — catalog UI and pickers
- `DrawerSystem` model + per-cabinet override (`drawerSystemOverridden`) — the pattern to copy for tenant-scoped hardware catalogs
- `ProposalTab` — pricing engine
- Multi-tenancy: `tenant` FK, `PublicOrTenantScopedMixin`, `HasActiveCompany`

All sizes, prices and limits below are **defaults that must be editable per company**, not hardcoded. Seed them with defaults, and let each company change them.

---

## Phase A — Accessory framework

### Backend

New `Accessory` model in `inventory` (nullable `tenant` FK, same as `DrawerSystem`):

- `name`, `sku` (unique per tenant), `brand`, `supplier` (FK, optional)
- `category`: `lift_up`, `corner`, `pull_out_basket`, `bottle_pull_out`, `waste_bin`, `cutlery_insert`, `larder`, `other`
- `subtype` (key used by 3D + BOM logic, e.g. `stay_lift`, `bi_fold`, `vertical_lift`, `half_moon`, `wire_basket`)
- `compatible_cabinet_types` (list: base, wall, tall, blind_corner …)
- `min_width`, `max_width`, `fixed_widths` (list, optional), `min_height`, `max_height`, `min_depth`
- `replaces_shelves` (bool), `replaces_hinges` (bool), `front_split` (e.g. `none`, `two_fronts`)
- `hardware_lines` (JSON list of BOM items with qty: mechanisms, runners, brackets)
- `price`, `currency`, `image`, `is_active`

Viewset + serializer + URL, tenant-scoped, public GET with `?company=<slug>` like sinks and drawer systems. Admin registration. Seed migration with the default items below.

### Planner data

Each cabinet in `plannerData` gets:

```
accessories: [{ accessoryId, qty, options: { hand, openPreview, ... } }]
```

Saved and restored with the existing planner save/restore.

### Fit validation

A shared `checkAccessoryFit(cabinet, accessory)` function used by the picker, 3D and BOM:

- Width/height/depth within limits, or width matches one of `fixed_widths`
- Cabinet type is compatible
- Incompatible items are disabled in the picker with the reason shown (e.g. "Needs width 300–600 mm")
- If a cabinet is resized after an accessory is added and it no longer fits, show a warning badge on the cabinet (same visual family as collision warnings). Do not silently remove it.

### UI

- "Accessories" section in the cabinet properties panel, filtered to what fits that cabinet
- Accessory catalog management page (list/add/edit, image, price, limits), same style as Material Catalog

### BOM & pricing

- Each accessory adds its `hardware_lines` to the BOM hardware section
- `replaces_shelves` removes interior shelves from the cut list
- `replaces_hinges` removes hinge count for that cabinet
- `front_split` changes the door cut list (see bi-fold below)
- Accessory price flows into the proposal

---

## Phase B — Lift-up systems (wall cabinets)

Options on wall cabinets that replace hinged doors:

| Subtype | Description | Front |
|---|---|---|
| `stay_lift` | Single front tilts up and stays at any angle | 1 front |
| `bi_fold` | Two fronts fold up together | 2 fronts, height split |
| `vertical_lift` | Front lifts straight up, parallel to cabinet | 1 front |
| `up_and_over` | Front swings up and over the cabinet top | 1 front |

Rules:

- Each subtype has its own min/max cabinet height and width (editable)
- Mechanism size depends on cabinet height and front weight; store as an editable lookup table on the accessory (height range + weight range → mechanism SKU). Front weight = front area × material density (editable default per material type)
- `bi_fold`: split front height into two fronts (default 50/50, editable). BOM shows two door rows. Handles/Gola rules apply to the bottom front only
- Hinges removed from BOM; lift mechanism pair added
- 3D: closed by default; a toggle in the properties panel opens the front to its open position for preview (stay lift tilted, bi-fold folded, vertical lift raised, up-and-over raised above the top)
- Warn if the opened front would hit the ceiling (use room `ceilingHeight`)

---

## Phase C — Half-moon for blind corner

- Attaches only to blind corner cabinets
- Two half-moon shelves on a swing-out pivot fitting
- Hand (left/right) auto-set from the blind side; user can override
- Fit check uses the cabinet's open (door) width and its `blindWidth`; default min door opening and min cabinet width editable
- `replaces_shelves` = true
- 3D: two half-disc trays with a chrome rim at default heights, closed position; open preview swings them out
- BOM: one half-moon set + its fitting hardware

---

## Phase D — Wire basket pull-outs (base cabinets)

- `wire_basket`: full-extension pull-out baskets behind a drawer-style front or inside a door cabinet (option)
- `bottle_pull_out`: narrow tall basket unit, fixed widths (default 150, 200, 300 mm)
- Number of baskets/tiers editable (default 2 for bottle, 1–3 for basket)
- `replaces_shelves` = true
- 3D: chrome wire frame (thin cylinders) sized to cabinet interior, runners on the sides
- BOM: basket set + runners per tier

---

## Backlog (same framework, later)

LeMans corner, magic corner, carousel for L-corners, pull-out waste bin, cutlery inserts, tall larder pull-out, plate rack, under-sink organiser.

---

## Acceptance checks

1. A company can add, edit and price its own accessories; other companies don't see them
2. Picker only offers accessories that fit the selected cabinet, with the reason shown for the rest
3. Wall cabinet with bi-fold: two fronts in the cut list, no hinges, lift mechanism in hardware, opens correctly in 3D
4. Resizing a cabinet so its accessory no longer fits shows a warning, and the accessory stays until the user removes it
5. Blind corner with half-moon: shelves removed from cut list, half-moon set in BOM, correct hand
6. Accessory prices appear in the proposal total
7. Save, reload: all accessories and options restored
8. Existing kitchens without accessories render and price exactly as before

## Delivery order

A → B → C → D, one PR per phase, each tested on a real kitchen before the next.
