# ELAM 2.1.1 → 2.2.0 patch

This patch applies to the exact 2.1.1 source in the supplied `ELAM-Pantry-UPI.zip`. It does not include credentials, customer records, dependencies or build output. The database changes are separate SQL files; the installer does not connect to Supabase.

## 1. Apply the source patch

Stop the development server with **Ctrl+C**. Extract `ELAM-2.1.1-to-2.2.0-patch.zip` in Downloads. Keep the extracted patch folder separate from your project.

Open a terminal in your existing ELAM project — the folder containing `package.json` — and run:

```sh
node ~/Downloads/ELAM-2.1.1-to-2.2.0-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.1.1-to-2.2.0-patch/apply-patch.mjs
```

Change the path to `apply-patch.mjs` if you extracted it elsewhere. In Windows PowerShell, the equivalent is `node "$HOME\Downloads\ELAM-2.1.1-to-2.2.0-patch\apply-patch.mjs" --check`, followed by the same command without `--check`. You can also run from any directory with `--project "/full/path/to/ELAM-Pantry-UPI"`.

The installer checks every affected file before writing anything. It refuses a mismatched file instead of overwriting local edits. Stop if it reports a conflict: use the supplied unified diff for a careful merge, or provide the updated project for a matching patch. Do not use an old patch after changing the affected files without checking it.

Before applying, the installer makes a dated backup of changed existing files under `.elam-patch-backups/` in your project. `.env.local`, uploaded media and your live database are not copied or altered by it. It preserves extra unrelated files. A second run detects an already-applied patch. This is a source backup; it is not a database backup.

## 2. Apply the two new migrations

Use the same Supabase project as before. Take a database backup, then open **Supabase Dashboard → SQL Editor → New query**.

1. Open `supabase/migrations/007_weights_and_catalogue.sql` in your updated project, paste its complete contents into a new query, and Run it once. Confirm success.
2. Open `supabase/migrations/008_community_deletions.sql`, paste its complete contents into another new query, and Run it once. Confirm success.

Apply them in that order. Do **not** rerun migrations 001–006 on an existing 2.1.1 database. In particular, 006 pauses older products and delivery. Each new migration is transactional and intended to run once; do not rerun a migration whose successful result you already have. If a migration reports an error, keep the server stopped and inspect that result before proceeding.

Migration 007 keeps product/size IDs, stock, orders, reservations, photographs, postage and existing ordering switches. It converts current size labels from their stored grams and adds a configurable parcel allowance, initially the existing 5 kg. Duplicate legacy weights are preserved but paused for review. Migration 008 adds confirmed community removal with private audit and consent records retained.

## 3. Check and restart

No dependencies changed. With the existing dependencies installed:

```sh
npm run check
npm run dev:local
```

If dependencies are not installed, run `npm ci` first. Open **http://127.0.0.1:3107/version**; it should say **ELAM Pantry 2.2.0**. Then open **http://127.0.0.1:3107/admin**. The local launcher prints the served folder, version and port.

For a hosted installation, set environment values in the hosting dashboard and rebuild/restart using its normal deployment process. Updating local files does not change a hosted website.

## 4. Open ordering

Open **Admin → Shop information**, or **http://127.0.0.1:3107/admin?tab=business**.

- Set `ENABLE_CHECKOUT=true` in `.env.local`, then restart the server. Keep your existing Supabase and bag-signing values.
- Complete the public business details. Configure the real merchant UPI ID and payee name privately if not already set.
- In **Delivery rules**, set postage and open Kerala delivery.
- Tick **Open ordering** and click **Save shop information**.

The new checklist shows exactly which of these setup checks are still blocking ordering. The customer still needs a published product, an active size with stock and a supported PIN. An open shop cannot make an unpublished or out-of-stock size purchasable. The patch does not automatically turn on ordering or change merchant credentials.

## 5. Add sizes by weight

Open a product under **Admin → Products**. Under **Add size**, enter:

| Desired size | Pickle weight | Weight unit | Customer label |
| --- | ---: | --- | --- |
| 200 grams | 200 | Grams (g) | 200 g |
| 1 kilogram | 1 | Kilograms (kg) | 1 kg |
| 5 kilograms | 5 | Kilograms (kg) | 5 kg |

Enter the actual packed parcel weight separately in grams, plus the price for that size. Add the size, add stock, tick **This size can be ordered**, and **Save size**. Existing stored net weights become the visible labels; no arbitrary pack name is required. Check that old gram values are correct. A size used in past orders has a fixed weight; create a new size to sell a different weight.

For a 5 kg contents pack weighing 5.5 kg with its container and packaging, enter **5500** as packed weight. In **Delivery rules**, choose a maximum packed order weight of at least **5.5 kg** and review postage for that allowance. The system supports a limit up to **10 kg** and **10 packs**, but your existing **5 kg** allowance remains until you change it. Quantity multiplies the complete pack weight and price; two 1 kg packs are two stock units.

## 6. Use deletion controls

- Product editor: **Delete this size**, **Delete product**, and **Delete photo**.
- Gallery & reviews: Delete gallery entries, reviews and invitations.
- Delivery rules: Delete a PIN exception to return to the normal Kerala rules, or delete an incorrect PIN from the directory to stop delivery to it.

Confirm each deletion before submitting. Catalogue and community deletion removes content from public and management screens, retaining records needed by existing orders, inventory, audit and review consent. Existing payments and order history stay available. Deleting a product removes all its sizes from sale; deleting the last active size makes the product a draft. An old customer bag cannot buy a deleted size, but the item can still be removed from the bag.

## Verification and limits

See `docs/verification.md` for the checks run on this release. Automated database tests execute the SQL locally. Fixture-backed HTTP checks exercise the actual application routes and rendered HTML. These do not verify hosted Supabase, actual mobile browser interaction, real UPI transfers, postage or dispatch. Run a small order in your own environment before taking customer orders.
