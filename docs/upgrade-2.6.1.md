# ELAM 2.6.1 · A little cardamom companion

Adds a tiny smiling cardamom mascot to the storefront. It runs toward the pointer on desktop and toward a genuine tap on the page on mobile. Its moving legs, leaning body and little settling motion use the existing ELAM pod artwork and colours.

The visible **Animations on/off** button is removed. Motion now follows the device's reduced-motion preference. An old saved value from the retired website switch is ignored, so it cannot leave animations silently switched off. The 3D jar story keeps its own Pause/Resume control.

## Install the patch

This patch is for the delivered **2.6.0** project. Apply the previous 3D jar update first if your project is still on 2.5.4.

1. Stop the running development server with **Ctrl+C**.
2. Extract `ELAM-2.6.0-to-2.6.1-patch.zip` into a separate folder, for example Downloads.
3. Open your existing ELAM project folder and run:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.0-to-2.6.1-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.0-to-2.6.1-patch/apply-patch.mjs
npm ci
npm run check
npm run dev:local
```

Adjust the extraction path if needed. The installer checks every affected file before writing, backs up existing files and stops if there are conflicting local edits. Running it again after a successful installation makes no further changes.

Confirm **2.6.1** at `http://127.0.0.1:3107/version`.

No SQL, environment edits or new dependencies are required. Keep your existing `.env.local` and database.

## Try it

- **Desktop:** move the pointer over the homepage or shop. The pod runs toward it and settles beside it. The normal cursor stays visible.
- **Mobile:** tap an empty area of the page. The pod runs toward that point after the tap. Swiping continues to scroll; tapping controls continues to use those controls.
- **Rest:** the mascot stops moving after arrival, then fades away. Moving or tapping again brings it back.
- **Forms and menus:** it gets out of the way while typing or using an open menu/dialog. It is not shown on checkout, payment, private tracking or admin pages.
- **Reduced motion:** enabling the device's Reduce Motion setting suppresses the running companion and keeps the existing reduced-motion behavior elsewhere on the site.

The mascot is decorative, cannot receive focus and cannot intercept taps/clicks. It tracks coordinates locally for the animation; no tracking service or network request is added.

## Standalone preview

Open `ELAM-Cardamom-Companion-Preview.html` directly in a browser. Move the pointer around its play area or tap its empty space on a phone. The sample link and button help demonstrate that the mascot does not block interaction. This file demonstrates the interaction only; it is not a live store.

## Adjust the effect

The new component and its styles are in `src/components/cardamom-runner.tsx` and `src/components/cardamom-runner.css`. Shared movement rules are in `src/lib/cardamom-runner.ts` if you want to tune speed, target distance or tap recognition. The component is mounted once in `src/app/(store)/layout.tsx`.

The system motion policy lives in `src/components/motion.tsx`, with the matching pre-paint preference in `src/app/layout.tsx`.

To remove the companion later, remove the `CardamomRunner` import and `<CardamomRunner />` from the store layout. This does not require changes to product or payment data.

## Verification

See `verification-2.6.1.md` for completed checks and their limits. The patch does not deploy the website automatically.
