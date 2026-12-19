# ELAM Website 2.6.7

**Upgrading the existing 2.6.6 site?** Start with [the 2.6.7 patch instructions](docs/upgrade-2.6.7.md), then [set up support and order notifications](docs/ORDER-NOTIFICATIONS.md). This update adds owner alerts, optional customer email/WhatsApp updates, public support contacts and the corrected story of our aunt's Jannath Food Products business. Apply only migration 015 for this upgrade; the older catalogue imports below are for their original setup and should not be rerun.

**Payment setup error on the deployed site?** See [the 2.6.5 payment connection guide](docs/payment-connection-2.6.5.md). That repair provides an administrator-only connection check, actionable payment error codes and clear handling of an older Test order after a Live deployment. It does not change your credentials or confirm payments without verification.

ELAM is the family food storefront from Jannath Food Products. The current release adds reliable order messaging and support to the existing catalogue, delivery and payment features. It retains the scrolling jar and cardamom companion.

**Deploying now? Start with [the complete production guide](docs/go-live-2.6.4.md)** for Netlify Free, Supabase Free, usage limits, Razorpay Test/Live setup and final checks. The frontend and backend deploy together. Use Node 24; the tested runtime is 24.22.3.

**You do not need Razorpay credentials or a completed public shop profile to open manual UPI ordering.** You need a valid receiving UPI ID/payee name, working shop/database and delivery settings, stock, and the two ordering switches.

## Add the starting catalogue (2.6.6)

Read [the catalogue, pricing and delivery guide](docs/catalogue/launch-guide.md). This release adds twelve named varieties with 200 g, 500 g and 1 kg draft sizes, made-to-order preparation, nullable unmeasured draft weights and optional weight-based Kerala delivery. Existing branding and styles are retained.

Apply `supabase/migrations/014_catalog_delivery.sql` after migrations 001–013, then the two files in `supabase/seeds/` in the order shown in the guide. New product sizes stay hidden with zero preparation capacity until you enter measured shipping weights and kitchen capacity. The import updates existing matching prices once, except tentative Dates prices; it keeps IDs, photos, reservations and historical orders. It does not activate the suggested delivery profile.

If an older database still needs the 2.5.2 upgrade helper, run it before migration 014, not afterwards. Its earlier schema fingerprint intentionally does not describe the new tables.

After applying the source patch:

```bash
npm ci
npm run check
npm run dev:local
```

Confirm **ELAM Pantry 2.6.6** in the terminal and on `/version`. The previous payment connection diagnostics and Netlify scheduled functions remain included. No environment-variable or payment-credential change is required for this release.

## Check your first Razorpay test

A direct UPI QR belongs to the manual payment flow. After configuring the actual Test keys and separate webhook secret, restart, confirm **Razorpay test credentials** in admin and place a new test order. Existing manual orders remain manual. See [First Razorpay test](docs/razorpay-first-test.md) for exact steps and the expected screen.

## Open manual UPI ordering now

Keep your existing Supabase values and valid `ELAM_BAG_SECRET`. Add or update these entries in your private `.env.local` without duplicating names:

```dotenv
ELAM_PAYMENT_PROVIDER=auto
ELAM_MERCHANT_UPI_ID=YOUR_REAL_RECEIVING_UPI_ID
ELAM_UPI_PAYEE_NAME=YOUR_REAL_PAYEE_NAME
ENABLE_CHECKOUT=true
```

Replace the placeholders with your real receiving details. Restart the server, configure Kerala delivery, publish a product with an enabled priced size and available stock/capacity, then tick **Open ordering** in admin and save. Public shop-profile fields are optional and can be expanded/completed later.

With incomplete or absent Razorpay settings, `auto` selects the manual UPI flow. A buyer can place an order and pay its QR/app link. **An administrator must check the actual bank credit and confirm the payment.** A buyer pressing Check payment status does not itself verify the transfer.

If you want manual UPI even when Razorpay credentials are present, set `ELAM_PAYMENT_PROVIDER=manual_upi`. No cash-on-delivery or pay-later flow is added.

## How payment selection works

| Setting | New orders |
| --- | --- |
| `auto`, or unset | Razorpay when all gateway settings meet the required format; otherwise manual UPI. |
| `razorpay` from an existing configuration | Same setup fallback when gateway settings are missing/incomplete. |
| `manual_upi` | Manual UPI, even if gateway credentials are present. |
| Any other value | Configuration error; correct the value. |

Gateway settings mean a recognized Test/Live Key ID, a nonempty Key Secret and a webhook secret of at least 32 characters. This local check does not prove the account is approved or the keys work. Manual UPI still needs a valid receiving address and payee name.

**The selection happens when a new order is created.** Historical orders retain their provider. A Razorpay timeout, failed payment or invalid provider response does not switch that saved order to a second QR/payment method. Use the existing order's status action to reconcile an uncertain payment.

When you are ready for automatic gateway confirmation, follow [Razorpay setup](docs/razorpay-setup.md). Use Test Mode on staging, then approved Live credentials. Keep the existing gateway configuration and retry schedule for unresolved Razorpay orders even if new orders are set to manual UPI.

## What remains available

The functional work from 2.5.0 remains: checkout recovery, reservation expiry, late-payment/cancellation handling, product facts and safe admin retries, password recovery, and navigation/button/image feedback. No theme redesign is introduced. See [current release notes](RELEASE-NOTES.md) and [payment patch verification](docs/payment-connection-2.6.5.md#verification).

Products, photos, prices, sizes, stock, cooking capacity, delivery and community content remain editable in admin. Packed weight includes the container and packaging. Catalogue changes do not rewrite old order-line snapshots; paused or deleted managed products stay hidden publicly.

Keep the existing administrator. For a new installation, create the intended user in Supabase Authentication and add that user's UUID:

```sql
insert into public.elam_admins(user_id)
values ('YOUR-ADMIN-USER-UUID')
on conflict do nothing;
```

Sign in at `/admin/login`. Follow [Administrator recovery](docs/admin-recovery.md) for password-reset configuration. No public admin registration is added.

## Maintenance, refunds and fulfilment

Availability queries release expired reservations. On **Netlify**, set **`ELAM_MAINTENANCE_DRIVER=netlify` and `ELAM_RUN_MAINTENANCE=false`**. The included five-minute scheduled function performs cleanup and dispatches due payment work to an authenticated background function. Netlify builds and runs the Next.js frontend/API together; no separate start command or backend service is needed. On an **always-on Node host**, use `ELAM_MAINTENANCE_DRIVER=node`, `ELAM_RUN_MAINTENANCE=true` and `npm run start:production`. See [Payment retries](docs/payment-retries.md); choose one maintenance driver.

Manual UPI refunds are sent through the actual bank/UPI service and then recorded by staff. Razorpay refunds are initiated in Razorpay Dashboard and synchronized. ELAM does not send refund money automatically, and a refund does not automatically return physical stock.

Staff update kitchen/shipping stages, enter the real postal article number and privately share the buyer's tracking link. Postal booking, delivery scans, order email/SMS and lot-level recall are not automated.

## Guides

| Guide | Purpose |
| --- | --- |
| [Payment connection patch](docs/payment-connection-2.6.5.md) | Install 2.6.5 and diagnose the deployed payment connection. |
| [Previous upgrade](docs/upgrade-2.6.4.md) | Upgrade older source before applying 2.6.5. |
| [First order](docs/start-here.md) | Open and check manual UPI ordering now. |
| [Razorpay setup](docs/razorpay-setup.md) | Optional gateway setup for automatic confirmation. |
| [Payment retries](docs/payment-retries.md) | Gateway retry scheduling and queue monitoring. |
| [Launch checks](docs/launch.md) | Verify the chosen payment flow and deployed environment. |
| [Release notes](RELEASE-NOTES.md) | Current changes and previous release history. |
| [Payment patch verification](docs/payment-connection-2.6.5.md#verification) | Completed checks and external-service limits for 2.6.5. |

Keep `.env.local` private and out of shared archives. Use a Node-capable HTTPS host for production and do not share-cache private checkout/payment/admin responses. This release does not activate a provider account, configure your host or deploy automatically. Provider and hosting charges depend on your accounts.

### Paper & Forest visual upgrade
See [design and photography replacement guide](docs/design/paper-and-forest-redesign.md) for the current embossed wordmark, original paper texture, responsive layout and replacement image paths.
