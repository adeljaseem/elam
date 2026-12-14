# Upgrading to ELAM 2.4.0 · Playful edition

2.4.0 changes how the website looks and moves. It does not change the database, routes, ordering rules, UPI payment flow, admin tools or environment variables.

## Steps

1. Keep your 2.3.0 folder as a backup. Unzip 2.4.0 into a **new** folder.
2. Copy your private `.env.local` into the new folder. Do not change any values.
3. **No SQL is needed.** Keep the same Supabase project.
4. Run:

   ```sh
   npm ci
   npm run check
   npm run dev:local
   ```

5. Open http://127.0.0.1:3107/version and confirm **2.4.0**.

## What changed

- **Logo:** the lemon and lowercase "elam" artwork is replaced by the Direction 11 Playful logo, ഏലം with the cardamom pod, drawn as vector paths (`src/components/brand.tsx`). Header, footer, admin header, gallery, reviews, story and 404 pages all use it.
- **Theme:** Mango Yellow, Coconut Cream, Backwater Teal, Cardamom Green, Leaf and Chilli. The headings font is Fredoka; body text stays DM Sans. Instrument Serif and Bricolage Grotesque are removed.
- **Homepage:** a new layout with:
  - a mango hero with an animated logo, a morphing photo frame and a spinning badge
  - crossed marquee tapes
  - product cards that pop in
  - a "How it works" section
  - a teal story band
  - colourful link tiles
- **Animations:**
  - the logo traces itself in on the homepage
  - sections reveal on scroll
  - pages fade in on navigation
  - buttons press down like real buttons
  - cards tilt on hover
  - the menu slides down with a staggered list
  - the bag count pops when it changes
  - the pod mascot's eyes follow your pointer, and it peeks over the footer
- **Icons:** new favicon, app icons, web manifest and a 1200×630 social sharing image.
- **Brand kit:** the `brand/` folder now holds the Direction 11 board, SVG and PNG logos, and fonts.

## Accessibility

- All animation stops when the device has **Reduce motion** turned on, and all content shows immediately.
- Content is visible without JavaScript.
- Decorative mascots are hidden from screen readers.
- Keyboard focus rings use a clear chilli outline.
- Touch targets stay at least 42–54 px.

## Verification

Run on the 2.4.0 source with Node 22 and no Supabase connection, using the built-in preview catalogue:

- `npm run check`: typecheck, 22 of 22 tests and the production build all passed.
- Browser checks against the production build (`next start`), 37 of 37 passed:
  - the homepage logo finishes animating
  - all scroll-reveal sections become visible
  - the header compacts on scroll
  - the pod's eyes follow the pointer
  - navigation and active states work
  - shop category filters, search, the empty state and Clear filters work
  - a product page opens
  - FAQ items expand
  - the Kerala PIN check responds
  - admin login, write review, checkout, policies, track, pay and version pages load
  - on mobile, the menu opens, closes with Escape, and navigates and closes
  - there is no sideways scrolling at 390 px wide on 10 pages
  - with reduced motion, everything is shown immediately
  - there are no page errors
- Visual review at 1366 px and 390 px wide on every customer page, plus admin login and 404.

Not tested here: adding to the bag, checkout with real stock, payments and admin actions. These need your Supabase project and ordering switched on. Please run one small test order after deploying.
