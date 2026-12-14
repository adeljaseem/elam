# Set up Razorpay for ELAM

Updated for ELAM Website 2.5.2. Provider instructions were checked against official documentation on 6 December 2026.

The website integration is included in this release. Your Razorpay account, credentials, public webhook and account approval must be configured by the account owner. No Razorpay account was created and no actual Razorpay Test Mode or Live Mode transaction was performed while preparing this release. Automated verification uses isolated fixtures and mocked network responses.

**This guide is optional until you want Razorpay confirmation.** You can open manual UPI ordering now with a configured receiving UPI ID/payee name; see [First order](start-here.md). In 2.5.2, `auto` selects Razorpay only when the gateway settings meet their required format, and otherwise selects manual UPI. Existing `razorpay` configuration also permits that setup fallback.

When configuring the gateway, start with Test Mode on a staging copy. Move to Live Mode after the checks below pass and Razorpay has enabled your account.

## 1. Use the correct business and bank details

Create or sign in to your account at [Razorpay Dashboard](https://dashboard.razorpay.com/). Select the actual business type and follow its onboarding form. Use the owner/proprietor and business details from your records. Enter **ELAM** as the brand where requested; use **Jannath Food Products** in the appropriate business-name field if that is the name on the applicable business records. Complete the identity, business-category, bank and supporting-document requests shown for your account. [Official account setup instructions](https://razorpay.com/docs/payments/set-up/).

**A personal bank account is not an automatic blocker for every business type.** Razorpay's account-activation guidance permits personal bank details for unregistered businesses or sole proprietors. This does not establish that this particular account has been approved. Confirm whose name is on the business, PAN and settlement account, then use the matching onboarding route. If the business belongs to your mother, do not substitute a friend's or unrelated person's account. [Official bank-account guidance](https://razorpay.com/docs/payments/account-activation-support/).

You can work on the integration before activation, but activation remains subject to Razorpay and its banking partners. The website's optional public-profile fields do not replace provider verification. [Official activation FAQ](https://razorpay.com/docs/payments/faqs/).

## 2. Prepare the website and database

1. Back up the current database and keep your existing `.env.local` securely.
2. Install this release using the main release instructions. Do not overwrite your existing Supabase credentials or valid `ELAM_BAG_SECRET` with example values.
3. Follow [Upgrade to 2.5.2](upgrade-2.5.2.md). Run the complete `supabase/upgrade-to-2.5.2.sql` in your existing Supabase project's SQL Editor. This release adds migration 013, and the helper also installs missing 009–012 updates when it recognizes an older original checkpoint. It preserves existing orders and inventory. Do not reset data or rerun numbered migrations already applied.

4. Use a staging Supabase project/database for Test Mode where possible. **A simulated payment still creates ELAM orders and changes stock in the connected database.** Keep test products, addresses and order records separate from real fulfilment.
5. Use one consistent address for the browser and `SITE_URL`. For the local development command this is `http://127.0.0.1:3107`. A public staging deployment needs its actual HTTPS origin instead.

The migration preserves existing manual UPI orders. The application records each new order's payment provider and, for Razorpay, its Test/Live mode. It does not convert an old manual payment into a gateway transaction.

## 3. Generate Test Mode API credentials

In Razorpay Dashboard, select **Test Mode**, then open **Account & Settings → API Keys**, under **Website and app settings**. Choose **Generate Key**. Store both the Key ID and Key Secret securely; copy the secret when it is shown. Test keys can be generated without first adding a website; Live keys require the applicable website verification. [Official API-key instructions](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/).

The Key ID starts with `rzp_test_` in Test Mode. Use the entire value from the Dashboard, not the placeholder below. Do not post the Key Secret in chat or put it in source code.

## 4. Add server environment settings

Edit **`.env.local` beside `package.json`** for local development. On a hosted deployment, add the same names in the host's server environment settings.

```dotenv
ELAM_PAYMENT_PROVIDER=auto
RAZORPAY_KEY_ID=rzp_test_REPLACE_WITH_YOUR_ACTUAL_KEY_ID
RAZORPAY_KEY_SECRET=REPLACE_WITH_YOUR_ACTUAL_TEST_KEY_SECRET
RAZORPAY_WEBHOOK_SECRET=REPLACE_WITH_YOUR_OWN_RANDOM_WEBHOOK_SECRET
ELAM_MAINTENANCE_SECRET=REPLACE_WITH_A_DIFFERENT_RANDOM_SECRET
ENABLE_CHECKOUT=true
SITE_URL=http://127.0.0.1:3107
```

Those are placeholders, not working credentials. For a Razorpay test, enter the real Test Key ID and matching secret plus a separate valid webhook secret, then confirm the admin status shows Razorpay. Incomplete setup selects manual UPI under `auto`; format-valid but incorrect credentials can still select Razorpay and then fail provider verification.

Generate a separate random webhook secret on your own computer:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste that value into `RAZORPAY_WEBHOOK_SECRET` and, later, into Razorpay's webhook Secret field. **This application requires at least 32 characters.** Use a different value from the API Key Secret and the bag-signing secret.

Run the command again to generate a different value for `ELAM_MAINTENANCE_SECRET`. It also needs at least 32 characters and authenticates the scheduled retry endpoint described below.

| Setting | Purpose |
| --- | --- |
| `ELAM_PAYMENT_PROVIDER` | `auto` selects Razorpay when its settings meet the required format; otherwise it selects manual UPI. `manual_upi` forces the manual method. |
| `RAZORPAY_KEY_ID` | Identifies the account and Test/Live mode. The checkout necessarily receives this public identifier. |
| `RAZORPAY_KEY_SECRET` | Private credential used only on the server for provider API calls and checkout-signature verification. |
| `RAZORPAY_WEBHOOK_SECRET` | Separate server secret used to authenticate incoming webhook bodies. |
| `ELAM_MAINTENANCE_SECRET` | Separate secret for the production payment-retry and reservation-maintenance job. |
| `ELAM_BAG_SECRET` | Existing stable secret for bag, checkout and recovery proofs; keep a valid value unchanged. |
| `SITE_URL` | Exact website origin, including protocol and local port when applicable. |
| `ENABLE_CHECKOUT` | Server switch that must be `true` before new orders are accepted. |

Keep the existing Supabase and admin settings. Do not add `NEXT_PUBLIC_` prefixes to the API secret, webhook secret, bag secret or service-role key. Restart `npm run dev:local` after editing the local file. Hosted environment changes normally require a redeploy/restart.

## 5. Configure automatic capture

As the Razorpay account owner, go to **Account & Settings → Payments Capture**. Open **Change** beside **Automatic Capture**, select the automatic-capture option/time window, continue through the refund-timeout options and save. Review these settings for the environment you are using. [Official capture instructions](https://razorpay.com/docs/payments/payments/capture-settings/).

ELAM verifies the provider's current payment state. It marks a payment successful only after the payment is **captured** and its amount, currency and order identity match. An `authorized` event alone keeps the order waiting for confirmation. This release does not call Razorpay's capture API on your behalf, so automatic capture should be configured for the normal checkout flow.

The site's stock-reservation window and Razorpay's capture window are separate. A payment that completes after a reservation expires is checked against remaining stock. A payment against a cancelled order is held for review; it does not silently reopen that order.

## 6. Create the public webhook

A webhook lets Razorpay notify ELAM even if the customer closes the tab after paying. The endpoint implemented in this release is:

```text
https://YOUR-ELAM-DOMAIN/api/payments/razorpay/webhook
```

Replace the example domain with your actual staging domain first. **Razorpay cannot deliver to `127.0.0.1` or `localhost`.** Use a public HTTPS staging deployment, or a public HTTPS tunnel to your local app. When using a tunnel for the whole site, set `SITE_URL` to that HTTPS origin and open the site through it so browser origin and cookie checks stay consistent. [Official webhook setup requirements](https://razorpay.com/docs/webhooks/setup-edit-payments/).

For that tunnel setup, use the following command instead of `dev:local`, which deliberately forces the loopback origin:

```bash
npm run dev -- --webpack --hostname 127.0.0.1 --port 3107
```

Point the tunnel at this local port and keep the tunnel's HTTPS origin in `.env.local`. A normal hosted staging deployment does not need this tunnel command.

In the matching Razorpay mode:

1. Open **Account & Settings → Webhooks**, under **Website and app settings**.
2. Select **Add New Webhook**.
3. Enter the full endpoint above.
4. Enter the same secret as `RAZORPAY_WEBHOOK_SECRET`.
5. Set an alert email you monitor.
6. Select these events and create the webhook:

| Event | Why ELAM handles it |
| --- | --- |
| `payment.captured` | Reconcile a completed payment. |
| `order.paid` | Reconcile a completed provider order. |
| `payment.authorized` | Observe authorization without treating it as capture. |
| `payment.failed` | Check the current provider state after a failed attempt. |
| `refund.created` | Observe a refund that may still be pending. |
| `refund.processed` | Reconcile the processed refund amount. |
| `refund.failed` | Reconcile a failed refund without claiming completion. |

These are the events accepted by the ELAM webhook handler. An authenticated event is saved in a private durable inbox before the endpoint acknowledges it. A background worker then fetches current payment/refund information before updating the order. Duplicate deliveries must not deduct inventory twice. An acknowledged event means it was saved; it does not by itself mean the payment has been confirmed.

Check webhook delivery logs during testing. Razorpay expects a successful response within five seconds and can disable a persistently failing webhook after its retry period. Use the alert email and fix delivery failures promptly. Do not treat an endpoint being listed in the Dashboard as proof that delivery is working. [Official webhook delivery behaviour](https://razorpay.com/docs/webhooks/setup-edit-payments/).

### Schedule payment retries before opening production

Configure an always-on scheduler to call **POST `/api/maintenance/payments` every minute**, with `Authorization: Bearer YOUR_ELAM_MAINTENANCE_SECRET`. The endpoint releases expired stock reservations and processes up to three due payment jobs per invocation. This job recovers work if background execution stops after webhook receipt or a provider/database request temporarily fails.

The integration includes the endpoint; it does not create a job on an unspecified hosting service. Follow [Payment retries and maintenance](payment-retries.md) for Linux cron, another hosting scheduler, safe secret storage and queue monitoring. A reservation-only job does not drain the payment inbox. Configure this combined endpoint for a Razorpay deployment even if stock expiry also has a database cron job.

## 7. Open ordering in ELAM admin

1. Sign in to `/admin`.
2. Tick **Open ordering** and save. Public shop-profile fields can be completed later; their absence alone no longer disables ordering.
3. Make sure Kerala delivery is open and its configured postage rules cover the intended test parcel.
4. Publish a test product with an enabled pack, price, weight and available stock, or the correct made-to-order configuration.
5. Confirm the admin readiness checklist shows the environment, payment configuration, bag signing and delivery settings ready.

The readiness checklist validates the presence and basic format of configuration. It cannot certify that Razorpay approved the account, that a secret is correct, or that a webhook reaches your server. The transaction test below checks those remaining parts.

## 8. Run a Test Mode transaction

1. Open the storefront using the configured address, add a test product and proceed to checkout.
2. Enter a test delivery address and phone number you control. Review the items, shipping and total.
3. Create the order and save its private payment/tracking link and ELAM reference.
4. Open the Razorpay checkout. Confirm it is in **Test Mode**.
5. Choose Test Mode netbanking and use Razorpay's mock **Success** or **Failure** page. Alternatively use the [official test-card details](https://razorpay.com/docs/payments/payments/test-card-details/). Do not enter real card details for this test.
6. After success, check the ELAM confirmation, `/admin/orders`, the Razorpay payment and the webhook delivery result. Verify the exact total and that stock changed only once.

Razorpay documents simulated payments with no real debit. It currently directs UPI Intent and QR testing to Live Mode; do not try to prove a Test Mode QR by sending real money from another phone. [Official checkout testing guide](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/).

Run the following additional checks on staging:

| Check | Expected result |
| --- | --- |
| Select failure or close the checkout | Clear feedback; no false paid status or completed fulfilment. |
| Double-click checkout submission | One ELAM order for the same checkout attempt. |
| Lose the order-creation response, then retry that attempt | The existing order is recovered instead of charging through a new provider order. |
| Close the browser after a simulated success | Webhook processing can update the order without a browser callback. |
| Check payment status repeatedly | Same payment/order identity and no repeated stock deduction. |
| Let an unpaid reservation expire | Reserved stock is released and availability updates. |
| Complete a payment after cancellation | The order requires review and remains cancelled for fulfilment. |
| Initiate a test refund in Razorpay | Pending and processed states are distinguished; the amount shown agrees with provider records. |

Keep the order reference for any uncertain payment. If a real bank later shows a debit but the site is waiting, use **Check payment status** and inspect the matching Dashboard payment before asking the customer to pay again.

## 9. Process refunds through Razorpay Dashboard

For a Razorpay order, initiate the refund in Razorpay. In **Transactions → Payments**, open the matching captured payment, choose the refund action, review the amount and select full or partial refund. Choose normal refund by leaving **Refund Instantly** unselected if that is your intended speed; review any displayed instant-refund fee before confirming. [Official refund instructions](https://razorpay.com/docs/payments/refunds/issue/).

ELAM receives the refund events and can also reconcile payment status. It records processed refund totals separately from pending refunds. A created or pending refund is not presented as fully completed. Partial or pending refunds keep the order for review instead of making it automatically dispatchable. A full processed refund is recorded as refunded. Stock is not automatically returned solely because money was refunded; reconcile returned/cancelled goods deliberately in inventory.

**The website does not issue Razorpay refunds or send money automatically.** Do not use the old manual-UPI refund-recording path for a Razorpay payment. Razorpay documents `pending`, `processed` and `failed` refund states, and a partial refund may leave the provider payment itself in `captured`. [Refund states](https://razorpay.com/docs/payments/refunds/) and [partial-refund behaviour](https://razorpay.com/docs/payments/refunds/issue/).

## 10. Switch production to Live Mode

After successful staging checks and account approval:

1. Use the production database and approved public HTTPS domain. Set production `SITE_URL` to that origin.
2. Switch Razorpay Dashboard to **Live Mode** and generate the Live Key ID and Key Secret using the API-key screen from step 3. Confirm the key starts with `rzp_live_`.
3. Put those two live values in the production server environment. Keep `ELAM_PAYMENT_PROVIDER=auto` and confirm that the selected payment method is Razorpay with the intended Live credentials.
4. Generate a distinct production webhook secret and create the **Live Mode** webhook for the production endpoint with the same seven events.
5. Verify production capture settings, restart/redeploy, and create a fresh production order. An order created under Test Mode cannot be reused under Live Mode.
6. Make a small, deliberate live purchase using a supported method. Check the captured payment, matching ELAM confirmation, stock, delivery logs and the settlement information in Razorpay. This is a real transaction with the applicable provider charges.
7. Check the same flow on a phone, including returning from the payment app and reopening the private order link.

Test payments are simulations and do not become real payments when keys change. Keep Test and Live environments separate. Existing pending Razorpay orders need credentials for the same merchant account and mode that created them; changing to another merchant account can prevent reconciliation even if both keys are Live keys.

This code update does not create a free-processing entitlement or change Razorpay's contract. Review the charges and settlement terms shown for your account before opening Live Mode to customers.

## Use manual UPI while gateway setup is unfinished

With `ELAM_PAYMENT_PROVIDER=auto` or no provider setting, incomplete/absent gateway settings select the configured manual UPI method. An older explicit `razorpay` setting also permits this setup fallback. The manual method requires a valid receiving UPI ID and payee name. No Razorpay account, keys or webhook is needed to open that flow.

To keep manual UPI selected even when gateway credentials exist, set:

```dotenv
ELAM_PAYMENT_PROVIDER=manual_upi
ELAM_MERCHANT_UPI_ID=YOUR_REAL_RECEIVING_UPI_ID
ELAM_UPI_PAYEE_NAME=YOUR_REAL_PAYEE_NAME
```

Restart after the change. In that mode, customers pay a direct UPI request and an administrator verifies the actual bank credit; automatic Razorpay confirmation does not apply. Existing orders retain their recorded provider. Keep the configuration and webhook needed for unresolved Razorpay orders until those orders and refunds are reconciled. Changing the new-order provider is not a migration of previous payments.

The setup fallback applies when creating a new order. A gateway API failure, timeout or failed payment does not switch an already saved Razorpay order to a QR payment. An uncertain result stays associated with its existing provider/order so it can be reconciled without a second unrelated payment. Unsupported provider names remain configuration errors.

## Troubleshooting

| Symptom | Check next |
| --- | --- |
| Ordering remains closed | The admin Open ordering switch, `ENABLE_CHECKOUT`, valid provider settings, bag secret, Supabase connection and delivery configuration. Restart after environment edits. |
| New orders use manual UPI instead of Razorpay | Check the provider setting and all three gateway settings. `auto` and legacy `razorpay` use manual UPI when gateway configuration is incomplete. |
| You want manual UPI despite existing gateway credentials | Set `ELAM_PAYMENT_PROVIDER=manual_upi` and restart. Preserve credentials needed for older Razorpay orders. |
| A saved Razorpay order says payment setup is unavailable | Check its original account/mode, actual Key ID/Secret pair, webhook secret, migrations and server access. That order will not change provider. |
| Provider order is still being checked after a timeout | Reuse that order's status action. Do not start a replacement payment just to dismiss the message. The server avoids a blind duplicate provider-order POST. |
| Payment stays authorized | Review automatic-capture settings and the actual Dashboard payment state. |
| Payment succeeded in Razorpay but not in ELAM | Check the exact order/payment identity, webhook delivery/secret, database availability and the page's status action. |
| Webhook returns 401 | The endpoint secret and `RAZORPAY_WEBHOOK_SECRET` differ, the wrong deployment/mode received the event, or the signed body was altered in transit. |
| Webhook times out or returns 5xx | Check application/database/provider response times and logs. Fix the underlying problem, then retry the event; do not disable authentication. |
| Local checkout works, but no webhook arrives | A localhost URL is not publicly reachable. Use the staging HTTPS endpoint or an appropriately configured public tunnel. |
| Simulated success but no real settlement | Test keys do not move real money. Confirm Live Mode only after approval and staged tests. |
| Order says review after payment | Inspect expired/cancelled orders, stock, amount mismatch and pending/partial refunds. Review is not an invitation to charge again. |
| Refund was created but ELAM is not fully refunded | Check whether it is pending/failed/partial. ELAM waits for verified processed amounts. |

## What this release verifies, and what remains for setup

The isolated tests cover signed quote tampering and expiry, checkout/webhook signatures, strict amount/order/currency matching, malformed provider responses, timeout and duplicate handling, inventory and refund transitions, and admin operation replay. They do not demonstrate your account's approval, your deployed webhook's delivery, an actual Razorpay Test Mode checkout, a real UPI payment or a bank settlement. Complete steps 8 and 10 in your own environments before considering those paths verified.
