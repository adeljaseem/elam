# ELAM 2.6.4 — release and launch verification

Reviewed **9 December 2026**, India time. This release builds on the audited 2.6.3 source and supplies patches for the delivered 2.6.2 and 2.6.3 baselines. It adds a free Netlify deployment path without changing the approved storefront design.

## Outcome

**The application checks and targeted payment/browser regression pass.** The local managed Netlify build also completed and produced the expected server, scheduled and background functions. A network-limited edge-configuration probe is documented below. The release is ready for the owner's hosted staging and live-account checks in [the free-hosting guide](go-live-2.6.4.md); it is not a claim that the site has already been deployed or live payments verified.

No real Supabase project, Razorpay account, financial transaction or production database was used in this review. Private local environment files were not needed. The release adds no npm dependencies and no SQL migration. Existing databases should already have migrations 001–013.

## What changed

The direct 2.6.2 patch includes the earlier 2.6.3 fixes: checkout-card spacing, narrow administrator form layout, fields locked while saves complete, a clear JavaScript-disabled fallback, a 3.5-second durable-webhook acknowledgement deadline, explicit search-indexing opt-in, a read-only launch checker and an optional always-on Node runner.

The 2.6.4-specific changes are:

- Native `elam-payment-dispatch` scheduled every five minutes. It releases expired stock holds, checks for due/abandoned inbox work and starts a background worker only when needed.
- Authenticated `elam-payment-worker` in native background mode, running the existing verified payment logic directly rather than calling a shorter-lived Next HTTP function.
- Shared payment modules with injected server dependencies. Existing Next entry points retain `server-only`; the native workers do not import Next or that marker.
- Published-production and matching-origin checks, redirect refusal, a bounded dispatcher deadline and sanitized operational logs.
- `ELAM_MAINTENANCE_DRIVER=netlify` support in the launch checker, alongside the existing Node deployment option.
- Netlify build configuration and a complete guide covering free-plan limits, Supabase and Razorpay Test-to-Live setup.

The default payment-selection rules remain: valid complete gateway settings select Razorpay in `auto`; incomplete setup can select manual UPI when a real receiving account is configured. Saved orders retain their original provider/mode. A gateway outage does not convert an existing order into another payment request. Public-profile completeness remains informational rather than an application ordering gate.

## Checks completed on 2.6.4

| Check | Result |
|---|---|
| TypeScript and generated Next route types | Passed |
| Unit, transport and isolated SQL tests | **168 passed; zero failed or skipped** |
| Optimized Next production build | Passed |
| Actual Next HTTP order/payment integration | **19/19 groups passed** |
| Desktop/mobile checkout browser acceptance | **9/9 groups passed** |
| New native-maintenance transport tests | **8 groups passed, included in the 168 total** |
| Launch-configuration tests | **7 groups passed, included in the 168 total** |
| Both native handlers bundled and invoked in plain Node | Passed; dependency graphs exclude Next and `server-only` |
| Managed Netlify adapter build | Exit 0; generated SSR/API and native functions; edge-probe qualification below |
| Storefront/route/assets compared with audited 2.6.3 | **151 files compared, zero differences** |

The full test suite initially identified two strict test loaders that did not know the extracted `FormError` module. Both were updated to load the actual shared class. Existing assertions were preserved, and the full suite then passed. This was a test-harness dependency update, not removal of a failing validation rule.

Tested toolchain: Node **24.22.3**, npm **11.19.1**, Next.js **16.4.6**, React **19.3.1**. The earlier 2.6.3 production-dependency audit reported zero known vulnerabilities; package dependency versions are unchanged in 2.6.4. That audit was not presented as a new independent security assessment.

### Payment and recovery tests

The actual production Next application ran with disposable PGlite data containing migrations 001–013, a loopback Supabase/Auth fixture and synthetic Razorpay responses. Checks include signed quotes, server-priced totals, rejected foreign origins, repeated placement, immutable retry identity, lost provider-create responses, capture-only confirmation, verified signatures and amounts, payment-mode isolation, one stock consumption, refunds, failed-provider recovery and durable webhook deduplication.

The delayed-webhook case committed the database enqueue but delayed its response by six seconds. ELAM returned HTTP 503 after **3,508 ms**, keeping within its acknowledgement wait budget. Redelivery recovered the saved event without duplicate stock changes. A timeout is never treated as proof that a payment or order does not exist.

The nine browser groups cover menu keyboard/touch behavior, removal of the old animation toggle, image loading/failure feedback, slow product navigation, PIN-check feedback, locked slow checkout, interrupted/reloaded placement, recovery of uncertain orders, failed SDK load followed by retry and a verified fixture capture leading to tracking. No hydration mismatch or uncaught browser exception was recorded.

The eight new native-function groups check empty-queue behavior, authenticated dispatch, trusted origin and publication guards, wrong/missing secrets, duplicate invocations, authorized versus captured payment handling, provider/mode failures, manual-UPI cleanup and abort/redirect behavior. These tests use synthetic transport. The separate isolated SQL and actual HTTP suites provide the database-invariant coverage; the transport fixtures are not represented as real concurrent hosted PostgreSQL sessions.

### Netlify adapter packaging

The managed local build used Netlify CLI **27.25.0**, Netlify Build **37.10.2** and the automatically selected Next adapter **5.16.11**. The release does not pin that adapter or add the CLI to application dependencies.

Generated output confirmed:

| Artifact | Verified configuration |
|---|---|
| `___netlify-server-handler` | Node 24, Next SSR/API handler |
| `elam-payment-dispatch` | Node 24, `*/5 * * * *` schedule |
| `elam-payment-worker` | Node 24, background invocation mode |
| Administrator middleware | Matcher restricted to `/admin` and corresponding Next data routes |

Native routes have priority over the Next wildcard handler. The native ZIPs contain no local environment files and no Next/`server-only` dependency. Both native bundles were separately invoked in plain Node with synthetic requests.

**Qualification:** Netlify's local Deno edge-configuration probe could not fetch `https://edge.netlify.com/bootstrap/globals/types.ts` because the connection was refused in this workspace. The build still exited 0 and emitted its edge manifest. TLS validation was not weakened. This proves packaging output, not successful execution on Netlify's hosted edge network. The first hosted staging build and administrator sign-in/recovery checks are still required.

## Desktop/mobile visual review retained from 2.6.3

The comprehensive UI review checked 16 public routes and 11 administrator routes at **1440×1000**, **390×844** and **320×844**: **81 route-size combinations**. It found no horizontal overflow or clipped form controls after the included fixes. The full four-suite browser review comprised **38 groups** covering ordinary storefront/admin UI, checkout, the pointer/touch cardamom companion and the scrolling jar.

The jar also ran at **1366×768**, **320×480** and **844×390**. Screenshots of home, bag, narrow checkout/admin controls, mobile payment, the no-JavaScript fallback and raised-lid frames were visually inspected. Touch scrolling remained usable, controls under the mascot stayed clickable, reduced-motion and missing-WebGL fallbacks worked, and the jar lid stayed within its scene.

The browser compressed a 12,607,321-byte image to approximately 2.66 MB WebP in that review. Upload-failure recovery was exercised with an intercepted response; no real Storage upload was claimed.

The 2.6.4 source comparison shows the reviewed pages, components, styles, routes and public assets are unchanged. The nine payment-path browser groups were rerun because their shared backend changed; the other UI suites were carried forward rather than falsely described as rerun. See the included `verification-2.6.3.md` for the original scope.

The Malayalam logo, colours, fonts, 3D jar and cardamom remain. Decorative stars, the visible animation switch, Pause motion control and removed animation captions were not reintroduced.

## Installation and remaining hosted checks

The supplied patch installer verifies source and payload hashes before writes, preserves private environment files, backs up affected source and refuses conflicting edits. Reapplication is a no-op. The full archive excludes local environment files, dependencies, build output and test artifacts.

Before opening real ordering, verify:

1. A successful hosted Netlify build, HTTPS primary origin and both native Functions definitions/logs.
2. Actual Supabase migrations, admin membership, sign-in/recovery email and private image storage.
3. A hosted Razorpay Test Mode success/failure/retry journey, real provider webhook delivery and closed-browser payment recovery.
4. Provider website/account approval, matching Live keys, automatic capture, a controlled Live order and eventual settlement.
5. Actual Android/iPhone/Instagram-browser payment return, accessibility and mobile GPU performance.
6. Correct products, stock, packed weights, postage, contact/policy content and manual fulfilment responsibilities.
7. Backups and ongoing free-plan usage/queue monitoring. A hosting quota pause also affects checkout and webhooks.

Chromium touch/viewport emulation and software WebGL do not establish physical phone performance or Safari compatibility. Isolated PGlite does not reproduce multi-session hosted PostgreSQL behavior. No public load test, independent penetration test or formal accessibility certification is claimed.

## Reproduction

Run `npm run check` for types, the 168 automated tests and the Next build. The native-bundle smoke test is `node tests/integration/netlify-functions.mjs`. The remaining integration commands and synthetic-fixture requirements are documented in `tests/integration/README.md`. Do not substitute real payment credentials into those fixtures.
