# ELAM 2.6.0 · A little 3D jar story

This optional visual update adds a scroll-driven 3D scene to the homepage, between the introduction/tapes and the product section. Thick-cut mango, carrot, lemon, curry leaves and spices tumble into an illustrated ELAM jar. Its yellow lid settles as the visitor reaches the end. Scrolling back reverses the story.

## Apply to the delivered 2.5.4 project

1. Stop the development server with **Ctrl+C**.
2. Extract `ELAM-2.5.4-to-2.6.0-patch.zip` into a separate folder, for example Downloads.
3. Open a terminal in the existing ELAM project containing `package.json`.
4. Check, then apply:

```bash
node ~/Downloads/ELAM-2.5.4-to-2.6.0-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.5.4-to-2.6.0-patch/apply-patch.mjs
npm ci
npm run check
npm run dev:local
```

Adjust the Downloads path if you extracted the ZIP elsewhere. This patch requires **2.5.4**, including the automatic photo-compression update. If your folder is still 2.5.3, apply the 2.5.3 → 2.5.4 patch first. The installer reports conflicts instead of replacing local edits. It backs up the affected existing files and is safe to run again after successful installation.

Keep `.env.local`. **No SQL or environment changes are needed.** The dependency installation is required: this release adds Three.js and its TypeScript definitions. The payment, checkout, stock, upload and database implementation is unchanged from 2.5.4.

## Try the scene

1. Confirm `/version` shows **2.6.0**.
2. Open the homepage and scroll past the introduction into **Small pieces. Big happiness.**
3. Scroll slowly down: the ingredients gather, tumble inside and the lid closes. Scroll back up to reverse it.
4. Use the progress slider with a mouse, touch or keyboard if you prefer. **Pause motion** freezes the scene while the page stays in place; **Resume story** follows the current scroll position again.
5. **Skip to the pantry** jumps directly to the product section. The existing global Animations control and the device's reduced-motion setting are respected.

On phones the layout stacks and uses normal touch scrolling. A shorter landscape layout keeps the scene controls visible. There is no wheel/touch interception or forced full-page navigation.

## Performance and fallback

The page contains ordinary readable HTML and a bundled still poster first. Three.js loads only as an animation-enabled visitor approaches the section. The scene uses locally generated geometry, local brand artwork and no remote 3D-model service. It redraws on scroll, resizing and mouse movement, rather than running an endless idle animation loop. Pixel density and shadow resolution are capped for mobile use.

Visitors with animations disabled, reduced motion or unavailable WebGL see the illustrated still instead. A context-loss event also returns to the still. The image is illustrative; individual product listings remain the source for ingredients and real packaging.

## Preview without changing the project

Open the accompanying `ELAM-3D-Jar-Preview.html` in a modern browser. Its script, fonts and artwork are bundled into the file. It demonstrates the new section only; the preview's pantry link goes to a demo end section, not the live shop. If an attachment viewer blocks JavaScript, download the HTML and open it in Chrome, Edge, Safari or Firefox.

## Adjust or remove the experiment

- Homepage placement: `src/app/(store)/page.tsx` (`<PickleJarStory />`).
- Copy, controls and motion preference: `src/components/pickle-jar-story.tsx`.
- Responsive layout and theme: `src/components/pickle-jar-story.css`.
- Geometry, lighting and ingredient choreography: `src/lib/pickle-scene.ts`.
- Scroll mapping: `src/lib/pickle-story-progress.ts`.
- Static image: `public/editorial/pickle-jar-poster.webp`.

To remove this experiment, remove the component import and `<PickleJarStory />` from the homepage. The rest of the storefront does not depend on it. The source backups created by the patch installer can also restore the previous files.

## Verification

See `verification-2.6.0.md` for the completed checks and their scope. Browser checks use desktop and emulated mobile viewports with software WebGL; physical-phone graphics performance is not measured. This patch does not deploy the website or change payment-provider settings.
