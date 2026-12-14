import { createHmac, timingSafeEqual } from 'node:crypto';

const lifetime = 10 * 60;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const signature = (body: string, key: string) =>
  createHmac('sha256', key).update('elam-password-recovery-v1.' + body).digest('base64url');

export function createRecoveryToken(user: string, key: string, now = Date.now()): string {
  if (key.length < 32 || !uuid.test(user)) throw new Error('Recovery configuration unavailable');
  const body = Buffer.from(JSON.stringify({ user, expires: Math.floor(now / 1000) + lifetime })).toString('base64url');
  return body + '.' + signature(body, key);
}

/** Returns the verified recovery user, never a caller-supplied reset identity. */
export function readRecoveryToken(value: string | undefined, key: string, now = Date.now()): string | null {
  if (!value || value.length > 600 || key.length < 32) return null;
  const parts = value.split('.');
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return null;
  const expected = signature(parts[0], key);
  if (!timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expected))) return null;
  try {
    const data: unknown = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!data || typeof data !== 'object') return null;
    const { user, expires } = data as { user?: unknown; expires?: unknown };
    const seconds = Math.floor(now / 1000);
    return typeof user === 'string' && uuid.test(user) && typeof expires === 'number'
      && Number.isSafeInteger(expires) && expires > seconds && expires <= seconds + lifetime
      ? user : null;
  } catch { return null; }
}
