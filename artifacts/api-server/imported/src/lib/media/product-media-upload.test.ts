// Product media upload contract: bulk batches, per-variant targeting and the
// super-admin auto-approval shortcut, all over a fully mocked storage fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiRequest as NextRequest } from '../http';
import { readErpState } from '../db/repository';
import { getActorSecurityContext, readAdminStore } from '../admin/phase4a-service';
import { createAdminSession } from '../security/crypto-session';
import { GET as listMedia, POST as uploadMedia } from '../../../app/api/media/route';
import { GET as getAsset, POST as approveAsset } from '../../../app/api/media/[assetId]/route';

const assetCtx = (assetId: string) => ({ params: Promise.resolve({ assetId }) });

function request(
  path: string,
  session: { token: string; csrfToken: string },
  body: FormData
) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      origin: 'http://localhost',
      host: 'localhost',
      cookie: `bg_admin_session=${session.token}`,
      'x-csrf-token': session.csrfToken,
    },
    body,
  });
}

async function pngBytes(background: string) {
  const sharp = (await import('sharp')).default;
  return sharp({ create: { width: 120, height: 120, channels: 3, background } })
    .png()
    .toBuffer();
}

/** Route every supabase-js storage call into an in-memory bucket pair. */
function installStorageFixture() {
  const priorFetch = globalThis.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://fixture.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-service-role-key';
  const objects = new Map<string, Uint8Array>();
  globalThis.fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    assert.equal(url.origin, 'https://fixture.invalid');
    const objectMatch = url.pathname.match(/^\/storage\/v1\/object\/(product-staging|public-catalog-media)\/(.+)$/);
    if (objectMatch && req.method === 'POST') {
      objects.set(`${objectMatch[1]}/${objectMatch[2]}`, new Uint8Array(await req.arrayBuffer()));
      return Response.json({ Key: `${objectMatch[1]}/${objectMatch[2]}` });
    }
    if (objectMatch && req.method === 'GET') {
      const bytes = objects.get(`${objectMatch[1]}/${objectMatch[2]}`);
      return bytes ? new Response(bytes, { headers: { 'content-type': 'image/webp' } }) : new Response('', { status: 404 });
    }
    const signMatch = url.pathname.match(/^\/storage\/v1\/object\/sign\/(product-staging)\/(.+)$/);
    if (signMatch && req.method === 'POST') {
      return Response.json({ signedURL: `/storage/v1/object/sign/product-staging/${signMatch[2]}?token=fixture` });
    }
    if (url.pathname === '/storage/v1/object/product-staging' && req.method === 'DELETE') return Response.json([]);
    throw new Error(`Unexpected storage fixture request: ${req.method} ${url.pathname}`);
  };
  return {
    objects,
    restore() {
      globalThis.fetch = priorFetch;
      if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
      if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
    },
  };
}

test('a super admin bulk upload auto-approves every file and binds variant images', async () => {
  const fixture = installStorageFixture();
  try {
    const admin = createAdminSession(getActorSecurityContext('usr-super-admin')!);
    const state = readErpState();
    const product = state.products[0];
    const variant = product.variants[0];
    const imagesBefore = product.images.length;

    const form = new FormData();
    form.set('productId', product.productId);
    form.set('variantId', variant.variantId);
    form.append('file', new File([await pngBytes('#7a5c3e')], 'front.png', { type: 'image/png' }));
    form.append('file', new File([await pngBytes('#3e7a5c')], 'back.png', { type: 'image/png' }));

    const response = await uploadMedia(request('/api/media', admin, form));
    assert.equal(response.status, 201, await response.clone().text());
    const body = await response.json() as { success: boolean; results: Array<{ name: string; ok: boolean; status?: string; url?: string }> };
    assert.equal(body.results.length, 2);
    for (const result of body.results) {
      assert.equal(result.ok, true, result.name);
      assert.equal(result.status, 'approved');
      assert.match(result.url ?? '', /public-catalog-media/);
    }

    // Staged metadata records the processed portrait dimensions for every result.
    // Find by product and approved status rather than relying on storage transport encoding.
    const approvedAssets = (readErpState().mediaAssets ?? []).filter(asset =>
      asset.productId === product.productId && asset.variantId === variant.variantId && asset.status === 'approved');
    assert.ok(approvedAssets.length >= 2);
    assert.ok(approvedAssets.slice(-2).every(asset => asset.width === 1080 && asset.height === 1350));

    const after = readErpState().products.find(item => item.productId === product.productId)!;
    const urls = body.results.map(result => result.url!);
    // The variant image is bound, and both shots join the gallery without reordering it.
    assert.ok(urls.includes(after.variants[0].imageUrl ?? ''));
    for (const url of urls) assert.ok(after.images.includes(url));
    assert.equal(after.images.length, imagesBefore + 2);

    const audit = readAdminStore().auditLogs;
    const staged = audit.filter(log => log.actionCode === 'PRODUCT_MEDIA_STAGED');
    const approved = audit.filter(log => log.actionCode === 'PRODUCT_MEDIA_APPROVED');
    assert.ok(staged.length >= 2 && approved.length >= 2);
    assert.ok(approved.some(log => log.metadata?.variantId === variant.variantId));
  } finally {
    fixture.restore();
  }
});

test('vendor uploads stay pending until a super admin approves them', async () => {
  const fixture = installStorageFixture();
  try {
    const vendorActor = getActorSecurityContext('usr-vendor-001')!;
    const vendor = createAdminSession(vendorActor);
    const admin = createAdminSession(getActorSecurityContext('usr-super-admin')!);
    const product = readErpState().products.find(item => item.vendorId === vendorActor.vendorId)!;

    const form = new FormData();
    form.set('productId', product.productId);
    form.append('file', new File([await pngBytes('#5c3e7a')], 'sample.png', { type: 'image/png' }));
    const uploaded = await uploadMedia(request('/api/media', vendor, form));
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const body = await uploaded.json() as { assetId?: string; results: Array<{ ok: boolean; status?: string; url?: string }> };
    assert.equal(body.results[0].status, 'pending');
    assert.equal(body.results[0].url, undefined);
    const assetId = body.results[0].ok ? (body.assetId ?? '') : '';
    assert.ok(assetId);

    // The pending list exposes the staged preview with its (empty) variant target.
    const listed = await listMedia(new NextRequest(`http://localhost/api/media?productId=${product.productId}`, {
      headers: { origin: 'http://localhost', cookie: `bg_admin_session=${admin.token}` },
    }));
    assert.equal(listed.status, 200);
    const listBody = await listed.json() as { assets: Array<{ assetId: string; variantId: string | null; previewUrl: string | null }> };
    const stagedRow = listBody.assets.find(asset => asset.assetId === assetId);
    assert.ok(stagedRow?.previewUrl);
    assert.equal(stagedRow?.variantId, null);

    const coverBefore = readErpState().products.find(item => item.productId === product.productId)!.images[0];
    const approved = await approveAsset(request(`/api/media/${assetId}`, admin, new FormData()), assetCtx(assetId));
    assert.equal(approved.status, 200, await approved.clone().text());
    const { url } = await approved.json() as { url: string };
    const after = readErpState().products.find(item => item.productId === product.productId)!;
    assert.equal(after.images[0], url, 'a gallery approval becomes the product cover');
    assert.notEqual(coverBefore, url);
    // Re-approving is an idempotent no-op.
    const again = await approveAsset(request(`/api/media/${assetId}`, admin, new FormData()), assetCtx(assetId));
    assert.equal(again.status, 200);
    assert.equal((await getAsset(new NextRequest(`http://localhost/api/media/${assetId}`, { headers: { origin: 'http://localhost', cookie: `bg_admin_session=${admin.token}` } }), assetCtx(assetId))).status, 200);
  } finally {
    fixture.restore();
  }
});

test('one bad file never sinks the batch and batch limits are enforced', async () => {
  const fixture = installStorageFixture();
  try {
    const admin = createAdminSession(getActorSecurityContext('usr-super-admin')!);
    const product = readErpState().products[0];

    const mixed = new FormData();
    mixed.set('productId', product.productId);
    mixed.append('file', new File([new Uint8Array([1, 2, 3])], 'broken.jpg', { type: 'image/jpeg' }));
    mixed.append('file', new File([await pngBytes('#8a6d4f')], 'good.png', { type: 'image/png' }));
    const response = await uploadMedia(request('/api/media', admin, mixed));
    assert.equal(response.status, 201);
    const body = await response.json() as { results: Array<{ name: string; ok: boolean; code?: string }> };
    assert.equal(body.results.find(result => result.name === 'broken.jpg')?.ok, false);
    assert.equal(body.results.find(result => result.name === 'good.png')?.ok, true);

    const flood = new FormData();
    flood.set('productId', product.productId);
    for (let index = 0; index < 13; index += 1) {
      flood.append('file', new File([new Uint8Array([1])], `flood-${index}.png`, { type: 'image/png' }));
    }
    const flooded = await uploadMedia(request('/api/media', admin, flood));
    assert.equal(flooded.status, 400);
    assert.equal((await flooded.json()).code, 'TOO_MANY_FILES');

    const wrongVariant = new FormData();
    wrongVariant.set('productId', product.productId);
    wrongVariant.set('variantId', 'variant-that-does-not-exist');
    wrongVariant.append('file', new File([await pngBytes('#4f8a6d')], 'x.png', { type: 'image/png' }));
    assert.equal((await uploadMedia(request('/api/media', admin, wrongVariant))).status, 404);
  } finally {
    fixture.restore();
  }
});
