import { ApiRequest as NextRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { readErpState } from '@/src/lib/db/repository';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '@/src/lib/supabase/admin';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf } from '@/src/lib/security/crypto-session';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';
import { approveStagedProductMedia } from '@/src/lib/media/product-media-approval';

type Context = { params: Promise<{ assetId: string }> };

const MEDIA_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

export const GET = backendRoute(async (request: NextRequest, context: Context) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401, headers: MEDIA_HEADERS });
  const { assetId: rawAssetId } = await context.params;
  const assetId = (rawAssetId ?? '').trim();
  if (!assetId || assetId.length > 100) return Response.json({ success: false }, { status: 400, headers: MEDIA_HEADERS });
  const asset = readErpState().mediaAssets?.find(asset => asset.assetId === assetId);
  if (!asset || (actor.roleSlug !== 'super_admin' && (actor.roleSlug !== 'vendor' || actor.vendorId !== asset.vendorId))) {
    return Response.json({ success: false }, { status: 404, headers: MEDIA_HEADERS });
  }
  if (!isSupabaseAdminConfigured()) return Response.json({ success: false, code: 'STORAGE_NOT_CONFIGURED' }, { status: 503, headers: MEDIA_HEADERS });
  const result = await createSupabaseAdminClient().storage.from('product-staging').createSignedUrl(asset.stagingPath, 600);
  if (result.error) return Response.json({ success: false }, { status: 503, headers: MEDIA_HEADERS });
  return Response.json({ success: true, assetId, status: asset.status, previewUrl: result.data.signedUrl }, { headers: MEDIA_HEADERS });
});

export const POST = backendRoute(async (request: NextRequest, context: Context) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401, headers: MEDIA_HEADERS });
  if (actor.roleSlug !== 'super_admin' || !verifyOriginAndCsrf(request, session).ok) return Response.json({ success: false }, { status: 403, headers: MEDIA_HEADERS });
  const { assetId: rawAssetId } = await context.params;
  const assetId = (rawAssetId ?? '').trim();
  if (!assetId || assetId.length > 100) return Response.json({ success: false }, { status: 400, headers: MEDIA_HEADERS });
  const state = readErpState();
  const asset = state.mediaAssets?.find(asset => asset.assetId === assetId);
  const product = asset && state.products.find(product => product.productId === asset.productId && product.vendorId === asset.vendorId);
  if (!asset || !product) return Response.json({ success: false }, { status: 404, headers: MEDIA_HEADERS });
  if (!isSupabaseAdminConfigured()) return Response.json({ success: false, code: 'STORAGE_NOT_CONFIGURED' }, { status: 503, headers: MEDIA_HEADERS });
  // Re-approving an already-live asset is a no-op: return its URL without
  // duplicating storage writes, cover changes or audit rows.
  if (asset.status === 'approved' && asset.publicPath) {
    const url = createSupabaseAdminClient().storage.from('public-catalog-media').getPublicUrl(asset.publicPath).data.publicUrl;
    return Response.json({ success: true, assetId, url }, { headers: MEDIA_HEADERS });
  }
  try {
    const { url } = await approveStagedProductMedia(actor, state, asset);
    return Response.json({ success: true, assetId, url }, { headers: MEDIA_HEADERS });
  } catch {
    return Response.json({ success: false }, { status: 503, headers: MEDIA_HEADERS });
  }
});
