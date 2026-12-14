import 'server-only';
import { cookies } from 'next/headers';
import { siteOrigin } from './config';
import { FormError } from './http';
import { createRecoveryToken, readRecoveryToken } from './recovery-token';

const cookieName = 'elam_password_recovery';
const key = () => process.env.ELAM_BAG_SECRET || '';

export async function markRecoveryVerified(user: string) {
  if (key().length < 32) throw new FormError('Password recovery is awaiting server signing configuration.', 503);
  (await cookies()).set(cookieName, createRecoveryToken(user, key()), {
    httpOnly: true, secure: siteOrigin()?.startsWith('https://') ?? true,
    sameSite: 'lax', path: '/', maxAge: 10 * 60,
  });
}

export async function recoveryUser() {
  return readRecoveryToken((await cookies()).get(cookieName)?.value, key());
}

export async function clearRecoveryGrant() {
  (await cookies()).delete(cookieName);
}
