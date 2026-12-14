# Kitchen gallery and customer reviews

Guests can browse **/gallery** and **/reviews** on a phone without signing in. Administrators manage both at **/admin/community** with the same Supabase membership checks as the rest of the dashboard. These pages work independently of checkout and the order switch. An empty gallery or review page presents navigation back to the pantry. The application includes no seeded customer photos, ratings or testimonials.

## Connect Supabase

1. Complete the authentication and first-administrator procedure in the main README. Apply the numbered migrations in order, including `supabase/migrations/003_community.sql`. The migration expects a Supabase project with its standard Storage schema and the existing ELAM access functions.
2. Set `SITE_URL` to the canonical website origin. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and the server-only `SUPABASE_SECRET_KEY`. The secret key lets the server transfer approved image bytes to and from private Storage. Keep this value out of browser bundles. Reviews use the public Supabase connection and protected Postgres functions.
3. In Storage, confirm the private `elam-community` bucket exists and its allowed type is WebP. The migration applies a restrictive policy to its objects. Ordinary customers and authenticated administrators use the application’s checked photo route. The server uses its secret credential for byte transfers. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)
4. Confirm the deployed provider’s HTTP-body limit supports a 5 MiB image plus multipart overhead, or upload a smaller photo within your provider’s limit. Keep a CDN exception for `/api/community/photo/*` that honours the origin’s private, no-store headers. Apply the same exclusion to `/admin/*`, `/api/community/manage/*`, `/reviews/write` and review POST responses. The image endpoint checks current publication on every new public request.

## Manage photographs

In **Community → Gallery photos**, choose **Add a gallery photograph**. Use a real kitchen, market or product photo for which the business has publication rights. Enter a public caption and a useful image description, then confirm permission. Obtain consent for identifiable people. The server checks the file’s size and signature, decodes the pixels, corrects orientation, drops source metadata and produces WebP images up to 600 and 1,440 pixels. It stores the renditions privately. The original file stays with the photographer.

Review the draft, tick **Show this photo in the public gallery**, and save. Uncheck and save to withdraw it. New public requests for its image will return 404. People who have already downloaded a photo may retain a copy. To replace a picture, upload the replacement as a new draft, publish it and withdraw its predecessor. The original uploader can resume a partial transfer with the same file. Competing edits require a refresh.

## Invite and moderate reviews

In **Community → Invitations**, enter the actual product the customer tried and create a link. Copy it immediately and share it privately with that person. The application sends no messages. Each invitation expires after 14 days, can be withdrawn and accepts one submission. The URL fragment keeps the bearer code out of routine HTTP logs and referrers. Supabase stores only its digest. Treat the link like a temporary password.

Customers choose their public display name, rate the product, write their own text and explicitly agree to publication. The submission records the consent notice version and date. A successful submission lands in the pending queue. Staff can also record feedback received directly using the customer's exact words and supplied rating, their permitted public name, the consent date and a private evidence reference. Keep order IDs, phone numbers and addresses out of the public fields.

Use **Community → Review moderation** to publish, hide or return entries to pending. Publish genuine critical feedback alongside positive feedback under the same moderation criteria. A private invitation records that ELAM invited the contributor. The website makes no verified-purchase claim. For a withdrawal, hide the entry promptly and handle any erasure request under the owner’s privacy policy. Review authors’ submitted wording is preserved.

## Validate on the live project

Test with an allowlisted staff account, an ordinary Supabase account and a signed-out browser. Upload an actual photo and verify that both a copied draft URL and a direct Storage URL remain private. Publish, view on a phone, unpublish and refresh that exact image URL. Try a stale second editor and a deliberately interrupted upload on a test project.

Issue a private invitation to a tester, submit it once, try a replay, confirm pending feedback is absent from the public page, then publish and hide it. Check the expiry and withdrawal paths and verify no private consent references appear in the public response. Review the business’s permission records, content-retention period and photo rights before launch.

The local tests execute the SQL against PGlite/PostgreSQL, including role and AAL checks, a deliberately broad pre-existing Storage policy, atomic invitation consumption, draft isolation, consent, moderation and stale edits. Image tests decode real synthetic image bytes and inspect the re-encoded WebP. Mobile Chromium and HTTP tests exercise the full photo and review workflows against local service fixtures. The live project's authentication and Storage policies, browser uploads, CDN settings and content approvals need the owner’s verification.
