import { staffIdentity, sessionClient } from '@/lib/supabase';
import { failure, field, limitedForm, reply, requireOrigin, FormError } from '@/lib/http';
import { siteOrigin } from '@/lib/config';
import { clearRecoveryGrant, recoveryUser } from '@/lib/recovery-context';
export async function POST(req: Request, { params }: { params: Promise<{ intent: string }> }) {
  const { intent } = await params;
  const fallback = intent === 'recover' || intent === 'reset' ? '/admin/recovery' : '/admin/login';
  try {
    requireOrigin(req);
    const db = await sessionClient();
    if (!db) throw new FormError('Administrator sign-in is awaiting account setup.', 503);
    const f = await limitedForm(req, 10000);
    // Passwords are opaque. Whitespace is meaningful.
    const password = f.get('password');
    const email = field(f, 'email', 254);
    if (intent === 'logout') {
      await clearRecoveryGrant();
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (error) throw new FormError('Sign-out could not be completed. Try again.', 503);
      return reply(req, { next: '/admin/login', message: 'Signed out.' });
    }
    if (intent === 'login') {
      await clearRecoveryGrant();
      if (!email || typeof password !== 'string' || !password || password.length > 512)
        throw new FormError('Enter your email and password.');
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) {
        throw new FormError(
          error.status === 429
            ? 'Too many attempts. Please wait before trying again.'
            : 'The email or password was not accepted.',
          error.status === 429 ? 429 : 401,
        );
      }
      const who = await staffIdentity();
      if (!who) {
        await db.auth.signOut({ scope: 'local' });
        throw new FormError('This account does not have administrator access.', 403);
      }
      return reply(req, { next: who.ready ? '/admin' : '/admin/security' });
    }
    if (intent === 'recover') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FormError('Enter a valid email address.');
      const origin = siteOrigin();
      if (!origin) throw new FormError('The recovery address is not configured.', 503);
      await clearRecoveryGrant();
      const { error } = await db.auth.resetPasswordForEmail(email, {
        redirectTo: origin + '/api/session/recovery/callback',
      });
      if (error && error.status !== 400 && error.status !== 422)
        throw new FormError('Recovery mail is temporarily unavailable. Try again later.', 503);
      return reply(
        req,
        { message: 'If the account is eligible, a recovery link will arrive by email.' },
        200,
        fallback,
      );
    }
    if (intent === 'reset') {
      const token = field(f, 'token_hash', 256);
      if (token && !/^[A-Za-z0-9_-]{16,256}$/.test(token)) throw new FormError('Request a fresh recovery link.');
      if (
        typeof password !== 'string' ||
        password.length < 12 ||
        password.length > 128 ||
        password !== f.get('confirm')
      )
        throw new FormError('Use matching passwords of 12 to 128 characters.');
      const verifiedUser = token ? null : await recoveryUser();
      if (token) {
        const verified = await db.auth.verifyOtp({ type: 'recovery', token_hash: token });
        if (verified.error) throw new FormError('This link has expired or was used. Request a fresh one.', 401);
      } else if (!verifiedUser) throw new FormError('Request a fresh recovery link before changing the password.', 401);
      const who = await staffIdentity();
      if (!who || (!token && who.user.id !== verifiedUser)) {
        await db.auth.signOut({ scope: 'local' });
        throw new FormError('This account does not have administrator access.', 403);
      }
      const result = await db.auth.updateUser({ password });
      if (result.error) {
        await db.auth.signOut({ scope: 'local' });
        throw new FormError('The password was not accepted. Request a fresh recovery link.');
      }
      await clearRecoveryGrant();
      await db.auth.signOut({ scope: 'global' });
      return reply(req, {
        next: '/admin/login',
        message: 'Password updated. Sign in with your new password.',
      });
    }
    throw new FormError('Unknown session action.', 404);
  } catch (e) {
    return failure(req, e, fallback);
  }
}
