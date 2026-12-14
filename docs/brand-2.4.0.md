# ELAM brand guide · 2.4.0 (Direction 11 Playful)

## The identity

The website now uses the approved **Direction 11 Playful** logo: **ഏലം** in bouncy hand-drawn Malayalam letters, with a smiling cardamom pod as the anusvara and small chilli sparks. English **ELAM** in rounded Fredoka letters sits underneath where needed. The brand line stays **Good things from our kitchen.** and the location stays **Kodur, Malappuram, Kerala**.

The logo is drawn in code from vector outlines (`src/components/brand-paths.ts` and `src/components/brand.tsx`), so it is crisp at every size, needs no font, and can animate.

## Colours

| Colour | Value | CSS variable | Role |
| --- | --- | --- | --- |
| Mango Yellow | `#FFC23D` | `--mango` | Hero, highlights, icon backgrounds |
| Coconut Cream | `#FFF6E4` | `--cream` | Main page background |
| Backwater Teal | `#0F5257` | `--teal` | Letters, headings, buttons, footer, outlines |
| Cardamom Green | `#4E8A22` | `--green` | Pod, emphasised words, prices |
| Leaf | `#B8DE7E` | `--leaf` | Highlighter marks, soft fills |
| Chilli | `#E5533D` | `--chilli` | Sparks and small accents only |

All variables are set at the top of `src/app/playful.css`.

## Fonts

- **Fredoka** (variable, bundled locally as `src/app/fonts/Fredoka-Variable.woff2`) for headings, buttons and navigation. It matches the rounded English ELAM.
- **DM Sans** for body text, forms and prices.

## Where things live

| File | What it does |
| --- | --- |
| `src/components/brand.tsx` | `ElamLogo` (colour, reversed, black, white; optional animation), `ElamWordmark`, `Pod` |
| `src/components/motion.tsx` | `MotionObserver` (scroll reveals) and `PodBuddy` (pod whose eyes follow the pointer and blink) |
| `src/app/playful.css` | Palette, buttons, cards, header, footer, admin and all shared motion |
| `src/app/home.css` | Homepage layout: hero, crossed marquee tapes, steps, story band, link tiles |
| `src/app/brand-theme.css` | Base layout from 2.3.0, recoloured to the new palette |
| `public/brand/`, `public/icons/` | Logo SVGs, social image, favicon and app icons |
| `brand/` | Full brand kit for print and social |

## Motion

- The homepage logo traces its letters, fills them, then the pod pops in and the sparks flicker.
- Sections rise into view as you scroll (`data-reveal`, `data-reveal="pop"`). Add `style={{ '--i': n }}` to stagger items.
- Pages fade in on navigation (`src/app/(store)/template.tsx`).
- The pod mascot blinks and its eyes follow the pointer. It is decorative and hidden from screen readers.
- Everything respects **Reduce motion**. With that setting on, or without JavaScript, all content is shown immediately with no movement.

## Photographs and illustrations

These are unchanged from 2.3.0. Upload real product photos in **Admin → Products**. The homepage kitchen scene is labelled as an illustration.

## Honest notes

The Malayalam letters are reshaped from the open-licence Chilanka font (OFL). Have a designer hand-refine them before a trademark filing, and have a Malayalam reader confirm the logo reads as ഏലം.
