# ELAM 2.6.2 · Verification

## Source and build

The release starts from the delivered 2.6.1 source. The changes are limited to the jar story component, its scoped styles, camera choreography, the corresponding browser check and release documentation/version metadata. Dependency versions, the running cardamom companion, payment routes, database migrations and image-upload code are unchanged.

The final `npm run check` completed successfully:

- TypeScript: passed.
- Automated tests: **145 passed, 0 failed**.
- Next.js production build: passed.

The first check attempt stopped during an unchanged database test because the host Node/V8 runtime reported a fatal WebAssembly JIT-allocation error. Repeating the same check without source or test changes passed in full. No application assertion was changed to obtain that result.

## Camera correction

The earlier camera started moving downward and zooming at 64% progress, while the lid remained high until 77%. This allowed the raised lid to cross the top of the canvas during the closing chapter.

The correction holds the wider view until 83%, adds a small amount of headroom to the opening view, and then moves to the original final camera position, target and zoom. Stage clipping stays in place, so the scene does not spill into the heading or neighbouring sections.

## Actual website in Chromium

The updated `tests/integration/pickle-story.mjs` passed all **11 supported check groups** against the production build with isolated fixture data.

| View | Dimensions |
| --- | --- |
| Desktop | 1440 × 1000 |
| Laptop | 1366 × 768 |
| Mobile | 390 × 844 |
| Short phone | 320 × 480 |
| Landscape phone | 844 × 390 |

Each view checks forward/reverse scrolling, chapter changes, keyboard Home/End on the progress slider, usable scene height and no horizontal overflow. Additional captures cover 70%, 78%, 84%, 94% and 100% progress, including the raised-lid transition reported in the screenshots. The lid and jar were visually inspected in desktop, mobile, short-phone and landscape captures.

The suite confirms that the bottom caption, illustration disclaimer and Pause/Resume control are absent, and that no empty layout rows remain below the stage. These checks also cover reduced motion and forced WebGL unavailability, where the static poster remains available. Client navigation disposes and restores the scene correctly. No uncaught page or hydration errors occurred.

An isolated geometry check invoked the actual scene transforms and projected the real lid, jar, ingredient and seed vertices across **2,525 combinations**: 101 progress samples, five pointer positions and the five measured production canvas sizes. None crossed the canvas boundary. At 78% progress, the projected lid had 28.81 px of top clearance on the mobile view, 13.80 px on the short phone and 13.18 px in landscape. This is a framing check, not a rendering-speed benchmark.

The separate no-JavaScript diagnostic remains **blocked** by the existing app-wide streaming layout and is not counted as passing.

Run after a production build with Playwright Chromium available:

```bash
node tests/integration/pickle-story.mjs
```

`ELAM_TEST_BROWSER_EXECUTABLE` may point to an existing Chromium executable. `ELAM_TEST_SOFTWARE_GL=1` selects the headless software-WebGL settings used during verification. These are test settings, not changes needed in the storefront environment.

## Standalone preview

`ELAM-3D-Jar-Preview-2.6.2.html` bundles the actual updated component, scene, fonts, logos and poster. Direct offline opening passed at desktop 1440 × 1000 and touch-emulated mobile 390 × 844.

Checks covered WebGL readiness, chapter changes through scrolling, keyboard control of the progress slider, absence of the removed caption rows and pause button, and horizontal layout. No external network requests or uncaught page errors occurred. Desktop and mobile screenshots were visually reviewed.

## Practical limits

Browser verification uses Chromium and emulated touch, with software WebGL. Physical phones and Safari/Firefox are not covered. The existing app-wide no-JavaScript loading/Suspense limitation remains outside this visual change; device reduced motion continues to use the static poster with the normal site scripts enabled.

No live payment, bank transfer, production database change or deployment is part of this update.

## Patch installation

The distributed `PATCH-VERIFICATION.json` records a complete installer replay against the 2.6.1 baseline, source-hash comparison, preservation of the private environment file, a dry run with no writes, repeat application and refusal of a conflicting local edit before writing.

See [Upgrade to 2.6.2](upgrade-2.6.2.md) for installation and a quick visual check.
