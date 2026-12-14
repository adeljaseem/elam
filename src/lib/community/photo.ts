import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const galleryBucket = 'elam-community';
export async function galleryRenditions(file: File) {
  const types: Record<string,string> = { 'image/jpeg':'jpeg', 'image/png':'png', 'image/webp':'webp' };
  if (!types[file.type] || file.size < 100 || file.size > 5*1024*1024) throw Error('Choose a JPEG, PNG or WebP photograph up to 5 MB.');
  const bytes = Buffer.from(await file.arrayBuffer());
  // Sharp re-encodes the pixels. Source filenames and EXIF/GPS never reach Storage.
  const source = sharp(bytes, { limitInputPixels: 36_000_000, failOn: 'error' });
  const meta = await source.metadata();
  if (meta.format !== types[file.type]) throw Error('The photograph contents do not match the file type.');
  if ((meta.pages || 1) !== 1 || !meta.width || !meta.height) throw Error('Choose a still photograph.');
  const render = (bound: number) =>
    source
      .clone()
      .rotate()
      .resize({
        width: bound,
        height: bound,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
  const [large, small] = await Promise.all([render(1440), render(600)]);
  return {
    hash: createHash('sha256').update(bytes).digest('hex'),
    large: large.data,
    small: small.data,
    width: large.info.width,
    height: large.info.height,
  };
}
