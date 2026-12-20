'use client';
import { requestJson, withDeadline } from '@/lib/client-request';
import { videoAudioMode, videoLimit, videoPosterLimit } from './content';
import { inspectOptimizedVideo } from './video-format';
import { videoHash } from './video-preparation';

export class VideoUploadError extends Error {}

type Preparation = { ok: boolean; message?: string; ready?: boolean; uploadUrl?: string | null };
type Result = { ok: boolean; message?: string; next?: string; external?: boolean };

export async function uploadCommunityVideo(
  action: string, data: FormData, fileField: string, expectedHash: string | undefined,
  updateLabel: (label: string) => void,
) {
  const file = data.get(fileField);
  if (!(file instanceof File) || (file.type !== 'video/mp4' && !(file.type === '' && /\.mp4$/i.test(file.name))) || file.size < 100 || file.size > videoLimit)
    throw new VideoUploadError('The optimized MP4 is invalid or exceeds 30 MiB.');
  let dimensions: ReturnType<typeof inspectOptimizedVideo>;
  try { dimensions = inspectOptimizedVideo(new Uint8Array(await file.arrayBuffer())); }
  catch { throw new VideoUploadError('The optimized video did not pass verification. No upload was sent.'); }
  if (videoAudioMode(data.get('videoAudio')) === 'mute' && dimensions.audio)
    throw new VideoUploadError('The muted video still contains audio. No upload was sent.');
  const hash = await videoHash(file);
  if (expectedHash && expectedHash !== hash) throw new VideoUploadError('Select the same source video to resume this draft, or delete it and upload again.');
  const poster = data.get('poster');
  if (!(poster instanceof File) || poster.type !== 'image/jpeg' || poster.size < 100 || poster.size > videoPosterLimit)
    throw new VideoUploadError('The video cover is missing. Choose the source video again.');
  data.delete(fileField);
  data.delete('poster');
  data.set('width', String(dimensions.width));
  data.set('height', String(dimensions.height));
  data.set('hash', hash);
  data.set('bytes', String(file.size));
  const { response, data: plan } = await requestJson<Preparation>(action, {
    method: 'POST', body: data, headers: { accept: 'application/json' },
  });
  if (!response.ok || !plan.ok) throw new VideoUploadError(plan.message || 'Video upload could not be prepared.');
  if (!plan.ready && plan.uploadUrl) {
    updateLabel('Uploading video…');
    // The server-authorized URL is scoped to one non-overwritable object.
    // Send bytes straight to Supabase, never through Netlify.
    const upload = new FormData();
    upload.append('cacheControl', '0');
    upload.append('', new File([file], 'video.mp4', {type: 'video/mp4'}));
    const controller = new AbortController();
    const transferred = await withDeadline(fetch(plan.uploadUrl, {
      method: 'PUT', body: upload, headers: { 'x-upsert': 'false' },
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal,
    }), 180_000, () => controller.abort()).catch(() => null);
    // A lost upload response or duplicate object may still have completed.
    // The finalize endpoint checks the exact stored bytes before making it ready.
    if (!transferred?.ok) updateLabel('Checking transfer…');
  } else if (!plan.ready && plan.uploadUrl !== null) {
    throw new VideoUploadError('The upload address could not be confirmed. Refresh and try again.');
  }
  updateLabel('Verifying video and saving cover…');
  data.set('poster', poster);
  return requestJson<Result>(action.replace(/video-prepare$/, 'video-complete'), {
    method: 'POST', body: data, headers: { accept: 'application/json' },
  }, 45_000);
}
