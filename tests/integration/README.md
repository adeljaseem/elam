# Isolated integration acceptance

These tests start the actual built Next application alongside an in-memory
PostgreSQL engine (PGlite) applying every numbered project migration, a loopback
Supabase REST/Auth fixture enforcing database roles, and a synthetic Razorpay
service. All application credentials are overridden with deliberately fake
values. No live Supabase database, payment provider or financial transaction is
used. Production code has no alternate payment API URL or test transport switch.

## Run the HTTP checks

From the project folder, after installing dependencies:

```sh
npm run build
node tests/integration/http-smoke.mjs
```

The launcher chooses unused local ports and closes the fixture and application
when it finishes. Reports and the application log go to
`test-results/integration/`. The tests do not edit your environment files or
deployed database.

The HTTP acceptance groups cover real application route handlers for:

- Store, product, delivery and checkout rendering with all migrations applied.
- Signed checkout recovery after bag clearing or pausing the shop.
- Origin and payment-signature rejection and single provider-order creation.
- Verified capture and duplicate verification without duplicate stock use.
- Durable webhook processing, delivery deduplication and changed-payload rejection.
- Confirmed provider refunds without automatic physical stock returns.
- Reconciliation of an uncertain provider-order creation response.
- Retry through authenticated maintenance after a provider read failure.
- Clearing a failed refund's pending flag through a fresh status observation.
- Review of late payments on cancelled orders without consuming stock.
- Authenticated, explicit administrator review resolution and safe replay.
- Checkout schema/access diagnostics and recovery after restoring the database.
- Safe retirement of an unplaced attempt, delayed-placement rejection, and reopening an existing order.

## Check automatic payment selection and manual fallback

After the same production build, run:

```sh
node tests/integration/manual-fallback.mjs
```

This separate six-group suite restarts the actual application against one isolated
database with different payment settings. It checks absent Razorpay credentials,
partial credentials with the legacy explicit `razorpay` setting, complete
automatic configuration, and removal of credentials after a gateway order exists.
The public business profile is deliberately blank apart from the open-ordering
switch.

The tests verify manual UPI application links and matching QR content, pending
status until a simulated bank credit is recorded by an authenticated owner,
idempotent confirmation, and payment status persistence across restarts. They
check the authenticated administrator HTML for an open shop with blank profile
fields, an explanation of manual payment, a save-ordering action before the
optional shop details, and an initially collapsed optional section. They
also verify that existing orders retain their stored payment provider and that
provider API errors never convert a Razorpay order into a manual payment request.
The manual receiving details, bank references, API keys and payments are all
synthetic; no UPI application is opened and no bank transaction is performed.

The report is `test-results/integration/manual-fallback-results.json`, with one
local application log per configuration. The Razorpay and checkout-repair HTTP suite remains separate.

## Run browser acceptance

Install the Playwright-managed Chromium browser, then include `--browser`:

```sh
npx playwright install chromium
node tests/integration/http-smoke.mjs --browser
```

If your operating system lacks Chromium dependencies, follow the dependency
instructions printed by Playwright. The script defaults to Playwright's matching
installed browser. For an existing compatible executable, an optional test-only
override is available:

```sh
ELAM_TEST_BROWSER_EXECUTABLE=/absolute/path/to/chromium node tests/integration/http-smoke.mjs --browser
```

The nine browser groups cover mobile navigation/focus, saved and reduced motion,
image loading/failure feedback, pending navigation, delivery checks, interrupted
checkout recovery, uncertain order responses, a simulated Razorpay SDK that calls
the real payment routes, and browser error/hydration checks. All browser network
requests are restricted to loopback; the hosted payment SDK is replaced only in
the test by a synthetic checkout dialog.

For the 2.6.3 release, these nine browser groups were executed successfully
against the production build in the isolated fixture. No live Razorpay or
Supabase account was used. See `docs/verification.md` for the complete release
results and remaining account-integration checks.

## Responsive storefront, admin and animation checks

After the same production build, run these separate browser suites:

```sh
node tests/integration/launch-ui.mjs
node tests/integration/cardamom-runner.mjs
node tests/integration/pickle-story.mjs
```

They accept the same optional `ELAM_TEST_BROWSER_EXECUTABLE` override. For a
headless Chromium environment that needs software WebGL, the 3D suite also
accepts `ELAM_TEST_SOFTWARE_GL=1`; browser web security remains enabled.

The ten launch-UI groups include 16 public and 11 administrator routes at
1440px, 390px and 320px widths, narrow forms, product search/empty states, cart
edits, a manual-payment journey, administrator bank confirmation, browser photo
compression, save/error feedback and the JavaScript-disabled explanation.
Photo-upload responses are intercepted after the actual browser preparation;
this checks the client compression and feedback without writing to real storage.

The seven runner groups cover mouse following, genuine mobile taps, ignored
swipes/cancelled touches, control hit-testing, reduced motion, route cleanup and
idle frame scheduling. The twelve jar-story groups cover desktop, laptop,
mobile, small-phone and landscape framing, scrolling and keyboard controls,
reduced motion, missing WebGL, scene disposal and a useful explanation when
JavaScript is disabled. The complete storefront still requires JavaScript.

All 29 groups in these three additional suites passed in the 2.6.3 production
build. Viewport/touch emulation and software WebGL are not a substitute for a
real iPhone/Safari or Android UPI app hand-off check. Reports and screenshots are
written below `test-results/launch-ui/`, `test-results/cardamom-runner/` and
`test-results/pickle-story/`.

## Scope and isolation

The application process receives an explicit Node import hook that maps only the
Razorpay API to the local fixture and blocks external server fetch destinations.
The hook is never imported by production source. The small REST/Auth adapter
implements the subset used by these acceptance checks and runs requests with the
corresponding database role; it is not a full replacement for Supabase services.

These tests complement the SQL and application unit tests. A real Razorpay Test
Mode checkout against the configured Supabase project and a controlled deployed
payment/refund check remain separate, necessary account-integration checks.
PGlite acceptance does not simulate simultaneous PostgreSQL server sessions.

## Netlify native maintenance (2.6.4)

Run `node tests/integration/netlify-functions.mjs` after `npm ci`. This bundles both native handlers with esbuild, checks that Next.js and `server-only` are absent from their dependency graphs, then invokes the output with synthetic transport and trusted runtime metadata. It makes no real gateway payment or database write. Eight additional transport tests are included in `npm test`.

The final 2.6.4 source also passed all 19 actual Next HTTP groups and nine payment-path browser groups described above. A local managed Netlify build completed with the expected manifests; its remote Deno edge-configuration probe was network-limited. The hosted build/admin checks remain required; see `docs/verification-2.6.4.md`.
