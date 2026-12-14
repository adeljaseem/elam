# Open ordering now · ELAM 2.6.2

## 1. Confirm the source and database versions

Follow [Upgrade to 2.6.2](upgrade-2.6.2.md) to apply the jar story cleanup patch, then run `npm ci`, `npm run check` and `npm run dev:local`. Confirm **2.6.2** in the terminal and at `http://127.0.0.1:3107/version`.

No new SQL is required when the earlier database upgrade through migration 013 already succeeded. If it never completed, finish the separate [2.5.2 database update](upgrade-2.5.2.md).

For automatic gateway testing, use [First Razorpay test](razorpay-first-test.md). The steps below describe the manual UPI flow.

## 2. Keep your receiving account configured

In `.env.local`, keep your working Supabase credentials and valid `ELAM_BAG_SECRET`. Use:

```dotenv
ELAM_PAYMENT_PROVIDER=auto
ELAM_MERCHANT_UPI_ID=YOUR_REAL_RECEIVING_UPI_ID
ELAM_UPI_PAYEE_NAME=YOUR_REAL_PAYEE_NAME
ENABLE_CHECKOUT=true
```

Replace the receiving-account placeholders. You can leave Razorpay setup for later. Without complete gateway settings, `auto` uses manual UPI. To force manual UPI regardless of existing gateway settings, use `manual_upi` instead. Restart after changes.

## 3. Prepare delivery and one product

In **Delivery rules**, set postage, the maximum packed order weight and supported PINs, then open Kerala delivery.

Create or edit a product. Enter its description and applicable food facts. Add a size, price and packed weight including its container/packaging. Provide stock or made-to-order capacity, enable the size and publish.

## 4. Open ordering in admin

Tick **Open ordering** and save. The optional public shop-profile section may stay collapsed and empty. It does not need a registration number or address before the application permits ordering. The saved settings, receiving UPI account, bag signing, database and delivery must still work.

## 5. Check the manual payment flow

Place a small deliberate order using details you control. Confirm the amount and payee in the UPI app before making the transfer. This is a real transfer, not a simulated gateway payment.

In `/admin/orders`, open the matching order. Check the actual receiving bank credit, exact amount and unique transaction reference, then confirm it. The customer's private link should show the updated status. A QR scan, payment screenshot or Check payment status click alone does not mark it paid.

If money was debited but the order still waits, reconcile that payment before asking for another transfer. Review late/cancelled-order payments instead of automatically reopening fulfilment.

## 6. Add Razorpay when ready

Follow [Razorpay setup](razorpay-setup.md) for Test Mode, capture, public webhooks and the retry schedule. With `auto`, complete gateway settings select Razorpay for new orders after restart. Existing manual orders stay manual; existing Razorpay orders are not converted when configuration changes.

Complete [Launch checks](launch.md) for the chosen method. Staff continue to book parcels externally, enter postal references and update kitchen/shipping stages. ELAM does not send order notifications, book parcels or issue refund money automatically.
