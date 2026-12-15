# ELAM 2.6.6 catalogue and delivery installation

Prepared 15 December 2026 for the 2.6.5 source. The full owner pricing model is supplied separately as `ELAM-Launch-Pricing.xlsx`, `ELAM-Launch-Prices.csv` and `ELAM-Launch-Catalogue-Guide.md`; keep those business-cost files outside a public repository. The installable files contain customer prices and listing data only.

This package has not been applied to a live database or deployed by its author. Apply the source patch and SQL below, then finish the measured weights and capacity in admin.

## 1. Customer product prices

All products are prepared after ordering. Prices include the primary bottle and seal; delivery and outer packing are separate.

| Product | 200 g | 500 g | 1 kg |
|---|---:|---:|---:|
| Mixed Pickle | ₹89 | ₹179 | ₹329 |
| Lemon Pickle | ₹109 | ₹219 | ₹399 |
| Mango Pickle | ₹109 | ₹219 | ₹399 |
| Garlic Pickle | ₹129 | ₹279 | ₹519 |
| Lemon & Dates Pickle | ₹119 | ₹249 | ₹449 |
| Pineapple Pickle | ₹119 | ₹249 | ₹449 |
| Bitter Gourd Pickle | ₹119 | ₹249 | ₹449 |
| Kanthari & Nellikka in Brine | ₹109 | ₹219 | ₹399 |
| Mango in Brine | ₹109 | ₹219 | ₹399 |
| Beef Pickle | ₹279 | ₹649 | ₹1,249 |
| Choora Fish Pickle | ₹239 | ₹549 | ₹1,049 |
| Dates Pickle — tentative | ₹139 | ₹309 | ₹569 |


Plain Dates prices are provisional. Existing Dates prices stay unchanged; missing Dates sizes are inactive drafts pending the actual supplier quote. No shelf-life or storage value is invented.

## 2. Sizes and capacity

Every product has 200 g, 500 g and 1 kg sizes. New sizes are hidden with zero kitchen capacity and an unknown packed shipping weight. This allows accurate setup without inventing ready stock or unlimited production.

## 3. Existing payment configuration

No environment variable or Razorpay credential change is needed. The existing 2.6.5 diagnostics, verification, retries and Netlify scheduled functions are preserved. The source installer never executes SQL or calls a live service.

## 4. Suggested Kerala delivery profile

Suggested Speed Post Parcel Retail rates, within Kerala, based on the [India Post retail schedule](https://www.indiapost.gov.in/mail%26Parcel/mailproducts/domesticservices/speedpostparceldomestic) effective 1 August 2026 and applicable postal GST. Customer totals combine carrier, outer packing and handling. They are not India Post tariff claims.

| Packed shipping allowance up to | Carrier incl. GST | Packing and handling | Customer total |
|---|---:|---:|---:|
| 0.5 kg | ₹89.68 | ₹19.32 | ₹109.00 |
| 1 kg | ₹119.18 | ₹29.82 | ₹149.00 |
| 1.5 kg | ₹153.40 | ₹35.60 | ₹189.00 |
| 2 kg | ₹210.04 | ₹38.96 | ₹249.00 |
| 3 kg | ₹286.74 | ₹52.26 | ₹339.00 |
| 4 kg | ₹351.64 | ₹67.36 | ₹419.00 |
| 5 kg | ₹425.98 | ₹73.02 | ₹499.00 |

These rows are staged as unreviewed; existing delivery modes and PIN exceptions remain unchanged. Verify your actual parcel and activate the profile in Admin > Delivery rules.

## 5. Shipping weight

Use measured gross/volumetric chargeable shipping allowances, including the bottle, cap and suitable parcel packing. Net pickle weight is not shipping weight. Checkout sums the allowance for each unit; it does not calculate carton dimensions. Validate mixed orders as well as single jars before using the rate bands. The supplied profile covers 5 kg of packed/chargeable weight.

## 6. Listing data

The mixed-pickle ingredient list is transcribed from the supplied label. The shared oil-pickle recipe uses the owner-supplied main ingredient, spice base and jaggery where stated. Gingelly and sesame oil are one ingredient. Choora is retained as the common fish name. No ingredient order by quantity is asserted. Exact recipes for Kanthari & Nellikka in Brine and Mango in Brine remain blank until supplied; do not apply the oil-pickle recipe to them. Existing saved food information and photographs are retained.

## 7. What the patch and SQL change

- Preserve the existing branding, stylesheets, animations, Razorpay flow and Netlify scheduled functions.
- Change preparation wording to “Prepared to order”, which also fits brined products.
- Add the four missing preview variety names; private drafts do not become buyable preview products.
- Add optional weight-based delivery controls in the existing admin design.
- Allow an inactive draft size to have no shipping weight. An active size still requires a valid measured allowance.
- Calculate the same delivery-and-packing charge in both quote and placement.
- Add the launch catalogue once, under the inventory transaction lock. New products are unpublished; new sizes are inactive with zero capacity.
- Update prices on existing matching 200 g/500 g/1 kg sizes once, except existing Dates prices. Existing product IDs, photos, weights, stock, reservations, published states and order invoices are retained. Listed products switch to preparation after ordering.
- Hide active legacy sizes outside 200 g/500 g/1 kg without deleting their records. Existing order lines remain intact.
- Keep a private import receipt. Re-running the same catalogue file does not reset later price, stock or recipe edits.
- Stage suggested delivery rows without switching modes or opening delivery. Existing weight profiles remain untouched.

The SQL does not set a guessed dispatch time. Enter the preparation estimate your aunt can actually meet in each product's **Preparation time** field. Public listing and delivery copy should match that commitment.

## 8. Apply the source patch

The patch is built for **2.6.5 → 2.6.6**. It verifies file hashes and stops if one of its target files has a conflicting local edit. It does not overwrite `.env.local` or touch your live database. No additional npm dependency is introduced.

Download `ELAM-2.6.5-to-2.6.6-patch.zip` to Downloads, then:

```bash
cd ~/Downloads
unzip ELAM-2.6.5-to-2.6.6-patch.zip
cd ~/PROJECTS/ELAM
node -p "require('./package.json').version"
node ~/Downloads/ELAM-2.6.5-to-2.6.6-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.5-to-2.6.6-patch/apply-patch.mjs
npm ci
npm run check
```

Stop the local development server before the apply command. The installer keeps a source backup under `.elam-patch-backups`. If `--check` reports a conflict, preserve your local edit and merge the listed file; do not bypass the check or replace the entire project folder.

## 9. Apply the database files in this order

During the catalogue/delivery change, pause new ordering in Admin > Shop information. Existing payment and tracking records are retained.

In Supabase, open the correct project → **SQL Editor → New query**. Open each file in your editor, select all of its contents, paste them into a new query and run the **whole file**. Do not copy only the final `DO` block or a closing dollar-quote line.

1. `supabase/migrations/014_catalog_delivery.sql`
2. `supabase/seeds/20261215_launch_catalogue.sql`
3. `supabase/seeds/20261215_delivery_rates.sql`

The first file requires migrations 001–013 already applied. Your working Razorpay setup should already have them. Do not re-run the older `upgrade-to-2.5.2.sql` fingerprint helper after migration 014; it describes the older schema.

The migration's function replacements and table/constraint updates are intentional. The receipt and weight-rate tables have row-level security enabled and no public data grants. No orders or products are dropped. The catalogue file's final result should list the **36 target sizes**, their prices, draft state, weights and available capacity. Existing archived-handle/type collisions abort the transaction with a clear error; the import does not revive a deleted product.

If you already use `psql` and have a private PostgreSQL connection string in `ELAM_DATABASE_URL`, the equivalent commands are:

```bash
psql "$ELAM_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/migrations/014_catalog_delivery.sql
psql "$ELAM_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/seeds/20261215_launch_catalogue.sql
psql "$ELAM_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/seeds/20261215_delivery_rates.sql
```

`ELAM_DATABASE_URL` here means a PostgreSQL connection string, not your HTTPS `SUPABASE_URL`. The Supabase SQL-editor method does not require this command-line variable.

### Read-only verification query

```sql
select p.name, p.preparation, p.published,
       v.net_grams, v.price_paise / 100.0 as price_rupees,
       v.shipping_grams,
       v.stock_on_hand - v.reserved as available_capacity,
       v.active
from public.elam_products p
join public.elam_packs v on v.product_id = p.id
where p.deleted_at is null and v.deleted_at is null
order by p.name, v.net_grams;
```

## 10. Finish each product in the admin

Use the **updated 2.6.6 admin** for sections 10–11. For the simplest production sequence, complete the code push and Netlify deployment in section 12 now, leaving **Open ordering** off; then return here to finish products and delivery. Alternatively, start the patched local app with `npm run dev:local` and use its admin with the same Supabase project. The old deployed 2.6.5 admin will not show the new weight-band form.

Go to **Admin → Products**, open a product, and do the following for all three sizes:

1. Review the saved product name, ingredients and preparation. Supply the exact brine ingredients for the two brined products. Confirm the Dates supply quote and edit its proposed prices if needed.
2. Enter the real preparation/dispatch estimate. Storage and best-before fields remain optional in this UI; no invented values were added.
3. Under **Sizes, prices and capacity**, enter the measured packed shipping allowance for 200 g, 500 g and 1 kg. Keep net weights at **200**, **500**, **1000**.
4. Add only the preparation capacity you and your aunt have agreed. Use **Units to add or subtract**, a truthful reason such as “Approved capacity for this week's orders”, then **Record stock change**.
5. Tick **This size can be ordered** and **Save size**.
6. Add actual photographs when available; the supplied label photo was used as ingredient evidence, not as a catalogue product photograph.
7. Click **Publish after review** when the listing and enabled sizes are ready.

For prepared-to-order items, “stock” is a capacity counter, not a claim that bottles are already cooked. A paid order consumes its slots. An unpaid reservation temporarily holds them; expiry/cancellation releases the hold. Capacity does not replenish automatically. Allocate 200 g/500 g/1 kg slots together so their total demand stays within what the kitchen can make. Do not use 999 or another fictitious unlimited number.

## 11. Activate the delivery profile

Go to **Admin → Delivery rules**:

1. Locate **Delivery and packing by weight**. The optional SQL has prefilled seven unreviewed bands, unless you already had a saved profile.
2. Confirm the service and your actual packing costs. The carrier column includes GST; the other column includes outer packing and handling. Compare the totals to section 4.
3. Set the maximum packed order weight to **5 kg** for the supplied profile.
4. Inspect all **PIN exceptions**. An enabled exception replaces the whole weight-based charge even for a heavy order. Delete an obsolete exception only if you want that PIN to use the normal Kerala bands; keep genuine closures.
5. Tick the verification box and click **Save and use weight bands**. This is the action that activates the profile.
6. Do not submit the separate **Flat rate** form afterwards unless you intend to switch back to a flat charge.

The older flat settings are deliberately not changed merely by running SQL. That prevents a proposed tariff from becoming live before you have checked your actual bottles and postal service.

## 12. Publish the code to Netlify and reopen ordering

Review and commit the changed source and SQL files; do not commit private environment files or a full project backup.

```bash
git status --short
git add src scripts/generate-launch-catalogue.mjs tests supabase/migrations/014_catalog_delivery.sql supabase/seeds docs/catalogue README.md RELEASE-NOTES.md RELEASE.txt package.json package-lock.json
git diff --cached --stat
git commit -m "Add launch catalogue and weight-based delivery"
git push
```

Keep the current Netlify build command `npm run build`, publish directory `.next`, private Supabase/Razorpay environment variables and scheduled-maintenance settings. This patch requires no Test/Live switch or new payment credentials. Wait for the production deploy to finish and confirm `/version` shows **2.6.6**.

Then reopen **Open ordering** after the products, capacities and delivery profile are ready. On the deployed site, inspect one product's three size options on phone and desktop, add two different sizes to the bag and confirm the quote matches their current prices plus the correct combined delivery band. This can be checked before pressing the payment button; a new real charge is not required to inspect catalogue and shipping totals.

Product prices shown in an older saved order remain its original invoice prices. New cart/checkout quotes use the new catalogue. Do not edit an old order invoice directly to force it to the current price.



## Verification completed for this package

TypeScript, the production build, 205 automated checks, 23 existing payment/checkout HTTP groups and 5 new catalogue/admin HTTP groups passed in an isolated environment. The patch installer also passed apply/rerun/conflict and environment-file preservation checks. The saved workbook and all 36 price points were verified.

A real browser layout pass could not run: the browser payload was missing and its download returned HTTP 403. Responsive screenshots and visual interactions are therefore unverified for this release. After deployment, review the new admin rows and product-size controls on desktop and your phone. No stylesheet was changed. No live order, payment or Supabase database was used in these tests.
