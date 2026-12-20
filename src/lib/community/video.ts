import { createHash } from 'node:crypto';
import { videoLimit } from './content';
import { inspectOptimizedVideo } from './video-format';

export const videoBucket = 'elam-community-video';
export const videoPath = (id: string, hash: string) => `${id}/${hash}/video.mp4`;

// Verify the exact stored bytes and the optimized container contract before
// allowing a draft to become ready. No server-side transcoding on Netlify.
export function validateVideo(bytes: Buffer, expectedHash: string) {
  if (bytes.length < 100 || bytes.length > videoLimit ||
      createHash('sha256').update(bytes).digest('hex') !== expectedHash) throw Error('Invalid video bytes');
  return inspectOptimizedVideo(bytes);
}
