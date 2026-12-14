'use client';
import Link from '@/components/pending-link';
import { useEffect, useState, type FormEvent } from 'react';
import { reviewConsent, tokenPattern } from '@/lib/community/content';
import { Spinner } from '@/components/loading-ui';
import { requestJson, useActionProgress } from '@/lib/client-request';

export function ReviewForm() {
  const [invitation, setInvitation] = useState('');
  const [done, setDone] = useState(false),
    [notice, setNotice] = useState('');
  const progress = useActionProgress();
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!progress.begin('Sending your review…')) return;
    setNotice('');
    try {
      const { response: res, data: result } = await requestJson<{ ok?: boolean; message?: string }>('/api/community/review', {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new FormData(event.currentTarget),
      });
      if (!result || typeof result.ok !== 'boolean' || (result.message !== undefined && typeof result.message !== 'string')) {
        throw Error('Unconfirmed response');
      }
      if (!res.ok || !result.ok) {
        setNotice(result.message || 'Please try again.');
        return;
      }
      setDone(true);
      setInvitation('');
    } catch {
      setNotice('We could not confirm receipt. Reopen your invitation or contact the family.');
    } finally {
      progress.finish();
    }
  }
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (!fragment) return;
    if (tokenPattern.test(fragment)) setInvitation(fragment);
    // Keep the bearer token out of referrers and subsequent URL copies.
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, []);
  if (done)
    return (
      <div className="community-empty" role="status">
        <h2>Thank you for your note.</h2>
        <p>Your review was received. The family will read it before publication.</p>
        <Link href="/reviews" className="button outline">
          Customer reviews
        </Link>
      </div>
    );
  return (
    <form method="post" action="/api/community/review" onSubmit={send} className="stack" aria-busy={progress.busy}>
      {invitation ? (
        <input type="hidden" name="invitation" value={invitation} />
      ) : (
        <label className="field">
          Invitation code
          <input
            name="invitation"
            required
            minLength={43}
            maxLength={43}
            autoComplete="off"
            spellCheck={false}
            disabled={progress.busy}
          />
        </label>
      )}
      <label className="field">
        Display name
        <input name="name" required maxLength={80} autoComplete="off" disabled={progress.busy} />
      </label>
      <label className="field">
        Your rating
        <select name="stars" required defaultValue="" disabled={progress.busy}>
          <option value="" disabled>
            Choose a rating
          </option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} out of 5
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Your review
        <textarea name="body" rows={5} required minLength={10} maxLength={1200} disabled={progress.busy} />
      </label>
      <label className="community-check">
        <input type="checkbox" name="consent" required disabled={progress.busy} />
        <span>{reviewConsent}</span>
      </label>
      <button className="button" type="submit" disabled={progress.busy} aria-busy={progress.busy}>
        {progress.busy && <Spinner />}<span>{progress.busy ? progress.label : 'Send for review'}</span>
      </button>
      <div aria-live="polite" aria-atomic="true">
        {progress.busy && <p className="form-progress" role="status"><Spinner /><span>{progress.label}</span></p>}
        {notice && (
          <p className="feedback problem" role="alert">
            {notice}
          </p>
        )}
      </div>
    </form>
  );
}
