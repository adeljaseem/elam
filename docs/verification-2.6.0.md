# ELAM 2.6.0 · Verification

## Source and build

The working source was reconstructed from the delivered 2.5.3 project and the exact 2.5.3 → 2.5.4 photo-compression patch. The new scene is added to that 2.5.4 baseline.

- Fresh `npm ci` on a replayed patch installation: passed (88 packages installed).
- `npm run typecheck`: passed.
- `npm test`: **141 passed, 0 failed**, including four new scroll-mapping tests.
- `npm run build`: passed, including a final rebuild after the scoped slider-style correction.
- No API route, payment, database migration, upload implementation or private environment file is part of this patch.

The existing tests include isolated database, checkout and payment checks. No real bank, Razorpay or live Supabase transaction was performed for this visual update.

## Actual website in Chromium

`tests/integration/pickle-story.mjs` runs the built Next application with the existing isolated fixture database. External service requests are blocked. The browser checks cover:

- Static story markup and poster reference in the server response.
- Real WebGL rendering inside the existing global theme.
- Desktop 1440 × 1000, laptop 1366 × 768, mobile 390 × 844, short phone 320 × 480 and landscape phone 844 × 390.
- Forward/reverse scroll, chapter changes and keyboard Home/End on the slider.
- Pause preserving page height, scroll position and scene progress; resume following scroll again.
- No horizontal overflow; visible controls and a slider that does not overlap the caption.
- Saved animations-off and system reduced-motion preferences, with the poster loaded.
- Navigation away disposing the old WebGL context, and a working scene after returning.
- No uncaught page or hydration errors during these supported checks.

The final production browser run passed all **10 supported check groups**. The no-JavaScript diagnostic below remains explicitly blocked; it is not included as a passed check.

Run it after a production build with an installed Playwright Chromium:

```bash
node tests/integration/pickle-story.mjs
```

For a known existing Chromium executable, set `ELAM_TEST_BROWSER_EXECUTABLE` to its absolute path. The optional `ELAM_TEST_SOFTWARE_GL=1` flag enables the headless software-WebGL settings used for this verification. These are testing options, not storefront configuration.

### Existing no-JavaScript limitation

When JavaScript is completely disabled in the Next website, its existing loading/Suspense stream leaves the entire homepage inside a hidden streaming container. The poster downloads, but the site remains on its loading screen. The browser report records this as **blocked**, never passed. This app-wide behavior was not changed by the animation patch. It is separate from turning off animations: reduced motion, the site's animations-off setting and WebGL failure all have working still-image behavior with the normal site scripts enabled.

The standalone HTML preview does display its static poster and text with JavaScript disabled.

## Focused component checks

The isolated component was also checked at 320 × 568, alongside the desktop, phone and landscape sizes above. Checks covered progress reversal, pause while continuing to scroll, keyboard control, initial saved-off preference, unavailable WebGL, simulated context loss and idle/offscreen frame scheduling. The controller does not run a perpetual requestAnimationFrame loop while idle.

## Downloadable preview

The single HTML file bundles the actual component, scene, styles, fonts, logos and poster. Direct `file://` opening was checked on desktop and touch-emulated mobile Chromium. No HTTP(S) requests or uncaught JavaScript errors were observed. Its normal motion, reduced-motion and no-JavaScript paths were checked. The accompanying MP4 records this preview's actual scroll sequence; it is not footage of a physical product.

## Practical limits

Browser verification used Chromium with software WebGL and emulated touch viewports. It does not establish frame rate, battery consumption or GPU behavior on a particular physical phone, and Safari/Firefox were not tested. The scene caps pixel density, uses local geometry, loads near the section and offers pause/static fallbacks to keep the feature manageable. It is an illustrative brand scene rather than an exact model of any product's packaging or ingredient proportions.

The patch installer has its own `PATCH-VERIFICATION.json` with source-hash, dry-run, replay, private-environment preservation and conflict checks. Installation and removal are covered in [Upgrade to 2.6.0](upgrade-2.6.0.md).
