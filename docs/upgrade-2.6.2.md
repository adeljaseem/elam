# ELAM 2.6.2 · Jar story cleanup

This patch simplifies the existing homepage jar story and fixes the floating lid being cropped at the top of the scene.

## What changes

- Removes the bottom caption, including “A jarful of joy. Keep exploring ↓”, its earlier scroll prompt and the static fallback caption.
- Removes “A playful 3D illustration. See each product for its ingredients and packaging.”
- Removes the Pause motion / Resume story button and its unused pause logic.
- Uses the freed space for the scene, without leaving an empty caption row.
- Corrects camera framing during the raised-lid and closing stages of the scroll sequence.

The heading, chapter labels, colours, artwork and progress slider remain. Scrolling still controls the story. Device Reduce Motion continues to use the still-image presentation automatically. The running cardamom companion is unchanged.

## Install

This patch applies to the delivered **2.6.1** project.

1. Stop the development server with **Ctrl+C**.
2. Extract `ELAM-2.6.1-to-2.6.2-patch.zip` into a separate folder such as Downloads.
3. Run these commands from your project:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.1-to-2.6.2-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.1-to-2.6.2-patch/apply-patch.mjs
npm run check
npm run dev:local
```

Adjust the extraction path if needed. The installer validates every affected file before writing, creates backups and stops on conflicting local edits. Repeating a successful installation makes no further changes.

Confirm **2.6.2** at `http://127.0.0.1:3107/version`.

No new dependencies, SQL migration or environment edits are required. Your current `.env.local` remains in place. If dependencies have not been installed in the project yet, run `npm ci` before `npm run check`.

## Check the result

Open the homepage and scroll through the entire jar story, including the moment when the lid floats above the jar and then closes. The complete lid should remain visible. Scroll back upward to check the same transition in reverse.

The captions and pause control should no longer appear. On phones, the scene uses the space they previously occupied. Normal page scrolling, the pantry links and the keyboard-accessible progress slider still work.

For a quick isolated look, open `ELAM-3D-Jar-Preview-2.6.2.html` directly in your browser. The actual component and assets are bundled into that file; it is a visual preview, not a live checkout.

See `verification-2.6.2.md` for completed checks and limitations. Applying this source patch does not deploy a hosted website automatically.
