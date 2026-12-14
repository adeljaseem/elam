'use client';
import { useState } from 'react';
import { ActionForm, Submit } from './action-form';

export function Mfa({ verified }: { verified: { id: string; name: string }[] }) {
  const [factor, setFactor] = useState(verified[0]?.id || ''),
    [secret, setSecret] = useState(''),
    [qr, setQr] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  async function enroll() {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/session/enroll', {
          method: 'POST',
          headers: { accept: 'application/json' },
          body: new URLSearchParams(),
          credentials: 'same-origin',
        }),
        r = await res.json();
      if (!res.ok) throw Error(r.message || 'Unable to start setup.');
      setFactor(r.factor);
      setSecret(r.secret);
      setQr(r.qr);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Unable to start setup.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      {!factor && (
        <>
          <p>Connect an authenticator app on your phone to protect changes to the pantry.</p>
          <button className="button" disabled={busy} onClick={enroll}>
            {busy ? 'Preparing…' : 'Set up authenticator'}
          </button>
        </>
      )}
      {message && (
        <p role="alert" className="feedback problem">
          {message}
        </p>
      )}
      {secret && (
        <div className="stack">
          <p>Scan this code in your authenticator, or enter the setup key manually.</p>
          {qr.startsWith('data:image/svg+xml;') && (
            <img width="160" height="160" src={qr} alt="Authenticator setup QR code" />
          )}
          <code className="break">{secret}</code>
        </div>
      )}
      {factor && (
        <ActionForm action="/api/session/verify" className="stack">
          {verified.length > 1 ? (
            <label className="field">
              Authenticator
              <select name="factor" defaultValue={factor}>
                {verified.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="factor" value={factor} />
          )}
          <label className="field">
            Six-digit authenticator code
            <input
              type="text"
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              maxLength={6}
            />
          </label>
          <Submit busyText="Verifying…">Verify and continue</Submit>
        </ActionForm>
      )}
      <ActionForm action="/api/session/logout">
        <Submit className="text-button" busyText="Signing out…">
          Sign out
        </Submit>
      </ActionForm>
    </div>
  );
}
