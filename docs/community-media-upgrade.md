# Gallery and review media upgrade

This patch is based on the ELAM Premium Paper UI release (2.6.7). Existing
gallery photographs and customer reviews are preserved. The original gallery and review update has no new environment variables. The follow-up
video optimization patch adds two pinned npm dependencies; run npm ci after applying it.

## Deployment order

1. Apply the Git patch to the website repository and run `npm run typecheck`, `npm test`, and `npm run build`.
2. In the ELAM Supabase project, confirm migrations 001–015 have already been applied.
   Open **SQL Editor → New query**, paste the entire contents of
   `supabase/migrations/016_community_media.sql` and run it once.
   Do not rerun the earlier migrations or seed files. If the project uses Supabase CLI
   migration history already, apply 016 through that existing workflow instead.
3. Check Storage for the private `elam-community-video` bucket (30 MiB limit,
   `video/mp4` only). Existing `elam-community` photo bucket stays unchanged.
   The project-level file-size limit must allow 30 MiB. Keep the existing
   `SUPABASE_SECRET_KEY` server-only in Netlify.
4. Push the updated main branch to trigger Netlify. Verify the new build is deployed
   before uploading or publishing videos/review attachments.

## Admin workflow

- **Gallery:** Admin → Gallery & reviews → Gallery media → Add a gallery
  photograph or Add a gallery video. Enter a caption, accessible description,
  and permission confirmation. Upload as a draft, preview, check publication,
  and save. Uncheck publication to hide it; delete to remove it from the list.
- **Reviews:** Record a new review or select an existing one in Review moderation.
  Under Review photos & videos attach photos/videos (up to six per review).
  Save each attachment as a draft and enable its visibility. It is only shown
  publicly when the review itself is published too. The private customer
  invitation form remains text-only.
- **Video files:** MP4, MOV or WebM up to 150 MiB, 2 minutes, 4K (SDR).
  ELAM re-encodes the first video track and the first audio track (if present
  and enabled)
  in the admin browser to H.264/AAC MP4 with a maximum 1280-pixel long edge,
  30 fps, and 30 MiB. It removes file/stream metadata and chapters and enables fast-start playback. The original is not uploaded by
  the normal admin UI. Descriptions should describe relevant content/dialogue.
  Photos retain existing responsive resizing and metadata removal.
- **Preparation:** Keep the tab open. The pinned single-thread FFmpeg WASM
  engine is downloaded only during admin video preparation (~31 MiB on first
  use); it runs on the admin device, not in a Netlify function. Large clips can
  take several minutes or exceed device memory; use a recent desktop browser
  or shorter clips if this happens. The result is capped, not guaranteed smaller
  than an already highly compressed source. HDR input is rejected rather than
  silently changing the colours. Embedded metadata removal does not redact
  visible people, text, watermarks or spoken private information.
- **Retries:** Same-form retries retain the exact prepared bytes in memory.
  For a resumed incomplete draft choose the same source file. If the previous
  upload used the old unprocessed workflow or the prepared hash differs, delete
  that incomplete draft and upload as a new draft. Already completed prior
  videos are unchanged; re-upload them if metadata removal is needed.
- **Video audio:** In Gallery or Reviews, choose **Unmuted** (default) to
  keep the source's audio, or **Muted** to remove the audio track during
  browser preparation. Only the prepared video is uploaded; the original
  local source is unchanged. A silent upload cannot be unmuted by visitors
  or by toggling a setting after publication. Upload the original again to
  restore sound. When resuming an incomplete upload, select the same source
  and audio option, since the prepared video hash must match.
- **Video covers:** New uploads automatically extract the first decoded frame
  of the optimized MP4. The admin browser sends a bounded JPEG with the
  finalization request; the server sanitizes and stores a WebP cover in the
  existing private photo bucket at `id/hash/poster.webp`. The same video
  publication permissions protect the cover. Visitors receive the small
  poster and the native video player does not preload the video. Existing
  videos without covers attempt to preview the opening frame near the
  viewport; browsers that defer decoding use the ELAM logo until playback.
  In Admin → Gallery & reviews, choose **Generate video cover** on an older
  video to persist its real cover for all visitors, without re-uploading or
  replacing the video. The original video is never changed.
- **Deployment:** No additional SQL migration or environment variable. The
  build generates /video-tools/v1 from pinned dependencies (not committed).
  See licenses/ffmpeg-wasm-notice.txt for third-party notices and source
  distribution requirements before publishing the FFmpeg binary.

The authorised browser uses a one-object, non-upsert signed upload directly
to Supabase Storage. Netlify receives small preparation/finalisation requests,
including the bounded cover image, not the MP4 upload itself. The server verifies the stored MP4 container
and SHA-256 before marking the draft ready. The optimized-container check
requires H.264, optional AAC, fast start, bounded dimensions/duration and rejects
common metadata boxes/timestamps. It is not a full bitstream inspection. The public video route checks
current publication and redirects to a signed Storage playback URL (10-minute
expiry), allowing native range requests/seeking. Hiding/deleting a record stops
new links; an already-issued link can remain usable until expiry. As with
previous community deletion, private audit rows and objects are retained.
Refresh the page if a playing video's signed link has expired.

## Isolated checks

```sh
npm ci
npm run typecheck
npm test
npm run build
node --import tsx tests/integration/community-media-http.mjs
npx playwright install chromium
node tests/integration/community-media.mjs
```

These tests use a disposable database and loopback storage/auth fixture, not
a deployed Supabase project. After deployment, upload a short test clip from
the actual admin site and confirm both pages, mobile playback, publishing,
hiding, and deletion in the live project. Remove the test draft afterward.
