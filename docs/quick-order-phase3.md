# Quick Order — Phase 3 report

Branch `feature/quick-order`, 21 December 2026. Tested locally only; not merged; Railway untouched.

## Commits

| Commit | What it does |
|---|---|
| e7100cd | One quote engine for the browser and the server. The server runs a bundled copy of the same JavaScript in Node. |
| eb312bd | Send to factory: validation, confirm dialog, server re-pricing, locked price, work order with the frozen cut list. |
| cf53916 | Factory edits to the cut list: the cost is recalculated on the server, every edit is logged, the price never changes. |
| 6f28f15 | The EN/AR switcher no longer covers top bar buttons (separate commit). |

## 1. Send to factory

**In the editor**
- Prices come from `GET /api/crm/quick-orders/engine-inputs/`, the same inputs the server uses: materials, drawer systems, accessories and the company's construction settings. The company's default rates and margin are left out, because each order carries its own.
- The hinge side stays blank until someone picks it. Saving no longer fills in Left.
- **Send to factory** saves first, then checks the order. If something is missing, it lists the problems and highlights the lines. Otherwise a dialog shows the final price and VAT for confirmation.

**On the server:** `POST /api/crm/quick-orders/<id>/send/` takes the totals the user confirmed (price, VAT, cost).
1. It prices the saved order again with the same engine, in Node.
2. If something is missing, it returns **400** with the list: client, carcass, front or countertop material, materials without a SKU, zero sizes or quantities, and the hinge side on single-door cabinets.
3. If any total differs from the browser's by more than one cent, it returns **409**. Nothing changes and no work order is created. The editor then reloads the order and asks the user to check it.
4. Otherwise, in one transaction:
   - `price_locked` is set, and `original_cost` and `current_cost` are set to the server's cost.
   - Line prices are stored.
   - A WorkOrder is created with `source="quick_order"` and the frozen cut list in `bom_pieces`.
   - The order becomes `sent_to_factory` and read-only.

**After sending:** the editor shows the locked price and the work order number. Users who can see costs also see the original cost, current cost, difference and margin.

## 2. Factory edits to the cut list

**Endpoint:** `POST /api/manufacturing/work-orders/<id>/bom-edit/`. It only works on Quick Order work orders with status NEW or IN_PROGRESS.
- **Change:** length, width, thickness or material (a SKU from the company's own catalog) on one or more pieces. A resized piece drops its old machining, so its DXF is the plain outline at the new size.
- **Add:** more copies of an existing piece (quantity up), or a new piece.
- **Remove:** pieces (quantity down).

**Cost:** each edit costs the pieces before and after on the server, at the order's rates with waste and overhead. The difference moves the Quick Order's `current_cost`, and a `BomEditLog` entry is written. The price is never changed.

**Permission:** the new `production.edit_bom` permission. Owners and admins have it; field roles and auditors never do.

**Work order summary:** each work order now carries a `quick_order` summary.
- Everyone sees the reference and the number of edits.
- Only users who can see costs also get the locked price, net price, original cost and current cost.
- `GET .../bom-edits/` returns the edit history. The cost changes in it are also visible only to cost users.

**Production board:** a cut list editor appears above the cut list, with an edit button, +1 and Remove on each piece, "Add piece", and the history.

## 3. Sales flag

A **"BOM changed by factory"** badge appears on the order (editor top bar) and in the Quick Order list once the factory has edited the cut list. It's in English and Arabic.

## 4. Optimizer, labels and DXF

The cutting optimizer, part labels and CNC/DXF export all read the work order's `bom_pieces`, so they follow the edits. Tests cover the edited, added and removed pieces, and the DXF at the new size.

## 5. Language switcher (separate commit)

The EN/AR pill is fixed at the top-right corner and was covering the last top bar button (Sign out, Save, Back to dashboard). Above phone width, every top bar now leaves room for it, in English and Arabic. Phones already move the pill to the bottom. The Quick Order screens' own workaround is removed.

## Tests

**New backend tests (28, all passing)**
- `crm/test_quick_order_send.py` (16):
  - a send that locks the price and creates the work order;
  - read-only after sending, and no second send;
  - **a tampered price, VAT or cost is rejected**;
  - a price saved on the draft is ignored;
  - rates changed behind the editor's back are caught;
  - missing totals are rejected;
  - a sales user can send and sees no costs;
  - auditors and other companies are blocked;
  - every validation issue;
  - the engine-inputs endpoint is scoped and leaves out the default rates.
- `manufacturing/test_bom_edit.py` (11):
  - a resize moves the cost but not the price;
  - a material change prices at the new material's rate;
  - adding and then removing copies cancels out;
  - adding a new piece;
  - invalid edits change nothing;
  - another company's material is refused;
  - who can edit;
  - planner and closed work orders can't be edited;
  - the badge without costs for sales;
  - the cost summary only for cost users;
  - the generic work order update can't change the cut list.
- An engine-inputs test.

**New frontend tests (Quick Order total: 46 passing)**
- Validation and quotes.
- The cut list after factory edits, as the optimizer, labels and DXF see it.
- The committed server bundle matches a fresh build and gives the browser's answer.

**Full suites**
- **Backend:** 569 of 570 pass. The failure is `manufacturing.tests.PackPartsTests.test_job_145_leaves_no_board_holding_one_part` (8 boards instead of 7). It also fails on the last Phase 2 commit without any Phase 3 change, and it passed earlier the same day. The cutting packer searches for only 1.5 seconds, so it does worse on a busy machine.
- **Frontend:** 1,173 pass. The same 4 tests that already fail on main still fail (`backGroove` ×2, `frozenRoom`, `pieces`).
- **Build:** `vite build` passes.

**In the browser** (on a throwaway copy of the local database):
- Sending was blocked by the missing hinge side.
- After choosing it, the confirm dialog appeared and the order was sent, creating WO2.
- On the production board:
  - +1 on a piece: cost +5.32, price unchanged, badge shown;
  - resizing a bottom panel and changing a door's material both applied and were logged.
- The factory user (staff with `production.edit_bom`) saw the editor and no costs.
- Arabic layout.

## For later

- **Node on the server.** Sending and factory edits now run Node on the backend server. It needs adding to the Railway deploy before this goes live.
- **Rebuild the engine.** After changing pricing or cabinet code, run `npm run build:engine` and commit `woodcalc_backend/crm/engine/quick_order_engine.mjs`. A test fails if you forget. In production, a stale bundle would make sends fail with a price mismatch.
- **Grant `production.edit_bom`** to factory staff who should edit cut lists.
- **Re-run the optimizer after edits.** Cutting jobs made before an edit keep their old pieces.
- **Materials with no board price** fall back to the default rate. Two such materials cost the same, so switching between them changes the cost by 0.
- **Cost hiding is still UI-only**, as decided. Sales users' API responses still include the order's rates and margin. Full server-side hiding is a separate task for the whole app.
- **The backend suite now takes about 23 minutes.**
- **`admin@woodcalc.local`** also has the staff flag in the local database.
- **This branch now has its own worktree** at `~/woodcalc-quick-order`, with its own copy of the local database.
