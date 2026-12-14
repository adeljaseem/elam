# ELAM 2.6.5 — Razorpay checkout connection repair

Prepared **15 December 2026** for the saved **ELAM Website 2.6.4** source.

## What was established

On the provided private order page, **Check payment status** returned a normal pending-payment message. **Pay securely with Razorpay** failed before the payment window opened: the browser recorded **POST `/api/payments/razorpay/order` → HTTP 503**. The same failure occurred in ordinary desktop Chrome, as well as in the owner's Instagram-browser screenshot.

In 2.6.4, unrelated server failures were collapsed into “We could not confirm the payment status.” That message did not accurately describe this order-opening failure. It does not establish that a payment was completed and lost.

The affected order has Test mode stored. The owner reports replacing the live keys and redeploying, but the active server credentials were not available for authenticated inspection. The original error alone cannot distinguish a rejected key pair, API access restrictions, an invalid request, a provider outage, timeout or unexpected response. This patch fixes misleading feedback and old-order mode handling, and provides a way to diagnose the remaining configuration issue. It cannot change merchant credentials or provider approval.

## Changes

- Operation-specific customer messages and safe diagnostic codes for authentication, access, request, rate-limit, network, timeout, service and response failures.
- Sanitized function logs containing only code, operation, mode and actual provider HTTP status when available. Credentials, raw errors, response bodies and customer/order identifiers are excluded.
- **Admin → Shop information → Check Razorpay connection**: an authenticated, read-only check of the mode and API credentials actually running on that deployment. It makes one `GET /v1/orders?count=1`, creates no payment/order/refund and returns no provider records.
- Explicit old-order mode errors before the payment claim RPC. The database still enforces provider/mode under its own lock.
- Actionable feedback if an API secret was pasted with surrounding whitespace.

The existing visual design, provider selection, signature/capture checks, amount/currency matching, idempotency and uncertain-order recovery are preserved. **No SQL migration is required.**

## 1. Install the patch

Download and extract `ELAM-2.6.4-to-2.6.5-patch.zip`. Stop the local development server. With the archive in Downloads and your existing project at its usual path:

```bash
unzip ~/Downloads/ELAM-2.6.4-to-2.6.5-patch.zip -d ~/Downloads
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.4-to-2.6.5-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.4-to-2.6.5-patch/apply-patch.mjs
npm run typecheck
npm run build
```

Adjust the download path if needed. Do not copy the `payload` directory over the project manually. The installer verifies affected files, creates a source backup, and preserves `.env.local`, installed dependencies and database data. It stops on local source conflicts before writing. If there is a conflict, merge against the actual edited file instead of forcing an overwrite.

This patch targets **2.6.4 → 2.6.5**. The package and lockfile changes only bump the version; dependencies are unchanged.

## 2. Publish to Netlify

Review the changes and push your existing deployment branch:

```bash
git status --short
git add src tests docs package.json package-lock.json README.md RELEASE-NOTES.md RELEASE.txt
git commit -m "Fix Razorpay checkout diagnostics and old order modes"
git push
```

In **Netlify → tasteelam → Deploys**, wait for the new commit's **Production** deployment to finish and be published. Open `https://tasteelam.netlify.app/version`. It must say:

```text
ELAM Pantry 2.6.5
```

If it still says 2.6.4, inspect which Production deployment is published. A successful preview or an unpublished build does not establish that the public site changed.

## 3. Check the running Razorpay connection

1. Sign in at `https://tasteelam.netlify.app/admin`.
2. Open **Shop information**.
3. Under **Shop status**, press **Check Razorpay connection**.
4. Read the **API mode**, **Selected payment method** and any diagnostic code.

For live Razorpay checkout, the desired result is:

```text
Razorpay accepted this server's Live API credentials.
API mode: Live.
Selected payment method: Razorpay.
```

This confirms an authenticated API read from the deployed server. It does not certify website approval, webhook delivery, payment capture or a customer's payment.

### If it says Test

The running deployment is using Test credentials, regardless of the mode selected in the Razorpay dashboard. In **Netlify → tasteelam → Project configuration → Environment variables**:

- Review the **Production** values for `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
- The ID must be your actual `rzp_live_…` key, with its matching secret from the same account/mode.
- Keep these exact server variable names. Do not rename the secret with `NEXT_PUBLIC_`.
- Use **All scopes**, or include **Functions** if scopes are configurable.
- Check the project, Production context and applicable overrides. A preview/branch value or an older imported value may differ from the value you intended to edit.
- Save and create a **new Production deploy**. Run the admin check again on the published site.

Netlify applies function environment values from the deployment that created those functions; changing them requires a new deploy. A local `.env.local` edit or Razorpay dashboard toggle does not update the deployed credentials. Sources: [Netlify function environment variables](https://docs.netlify.com/build/functions/environment-variables/), [contexts and overrides](https://docs.netlify.com/build/environment-variables/overview/), [Razorpay API keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys).

### If it gives an error code

| Code | Meaning and next action |
| --- | --- |
| `ELAM-RAZORPAY-AUTH` | Razorpay returned HTTP 401. Restore the matching Key ID/Secret pair in Production and deploy again. The webhook secret does not belong in the API-secret field. |
| `ELAM-RAZORPAY-ACCESS` | Razorpay returned HTTP 403. Review account/website activation and any API-key/IP restrictions in the correct account/mode. Do not guess a hosting IP address. |
| `ELAM-RAZORPAY-REQUEST` | Another client error from the API. Check the key pair/account/mode and the specific order request. This code alone does not prove which requirement was rejected. |
| `ELAM-RAZORPAY-CONFIG` | Missing or malformed configuration, or surrounding whitespace in the secret. Follow the setting-name guidance, save the correct value and redeploy. |
| `ELAM-RAZORPAY-NETWORK` or `ELAM-RAZORPAY-TIMEOUT` | No usable API reply. Check availability and server connectivity, then retry the read-only check. An uncertain order retains its original recovery identity. |
| `ELAM-RAZORPAY-LIMIT` or `ELAM-RAZORPAY-SERVICE` | Rate limiting or provider service failure. Wait before retrying; inspect sanitized function logs if it persists. |
| `ELAM-RAZORPAY-RESPONSE` or `ELAM-PAYMENT-MISMATCH` | Unreadable or mismatched provider data. Keep confirmation blocked until the exact operation is reviewed. |
| `ELAM-RAZORPAY-MODE` | The saved order and current server use different modes/providers. Do not rewrite the order's mode. See below. |

To request further help, share only the **displayed mode, diagnostic code and `/version` result**. No secret values or full environment file are needed. Logs are under the deployed site's function logs; search for `[ELAM payment]`.

## 4. Start a fresh Live order after the Live connection passes

The screenshot's Test banner belongs to the saved order. Razorpay keeps Test and Live entities separate; replacing credentials does not convert a test order into a live one. [Razorpay Test/Live documentation](https://razorpay.com/docs/payments/dashboard/test-live-modes).

After the connection check succeeds in **Live** mode, return to the shop and place a fresh order for the intended purchase. The new payment page should not show **Test checkout**. Keep the earlier Test record for reference rather than editing its mode or marking it paid.

If real money has already left a bank account for a related purchase, reconcile that transaction in the matching Razorpay account before paying again. An error message does not establish a real payment's outcome.

## 5. Keep the Live webhook configured

The reproduced error occurred before Checkout opened; webhook verification is not part of creating a Razorpay order. After API access is working, the Live webhook remains necessary for updates when customers close their browser.

The application endpoint is:

```text
https://tasteelam.netlify.app/api/payments/razorpay/webhook
```

In Razorpay **Live mode → Account & Settings → Webhooks**, use that endpoint and the same secret as the published `RAZORPAY_WEBHOOK_SECRET`. It is separate from `RAZORPAY_KEY_SECRET`. The supported events are `payment.captured`, `order.paid`, `payment.authorized`, `payment.failed`, `refund.created`, `refund.processed` and `refund.failed`. [Official webhook setup](https://razorpay.com/docs/webhooks/setup-edit-payments/).

The existing capture and Netlify maintenance settings still apply; see `docs/razorpay-setup.md` and `docs/go-live-2.6.4.md`.

## Verification

Completed on the saved 2.6.4 source plus this patch:

- Type generation and TypeScript check passed.
- Production Next.js build passed, including the new connection route and 2.6.5 version.
- **27 focused unit/route tests passed**: error classification, secret redaction, administrator/origin checks, read-only probing, mode mismatch, existing signature/amount/currency verification, manual fallback and uncertain timeout handling.
- **23 isolated HTTP integration groups passed** against the built application and all thirteen database migrations: captured payment, webhook idempotency, refunds, late/cancelled payments, lost-response recovery, injected 401/403/503 errors, protected diagnostics and same-order recovery after a rejected create.
- The existing live error was reproduced through the supplied order page. No payment was completed during that inspection.

Integration tests use synthetic credentials and local provider/database stand-ins. They do not verify the owner's active Netlify secret pair, Razorpay approvals, live webhook delivery or bank settlement. A full desktop/mobile visual regression was not rerun for this payment-only patch. The new admin check provides account-specific connection evidence without a transaction.
