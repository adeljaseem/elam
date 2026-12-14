# Upgrade to ELAM Website 2.5.1

> Historical instructions for 2.5.1. The current 2.5.2 patch requires a database update; use [Upgrade to 2.5.2](upgrade-2.5.2.md).

This update keeps the current UI and allows new orders to use your existing manual UPI setup while Razorpay credentials are unfinished. Public shop details remain optional, with the ordering controls accessible above them.

## 1. Use the new source, not the old running folder

If your terminal prints `elam-pantry@2.4.0` or `ELAM Pantry 2.4.0`, the package in that served folder is still the older version. `npm ci` installs its declared dependencies; it does not download updated ELAM source.

1. Stop the old server with **Ctrl+C**.
2. Keep its folder as a backup and extract the complete 2.5.1 archive into a new directory.
3. Copy the old project's `.env.local` into the new folder beside `package.json`. Keep valid Supabase credentials and `ELAM_BAG_SECRET` unchanged.
4. Open a terminal in the new directory. If you extracted it as `~/PROJECTS/ELAM-Website-2.5.1`, run:

   ```bash
   cd ~/PROJECTS/ELAM-Website-2.5.1
   npm ci
   npm run check
   npm run dev:local
   ```

   Adjust that first path to your actual extracted folder.

5. Confirm the terminal says **ELAM Pantry 2.5.1** and shows that new directory. Open `http://127.0.0.1:3107/version` and confirm **2.5.1**. Then open `/admin` at that same origin.

Do not overwrite a private environment file with the blank `.env.example`, or include it in shared source archives. A separately running server on another port may still show the old website.

## 2. Check migration status

**There are no new migrations after 2.5.0.**

| Existing database | Action for 2.5.1 |
| --- | --- |
| 001–012 applied | No SQL. |
| Only 001–008 applied | Apply 009, 010, 011 and 012 once, in that order. |
| Earlier subset applied | Apply only missing numbered migrations through 012, in order. |
| New empty database | Apply 001–012 in order. |

If required, the four files under `supabase/migrations/` are:

- `009_order_reliability.sql`
- `010_razorpay_checkout.sql`
- `011_admin_operations.sql`
- `012_razorpay_inbox.sql`

Back up before schema changes, check each result and investigate errors before continuing. Do not reset, reseed, delete order tables or rerun applied migrations. Existing products, orders and stock must remain intact.

## 3. Open manual UPI ordering

Add or update these names in your private `.env.local`, avoiding duplicate entries:

```dotenv
ELAM_PAYMENT_PROVIDER=auto
ELAM_MERCHANT_UPI_ID=YOUR_REAL_RECEIVING_UPI_ID
ELAM_UPI_PAYEE_NAME=YOUR_REAL_PAYEE_NAME
ENABLE_CHECKOUT=true
```

Keep the receiving values you already use when they are correct. You do not need to add Razorpay keys, webhook setup or a gateway account to use manual UPI.

Restart, open admin, configure delivery and an available published product/size, then tick **Open ordering** and save. The public-profile section may stay collapsed and blank. Use the status panel to identify any real configuration or connection failure.

## 4. Understand the new selection rule

The default `auto` setting uses Razorpay when all three gateway settings satisfy their format checks: Key ID, Key Secret and a webhook secret of at least 32 characters. Otherwise it selects manual UPI, which still needs a valid receiving ID and payee name.

An older explicit `ELAM_PAYMENT_PROVIDER=razorpay` entry also uses this setup fallback when credentials are incomplete. `manual_upi` always selects manual UPI for new orders, even if gateway settings exist. Unknown provider names remain configuration errors.

This is a **new-order configuration choice**. Existing orders retain their recorded provider. A Razorpay API error, failed payment or timeout never changes an already saved order to another payment method. Use that order's status check and provider records to resolve uncertainty.

Manual UPI is not automatic confirmation: staff verify the real bank credit and reference before marking payment received. This update does not introduce cash-on-delivery, pay-later or a client-side paid switch.

## 5. Add automatic confirmation later

Follow [Razorpay setup](razorpay-setup.md) when ready, including Test Mode, automatic capture, public webhook and [scheduled retries](payment-retries.md). Complete credentials select Razorpay for new orders under `auto` after restart. Keep configuration needed to reconcile any previous gateway orders even if new ones are manual.

Follow [First order](start-here.md) and [Launch checks](launch.md) for the selected method. [Release notes](release-notes-2.5.1.md) summarize the change. The archive does not activate accounts, deploy the website, apply live SQL or create a scheduler automatically.
