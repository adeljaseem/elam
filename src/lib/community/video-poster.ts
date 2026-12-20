import sharp from 'sharp';
import { videoPosterLimit } from './content';

// The private photo bucket already accepts WebP. The poster belongs to the
// immutable video ID/hash, never to a public or independently addressable photo.
export const videoPosterPath = (id: string, hash: string) => `${id}/${hash}/poster.webp`;

export async function renderVideoPoster(file: File) {
  if (file.type !== 'image/jpeg' || file.size < 100 || file.size > videoPosterLimit)
    throw Error('Invalid video cover');
  const source = sharp(Buffer.from(await file.arrayBuffer()), {
    limitInputPixels: 2_000_000, failOn: 'error',
  });
  const meta = await source.metadata();
  if (meta.format !== 'jpeg' || !meta.width || !meta.height || (meta.pages || 1) !== 1)
    throw Error('Invalid video cover');
  return source.rotate().resize({width: 720, height: 720, fit: 'inside', withoutEnlargement: true})
    .webp({quality: 80}).toBuffer();
}
