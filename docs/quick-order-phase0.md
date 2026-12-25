# Quick Order — Phase 0 findings

Answers to section 3 of `docs/quick-order-spec.md`. Read on `feature/quick-order`, branched from main at c21d7dd. No feature code written.

## 1. Cabinet shape the formula engine reads

The engine never reads the saved cabinet directly. `cabinetConfig(cab)` (formulaEngine.js:533) turns a saved cabinet into `calculateCabinet()`'s input, and every caller goes through it: BOM tab, proposal, send-to-production, machining, field ops.

**Fields `cabinetConfig` passes on:** `width, height, depth, material, doorStyle, category` (→ `cabinetType`), `doorCount, subtype, zonePreset` (resolved), `drawerType, drawerSystem, drawerBoxConstruction, baseHeight, skirtingHeight, heightStandardId, drawerSmall, drawerBig, openBoxMaterialSource, shelfMaterial, shelfDouble, shelves` (derived), `nicheLowerDoorH, nicheUpperDoorH, hoodFrontH, hoodShelfH, ovenMicro*` (5 fields), `accessories, floating`.

**Also needed for pricing and labels (read from the cabinet itself, not the config):** `id`, `carcassMaterialCode/Name`, `frontMaterialCode/Name`, `carcassColor`, `frontColor`, `frontMaterialThickness`, `panelOverrides`, `ledStripInterior`, `ledStripUnder`, `ledStripShelves`, `hingeSide`, `blindSide`, `shelfHeights`, `skirtingSides`, `elevation`, `x`, `y`, `rotation`.

Points that affect Quick Order:
- **Door direction already exists** as `cab.hingeSide` (`'left'|'right'`). `hasSingleDoorWidth(c)` (formulaEngine.js:615) is the planner's own rule for when a cabinet gets the choice. It reaches machining (`machining/parts.js:69`, door parts carry `hingeSide`). It **defaults to left**, but the spec says default Right. That needs a decision. There is no `pair` value: two-door cabinets just have no hingeSide. Tall split doors have no separate upper/lower side today.
- **`legDepth` (L-shape) and `blindSide` are missing from `cabinetConfig` on main.** `calculateCabinet` reads `config.legDepth`. This is fixed on `feature/2020-dxf-import` (rounds 8 and 10), which is not merged. Quick Order should start after that branch merges, or take the same fix.
- **Hidden global state:** `calculateCabinet` also reads module-level settings: back panel (`setRoomBackPanel` / `resolveBackPanel`), drawer materials, the drawer-system catalog (`setDrawerSystemCatalog`), and glass and glass-door settings. The planner sets these on load. Quick Order must set the same company settings before it computes, or its BOM will differ.
- **What depends on placement** (Quick Order skips these and uses order fields instead):
  - countertop running meters: `countertopRunMm` uses `x`, `y`, `rotation` and neighbouring cabinets for overhangs
  - skirting meters and elbows: `detectCornerJoins`, `skirtingSides`, `elevation` (KitchenPlannerModule.jsx:335)
  - backsplash
  - Per-cabinet panels, doors, drawers, hardware and LED do **not** depend on placement.

## 2. Where price and cost are calculated

- `computeProposalTotals()` is in `ProposalTab.jsx:467`. It is **already a pure, exported function**: no hooks, only a `t` argument for labels. `KitchenPlannerModule.jsx` and 5 test files already call it outside the component. Moving it (with `priceCabinet`, `DEFAULT_PRICES` and the helpers) into `pricingEngine.js` and re-exporting it from ProposalTab is only a file move. The existing tests (`productionPricing`, `ledPricing`, `moduleA`, `moduleE2`, `unitPanels/pricing`) can confirm the totals do not change.
- Company production settings live in `productionPricing.js` (`flags.production_pricing`): waste %, cutting and banding per board, assembly per category, overhead %.
- **The engine has a cost only; the price comes from that cost.** The steps are: cost (boards at catalog `price_per_board`, hardware at per-unit rates, services) → + overhead % → + margin % → − discount → + VAT 16%. There is no separate sale-price list.
  - **Hardware rates** (hinge, handle, LED/m, legs, skirting/m, countertop fallback/m) and **margin** are per-room proposal settings saved in `planner_data`, falling back to `DEFAULT_PRICES` and 30%. There is no company-level rate list, so Quick Order needs one: on the order, or a company default.
  - **This conflicts with spec §4/§6**, which give `unit_price` + `unit_cost` to accessories and `price_per_meter` + `cost_per_meter` to countertops. The engine only takes costs, and one number can't do both jobs. Recommendation: keep the inputs as costs and derive the price from margin, exactly like the proposal. Otherwise "same price as the planner" can't hold.
- **Countertop per meter already exists:** `Material.price_per_board` with `price_unit='lm'`. `materialPricePerLm` uses it directly (it also converts m² and per-slab prices). Reuse it; no new fields needed.
- **An Accessory catalog already exists:** `inventory.Accessory` has tenant, `sku` unique per tenant, category, `compatible_cabinet_types`, sizes, `price` per set, image, `is_active` and `hardware_lines`. Cabinets keep snapshots in `cab.accessories`, which `priceCabinet` already prices. Reuse this model instead of adding a new one. The only missing piece is `unit = meter`.

## 3. Planner kitchen → WorkOrder, and where the factory BOM comes from

- Send-to-production is in `KitchenPlannerModule.jsx` (~1230). The room must be locked and its revision approved.
  1. It POSTs `/api/manufacturing/work-orders/` with `room_id_ref`, `sent_cabinet_ids` (back orders skip cabinets already sent) and `customer_name`.
  2. It then POSTs `WorkOrderItem`s. These are a **text summary only** (`description`, `quantity`, `unit`) grouped by size and material.
- **The real cut list is never saved at send time.** The Cutting Optimizer (`loadFromBOM`), labels and DXF rebuild it in the frontend from the room's **live** `planner_data`: `roomPieces(workOrder, room)` → `workOrderPieces` (machining/pieces.js), filtered by `sent_cabinet_ids`. Only optimizer runs are saved (`CuttingJob` / `CuttingPart`).
- `WorkOrder` has no `source` field and no structured BOM field. Quick Order needs:
  - nullable `source`
  - a frozen piece list (JSON) on the WorkOrder or on the QuickOrder
  - a branch in `roomPieces` that reads the frozen list when there is no room

  Planner orders stay unchanged.

## 4. Company height standards

- Stored in `CompanySettings.flags.height_standards` and `default_height_standard`. Backend `tenants/height_standards.py`: `height_standards_for(flags)` returns the built-in H720/H800 when empty; `cabinet_height_stamp(standard)` also exists.
- `GET /company-settings/` returns them. Frontend `api/companySettings.js`: `loadCompanyStandards()` → `getHeightStandards()` / `useHeightStandards()`.
- `heights.js` has the helpers: `roomHeightStandard`, `standardForBaseHeight`, `cabinetHeightStamp(standard)`. The stamp adds `heightStandardId`, `baseHeight`, `skirtingHeight`, `drawerSmall`, `drawerBig` to a cabinet, and `buildZonePresets` uses them for drawer splits (Demadera 185/370/555).
- For Quick Order: the order takes the company default standard (optionally a picker), and each virtual cabinet gets `cabinetHeightStamp(standard)`. Default heights: base → `base_height_mm`, tall → `tall_height_mm`, wall → `default_wall_height_mm`.

## 5. Roles and a "can see costs" check

- `CompanyMembership.role`: `owner, admin, staff, auditor, field_manager, installer, driver`. **There is no "Editor" role.**
- On top of roles, `membership.permissions` is a list of codes from `tenants/permissions_registry.py` (hr.*, field_ops.manage, team.manage_members):
  - Backend: `RequirePermission(code)` / `user_has_permission`. Owner always passes, field roles never, admin and staff need the code.
  - The auditor is read-only through `deny_auditor_writes`.
  - Frontend: `hasPermission(code)`. The user payload (`accounts/serializers.py`) returns `role`, `permissions` and a computed `can_manage_field_ops`.
- **Recommendation:**
  - Add code `sales.view_costs` to the registry.
  - Add a helper `can_see_costs(membership)`: owner/admin → yes; staff/auditor → only with the code; field roles → never.
  - Return it as `can_see_costs` in the user payload, the same way as `can_manage_field_ops`.
  - Strip cost fields in the QuickOrder serializers when it is false.
  - Today the planner's Proposal tab shows full costs to everyone who can open it. That is out of scope; this note only records it.

## Flag storage: needs attention

- `CompanySettings` **already exists** (tenants app, `flags` JSONField, shown inline in Django admin under Company).
- But `PATCH /company-settings/` merges **any key** from any company member straight into `flags`, with no list of allowed keys. A role check exists only for the profile and height keys. A `flags.quick_order` would let any staff user turn the feature on for their own company.
- So: add the spec's separate `features` JSONField. The settings endpoint must not write it. Only Django admin and the platform Companies page can.
- The platform admin pages use `IsAdminUser` (`is_staff`), not `is_superuser`. Decide which one guards the toggle.

## Decisions needed before Phase 1

1. Hinge default: Right (spec) or Left (current planner)? Keep the `hingeSide` field name and add `pair` only in Quick Order, or derive it from `hasSingleDoorWidth`?
2. Pricing model: cost-only inputs plus margin (matches the planner, recommended), or separate price/cost lists (needs a second pricing path)?
3. Hardware rates and margin for Quick Order: one company default (new) or per order?
4. Reuse `inventory.Accessory` and `Material.price_unit='lm'` instead of new models and fields (recommended)?
5. Merge `feature/2020-dxf-import` first, so `cabinetConfig` passes `legDepth` and `blindSide`?
6. Toggle guard: `is_superuser` or `is_staff`?
