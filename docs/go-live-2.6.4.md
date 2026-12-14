# Take ELAM 2.6.4 live on free hosting

Prepared **9 December 2026**. This guide uses **Netlify Free + Supabase Free + Razorpay**. It replaces the paid-host recommendation in the 2.6.3 guide. No hosting account, live payment, provider approval or production database change has been performed for you.

## 1. What you already have, and where it goes

**ELAM already has a backend. Deploy the whole project to one Netlify site; you do not need a separate Express server or a second Render deployment.**

| Part | What it does | Where it runs |
|---|---|---|
| ELAM frontend | Shop, product pages, bag, checkout, animations and admin screens | Netlify serves the Next.js application and static assets |
| ELAM backend | Validates requests, calculates totals, creates orders, verifies payments, handles uploads and protects admin actions | Next.js server functions on the same Netlify deployment |
| Supabase | Stores products, orders and payment records; handles administrator authentication and private image storage | Your existing Supabase project |
| Razorpay | Collects payments and sends signed payment/refund notifications | Your Razorpay account |
| Payment maintenance | Retries saved notifications and releases expired stock reservations | The supplied Netlify scheduled/background functions |

Netlify's current Next.js adapter supports App Router, API routes, server rendering and `next/after`; it creates the required server functions during deployment. You deploy source through Git, rather than uploading a static export. [Next.js on Netlify](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/), [Next.js 16 support](https://www.netlify.com/changelog/next-js-16-deploy-on-netlify/).

### Why choose Netlify Free instead of Render Free?

Netlify explicitly allows commercial products on Free. Its allowance is limited, but this is a practical starting point for a small shop. Render Free can run this app as a Node **Web Service**, but it sleeps after 15 minutes without incoming traffic and can take about a minute to restart. Its background-worker and cron services are not free. That delay is awkward for shoppers and payment notifications. Render also describes Free instances as unsuitable for production. [Netlify commercial-use FAQ](https://www.netlify.com/solutions/web-applications/), [Render Free limits](https://render.com/docs/free), [Render service types](https://render.com/docs/your-first-deploy).

The Netlify setup below adds scheduled payment recovery without paying for a separate worker. It still needs a real hosted test: a free plan is not an uptime guarantee. Free Netlify functions normally run in Ohio; choosing a different function region requires a higher plan, so measure response times from Kerala after deployment. [Function configuration](https://docs.netlify.com/build/functions/configuration/).

## 2. What this will cost

| Item | Starting charge | What to watch |
|---|---:|---|
| Netlify Free | ₹0/month | Shared 300-credit monthly allowance; projects pause when exhausted |
| Supabase Free | ₹0/month | Database, image storage and traffic limits; inactivity pausing |
| A generated `your-name.netlify.app` address with HTTPS | ₹0 | A purchased custom domain is optional and separately priced |
| Razorpay standard gateway | Usually a fee on successful payments | Standard domestic rate is generally 2% plus GST on that fee; actual merchant/method terms apply |
| Administrator recovery email | Depends on your email provider | A suitable free SMTP allowance may be enough; setup and sending-domain requirements vary |

**Hosting can start at ₹0; processing real Razorpay payments is a separate cost.** Under the standard 2% rate plus 18% GST on the fee, a ₹500 payment costs ₹10 + ₹1.80 = **₹11.80**, leaving ₹488.20 before any other applicable adjustments. The standard gateway has no setup or annual maintenance charge. Promotions, payment-method rates and optional services can differ, so check your own Dashboard agreement. [Razorpay pricing](https://razorpay.com/pricing/), [GST example](https://razorpay.com/solutions/e-commerce/).

### Understand Netlify credits before deploying repeatedly

The current Free allowance is **300 credits per month with a hard limit**. A successful production deploy uses 15 credits; function compute uses 10 credits per GB-hour; delivered bandwidth uses 20 credits/GB; web requests use 2 credits per 10,000. Free does not automatically bill overages: projects pause when the allowance is consumed. The allowance is shared across your team's projects. [Credit rates](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/), [Free plan limits](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/).

For illustration, four production deploys use 60 credits; 3 GB of traffic uses 60; 5 GB-hours of ordinary application functions uses 50; 50,000 requests use 10. The five-minute maintenance schedule runs 8,640 times in 30 days. If its dispatcher and worker together average two seconds at the default 1 GB allocation, their compute adds about 48 credits. That example totals about **228 credits**, before any scheduler traffic not already counted. These are assumptions to explain the bill, **not measured ELAM usage or a guarantee**. Watch actual duration, image traffic and deploy counts. Test locally before publishing every small change.

Supabase Free currently includes a 500 MB database, 1 GB file storage and separate 5 GB uncached/5 GB cached egress allowances. It permits up to two active Free projects and may pause a project after a week of inactivity. Monitor its Dashboard independently of Netlify. [Supabase pricing](https://supabase.com/pricing).

## 3. Install the correct patch locally

Stop the development server with **Ctrl+C** and keep a private backup of the current project. Use the patch matching the version you actually have:

| Your current `/version` | Patch |
|---|---|
| 2.6.2 | `ELAM-2.6.2-to-2.6.4-patch.zip` |
| 2.6.3 | `ELAM-2.6.3-to-2.6.4-patch.zip` |
| Different or conflicting local source | Use the complete 2.6.4 source in a separate folder and reconcile your changes |

For example, after extracting the 2.6.2 patch into Downloads:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.2-to-2.6.4-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.2-to-2.6.4-patch/apply-patch.mjs
npm ci
npm run check
npm run dev:local
```

Substitute the 2.6.3 patch folder if appropriate. The installer checks the baseline, preserves your private environment and backs up affected files. If it reports conflicts, resolve them rather than forcing an overwrite. For the full source download, extract into a new folder and copy your private `.env.local` there, beside `package.json`.

Use **Node 24.22.3 / npm 11.19.1**, the release's tested toolchain. Open `http://127.0.0.1:3107/version` and confirm **2.6.4**. Local development continues to use `npm run dev:local`.

**There is no new SQL migration in this release.** An existing database must already have migrations **001–013**. Keep its tables, orders and stock. A fresh staging database needs the existing migrations applied in order; do not reset production to install a website patch.

## 4. Prepare private settings and a separate test environment

Use the existing Supabase project for real products/orders. If your Free project allowance permits, create a second Supabase project for staging, apply migrations 001–013, configure its administrator using the project setup instructions and create synthetic sample products. Connect that project to a separate Netlify site, for example `elam-staging`. Keep Razorpay Test keys there. Production gets its own Netlify site and production Supabase keys.

Both Netlify sites use their normal published production deployment. In this guide, **staging** means a separate test site; it does not mean Netlify's temporary Deploy Preview context. The supplied scheduled function only runs for the current published production deployment, with the matching canonical site origin.

### Replace the secrets previously exposed in chat

Bag signing, webhook signing and maintenance secret values were previously pasted into the conversation. Generate new, separate values before the live launch. First close new ordering and reconcile outstanding payments. Changing the bag secret invalidates existing bags, signed checkout attempts and recovery grants; it does not delete database orders. Preserve references to pending orders.

Run this command three times and save each result privately under the appropriate name:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use different values for `ELAM_BAG_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and `ELAM_MAINTENANCE_SECRET`, and different staging/production secrets. Update the matching Razorpay webhook when changing its secret. Keep valid Supabase keys unless those were also exposed. Remove unused `SHOPIFY_*` and `TRUSTED_BUYER_IP_HEADER` entries from this project's deployment configuration.

## 5. Put the project in a private GitHub repository

Create a private repository in your personal GitHub account, such as `elam-website`. Include the source folders, `package.json`, `package-lock.json`, `netlify.toml`, `netlify`, `src`, `public`, `scripts`, `supabase`, `docs` and the supplied `.gitignore`.

Keep real environment files, `node_modules`, `.next`, backup folders and test output out of Git. `.env.example` is the settings template and is safe to include. Before pushing, inspect the file list; `.gitignore` does not remove a secret that is already tracked or present in Git history.

For a new repository:

```bash
git init
git add .
git status --short
git diff --cached --stat
git commit -m "Prepare ELAM 2.6.4 for deployment"
git branch -M main
git remote add origin https://github.com/YOUR-USER/elam-website.git
git push -u origin main
```

Replace `YOUR-USER`. If Git is already configured, use the existing remote and normal commit/push process.

## 6. Create the Netlify site

1. Sign in at [Netlify](https://app.netlify.com/) and keep the **Free** plan.
2. Choose **Add new project / Import an existing project**, connect GitHub and select the private repository.
3. Select the intended branch, usually `main`. The base directory is the folder containing `package.json`; leave it empty when that is the repository root.
4. Confirm the **build command is `npm run build`** and **publish directory is `.next`**. The supplied configuration declares the functions directory. Let Netlify manage the Next.js adapter automatically.
5. Use **Node 24.22.3**. The included version file supplies this; you can also set `NODE_VERSION=24.22.3` in the Dashboard.
6. Set the environment variables below in **Project configuration → Environment variables**. They must be available to the build and Functions runtime. Do not put secrets inside `netlify.toml`.
7. Deploy, then find the generated `https://YOUR-SITE.netlify.app` address. Rename the site now if desired, before you configure callbacks and advertise it.
8. Set `SITE_URL` to that exact HTTPS origin, without a trailing slash or path, then redeploy. Keep it synchronized with the site's primary URL if adding a custom domain.

There is **no Start Command to set on Netlify** and no need to run `npm start` there. The adapter creates the backend functions from the build. Do not use drag-and-drop static deployment or `output: export` for this app. [Deployment guidance](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/), [Node build versions](https://docs.netlify.com/build/configure-builds/manage-dependencies/).

If an automatic deployment starts before you have the final hostname/settings, finish configuration and redeploy with ordering closed. Do not use a placeholder hostname to test checkout.

### Environment template for the host

Replace every `REPLACE_...` value privately. Test and production use the same variable names with different project/key values. Start closed and unindexed:

```dotenv
SITE_URL=https://REPLACE_WITH_THIS_SITE_PRIMARY_HOSTNAME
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
ELAM_MAINTENANCE_DRIVER=netlify
ELAM_RUN_MAINTENANCE=false

NODE_VERSION=24.22.3
AWS_LAMBDA_JS_RUNTIME=nodejs24.x
```

All Supabase values must belong to the same intended project. The server secret is a private secret/service-role key, not the publishable key. Do not create `NEXT_PUBLIC_...` versions of secrets. Set the Lambda runtime variable through the Dashboard; Netlify does not read that override from `netlify.toml`. **Redeploy after changing any runtime variables**, because already deployed functions retain their configuration. [Function runtime](https://docs.netlify.com/build/functions/configuration/).

Gateway values can remain empty on an initial closed deployment. With `auto`, complete Razorpay settings select Razorpay for new orders. Incomplete settings can select manual UPI if valid fallback details exist. To avoid confusing a gateway test with a real manual transfer, leave fallback UPI blank in staging. A saved order keeps its original provider; adding keys does not convert an existing manual order into a Razorpay order.

### Prevent production credentials reaching preview deployments

On the production project, go to **Project configuration → Developer settings → Continuous deployment → Branches and deploy contexts → Configure**. Disable Deploy Previews and set Branch deploys to **None**. Use the separate staging site for experiments. This is particularly useful on Free, where per-context secret customization is limited. [Disable previews](https://docs.netlify.com/deploy/deploy-types/deploy-previews/), [Disable branch deploys](https://docs.netlify.com/deploy/deploy-types/branch-deploys/).

### Optional custom domain

You can begin with the generated HTTPS address and submit that actual site to Razorpay; approval remains Razorpay's decision. If buying a domain, add it in Netlify's domain settings, copy its displayed DNS records to your domain provider, wait for HTTPS and make it the primary domain. Then update `SITE_URL`, rebuild, and update Supabase and Razorpay URLs. A custom domain is not required by this code. [Netlify domain guidance](https://docs.netlify.com/manage/domains/get-started-with-domains/).

## 7. Check Supabase, administrator access and storage

In **Supabase → Authentication → URL Configuration**, set the Site URL to this environment's exact public HTTPS origin and allow its recovery callback:

```text
https://YOUR-DOMAIN/api/session/recovery/callback
```

Keep the production and staging origins in their respective projects. Sign in at `/admin/login` and confirm the intended administrator can access `/admin`. Ordinary customers do not need an administrator account to order.

Test password recovery from `/admin/recovery`: request the email, open its link in the **same browser**, set a password and sign in again. Supabase's default mail service is restricted to team-member recipients, tightly rate limited and best effort. Configure a suitable SMTP provider for dependable administrator recovery; a provider's free allowance can be enough, but confirm its sending-domain and recipient rules. Buying a Supabase plan alone does not configure SMTP. [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

Upload a sample product photograph from a phone, confirm automatic compression, and check the saved image from a signed-out shop page. Keep private buckets and RLS policies intact. The client compression target fits Netlify's effective binary request limit of about 4.5 MB; if compression or upload fails, check the visible error and Functions logs rather than making a bucket public. [Upload limits](https://docs.netlify.com/build/functions/configuration/).

Arrange your own database backups on Free, plus separate copies of actual Storage image objects. Keep them private and test restoration into a separate project. Database backups do not contain Storage object bytes. [Supabase backup guidance](https://supabase.com/docs/guides/platform/backups).

## 8. Verify the new scheduled payment worker

In Netlify **Cloud compute → Functions**, find:

- **`elam-payment-dispatch`** — the scheduled dispatcher, every five minutes.
- **`elam-payment-worker`** — the authenticated background worker.

The dispatcher is restricted to the current published production deployment and matching canonical `SITE_URL`. For staging, use the staging site's own published primary address. Temporary preview URLs are not the scheduler target. A mismatch or missing variable should be corrected in settings, followed by a redeploy.

Use the dispatcher's **Run now** control, then inspect its logs. On an empty queue, expect `released=0 queue=empty` (or a positive released count); no background invocation is needed in that case. When work is due, expect `payment_worker=accepted`, then inspect `elam-payment-worker` for its processed/failed counts and verify the actual order state. An HTTP 202 is only acceptance, not completed verification. If a published production run has no maintenance log, check the driver, published context and primary `SITE_URL` match. Leave the five-minute schedule active after the browser is closed. This worker uses saved database leases and idempotency; it does not trust a customer's payment-button click as proof of payment.

The background worker exists because Netlify scheduled functions have a 30-second execution limit, whereas background functions can run for up to 15 minutes on the current credit-based Free plan. New webhooks normally begin processing immediately; five-minute maintenance is the recovery/cleanup path and is not a promise that every payment takes five minutes. [Scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/), [Background functions](https://docs.netlify.com/build/functions/background-functions/).

Do not add a second external cron or set `ELAM_RUN_MAINTENANCE=true` on Netlify. That flag belongs to the separate always-on Node runner. The Netlify setup needs no new Supabase SQL job.

## 9. Test Razorpay on the staging site

1. Switch Razorpay Dashboard to **Test Mode**.
2. Open **Account & Settings → API keys**, generate a test pair and enter the `rzp_test_...` ID and matching secret in staging's Netlify settings.
3. Create a **Test Mode webhook** for the URL below. Enter the same separate secret as staging's `RAZORPAY_WEBHOOK_SECRET`.
4. Select the seven events listed below and verify **automatic capture** in the payment/capture settings.
5. Redeploy staging. Changing Razorpay's Dashboard mode alone does not change your website's keys.

```text
https://YOUR-STAGING-DOMAIN/api/payments/razorpay/webhook
```

Handled events:

- `payment.authorized`
- `payment.captured`
- `payment.failed`
- `order.paid`
- `refund.created`
- `refund.processed`
- `refund.failed`

Authorization alone is not a confirmed order; ELAM verifies captured payment data. Webhook delivery must reach the public endpoint without a login wall. [API keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys), [Webhooks](https://razorpay.com/docs/webhooks/setup-edit-payments), [Capture settings](https://razorpay.com/docs/payments/payments/capture-settings).

Create a sample product with stock and valid delivery settings. Set staging `ENABLE_CHECKOUT=true`, redeploy, then enable **Open ordering** in ELAM admin. Keep indexing false. Check configuration locally using a private file containing the staging host's values:

```bash
node --env-file=.env.staging.local scripts/check-production.mjs --payment razorpay-test --stage preview
```

The checker is read-only and prints no secret values. It checks configuration, not account approval, actual webhooks or scheduled execution.

### Hosted test sequence

| Test | Expected result |
|---|---|
| Open shop, product and gallery on desktop/mobile | Images load, text is readable, no horizontal page overflow |
| Open mobile menu and follow links | Menu works with touch; content remains reachable |
| Add a pack, update quantity, remove/re-add | Bag count and totals match; buttons show pending feedback |
| Enter supported/unsupported delivery PINs | Supported address gets an exact quote; unsupported address gets clear feedback |
| Place a new test order | Razorpay Checkout opens with the expected amount |
| Successful simulated payment | Razorpay Test record and ELAM paid status agree; stock changes once |
| Failure, modal dismissal and retry | No false paid status or duplicate order; same order can be recovered |
| Close browser after completing another payment | Webhook/worker updates the order independently |
| Refund a test payment | Provider and ELAM refund state agree; physical stock is not automatically invented |
| Reload/reopen the private order page | Saved state remains available; do not require another payment |
| Upload/change a product photo in admin | Compression/upload feedback and saved image work |

Where Test Checkout offers UPI ID entry, Razorpay documents `success@razorpay` and `failure@razorpay`. Its current Test Mode can report a cancellation as success; use the documented failure simulation when testing that path. Test Mode does not prove real QR scanning, app hand-off or settlement. Do not send real money to the old manual UPI QR as a gateway test. [Razorpay UPI tests](https://razorpay.com/docs/payments/payments/test-upi-details).

## 10. Complete website approval and switch production to Live

Publish accurate product and business information on the final production address. These existing ELAM pages can supply the links Razorpay asks for:

| Information | Path |
|---|---|
| About the family/business | `/story` |
| Contact | `/contact` |
| Products/prices | `/shop` |
| Terms | `/policies/terms` |
| Privacy | `/policies/privacy` |
| Returns/refunds | `/policies/returns` |
| Business details | `/policies/business` |

Enter the actual content in admin Shop information and check each page while signed out. Razorpay's website review asks for relevant policy/pricing links and a sample invoice. Customer ordering does not require login, so select that option if the review form asks; do not supply your administrator password. ELAM's public-profile fields remain optional for the application's ordering switch, but that does not remove Razorpay's separate approval requirements. [Website approval](https://razorpay.com/docs/payments/dashboard/account-settings/business-website-details).

Confirm that the approved merchant identity, business category and settlement bank correspond to the actual ELAM/Jannath Food Products selling arrangement. Personal signup/KYC completion alone does not establish approval for every selling arrangement.

Once Razorpay approves the website/account for live integration:

1. Switch its Dashboard to **Live Mode** and generate a separate `rzp_live_...` key pair.
2. Add that pair to the **production** Netlify project, with production's Supabase values and unique secrets.
3. Create a **Live Mode webhook** at `https://YOUR-DOMAIN/api/payments/razorpay/webhook`, using production's matching webhook secret and the same seven events.
4. Verify Live automatic capture and the intended settlement bank.
5. Redeploy and check `/version`, admin sign-in, product pages and scheduled-worker logs.

Keep Test credentials and unresolved test work in staging. Existing orders retain their saved provider/mode. Do not rewrite old orders by changing environment values or deleting payment records.

## 11. Open ordering, test a real payment, then announce

Review real product prices, pack weights, packed shipping weights, stock, storage/allergen information, delivery coverage and postage in admin. Remove sample products and placeholder policies.

Set **`ENABLE_CHECKOUT=true`** in production and redeploy. Enable and save **Open ordering** in admin. Both controls must be open. Run the final configuration check against a private local copy of the production host settings:

```bash
node --env-file=.env.production.local scripts/check-production.mjs --payment razorpay-live --stage live
```

Then place one small legitimate Live order before inviting customers. Confirm the correct amount/payee, captured payment in Razorpay, successful webhook delivery, paid status in ELAM, one stock deduction and the order visible in admin. Check eventual bank settlement separately: captured payment and settlement are different stages. If refunding this check, confirm the real provider refund and ELAM state and handle physical stock separately.

Try the main journey on desktop, real Android Chrome and iPhone Safari where available. Also try Instagram's in-app browser and its system-browser fallback. Check touch buttons, narrow checkout fields, the jar lid's highest position, page scrolling, payment app return and private order tracking. The supplied desktop/mobile emulation and isolated payment tests do not replace these real-device/provider checks.

When content and transactions are ready, set **`ELAM_INDEXING_ENABLED=true` and rebuild/redeploy**. Search directives are generated at build time. Confirm `/version` shows 2.6.4 and the homepage/robots/sitemap are correct, then share the address. A noindex setting does not make a staging URL private.

## 12. First-week operation and recovery

Check Netlify credits, Supabase storage/traffic, Razorpay webhook deliveries and new orders daily during the initial launch. The five-minute schedule has an ongoing compute cost even when activity is low; use the actual function-duration dashboard to track it. Investigate repeated worker errors, disabled webhooks and old pending payments before asking anyone to pay again.

Confirm paid status before fulfilment, book the actual postal/courier service and update packing/shipped/delivered stages with the real tracking reference. Automatic shipping labels, customer email and SMS confirmations are not implied by deployment; this release uses private on-site order/payment pages and admin fulfilment controls.

If something breaks, close **Open ordering** in admin while preserving the live webhook, worker, credentials and database so existing payments can reconcile. Roll back to a compatible known-good code deployment if needed. Do not reset the database or delete order history. Act before the free quota is exhausted: a paused site also loses its checkout and webhook availability. If a service does pause, stop promoting checkout, reconcile existing payments against Razorpay records and restore service before reopening; provider webhook retries are not unlimited. Netlify Free cannot buy extra credits without a plan change; otherwise its allowance refreshes at the next billing cycle. [Paused projects](https://docs.netlify.com/manage/accounts-and-billing/billing/resume-paused-projects/).

You can remain on free hosting while measured use fits. The first real data to review are hosting usage, payment fees, postage, abandoned orders and customer questions; those determine the next operational changes.
