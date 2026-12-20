// Publish the pinned single-thread WebAssembly encoder as same-origin assets.
// Loaded only when an administrator prepares a video, never by storefront pages.
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = join(root, 'public/video-tools/v1');
await mkdir(target, { recursive: true });
const wrapper = join(root, 'node_modules/@ffmpeg/ffmpeg/dist/esm');
for (const name of await readdir(wrapper)) {
  if (name.endsWith('.js')) await copyFile(join(wrapper, name), join(target, name));
}
const core = join(root, 'node_modules/@ffmpeg/core/dist/esm');
for (const name of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
  await copyFile(join(core, name), join(target, name));
}
await copyFile(join(root, 'licenses/ffmpeg-wasm-notice.txt'), join(target, 'NOTICE.txt'));
await copyFile(join(root, 'licenses/GPL-2.0.txt'), join(target, 'GPL-2.0.txt'));
await copyFile(join(root, 'licenses/ffmpeg-wasm-MIT.txt'), join(target, 'MIT.txt'));
