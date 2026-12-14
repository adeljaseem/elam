# Administrator password recovery

This release supports Supabase's standard PKCE recovery flow as well as the previous custom token-hash email links. The website keeps the existing administrator allowlist checks.

## Supabase configuration

1. In Authentication → URL configuration, set the Site URL to the website's HTTPS origin.
2. Add the exact redirect URL `https://YOUR-DOMAIN/api/session/recovery/callback` to the allowlist. For local development also allow `http://127.0.0.1:3107/api/session/recovery/callback`.
3. The default password-recovery email template using `{{ .ConfirmationURL }}` works with the callback above. Existing custom links to `/admin/recovery?token_hash={{ .TokenHash }}` remain supported.
4. Keep the configured `ELAM_BAG_SECRET` stable and at least 32 characters. It also signs a short-lived, purpose-specific recovery grant; it is never sent to a browser or email template.

Request a reset from `/admin/recovery`, then open the email link in the **same browser** that requested it. PKCE relies on the browser's verifier cookie. The callback accepts only a verified recovery exchange, checks that the user is still an administrator and grants ten minutes to choose a password. A normal sign-in session cannot use the reset endpoint without a recovery grant or verified recovery token.

Test the complete flow: request email → open link → set a new password → sign in. Also check that expired, reused, wrong-browser and non-administrator links are rejected. The code was tested with isolated mocks; real email delivery and your project's allowlist must be verified after configuration.

An old recovery URL containing `?code=…` is forwarded to the new callback. Do not share recovery URLs or paste them into logs.

References: [Supabase SSR authentication](https://supabase.com/docs/guides/auth/server-side/advanced-guide), [email template variables](https://supabase.com/docs/guides/auth/auth-email-templates).
