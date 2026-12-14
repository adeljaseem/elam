# Payment retries and reservation maintenance

## Recommended free deployment (2.6.4)

On Netlify Free, use `ELAM_MAINTENANCE_DRIVER=netlify` and `ELAM_RUN_MAINTENANCE=false`. The included `elam-payment-dispatch` function runs every five minutes on the current published production deploy. It releases expired stock holds and checks for due or abandoned payment-inbox work. Only when work exists does it send an authenticated request to `elam-payment-worker`, which runs the shared verification code as a native background function. This avoids the synchronous Next.js handler's execution limit. Do not add an external cron or the Node process timer for this setup.

Both functions require a real published production deploy, the intended driver and a `SITE_URL` matching that Netlify site's primary HTTPS URL. A separate staging project uses its own published deploy, Test keys and test database. A branch deploy or Deploy Preview must not process production payment records. The background request uses a dedicated Bearer secret and rejects redirects; it never sends Supabase or Razorpay credentials in the dispatch request.

Five minutes is the recovery/cleanup interval, not the normal checkout confirmation delay. A valid webhook still saves its event and immediately attempts processing, and the customer's payment callback/status action can verify capture directly. Existing retry delays and leases still govern each inbox entry. A background invocation's HTTP 202 means accepted for execution; check its logs and the actual queue/order state to confirm completion.

See [the free-hosting go-live guide](go-live-2.6.4.md) for exact configuration, credit limits and hosted checks. Native scheduled/background execution is a host feature: local `npm run dev:local` does not start it. Netlify Free has a shared monthly usage cap, so monitor credit use as well as queue health.

## Alternative: always-on Node deployment (2.6.3 and later)

On Railway, run `npm run start:production` with `ELAM_RUN_MAINTENANCE=true` and the configured maintenance secret. The supplied supervisor waits for `/version`, calls the authenticated payment-maintenance endpoint locally, then schedules the next attempt 60 seconds after completion. Requests are serial; long work delays the next tick. Leave Serverless off and configure `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=90`. Do not add another cron for the same setup.

The supervisor reads injected process variables. For a local production-worker check use `node --env-file=.env.production.local scripts/start-production.mjs`. The ordinary development command does not run the worker. Its HTTP timeout stops the caller's wait, not necessarily accepted server/database work; existing durable leases and idempotent operations remain required during restart/deploy overlap.

The other scheduling methods below remain alternatives for hosts where the supplied supervisor is not used. Railway's native cron has a five-minute minimum and cannot provide an every-minute schedule. See [go-live guide](go-live-2.6.3.md) and [Railway cron documentation](https://docs.railway.com/cron-jobs).


ELAM 2.5.2 retains the durable Razorpay webhook inbox introduced in 2.5.0. It stores authenticated webhook references in a private durable inbox. The webhook saves the event before returning success, then starts background processing. If the process stops, or a provider/database call fails, the event stays available for retry.

**For Razorpay orders, enable the supplied Netlify schedule or use an always-on Node worker.** An external Node-host scheduler can call the combined maintenance endpoint every minute. The source includes endpoint and scheduler definitions; verify their actual operation on the chosen host. Manual-only ordering does not require Razorpay setup or this payment queue. See [Reservation cleanup](reservation-cleanup.md) for optional scheduled stock expiry. Keep gateway retries running while any earlier Razorpay orders or refunds still need reconciliation.

## Endpoint and environment

```text
POST https://YOUR-ELAM-DOMAIN/api/maintenance/payments
Authorization: Bearer YOUR_ELAM_MAINTENANCE_SECRET
```

Set `ELAM_MAINTENANCE_SECRET` in the application's server environment to a unique random value of at least 32 characters. Generate it locally:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep it separate from the Razorpay API secret, webhook secret and `ELAM_BAG_SECRET`. Restart or redeploy after adding it. Store the same value in the scheduler's protected secret settings. It is an Authorization header, not a URL query parameter.

The endpoint performs two tasks:

1. Releases expired stock reservations.
2. Claims and processes up to three due payment-inbox events, subject to the worker's run-time budget.

It returns counts such as `released`, `processed` and `failed`. A successful response with `processed: 0` can simply mean there was no due work. A failed job is kept for retry; it is not deleted. A missing/short maintenance secret returns 503, and an invalid Bearer credential returns 401.

`/api/maintenance/reservations` remains available for reservation-only maintenance. For Razorpay, schedule **`/api/maintenance/payments`** so the same job covers both stock and payments. A database cron calling the reservation function does not process payment events.

## Option A: Linux cron on an always-on machine

Use the production host or another trusted machine that stays online. A cron on a laptop cannot maintain production payments while that laptop is off.

### 1. Prepare a private curl configuration

Run as the Linux user that will own the cron job:

```bash
install -d -m 700 "$HOME/.config/elam"
umask 077
touch "$HOME/.config/elam/maintenance.curl"
chmod 600 "$HOME/.config/elam/maintenance.curl"
```

Open that file in your editor and add the following, replacing the domain and secret:

```text
url = "https://YOUR-ELAM-DOMAIN/api/maintenance/payments"
request = "POST"
header = "Authorization: Bearer YOUR_ACTUAL_MAINTENANCE_SECRET"
silent
show-error
fail
connect-timeout = 10
max-time = 65
```

The secret stays in the protected file rather than in the crontab, URL, command history or process arguments. Do not enable verbose/trace output or copy this file into the website repository.

### 2. Call the configured endpoint once

```bash
curl --config "$HOME/.config/elam/maintenance.curl"
```

Confirm it returns the maintenance result without an authentication or application error. This invokes real maintenance in the selected environment; use staging first. A zero-job response is expected on an empty inbox.

### 3. Add the schedule

Check where `curl` and `flock` are installed:

```bash
command -v curl
command -v flock
```

Open `crontab -e` and add this one-line entry. Adjust `/usr/bin/curl` or `/usr/bin/flock` if the preceding commands show different paths:

```cron
* * * * * /usr/bin/flock -n "$HOME/.config/elam/maintenance.lock" /usr/bin/curl --config "$HOME/.config/elam/maintenance.curl" >> "$HOME/.config/elam/maintenance.log" 2>&1
```

`flock` prevents this cron from starting a second overlapping local invocation. The database also leases individual payment jobs, so separate schedulers cannot claim the same current lease.

Check that the cron runs and inspect its protected log. Keep this file and log under the same user with the private directory permissions above. If the website domain or maintenance secret changes, update the protected configuration and test it again.

## Option B: The hosting platform or another scheduler

Create a scheduled HTTPS request with these settings:

| Setting | Value |
| --- | --- |
| Frequency | Every minute |
| Method | `POST` |
| URL | Production origin plus `/api/maintenance/payments` |
| Header | `Authorization: Bearer` followed by the maintenance secret |
| Credential storage | The scheduler's encrypted/protected secret store |
| Failure alert | A monitored administrator email or your existing operational alert channel |

The scheduler must support POST and a secret header. A scheduler that can only open a GET URL is not sufficient for this endpoint. Configure an appropriate request timeout for the deployed handler; its declared Next.js maximum duration is 60 seconds. Check the hosting plan's actual execution limit. If the host terminates background processing early, the durable event remains recoverable by the next scheduled run.

No external scheduler was configured or contacted while preparing this release. Use your hosting provider's current scheduling instructions for the exact control-panel steps.

## Retry behaviour

Migration `012_razorpay_inbox.sql` creates the queue and its service-only operations:

| Situation | Result |
| --- | --- |
| Same webhook event and payload received again | Original queue entry retained; no reset of completed work, lease or retry delay. |
| Same event key with different payload/payment/mode | Rejected instead of overwriting the original. |
| Worker claims a due event | A 90-second lease is recorded and attempt count increases. |
| Worker finishes successfully | Entry becomes `done` with a processed timestamp. |
| Worker reports failure | Entry becomes `pending`; retries wait 1, 2, 4, 8, 16, 32, then up to 60 minutes. |
| Worker stops without recording completion | Another worker can reclaim it when the lease expires. |
| Earlier worker finishes after a newer lease has been issued | Its stale completion cannot overwrite the newer lease. |

Only generic error codes are stored. API keys, raw provider errors and customer details are not placed in `last_error`. Queue receipt alone never marks an order paid or changes stock; the verified payment reconciliation performs those changes separately.

The customer return handler and payment-status action can also reconcile a payment directly. These are useful when an event has not yet arrived. Keep the scheduled retry running because customers may close the browser and never press the status button.

## Monitor the private queue

Run the following as an authorized owner in the Supabase SQL editor or through a server-only administrative connection. Do not expose these queries as a public endpoint.

```sql
select state,
       count(*) as events,
       min(received_at) as oldest_received,
       min(next_attempt) as earliest_retry
from public.elam_razorpay_inbox
group by state
order by state;
```

To inspect unresolved work:

```sql
select event_key, event_type, mode, state, attempts,
       next_attempt, lease_until, last_error, received_at
from public.elam_razorpay_inbox
where state <> 'done'
order by received_at
limit 50;
```

Investigate an increasing backlog, repeated errors or old unresolved events. Check the scheduled request logs, deployment availability, Supabase availability, matching Razorpay account/mode and provider responses. The current worker handles at most three jobs per scheduled call; webhook background execution normally also processes new receipts. If sustained traffic exceeds that capacity, increase the worker/scheduler capacity deliberately and verify the host limits.

| Stored error | Starting point |
| --- | --- |
| `mode_mismatch` | The inbox event belongs to Test Mode while this deployment uses Live keys, or the reverse. Keep environments separate. |
| `provider_unavailable` | Provider data was unavailable or did not contain the expected identity. Inspect the matching Razorpay record. |
| `database_unavailable` | A database lookup/bind could not complete. Check Supabase and migrations. |
| `configuration_unavailable` | Check server credentials and deployment settings. |
| `payment_verification_unavailable` | A verification step failed without a safe, specific stored code. Check server operational logs and the order reference. |

Do not mark queued events done manually to clear the dashboard. Fix the cause, allow a retry, and verify the matching order. Changing `next_attempt` or editing payment records by hand can obscure an unresolved payment.

## Verify recovery on staging

Use an order and Test Mode credentials in the staging database. Confirm a genuine test event is durably received. Cause a controlled temporary provider or database access failure in staging, restore access, then invoke the maintenance endpoint or wait for its schedule. Check that the event eventually becomes done and the order changes once.

This operational test is distinct from the included isolated queue tests. The package tests exercise deduplication, leasing, expired-lease recovery, retry delays and role permissions; they do not prove that your scheduler runs or that a deployed Razorpay webhook has been delivered.
