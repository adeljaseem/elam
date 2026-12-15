# ELAM 2.6.6 — finish setup with the revised prices

Prepared 16 December 2026 for the code patch you already installed.

## Where you are now

Your attached terminal log confirms the 2.6.5 → 2.6.6 patch applied successfully, dependency installation completed, all 205 tests passed, and the production build finished. The installer explicitly says it did not change the database. No Supabase SQL run or Netlify deployment appears in that log.

Do not reinstall the application patch. Continue below. The revised price table in this guide supersedes the earlier launch price table. The revised financial model changes your customer prices and private settlement calculation; it does not require a new checkout integration or an extra customer fee.

## 1. Download and extract this setup bundle

Download the ZIP to Downloads, then run:

```bash
cd ~/Downloads
unzip ELAM-2.6.6-Revised-Setup.zip
```

The extracted folder contains the three original database files, the new prices-only SQL, and this guide. It contains no application installer and no environment values. The original three SQL files are identical to those in your installed 2.6.6 patch.

Copy only the new price SQL and guide into your existing project so they can be committed:

```bash
cd ~/PROJECTS/ELAM
cp ~/Downloads/ELAM-2.6.6-Revised-Setup/supabase/seeds/20261216_revised_prices.sql supabase/seeds/20261216_revised_prices.sql
cp ~/Downloads/ELAM-2.6.6-Revised-Setup/README-FIRST.md docs/catalogue/revised-setup.md
node -p "require('./package.json').version"
```

The version should remain **2.6.6**. This is a database-price revision, not another application version.

## 2. Pause new ordering

On the currently deployed ELAM site, go to **Admin → Shop information**, turn off **Open ordering**, and save. Keep it off while the database, deployment and product setup are being completed.

## 3. Run the four SQL files in this exact order

Open Supabase and select the **ELAM** project. Check the project name in the header before opening SQL Editor. The selected database must be the one used by ELAM's production Supabase environment.

For each file below: open the file in your editor, select its entire contents, paste into a new Supabase SQL Editor query, and run the entire query. Check that it succeeds before continuing. Do not run a selected fragment, combine files inside another DO block, or paste Markdown code fences.

| Order | Project file | Purpose |
|---|---|---|
| 1 | `supabase/migrations/014_catalog_delivery.sql` | Add the new delivery-band and draft packed-weight support. |
| 2 | `supabase/seeds/20261215_launch_catalogue.sql` | Create the 12 products and their three target sizes. This original seed initially uses the earlier prices. |
| 3 | `supabase/seeds/20261215_delivery_rates.sql` | Stage the suggested Kerala delivery and packing bands for review. |
| 4 | `supabase/seeds/20261216_revised_prices.sql` | Apply the revised customer prices that support the new settlement proposal. |

You can open the same paths inside the extracted setup bundle; the contents match the project files. The first three are also already present in your project from the installed patch.

This sequence assumes the existing working ELAM database already has migrations 001–013. Do not rerun those old migrations or the older 2.5.2 fingerprint-based upgrade helper as part of this setup. If a prerequisite or custom-price conflict is reported, stop at that failed file and keep the exact error. Do not delete the guard or guess at missing SQL.

A local build or test run does not apply these SQL files to the live Supabase project.

### What the new fourth file does

It updates current catalogue prices only and records a private one-time receipt. It keeps product and pack IDs, photos, ingredients, preparation, stock, reservations, packed weights, publication settings and existing order invoices intact. It does not create a platform-fee checkout charge or split payments automatically.

The script checks for the expected original or revised price before updating a quoted product. An unexpected manual price causes the whole price transaction to roll back. Re-running a successfully applied revision does not undo subsequent admin price edits.

Dates is still provisional: only untouched draft sizes created by the original catalogue import receive the new tentative prices. An existing or configured Dates listing is preserved for manual review.

The fourth file does not publish any product or open ordering. New draft sizes still have no measured packed weights or preparation capacity.

## 4. Check the SQL result

For a fresh catalogue import, expect the 36 target sizes. Check these recognizable values first:

| Product and size | Revised price |
|---|---:|
| Mixed Pickle, 500 g | ₹189 |
| Beef Pickle, 500 g | ₹749 |
| Beef Pickle, 1 kg | ₹1,449 |
| Choora Fish Pickle, 1 kg | ₹1,179 |

Dates may be reported as preserved rather than changed when it already existed or was configured separately. Its supplier quote is not confirmed; review it before publication.

## 5. Commit and deploy the code you already installed

The database changes have been run separately in Supabase. Committing SQL files merely records them in Git; a normal Git push does not run these SQL files automatically.

Review and push the installed patch plus the new SQL and guide from the branch connected to Netlify (main in your setup):

```bash
cd ~/PROJECTS/ELAM
git status --short
git branch --show-current
git add src scripts/generate-launch-catalogue.mjs tests supabase/migrations/014_catalog_delivery.sql supabase/seeds docs/catalogue README.md RELEASE-NOTES.md RELEASE.txt package.json package-lock.json
git diff --cached --stat
git commit -m "Add launch catalogue and revised pricing"
git push
```

If the earlier patch was already committed, Git will stage only remaining changes. If Git says there is nothing to commit, check that the latest commit is pushed before continuing. Keep private cost workbooks and environment files out of the repository.

Wait for Netlify's production deploy to finish, then open `/version` and confirm **2.6.6**. Use the updated deployed admin for the following steps; the older application will not show the new weight-band form.

There is no need to change working live Razorpay keys, Supabase keys or payment mode for this price revision. Keep the existing Netlify build command and deployment configuration. You already completed `npm ci` and `npm run check` successfully; you do not need to repeat them merely to apply SQL.

## 6. Finish the products in the updated admin

Go to **Admin → Products**, open each product, and review the three sizes.

1. Review the name, recipe, allergen information and actual preparation time. Enter the exact brine recipes for the two brined products. Confirm the Dates supply quote before publishing it.
2. Confirm the 200 g, 500 g and 1 kg prices against the table below.
3. For each size, enter the **Measured packed weight (g)**. This includes the filled container and its appropriate shipping-packaging allowance. Net food weight alone is not shipping weight.
4. Save the size while it remains hidden if you are still setting it up.
5. Under **Units to add or subtract**, add only the preparation capacity agreed with your aunt, enter the reason, and click **Record stock change**.
6. Tick **This size can be ordered** and click **Save size** when the weight, price and capacity are ready.
7. Add real product photos when available and click **Publish after review** once the listing is ready.

For prepared-to-order products, the capacity counter represents how many packs the kitchen can fulfil. It does not mean the food has already been prepared. Allocate capacity across all three sizes together; ten 1 kg packs require much more production than ten 200 g packs. Paid orders consume capacity and it does not replenish itself automatically.

Storage and shelf-life fields remain optional in the current admin. The import does not invent those values.

## 7. Review and activate delivery bands

Go to **Admin → Delivery rules → Delivery and packing by weight**.

The suggested combined customer charges staged by the SQL are:

| Maximum chargeable packed weight | Delivery and outer packing |
|---|---:|
| 500 g | ₹109 |
| 1 kg | ₹149 |
| 1.5 kg | ₹189 |
| 2 kg | ₹249 |
| 3 kg | ₹339 |
| 4 kg | ₹419 |
| 5 kg | ₹499 |

These are the previously proposed ELAM charges, not a new verified postal quote. Review the actual service, tax-inclusive postage, packing cost and parcel dimensions before activation. The carrier column and the outer-packing/handling column add to the customer charge; do not type the combined amount into both columns.

Set the maximum packed order weight to **5 kg** for the supplied profile. Review every **PIN exception**: an old PIN-specific ₹20 price can override the whole weight-band charge even for a heavy parcel. Delete an obsolete price exception only when that PIN should return to the normal Kerala bands; retain genuine closures.

Tick the review checkbox and click **Save and use weight bands**. Do not then save the separate flat-rate form unless you intend to return to flat pricing.

Checkout sums the configured packed shipping allowances and applies one matching band per order. The app does not calculate carton volumetric weight or query India Post live. The supplied profile is for Kerala and does not open other states.

## 8. Reopen ordering and inspect the deployed flow

When the product listings, measured weights, capacity and delivery profile are ready, turn **Open ordering** back on in Shop information.

On your actual phone and a desktop:

- Open a published product and change between all three sizes.
- Confirm the price changes correctly.
- Add two different sizes to the bag.
- Enter a serviceable Kerala PIN and check the delivery quote.
- Confirm the total is the products plus one combined delivery-and-packing charge.
- Confirm there is no additional 5% platform charge at checkout.

This inspection can stop before payment. An old saved order keeps its original invoice; inspect a new bag/quote for the revised catalogue prices.

## 9. Use the revised private settlement plan

ELAM's proposed 5% platform and marketing share is already included in the product price. Calculate it on product revenue after discounts and refunds, excluding delivery and product tax. Treat 5% as the total cap for ELAM's platform and marketing deduction. It is a private settlement rule, not a new environment variable, a Supabase commission setting, or an automatic Razorpay split.

Use the revised **ELAM-Pricing-and-Settlement.xlsx** workbook from the previous response. It shows the maker's remaining proceeds after agreed actual costs, reimbursements to the person who paid them, and transparent reserves. Product tax and actual expenses must be entered accurately. The maker's proceeds are before her production costs.

## Revised customer prices

| Product | 200 g | 500 g | 1 kg |
|---|---:|---:|---:|
| Mixed Pickle | ₹89 | ₹189 | ₹349 |
| Lemon Pickle | ₹109 | ₹219 | ₹419 |
| Mango Pickle | ₹109 | ₹219 | ₹419 |
| Garlic Pickle | ₹129 | ₹289 | ₹549 |
| Lemon & Dates Pickle | ₹119 | ₹259 | ₹479 |
| Pineapple Pickle | ₹119 | ₹259 | ₹479 |
| Bitter Gourd Pickle | ₹119 | ₹259 | ₹479 |
| Kanthari & Nellikka in Brine | ₹109 | ₹219 | ₹419 |
| Mango in Brine | ₹109 | ₹219 | ₹419 |
| Beef Pickle | ₹319 | ₹749 | ₹1,449 |
| Choora Fish Pickle | ₹259 | ₹599 | ₹1,179 |
| Dates Pickle — provisional | ₹149 | ₹319 | ₹619 |

## Important practical distinctions

- Applying the Node patch changes source files; running SQL changes the selected Supabase database; pushing Git deploys code through Netlify. These are separate actions.
- The original catalogue seed is a one-time import. Re-running it alone does not apply this revised price plan.
- The new price SQL is also one-time. Future individual price changes belong in Admin.
- No live Supabase database, customer order or bank payment was modified while preparing this setup package.

## Verification of this setup bundle

The new price SQL passed 13 focused PostgreSQL tests against the actual ELAM migrations 001–014 and the original catalogue and delivery seeds. These checked all 36 prices, transaction rollback, preserved historic orders and stock reservations, repeat runs after later admin edits, Dates exceptions and unchanged private receipt permissions. All 36 proposed prices also match the revised settlement workbook.

The three original SQL files were compared byte for byte with the installed 2.6.6 patch. This setup bundle does not change application code. These checks were isolated; they do not apply SQL to your Supabase project or replace the short desktop/phone check after deployment. The detailed report and optional test source are included under verification and beside the new SQL. You do not need to run the optional test to follow the setup steps.
