# Heritage storefront redesign

> Superseded visually by [Paper & Forest](paper-and-forest-redesign.md). The earlier verification and design history are retained below.

Working branch: `design/heritage-storefront`.

The current brand direction uses the supplied Malayalam lettering and engraved cardamom pod, with English ELAM below. The transparent bronze logo asset is `public/brand/elam-heritage-logo.png`; `public/brand/elam-social-heritage.png` uses it for link previews. Its working palette is olive #454B2C, bronze #A67843, cream #F2EDDF and warm sand #D2B680. Georgia supplies editorial headings without another font download; the existing local DM Sans supplies interface text. This newer direction supersedes the playful logo and palette previously used on the website.

Storefront styles are scoped to `.storefront` in `src/app/heritage.css`, imported by the store route-group layout. `src/app/olive-theme.css` applies the palette to shared pages and administration. API, database, payment, inventory and session code are unchanged. Product photos, prices, stock, preparation and ingredient facts still use the existing catalogue. Missing product photos retain clearly labelled ingredient illustrations or the existing photo placeholder.

The homepage combines cream, pale leaf, deep teal and restrained mango accents. Existing navigation, gallery, reviews, delivery checks, jar scroll story, cart, checkout and order tracking remain available. The smiling mascot and moving page companion are removed from rendered pages. The story page preserves the account of Jannath Food Products. Existing device reduced-motion behaviour remains in effect.

## Editorial assets

Generated using the built-in imagegen tool through the imagegen skill. These are atmospheric editorial images, not photographs of actual ELAM packaging or the actual family. Replace them with commissioned family photography when available. No generated image substitutes for a catalogue product photograph.

Saved responsive WebP assets:

- `public/editorial/heritage-pickle-{640,1280,1536}.webp`
- `public/editorial/heritage-kitchen-{640,1280}.webp`

Entrance reveals use CSS animation, avoiding class changes to streamed sections during hydration.

Final prompts:

> Use case: photorealistic-natural. Create a premium food editorial photograph for a Kerala family pickle brand website. Landscape 3:2 composition, naturally sunlit old Kerala kitchen table. Main subject is an authentic traditional round cream ceramic bharani pickle jar with dark brown glazed neck, open lid beside it, filled with rich red mango pickle; small brass spoon with pickle, fresh cut green mango and curry leaves, a few mustard seeds and dried red chillies on warm limestone and rumpled natural linen. Gentle window light from left, warm film tones, textured plaster background, deep olive shadows, quiet editorial still life, beautifully imperfect home cooking, sophisticated food magazine quality. Objects mostly in center, tactile materials, very realistic delicious food. No text, no logos, no branding, no people. Not an illustration, no graphic elements. This is atmospheric editorial imagery, not a specific product packaging claim.

> Use case: photorealistic-natural. Landscape premium food magazine editorial photo, intimate detail of a traditional Kerala home kitchen preparation table, worn dark wood, brass bowl of red pickle masala, cut raw green mangoes, fresh curry leaves, red chillies, small ceramic spice bowls and an old cream brown ceramic bharani jar in soft background. Cropped anonymous hands gently mixing mango and spices with a spoon at edge of composition, natural candid quiet cooking moment. Window light, warm earthy tones, deep green leafy accents, tactile linen, authentic food detail, beautiful photography. No text, no labels, no logos. Not illustration.

## Verification

Before changes: all 286 tests, type checking and the production build passed with normal local process permissions. The sandbox prevented some production-script/subprocess checks. The baseline HTTP suite passed all 23 groups. Its browser suite exposed outdated checkout text assertions: "Checking postage" instead of "Checking delivery", and a payment label where the current tracking page renders the fulfilment heading. The first assertion's early failure also left a delayed fixture operation pending for the next check. The browser acceptance selectors now target the new hero and entrance animation; checkout assertions follow existing UI text while keeping payment/database assertions intact.

Final verification results are recorded below after the acceptance runs.

- Full test suite: **286 passed** before and after the redesign.
- Production build and TypeScript: **passed**.
- Isolated actual application HTTP/payment checks: **23/23 passed**.
- Browser navigation, image fallback, delivery, checkout recovery and simulated Razorpay verification: **9/9 passed**.
- Responsive public/admin acceptance: **10/10 passed**, covering 16 public and 11 admin routes, 320px/390px/1440px layouts, filtering, cart edits, manual UPI, admin confirmation, uploads and hydration checks.
- Interactive jar acceptance: **12/12 passed**, including desktop/laptop/mobile/landscape, keyboard controls, reduced motion, WebGL fallback and scene cleanup.
- `git diff --check`: **passed**.

Local reports and screenshots live in the ignored `test-results/integration/`, `test-results/launch-ui/` and `test-results/pickle-story/` directories. These tests use disposable PostgreSQL/Supabase fixtures and synthetic Razorpay/UPI payments. Live credentials, bank accounts and real orders were not used. A deployed real-device UPI handoff and real provider account check remain separate from these local regression checks.

The logo was prepared with the built-in imagegen tool from the user-provided logo reference. Final edit prompt: “Edit the attached ELAM logo reference into a clean transparent logo asset. Preserve the exact Malayalam lettering, cardamom seed pod motif at right, and English ELAM underneath, including their placement, proportions, and hand-shaped contours. Extract the complete bronze/gold logo from the olive textured background. Remove the olive background, paper texture, embossing and cast shadows; make the logo a flat warm muted bronze (#ad8654) with crisp edges on genuine transparency. Do not redraw, replace, simplify, or reinterpret the letterforms or pod motif. No smiley face, eyes or mouth. No extra text or graphic elements.”

