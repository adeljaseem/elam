'use client';

import { useEffect, useRef, useState } from 'react';
import { requestJson, withDeadline } from '@/lib/client-request';
import { videoLimit, type Photo } from '@/lib/community/content';

const fallbackPoster = '/brand/elam-wordmark-400.webp';

export function CommunityVideo({media, preview = false}: {media: Photo; preview?: boolean}) {
  const video = useRef<HTMLVideoElement>(null);
  const url = '/api/community/video/' + media.id + (preview ? '?preview=1' : '');
  const posterUrl = url + (preview ? '&' : '?') + 'poster=1';
  // Old video records used placeholder 1x1 dimensions. Probe for a stored
  // cover only as they approach the viewport; ordinary viewers never load
  // the heavy optimizer. New uploads already have a saved cover.
  const legacy = media.width === 1 && media.height === 1;
  const [cover, setCover] = useState<'checking' | 'saved' | 'missing'>(legacy ? 'checking' : 'saved');
  const [ratio, setRatio] = useState(legacy ? 4 / 3 : media.width / media.height);
  const [hasFrame, setHasFrame] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const saving = useRef(false);
  useEffect(() => {
    if (!legacy) return;
    let active = true, image: HTMLImageElement | undefined;
    const element = video.current;
    if (!element) return;
    const check = () => {
      image = new Image();
      image.onload = () => {
        if (!active || !image) return;
        setRatio(image.naturalWidth / image.naturalHeight);
        setCover('saved');
      };
      image.onerror = () => { if (active) setCover('missing'); };
      image.src = posterUrl + '&v=' + revision;
    };
    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) { observer?.disconnect(); check(); }
        }, {rootMargin: '200px'}) : null;
    if (observer) observer.observe(element); else check();
    return () => { active = false; observer?.disconnect(); if (image) {image.onload = null; image.onerror = null;} };
  }, [legacy, posterUrl, revision]);

  async function saveExistingCover() {
    if (saving.current || !preview) return;
    saving.current = true;
    setBusy(true);
    setNotice('Reading the existing video…');
    const controller = new AbortController();
    try {
      // Reuse the authenticated playback route. Only the administrator
      // downloads the already optimized video and extracts its first frame.
      const source = await withDeadline((async () => {
        const result = await fetch(url, {signal: controller.signal, credentials: 'same-origin', referrerPolicy: 'no-referrer'});
        if (!result.ok || Number(result.headers.get('content-length') || 0) > videoLimit)
          throw Error('The video is not available.');
        const blob = await result.blob();
        if (blob.size > videoLimit) throw Error('The video exceeds 30 MiB.');
        return blob;
      })(), 90_000, () => controller.abort());
      setNotice('Creating cover from the first frame…');
      const {prepareExistingVideoPoster} = await import('@/lib/community/video-preparation');
      const poster = await prepareExistingVideoPoster(source);
      const data = new FormData();
      data.set('operation', media.id);
      data.set('poster', poster);
      const {response, data: result} = await requestJson<{ok: boolean; message?: string}>(
        '/api/community/manage/video-poster', {method: 'POST', body: data, headers: {accept: 'application/json'}}, 45_000);
      if (!response.ok || !result.ok) throw Error(result.message || 'The cover could not be saved.');
      setCover('checking');
      setRevision(value => value + 1);
      setNotice('Video cover saved.');
    } catch {
      setNotice('The cover could not be saved. Retry the same video; it has not been changed.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const poster = cover === 'saved' ? posterUrl + (revision ? '&v=' + revision : '')
    : hasFrame || playing ? undefined : fallbackPoster;
  return (
    <div className="community-video-wrap">
      <video ref={video} className="community-video" controls playsInline
        preload={cover === 'missing' ? 'metadata' : 'none'}
        poster={poster} src={url}
        style={{aspectRatio: Math.min(2.4, Math.max(0.55, ratio)),
          ...(cover !== 'saved' && !hasFrame && !playing ? {backgroundColor: 'var(--paper2, #f7f5e9)', backgroundImage: 'var(--paper-texture)'} : {})}}
        aria-label={media.alt}
        onLoadedMetadata={event => {
          const el = event.currentTarget;
          if (legacy && el.videoWidth && el.videoHeight) setRatio(el.videoWidth / el.videoHeight);
          // For pre-patch videos only, request a frame close to the start.
          // Some mobile browsers defer this until play; keep the brand cover
          // in that case rather than force autoplay or download the full video.
          if (cover === 'missing' && el.paused && !hasFrame && Number.isFinite(el.duration) && el.duration > 0)
            el.currentTime = Math.min(.1, el.duration / 2);
        }}
        onLoadedData={() => setHasFrame(true)}
        onSeeked={event => { if (event.currentTarget.readyState >= 2) setHasFrame(true); }}
        onPlay={() => setPlaying(true)}
        onError={() => {setHasFrame(false); setPlaying(false);}}
      >
        Your browser does not support video playback.
      </video>
      {preview && cover === 'missing' && (
        <button type="button" className="button secondary community-cover-button" disabled={busy} onClick={saveExistingCover}>
          {busy ? 'Creating video cover…' : 'Generate video cover'}
        </button>
      )}
      {preview && notice && <p className="help" role="status">{notice}</p>}
    </div>
  );
}
