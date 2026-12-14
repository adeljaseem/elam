# ELAM: confirm Razorpay and make the first test payment

Checked against the application code and official Razorpay documentation on 8 December 2026. Included with the 2.5.3 cart-spacing patch.

## Identify the screen you are seeing

The page with a receiving UPI ID, a direct QR, **Pay with a UPI app**, and **This order uses manual UPI verification** belongs to a manual UPI order. A transfer through that QR is a real bank payment; it is not a Razorpay simulation. Staff must verify the receiving bank credit and confirm it in ELAM.

A Razorpay Test order displays **Test checkout. This order uses Razorpay test mode and does not collect real money.** and **Pay securely with Razorpay**. Clicking that button opens Razorpay's checkout window. Changing the Dashboard's Test/Live toggle alone does not change ELAM's environment settings or the provider already saved on an order.

## 1. Use actual Test Mode credentials

In Razorpay Dashboard, select Test Mode and open **Account & Settings → API Keys**, under Website and app settings. Generate a Test key pair if you do not already have one. Use the full Key ID and its matching Key Secret, saved privately. Do not paste the secret into chat.

Edit `.env.local` beside your project's `package.json`. Keep the existing Supabase values, bag secret and manual UPI settings. Set these names once each:

| Environment setting | Value |
| --- | --- |
| `ELAM_PAYMENT_PROVIDER` | `auto` |
| `RAZORPAY_KEY_ID` | The complete actual Test Key ID beginning `rzp_test_`. |
| `RAZORPAY_KEY_SECRET` | The secret belonging to that Test Key ID. |
| `RAZORPAY_WEBHOOK_SECRET` | Your separate webhook signing secret, at least 32 characters. |

If you already have a valid webhook secret configured, keep it and make sure the Dashboard webhook uses the same value. If it is absent, generate one on your own computer:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy that value into `RAZORPAY_WEBHOOK_SECRET` privately. It is distinct from the API Key Secret and the bag-signing secret. This application requires the setting even for the first local callback-based test; creating the secret does not configure webhook delivery by itself.

`ELAM_PAYMENT_PROVIDER=manual_upi` always selects manual UPI. With `auto`, absent or incomplete Razorpay settings select the configured manual UPI fallback. A correctly formatted key still needs to authenticate successfully with Razorpay; the local readiness check cannot prove that the secret matches.

## 2. Restart and confirm the selected method

Stop the running server with Ctrl+C, then run:

```bash
cd ~/PROJECTS/ELAM
npm run dev:local
```

Open `http://127.0.0.1:3107/admin?tab=business` and look under **Shop status**.

- For testing, the payment row should say **Ready · Razorpay test credentials**.
- **Normal UPI payment (manual verification)** means manual UPI is selected. Read the help immediately below the row: it names any unfinished Razorpay setting or explains an explicit manual selection, without exposing its value.

If the row still shows manual UPI, resolve that setting and restart before making the next test order. Opening the current QR page again will not change its stored payment provider.

## 3. Create a fresh test order

Use a staging database and test product where possible. Although Razorpay Test Mode does not move real money, ELAM still creates an order, reserves stock and records simulated confirmation in the connected database. Keep that order out of real dispatch.

Add an available pack to the bag, continue to delivery, review the total and place a new order. Existing manual orders remain manual, so do not reuse their private payment links to test the gateway.

The new page must show the **Test checkout** notice and **Pay securely with Razorpay**. If it still shows the direct manual QR, return to the admin payment status before making any transfer.

## 4. Complete a simulated payment

1. Click **Pay securely with Razorpay**.
2. In the Razorpay window, choose **Netbanking** if it is available for your account.
3. Choose one of the offered banks.
4. On Razorpay's mock bank page, choose **Success**.
5. Return to ELAM and allow payment verification to finish.

The provider's Test flow uses simulated results and does not send you to a real bank login. Confirm Test Mode before proceeding. Account-enabled payment methods may vary; use a method offered by the actual checkout.

In ELAM, the private order-update page should show the confirmed payment. In Razorpay Dashboard, keep Test Mode selected and check **Transactions → Payments** for the matching payment and amount. The expected completed state is **Captured**. ELAM keeps a merely **Authorized** payment waiting; configure automatic capture using the existing `docs/razorpay-setup.md` instructions.

For a second separate test, choose **Failure** on the mock bank page. ELAM must not mark that payment paid. Also close a payment window without paying and use **Check payment status**; closing it is not a successful payment.

## 5. Understand the local test's boundary

The browser callback posts the response to ELAM's verification endpoint. ELAM verifies the signature and fetches current provider state before confirming the order. That can work locally because the server makes outbound API calls. **Check payment status** also uses an outbound provider check.

Testing payment confirmation after the customer closes the browser requires a publicly reachable HTTPS webhook. Razorpay cannot deliver webhooks to your computer's `127.0.0.1` address. Complete the public webhook, automatic capture and authenticated maintenance schedule in `docs/razorpay-setup.md` before relying on unattended confirmation or opening live gateway payments.

## Official references

- [Razorpay API keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys)
- [Web Standard Checkout: testing and payment status](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps)
- [Webhook setup](https://razorpay.com/docs/webhooks/setup-edit-payments/)

The 2.5.3 source patch fixes cart layout. It does not add keys, activate an account, change a saved order's payment method or perform a real provider test on your behalf.
