'use client';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Spinner } from '@/components/loading-ui';
import { ClientRequestError, requestJson, useActionProgress, withDeadline } from '@/lib/client-request';
import { uploadCommunityVideo, VideoUploadError } from '@/lib/community/video-upload';
import { videoAudioMode, type VideoAudioMode } from '@/lib/community/content';
import { prepareVideoUpload, VideoPreparationError } from '@/lib/community/video-preparation';
import { PhotoPreparationError, preparePhotoUpload } from '@/lib/photo-upload';
type Result = { ok: boolean; message?: string; next?: string; external?: boolean };
const Busy = createContext({ busy: false, label: '' });
export function Submit({
  children,
  busyText = 'Saving…',
  className = 'button',
  disabled = false,
}: {
  children: ReactNode;
  busyText?: string;
  className?: string;
  disabled?: boolean;
}) {
  const { busy, label } = useContext(Busy);
  return (
    <button type="submit" className={className} disabled={disabled || busy} aria-busy={busy}>
      {busy && <Spinner />}
      <span>{busy ? (label === 'Working…' ? busyText : label) : children}</span>
    </button>
  );
}
export function ActionForm({
  action,
  children,
  className = '',
  multipart = false,
  photoField,
  photoHash,
  videoField,
  videoHash,
}: {
  action: string;
  children: ReactNode;
  className?: string;
  multipart?: boolean;
  photoField?: string;
  photoHash?: string;
  videoField?: string;
  videoHash?: string;
}) {
  const [notice, setNotice] = useState<Result | null>(null);
  const progress = useActionProgress();
  // Preserve exact prepared bytes on same-form retries. Gallery operations hash
  // the uploaded bytes, so re-encoding on a retry could break recovery.
  const prepared = useRef<{source: File; file: File; hash?: string; poster?: File; audioMode?: VideoAudioMode} | null>(null);
  const router = useRouter();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!progress.begin(videoField ? 'Preparing video…' : photoField ? 'Compressing photo…' : 'Working…')) return;
    setNotice(null);
    try {
      const form = e.currentTarget;
      const data = new FormData(form);
      if (photoField) {
        const input = form.elements.namedItem(photoField);
        const original = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
        if (!original) throw new PhotoPreparationError('Choose a photograph before uploading.');
        if (prepared.current?.source !== original || prepared.current.hash !== photoHash) {
          const file = await withDeadline(preparePhotoUpload(original, photoHash), 60_000).catch((error: unknown) => {
            if (error instanceof PhotoPreparationError) throw error;
            throw new PhotoPreparationError('The photo could not be prepared in time. Try a smaller file or another browser. No upload was sent.');
          });
          prepared.current = {source: original, file, hash: photoHash};
        }
        data.set(photoField, prepared.current.file);
        progress.updateLabel('Uploading photo…');
      }
      if (videoField) {
        const input = form.elements.namedItem(videoField);
        const original = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
        if (!original) throw new VideoPreparationError('Choose a video before uploading.');
        const audioMode = videoAudioMode(data.get('videoAudio'));
        if (prepared.current?.source !== original || prepared.current.hash !== videoHash || prepared.current.audioMode !== audioMode) {
          const {file, poster} = await prepareVideoUpload(original, videoHash, progress.updateLabel, audioMode);
          prepared.current = {source: original, file, poster, hash: videoHash, audioMode};
        }
        data.set(videoField, prepared.current.file);
        if (prepared.current.poster) data.set('poster', prepared.current.poster);
      }
      const { response, data: result } = videoField
        ? await uploadCommunityVideo(action, data, videoField, videoHash, progress.updateLabel)
        : await requestJson<Result>(action, {
          method: 'POST',
          body: data,
          headers: { accept: 'application/json' },
          credentials: 'same-origin',
        }, multipart ? 90_000 : 30_000);
      if (!result || typeof result.ok !== 'boolean' ||
          (result.message !== undefined && typeof result.message !== 'string') ||
          (result.next !== undefined && typeof result.next !== 'string')) {
        throw new ClientRequestError('invalid-response');
      }
      if (!response.ok || !result.ok) {
        setNotice({ ...result, ok: false, message: result.message || 'The change could not be saved. Check the form and try again.' });
        return;
      }
      if (result.external && result.next) {
        progress.external(() => window.location.assign(result.next!));
        return;
      }
      setNotice(result);
      progress.transition(() => {
        if (result.next) router.push(result.next);
        router.refresh();
      }, result.next ? 'Opening the updated page…' : 'Updating the page…');
    } catch (error) {
      setNotice({
        ok: false,
        message: error instanceof PhotoPreparationError || error instanceof VideoUploadError || error instanceof VideoPreparationError ? error.message : error instanceof ClientRequestError && error.kind === 'timeout'
          ? 'This is taking longer than expected. The change may have reached the shop. Refresh to check it before trying again.'
          : 'The connection was interrupted. Refresh to check the change before trying again.',
      });
    } finally {
      progress.finish();
    }
  }
  return (
    <form
      method="post"
      action={action}
      encType={multipart ? 'multipart/form-data' : undefined}
      className={className}
      onSubmit={submit}
      aria-busy={progress.busy}
    >
      <Busy.Provider value={{ busy: progress.busy, label: progress.label }}>
        {/* Freeze the same values that FormData captured until the request and
            route refresh settle. Otherwise a second edit can appear saved even
            though the in-flight request contains the previous value. */}
        <fieldset className="action-form-fields" disabled={progress.busy} style={{ display: 'contents' }}>{children}</fieldset>
      </Busy.Provider>
      <div aria-live="polite" aria-atomic="true">
        {progress.busy && <p className="form-progress" role="status"><Spinner /><span>{progress.label === 'Working…' ? 'Your request is in progress…' : progress.label}</span></p>}
        {notice?.message && (
          <p
            className={'feedback ' + (notice.ok ? 'success' : 'problem')}
            role={notice.ok ? 'status' : 'alert'}
          >
            {notice.message}
          </p>
        )}
      </div>
    </form>
  );
}
