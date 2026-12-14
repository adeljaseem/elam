# ELAM 2.6.3 — production-readiness review

Review date: **9 December 2026**, India time. Baseline: the delivered 2.6.2 source, recovered by applying the original source-verified 2.6.1 and 2.6.2 patches. Target: 2.6.3.

## Outcome

The audited source passes the checks below and includes fixes for the confirmed issues. It is ready for the owner's hosted staging and live-account checks described in [the go-live guide](go-live-2.6.3.md). This review did not deploy a public site, alter a real database, read private environment files, activate Razorpay or make a financial transaction.

The Playful branding, Malayalam logo, colours, font system, 3D jar and cardamom companion are retained. Decorative stars, the visible motion toggle and the removed animation captions were not added back.

## Fixes made

| Finding | Change and verification |
| --- | --- |
| Ordinary form fields remained editable during a save | A disabled fieldset now covers request and route refresh. The browser regression confirms fields lock and recover on error. |
| Checkout cards touched | Scoped 20px gap measured at desktop, 390px and 320px widths. |
| Very narrow admin choice labels split awkwardly | One column below 360px; 320px browser assertion and visual review passed. |
| JavaScript-disabled browser stayed on “Opening ELAM…” | A visible explanation and reload action now appear. The app still requires JavaScript for browsing/checkout. |
| A slow database response delayed webhook acknowledgement | Inbox enqueue now has a 3.5-second abort deadline. A six-second delayed committed write returns 503 in 3,510ms instead of the baseline 200 in 6,036ms. Redelivery succeeds with one event and one stock consumption. |
| Missing persistent payment-retry deployment setup | A tested production runner starts Next and an optional serial, authenticated local maintenance loop. |
| A staging site could be indexed | Explicit indexing opt-in controls headers, metadata, robots and sitemap; preview deployment behavior verified over actual HTTP. |
| Configuration could silently select an unintended payment mode | A read-only launch check catches placeholders, Test/Live mismatch, missing secrets and unintended manual fallback. Runtime fallback behavior remains available. |

The webhook retains raw-body signature validation and durable persistence before success acknowledgement. A timeout does not manufacture payment success. The provider can safely redeliver even if the original database write already committed.

## Completed verification

| Check | Result |
| --- | --- |
| TypeScript / Next route types | Passed |
| Unit and isolated SQL tests | **158 passed**, zero failed/skipped |
| Optimised production build | Passed |
| Production dependency audit | `npm audit --omit=dev`: zero reported vulnerabilities at review time |
| Actual Next HTTP payment/order integration | **19/19 groups passed** |
| Manual UPI / automatic gateway configuration matrix | **6/6 groups passed** |
| General checkout/Razorpay browser acceptance | **9/9 groups passed** |
| Broad storefront/admin launch UI | **10/10 groups passed** |
| Cardamom pointer/touch behavior | **7/7 groups passed** |
| Scrolling 3D jar behavior and fallbacks | **12/12 groups passed** |
| Real production runner startup/stop without a database | Passed |
| Real runner + Next + isolated payment-maintenance endpoint | Passed |

The eight focused production-runtime tests and five launch-configuration tests are included in the 158 total; they are not additional counts. The four browser suites total **38 groups**, with multiple assertions per group. The six-group payment configuration matrix was completed before the final webhook-only payment change; it was not unnecessarily repeated.

Runtime: Node **24.22.3**, npm **11.19.1**, Next.js **16.4.6**, React **19.3.1**. No npm dependencies were added or upgraded. A zero-vulnerability npm result is a registry snapshot, not a guarantee against undiscovered vulnerabilities; review advisories again when deploying later.

### Desktop and mobile coverage

Sixteen public routes and eleven admin routes were checked at **1440×1000**, **390×844** and **320×844**: **81 route-size combinations**. No horizontal page overflow or clipped form controls was found. Public coverage included home, shop, product, bag, checkout, story, gallery, reviews, review form, delivery, FAQ, contact and four policy pages. Admin coverage included orders/order detail, catalogue/product forms, business settings, activity, delivery, gallery, reviews and invitations.

The jar suite additionally checked **1366×768**, **320×480** and **844×390**. The runner used **1366×900** for desktop pointer checks. Tests cover touch taps versus swipes/cancelled touches, controls remaining clickable beneath the mascot, reduced motion, missing-WebGL poster fallback, idle scheduling, scene disposal and raised-lid framing. No uncaught browser exceptions or hydration mismatches were recorded.

Screenshots of desktop home/cart, narrow checkout/admin forms, mobile payment, no-JavaScript fallback and raised-lid frames were visually inspected. The stage remains clear of the lid, and the keyboard progress slider retains its focus outline.

### Ordering and payment coverage

The actual production Next application was exercised against a disposable PostgreSQL-compatible PGlite fixture with migrations 001–013, a loopback Supabase/Auth adapter and synthetic Razorpay responses. Tests include server-priced totals, signed bags and reviewed quotes, origin rejection, one order per attempt, reload recovery, one gateway order, signature/mode/amount validation, captured-payment-only confirmation, stock consumption once, durable webhook deduplication, lost-create-response recovery, authenticated maintenance retries, refunds and cancelled late-payment review.

Manual UPI remains pending until an authenticated administrator records verified receiving credit. Blank public shop-profile fields do not block ordering. New orders can fall back to manual UPI when gateway configuration is incomplete; saved orders retain their provider. A provider outage does not switch a saved order into another payment request.

### Upload and loading behavior

The actual browser compressed a **12,607,321-byte, 2048×2048 PNG** to approximately **2.66MB WebP** before the intercepted upload. The test returned a synthetic server failure to verify error recovery and locked upload controls; it did not write to real Storage. Server image decoding/re-encoding and limits remain covered by the existing tests.

Button/navigation/image loading feedback, failed-image fallback, slow PIN checking, interrupted checkout, immutable retries and duplicate-click behavior passed. Browser Razorpay tests use a synthetic SDK and exercise a failed initial SDK load, retry and verified capture-to-tracking flow.

### Production runner

Actual startup checks confirmed the injected port, `/version` response, preview noindex headers/HTML metadata, robots deny-all, empty preview sitemap, graceful shutdown and disappearance of the listening socket. A second run with the isolated database confirmed an automatic authenticated maintenance request returned HTTP 200 while checkout remained closed. No secrets appeared in its safe count/status logs.

Requests are serial, with the next attempt scheduled 60 seconds after completion. A 65-second client timeout covers headers and body; aborting the caller does not necessarily stop work already executing inside Next. Persisted leases and idempotent payment operations remain the protection during timeouts, restarts and deployment overlap. Configure a host draining budget of 90 seconds for the supplied 75-second child shutdown grace.

## What still needs verification on your deployment

1. Actual Supabase schema, RLS/Storage rules, administrator membership and recovery email delivery.
2. Final HTTPS origin, production host settings, custom domain/DNS, ongoing uptime and resource usage.
3. Real Razorpay account/website approval, matching Test/Live credentials, automatic capture and provider-to-site webhook delivery.
4. A hosted Razorpay Test Mode journey and a controlled Live payment/refund, followed by actual settlement verification.
5. Real Android UPI handoff, iPhone/Safari, any Instagram in-app checkout and physical-device 3D performance.
6. Truthful product/business/policy content, actual postage, packaged weights, stock and the family's operational fulfilment process.
7. Database and Storage-object backups with a restore check outside production.

The browser runs use Chromium viewport/touch emulation and software WebGL; they do not establish Safari compatibility, phone GPU speed, battery use or real UPI-app behavior. PGlite does not reproduce simultaneous sessions on a production PostgreSQL server. No public network load test, independent penetration test or formal accessibility certification is claimed.

## Reproduce the important checks

Run the source checks with `npm run check`. The integration instructions and test-only browser executable option are in `tests/integration/README.md`. The supplied tests use fake data and prevent calls to real payment services.

The final source archive also contains this report and the go-live guide. No new SQL migration is required by this release.
