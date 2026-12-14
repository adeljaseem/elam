# ELAM Website 2.5.1 · Release notes

## What this update changes

The current UI and branding remain in place. New-order payment selection now uses the setup that is available, allowing the existing manual UPI flow to open before Razorpay onboarding is complete.

- **Default `auto`:** select Razorpay when its settings meet the required format; otherwise select manual UPI.
- **Existing `razorpay` setting:** incomplete gateway settings also fall back to the configured manual UPI method.
- **Explicit `manual_upi`:** keep manual UPI selected even if gateway credentials are present.
- **Unknown values:** report a configuration error.
- **Shop information:** public profile fields are optional and can remain collapsed, while the ordering checkbox and save control remain accessible.
- **Image loading:** the first shop row and main product image load eagerly; other images retain lazy loading and the existing feedback.
- **Hydration compatibility:** the body-level extension-attribute handling from 2.5.0 is retained.
- **Version instructions:** setup now explicitly checks the served folder and `/version` for 2.5.1. A log still identifying 2.4.0 is not evidence that the new package is running.

Manual UPI still requires a real receiving ID and payee name. Staff confirm the actual bank credit; a customer clicking a button does not mark the order paid. No cash-on-delivery or pay-later mode is added.

## What payment fallback means

Selection happens for a new order using server configuration. It does not retry a failed gateway payment through another provider. Existing manual UPI and Razorpay orders retain their recorded methods. A gateway outage or uncertain result must be reconciled against the same order, avoiding a second unrelated payment.

A gateway-format check is not proof of account approval or working credentials. Complete Razorpay Test/Live setup remains necessary when using automatic gateway confirmation.

## Database and configuration

There is **no new SQL after 2.5.0**. If 001–012 are already applied, skip migrations. If only 001–008 exist, apply 009–012 once in order before using the new source. No data reset is part of this release.

Preserve your private `.env.local`, valid Supabase values and stable bag secret. The example now defaults `ELAM_PAYMENT_PROVIDER=auto` and identifies Razorpay settings as optional until that method is configured.

## Install and check

Use [Upgrade to 2.5.1](upgrade-2.5.1.md), then [First order](start-here.md). Follow [Razorpay setup](razorpay-setup.md) later if you want automatic gateway confirmation. See [Verification](verification.md) for actual test results and external-service limits.

The functional improvements introduced in 2.5.0 remain: payment verification, checkout recovery, durable webhook retries, reservation reliability, admin data handling and loading feedback. This release does not automatically deploy the site or configure provider accounts.
