import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { galleryRenditions } from '../src/lib/community/photo';
import { pageNumber, tokenPattern } from '../src/lib/community/content';

test('gallery verifies signatures and decodes into resized WebP without original EXIF', async () => {
  const original = await sharp({ create: { width: 2100, height: 900, channels: 3, background: '#997351' } })
    .withMetadata({ orientation: 1 })
    .jpeg()
    .toBuffer();
  assert.ok((await sharp(original).metadata()).exif);
  const file = new File([new Uint8Array(original)], 'test.jpg', { type: 'image/jpeg' });
  const result = await galleryRenditions(file);
  assert.equal(result.width, 1440);
  assert.equal(result.hash.length, 64);
  const [large, small] = await Promise.all([sharp(result.large).metadata(), sharp(result.small).metadata()]);
  assert.equal(large.format, 'webp');
  assert.equal(small.width, 600);
  assert.equal(large.exif, undefined);
  await assert.rejects(() =>
    galleryRenditions(new File([new Uint8Array(original)], 'fake.png', { type: 'image/png' })),
  );
  await assert.rejects(() =>
    galleryRenditions(new File([new Uint8Array([255, 216, 255, 0])], 'broken.jpg', { type: 'image/jpeg' })),
  );
  await assert.rejects(() => galleryRenditions(new File([], 'blank.jpg', { type: 'image/jpeg' })));
});
test('page and invite input bounds', () => {
  assert.equal(pageNumber('-2'), 1);
  assert.equal(pageNumber('2'), 2);
  assert.equal(pageNumber('99999'), 10000);
  assert.equal(tokenPattern.test('a'.repeat(43)), true);
  assert.equal(tokenPattern.test('a'.repeat(42)), false);
});
