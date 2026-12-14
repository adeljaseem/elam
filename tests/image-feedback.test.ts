import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LoadingImage } from '../src/components/loading-image';

test('image HTML stays visible and is not permanently busy without hydration', () => {
  const html = renderToStaticMarkup(createElement(LoadingImage, {
    src: '/art/mango.svg',
    alt: 'Mango ingredient illustration',
    width: 320,
    height: 240,
    loading: 'lazy',
  }));
  assert.match(html, /<img[^>]+src="\/art\/mango\.svg"/);
  assert.match(html, /alt="Mango ingredient illustration"/);
  assert.match(html, /width="320"/);
  assert.match(html, /height="240"/);
  assert.match(html, /aspect-ratio:320 \/ 240/);
  assert.doesNotMatch(html, /aria-busy|loading-spinner|image-feedback__text|visibility:hidden/);
});

test('native photo and QR wrappers preserve browser source handling', () => {
  for (const src of ['/api/community/photo/private-photo?preview=1&size=small', 'data:image/svg+xml,%3Csvg%2F%3E']) {
    const html = renderToStaticMarkup(createElement(LoadingImage, {
      src,
      alt: 'Image description retained',
      width: 160,
      height: 160,
    }));
    assert.ok(html.includes(`src="${src.replaceAll('&', '&amp;')}"`));
    assert.doesNotMatch(html, /\/_next\/image/);
    assert.match(html, /alt="Image description retained"/);
  }
});
