# ELAM 2.6.1 · Verification

## Build and tests

The release starts from the delivered 2.6.0 source. Its 3D jar component and payment, database and upload code are unchanged. The dependency versions are unchanged; only the project version in the package files advances to 2.6.1.

`npm run check` passed:

- TypeScript checking: passed.
- Automated tests: **145 passed, 0 failed**, including four new tests for route eligibility, viewport bounds, movement and tap recognition.
- Next.js production build: passed.

Existing tests include isolated database and payment cases. This visual update did not make a real payment or contact a live Supabase project.

## Cardamom companion in the actual website

`tests/integration/cardamom-runner.mjs` runs the production Next application with isolated fixture data. All **seven browser check groups passed**:

1. Desktop pointer movement brings the mascot toward the target, settles it beside the pointer and stops its animation frame loop after arrival. The measured idle frame count did not increase.
2. A visible mascot cannot intercept a button beneath it.
3. A native emulated mobile tap starts the chase without viewport overflow.
4. Native swipes still scroll; cancelled touches and multiple fingers do not start the chase.
5. Open menus, typing and system reduced motion suppress the companion.
6. The retired stored website preference is ignored. Client navigation resets the companion without duplicates; checkout and admin routes do not display it.
7. No uncaught page or hydration errors occurred.

Desktop and mobile screenshots were visually reviewed. The companion uses the existing smiling pod artwork with small animated arms and legs, matching the site's teal and green palette.

Run the check after building, with Playwright Chromium available:

```bash
node tests/integration/cardamom-runner.mjs
```

## Existing 3D jar story

The updated `tests/integration/pickle-story.mjs` passed all **10 supported check groups**, covering the real production homepage at desktop, laptop, mobile, short-phone and landscape-phone sizes. Forward/reverse scrolling, slider keyboard control, Pause/Resume, layout, system reduced motion, removal of the global animation button, client navigation and hydration were checked.

The separate no-JavaScript diagnostic remains **blocked** by the existing app-wide loading/Suspense stream: with JavaScript completely disabled, the Next homepage remains in a hidden streaming container behind its loading screen. This is not counted as a passing check. It predates this update and is separate from reduced motion, which works with the usual site scripts enabled.

```bash
node tests/integration/pickle-story.mjs
```

For an existing browser executable, set `ELAM_TEST_BROWSER_EXECUTABLE` to its absolute path. The optional `ELAM_TEST_SOFTWARE_GL=1` flag enables the headless software-WebGL settings used for the jar verification. These are test options, not storefront settings.

## Downloadable interaction preview

`ELAM-Cardamom-Companion-Preview.html` contains the actual bundled runner, brand artwork and fonts. Opening the file directly was checked in Chromium on desktop and with emulated mobile touch.

Checks passed for pointer approach, settling and fading; genuine taps; swipe scrolling without a chase; link/button interaction; typing suppression; reduced motion; and a readable page without JavaScript. No horizontal overflow, external network requests or uncaught page errors were observed.

## Patch installer

The distributed installer checks source hashes before changing files and preserves the existing private environment file. Its `PATCH-VERIFICATION.json` records the dry run, complete replay against 2.6.0, exact comparison with the release source, repeat application and refusal of a conflicting local edit before writing.

## Practical limits

Browser checks used Chromium and emulated touch, with software WebGL for the existing jar scene. Physical iPhone/Android devices and Safari/Firefox were not tested. The checks establish behavior in that environment; they do not establish a frame rate or battery measurement for a particular phone.

The running companion is decorative and cannot receive focus or pointer events. It uses short animation runs and stops when settled, hidden or inactive. System reduced motion suppresses it. The 3D jar story retains its own Pause/Resume control.

Installation is covered in [Upgrade to 2.6.1](upgrade-2.6.1.md).
