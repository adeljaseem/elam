# ELAM 2.5.3 → 2.5.4 — automatic photo uploads

## Install

Stop the development server. From the existing ELAM 2.5.3 project folder, run (adjust the extracted patch path if necessary):

```sh
node ~/Downloads/ELAM-2.5.3-to-2.5.4-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.5.3-to-2.5.4-patch/apply-patch.mjs
npm run check
npm run dev:local
```

Confirm `ELAM Pantry 2.5.4` at `/version`. No dependency, SQL, environment or payment configuration changes are required. If your dependencies are not installed, run `npm ci` first. The installer makes backups and stops on conflicting local changes.

## What to expect

- Gallery & reviews → Gallery photos → Add a gallery photograph: select an actual still JPEG, PNG or WebP, fill caption and description, confirm permission and click Upload as draft.
- Products → a product → Product photos: select a photo, describe it and click Upload photo.
- Originals up to 30 MiB, 60 megapixels and 16,384 pixels per side can be processed. The browser rejects invalid/animated/over-limit inputs. HEIC, GIF and SVG are not supported. Phone memory and browser decoders can impose tighter limits.
- Small files (at most 3 MiB and 2048 pixels on their long edge) are submitted without re-encoding; larger files are resized and encoded as WebP, with JPEG fallback. The normal multipart image is at most 3 MiB, leaving headroom for the existing 5 MiB server cap. Originals on your device are not modified.
- The button shows Compressing photo…, then Uploading photo… and existing refresh feedback. Form values are preserved in the submitted snapshot; a same-form retry reuses prepared bytes.
- The server still validates files, checks permissions, strips metadata and generates gallery phone/desktop sizes and product renditions. The existing gallery draft/publish process is unchanged. Do not present generated artwork as an actual product/kitchen photograph.
- For an existing incomplete gallery draft, select the original file in the original browser. The draft's hash must match the exact transmitted bytes; older raw uploads can resume with the original file. If a different browser or encoder version cannot reproduce the bytes, use the original browser or deliberately remove the incomplete draft and start a new upload. An old raw draft can use the original server's 5 MiB limit for recovery; it is not subject to the new 3 MiB normal-upload target.

## Verification

Source baseline reconstructed from the exact published 2.5.1 archive and 2.5.2/2.5.3 patch installers. The new compression module passed standalone strict TypeScript compilation. Isolated Chromium tests on desktop and emulated phone viewports used actual PNG, WebP and EXIF-rotated JPEG files; they tested compression, multipart serialization, unchanged small files, repeat encoding, invalid and animated input, and JPEG fallback. These are not end-to-end application uploads. Five focused header/pass-through/recovery tests are included in `tests/photo-upload.test.ts`.

The package registry could not be reached from the verification environment, so the full dependency install, project typecheck, production build and existing full suite could not be rerun. Browser navigation was blocked; the React admin screens and live Supabase uploads were not exercised. Verify both uploads after installation. No live database, storage, or payment account was contacted.
