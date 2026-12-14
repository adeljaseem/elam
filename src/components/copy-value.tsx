'use client';
import { useRef, useState } from 'react';
import { Spinner } from '@/components/loading-ui';
import { useActionProgress, withDeadline } from '@/lib/client-request';

export function CopyValue({
  value,
  label,
  buttonLabel,
}: {
  value: string;
  label: string;
  buttonLabel: string;
}) {
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const progress = useActionProgress();
  return (
    <div className="copy-field">
      <label className="field">
        {label}
        <input ref={input} value={value} readOnly onFocus={(e) => e.currentTarget.select()} />
      </label>
      <button
        className="button outline"
        type="button"
        disabled={progress.busy}
        aria-busy={progress.busy}
        onClick={async () => {
          if (!progress.begin('Copying…')) return;
          setNotice('');
          try {
            await withDeadline(navigator.clipboard.writeText(value), 10_000);
            setNotice('Copied.');
          } catch {
            input.current?.focus();
            input.current?.select();
            setNotice('The text is selected. Use your device’s copy command.');
          } finally {
            progress.finish();
          }
        }}
      >
        {progress.busy && <Spinner />}<span>{progress.busy ? progress.label : buttonLabel}</span>
      </button>
      <p role="status" className="meta">
        {notice}
      </p>
    </div>
  );
}
