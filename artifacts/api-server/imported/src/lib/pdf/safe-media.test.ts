import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Readable, PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { approvedMediaUrl, fetchApprovedPng, fetchApprovedProductImage, isPublicAddress, isSafePng, isSafeJpeg, loadProductImages, mediaOrigins, readBoundedPng, resolvePublicAddress } from './safe-media';

function png(width = 10, height = 10): Buffer {
  const data = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  data.writeUInt32BE(13, 8); data.write('IHDR', 12); data.writeUInt32BE(width, 16); data.writeUInt32BE(height, 20);
  return data;
}

test('media URLs must use an explicitly configured exact HTTPS origin', () => {
  const base = 'https://store.example';
  const extra = 'https://cdn.example,https://user@bad.example,https://bad.example/path';
  assert.deepEqual([...mediaOrigins(base, extra)], [base, 'https://cdn.example']);
  assert.equal(approvedMediaUrl('/media/logo.png', base, extra)?.href, `${base}/media/logo.png`);
  assert.equal(approvedMediaUrl('https://cdn.example/image.png', base, extra)?.hostname, 'cdn.example');
  for (const url of ['http://store.example/image', 'https://store.example.evil/image', 'https://store.example:8443/image', 'https://user@store.example/image', '//evil.example/image', 'https://127.0.0.1/image', 'https://store.example/image#secret']) {
    assert.equal(approvedMediaUrl(url, base, extra), null, url);
  }
  assert.equal(approvedMediaUrl('/logo.png', '', extra), null);
});

test('private, reserved and mapped addresses are rejected, including mixed DNS answers', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '100.64.0.1', '203.0.113.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1', '2002:0808:0808::']) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2001:4860:4860::8888'), true);
  const fake = (items: Array<{address: string; family: 4 | 6}>) => (async () => items) as unknown as typeof import('node:dns/promises').lookup;
  assert.deepEqual(await resolvePublicAddress('example.test', fake([{ address: '8.8.8.8', family: 4 }])), { address: '8.8.8.8', family: 4 });
  assert.equal(await resolvePublicAddress('example.test', fake([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }])), null);
  assert.equal(await resolvePublicAddress('example.test', fake([])), null);
});

test('stream cap works without Content-Length and PNG dimensions are bounded', async () => {
  assert.ok(await readBoundedPng(Readable.from([png()]), 100));
  assert.equal(await readBoundedPng(Readable.from([png(), Buffer.alloc(100)]), 100), null);
  assert.equal(await readBoundedPng(Readable.from([Buffer.from('not png')]), 100), null);
  assert.equal(isSafePng(png(5000, 5)), false);
  assert.equal(isSafePng(png(3000, 3000)), false);
  assert.equal(isSafePng(png(0, 1)), false);
});

test('HTTPS request pins the validated address, rejects redirects and caps the body', async () => {
  const oldBase = process.env.PDF_PUBLIC_BASE_URL;
  const oldOrigins = process.env.PDF_MEDIA_ALLOWED_ORIGINS;
  const originalRequest = https.request;
  process.env.PDF_PUBLIC_BASE_URL = 'https://store.example';
  process.env.PDF_MEDIA_ALLOWED_ORIGINS = '';
  let status = 200;
  let chunks = [png()];
  let pinned = '';
  try {
    https.request = ((url: URL, options: {lookup: (...args: unknown[]) => void}, onResponse: (res: PassThrough & {statusCode: number; headers: object}) => void) => {
      assert.equal(url.hostname, 'store.example');
      options.lookup('store.example', {}, (_err: unknown, address: string) => { pinned = address; });
      const req = new EventEmitter() as EventEmitter & {end: () => void; destroy: () => void};
      req.destroy = () => req.emit('error', new Error('destroyed'));
      req.end = () => queueMicrotask(() => {
        const response = new PassThrough() as PassThrough & {statusCode: number; headers: object};
        response.statusCode = status; response.headers = {};
        onResponse(response);
        for (const chunk of chunks) if (!response.destroyed) response.write(chunk);
        if (!response.destroyed) response.end();
      });
      return req;
    }) as typeof https.request;
    const fakeResolve = async () => ({ address: '8.8.8.8', family: 4 });
    assert.ok(await fetchApprovedPng('/logo.png', 100, 1000, fakeResolve));
    assert.equal(pinned, '8.8.8.8');
    chunks = [fs.readFileSync(fileURLToPath(new URL('./fixtures/test-thumbnail.jpg', import.meta.url)))];
    assert.ok(await fetchApprovedProductImage('/item.jpg', 4096, 1000, fakeResolve));
    assert.equal(await fetchApprovedPng('/logo.jpg', 4096, 1000, fakeResolve), null);
    status = 302;
    assert.equal(await fetchApprovedPng('/logo.png', 100, 1000, fakeResolve), null);
    status = 200; chunks = [png(), Buffer.alloc(101)];
    assert.equal(await fetchApprovedPng('/logo.png', 100, 1000, fakeResolve), null);
    assert.equal(await fetchApprovedPng('/logo.png', 100, 10, async () => new Promise(() => {})), null);
  } finally {
    https.request = originalRequest;
    if (oldBase === undefined) delete process.env.PDF_PUBLIC_BASE_URL; else process.env.PDF_PUBLIC_BASE_URL = oldBase;
    if (oldOrigins === undefined) delete process.env.PDF_MEDIA_ALLOWED_ORIGINS; else process.env.PDF_MEDIA_ALLOWED_ORIGINS = oldOrigins;
  }
});


test('JPEG frame limits reject malformed, unsupported and oversized images', () => {
  const jpeg = fs.readFileSync(fileURLToPath(new URL('./fixtures/test-thumbnail.jpg', import.meta.url)));
  assert.equal(isSafeJpeg(jpeg), true);
  assert.equal(isSafeJpeg(jpeg.subarray(0, 8)), false);
  const big = Buffer.from(jpeg);
  const frame = big.indexOf(Buffer.from([0xff, 0xc0]));
  assert.notEqual(frame, -1);
  big.writeUInt16BE(2049, frame + 7);
  assert.equal(isSafeJpeg(big), false);
  big[frame + 1] = 0xc3;
  assert.equal(isSafeJpeg(big), false);
});

test('thumbnail budget counts unique nonempty URLs and reuses duplicates beyond the budget', async () => {
  const fetched: string[] = [];
  const result = await loadProductImages([undefined, '', 'a', 'b', 'a', 'c', 'b'], 2, async (url) => {
    fetched.push(url); return Uint8Array.of(url.charCodeAt(0));
  });
  assert.deepEqual(fetched, ['a', 'b']);
  assert.deepEqual(result.map((bytes) => bytes?.[0]), [undefined, undefined, 97, 98, 97, undefined, 98]);
});
