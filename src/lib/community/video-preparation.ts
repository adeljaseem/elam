'use client';
import { withDeadline } from '@/lib/client-request';
import { videoLimit, videoPosterLimit, type VideoAudioMode } from './content';
import { inspectOptimizedVideo, videoDurationLimit, videoEdgeLimit, videoSourceLimit } from './video-format';

export class VideoPreparationError extends Error {}
export async function videoHash(file: Blob) {
  if (!crypto.subtle) throw new VideoPreparationError('Open ELAM over HTTPS or localhost to upload videos.');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
    b => b.toString(16).padStart(2, '0')).join('');
}

type VideoEngine = import('@ffmpeg/ffmpeg').FFmpeg;
export type PreparedVideo = { file: File; poster: File };

async function loadVideoEngine() {
  const base = new URL('/video-tools/v1/', window.location.origin);
  const { FFmpeg } = await withDeadline(import(/* webpackIgnore: true */ new URL('index.js', base).href) as Promise<typeof import('@ffmpeg/ffmpeg')>, 120_000);
  const engine = new FFmpeg();
  try {
    await withDeadline(engine.load({
      coreURL: new URL('ffmpeg-core.js', base).href,
      wasmURL: new URL('ffmpeg-core.wasm', base).href,
      classWorkerURL: new URL('worker.js', base).href,
    }), 120_000);
    return engine;
  } catch (error) {
    engine.terminate();
    throw error;
  }
}

// Decode the beginning of the exact MP4 that will be served. JPEG is only
// transport; the server verifies/re-encodes the cover as small clean WebP.
async function extractPoster(engine: VideoEngine, input: string): Promise<File> {
  const result = await withDeadline(engine.exec([
    '-i', input, '-map', '0:V:0', '-frames:v', '1', '-an',
    '-map_metadata', '-1', '-map_chapters', '-1',
    '-vf', "scale=w='min(720,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease,setsar=1",
    '-c:v', 'mjpeg', '-q:v', '4', '-threads', '1', '-f', 'image2', 'poster.jpg',
  ], 30_000), 40_000);
  if (result !== 0) throw new VideoPreparationError('The opening frame could not be extracted.');
  const bytes = await withDeadline(engine.readFile('poster.jpg'), 10_000);
  if (typeof bytes === 'string' || bytes.length < 100 || bytes.length > videoPosterLimit)
    throw new VideoPreparationError('The video cover could not be prepared. Try a shorter clip.');
  return new File([new Uint8Array(bytes)], 'poster.jpg', {type: 'image/jpeg'});
}

// Used for already-uploaded videos and exact-file resumptions.
export async function prepareExistingVideoPoster(file: Blob): Promise<File> {
  if (file.size < 100 || file.size > videoLimit)
    throw new VideoPreparationError('The stored video is missing or exceeds 30 MiB.');
  let engine: VideoEngine | undefined;
  try {
    engine = await loadVideoEngine();
    await withDeadline(engine.writeFile('existing.mp4', new Uint8Array(await file.arrayBuffer())), 30_000);
    return await extractPoster(engine, 'existing.mp4');
  } catch (error) {
    if (error instanceof VideoPreparationError) throw error;
    throw new VideoPreparationError('The video cover could not be generated. Try again in a recent desktop browser.');
  } finally {
    engine?.terminate();
  }
}

type Probe = {
  format?: { duration?: string };
  streams?: { codec_type?: string; width?: number; height?: number; channels?: number; color_transfer?: string; disposition?: { attached_pic?: number } }[];
};

export async function prepareVideoUpload(original: File, expectedHash: string | undefined, updateLabel: (label: string) => void, audioMode: VideoAudioMode = 'keep'): Promise<PreparedVideo> {
  if (!/\.(mp4|mov|webm)$/i.test(original.name) ||
    !['video/mp4', 'video/quicktime', 'video/webm', 'application/octet-stream', ''].includes(original.type) ||
    original.size < 100 || original.size > videoSourceLimit)
    throw new VideoPreparationError('Choose an MP4, MOV or WebM video up to 150 MiB.');
  if (!crypto.subtle || typeof Worker === 'undefined' || typeof WebAssembly === 'undefined')
    throw new VideoPreparationError('Video preparation requires HTTPS or localhost and a modern browser.');
  const muted = audioMode === 'mute';
  // An exact, already optimized file can resume a previous draft. New
  // uploads are always re-encoded, even if they appear to be clean.
  if (expectedHash && original.size <= videoLimit && await videoHash(original) === expectedHash) {
    let details: ReturnType<typeof inspectOptimizedVideo>;
    try {
      details = inspectOptimizedVideo(new Uint8Array(await original.arrayBuffer()));
    } catch {
      throw new VideoPreparationError('This incomplete draft predates video optimization. Delete it and upload the original as a new draft.');
    }
    if (muted && details.audio) throw new VideoPreparationError('This incomplete draft contains audio. Choose the original audio setting to finish it, or start a new muted draft.');
    const file = new File([original], 'video.mp4', {type: 'video/mp4'});
    updateLabel('Creating video cover…');
    return {file, poster: await prepareExistingVideoPoster(file)};
  }
  updateLabel('Loading video optimizer (first use may take a moment)…');
  let engine: VideoEngine | undefined;
  try {
    engine = await loadVideoEngine();
    updateLabel('Checking video duration and format…');
    await withDeadline(engine.writeFile('input', new Uint8Array(await original.arrayBuffer())), 30_000);
    const probeResult = await withDeadline(engine.ffprobe([
      '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,channels,color_transfer:stream_disposition=attached_pic',
      '-of', 'json', 'input', '-o', 'probe.json',
    ], 30_000), 40_000);
    // This pinned WASM core reports -1 on a successful ffprobe invocation;
    // the freshly written JSON still has to parse and satisfy every check.
    if (probeResult !== 0 && probeResult !== -1) throw new VideoPreparationError('This video could not be read. Try exporting it as MP4.');
    const probe = JSON.parse(String(await withDeadline(engine.readFile('probe.json', 'utf8'), 10_000))) as Probe;
    const stream = probe.streams?.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
    const duration = Number(probe.format?.duration);
    const audioChannels = probe.streams?.find(s => s.codec_type === 'audio')?.channels === 1 ? '1' : '2';
    if (!stream || !Number.isFinite(duration) || duration <= 0 || duration > videoDurationLimit)
      throw new VideoPreparationError('Choose a video no longer than 2 minutes, with a readable video track.');
    if (!stream.width || !stream.height || Math.max(stream.width, stream.height) > 4096 || stream.width * stream.height > 12_000_000)
      throw new VideoPreparationError('Choose a video at 4K resolution or below.');
    if (['smpte2084', 'arib-std-b67'].includes(stream.color_transfer || ''))
      throw new VideoPreparationError('This is an HDR video. Export it as standard dynamic range (SDR) to preserve natural food colours.');
    // Reserve room for audio, muxing overhead and bitrate variation.
    const rate = Math.min(2_000_000, Math.floor(27 * 1024 * 1024 * 8 / duration) - 128_000);
    const compressionLabel = muted ? 'Compressing video and removing audio…' : 'Compressing video and removing metadata…';
    updateLabel(compressionLabel);
    let shown = -1;
    const onProgress = ({ progress }: {progress: number}) => {
      const percent = Math.min(99, Math.max(0, Math.floor(progress * 100)));
      if (Number.isFinite(percent) && percent > shown) {
        shown = percent;
        updateLabel(`${compressionLabel} ${percent}%`);
      }
    };
    engine.on('progress', onProgress);
    const result = await withDeadline(engine.exec([
      '-i', 'input', '-map', '0:V:0', ...(muted ? ['-an'] : ['-map', '0:a:0?']),
      '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1',
      '-fflags', '+bitexact', '-flags:v', '+bitexact', ...(!muted ? ['-flags:a', '+bitexact'] : []),
      '-vf', `scale=w='max(2,trunc(min(${videoEdgeLimit},min(iw*sar,${videoEdgeLimit}*dar))/2)*2)':h='max(2,trunc(min(${videoEdgeLimit},min(ih,${videoEdgeLimit}/dar))/2)*2)',setsar=1`,
      '-fpsmax', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-maxrate', String(rate), '-bufsize', String(rate * 2), '-pix_fmt', 'yuv420p',
      '-profile:v', 'main', '-level', '4.0', '-threads', '1',
      ...(!muted ? ['-c:a', 'aac', '-b:a', audioChannels === '1' ? '64k' : '96k', '-ac', audioChannels, '-ar', '48000'] : []),
      '-movflags', '+faststart', 'output.mp4',
    ], 300_000), 310_000);
    engine.off('progress', onProgress);
    if (result !== 0) throw new VideoPreparationError('Video compression failed or took too long. Try a shorter clip. No original video was uploaded.');
    updateLabel('Checking optimized video…');
    const output = await withDeadline(engine.readFile('output.mp4'), 30_000);
    if (typeof output === 'string' || output.length < 100 || output.length > videoLimit)
      throw new VideoPreparationError('The compressed video exceeds the 30 MiB limit or is invalid. Try a shorter clip.');
    const details = inspectOptimizedVideo(output);
    if (muted && details.audio) throw new VideoPreparationError('The muted video still contains audio. No upload was sent.');
    const file = new File([new Uint8Array(output)], 'video.mp4', {type: 'video/mp4'});
    if (expectedHash && await videoHash(file) !== expectedHash)
      throw new VideoPreparationError('The optimized video does not match the incomplete draft. Select the same original and audio setting, or delete the draft and upload again.');
    updateLabel('Creating video cover…');
    return {file, poster: await extractPoster(engine, 'output.mp4')};
  } catch (error) {
    if (error instanceof VideoPreparationError) throw error;
    throw new VideoPreparationError('Video preparation could not finish. Try a shorter clip or a recent desktop browser. No original video was uploaded.');
  } finally {
    engine?.terminate();
  }
}
