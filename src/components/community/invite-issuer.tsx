'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Spinner } from '@/components/loading-ui';
import { CopyValue } from '@/components/copy-value';
import { requestJson, useActionProgress } from '@/lib/client-request';

export function InviteIssuer() {
  const router = useRouter();
  const progress = useActionProgress();
  const [link, setLink] = useState(''),
    [notice, setNotice] = useState('');
  async function issue(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!progress.begin('Creating your invitation…')) return;
    setNotice('');
    setLink('');
    try {
      const { response, data: result } = await requestJson<{ ok?: boolean; link?: string; message?: string }>('/api/community/manage/invite', {
        method: 'POST',
        body: new FormData(e.currentTarget),
        headers: { accept: 'application/json' },
      });
      if (!result || typeof result.ok !== 'boolean' ||
          (result.message !== undefined && typeof result.message !== 'string') ||
          (result.link !== undefined && typeof result.link !== 'string')) throw Error('Unconfirmed response');
      if (!response.ok || !result.ok || !result.link) {
        setNotice(result.message || 'Please try again.');
        return;
      }
      setLink(result.link);
      progress.transition(() => router.refresh(), 'Updating the invitation list…');
    } catch {
      setNotice('The connection was interrupted. Check active invitations before creating another.');
    } finally {
      progress.finish();
    }
  }
  return (
    <>
      <form method="post" action="/api/community/manage/invite" onSubmit={issue} className="stack" aria-busy={progress.busy}>
        <label className="field">
          Product the customer tried
          <input name="product" required maxLength={140} disabled={progress.busy} />
        </label>
        <button className="button" type="submit" disabled={progress.busy} aria-busy={progress.busy}>
          {progress.busy && <Spinner />}<span>{progress.busy ? progress.label : 'Create private invitation'}</span>
        </button>
        {progress.busy && <p className="form-progress" role="status"><Spinner /><span>{progress.label}</span></p>}
      </form>
      {link && <CopyValue value={link} label="Private link · copy now" buttonLabel="Copy invitation" />}
      <p aria-live="polite">{notice}</p>
    </>
  );
}
