# Reservation expiry in ELAM 2.5.2

Migration `009_order_reliability.sql` keeps the existing 30-minute reservation period and fixes the case where an abandoned checkout holds the last jar indefinitely.

## Availability checks

The server releases elapsed reservations before reading current availability. The quote function also performs cleanup inside the shared inventory transaction lock. A customer can therefore buy stock released by an expired checkout without waiting for someone to open the admin orders page.

The cleanup function is `public.elam_upi_release_expired()`. It is safe to repeat and executable only by the server role (or the database owner), not anonymous or ordinary signed-in clients.

## Background cleanup

Choose one scheduler. Availability cleanup is also retained as a fallback.

### Database scheduler

If `pg_cron` is already installed, migration 009 attempts to register an every-minute job named `elam-release-expired-reservations`. If it is unavailable or the migration user cannot schedule jobs, the database upgrade still succeeds.

After enabling the extension in a database that supports it, run this once using the privileged database SQL editor:

```sql
select cron.schedule(
  'elam-release-expired-reservations',
  '* * * * *',
  'select public.elam_upi_release_expired();'
);
```

Verify the named job in the scheduler interface or with:

```sql
select jobname, schedule, active
from cron.job
where jobname = 'elam-release-expired-reservations';
```

### Host or external scheduler

Set a private server environment variable named `ELAM_MAINTENANCE_SECRET` to a random value of at least 32 characters, restart the application, and configure the scheduler to make an HTTPS POST every minute to:

```text
https://YOUR-ELAM-DOMAIN/api/maintenance/reservations
```

Set the request header to `Authorization: Bearer YOUR_MAINTENANCE_SECRET`. Store that value in the scheduler's secret settings. Do not put it into a URL, public browser code or a committed configuration file. The endpoint accepts POST; schedulers that only support GET must use the database option or a POST-capable job.

A successful response includes `ok: true` and the number of reservations released. A missing server secret returns 503, an incorrect token returns 401, and a database failure returns 503 so the scheduler can retry.

## Check the outcome

In a test environment, place an unpaid order against the last pack, let its payment window expire, then check stock and start a new checkout without visiting administration. The pack should be available again. Confirm that repeated cleanup does not subtract a reservation twice.

An expired or cancelled order can still receive late money. Expiry is not proof that no money was transferred. The payment handlers retain explicit review/refund handling rather than automatically treating a late payment as an ordinary new order.

## Refund stock accounting

`inventory_committed` records whether an order consumed physical stock. A payment refund does not automatically add jars back: food already prepared, packed or sent must be inspected before recording a separate stock adjustment. A cancelled order whose late payment was only recorded for review never consumes or restores inventory.
