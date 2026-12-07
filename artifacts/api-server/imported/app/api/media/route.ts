import { ApiRequest as NextRequest } from '@/src/lib/http';
import crypto from 'node:crypto';
import { backendRoute } from '@/src/lib/db/backend-route';
import { readErpState, writeErpState } from '@/src/lib/db/repository';
import { onRuntimeRollback } from '@/src/lib/db/runtime-persistence';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '@/src/lib/supabase/admin';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit } from '@/src/lib/security/crypto-session';
import { getActorSecurityContext, appendImmutableAuditLog, readAdminStore, writeAdminStore } from '@/src/lib/admin/phase4a-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';
import { boundedFormData, processProductImage } from '@/src/lib/media/product-image';
import { MAX_PRODUCT_IMAGE_BYTES } from '@/src/lib/media/product-image-precheck';
import { approveStagedProductMedia } from '@/src/lib/media/product-media-approval';

export const runtime = 'nodejs';

const MEDIA_HEADERS = { 'Cache-Control': 'private, no-store' } as const;
/** Bulk picker limit: one request may carry at most this many images. */
export const MAX_MEDIA_FILES_PER_REQUEST = 12;
/** Whole-body cap: 12 images at the per-file 5 MB ceiling plus form overhead. */
const MAX_MEDIA_REQUEST_BYTES = MAX_MEDIA_FILES_PER_REQUEST * MAX_PRODUCT_IMAGE_BYTES + 1024 * 1024;

type UploadResult = {
  name: string;
  ok: boolean;
  assetId?: string;
  status?: 'pending' | 'approved';
  /** Present once the image is live (auto-approval for super admin uploads). */
  url?: string;
  code?: string;
};

export const GET = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401, headers: MEDIA_HEADERS });
  if (!['super_admin', 'vendor'].includes(actor.roleSlug)) return Response.json({ success: false }, { status: 403, headers: MEDIA_HEADERS });
  const productId = (new URL(request.url).searchParams.get('productId') ?? '').trim();
  if (!productId || productId.length > 100) return Response.json({ success: false }, { status: 400, headers: MEDIA_HEADERS });
  const state = readErpState();
  const product = state.products.find(item => item.productId === productId);
  if (!product || (actor.roleSlug === 'vendor' && actor.vendorId !== product.vendorId)) return Response.json({ success: false }, { status: 404, headers: MEDIA_HEADERS });
  if (!isSupabaseAdminConfigured()) return Response.json({ success: false, code: 'STORAGE_NOT_CONFIGURED' }, { status: 503, headers: MEDIA_HEADERS });
  const pending = (state.mediaAssets ?? []).filter(asset => asset.productId === productId && asset.status === 'pending');
  const bucket = createSupabaseAdminClient().storage.from('product-staging');
  const assets = await Promise.all(pending.map(async asset => {
    const result = await bucket.createSignedUrl(asset.stagingPath, 600);
    return { assetId: asset.assetId, productId: asset.productId, variantId: asset.variantId ?? null, previewUrl: result.data?.signedUrl ?? null };
  }));
  return Response.json({ success: true, assets }, { headers: MEDIA_HEADERS });
});

export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401, headers: MEDIA_HEADERS });
  if (!verifyOriginAndCsrf(request, session).ok || !['super_admin', 'vendor'].includes(actor.roleSlug)) return Response.json({ success: false }, { status: 403, headers: MEDIA_HEADERS });
  if (!checkRateLimit(`media:${actor.userId}`, 20, 60_000).allowed) return Response.json({ success: false }, { status: 429, headers: MEDIA_HEADERS });
  if (!isSupabaseAdminConfigured()) return Response.json({ success: false, code: 'STORAGE_NOT_CONFIGURED' }, { status: 503, headers: MEDIA_HEADERS });
  try {
    const form = await boundedFormData(request, MAX_MEDIA_REQUEST_BYTES);
    const productId = form.get('productId');
    const rawVariantId = form.get('variantId');
    const variantId = typeof rawVariantId === 'string' && rawVariantId.trim() ? rawVariantId.trim() : null;
    const files = form.getAll('file').filter((entry): entry is File => entry instanceof File && entry.size > 0);
    if (typeof productId !== 'string' || !productId.trim() || productId.length > 100 || files.length === 0) {
      return Response.json({ success: false, code: 'INVALID_UPLOAD' }, { status: 400, headers: MEDIA_HEADERS });
    }
    if (variantId && variantId.length > 100) return Response.json({ success: false, code: 'INVALID_UPLOAD' }, { status: 400, headers: MEDIA_HEADERS });
    if (files.length > MAX_MEDIA_FILES_PER_REQUEST) {
      return Response.json({ success: false, code: 'TOO_MANY_FILES', maxFiles: MAX_MEDIA_FILES_PER_REQUEST }, { status: 400, headers: MEDIA_HEADERS });
    }
    const state = readErpState();
    const product = state.products.find(product => product.productId === productId);
    if (!product || (actor.roleSlug === 'vendor' && actor.vendorId !== product.vendorId)) return Response.json({ success: false }, { status: 404, headers: MEDIA_HEADERS });
    if (variantId && !product.variants.some(variant => variant.variantId === variantId)) {
      return Response.json({ success: false, code: 'VARIANT_NOT_FOUND' }, { status: 404, headers: MEDIA_HEADERS });
    }

    // One bad file must never sink the batch: every file is validated, staged and
    // (for super admins) auto-approved independently and reported by name.
    const results: UploadResult[] = [];
    for (const file of files) {
      try {
        const processed = await processProductImage(new Uint8Array(await file.arrayBuffer()), file.name, file.type);
        const hash = crypto.createHash('sha256').update(processed.bytes).digest('hex');
        const duplicate = state.mediaAssets?.find(asset => asset.productId === productId && asset.sha256 === hash);
        if (duplicate) {
          results.push({
            name: file.name, ok: true, assetId: duplicate.assetId, status: duplicate.status,
            ...(duplicate.status === 'approved' && duplicate.publicPath
              ? { url: createSupabaseAdminClient().storage.from('public-catalog-media').getPublicUrl(duplicate.publicPath).data.publicUrl }
              : {}),
          });
          continue;
        }
        const assetId = crypto.randomUUID();
        const stagingPath = `${product.vendorId}/${assetId}.webp`;
        const storage = createSupabaseAdminClient().storage.from('product-staging');
        const uploaded = await storage.upload(stagingPath, processed.bytes, { contentType: 'image/webp', upsert: false });
        if (uploaded.error) throw new Error('STORAGE_UPLOAD_FAILED');
        onRuntimeRollback(() => storage.remove([stagingPath]));
        state.mediaAssets ??= [];
        const asset = { assetId, productId, vendorId: product.vendorId, uploaderId: actor.userId,
          variantId, stagingPath, publicPath: null, status: 'pending' as const, sha256: hash,
          width: processed.width, height: processed.height, createdAt: new Date().toISOString(), approvedBy: null,
        };
        state.mediaAssets.push(asset);
        writeErpState(state);
        const audit = readAdminStore();
        appendImmutableAuditLog(audit, { actorUserId: actor.userId, actorUsername: actor.username, actorRole: actor.roleSlug,
          actionCode: 'PRODUCT_MEDIA_STAGED', targetType: 'product', targetId: productId,
          summaryBn: 'পণ্যের ছবি নিরাপদ যাচাই শেষে অনুমোদনের জন্য জমা হয়েছে।',
          metadata: { assetId, sha256: hash, ...(variantId ? { variantId } : {}) },
        });
        writeAdminStore(audit);

        // A super admin IS the moderator: their own uploads go live in the same request
        // instead of staging a second approval click per image. Vendor uploads stay pending.
        if (actor.roleSlug === 'super_admin') {
          const { url } = await approveStagedProductMedia(actor, state, asset);
          results.push({ name: file.name, ok: true, assetId, status: 'approved', url });
        } else {
          results.push({ name: file.name, ok: true, assetId, status: 'pending' });
        }
      } catch (error) {
        const code = error instanceof Error && ['UPLOAD_TOO_LARGE', 'INVALID_IMAGE', 'INVALID_IMAGE_DIMENSIONS'].includes(error.message) ? error.message : 'UPLOAD_FAILED';
        results.push({ name: file.name, ok: false, code });
      }
    }

    const okCount = results.filter(result => result.ok).length;
    const body: Record<string, unknown> = { success: okCount > 0, results };
    // Single-file callers (and older clients) keep the flat response shape.
    if (results.length === 1) {
      const only = results[0];
      body.assetId = only.assetId;
      body.status = only.status;
      if (only.url) body.url = only.url;
      if (only.code) body.code = only.code;
    }
    return Response.json(body, { status: okCount === 0 ? 422 : 201, headers: MEDIA_HEADERS });
  } catch (error) {
    const code = error instanceof Error && ['UPLOAD_TOO_LARGE', 'INVALID_IMAGE', 'INVALID_IMAGE_DIMENSIONS'].includes(error.message) ? error.message : 'UPLOAD_FAILED';
    return Response.json({ success: false, code }, { status: code === 'UPLOAD_TOO_LARGE' ? 413 : 422, headers: MEDIA_HEADERS });
  }
});
