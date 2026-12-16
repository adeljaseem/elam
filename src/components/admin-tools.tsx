import { randomUUID } from 'node:crypto';
import Link from '@/components/pending-link';
import { redirect } from 'next/navigation';
import { adminSession } from '@/lib/supabase';
import { ActionForm, Submit } from './action-form';
export async function needAdmin() {
  const session = await adminSession();
  if (!session) redirect('/admin/login');
  return session;
}
export function ChangeId() {
  return <input type="hidden" name="operation" value={randomUUID()} />;
}
export function AdminTop({
  title,
  tab = 'products',
  email,
}: {
  title: string;
  tab?: string;
  email?: string;
}) {
  return (
    <>
      <div className="admin-head">
        <div>
          <p className="eyebrow">Pantry management</p>
          <h1>{title}</h1>
          {email && <p className="meta">{email}</p>}
        </div>
        <ActionForm action="/api/session/logout">
          <Submit className="button outline" busyText="Signing out…">
            Sign out
          </Submit>
        </ActionForm>
      </div>
      <nav className="admin-nav" aria-label="Management">
        {[
          ['orders', 'Orders'],
          ['notifications', 'Order notifications'],
          ['products', 'Products'],
          ['community', 'Gallery & reviews'],
          ['business', 'Shop information'],
          ['activity', 'Activity'],
        ].map(([key, label]) => (
          <Link
            key={key}
            href={
              key === 'products'
                ? '/admin'
                : ['orders', 'community', 'notifications'].includes(key)
                  ? '/admin/' + key
                  : '/admin?tab=' + key
            }
            aria-current={key === tab ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
        <Link href="/admin/delivery" aria-current={tab === 'delivery' ? 'page' : undefined}>
          Delivery rules
        </Link>
      </nav>
    </>
  );
}
export function Field({
  name,
  label,
  value,
  type = 'text',
  required = false,
  area = false,
  wide = false,
  max,
  step,
  min,
  placeholder,
}: {
  name: string;
  label: string;
  value?: string | number;
  type?: string;
  required?: boolean;
  area?: boolean;
  wide?: boolean;
  max?: number;
  step?: string;
  min?: number;
  placeholder?: string;
}) {
  return (
    <label className={'field' + (wide ? ' wide' : '')}>
      {label}
      {area ? (
        <textarea
          name={name}
          rows={3}
          required={required}
          maxLength={max || 4000}
          defaultValue={value}
          placeholder={placeholder}
        />
      ) : (
        <input
          type={type}
          name={name}
          defaultValue={value}
          required={required}
          maxLength={type === 'number' ? undefined : max}
          max={type === 'number' ? max : undefined}
          step={step}
          min={min}
          placeholder={placeholder}
        />
      )}
    </label>
  );
}
