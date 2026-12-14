# ELAM 2.6.2 → 2.6.3

Production preparation and verified functional/layout fixes. The approved branding, scrolling jar story and cardamom runner remain.

## Changes

- Lock ordinary form fields while a save/refresh is pending, so visible values cannot change after submission.
- Separate the checkout item summary and delivery form with a consistent 20px gap.
- Stack the admin product-type choices below 360px to avoid broken labels.
- Bound Razorpay webhook inbox persistence to 3.5 seconds. Uncertain persistence returns a retryable failure; duplicate delivery remains safe.
- Add a JavaScript-required explanation for browsers that would otherwise stay on the streamed loading screen.
- Add an always-on Node production runner, optional authenticated maintenance worker and read-only launch configuration check.
- Keep previews out of search by default; use `ELAM_INDEXING_ENABLED=true` and rebuild for final public indexing.
- Standardise the production deployment on Node 24 and update account/hosting setup documentation.

## Apply

Stop the server, extract the patch into Downloads, then run from the delivered 2.6.2 project:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.2-to-2.6.3-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.2-to-2.6.3-patch/apply-patch.mjs
node --version
npm ci
npm run check
npm run dev:local
```

Use **Node 24**. Confirm version 2.6.3 at `/version`. The installer validates affected files before writing, backs up changes, preserves private environment files and refuses conflicting local edits. Reapplying a successful patch is a no-op.

No new npm dependency or SQL migration is needed. The database remains at migration 013. Public business details remain optional in application ordering checks; provider requirements are handled separately during launch.

## New environment names

| Name | Local/preview | Recommended production |
| --- | --- | --- |
| `ELAM_INDEXING_ENABLED` | `false` | `true` only after content/payment checks; rebuild required |
| `ELAM_RUN_MAINTENANCE` | `false` for ordinary local development | `true` with `npm run start:production` and a valid maintenance secret |

The production runner reads host process variables. For a local worker test with a private env file use `node --env-file=.env.production.local scripts/start-production.mjs`; plain `npm run dev:local` does not run the worker. Do not change local values to Live keys merely to inspect the design.

Full deployment instructions: [Go live with 2.6.3](go-live-2.6.3.md). Exact test results: [Verification](verification-2.6.3.md).
