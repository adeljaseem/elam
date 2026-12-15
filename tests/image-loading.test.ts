import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getImageProps } from 'next/image';
import { Collection } from '../src/components/collection';
import { ProductArt, ProductCard } from '../src/components/product-card';
import type { LoadingNextImageProps } from '../src/components/loading-image';
import { familyRange } from '../src/lib/catalog';

function images(html: string) {
  return html.match(/<img\b[^>]*>/g) || [];
}
function loading(tag: string | undefined) {
  return /\bloading="(eager|lazy)"/.exec(tag || '')?.[1];
}

test('shop HTML starts the first desktop row immediately and keeps later product images lazy', () => {
  const html = renderToStaticMarkup(createElement(Collection, { products: familyRange, openKinds: [] }));
  const tags = images(html);
  assert.equal(tags.length, familyRange.filter(p => p.art).length);
  assert.deepEqual(tags.map(loading), ['eager', 'eager', 'eager', 'eager', 'lazy', 'lazy', 'lazy', 'lazy']);
  for (const tag of tags) {
    assert.match(tag, /width="320"/);
    assert.match(tag, /height="240"/);
    assert.match(tag, /class="image-frame__image"/);
  }
});

test('below-hero product cards remain lazy while the large product illustration starts immediately', () => {
  const p = familyRange[0];
  const card = renderToStaticMarkup(createElement(ProductCard, { p, open: false }));
  const detail = renderToStaticMarkup(createElement(ProductArt, { p, large: true }));
  assert.equal(loading(images(card)[0]), 'lazy');
  assert.equal(loading(images(detail)[0]), 'eager');
  assert.match(detail, /plate-large/);
  assert.match(detail, /width="320"[^>]+height="240"/);
});

test('real Next image props retain eager photo hints and responsive fill sizing through ProductArt', () => {
  const p = { ...familyRange[0], image: { url: '/api/pantry/photo/00000000-0000-4000-8000-000000000001', alt: 'Fixture pickle jar' } };
  for (const [options, expectedLoading, expectedSize] of [
    [{}, 'lazy', '(max-width: 640px) 50vw, 300px'],
    [{ loading: 'eager' as const }, 'eager', '(max-width: 640px) 50vw, 300px'],
    [{ large: true }, 'eager', '(max-width: 720px) 94vw, 550px'],
  ] as const) {
    // Next's node entry point needs its bundler's default-import interop to
    // render Image directly. Its public getImageProps function lets this test
    // verify the actual native image attributes without substituting an image.
    const image = ProductArt({ p, ...options }).props.children as ReactElement<LoadingNextImageProps>;
    const props = getImageProps(image.props).props;
    assert.equal(props.loading, expectedLoading);
    assert.equal(props.sizes, expectedSize);
    assert.equal(props.alt, p.image.alt);
    assert.equal(props.style?.position, 'absolute');
    assert.equal(props.style?.width, '100%');
    if ('large' in options) assert.equal(props.fetchPriority, 'high');
  }
});
