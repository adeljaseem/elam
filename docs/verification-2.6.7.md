# ELAM 2.6.7 verification

Prepared 16 December 2026. Baseline: ELAM 2.6.6.

## Executed checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 286 tests passed, 0 failed |
| `npm run build` | Production Next.js build passed |
| `node tests/integration/http-smoke.mjs` | 23 checkout/payment HTTP acceptance groups passed |
| `node tests/integration/notification-ui.mjs --http-only` | 7 new support/notification HTTP acceptance groups passed |
| Patch installer and ZIP checks | 9 checks passed on a disposable copy of 2.6.6 |

The automated suite includes 23 database cases for the new migration, 16 provider adapter cases, 13 notification-route cases, 8 worker cases and 14 native Netlify notification cases, as well as the earlier payment, checkout, catalogue and support tests. Counts include parent/group tests where Node's runner reports them.

The installer was checked for a read-only dry run, correct final hashes and backups, preservation of a synthetic private environment file and an unrelated photo, safe repeat application, rejection of modified source, rejection of a wrong release version, rejection of a tampered payload and symlink targets, and ZIP integrity/protected-path exclusions. No SQL is executed by the installer.

### Notification and payment behavior

- New checkout consent is saved in the same database transaction as order creation. Recovering the same checkout does not change the original contacts or restore withdrawn WhatsApp consent.
- New-order snapshots see final order lines and Razorpay test/live mode; pre-existing orders are excluded from notification backfill.
- Replaying a captured payment does not create another payment confirmation or consume inventory twice. An authorized or failed payment does not become a paid message.
- Notification expansion and delivery leases deduplicate concurrent work. Owner Telegram is prioritized within an event, followed by other owner channels and then customer channels.
- Retries retain their order/channel chronology, honor provider wait times and suppress obsolete awaiting-payment, fulfilment and review messages.
- Email's idempotency window has a one-minute safety margin. A wait beyond the supported window is held for review. Ambiguous Telegram/WhatsApp sends are not blindly repeated.
- Provider response validation, bounded requests, missing-channel handling and safe error codes are covered with mocked transports.
- Notification failure never changes payment, stock or fulfilment status. Provider acceptance is not represented as recipient delivery or reading.
- Staff links require authentication; owner alert messages omit customer names, phone numbers, email addresses, full addresses and customer private order tickets.
- Native functions check actual published production deployment metadata and canonical origin, require the maintenance secret, and reject preview/unpublished work.

### Actual built-application HTTP flows

The existing payment suite runs the production Next server against the actual migrations in disposable PGlite, with loopback Supabase/Auth and synthetic Razorpay endpoints. It covers signed checkout recovery, uncertain gateway creation, capture verification, duplicate webhooks, late payments, refunds, schema/access diagnostics and authenticated administration.

The seven new checks verify:

1. Public WhatsApp and telephone links work with a blank support email.
2. Home, story and FAQ use the aunt/Jannath Food Products narrative consistently.
3. Notification management requires sign-in and describes disabled/empty setup correctly.
4. Guest checkout accepts a blank email, respects the controlled delay and commits through the new atomic wrapper.
5. The admin queue renders joined events and filters the exact selected order.
6. The private order page withdraws WhatsApp permission while providers are disabled, without changing payment or fulfilment.
7. No real notification is sent and no live provider is contacted.

## Scope and limits

These checks did **not** use the merchant's real Supabase database, Razorpay keys, Telegram bot, Resend account or Meta account. They did not send any messages, make a live payment or deploy the site.

The patch still needs application to the user's current source, migration 015 on the matching production database, provider configuration, and a Netlify deploy. The first eligible real message must be checked in the intended recipient's app/inbox. Configuration indicators alone do not prove provider delivery.

### Browser rendering

The environment had no working Chromium. Installing the matching Playwright browser was blocked by HTTP 403 from its download host. The new acceptance run therefore used `--http-only` and explicitly recorded `browserRendered: false`.

No fresh screenshot, rendered mobile overflow or visual-regression result is claimed. The supplied browser mode is ready to run on a machine with the matching Playwright browser:

```bash
npx playwright install chromium
node tests/integration/notification-ui.mjs
```

It contains checks at 1440, 390 and 320 px, plus guest-checkout, administrator queue and opt-out interactions. Existing styles and the product/photo catalogue were retained except for focused contact and notification layout additions.

## Reproduction

From the updated project folder, with Node 24 and dependencies installed:

```bash
npm run check
node tests/integration/http-smoke.mjs
node tests/integration/notification-ui.mjs --http-only
```

Local integration logs and reports are generated under `test-results/`. They use synthetic orders and deliberately fake credentials. Messaging transports in unit tests are mocks, and the actual HTTP acceptance keeps notification sending disabled.
