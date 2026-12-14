# ELAM 2.5.2 → 2.5.3: cart-spacing patch

This update corrects the bag page shown in your screenshot. The existing rounded theme gave the item and subtotal rows complete borders, but their original CSS supplied only vertical padding. The patch adds padding on every side and organizes the gaps between items, summary copy and actions.

## What changes

- Comfortable padding inside item cards and the order summary.
- Spacing between multiple cart items and between summary sections.
- An inset subtotal row, with its amount aligned to the right.
- Less empty space above the cart heading and before the cards.
- Two columns on desktop, one column below 900px, wrapping controls and a full-width delivery button on narrow phones.
- Product-specific quantity labels and clear Updating/Removing button feedback.

The new rules are scoped to the cart. The colours, fonts, logo, mascot, stars removal, payment flow, prices, quantity limits and update/remove endpoints remain as in 2.5.2.

## 1. Apply the patch

Stop the server with Ctrl+C. Extract `ELAM-2.5.2-to-2.5.3-patch.zip` into Downloads, then run from your existing project:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.5.2-to-2.5.3-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.5.2-to-2.5.3-patch/apply-patch.mjs
```

Adjust the Downloads path if you extracted elsewhere. Do not manually copy the entire `payload` folder over the project.

The installer checks affected file hashes before writing, backs up changed files, preserves `.env.local` and recognizes an already-applied patch. If it reports conflicting local edits or a different source version, stop and preserve your changes; do not bypass the check. This patch targets the delivered 2.5.2 source.

## 2. No new SQL for this release

**If your database update through migration 013 already succeeded, do not rerun SQL for 2.5.3.** No migrations, database functions, credentials or payment-selection code change in this patch. If the earlier 2.5.2 database update never completed, use `docs/upgrade-2.5.2.md` to finish that separate prerequisite.

## 3. Check and restart

```bash
npm ci
npm run check
npm run dev:local
```

The terminal and `http://127.0.0.1:3107/version` should show **2.5.3**. Refresh `/cart`; if the browser retains an older stylesheet, use Ctrl+Shift+R. Do not clear saved checkout/session data to refresh the CSS.

Check the cart at desktop and phone widths with one item, several items and a long product name. Update a quantity, remove an item, and continue to delivery. Existing prices, total calculation and server-side availability checks are retained.

## 4. About the payment screenshot

The direct QR and **Pay with a UPI app** are the existing manual UPI flow. That order requires bank-credit verification by the owner. It is a real transfer flow, not a Razorpay test transaction.

For Razorpay, first confirm **Ready · Razorpay test credentials** in Admin → Shop information. Then create a new test order: the payment page should show **Test checkout** and **Pay securely with Razorpay**. Existing manual orders keep their original provider.

Follow [First Razorpay test](razorpay-first-test.md) for the exact environment settings, how to check the selected method, the simulated bank success/failure flow and the local-versus-public-webhook distinction. No secrets are required in chat.

## Scope and verification

The patch does not activate your gateway, update private settings or perform payments. See [Verification](verification.md) for checks performed and the browser/environment limits.
