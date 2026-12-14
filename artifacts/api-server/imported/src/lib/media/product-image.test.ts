import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { boundedFormData, processBrandImage, processCategoryImage, processHeroImage, processProductImage } from './product-image';

test('uploaded images are decoded, resized, re-encoded and stripped of metadata', async () => {
  const input = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#237b57' } }).withMetadata().jpeg().toBuffer();
  const processed = await processProductImage(input, 'photo.jpg', 'image/jpeg');
  const output = await sharp(processed.bytes).metadata();
  assert.equal(output.format, 'webp');
  assert.equal(output.width, 1080);
  assert.equal(output.height, 1350);
  assert.equal(output.exif, undefined);
  assert.equal(output.icc, undefined);
});

test('product upload centre-crops a wide photo to fill the 4:5 frame', async () => {
  const input = await sharp({ create: { width: 600, height: 300, channels: 3, background: '#e30000' } })
    .composite([{ input: { create: { width: 100, height: 300, channels: 3, background: '#0020e0' } }, left: 0, top: 0 }])
    .png().toBuffer();
  const out = await processProductImage(input, 'wide.png', 'image/png');
  assert.equal(out.width, 1080);
  assert.equal(out.height, 1350);
  const { data, info } = await sharp(out.bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  // A 600x300 image is centre-cropped to 240x300; the blue left edge is excluded.
  for (const [x, y] of [[20, 20], [540, 675], [1060, 1330]]) {
    const p = pixel(x, y);
    assert.ok(p[0] > p[2] * 2 && p[0] > 150, `unexpected padding or crop at ${x},${y}: ${p}`);
  }
});

test('a matching 4:5 product image keeps its edges', async () => {
  const input = await sharp({ create: { width: 400, height: 500, channels: 3, background: '#e30000' } })
    .composite([{ input: { create: { width: 80, height: 500, channels: 3, background: '#0020e0' } }, left: 0, top: 0 }])
    .png().toBuffer();
  const out = await processProductImage(input, 'portrait.png', 'image/png');
  const { data, info } = await sharp(out.bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x = 50, y = 675, i = (y * info.width + x) * info.channels;
  assert.ok(data[i + 2] > data[i] * 2, 'edge should remain visible');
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

  // Portrait, square and wide photographs all fill the frame; only truly tiny images are rejected.
  for (const [w, h] of [[900,1600], [800,800], [700,400], [800,250], [3000,300]]) {
    const fitted = await processHeroImage(await image(w,h), 'hero.png', 'image/png');
    assert.equal(fitted.width,1600); assert.equal(fitted.height,900);
  }
  await assert.rejects(processHeroImage(await image(31,32), 'hero.png', 'image/png'), /INVALID_HERO_DIMENSIONS/);
});


test('category images fill the recommended 4:3 frame and reject invalid input', async () => {
  const source = await sharp({ create: { width: 600, height: 1200, channels: 3, background: '#226644' } }).png().toBuffer();
  const result = await processCategoryImage(source, 'category.png', 'image/png');
  assert.equal(result.width, 1200);
  assert.equal(result.height, 900);
  const metadata = await sharp(result.bytes).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.width, 1200);
  assert.equal(metadata.height, 900);
  await assert.rejects(processCategoryImage(Buffer.from('not an image'), 'bad.png', 'image/png'));
  await assert.rejects(processCategoryImage(Buffer.alloc(6 * 1024 * 1024), 'large.png', 'image/png'));
});


test('brand uploads retain whole artwork, original proportions and transparent background', async () => {
  const input = await sharp({ create: { width: 800, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: 80, height: 100, channels: 4, background: '#e00000' } }, left: 0, top: 100 },
      { input: { create: { width: 80, height: 100, channels: 4, background: '#0000e0' } }, left: 720, top: 100 }]).png().toBuffer();
  const logo = await processBrandImage(input, 'brand.png', 'image/png', 'logo');
  assert.equal(logo.width, 800); assert.equal(logo.height, 300);
  const { data, info } = await sharp(logo.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
  assert.equal(at(400, 20)[3], 0); assert.ok(at(40, 150)[0] > 180); assert.ok(at(760, 150)[2] > 180);
  const favicon = await processBrandImage(input, 'brand.png', 'image/png', 'favicon');
  assert.equal(favicon.width, 512); assert.equal(favicon.height, 512);
  const icon = await sharp(favicon.bytes).ensureAlpha().raw().toBuffer();
  assert.equal(icon[3], 0);
  await assert.rejects(processBrandImage(Buffer.from('invalid'), 'bad.png', 'image/png', 'logo'));
  await assert.rejects(processBrandImage(Buffer.alloc(6 * 1024 * 1024), 'large.png', 'image/png', 'favicon'));
});


test('hero processing removes symmetric black bars but preserves a dark full-frame image', async () => {
  const source = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#000000' } })
    .composite([{ input: { create: { width: 1600, height: 700, channels: 3, background: '#55a144' } }, left: 0, top: 100 }]).png().toBuffer();
  const result = await processHeroImage(source, 'letterboxed.png', 'image/png');
  const { data, info } = await sharp(result.bytes).raw().toBuffer({ resolveWithObject: true });
  for (const y of [10, 450, 890]) { const i = (y * info.width + 800) * info.channels; assert.ok(data[i + 1] > 100, `black bar remained at ${y}`); }
  const dark = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#080808' } }).png().toBuffer();
  const darkResult = await processHeroImage(dark, 'dark.png', 'image/png');
  assert.equal(darkResult.width,1600); assert.equal(darkResult.height,900);
});
