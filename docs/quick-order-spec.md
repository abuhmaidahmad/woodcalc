# Quick Order — Spec

Branch: `feature/quick-order`
Save as: `docs/quick-order-spec.md`

## 1. Goal

Some companies (first: Demadera) do their design outside WoodCalc (2020 Design). Their sales team does not want to redraw the kitchen in the 3D planner. They need a list-based order screen:

1. Sales adds the units the order needs (cabinets, side panels, fillers) as rows
2. Sets materials (carcass, front), opening style, drawer system, accessories, lighting, countertop meters
3. Sees the price live (and cost, if their role allows)
4. Sends the order to the factory
5. Factory sees the full BOM / cutting list and can edit it; edits change **cost only**, the price stays locked

The important rule: **Quick Order must not have its own BOM or pricing logic.** Every row becomes a "virtual cabinet" with the same shape the 3D planner stores, and goes through the same `formulaEngine.js` and the same pricing engine. The same cabinet entered in the planner and in Quick Order must give an identical BOM and price.

## 0. Decisions after Phase 0 (these override the sections below)

Phase 0 findings: `docs/quick-order-phase0.md`.

1. **Door direction:** reuse the planner's `hingeSide` (`left` | `right`) and its rule `hasSingleDoorWidth()`. Default is the planner's (Left). No new field; two-door cabinets have no `hingeSide`, exactly as in the planner.
2. **Pricing stays cost-plus**, the same engine as the planner proposal: cost → overhead → margin → discount → VAT 16%. There is no separate sale-price list. On send, the order's price is frozen (`price_locked`); factory BOM edits recalculate cost only.
3. **Hardware rates + margin:** a company default in CompanySettings (`flags.proposal_defaults`, owner/admin only). Each Quick Order copies it when created; users with `can_see_costs` can override it on that order.
4. **Reuse** the existing `inventory.Accessory` catalog (and its catalog page) and the existing per-meter countertop pricing (`Material.price_unit = 'lm'`). No new Accessory model, no new countertop fields. The existing Accessory endpoints are not gated by the flag (the planner uses them for every company).
5. The `cabinetConfig` fix for `legDepth` / `blindSide` lands on main by its own PR, separate from the DXF branch.
6. **Feature flag:** a separate `CompanySettings.features` field (not `flags`), toggled only by `is_staff` users (Django admin and the platform Companies page). The company settings endpoint never writes it.
7. **Company settings writes:** only owner/admin may write any company setting (bug fix, separate commit).
8. **Cost visibility:** new permission code `sales.view_costs`; `can_see_costs` = owner/admin always, staff/auditor with the code, field roles never. Returned in the user payload; cost fields are stripped from API responses when false.
9. **WorkOrder** gets `source` (`''` = planner, `quick_order`) and a frozen BOM (`bom_pieces`). The optimizer, labels and DXF read the frozen BOM only for `source = quick_order`; planner work orders keep rebuilding from the room as today.

## 2. Feature flag (off by default, on per company)

- `CompanySettings` already exists (tenants app). Add a `features` JSONField (default `{}`) to it — not inside `flags`, which the settings endpoint writes.
- Flag key: `features.quick_order`, default `false`.
- Only WoodCalc platform staff (`is_staff`, like the other platform admin pages) can switch it on or off — via Django admin and a toggle on the platform Company detail page.
- Backend: a `FeatureEnabled("quick_order")` DRF permission on every Quick Order endpoint. Flag off → 403. (Existing Accessory endpoints stay open: the planner uses them.)
- Frontend: expose enabled features in the current-user/company payload. Flag off → no nav entry, no routes, no "Quick Order" buttons anywhere.
- Companies with the flag off must see zero change anywhere in the app.

## 3. Phase 0 — discovery (do this first, report back before coding)

Read the code and write a short note in the PR description answering:

1. The exact shape of a cabinet object in `planner_data` (all fields the formula engine reads).
2. Where the price/cost calculation lives today (`ProposalTab` or elsewhere) and whether it is already a standalone module.
3. How a planner kitchen becomes a `WorkOrder` today, and where the BOM rows for the factory come from (computed on the fly in the frontend, or saved to the backend).
4. How the company height standards (`docs/cabinet-height-standards-spec.md`) are read, so Quick Order defaults use them.
5. The current role system (owner/admin/staff, Auditor, Editor, installer) and the best way to add a "can see costs" check.

If pricing is inside a React component, extract it into a shared `pricingEngine.js` first, with no behaviour change, and confirm the planner proposal totals are identical before and after.

## 4. Data model

Put the order models in the `crm` app (it is a sales document). All tenant-scoped with the `tenant` FK and `TenantScopedMixin`, same as the rest of the app. All migrations additive only — no changes to existing tables except new nullable fields.

### Accessory — reuse `inventory.Accessory`

The existing model already has tenant, `sku` unique per tenant, category, `compatible_cabinet_types`, size limits, `price` (a cost, per set), image, `is_active`, and an existing catalog page (`AccessoryCatalogTab`). Cabinets already carry accessory snapshots in `cab.accessories`, priced by the proposal engine. Quick Order lines use the same snapshot shape. Demadera's list is loaded later.

### Countertop per meter — reuse `Material.price_unit = 'lm'`

`price_per_board` with `price_unit = 'lm'` is already a per-meter cost (`materialPricePerLm`). Quick Order multiplies the order's `countertop_meters` by it. No new fields.

### QuickOrder

- `tenant`, `client` FK, `project` FK (nullable), `reference` (auto, e.g. QO-2026-0001 per tenant)
- `status`: `draft` | `sent_to_factory` | `in_production` | `completed` | `cancelled`
- Order defaults: `carcass_material`, `front_material` (FK Material), `opening_style` (`gola` | `handle` | `push`), `drawer_system` (FK DrawerSystem), `handle_sku` (nullable)
- Order-level extras: `countertop_material` (FK, nullable), `countertop_meters`, `skirting_meters`, `extras` (JSON list of `{label, qty, unitPrice}` — same shape as proposal extras, a cost)
- Rates: `rates` (JSON, copied from the company default `flags.proposal_defaults.prices` on create), `margin_pct` (copied from the company default), `discount` (JSON, as the proposal)
- Totals: `price_total`, `cost_total`, `vat_amount`
- `price_locked` (decimal, set on send), `original_cost` (cost at send time), `current_cost` (after factory edits)
- `work_order` FK (nullable, set on send), `created_by`, `sent_by`, `sent_at`, `notes`

### QuickOrderLine

- `order` FK, `line_no`
- `item_type`: `cabinet` | `side_panel` | `filler` | `custom`
- `catalog_type` / `subtype`: same keys the planner catalog uses (base, wall, tall, drawer base, sink base, blind corner, etc.)
- `width`, `height`, `depth`, `qty`
- Overrides (all nullable, null = use order default): `carcass_material`, `front_material`, `opening_style`, `drawer_system`
- `hinge_side` (`left` | `right` | null) — the planner's `hingeSide`, see section 7a
- `lighting`: `none` | `interior` | `under` | `both`
- `notes`
- `line_price`, `line_cost` (snapshot, recalculated on save)

### QuickOrderLineAccessory

- `line` FK, `accessory` FK (`inventory.Accessory`), `qty`
- `spec` (JSON snapshot of the catalog entry, the same snapshot `cab.accessories[i].spec` uses), `options` (JSON, e.g. `hand`)
- A line can have **more than one** accessory.

### WorkOrder (manufacturing, additive)

- `source`: `''` (planner, default) | `quick_order`
- `bom_pieces`: JSON list, the frozen piece list (same shape `roomPieces()` returns). Empty for planner work orders.

### BomEditLog

- `work_order` FK, `user`, `timestamp`, `action` (`add` | `remove` | `change`), `before` (JSON), `after` (JSON), `cost_delta`

## 5. Virtual cabinet adapter

Frontend module `quickOrderAdapter.js`:

- `lineToPlannerCabinet(line, orderDefaults, companyStandards)` returns a cabinet object with exactly the planner shape found in Phase 0. Overrides win over order defaults; missing height/depth come from the company height standards.
- No position/rotation needed (or neutral values); the formula engine must not depend on room placement for the BOM. If it does (e.g. skirting adjacency, corner joins), Quick Order uses `skirting_meters` from the order instead and skips adjacency features — note which ones in the PR.
- `orderToBom(order)` runs every line × qty through `formulaEngine.js` and merges the rows, then adds accessories, LED meters (from the existing LED meter logic, per the line's `lighting`), countertop meters and skirting meters.

## 6. Pricing

Use the shared pricing engine with the company's own settings:

- Board materials from the BOM (with the company's waste allowance — e.g. 20% for Arabian Build Cabinetry, per-company setting)
- Cutting + edge banding per board, assembly per cabinet (existing service-cost settings)
- Accessories: qty × unit price/cost
- LED: meters × price/cost
- Countertop: meters × `price_per_meter` / `cost_per_meter`
- Extras
- Margin and VAT 16% as in the proposal tab

Live recalculation on every change (debounced). Totals panel stays visible (sticky on desktop, bottom bar on mobile).

### Who sees what

- All Quick Order users see **price**.
- **Cost, margin, rates and cost deltas** only for users with `can_see_costs` (owner/admin, or staff/auditor with `sales.view_costs`). Hide in the UI **and** strip from API responses for other users. Only they can override the order's rates/margin.

## 7. Quick Order screen

Route: `/quick-order` (list) and `/quick-order/:id` (editor). Entry points: nav item, and a "New Quick Order" button on Customer / Project detail.

Editor layout:

1. **Header**: client, project, reference, status
2. **Order defaults**: carcass, front (material picker with thumbnails, reuse `MaterialLibrary` picker), opening style, drawer system, handle
3. **Lines table**: add row → pick type → width/height/depth (defaults from height standards) → qty → door direction (L / R toggle, visible on the row itself, not hidden in the expanded part) → expand row for overrides, lighting, accessories (multi-select with qty). Duplicate row, delete row, reorder.
4. **Order extras**: countertop material + meters, skirting meters, extras list
5. **Totals**: price (and cost/margin if allowed)
6. **Actions**: Save draft, Print quote (PDF, phase 4), Send to factory

### 7a. Door direction (left / right)

- Every door cabinet row has a door direction: **Left** or **Right** (the side the hinges are on, seen from the front).
- Single-door cabinets (`hasSingleDoorWidth()`): the planner's default (Left); the user switches with one tap.
- Two-door cabinets: no `hingeSide`, doors open from the middle as in the planner; the toggle is hidden.
- Tall cabinets with split doors: one direction for the whole cabinet by default, with an option to set the upper and lower doors separately.
- Drawer-only cabinets, open shelves, side panels and fillers: no direction (toggle hidden, value null).
- If the line has qty > 1 with mixed directions (e.g. 2 left, 1 right), the user splits it into two rows; the Duplicate button makes this quick.
- The direction goes into the virtual cabinet as `hingeSide` (the planner's existing field).
- It must reach the factory: shown in the BOM door rows, on the part labels for doors and the side panel that takes the hinge holes, and in the machining/DXF output for hinge-cup and mounting-plate holes when that exists.
- Acceptance check: a 450 single-door base set to Left shows "Left" on the door row, the door label and the hinge-side panel; switching it to Right updates all three; price and cost do not change.

Usable on tablet and phone (rows as cards on narrow screens). Show the front material thumbnail on each row so sales can check at a glance.

## 8. Send to factory

- Validation before send: every line has materials resolved, no zero dimensions, client set.
- Confirm dialog showing the final price.
- On send: set `price_locked` = current price, `original_cost` = `current_cost` = current cost, status `sent_to_factory`, create a `WorkOrder` (tenant-scoped) with `source = "quick_order"` and the BOM rows saved to the backend (frozen copy — later changes to catalog prices or the formula engine must not change a sent order).
- After send, sales can no longer edit lines (read-only); changes go through the factory BOM edit or a cancel/re-issue.

**Changed Dec 26 2026:** an order follows the kitchen planner's sequence: order → proposal → contract → confirm → factory. Confirming (contract signed) locks the price; only a confirmed order can be sent; an owner or admin can reopen it before it is sent.

## 9. Factory BOM edit (cost only)

On the work order detail for `source = "quick_order"` orders:

- Factory users can edit BOM rows: change qty, dimensions, material; add a row; remove a row.
- Each edit recalculates **cost only** → `current_cost`. `price_locked` never changes.
- Every edit writes a `BomEditLog` row.
- Show (to cost-allowed users): original cost, current cost, difference, margin before / after.
- Flag sales: a "BOM changed by factory" badge on the Quick Order and in its list view, with the cost difference visible to cost-allowed users.
- Cutting optimizer and labels must use the edited BOM.
- Planner-created work orders (`source` empty or `planner`) behave exactly as today — no edit UI added to them in this feature.

## 10. Phases

1. **Phase 1** — `CompanySettings.features` + flag + `FeatureEnabled` + platform toggle, `sales.view_costs` / `can_see_costs`, company default rates/margin, models + migrations (QuickOrder, lines, line accessories, WorkOrder `source` / `bom_pieces`, BomEditLog), frozen-BOM read path for quick-order work orders, pricing engine extraction
2. **Phase 2** — Quick Order list + editor, virtual cabinet adapter, live price/cost, role-based cost hiding
3. **Phase 3** — Send to factory, frozen BOM on `WorkOrder`, factory BOM edit with cost-only recalculation, edit log, sales badge
4. **Phase 4** — Quote PDF (company logo, lines, accessories, totals; no cost), Arabic version later

## 11. Acceptance checks

- Flag off for a company: no nav item, routes redirect, all endpoints return 403. Flag on for Demadera only: works for Demadera users, nothing changes for other companies.
- Tenant isolation: a second company cannot see Demadera's orders, accessories or prices (repeat the existing cross-visibility test).
- Same cabinet (type, size, materials, drawer system) entered in the planner and in Quick Order gives an identical BOM and identical price.
- Demadera height defaults (tall 2420, base 740, wall 1080, skirting 130; drawer split 185/370/555) appear when adding rows for a Demadera user.
- A line with two accessories prices both.
- Countertop: 4.2 m × price per meter shows correctly in price and cost.
- Non-cost user: cost and margin absent from both UI and API JSON.
- Factory edit: cost changes, price does not, log row written, sales badge appears.
- Existing planner work orders and proposals: totals unchanged before/after this branch.

## 12. Rules for this work

- Test locally only. Do not touch Railway or production.
- Migrations additive only; no data changes to existing rows.
- No per-company code forks — company differences go through `CompanySettings`, height standards, and tenant data.
- Open item: Demadera's accessory price list will be provided later; seed the catalog with a few placeholder accessories for local testing only.
