// Shared approval step for staged product media. Used by the single-asset
// moderation endpoint and by the bulk upload route when the uploader is a
// super admin (their own uploads do not need a second moderation click).
import { onRuntimeRollback } from '../db/runtime-persistence';
import type { ErpPersistentState } from '../db/repository';
import { writeErpState } from '../db/repository';
import { appendImmutableAuditLog, readAdminStore, writeAdminStore } from '../admin/phase4a-service';
import { createSupabaseAdminClient } from '../supabase/admin';
import { prioritizeApprovedImage } from './product-gallery';

type MediaAssetRecord = NonNullable<ErpPersistentState['mediaAssets']>[number];

/**
 * Move a staged asset to the public bucket, mark it approved and attach the URL:
 * - variant-targeted uploads replace that variant's image and join the gallery
 *   without taking over the product cover;
 * - gallery uploads become the product cover (existing behaviour).
 * Returns the public URL. Throws on any storage failure; state stays untouched.
 */
export async function approveStagedProductMedia(
  actor: { userId: string; username: string; roleSlug: string },
  state: ErpPersistentState,
  asset: MediaAssetRecord
): Promise<{ url: string }> {
  const product = state.products.find(
    item => item.productId === asset.productId && item.vendorId === asset.vendorId
  );
  if (!product) throw new Error('MEDIA_PRODUCT_NOT_FOUND');

  const storage = createSupabaseAdminClient().storage;
  if (!(asset.status === 'approved' && asset.publicPath)) {
    const source = await storage.from('product-staging').download(asset.stagingPath);
    if (source.error) throw new Error('MEDIA_STAGING_DOWNLOAD_FAILED');
    const publicPath = `${asset.vendorId}/${asset.assetId}.webp`;
    const result = await storage
      .from('public-catalog-media')
      .upload(publicPath, source.data, { contentType: 'image/webp', upsert: false });
    if (result.error) throw new Error('MEDIA_PUBLIC_UPLOAD_FAILED');
    onRuntimeRollback(() => storage.from('public-catalog-media').remove([publicPath]));
    asset.publicPath = publicPath;
    asset.status = 'approved';
    asset.approvedBy = actor.userId;
  }
  const url = storage.from('public-catalog-media').getPublicUrl(asset.publicPath!).data.publicUrl;

  if (asset.variantId) {
    const variant = product.variants.find(item => item.variantId === asset.variantId);
    if (!variant) throw new Error('MEDIA_VARIANT_NOT_FOUND');
    variant.imageUrl = url;
    // Keep the gallery complete without letting a variant shot hijack the cover.
    if (!product.images.includes(url)) product.images.push(url);
  } else {
    // The newly approved image must be visible as the product card cover.
    product.images = prioritizeApprovedImage(product.images, url);
  }
  writeErpState(state);

  const audit = readAdminStore();
  appendImmutableAuditLog(audit, {
    actorUserId: actor.userId,
    actorUsername: actor.username,
    actorRole: actor.roleSlug,
    actionCode: 'PRODUCT_MEDIA_APPROVED',
    targetType: 'product',
    targetId: product.productId,
    summaryBn: 'পণ্যের ছবি পর্যালোচনা শেষে প্রকাশের অনুমোদন দেওয়া হয়েছে।',
    metadata: { assetId: asset.assetId, ...(asset.variantId ? { variantId: asset.variantId } : {}) },
  });
  writeAdminStore(audit);
  return { url };
}
