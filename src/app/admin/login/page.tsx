import Link from '@/components/pending-link';
import { redirect } from 'next/navigation';
import { staffIdentity } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/config';
import { ActionForm, Submit } from '@/components/action-form';
export default async function Login({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const who = await staffIdentity();
  if (who) redirect(who.ready ? '/admin' : '/admin/security');
  const { notice } = await searchParams,
    configured = !!supabaseConfig();
  return (
    <div className="auth-panel">
      <p className="eyebrow">
        <span className="hairline" />
        ELAM staff
      </p>
      <h1>
        Welcome <em>back.</em>
      </h1>
      <p>Sign in to manage your pantry.</p>
      {notice && (
        <p role="status" className="feedback">
          {notice}
        </p>
      )}
      {!configured && <p className="feedback">Administrator sign-in is awaiting account setup.</p>}
      <ActionForm action="/api/session/login" className="stack">
        <label className="field">
          Email address
          <input type="email" name="email" autoComplete="username" required />
        </label>
        <label className="field">
          Password
          <input type="password" name="password" autoComplete="current-password" required maxLength={512} />
        </label>
        <Submit disabled={!configured} busyText="Signing in…">
          Sign in
        </Submit>
      </ActionForm>
      <Link className="text-link" href="/admin/recovery">
        Forgot your password?
      </Link>
    </div>
  );
}
