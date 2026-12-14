# ELAM Website 2.5.2 · Release notes

Prepared 8 December 2026. Patch for the delivered 2.5.1 project.

## Checkout repair

The supplied logs show a successful quote followed by a 503 during order placement, before a payment window opens. An isolated database reproduced this exact pattern when original migrations 009–012 had not all been applied: the old quote RPC works, but the recovery column and newer placement function are missing. The actual user's database was not accessed, so this is a reproduced cause rather than a claim about its current schema.

- A repeat-safe database helper recognizes complete original checkpoints 008–013, installs only missing updates through 013, preserves data and reloads the API schema cache. It refuses an unexpected or customised schema without committing changes.
- Checkout now distinguishes schema, access, connection and unknown storage failures. The customer sees a fixed reference; the terminal records a fixed corrective action and validated error code. Raw database messages, addresses and keys are not returned.
- Missing-function errors can no longer be mistaken for invalid PIN/address details just because an RPC parameter name contains `pin`.
- An uncertain checkout retains its signed operation and delivery snapshot. Retrying does not silently create a fresh order reference.
- **Review order again** recovers an existing order or closes the original attempt under the database placement lock before allowing a fresh quote. A delayed request using the closed attempt cannot create another order. Expired totals use this action too.
- The new private ledger stores an operation UUID, proof hash and timestamp; it stores no delivery details or raw proof token.

## Payment setup

The admin payment row now identifies the particular unfinished Razorpay environment setting. It does not reveal its value. Automatic selection and manual UPI fallback are preserved, and public shop-profile fields remain optional for the application.

An existing manual UPI order remains manual even after adding Razorpay keys. Existing Razorpay orders remain bound to Razorpay after later environment changes; an API failure does not switch the buyer to a second payment method.

## Visual cleanup

- Removed decorative star pseudo-elements, the homepage starburst and marquee star separators across desktop and mobile rules.
- Removed the star glyph from the motion control.
- Changed visible review rating stars to numeric ratings such as “5 out of 5”, retaining the rating input and stored review data.
- Kept the existing colours, fonts, logo, pod mascot, layout and remaining animations.
- Added `data-scroll-behavior="smooth"` to the root HTML element, resolving the Next.js warning while keeping smooth anchor scrolling.
- Made the cart's general payment explanation suitable for either payment provider.

## Installation

**Apply both the source patch and database helper.** The source installer does not connect to Supabase or apply SQL. This release adds migration **013_checkout_retry.sql**; original migrations 001–012 are unchanged.

Follow [Upgrade to 2.5.2](upgrade-2.5.2.md) for patch commands, the SQL Editor step, restarting, and recovering the earlier checkout. Keep the same Supabase project and valid private settings. Do not reset/reseed, clear the unresolved checkout record or pay twice.

## Verification

See [Verification](verification.md) for the executed checks and limits. No real payment, live Supabase operation, provider-account action or deployment was performed.
