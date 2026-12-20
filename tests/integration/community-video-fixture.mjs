// Synthetic one-second green video and sine wave; no actual customer media.
import { readFileSync } from 'node:fs';
export const testVideo = readFileSync(new URL('../fixtures/community-optimized.mp4', import.meta.url));
export const rawVideo = readFileSync(new URL('../fixtures/community-source.mp4', import.meta.url));
