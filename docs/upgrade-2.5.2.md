# Upgrade ELAM 2.5.1 to 2.5.2

This patch addresses checkout placement returning `503`, improves recovery of an expired or uncertain checkout, removes decorative stars and fixes the smooth-scroll warning. The cream/yellow/teal theme, lettering, pod mascot, layout and other animations stay in place. No private configuration is bundled.

## Why a quote worked while placing the order failed

The quote and placement endpoints perform different database operations. On the original schema through 008 or 009, the quote function still works, but the order-recovery query cannot read `checkout_proof_hash`, and the new placement RPC is missing. This exact sequence was reproduced locally. Your logs alone do not prove which database error occurred; the patch distinguishes missing schema, denied access and connection failures without exposing private database messages.

The warning about `scroll-behavior: smooth` is separate from the order failure. The patch adds the attribute requested by Next.js.

## 1. Stop the server and apply the source patch

Press **Ctrl+C** in the running server terminal. Extract `ELAM-2.5.1-to-2.5.2-patch.zip` separately, for example into Downloads. Do not extract its `payload` directory over the project by hand.

From your existing ELAM project folder, run:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.5.1-to-2.5.2-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.5.1-to-2.5.2-patch/apply-patch.mjs
```

Adjust only the Downloads path if you extracted elsewhere. The first command validates the complete patch and affected source files without writing. The second backs up changed files, applies the patch and verifies their hashes. `.env.local`, installed dependencies and the remote database are untouched. An already-applied patch is recognized.

If the installer reports local edits, nothing is applied. Keep those edits and merge the named files with the corresponding `payload` files; do not delete your changes to bypass the check. Backups for a successful install are placed under `.elam-patch-backups/ELAM-2.5.1-to-2.5.2-patch/` in your project.

## 2. Update the same Supabase database

**This step is required. The Node installer does not execute SQL or connect to Supabase.**

1. Keep your existing database backup or take an available backup/export before applying database changes.
2. Open the **same Supabase project** used by your website's `SUPABASE_URL`.
3. Open **SQL Editor → New query**.
4. Open `supabase/upgrade-to-2.5.2.sql` from the patched project. An identical file is also provided as `database/ELAM-2.5.2-Database-Update.sql` in the patch bundle.
5. Paste the **entire file**, run it, and wait for successful completion. Do not execute just a selected fragment.
6. If it reports an unrecognized, partial or customised ELAM schema, stop and keep the error text. The transaction rolls back; do not reset the database or remove its checks.

The helper recognizes complete original migrations through **008, 009, 010, 011, 012 or 013**. It applies only the missing updates through 013, verifies the resulting schema and protected function permissions, and requests an API schema-cache refresh. It can be run again on a supported completed database. Historical orders, products and stock are preserved; unrelated tables are not changed.

For a fresh empty database, run numbered migrations 001–013 in order instead. For a database earlier than 008, apply its missing original numbered migrations through 008 first. The repeat-safe helper intentionally refuses unexpected customised schemas rather than overwriting them.

Migration 013 adds a private ledger of closed checkout attempt IDs and proof hashes. Its database lock ensures that a request to review again either finds an existing order or permanently prevents the earlier attempt from creating a late duplicate. It stores no delivery addresses or raw signed tokens.

## 3. Check and restart

In your project folder:

```bash
npm ci
npm run check
npm run dev:local
```

The terminal must say **ELAM Pantry 2.5.2**. Open `http://127.0.0.1:3107/version` and confirm **2.5.2**. Refresh the existing checkout tab to load the updated client code. A hard refresh is fine; keep the same tab and do not clear its saved checkout.

## 4. Recover the failed checkout

On the existing checkout page, use **Retry this same order**. It reuses the signed attempt, so an existing matching order is recovered instead of creating another.

If the reviewed total has expired or the checkout remains uncertain, choose **Review order again**. The server checks that original attempt under the same database lock used to place orders. If an order exists, its payment page opens. Otherwise, the old attempt is closed before the form allows you to check a fresh total. A late request carrying the closed attempt cannot create a duplicate order.

If the check cannot reach the database, the original attempt stays recoverable. Do not clear browser storage or ask the customer to pay again to resolve an uncertain order.

## 5. Confirm which payment method is selected

Open **Admin → Shop information → Shop status**. The payment row now names any unfinished Razorpay environment setting without displaying its secret value. Your earlier checkout screenshot's bank-credit wording corresponds to manual UPI selection.

For Razorpay testing, keep `ELAM_PAYMENT_PROVIDER=auto` and configure all of:

- The actual Test Key ID, beginning with `rzp_test_`.
- Its matching `RAZORPAY_KEY_SECRET`.
- A separate `RAZORPAY_WEBHOOK_SECRET` of at least 32 characters, also used in your Razorpay webhook configuration.

Restart after editing `.env.local`. Complete the webhook/capture/retry setup in [Razorpay setup](razorpay-setup.md). A local format check does not prove the keys work or the account is activated.

With absent or incomplete gateway settings, a properly configured manual UPI account remains available. `ELAM_PAYMENT_PROVIDER=manual_upi` explicitly chooses that method even if Razorpay keys exist. Existing orders retain their original method; a manual order is not converted by editing environment settings. Manual UPI still requires a staff member to verify the bank credit before marking it paid.

Public shop-profile fields remain optional for the application. The patch does not make those fields a new ordering requirement.

## If checkout still reports an error

| Reference shown | Next action |
| --- | --- |
| `ELAM-CHECKOUT-SCHEMA` | Run the complete upgrade helper in the same Supabase project. Check its result before retrying. |
| `ELAM-CHECKOUT-ACCESS` | Check that `SUPABASE_URL` and the private `SUPABASE_SECRET_KEY` belong to the same project and that this is a server secret/service-role key. Restart after changes. Do not put it in a public key field. |
| `ELAM-CHECKOUT-CONNECTION` | Check Supabase availability and the server connection. Keep and retry the same checkout; a timeout alone does not prove no order exists. |
| `ELAM-CHECKOUT-EXPIRED` | Use **Review order again** to recover or safely close the original attempt before getting a fresh total. |
| `ELAM-CHECKOUT-UNKNOWN` | Keep the checkout and share the reference plus the new `[ELAM checkout]` terminal diagnostic. Do not share `.env.local`, keys or the private payment URL. |

## Scope and verification

This is a source/database patch, not a deployment or account activation. The isolated checks and their limits are recorded in [Verification](verification.md). No live Supabase database, Razorpay account or real payment was accessed while preparing it.
