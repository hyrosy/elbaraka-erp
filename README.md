# Elbaraka Operations

Operations app for Elbaraka Epices, a spice manufacturer and distributor in Morocco: materials and recipes, finished products, client orders, production, delivery notes, driver memos, invoices and payments.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.examples` to `.env.local` and fill in your Supabase project URL, publishable key, and server-only secret key. Never use `NEXT_PUBLIC_` for the secret key.
3. Start the application with `npm run dev`.

Everything is database-backed (Supabase/Postgres). There is no browser-only preview mode: without Supabase configuration `/staff` redirects to the login page with a configuration error. Sign-in uses cookie-backed Auth and every staff API resolves the caller's active workspace membership and role server-side.

The locale defaults to English and supports Arabic with right-to-left layout. Currency defaults to Moroccan dirham (MAD). These are interface defaults; confirm tax, invoice numbering, accounting, and legal document requirements with your Moroccan accountant before using invoices commercially.

## Running for several devices

`npm run dev` is tied to the terminal that started it: when that terminal or editor session closes (for example when you reconnect from another device), the server stops and the forwarded port goes dead. Two `next dev` processes on the same folder also fight over `.next`, and each uses ~1 GB of memory, so a low-memory machine may kill one of them.

For phones, tablets and other people, run the production build as a detached service instead:

- `npm run serve`: build if needed and start on `0.0.0.0:3000`, detached from the terminal (logs in `.run/server.log`).
- `npm run serve:restart` after code changes, `npm run serve:stop`, `npm run serve:status`, `npm run serve:logs`.
- Stop any `next dev` on the same port first; set `PORT=3100` to use another port.
- In a Codespace, other devices must be signed in to GitHub, or you can make the port public from the Ports panel (anyone with the link can then reach the app, so stop it when done).

For development with hot reload, use `npm run dev:lan` (listens on all interfaces; other origins are allowed in `next.config.ts`).

## Shared UI components

The app uses a customized shadcn/ui component set built on Tailwind CSS and Radix UI. Shared primitives live in [`src/components/ui`](src/components/ui), with brand color tokens in `src/app/globals.css` and component aliases in `components.json`. Reuse these primitives for buttons, fields, selects, dialogs, tables, badges, and cards instead of adding new global selectors or one-off controls. `globals.css` holds design tokens only (colors, radii, font sizes, shadows); use semantic utilities such as `bg-card`, `text-muted-foreground`, `border-border` and `text-caption` instead of hex values, and do not add component CSS or global selectors.

## Supabase database

Apply the migrations in `supabase/migrations` in order (back up first). They create the canonical `erp_*` and `inventory_*` tables and all transactional functions (stock is an append-only movement ledger; documents are created through `security definer` RPCs that check the caller's role).

- `20261105000100_driver_workflow_prices_labels.sql` adds the `label` material type, EAN on pack sizes, the per-client price list, driver permissions, memo deliveries and the one-step "deliver, invoice and collect payment" function.
- `20261105000300_recipe_directory_production_link.sql` adds the recipe directory (reusable formulas) and links production batches to the orders they were planned for.
- Apply all three before deploying the matching app version: the app reads the new `ean` and `for_order_ids` columns.
- `20261105000200_drop_legacy_tables.sql` is **destructive**: it drops the original prototype tables (`clients`, `products`, `order_notes`, `order_note_items`, `invoices`, `invoice_items`), which the app no longer reads. Run it only after backing up and confirming nothing in them is needed.
- `erp_workspaces.default_tax_rate_percent` (default 0) is the tax rate applied to invoices a driver issues. Set it with your accountant's guidance, for example `update erp_workspaces set default_tax_rate_percent = 20 where code = '...'`.

Demo fixtures (`supabase/seed.sql`, `supabase/demo_data/`) are optional and only target the demo/`UXDEMO` data; never treat them as business records.

After the first confirmed Auth user exists, run `supabase/bootstrap_first_manager.sql` (replace the example email) and optionally `supabase/catalog_seed.sql` for the Arabic product list. Managers invite purchasing and delivery users at `/staff/access`.

## Roles

- Manager: everything, including users, prices, orders, production and finance.
- Purchasing: catalog, inventory, recipes, suppliers, purchase orders and production.
- Delivery (driver): sees the orders assigned to them; writes memos; creates delivery notes for their own orders; delivers, invoices and takes payment; adds credits and returns on their own invoices. Scope is enforced in the database functions, not only in the UI.

## Auth setup

1. Back up the project, review the SQL, and apply the inventory, demo workspace, membership, and product-catalog migrations. The legacy tables are not migrated into the catalog.
2. Enable email/password sign-in and email confirmations in Supabase Auth. Set the Site URL and allowed redirect URL to `NEXT_PUBLIC_APP_URL` plus `/auth/confirm`.
3. In the Supabase Dashboard, create the first auth user and confirm its email. Then run `supabase/bootstrap_first_manager.sql` in the SQL Editor after replacing its example email with that user's confirmed email. The script grants the manager role in the private Elbaraka workspace and refuses to run if a workspace manager already exists. Run `supabase/catalog_seed.sql` to add the Arabic catalog list.
4. In Auth > Email Templates, set Confirmation and Invite templates using `supabase/templates/confirmation.html` and `supabase/templates/invitation.html`; use the provided subjects in `supabase/config.toml`. Hosted-project dashboard templates are not changed by local config files.
5. Sign in at `/login`. Configured Supabase sessions open the database-backed catalog at `/admin/catalog`. The manager can invite purchasing, delivery, or additional managers from `/admin/users`.

Server-side APIs use `SUPABASE_SECRET_KEY` (or the legacy server-only `SUPABASE_SERVICE_ROLE_KEY` fallback) for privileged operations and shared Postgres-backed rate limits. This key is never sent to the browser. Do not deploy with the example value. Apply the `distributed_api_rate_limits` migration before deploying these changes.

The public customer-invitation validator also requires `RATE_LIMIT_TRUSTED_IP_HEADER`. Set it to a supported header that your hosting proxy overwrites with the actual client IP (for example, `x-forwarded-for` on Vercel or `cf-connecting-ip` behind Cloudflare). Do not set it to a header that clients can supply unchanged; invite validation fails closed with `503` if the trusted header or a valid client IP is unavailable.

## Client store map

The authenticated client directory includes a Mapbox map view. Managers can enter each store's latitude and longitude in its record; both values must be present and within geographic ranges. Addresses are not geocoded or sent to Mapbox. The map uses only active clients with saved coordinates.

To display tiles, set `MAPBOX_PUBLIC_ACCESS_TOKEN` in `.env.local` to a restricted Mapbox public token (`pk.*`), allow only the application's required origins and map style/tiles, and restart the app. The authenticated server endpoint only returns tokens beginning with `pk.`; never configure a secret-scope token. Mapbox receives normal tile requests for the map's visible area, but addresses are not sent for geocoding and client marker records are not uploaded as a dataset.

## Main workflows

1. **Materials**: raw materials and blends are stocked in grams; packaging and labels are stocked by each. Add them in Inventory.
2. **Recipes**: a recipe lists what is consumed to make a blend (spices) or a packed product (blend or spice + packaging + label). Versions are immutable once approved.
3. **Products**: categories, products and pack sizes (weight, SKU, EAN, price) in Catalog; each pack size is linked to a finished-goods stock item. Clients order these products on the home page.
4. **Orders and production**: orders reserve finished stock when confirmed; shortages show what must be produced and which materials are missing. Production orders consume recipe components and add finished stock.
5. **Delivery**: a delivery note takes all remaining order lines or only the lines and quantities you choose; the rest stays on the order for another note.
6. **Driver memo**: a driver writes a memo (client, products, quantities). Prices are suggested from what that client paid before (the latest invoiced or manually set price), then from the list price. A memo is an on-the-spot order plus a dispatched delivery note.
7. **Deliver and invoice**: at the door the driver enters anything not delivered (it returns to the order for a later delivery), fixes prices, issues the invoice and records payment (paid, part paid or unpaid) in one step.
8. **Pricing**: a product's *base price* (set on its pack size) is what new clients pay. Materials have a *purchase price*: enter it when creating the item or update it in Market prices (purchase orders also record it). A product's cost is calculated from its approved recipe (materials, packaging, labels, blends), so margin = price - cost. Each invoice stores the price a client paid, and that client price is suggested on the next memo and used on their next order; managers can also set or reset a client's price in Market prices > Margins > product (with margin per client and what each client was invoiced over the last 90 days).
9. **Recipe directory**: save reusable formulas in Recipes and apply one to a blend or product to start its draft recipe.
10. **Production for orders**: the shortages panel (Purchasing) can plan a production batch for the missing quantity; the batch shows which orders it was planned for.
11. **Client workspace**: selecting a client on the map opens their orders, delivery notes (dispatch, deliver and invoice, fail) and invoices (payments, credits), plus a New memo button.
12. **After the invoice**: invoices are not edited in place. Corrections are credit adjustments (return credit, discount, correction, refund) and returns, and payments can be added at any time.

See [the enterprise workplan](docs/enterprise-workplan.md) for the phased production architecture and data migration safeguards.
