import { NextResponse } from 'next/server';
import { siteOrigin } from '@/lib/config';
import { sessionClient, staffIdentity } from '@/lib/supabase';
import { clearRecoveryGrant, markRecoveryVerified } from '@/lib/recovery-context';

export async function GET(request: Request) {
  const origin = siteOrigin();
  if (!origin) return new Response('Password recovery is awaiting website address configuration.', { status: 503 });
  const query = new URL(request.url).searchParams;
  const code = query.get('code') || '';
  const flowId = query.get('sb_flow_id') || '';
  const db = await sessionClient();
  const target = new URL('/admin/recovery', origin);
  try {
    await clearRecoveryGrant();
    if (!db || !/^[A-Za-z0-9._~-]{16,2048}$/.test(code)
      || (flowId && !/^[A-Za-z0-9_-]{16,128}$/.test(flowId))) throw new Error('Invalid recovery');
    const { data, error } = await db.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
    // An ordinary OAuth/magic-link session must never grant password recovery.
    const isRecovery = 'redirectType' in data && data.redirectType === 'recovery';
    if (error || !data.user || !isRecovery) throw new Error('Invalid recovery');
    const staff = await staffIdentity();
    if (!staff || staff.user.id !== data.user.id) throw new Error('Invalid recovery');
    await markRecoveryVerified(data.user.id);
    target.searchParams.set('verified', '1');
  } catch {
    await db?.auth.signOut({ scope: 'local' }).catch(() => null);
    target.searchParams.set('notice', 'This recovery link expired, was already used, or was opened in another browser. Request a fresh link and open it in the same browser.');
  }
  const response = NextResponse.redirect(target, 303);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
