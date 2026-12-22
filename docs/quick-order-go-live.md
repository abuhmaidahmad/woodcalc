# Quick Order — going live

A checklist for putting Quick Order into production. Nothing here has been done yet. Follow it in order, and only when you choose to; none of it is automated.

Today the backend is on Railway (Django; `woodcalc_backend/Procfile` runs `migrate` and then gunicorn). The frontend is on Vercel. A push to `main` deploys both at the same time.

## 0. Before you start

- `feature/quick-order` is reviewed, and the full test suites pass:
  - backend: `python manage.py test`
  - frontend: `npx vitest run`, where the 4 machining tests that already fail on `main` are expected to fail.
- The committed engine bundle is current: `npx vitest run src/features/quick_order/engineBundle.test.js` passes. If it doesn't, run `npm run build:engine` and commit the result.
- **Production uses PostgreSQL**, and the Quick Order migrations have only been run on SQLite so far. Run them once against a copy of production first, either a Railway database fork or a local Postgres restored from a backup:

  ```bash
  cd woodcalc_backend && DATABASE_URL=postgres://… python manage.py migrate
  ```

- Take a fresh backup of the production database.

## 1. Add Node to the Railway backend

Sending a Quick Order and every factory edit to its cut list run the pricing engine (`crm/engine/quick_order_engine.mjs`) with Node on the server. Without Node, sends fail with "Node.js is not installed on the server". The rest of the app keeps working.

1. In Railway, open the backend service, then **Settings → Build**, and check which **builder** it uses. There is no `railway.json` or `nixpacks.toml` in the repo, so it auto-detects Python from `requirements.txt`.
2. Add Node 22 or newer (local testing used Node 24):
   - **Railpack** (Railway's current default): add the service variable `RAILPACK_PACKAGES=node@22`. If the service already has this variable, append `node@22` to it.
   - **Nixpacks**: add the service variable `NIXPACKS_PKGS=nodejs_22`. Or commit a `woodcalc_backend/nixpacks.toml` containing:

     ```toml
     [phases.setup]
     nixPkgs = ["...", "nodejs_22"]
     ```

     The `"..."` keeps the Python packages Nixpacks detects on its own.
   - **Dockerfile** (if you switch to one later): install Node in the image.
3. Optional: if `node` won't be on the `PATH`, set `QUICK_ORDER_NODE=/path/to/node`.
4. Nothing to `npm install` on the server: the bundle includes everything it needs.
5. After the deploy, open a shell on the service (`railway shell`, or `railway ssh` on newer CLI versions) and run:

   ```bash
   python manage.py check_quick_order_engine
   ```

   It should end with `Quick Order engine <version> OK`. If it doesn't, it says why (no Node, missing bundle, or a version mismatch).

Every send and factory edit starts one short Node process (well under a second, roughly 50–100 MB while it runs). The engine is stopped after 60 s; gunicorn's own timeout is 120 s.

## 2. Deploy order: backend first

The frontend calls endpoints that only the new backend has: `engine-inputs`, `send`, `bom-edit`, and the stale-job check on cutting exports. So the backend has to be live and checked before the frontend changes.

1. **Hold the Vercel deploy.** Merging to `main` would start both deploys together. Before you merge, stop Vercel from building `main` for now, for example with the project's **Ignored Build Step** (Project Settings → Git) or by pausing deployments. Note what you changed, so you can undo it in step 4.
2. **Merge to `main`.** Railway builds the backend, with Node from step 1. The `Procfile` runs the migrations (section 3) before gunicorn starts.
3. **Check the backend:**
   - the Railway deploy is healthy;
   - `python manage.py check_quick_order_engine` passes on it;
   - the old frontend still works against the new backend, for example by opening the dashboard and the production board.
4. **Release the frontend.** Undo the hold from step 1 and redeploy `main` on Vercel.
5. **Hard-refresh the app.** Pages opened before the update send an outdated engine version, and the server answers "WoodCalc was updated… refresh the page" instead of failing on price.

Quick Order stays off for every company until section 5. So between steps 2 and 4 nobody can reach a Quick Order screen.

**Rolling back:** redeploy the previous backend and frontend. The migrations only add things (section 3), so the previous code runs fine on the migrated database and nothing needs undoing.

## 3. Migrations

`migrate` runs automatically on start (the `Procfile`). They only add things; no existing rows are changed:

| Migration | Adds |
|---|---|
| `tenants/0012_company_features` | `CompanySettings.features` (JSON, default `{}`): the per-company feature flags. |
| `crm/0019_quick_order` | `QuickOrder`, `QuickOrderLine`, `QuickOrderLineAccessory`. |
| `manufacturing/0011_workorder_source_bom` | `WorkOrder.source` (blank for existing work orders), `WorkOrder.bom_pieces`, `BomEditLog`. |

You can check that they all applied with `python manage.py showmigrations crm manufacturing tenants`.

## 4. Grant `production.edit_bom`

Factory users need this permission to edit a Quick Order work order's cut list (size, material, add and remove pieces). Owners and admins already have it. Field roles (field manager, installer, driver) and auditors never get it.

- As the company's owner or an admin, open **Settings → Team & Permissions**. Tick **Edit Quick Order cut lists in the factory** for each factory member who should edit cut lists.
- Leave **sales.view_costs** off for factory staff unless they should see costs. With it off, the cut list editor shows no cost figures.

## 5. Turn Quick Order on for Demadera

Only platform staff (`is_staff`) can do this.

1. Sign in with the platform staff account and open **Admin → Companies → Demadera**.
2. Under the company's features, switch **Quick Order** on. This only sets `features.quick_order = true` for Demadera; no other company changes.
3. Check as a Demadera user:
   - the Dashboard shows the Quick Order card;
   - a test order prices, sends and creates its work order;
   - the factory sees the cut list editor on the production board.
4. Tell the team:
   - materials with no price are quoted at the default rate, so a cost user has to confirm them when sending and sales users are told to ask an admin;
   - re-run the cutting optimizer after factory edits. Old jobs are marked "Cut list changed since this job — run again", and exporting one needs a confirmation.

To turn it off again, switch the same toggle off. Existing orders and work orders stay as they are.

## 6. Afterwards

- After any change to pricing or cabinet code, run `npm run build:engine` and commit the bundle together with its version file. `npx vitest run src/features/quick_order/engineBundle.test.js` catches a bundle you forgot to rebuild. CI doesn't run vitest (`.github/workflows/checks.yml` only builds the frontend and runs four backend apps), so run it yourself or add it to CI.
- Cost hiding is still done in the interface only. Sales users' API responses include the order's rates and margin. Full server-side hiding is a separate task.
