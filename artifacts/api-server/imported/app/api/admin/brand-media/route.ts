import { ApiRequest as NextRequest } from '@/src/lib/http';
import crypto from 'node:crypto';
import { backendRoute } from '@/src/lib/db/backend-route';
import { onRuntimeRollback } from '@/src/lib/db/runtime-persistence';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '@/src/lib/supabase/admin';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit } from '@/src/lib/security/crypto-session';
import { getActorSecurityContext, appendImmutableAuditLog, readAdminStore, writeAdminStore } from '@/src/lib/admin/phase4a-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';
import { boundedFormData, processBrandImage, processCategoryImage, processHeroImage, processProductImage } from '@/src/lib/media/product-image';

export const runtime = 'nodejs';
export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401 });
  if (!verifyOriginAndCsrf(request, session).ok || actor.roleSlug !== 'super_admin') return Response.json({ success: false }, { status: 403 });
  if (!checkRateLimit(`brand-media:${actor.userId}`, 15, 60_000).allowed) return Response.json({ success: false }, { status: 429 });
  if (!isSupabaseAdminConfigured()) return Response.json({ success: false, code: 'STORAGE_NOT_CONFIGURED', errorBn: 'ছবি আপলোডের জন্য স্টোরেজ কনফিগার করুন।', errorEn: 'Configure Storage to upload images, or use an existing image URL.' }, { status: 503 });
  try {
    const form = await boundedFormData(request);
    const file = form.get('file');
    if (!(file instanceof File)) return Response.json({ success: false }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isHero = form.get('purpose') === 'hero';
    const processedHero = isHero ? await processHeroImage(bytes, file.name, file.type) : null;
    const purpose = form.get('purpose');
    const processed = processedHero ?? (purpose === 'logo' || purpose === 'favicon' || purpose === 'album'
      ? await processBrandImage(bytes, file.name, file.type, purpose === 'album' ? 'logo' : purpose)
      : purpose === 'category' ? await processCategoryImage(bytes, file.name, file.type) : await processProductImage(bytes, file.name, file.type));
    const assetId = crypto.randomUUID();
    const path = `brand/${assetId}.webp`;
    const bucket = createSupabaseAdminClient().storage.from('public-catalog-media');
    const uploaded = await bucket.upload(path, processed.bytes, { contentType: 'image/webp', upsert: false });
    if (uploaded.error) throw new Error('STORAGE_UPLOAD_FAILED');
    onRuntimeRollback(() => bucket.remove([path]));
    const audit = readAdminStore();
    appendImmutableAuditLog(audit, { actorUserId: actor.userId, actorUsername: actor.username, actorRole: actor.roleSlug,
      actionCode: 'BRAND_MEDIA_UPLOADED', targetType: 'system', targetId: assetId,
      summaryBn: 'সুপার অ্যাডমিন স্টোরের জন্য যাচাইকৃত ছবি আপলোড করেছেন।', metadata: { path, sha256: crypto.createHash('sha256').update(processed.bytes).digest('hex') } });
    writeAdminStore(audit);
    return Response.json({
      success: true,
      url: bucket.getPublicUrl(path).data.publicUrl,
      width: processed.width,
      height: processed.height,
      ...(processedHero
        ? {
            sourceWidth: processedHero.sourceWidth,
            sourceHeight: processedHero.sourceHeight,
            preferredRatioMatch: processedHero.preferredRatioMatch,
            preferredSizeMatch: processedHero.preferredSizeMatch,
          }
        : {}),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_HERO_DIMENSIONS') return Response.json({ success: false, code: 'INVALID_HERO_DIMENSIONS', errorBn: 'হিরো ছবিটি অবশ্যই আড়াআড়ি (অনুপাত ১.২৫:১ থেকে ২.৭৫:১, আদর্শ ১৬:৯) এবং কমপক্ষে ৮০০ × ৩০০ পিক্সেল হতে হবে।', errorEn: 'Hero images must be landscape (ratio 1.25:1 to 2.75:1, ideal 16:9) and at least 800 × 300 pixels.' }, { status: 422 });
    if (error instanceof Error && error.message === 'STORAGE_UPLOAD_FAILED') return Response.json({ success: false, code: 'STORAGE_UPLOAD_FAILED', errorBn: 'স্টোরেজে ছবি সংরক্ষণ করা যায়নি। স্টোরেজ কনফিগারেশন যাচাই করুন।', errorEn: 'Could not save the image. Check storage configuration.' }, { status: 503 });
    return Response.json({ success: false, code: 'INVALID_IMAGE', errorBn: '৫ এমবির মধ্যে বৈধ JPG, PNG বা WebP ছবি দিন।', errorEn: 'Choose a valid JPG, PNG or WebP image under 5 MB.' }, { status: 422 });
  }
});
