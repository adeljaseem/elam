# ELAM — Paper & Forest storefront

This is a presentation-only upgrade of the supplied ELAM 2.6.7 source, not a new commerce application. It preserves routes, product and delivery contracts, Supabase migrations, inventory, checkout, Razorpay/UPI, admin workflows and notification handlers. No new npm dependency is required.

## Brand system

The supplied green embossed Malayalam / ELAM artwork is kept as
`public/brand/elam-original-wordmark.webp` (unaltered). All active wordmark
exports are derived from the original pixels rather than redrawn letterforms.
The cream surrounding the lettering is removed with a luminance matte, leaving
transparency around the relief, while the dark-green interior retains the source
texture. The header, footer, shared loading states, admin and error screen use
the same shared `ElamLogo` component. The interactive jar uses the matching
full-resolution transparent PNG. App icons and the social preview use the same
source artwork.

The paper tile in `public/brand/elam-paper.webp` is a crop of the unobstructed
paper above the logo, mirrored in each direction for seamless repetition. It is
the background of the store, header, footer, admin and no-script screen. A
cream translucent layer improves form/card legibility without obscuring the
paper completely. Photography is not baked into the paper.

Core tokens in `src/app/olive-theme.css`:
Forest #1B4D2E · Cream #F7F5E9 · Olive #6B8F5B · Sand #D9C9A7 ·
Terracotta #B36B3C · Charcoal #2F2F2F. Darker variants are used for text,
focus and contrast. The image naturally contains slightly warmer paper hues.

Self-hosted Fraunces is the editorial headline family; DM Sans remains the UI
and reading family. Font license is included. Public storefront presentation
is scoped to `.storefront` in `src/app/heritage.css`.
The old playful brand assets remain in the archive as historical exports but
are not used by the current shared storefront wordmark.

## Replace photography with your own

**Homepage main image / Shop image / static jar story:** replace these files:
- `public/editorial/heritage-pickle-640.webp` — 640 × 427
- `public/editorial/heritage-pickle-1280.webp` — 1280 × 853
- `public/editorial/heritage-pickle-1536.webp` — 1536 × 1024

**Homepage kitchen story / About page:** replace:
- `public/editorial/heritage-kitchen-640.webp` — 640 × 427
- `public/editorial/heritage-kitchen-1280.webp` — 1280 × 853

Use the same original shot resized to each width, with the subject near center
and a landscape 3:2 composition. The layout crops automatically for different
screens. The homepage hero and narrative image use a different responsive crop
than the desktop story and shop banner. For a different filename or crop,
update the centralized `src/lib/editorial-photos.ts` mapping including alt text,
and, when replacing generated photos with actual family photography, change
the editorial captions on the relevant pages. Retain meaningful alternative
text. The included editorial photography is illustrative, not a photograph of
actual ELAM packaging or identified family members.

**Actual product photography:** use the existing admin product editor and
upload authentic photos with alt text. The store automatically uses the first
published product photo and the product detail gallery displays all photos.
No need to modify JSX, SQL, or CSS. Existing fallback illustrations or
"Photo to follow" labels remain until real photos are uploaded. The customer
gallery is managed using the existing admin community tools.

## Run

Node.js 24 and the existing lockfile:
```sh
npm ci
npm run dev:local
# http://127.0.0.1:3107
```
Without live credentials the existing public preview catalogue is used and real
ordering remains unavailable. Use your current environment configuration and
deployment process. Do not copy secrets into this archive.

```sh
npm run typecheck
npm test
npm run build
ELAM_TEST_BROWSER_EXECUTABLE=/path/to/chromium node tests/integration/launch-ui.mjs
```
Browser acceptance uses the existing disposable PGlite/Supabase/payment fixture,
not production services.

## Verification of this visual upgrade

- Next.js production compilation and TypeScript completed successfully.
- All 286 existing automated tests passed with Node 24.24.0; the two new asset tests passed separately. On the first run, two PGlite test files encountered a V8 WebAssembly runtime crash. Rerunning the suite with `node --no-wasm-tier-up --liftoff-only --import tsx --test --test-concurrency=4 tests/*.test.*` completed without failures.
- Isolated HTTP integration: all 23 groups passed.
- Production responsive UI: all 10 acceptance groups passed, including the 16 public routes, administrator screens and payment flow at 1440, 390 and 320 pixels.
- Additional local preview checks passed for homepage, shop, mango detail, story, and cart at 320, 390, 768 and 1440 pixels, including mobile navigation/escape and logo loads.
- Visual inspection of production-rendered desktop and phone screenshots confirmed clear typography, paper continuity, transparent embossed header/footer logo, and no horizontal page overflow.

These checks use synthetic integration credentials and disposable fixtures.
They do not verify a real device's banking app or a deployed production provider.
- Interactive jar story: all 12 browser acceptance groups passed after adjusting short-laptop frame spacing, including five screen sizes, keyboard controls, reduced motion, WebGL fallback, scene cleanup and hydration.
