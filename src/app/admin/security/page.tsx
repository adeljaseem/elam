import { redirect } from 'next/navigation';
import { staffIdentity } from '@/lib/supabase';
export default async function Security() {
  const session = await staffIdentity();
  if (!session) redirect('/admin/login');
  if (session.ready) redirect('/admin');
  return (
    <div className="auth-panel">
      <p className="eyebrow">ELAM staff</p>
      <h1>Administrator setup needed.</h1>
      <p>Your account is signed in, but the database has not enabled password-only staff access. The project owner should run <code>supabase/migrations/004_password_admin.sql</code> in the Supabase SQL Editor, then reload this page.</p>
    </div>
  );
}
