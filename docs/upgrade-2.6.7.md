# Apply ELAM 2.6.7: support, story and order notifications

Prepared 16 December 2026 for the existing **ELAM 2.6.6** source and database.

The installer checks the exact files before it changes them, makes a backup and leaves your private environment files alone. It does not connect to Supabase, send messages, commit to Git or deploy the site. Product photos uploaded through admin are stored in Supabase and are outside this patch.

## 1. Extract the patch

Download `ELAM-2.6.6-to-2.6.7-patch.zip` and extract it into Downloads. It creates a folder named `ELAM-2.6.6-to-2.6.7-patch`.

From your project folder, run the read-only check. The example below uses the project path from your earlier setup; if you moved the project, use the folder containing its current `package.json`.

```bash
cd /home/adel/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.6-to-2.6.7-patch/apply-patch.mjs --check
```

If the check lists conflicting files, it stops before writing. Keep those edits. Review the corresponding files in `payload/` and the included `changes.patch` to merge them with your current source. Do not force-copy the entire old project over your edited one. This patch expects version 2.6.6; do not run it over an unrelated release.

When the check passes, stop the local development server with Ctrl+C and apply:

```bash
node ~/Downloads/ELAM-2.6.6-to-2.6.7-patch/apply-patch.mjs
```

The command prints its backup location under `.elam-patch-backups/`. Running it again after a successful application reports that the same files are already applied.

## 2. Apply only the new SQL migration

Open the Supabase project that your current ELAM deployment uses. In **SQL Editor**, create a new query and paste the complete contents of:

```text
supabase/migrations/015_order_notifications.sql
```

Run it once. Its first check requires the schema from earlier migrations 001–014. If that check reports missing earlier migrations, stop and check which release your database actually has; do not rerun product seeds as a guess.

For an existing 2.6.6 site, **do not rerun** the catalogue, prices, delivery seed files or the old `upgrade-to-2.5.2.sql` helper. This release does not need them.

Migration 015:

- Adds private notification tables and service-only procedures, plus optional per-order WhatsApp consent.
- Saves new notification snapshots atomically with order events and preserves the existing payment-verification rules.
- Adds the checkout wrapper used by 2.6.7, while retaining the old checkout function for the earlier deployment during the upgrade.
- Seeds public phone `+91 62389 33779` and WhatsApp `916238933779` only into blank contact fields, with a one-time marker so future edits and clearing are preserved.
- Does not import or replace products, prices, photos, order history or delivery charges.

Apply this SQL **before publishing the new source**. Checkout in 2.6.7 requires the wrapper installed by migration 015.

## 3. Check the local source

Use Node 24. Dependencies are unchanged; the following is the standard clean-install and verification sequence:

```bash
npm ci
npm run check
```

`check` runs type checking, automated tests and the production build. The tests use synthetic data and mocked messaging transports. They do not send real WhatsApp, Telegram or email messages or create live payments.

For a local preview:

```bash
npm run dev:local
```

Check `/contact`, `/story`, `/admin?tab=business` and `/admin/notifications`. Local development deliberately does not send live notifications. Check the actual phone/WhatsApp values in the admin form; an existing configured value takes precedence over the migration's seed.

## 4. Activate the services you want

Follow [ORDER-NOTIFICATIONS.md](ORDER-NOTIFICATIONS.md). The recommended starting setup is:

1. Register the support number in WhatsApp Business.
2. Create a dedicated Telegram bot, start its private chat, and obtain your chat ID with the included helper.
3. Add the notification variables in Netlify's **Production** context with **Functions** access. Keep preview and local contexts disabled.
4. Add verified-domain Resend email if ready. Optional official WhatsApp automation can be enabled later with the same patch.

No public support email was supplied, so this update does not invent one. Enter a monitored email in Shop information when you have it. The support inbox, automated email sender and owner-alert recipient are separate settings.

## 5. Deploy the changed source

Use the same Git repository and Netlify project as your current site. Review `git status` and the diff before committing. The patch includes no live secrets. If you added a provider token to `.env.local`, keep that file untracked.

```bash
git status --short
git diff --stat
git add .env.example README.md RELEASE.txt RELEASE-NOTES.md package.json package-lock.json src netlify scripts/telegram-chat-id.mjs supabase/migrations/015_order_notifications.sql docs/ORDER-NOTIFICATIONS.md docs/upgrade-2.6.7.md docs/verification-2.6.7.md tests
git diff --cached --stat
git commit -m "Add ELAM order notifications, support and family story"
git push
```

Review any pre-existing edits in the listed directories before the `git add` command: it stages your current files in those directories. If other work is mixed in, stage the intended files separately using the patch manifest.

If Netlify's Git deployment is enabled, this push should start a deployment. Otherwise use your existing deployment process. Environment-variable changes also require a new deployment.

## 6. Confirm the deployed version and operation

Open your site's `/version`; it should report **ELAM Pantry 2.6.7**. Then check:

- `/contact` has the expected WhatsApp and telephone actions.
- `/story` describes your aunt, Jannath Food Products, Malappuram and Kottakkal.
- `/admin/notifications` shows the enabled owner/customer channels and no missing migration error.
- Netlify has `elam-notification-dispatch` and `elam-notification-worker`; the dispatcher runs every five minutes in the published production deployment.

On the next eligible new order, confirm the owner alert reaches the configured destination. The admin screen records **provider acceptance**, not inbox delivery or a WhatsApp read receipt. A customer message needs a configured customer channel and, for WhatsApp, explicit consent. Existing private order links still work with no account required.

For preparation and shipping, open **Admin → Orders → the order**, choose the real stage, enter the actual India Post article number when dispatching, and save. That recorded stage triggers the update. There is no automatic kitchen sensor or India Post tracking poll.

Only orders created after installation of the new notification schema enter this feature. Earlier orders stay in the existing order book and private tracking pages without notification backfill. Razorpay test-mode orders are suppressed from live message sending.

## Pause or roll back

To pause automatic sends, set `ELAM_NOTIFICATIONS_ENABLED=false` in Netlify Production and redeploy. The private order page and contact page keep working; saved events remain in the database. Review pending work before enabling again.

If you roll the site back to its earlier Netlify deployment, keep migration 015 in place. It is additive and retains the previous checkout function. Do not drop notification or order tables to undo a UI release. Source backups are in the installer location printed during application; review file differences before restoring any later edits.

## Included files

The ZIP contains the hash-checked installer, manifest, updated source files under `payload/`, this guide, the provider setup guide, the verification report, and a unified diff for code review. The installer never executes the SQL itself.
