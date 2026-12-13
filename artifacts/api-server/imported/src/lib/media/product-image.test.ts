import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { boundedFormData, processHeroImage, processProductImage } from './product-image';

test('uploaded images are decoded, resized, re-encoded and stripped of metadata', async () => {
  const input = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#237b57' } }).withMetadata().jpeg().toBuffer();
  const processed = await processProductImage(input, 'photo.jpg', 'image/jpeg');
  const output = await sharp(processed.bytes).metadata();
  assert.equal(output.format, 'webp');
  assert.equal(output.width, 2400);
  assert.equal(output.exif, undefined);
  assert.equal(output.icc, undefined);
});

test('forged, truncated, oversized and excessive-pixel images are rejected', async () => {
  await assert.rejects(processProductImage(Buffer.from([255, 216, 255, 0, 0]), 'fake.jpg', 'image/jpeg'));
  await assert.rejects(processProductImage(Buffer.alloc(6 * 1024 * 1024), 'large.jpg', 'image/jpeg'));
  const png = await sharp({ create: { width: 4100, height: 4100, channels: 3, background: '#000' } }).png().toBuffer();
  await assert.rejects(processProductImage(png, 'large.png', 'image/png'));
  await assert.rejects(processProductImage(png, 'fake.svg', 'image/svg+xml'));
  await assert.rejects(boundedFormData(new Request('http://localhost/upload', { method: 'POST', body: 'oversized' }), 4), /UPLOAD_TOO_LARGE/);
});


test('hero upload fills 1600 by 900 canvas edge-to-edge and rejects invalid ratios or sizes', async () => {
  const image = async (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#237b57' } }).png().toBuffer();
  const correct = await processHeroImage(await image(1600, 900), 'hero.png', 'image/png');
  assert.equal(correct.width, 1600);
  assert.equal(correct.height, 900);
  assert.equal(correct.preferredRatioMatch, true);
  assert.equal(correct.preferredSizeMatch, true);

  // A larger landscape banner is scaled down onto the same canvas.
  const large = await processHeroImage(await image(3200, 1800), 'hero.png', 'image/png');
  assert.equal(large.width, 1600);
  assert.equal(large.height, 900);

  // Non-16:9 landscape banners (e.g. 3:2) auto-fill 1600x900 without transparent padding.
  const rgbaThreeTwo = await sharp({
    create: { width: 1200, height: 800, channels: 4, background: { r: 35, g: 123, b: 87, alpha: 0.5 } },
  }).png().toBuffer();
  const filled = await processHeroImage(rgbaThreeTwo, 'hero.png', 'image/png');
  assert.equal(filled.width, 1600);
  assert.equal(filled.height, 900);
  assert.equal(filled.preferredRatioMatch, false);
  const outMeta = await sharp(filled.bytes).metadata();
  assert.equal(outMeta.hasAlpha, false);

  // JPEG with image/jpg alias works cleanly.
  const jpgAlias = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#237b57' } }).jpeg().toBuffer();
  const aliasProcessed = await processHeroImage(jpgAlias, 'hero.jpg', 'image/jpg');
  assert.equal(aliasProcessed.width, 1600);
  assert.equal(aliasProcessed.height, 900);

  // Portrait, square, under-minimum, and ultra-thin strips must all be refused.
  await assert.rejects(processHeroImage(await image(900, 1600), 'hero.png', 'image/png'), /INVALID_HERO_DIMENSIONS/);
  await assert.rejects(processHeroImage(await image(800, 800), 'hero.png', 'image/png'), /INVALID_HERO_DIMENSIONS/);
  await assert.rejects(processHeroImage(await image(700, 400), 'hero.png', 'image/png'), /INVALID_HERO_DIMENSIONS/);
  await assert.rejects(processHeroImage(await image(800, 250), 'hero.png', 'image/png'), /INVALID_HERO_DIMENSIONS/);
  await assert.rejects(processHeroImage(await image(3000, 300), 'hero.png', 'image/png'), /INVALID_HERO_DIMENSIONS/);
});
