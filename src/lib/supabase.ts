import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { supabaseConfig } from './config';
import { serverFetch } from './server-fetch';

export const sessionOptions = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  secure: process.env.SITE_URL?.startsWith('https://') ?? process.env.NODE_ENV === 'production',
};

export async function sessionClient() {
  const config = supabaseConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: sessionOptions,
    global: { fetch: serverFetch },
    cookies: {
      getAll: () => jar.getAll(),
      setAll(changes) {
        try {
          for (const { name, value, options } of changes)
            jar.set(name, value, { ...options, ...sessionOptions });
        } catch {
          /* Server Components are read-only. The admin proxy persists refreshes. */
        }
      },
    },
  });
}

export function publicDb() {
  const config = supabaseConfig();
  if (!config) return null;
  return createClient(config.url, config.key, { global: { fetch: serverFetch }, auth: { persistSession: false, autoRefreshToken: false } });
}

export function eventDb() {
  const config = supabaseConfig();
  if (!config || !process.env.SUPABASE_SECRET_KEY) throw Error('Webhook storage unavailable');
  return createClient(config.url, process.env.SUPABASE_SECRET_KEY, {
    global: { fetch: serverFetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function staffIdentity() {
  const db = await sessionClient();
  if (!db) return null;
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error || !user) return null;
  const result = await db.from('elam_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (result.error || !result.data) return null;
  const { data: ready, error: accessError } = await db.rpc('elam_session_ready');
  if (accessError) return null;
  return { db, user, ready: ready === true };
}

export async function adminSession() {
  const identity = await staffIdentity();
  return identity?.ready ? identity : null;
}
