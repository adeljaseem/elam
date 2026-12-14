# Take ELAM 2.6.3 live

Prepared 9 December 2026. This guide describes the deployment you should perform; no hosting subscription, account configuration or live payment has been completed for you.

## 1. Choose the launch setup and budget

Use **Railway Hobby for one always-running Node service**, your **existing Supabase project for production data**, and **Razorpay Standard Checkout**. Hobby is the budget choice for a small initial launch; Railway positions Pro for production teams, and Hobby does not provide an SLA. The supplied production runner starts the website and periodically processes saved payment notifications. It continues working when customers close their browsers.

| Item | Starting cost | What changes the bill |
|---|---:|---|
| Railway Hobby | $5/month minimum, including $5 of resource usage | Memory, CPU, outbound traffic and additional services |
| Supabase Free | $0 within its limits | Free projects can pause after a week of inactivity; no automatic database backups |
| Supabase Pro, recommended for real orders | From $25/month, covering one Micro instance through included compute credit | Additional projects, larger compute and excess usage |
| Razorpay standard domestic gateway | Usually 2% plus 18% GST on that fee | Successful payment volume, payment method, merchant agreement and optional services |

Railway's total is the higher of its minimum and metered resource charges: $3 of usage produces a $5 bill; $7 produces a $7 bill. Railway Hobby plus one Supabase Pro project therefore has an approximately **$30/month infrastructure floor**, before additional usage, domain registration, email service, taxes and payment charges. This is a starting budget, not a measurement or guaranteed ELAM bill. Monitor actual usage after deployment. [Railway pricing](https://docs.railway.com/pricing/plans), [Railway terms](https://railway.com/legal/terms), [Supabase pricing](https://supabase.com/pricing).

At Razorpay's standard 2% rate, a ₹500 payment incurs ₹10 fee plus ₹1.80 GST: **₹11.80 total**, leaving ₹488.20 before other applicable adjustments. The standard gateway does not have a fixed monthly subscription, setup fee or annual maintenance fee. Method-specific rates, account offers and optional instant settlement or other products can differ; use the actual terms shown in your Dashboard. [Razorpay pricing](https://razorpay.com/pricing/), [GST explanation](https://razorpay.com/solutions/e-commerce/).

Vercel Pro is an alternative starting at $20/month. Vercel's free Hobby terms are for personal, non-commercial use. This release's persistent Node worker needs a different scheduler on Vercel, so follow the Railway path here. [Vercel pricing](https://vercel.com/pricing), [Vercel terms](https://vercel.com/legal/terms).

## 2. Apply the patch and keep a recoverable copy

Stop the local server with **Ctrl+C**. Keep a private backup of your current project and a separate database backup. Extract `ELAM-2.6.2-to-2.6.3-patch.zip` into Downloads. Select **Node 24** with your version manager first (the tested version is 24.22.3). Then, from your existing, unchanged 2.6.2 project:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.2-to-2.6.3-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.2-to-2.6.3-patch/apply-patch.mjs
npm ci
npm run check
npm run dev:local
```

Adjust the extracted patch path if necessary. If the installer reports conflicting files or a different base version, keep that report and resolve the differences; do not force the patch over them. The patch preserves your private environment file and backs up affected source files. Open `http://127.0.0.1:3107/version` and confirm **2.6.3**.

The tested runtime is **Node 24.22.3 with npm 11.19.1**. Check `node --version` and `npm --version`; select that runtime with your Node version manager before installation. This patch requires **no new SQL** when your database already has migrations **001–013**. Preserve the existing production database and order history. Do not reset it to install a website patch.

## 3. Prepare secrets and separate production from testing

Three secret values were previously pasted into the conversation: bag signing, webhook signing and maintenance authentication. Replace those exposed values with independently generated secrets. First close new ordering in admin and reconcile existing pending payments. A bag-secret change invalidates old bags, signed checkout attempts and recovery grants; it does not erase database orders. Keep references to outstanding orders before rotation.

Run this command **three separate times**, saving each result privately under its intended variable:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Never reuse one result for all three settings. The webhook secret must also be updated in the corresponding Razorpay webhook configuration. Keep valid Supabase keys unless those keys were also exposed or need rotation.

Use a **separate Supabase project with synthetic data for staging**. Apply fresh migrations 001–013 there in order, configure a test administrator, and create sample products through admin. A temporary second Railway service can use that project's keys and Razorpay Test keys. It adds metered hosting usage; check the Supabase plan/project allowance too. Do not point your test checkout at the production orders database. Delete or stop the temporary hosting service when testing is finished and outstanding test work is resolved.

Remove unused `SHOPIFY_*` and `TRUSTED_BUYER_IP_HEADER` entries from this project's deployment variables. This release uses Supabase plus the selected Razorpay/manual UPI flow.

## 4. Put the source in a private GitHub repository

Create a **private** repository in GitHub, for example `elam-website`. Upload the source, including `package.json`, `package-lock.json`, `src`, `public`, `scripts`, `supabase`, `docs`, and the supplied `.gitignore`.

Keep `.env.local`, `.env.production.local`, credentials, `node_modules`, `.next`, patch backups and test-results folders out of Git. The supplied `.gitignore` excludes these; `.env.example` contains setting names and is safe to include. If you already use Git, inspect the staged files: ignoring a file does not remove an already tracked secret or its history.

For a new repository, after reviewing the files:

```bash
git init
git add .
git status --short
git diff --cached --stat
git commit -m "Prepare ELAM 2.6.3 for deployment"
git branch -M main
git remote add origin https://github.com/YOUR-USER/elam-website.git
git push -u origin main
```

Replace `YOUR-USER`. For an existing repository, use its existing remote and normal commit/push process. Do not publish real secrets to make a deployment work; Railway receives them separately.

## 5. Create the Railway service

1. Sign in to Railway and select the Hobby plan for this initial deployment.
2. Choose **New Project → Deploy from GitHub repo** and connect the private repository.
3. Select the repository root containing `package.json` as the service root.
4. Open the service settings and set **Build Command** to `npm run build`.
5. Set **Start Command** to `npm run start:production`.
6. Set the healthcheck path to **`/version`**, with a **300-second** deployment healthcheck timeout.
7. Start with **one replica**. Choose **Singapore** if appropriate for your existing Supabase region; keeping the app near its database matters more than changing the database region for this guide.
8. Turn **Serverless/sleeping off** so the service and payment worker stay running.
9. Add the variables below, then deploy.

Use the Dashboard settings; a Dockerfile or `railway.json` is not needed for this setup. Consult current Railway configuration guidance before copying older infrastructure-as-code examples. [Quick start](https://docs.railway.com/quick-start), [Node detection and install settings](https://railpack.com/languages/node/), [regions](https://docs.railway.com/deployments/regions), [Serverless](https://docs.railway.com/deployments/serverless), [configuration](https://docs.railway.com/infrastructure-as-code).

### Private service variables

Enter these in **Railway service → Variables**. Replace every `REPLACE_...` value. Generate the service domain using the steps below to obtain the real `SITE_URL`. If Railway starts an automatic build before configuration is complete, finish the variables and redeploy before testing. Start with ordering closed and indexing disabled. For the first deployment, gateway values can remain empty until the appropriate keys are ready; new orders stay closed.

```dotenv
SITE_URL=https://REPLACE_WITH_THIS_SERVICE_PUBLIC_HOSTNAME
ENABLE_CHECKOUT=false
ELAM_INDEXING_ENABLED=false

SUPABASE_URL=https://REPLACE_WITH_PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=REPLACE_WITH_PROJECT_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY=REPLACE_WITH_PRIVATE_SERVER_SECRET

ELAM_BAG_SECRET=REPLACE_WITH_NEW_RANDOM_BAG_SECRET
ELAM_PAYMENT_PROVIDER=auto
ELAM_MERCHANT_UPI_ID=
ELAM_UPI_PAYEE_NAME=

RAZORPAY_KEY_ID=REPLACE_WITH_MATCHING_TEST_OR_LIVE_KEY_ID
RAZORPAY_KEY_SECRET=REPLACE_WITH_ITS_MATCHING_KEY_SECRET
RAZORPAY_WEBHOOK_SECRET=REPLACE_WITH_NEW_RANDOM_WEBHOOK_SECRET

ELAM_MAINTENANCE_SECRET=REPLACE_WITH_NEW_RANDOM_MAINTENANCE_SECRET
ELAM_RUN_MAINTENANCE=true

RAILPACK_NODE_VERSION=24.22.3
RAILPACK_NODE_NPM_INSTALL=npm ci
RAILWAY_DEPLOYMENT_DRAINING_SECONDS=90
```

The three Supabase values must belong to the same intended project. `SUPABASE_SECRET_KEY` is a private server secret or supported legacy service-role key, never the public/publishable key. The bag, webhook and maintenance secrets must differ. Do not create `NEXT_PUBLIC_...` versions of secret variables.

Railway supplies `PORT`; do not hardcode local port 3107. The production runner listens on `0.0.0.0:$PORT`. Keep `ELAM_RUN_MAINTENANCE=true` with the production start command. Ordinary `npm start` runs Next without the supplied maintenance loop. The 90-second deployment drain gives the runner time to shut down gracefully. [Railway variables](https://docs.railway.com/variables/reference).

Optional fallback UPI values must be the actual receiving UPI ID and exact payee name. With `auto`, incomplete gateway settings can select manual UPI for **new** orders if valid fallback details exist. Staff must verify every bank credit manually. Existing orders retain their saved provider, and a Razorpay outage never converts a saved gateway order into a manual one.

### Get the HTTPS address

In **Settings → Networking → Public Networking**, choose **Generate Domain**. If the domain is unavailable until the first deployment, leave `SITE_URL` empty for that initial closed deployment; do not use the placeholder hostname for checkout testing. Set `SITE_URL` to that exact HTTPS origin, without a path or trailing slash, then redeploy. Use the generated hostname temporarily if you do not own a domain yet.

For a custom domain, add it in Railway and copy the exact **CNAME and TXT records** displayed into your domain provider's DNS settings. Wait for verification/SSL, update `SITE_URL`, rebuild, and update Supabase and Razorpay URLs. Do this before advertising or submitting a final domain for provider approval. [Domain setup](https://docs.railway.com/networking/domains/working-with-domains).

`/version` confirms the running release and process response. Railway deployment healthchecks are not ongoing uptime or database checks; add a separate uptime monitor. Configure spending alerts. Understand that a hard spending limit can stop the website and webhooks when reached. [Healthchecks](https://docs.railway.com/deployments/healthchecks), [cost controls](https://docs.railway.com/pricing/cost-control).

## 6. Finish Supabase production setup

Keep your existing production tables, administrator allowlist, RLS policies and private image buckets. Verify migrations 001–013 are already present. Do not make a bucket public or disable RLS to solve a login/upload problem.

In **Supabase → Authentication → URL Configuration**, set the Site URL to the production HTTPS origin and allow the exact recovery callback:

```text
https://YOUR-DOMAIN/api/session/recovery/callback
```

Use the staging project's corresponding origin in staging. Configure a **custom SMTP provider**, then test password recovery with the actual administrator address from a signed-out browser. Supabase's default email service is intended for testing, has recipient/rate restrictions and does not provide dependable production delivery. [SMTP guidance](https://supabase.com/docs/guides/auth/auth-smtp).

Sign in on the deployed website. Confirm admin access, upload a product photo, check automatic compression and the resulting public image, and verify a draft remains private. Confirm the delivery settings and saved product prices can be read back.

Arrange database backups and a separate backup of actual Storage image objects. Pro includes seven days of daily database backups, but those backups do **not** contain Storage object bytes. On Free, arrange your own database backups. Test recovery into a separate project before depending on a backup. [Backups](https://supabase.com/docs/guides/platform/backups).

## 7. Test Razorpay on the staging site

Switch Razorpay Dashboard to **Test Mode**, open **Account & Settings → API Keys**, and generate a test pair. Put the `rzp_test_...` key ID and its matching secret in staging. Changing the Dashboard mode alone does **not** change your website's credentials.

Create a Test Mode webhook for:

```text
https://YOUR-STAGING-DOMAIN/api/payments/razorpay/webhook
```

Enter staging's `RAZORPAY_WEBHOOK_SECRET` exactly, and select these seven handled events:

- `payment.authorized`
- `payment.captured`
- `payment.failed`
- `order.paid`
- `refund.created`
- `refund.processed`
- `refund.failed`

Check **automatic capture** in Razorpay's payment settings. Authorization alone is not a paid/fulfillable ELAM order. Redeploy after changing environment variables. [API keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys), [webhooks](https://razorpay.com/docs/webhooks/setup-edit-payments), [capture settings](https://razorpay.com/docs/payments/payments/capture-settings).

On staging, set `ENABLE_CHECKOUT=true`, keep `ELAM_INDEXING_ENABLED=false`, and enable **Open ordering** in ELAM admin. Add a sample product with stock and valid Kerala delivery settings. Run the configuration check inside the host environment:

```bash
npm run launch:check -- --payment razorpay-test --stage preview
```

Then test this sequence:

1. Open the shop, select a pack, add it to the bag, change quantity and remove/re-add it.
2. Enter a supported delivery PIN and check subtotal, postage and exact final amount.
3. Place a **new** order and open Razorpay Checkout. An old manual UPI order continues to show manual instructions by design; it is not converted by adding keys.
4. Where Checkout offers test UPI ID entry, use `success@razorpay` for success and `failure@razorpay` for failure. Mock netbanking can also offer success/failure choices. Follow the Dashboard's current supported test methods.
5. Confirm success reaches paid in ELAM and appears in Razorpay Test Mode; refresh/reopen the private order page and confirm stock changed once.
6. Try failure, closing the payment modal and retrying the same order, slow/disconnected network and a page reload. Do not create replacement orders merely because a response was slow.
7. Complete another test payment and close the customer browser. Confirm the webhook/maintenance path updates the order independently.
8. Exercise a test refund in Razorpay and confirm its state in ELAM. Returned money must not automatically create physical stock.

Current Razorpay UPI Test Mode can report a cancellation as successful. Test IDs simulate payments; they do not prove actual QR scanning, app hand-off or bank settlement. Verify those separately with a controlled Live transaction on a real phone. [Current UPI test behavior](https://razorpay.com/docs/payments/payments/test-upi-details).

## 8. Obtain approval and connect Live Mode

Publish accurate business and customer information on the final production domain. Razorpay website review asks for the website, product/pricing information, policy pages and requested supporting information such as a sample invoice. Use these existing ELAM pages, replacing `YOUR-DOMAIN` with your final hostname:

| Information | URL |
|---|---|
| About the family/business | `https://YOUR-DOMAIN/story` |
| Contact | `https://YOUR-DOMAIN/contact` |
| Products and pricing | `https://YOUR-DOMAIN/shop` |
| Terms | `https://YOUR-DOMAIN/policies/terms` |
| Privacy | `https://YOUR-DOMAIN/policies/privacy` |
| Returns and refunds | `https://YOUR-DOMAIN/policies/returns` |
| Business details | `https://YOUR-DOMAIN/policies/business` |

Enter real policy and business text in admin Shop information; empty placeholders are not completed policy pages. Check every URL while signed out before submitting it.

ELAM's optional public-profile fields do not gate application checkout, but that does not waive Razorpay's approval requirements. Confirm the merchant identity, business category and settlement bank match the actual ELAM/Jannath Food Products selling arrangement. Completing personal signup/KYC alone does not establish approval for every business arrangement or payment method. [Website review](https://razorpay.com/docs/payments/dashboard/account-settings/business-website-details).

1. Submit the final domain through **Account & Settings → Business website details** and resolve outstanding review requests.
2. Once eligible, switch to **Live Mode** and generate a separate `rzp_live_...` key pair.
3. Put that pair in the **production** Railway variables. Leave Test keys only in staging/local testing.
4. Create a **Live Mode** webhook at `https://YOUR-DOMAIN/api/payments/razorpay/webhook`, using production's matching secret and the same seven events.
5. Verify automatic capture and the intended settlement bank in Live Mode.
6. Redeploy. Confirm the worker is running and there are no credential errors.

Do not switch a shared environment between Test and Live with unresolved test payments or queue work. Close/reconcile test orders before retiring that environment; keep staging separate. Previously stored orders keep their provider/mode and cannot be safely rewritten by editing environment settings.

## 9. Open carefully, then announce

Confirm real product prices, net pack weights, packed shipping weights, stock, allergens/storage details, delivery coverage and actual postage in admin. Remove sample content. Use both ordering controls: set **`ENABLE_CHECKOUT=true`** in the host, redeploy, then enable and save **Open ordering** in admin.

Before inviting customers, run in the production host environment:

```bash
npm run launch:check -- --payment razorpay-live --stage live
```

For a local configuration review using a private production environment file:

```bash
node --env-file=.env.production.local scripts/check-production.mjs --payment razorpay-live --stage live
```

This script checks configuration locally and prints no secrets. It does not contact Razorpay or Supabase, approve your account, confirm SMTP, or prove payment delivery. It warns if public indexing remains off. To run the production worker locally after a build, environment variables must be loaded explicitly:

```bash
node --env-file=.env.production.local scripts/start-production.mjs
```

Use staging credentials for ordinary local tests. For an intentional manual-only launch, select `ELAM_PAYMENT_PROVIDER=manual_upi` and run the check with `--payment manual-upi`; each payment then requires real receiving-bank verification.

Place one small legitimate Live order before wider promotion. Confirm the correct payee and amount, successful capture in Razorpay, successful webhook delivery, paid status in ELAM, stock consumed once, and the order visible in admin. Check eventual settlement separately: capture/payment confirmation is not the same as money having settled to your bank. If you refund the order, confirm the provider's refund and ELAM status; handle physical stock separately.

Repeat the critical customer journey on desktop, real Android Chrome and iPhone Safari where available. Try Instagram's in-app browser and the offered system-browser fallback. Check readable text, menu, product images, buttons, cart spacing, PIN feedback, payment return and order tracking on narrow screens. The supplied QA does not replace device-specific Live UPI checks.

When the final public content is ready, set **`ELAM_INDEXING_ENABLED=true` and rebuild/redeploy**. Search directives are generated during the build; simply restarting is insufficient. Preview noindex is not access control. Confirm `/version` still shows 2.6.3, then share the site.

## 10. Operate the first week and recover safely

The production runner performs a maintenance request after startup readiness, then waits about **60 seconds after each completed request** before the next one. It serializes its own calls; persisted database leases/idempotency protect work across restarts and deployment overlap. There is no need for an additional reservation-only cron when this payment worker runs.

Check Railway logs for recurring successful maintenance summaries. Zero processed/released counts are normal when there is no work. Investigate repeated 401/503 responses, disabled Razorpay webhooks, payments stuck pending and database connection failures. A web browser left open is not the payment worker. Keep the service awake and review resource usage/spending alerts.

Check new orders daily, verify paid status before fulfilment, update packing/shipped/delivered stages, book the courier/postal service and enter the actual tracking reference. Do not assume automatic shipping labels, customer email or SMS confirmations are implemented; this release provides on-site private order/payment pages and admin fulfilment controls.

If an issue appears, close **Open ordering** in admin to stop new orders. Keep the deployed payment endpoints, worker and valid credentials running while existing payments reconcile. Review pending money with Razorpay/bank records before telling a customer to pay again. Roll back the website to the last known-good compatible commit if needed; do not reset the database or delete order history. Restore backups only through a deliberate recovery procedure, accounting for payments received since the backup.

After the first week, review actual hosting usage, payment fees, delivery costs, abandoned checkout and customer questions. Those measurements determine whether to change capacity, shipping prices or the customer journey.
