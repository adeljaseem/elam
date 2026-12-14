# Launch checks · ELAM 2.6.4

Follow [the complete go-live guide](go-live-2.6.4.md) for Netlify Free, Supabase, Razorpay, usage limits and exact commands. This is an owner checklist, not a new application gate.

- Source reports 2.6.4; `npm run check` passes with Node 24. Database is already at migration 013; no new SQL is required.
- Final HTTPS `SITE_URL`, valid private host variables and approved merchant/payment setup match the intended environment.
- Fresh production secrets replace values previously shared; active payments are reconciled before changing signing credentials.
- Supabase admin membership, actual login/recovery email, private image uploads, database backups and Storage-object backup are tested.
- Products, prices, sizes, packed weights, stock/capacity and delivery rates are ready. Customer contact/policy content is truthful and satisfies the chosen provider's approval.
- Test Mode is verified on separate test data. Production Live keys, automatic capture, the Live webhook and all seven handled events are configured.
- Netlify publishes `elam-payment-dispatch` on its five-minute schedule and `elam-payment-worker` in background mode; maintenance logs and queue progress are healthy. Use `ELAM_MAINTENANCE_DRIVER=netlify`, `ELAM_RUN_MAINTENANCE=false`. An always-on Node host instead uses the supplied internal worker.
- The intended-mode configuration check passes. A controlled Live payment confirms provider capture, ELAM paid status and correct stock; actual settlement is checked separately.
- Desktop and real-phone checkout, UPI handoff, failure/cancellation and private order links are tested on the deployed origin.
- Both `ENABLE_CHECKOUT=true` and the admin Open ordering switch are enabled when ready. Manual UPI remains available, with staff bank-credit verification.
- `ELAM_INDEXING_ENABLED=true` is set and rebuilt for public launch. Uptime/cost/webhook alerts and daily order handling are assigned.

See [verification](verification-2.6.4.md) for what the isolated tests establish and what remains account/device-specific. A source patch does not activate accounts, buy hosting or deploy automatically.
