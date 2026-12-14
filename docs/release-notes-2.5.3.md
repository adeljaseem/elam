# ELAM Website 2.5.3 · Release notes

Prepared 8 December 2026. Source patch for the delivered 2.5.2 project.

## Cart spacing

The current Playful theme made `.cart-line` and `.sum` into fully bordered rounded cards. Their original rules added vertical padding only, so text touched the side borders. The item list also lacked an inter-card gap, and the summary had no consistent vertical gaps between its text and action.

The patch adds cart-specific classes and CSS for complete card padding, item separation, an inset subtotal, summary spacing and a shorter gap above the cart content. Desktop retains two columns; below 900px the cart becomes one column. Flexible tracks and wrapping handle long product names, price text and status messages. Quantity controls retain usable spacing and 48px vertical targets; the delivery action spans its card on narrow phones.

Quantity fields gain product-specific accessible labels, and pending Update/Remove buttons say Updating/Removing. Calculations, availability checks, limits and mutation endpoints are unchanged.

## Theme and payment scope

Colours, fonts, logo, mascot, other routes, animations and the 2.5.2 star removal remain. All added CSS is scoped to `.cart-page`. The partly scrolled payment screenshot does not establish a fresh-page header defect, so no global header offset was changed.

The direct UPI QR in the screenshot is manual UPI. The application still selects configured Razorpay for new orders under `auto`, while incomplete setup retains the requested manual fallback. Existing orders keep their saved method. The added [First Razorpay test](razorpay-first-test.md) guide explains how to confirm the selected provider and make a simulated payment.

## Installation

Follow [Upgrade to 2.5.3](upgrade-2.5.3.md). **No new SQL and no dependency changes.** Existing database migrations 001–013 and payment backend code are byte-identical to 2.5.2. Keep your private environment file.

See [Verification](verification.md) for checks and limitations. No live gateway payment, account activation or deployment was performed.
