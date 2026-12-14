import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { generateBrandIconPng, renderPngIconFromBytes, resolveBrandAddress } from './brand-icon-generator';
import { getStorefrontConfig } from '../../imported/src/lib/storefront/storefront-config';
import { computeBrandAssetVersion, resolveBrandIconSource, resolveBrowserIconSource } from '../../imported/src/lib/storefront/brand-identity';

test('local SVG with a normal SVG namespace generates the actual logo in all install sizes', async () => {
  const logo = '/favicon.svg';
  for (const [size, maskable] of [[180, false], [192, false], [512, false], [512, true]] as const) {
    const result = await generateBrandIconPng({ iconUrl: logo, size, maskable });
    assert.equal(result.isFallback, false);
    const meta = await sharp(result.bytes).metadata();
    assert.equal(meta.width, size); assert.equal(meta.height, size); assert.equal(meta.format, 'png');
  }
});
test('installed icon uses the admin logo first, and a new logo changes its cache version', () => {
  const storefront = getStorefrontConfig({});
  const a = { storefront: { ...storefront, logoUrl: '/a.png', faviconUrl: '/b.png' } };
  const b = { storefront: { ...storefront, logoUrl: '/c.png', faviconUrl: '/b.png' } };
  assert.equal(resolveBrandIconSource(a), '/a.png');
  assert.equal(resolveBrowserIconSource(a), '/b.png');
  assert.equal(resolveBrowserIconSource({ storefront: { ...storefront, logoUrl: '/a.png', faviconUrl: '' } }), '/a.png');
  assert.notEqual(computeBrandAssetVersion(a), computeBrandAssetVersion(b));
});
test('default icon is the same geometric emblem as the header fallback', async () => {
  const result = await generateBrandIconPng({ iconUrl: '', accentColor: '#1B4332', size: 512, maskable: false });
  const { data, info } = await sharp(result.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
  assert.deepEqual(pixel(256, 256), [232, 169, 138, 255]);
  assert.deepEqual(pixel(256, 120), [253, 252, 248, 255]);
});
test('remote DNS rejects private/mixed addresses and prefers public IPv4', async () => {
  const resolve = async () => [{ address: '2606:4700:4700::1111', family: 6 }, { address: '1.1.1.1', family: 4 }];
  assert.equal((await resolveBrandAddress('example.test', resolve as never))?.address, '1.1.1.1');
  const mixed = async () => [{ address: '1.1.1.1', family: 4 }, { address: '127.0.0.1', family: 4 }];
  assert.equal(await resolveBrandAddress('example.test', mixed as never), null);
});
test('PNG rendering preserves actual image colours', async () => {
  const input = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#f00000' } }).png().toBuffer();
  const output = await renderPngIconFromBytes(input, 192, false);
  const { data } = await sharp(output).raw().toBuffer({ resolveWithObject: true });
  assert.equal(data[0], 240); assert.equal(data[1], 0); assert.equal(data[2], 0);
});


test('unsafe SVG with external content is not used as a logo', async () => {
  const name = `test-unsafe-logo-${process.pid}.svg`;
  const file = resolve('artifacts/panchabindu/public', name);
  try {
    await writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/x" /></svg>');
    const result = await generateBrandIconPng({ iconUrl: `/${name}`, size: 192, maskable: false });
    assert.equal(result.isFallback, true);
  } finally { await unlink(file); }
});
