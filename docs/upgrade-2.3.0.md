# Upgrade ELAM to 2.3.0

Edition 2.3.0 adds the approved lemon logo and plum-and-peach visual identity, a new homepage layout, and matching customer and admin styling. Existing URLs, product and order data, Supabase integration, manual UPI payment confirmation and ordering controls remain in place.

There are **no new database migrations after 008** in this release. The update does not enable ordering, change merchant details or deploy a hosted website.

## Option A: use the complete project

This is the simplest route if you want the complete modified website.

1. Stop the current development server with **Ctrl+C**. Keep the existing project folder as a backup.
2. Extract the complete 2.3.0 ZIP into a **new** folder. Open the folder containing `package.json` and `README.md`.
3. Copy your current `.env.local` into that new folder privately. Keep the same Supabase project, merchant values and `ELAM_BAG_SECRET`. Do not generate a new signing secret as part of this visual update.
4. Check the database guidance below. If migrations 001–008 already ran, skip SQL.
5. With Node.js **22.16 or newer**, run:

   ```sh
   npm ci
   npm run check
   npm run dev:local
   ```

6. Open **http://127.0.0.1:3107/version**. It must show **2.3.0**. Open the homepage and `/admin` in the same server.

The shared source archive does not contain `.env.local`, live keys, customer records, installed dependencies or build output. Product and gallery uploads remain in your existing Supabase storage.

For a completely new installation, start with `.env.example` and follow the README setup instructions. Keep ordering closed until the real business, product, payment and delivery settings are ready.

## Option B: apply the 2.2.0 → 2.3.0 patch

The optional patch is for the supplied **2.2.0 source version**. It must not be applied directly to 2.1.1 or to files with conflicting local modifications.

Stop the development server. Extract `ELAM-2.2.0-to-2.3.0-patch.zip` into Downloads, separate from your project. In a terminal opened in your current ELAM project folder, run:

```sh
node ~/Downloads/ELAM-2.2.0-to-2.3.0-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.2.0-to-2.3.0-patch/apply-patch.mjs
npm ci
npm run check
npm run dev:local
```

Adjust the path if the extracted patch is elsewhere. On Windows PowerShell, use:

```powershell
node "$HOME\Downloads\ELAM-2.2.0-to-2.3.0-patch\apply-patch.mjs" --check
node "$HOME\Downloads\ELAM-2.2.0-to-2.3.0-patch\apply-patch.mjs"
npm ci
npm run check
npm run dev:local
```

The installer verifies affected files before applying the update, refuses conflicting files and backs up changed source files. It leaves `.env.local` and your live database untouched. If the check reports a conflict, keep your edits and merge the included diff carefully, or use the complete project in a fresh directory. Do not force an old patch over edited files.

Confirm **2.3.0** at `/version` after restarting.

## Database guidance

| Your current database | Action for this release |
| --- | --- |
| Migrations 001–008 already applied | **No SQL.** Use the same database. |
| 2.1.1 database with 001–006 applied | Apply existing **007_weights_and_catalogue.sql**, then **008_community_deletions.sql**, once each, if not already applied. |
| New, empty database | Follow the README and apply 001–008 in order. |
| Unsure which migrations ran | Confirm the applied migration history before running any SQL. |

For the 2.1.1 database update, back up the database first and see [the 2.2.0 migration notes](upgrade-2.2.0.md). Never rerun 001–006 on an existing 2.1.1 database; in particular, 006 pauses old published products and delivery for review.

## What to review after updating

- Check the lemon logo and new theme on the homepage, shop, product detail, story, gallery, reviews and admin login.
- On a phone, open the navigation menu and browse a product. Check gram/kilogram labels and quantity controls for your configured sizes.
- Confirm your published catalogue, photographs, stock, delivery rules and order history still appear from the same Supabase project.
- Keep the existing ordering setting. If you are opening the shop for the first time, use **Admin → Shop information** and its readiness checklist; this visual update does not bypass it.
- Keep private payment and order-status links. This release does not add automated customer emails or bank payment verification.

If an old logo remains in a browser tab, refresh the page and reopen the tab. If the whole old design remains, confirm that you started the new folder and that `/version` is 2.3.0.

## Hosting

These files are a local source release. To update an existing hosted website, use that host’s normal build and deployment process and retain its private environment values. Applying the patch locally does not publish the changes to a domain.

## Verification · 2.3.0

Completed on 3 December 2026 using the supplied project dependencies and Node.js 24.22.3:

- TypeScript route generation and type checking passed.
- All 22 existing tests passed, including local PostgreSQL catalogue weights/deletion, ordering checks, permissions, community moderation and direct UPI reservation/payment-record behaviour.
- Production build passed after final code and stylesheet integration.
- Production HTTP checks rendered 12 customer/admin-login pages, loaded 15 referenced assets, verified three protected admin redirects, confirmed version 2.3.0 and checked the unknown-page 404.
- Source review corrected community stylesheet loading order and confirmed current rendered pages use the new logo.
- Main muted text contrast: 6.28:1 on peach and 7.65:1 on cream.

Interactive browser checks could not be completed: the managed preview service adds Vite-style --host/--strictPort arguments that Next.js does not accept. No browser or mobile-device verification is claimed. Check navigation, forms and the responsive design locally before publishing.

No real Supabase project, customer data, bank credit, UPI app, postage booking or hosted deployment was used. These checks do not open ordering or validate a live payment.
