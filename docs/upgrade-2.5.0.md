# Upgrade to ELAM Website 2.5.0

> Historical instructions for 2.5.0. For current automatic payment selection, manual UPI setup and whether SQL is needed, use [Upgrade to 2.5.2](upgrade-2.5.2.md).

This functional update adds Razorpay while keeping the current Playful UI, logo, theme and layouts. Use the complete source archive in a new directory. Do not assume an older patch will apply to a separately modified source tree.

## 1. Keep backups and configuration

Stop the old local server, keep its folder and back up the database. Extract the new source separately. Run commands beside `package.json`.

Copy your existing **`.env.local` into the new folder**. Preserve valid Supabase credentials, the administrator account and `ELAM_BAG_SECRET`. Do not regenerate a working bag secret or include your private file in a shared archive.

## 2. Apply only missing migrations

Use the same Supabase project for an existing installation. Prefer a separate staging database for simulated payments.

| Existing database | Apply |
| --- | --- |
| 001–008 already applied | 009, then 010, then 011, then 012. |
| An earlier subset applied | Missing numbered migrations, in order, through 012. |
| Empty new database | 001–012 in order. |

The new files under `supabase/migrations/` are:

1. `009_order_reliability.sql` — reservation expiry and late-payment/cancellation inventory handling.
2. `010_razorpay_checkout.sql` — checkout recovery and verified gateway payment/refund state.
3. `011_admin_operations.sql` — retry-safe product drafts and photo uploads.
4. `012_razorpay_inbox.sql` — durable webhook receipt, leases and retries.

Apply each missing file once in the SQL editor and check the result before continuing. Investigate failures rather than skipping a migration. **Do not reset, reseed, delete order tables or rerun applied migrations.** Some historical migrations deliberately paused products/delivery; replaying them is not an upgrade step.

## 3. Add the payment settings

Compare `.env.example` with your private file. Add missing names or update the existing entry for a name; avoid duplicate entries and retain working secrets.

```dotenv
ELAM_PAYMENT_PROVIDER=razorpay
RAZORPAY_KEY_ID=YOUR_TEST_OR_LIVE_KEY_ID
RAZORPAY_KEY_SECRET=YOUR_MATCHING_API_SECRET
RAZORPAY_WEBHOOK_SECRET=YOUR_SEPARATE_RANDOM_WEBHOOK_SECRET
ELAM_MAINTENANCE_SECRET=YOUR_SEPARATE_RANDOM_MAINTENANCE_SECRET
```

Use actual values following [Razorpay setup](razorpay-setup.md). Webhook and maintenance secrets each need at least 32 characters. Keep `SITE_URL` appropriate for the environment; the local script intentionally uses `http://127.0.0.1:3107`.

**Razorpay is the new-order default.** For a deliberate temporary manual workflow, set `ELAM_PAYMENT_PROVIDER=manual_upi` and preserve the actual UPI ID/payee. Missing gateway credentials do not silently fall back to a QR. Historical manual UPI orders keep their original method.

Restart after environment changes. A hosted app also needs these values in its server environment; editing `.env.local` does not update the host.

## 4. Install and verify

Use Node.js 22.16 or newer:

```bash
npm ci
npm run check
npm run dev:local
```

Confirm **2.5.0** at `http://127.0.0.1:3107/version`, then visit the storefront and `/admin`. Check the terminal's folder output if the old version appears.

[Verification](verification.md) distinguishes local checks from real account approval, payment settlement, email delivery and deployment checks.

## 5. Finish the integrations

- Follow [Razorpay setup](razorpay-setup.md) for Test Mode, capture, public webhook events and the later Live switch.
- Schedule authenticated **POST `/api/maintenance/payments` every minute** using [Payment retries](payment-retries.md). It combines reservation cleanup and payment recovery.
- Configure Supabase's password-reset redirect allowlist using [Administrator recovery](admin-recovery.md), then test actual email recovery.

This archive does not activate a gateway account, apply SQL to your live database, create a hosting scheduler or deploy the website automatically.

## 6. Review data and open ordering

Check products, prices, sizes, stock, photos, delivery rules, historical orders and admin access. Public shop-profile fields are optional for application ordering; saved settings and the operational checks still apply.

When the selected environment is ready, set `ENABLE_CHECKOUT=true`, restart/redeploy, tick **Open ordering** and save. Follow [First order](start-here.md) and [Launch checks](launch.md).

Keep the old source until verification is complete. Do not blindly restore an older database over new orders/payments. If a deployed update has a problem, close new ordering while investigating and preserve current records for reconciliation.
