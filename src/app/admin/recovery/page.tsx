import Link from '@/components/pending-link';
import { redirect } from 'next/navigation';
import { recoveryUser } from '@/lib/recovery-context';
import { staffIdentity } from '@/lib/supabase';
import { ActionForm, Submit } from '@/components/action-form';
import { supabaseConfig } from '@/lib/config';
export default async function Recover({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; notice?: string; code?: string; sb_flow_id?: string }>;
}) {
  const { token_hash, notice, code, sb_flow_id } = await searchParams;
  // Accept old redirect URLs as well as the new direct callback setting.
  if (code) {
    const query = new URLSearchParams({ code });
    if (sb_flow_id) query.set('sb_flow_id', sb_flow_id);
    redirect('/api/session/recovery/callback?' + query.toString());
  }
  const grantedUser = await recoveryUser();
  const staff = grantedUser ? await staffIdentity() : null;
  const canReset = Boolean(token_hash) || Boolean(grantedUser && staff?.user.id === grantedUser);
  return (
    <div className="auth-panel">
      <p className="eyebrow">ELAM staff</p>
      <h1>{canReset ? 'Choose a new password.' : 'Recover access.'}</h1>
      {notice && <p className="feedback">{notice}</p>}
      {!supabaseConfig() && <p className="feedback">Administrator recovery is awaiting account setup.</p>}
      <ActionForm action={'/api/session/' + (canReset ? 'reset' : 'recover')} className="stack">
        {canReset ? (
          <>
            {token_hash && <input type="hidden" name="token_hash" value={token_hash} />}
            <label className="field">
              New password
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
            <label className="field">
              Confirm new password
              <input
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
          </>
        ) : (
          <label className="field">
            Administrator email
            <input name="email" type="email" autoComplete="email" required />
          </label>
        )}
        <Submit disabled={!supabaseConfig()} busyText="Please wait…">
          {canReset ? 'Save new password' : 'Send recovery link'}
        </Submit>
      </ActionForm>
      <Link className="text-link" href="/admin/login">
        Back to sign in
      </Link>
    </div>
  );
}
