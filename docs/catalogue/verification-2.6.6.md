# ELAM 2.6.6 verification

Prepared 15 December 2026. Based on the recovered 2.6.5 source, plus the catalogue/delivery patch. All data and credentials used in automated acceptance were synthetic and isolated. No live Supabase data, customer order or bank payment was changed.

## Executed successfully

- `npm run typecheck`: passed.
- `npm test`: **205/205** passed, including the new migration/delivery and catalogue-import suites.
- `npm run build`: passed; production build ID `5lGI-obU1WN8BM07b_dI-`.
- `node tests/integration/http-smoke.mjs`: **23/23** actual Next HTTP acceptance groups passed, including payment verification, recovery, webhook idempotency, refund handling and mode diagnostics against synthetic services.
- `node tests/integration/catalogue-launch.mjs --http-only`: **5/5** new catalogue acceptance groups passed. It exercised real authenticated admin form actions, staged-rate activation, draft pack activation with explicitly synthetic weights/capacities, publication, three-size selector HTML, cart, quote, placement, payment-page amounts and retry.
- Patch installer: `--check` creates no writes; application hashes match; rerun is a no-op; `.env.local` stays unchanged; a conflicting source edit is rejected before writes; the included unified patch passes `git apply --check` against the 2.6.5 baseline.
- Owner workbook: formula recalculation, saved-XLSX checks, editable-driver propagation, blank/zero inputs, cost warnings, shipping coverage and all sheet renders verified. Native Excel was not available. All 36 selling prices independently match the source catalogue and owner CSV.

## Key database checks

New catalogue rows are unpublished, prepared to order and limited to 200 g/500 g/1 kg. New packs have zero capacity and unknown packed weight, and cannot be ordered until configured. Existing matching target sizes receive the new prices once; existing Dates prices are exempt because its cost is unconfirmed. Existing photos, stock/reservations, order invoices and historical preparation snapshots remain intact. Old non-target sizes are hidden without deleting references. Archived/conflicting matches abort the whole import. Reruns preserve later manual edits.

Weight bands preserve existing flat mode and PIN exceptions until explicitly activated. Quote and placement use the same weight-selected combined delivery/packing amount, exactly once per order. Closed PINs and invalid/over-limit weights reject checkout. Public roles cannot access private rate/import tables or privileged configuration functions.

The focused mixed-size test used **synthetic** 350 g + 700 g + 1,200 g shipping allowances, totaling 2,250 g. It charged the 3 kg band once: products ₹597 + delivery/packing ₹339 = ₹936. Those weights are test data, not measurements to use for real bottles. No payment was performed.

## Not executed in a real browser

Responsive layout, client interactions, hydration and screenshots for this release were **not** verified. The system Chromium launcher had no installed browser payload. One normal Playwright headless-shell download was attempted and failed with HTTP 403; automatic network retries also failed. HTTP-rendered HTML checks are not a substitute for a visual pass.

The source includes the browser test for an environment with an installed browser:

```bash
npx playwright install chromium
node tests/integration/catalogue-launch.mjs
```

A compatible existing executable can be selected with `ELAM_TEST_BROWSER_EXECUTABLE=/absolute/path/to/chromium`. No stylesheet was changed by this patch.

## Short deployed review

On a desktop and your actual phone, open one published product and check the 200 g, 500 g and 1 kg selector, preparation note and prices. Check the admin delivery rows and three size forms fit without horizontal scrolling. Add two different sizes, enter a serviceable PIN, and compare the quote with the configured band. This inspection can stop before payment. Confirm `/version` reports 2.6.6.

The real packed weights, carton dimensions, maker preparation capacity, actual packaging costs, brine ingredient lists and plain-dates supplier quote still require owner input. The delivered code does not substitute invented measurements or food facts for those inputs.
