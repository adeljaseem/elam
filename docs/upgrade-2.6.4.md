# ELAM 2.6.4 — free hosting deployment support

This release adds a Netlify Free deployment path for the existing frontend and backend. It keeps the approved UI, jar scene, cardamom companion and the functional fixes from 2.6.3. It does not deploy your accounts automatically.

## Choose the patch that matches your current folder

Check `package.json` or open `/version` on your running local site. Stop the development server before applying the patch.

| Installed version | Patch |
|---|---|
| 2.6.2 | `ELAM-2.6.2-to-2.6.4-patch.zip` — includes the 2.6.3 fixes |
| 2.6.3 | `ELAM-2.6.3-to-2.6.4-patch.zip` |

For 2.6.2, extract the matching archive into Downloads, then run from your existing project:

```bash
cd ~/PROJECTS/ELAM
node ~/Downloads/ELAM-2.6.2-to-2.6.4-patch/apply-patch.mjs --check
node ~/Downloads/ELAM-2.6.2-to-2.6.4-patch/apply-patch.mjs
npm ci
npm run check
npm run dev:local
```

For 2.6.3, use the `ELAM-2.6.3-to-2.6.4-patch` folder in both installer commands. Adjust the extracted path if needed. Select Node 24 first; the verified runtime is 24.22.3 with npm 11.19.1.

The installer checks affected source files and payload integrity before writing, creates backups and leaves `.env.local` and unrelated files untouched. If it reports a source conflict, preserve your edits and resolve the reported differences; do not force an overwrite. Reapplying a successfully applied patch is a no-op.

The full `ELAM-Website-2.6.4.zip` is an alternative fresh source folder. Copy your existing private `.env.local` into that new folder, run the commands above beginning with `npm ci`, and keep the same database. A fresh source archive does not include custom local edits made outside this release.

## Database

**No new SQL migration is needed** when migrations 001–013 are already installed. Keep your existing Supabase project, orders, admin membership, storage and access policies. Do not reset the database to apply a website patch.

## Netlify environment additions

On the Netlify project, set:

```dotenv
ELAM_MAINTENANCE_DRIVER=netlify
ELAM_RUN_MAINTENANCE=false
```

Keep a unique, private `ELAM_MAINTENANCE_SECRET` of at least 32 printable ASCII characters. The included five-minute dispatcher and background worker use it automatically. Keep `ELAM_MAINTENANCE_DRIVER=node` and `ELAM_RUN_MAINTENANCE=false` for ordinary local development. An always-on Node host instead sets both the node driver and `ELAM_RUN_MAINTENANCE=true`, and starts with `npm run start:production`.

Follow [the full free-hosting launch guide](go-live-2.6.4.md) before enabling real payments. See [verification](verification-2.6.4.md) for the tests completed and account-specific checks still required.
