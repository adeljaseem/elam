# ELAM Website 2.6.7 · Release notes

Prepared 16 December 2026. Order notifications, public support and the corrected family story.

- Migration 015 saves new-order event snapshots in the same transaction as the order change. Private deliveries use deduplication, leases, retry backoff, current-consent checks and suppression of obsolete updates. Existing orders and Razorpay test orders do not generate new live messages.
- Telegram owner alerts, optional Resend customer/owner email, and optional official WhatsApp template messages run after the response with a five-minute Netlify fallback. An API acknowledgement is shown as provider acceptance, never as confirmed delivery or reading.
- Customer checkout stays guest-based. Email remains optional; WhatsApp updates use an unchecked choice, saved atomically with the new order and never restored by replaying a checkout. The private order page provides opt-out.
- `/admin/notifications` shows configuration checks, pending jobs and failures, with deliberate retries for uncertain sends. No passwords or API tokens are exposed in the UI or logs.
- Public contact details support independent WhatsApp, telephone, email and hours. Migration 015 seeds the user-approved telephone/WhatsApp number only where blank and only once.
- Home, story and FAQ now describe our aunt's Jannath Food Products business, shops in Malappuram and Kottakkal, repeat/wholesale orders and the reason for bringing the food online.

Apply [the 2.6.7 upgrade](docs/upgrade-2.6.7.md), then follow [notification setup](docs/ORDER-NOTIFICATIONS.md). No new dependency, catalogue import, price update or payment-key change is required. Messaging providers remain inactive until configured; validation uses isolated fixtures, not live messages.

---

# ELAM Website 2.6.6 · Release notes

Prepared 15 December 2026. Starting catalogue, made-to-order sizes and weight-based Kerala delivery.

- Twelve varieties with 200 g, 500 g and 1 kg draft packs; thirty-six price points. Exact known ingredients are prepared without invented stock, packed weights, shelf life or photographs.
- A one-time, transaction-protected import changes the agreed prices on matching existing sizes, preserves existing Dates prices while its supplier cost is unknown, and hides other old sizes without deleting their order history.
- Migration 014 permits blank shipping weights only on inactive drafts and adds optional verified delivery bands. Quote and order placement use the same combined delivery-and-packing charge. Existing flat rates and PIN exceptions remain unchanged until reviewed.
- Customer copy distinguishes product prices from delivery and packing. Preparation wording also fits the two brined products.
- Existing payment, reservation, admin authentication, photo compression and UI styles remain intact.

Use [the launch guide](docs/catalogue/launch-guide.md). SQL files must be applied separately in Supabase; the source installer never connects to the database.

---

# ELAM Website 2.6.5 · Release notes

Prepared 15 December 2026. Payment connection repair and diagnostics for the 2.6.4 source.

Razorpay order-setup failures now show operation-specific feedback and a safe support code. Server logs distinguish authentication/access/request failures, provider outages, network failures, timeouts and unreadable responses without logging credentials or customer/payment records. The private admin Shop information tab includes a read-only check of the deployed API mode and credential acceptance. Existing Test/Live mismatches are explained before the payment claim RPC, whose authoritative checks remain intact.

This patch preserves payment identity, signature/capture validation and uncertain-creation recovery. It has no database migration, dependency change or stylesheet change. It cannot replace the merchant's Netlify credentials or certify live provider approval; see [the connection guide](docs/payment-connection-2.6.5.md).

## Previous release: 2.6.4

Adds a Netlify Free deployment path for the existing frontend and backend, with a five-minute scheduled dispatcher and an authenticated background payment worker. Shared verification keeps the existing capture, amount/currency, refund, idempotency and reservation rules. Preview/unpublished contexts cannot run the worker. The launch checker supports the native schedule, and the included guide covers free usage limits, Supabase and Razorpay Test-to-Live setup.

No new SQL migration, npm dependency or UI/style change is introduced in 2.6.4. Existing Node deployment support remains available. See [Upgrade](docs/upgrade-2.6.4.md), [Free hosting guide](docs/go-live-2.6.4.md) and [Verification](docs/verification-2.6.4.md).

---

# ELAM Website 2.6.3 · Release notes

Adds checkout spacing and narrow-admin form fixes, locks mutable fields through pending form requests, bounds webhook acknowledgement waits, and includes a production runner, read-only launch checker, explicit search-indexing setting and a clear no-JavaScript message. It retains the approved brand, jar and cardamom UI. No SQL migration is required.

See [Upgrade](docs/upgrade-2.6.3.md) and [Verification](docs/verification-2.6.3.md). The current free-hosting recommendation is in the 2.6.4 guide above.

---

# ELAM Website 2.6.2 · Release notes

Removes the jar story’s bottom status captions, visible illustration disclaimer and Pause/Resume button. Frees that space for the scene and corrects the camera movement so the raised lid stays within the canvas throughout the scroll sequence. The story still follows scrolling, its keyboard-accessible progress control remains, and device reduced motion keeps the still-image presentation.

See [Upgrade to 2.6.2](docs/upgrade-2.6.2.md) and [Verification](docs/verification-2.6.2.md). No new dependency, SQL or environment configuration is required.

---

# ELAM Website 2.6.1 · Release notes

Adds a small cardamom companion to storefront browsing pages. It runs toward a mouse pointer or genuine mobile tap, settles, and fades after resting. Pointer events pass through it, scrolling gestures are ignored, and device reduced motion suppresses the companion. The global Animations on/off button is removed; the old saved toggle value is no longer used. The existing 3D jar story keeps its own Pause/Resume controls.

See [Upgrade to 2.6.1](docs/upgrade-2.6.1.md) and [Verification](docs/verification-2.6.1.md). No new dependency, SQL or environment configuration is required.

---

# ELAM Website 2.6.0 · Release notes

Adds the optional 3D jar story to the homepage in the existing cream, teal, mango-yellow and green theme. Cut vegetables and spices tumble into the jar with native scroll progress, and the lid closes at the end. Includes responsive controls, pause/resume, lazy-loaded Three.js, capped pixel density, static reduced-motion/WebGL fallback and a bundled preview. No payment, SQL, environment or admin-upload changes.

See [Upgrade to 2.6.0](docs/upgrade-2.6.0.md) and [Verification](docs/verification-2.6.0.md).

---

# ELAM Website 2.5.4 · Release notes

Automatic browser-side preparation of gallery and product photos. Large JPEG, PNG and WebP inputs up to 30 MiB and 60 megapixels are resized and compressed before submission (3 MiB target, 2048-pixel long edge); already-small images are retained. WebP is preferred with JPEG fallback. Existing server limits, authentication, permission checks, metadata stripping and responsive renditions remain unchanged. No SQL or dependencies changed. See [Upgrade to 2.5.4](docs/upgrade-2.5.4.md) for installation and verification limits.

---

# ELAM Website 2.5.3 · Release notes

Prepared 8 December 2026. Source patch for the delivered 2.5.2 project.

## Cart spacing

The current Playful theme made `.cart-line` and `.sum` into fully bordered rounded cards. Their original rules added vertical padding only, so text touched the side borders. The item list also lacked an inter-card gap, and the summary had no consistent vertical gaps between its text and action.

The patch adds cart-specific classes and CSS for complete card padding, item separation, an inset subtotal, summary spacing and a shorter gap above the cart content. Desktop retains two columns; below 900px the cart becomes one column. Flexible tracks and wrapping handle long product names, price text and status messages. Quantity controls retain usable spacing and 48px vertical targets; the delivery action spans its card on narrow phones.

Quantity fields gain product-specific accessible labels, and pending Update/Remove buttons say Updating/Removing. Calculations, availability checks, limits and mutation endpoints are unchanged.

## Theme and payment scope

Colours, fonts, logo, mascot, other routes, animations and the 2.5.2 star removal remain. All added CSS is scoped to `.cart-page`. The partly scrolled payment screenshot does not establish a fresh-page header defect, so no global header offset was changed.

The direct UPI QR in the screenshot is manual UPI. The application still selects configured Razorpay for new orders under `auto`, while incomplete setup retains the requested manual fallback. Existing orders keep their saved method. The added [First Razorpay test](docs/razorpay-first-test.md) guide explains how to confirm the selected provider and make a simulated payment.

## Installation

Follow [Upgrade to 2.5.3](docs/upgrade-2.5.3.md). **No new SQL and no dependency changes.** Existing database migrations 001–013 and payment backend code are byte-identical to 2.5.2. Keep your private environment file.

See [Verification](docs/verification.md) for checks and limitations. No live gateway payment, account activation or deployment was performed.
