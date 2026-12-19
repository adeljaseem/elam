import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { ElamLogo } from '../src/components/brand';
import { editorialPhotos } from '../src/lib/editorial-photos';

const asset = (name: string) => new URL('../public' + name, import.meta.url);

test('the shared brand mark uses responsive transparent exports and keeps decorative alt empty', async () => {
  const html = renderToStaticMarkup(createElement(ElamLogo, { decorative: true, tone: 'reversed' }));
  assert.match(html, /elam-wordmark-400\.webp/);
  assert.match(html, /elam-wordmark-800\.webp 800w/);
  assert.match(html, /alt=""/);
  for (const [name, width] of [['/brand/elam-wordmark-400.webp',400], ['/brand/elam-wordmark-800.webp',800], ['/brand/elam-heritage-logo.png',1056]] as const) {
    const image = sharp(await readFile(asset(name)));
    const metadata = await image.metadata();
    assert.equal(metadata.width, width);
    assert.equal(metadata.hasAlpha, true);
    const { data, info } = await image.ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(data[3], 0, 'outer cream margin must be transparent');
    const alpha = data.filter((_,i) => i % info.channels === 3);
    assert.ok(alpha.some(value => value === 255), 'solid embossed lettering must stay opaque');
    assert.ok(alpha.some(value => value === 0), 'paper must remain transparent');
  }
});

test('both editorial photo slots point to local responsive assets with actual widths', async () => {
  for (const slot of Object.values(editorialPhotos)) {
    await readFile(asset(slot.src));
    assert.ok(slot.alt.trim().length > 10);
    for (const source of slot.srcSet.split(', ')) {
      const [name, width] = source.split(' ');
      const meta = await sharp(await readFile(asset(name))).metadata();
      assert.equal(meta.width, Number.parseInt(width), name);
    }
  }
});
