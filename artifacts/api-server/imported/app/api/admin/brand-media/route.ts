import { ApiRequest as NextRequest } from '@/src/lib/http';
import crypto from 'node:crypto';
import { backendRoute } from '@/src/lib/db/backend-route';
import { onRuntimeRollback } from '@/src/lib/db/runtime-persistence';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '@/src/lib/supabase/admin';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit } from '@/src/lib/security/crypto-session';
import { getActorSecurityContext, appendImmutableAuditLog, readAdminStore, writeAdminStore } from '@/src/lib/admin/phase4a-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';
import {
  boundedFormData,
  processBrandImage,
  processCategoryImage,
  processGalleryImage,
  processHeroImage,
  processProductImage,
} from '@/src/lib/media/product-image';
import { removeLocalBrandMedia, saveLocalBrandMedia } from '@/src/lib/media/local-brand-media';

export const runtime = 'nodejs';

export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) return Response.json({ success: false }, { status: 401 });
  if (!verifyOriginAndCsrf(request, session).ok || actor.roleSlug !== 'super_admin') return Response.json({ success: false }, { status: 403 });
  if (!checkRateLimit(`brand-media:${actor.userId}`, 60, 60_000).allowed) return Response.json({ success: false, code: 'RATE_LIMITED', errorBn: 'অল্প সময়ে অনেক ছবি আপলোড হয়েছে। একটু পর আবার চেষ্টা করুন।', errorEn: 'Too many uploads. Please wait a moment and try again.' }, { status: 429 });
  try {
    const form = await boundedFormData(request);
    const file = form.get('file');
    if (!(file instanceof File)) return Response.json({ success: false, code: 'MISSING_FILE', errorBn: 'কোনো ছবি নির্বাচন করা হয়নি।', errorEn: 'No image file was provided.' }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const rawPurpose = typeof form.get('purpose') === 'string' ? String(form.get('purpose')).trim() : 'logo';
    const isHero = rawPurpose === 'hero';
    const processedHero = isHero ? await processHeroImage(bytes, file.name, file.type) : null;
    const processed = processedHero ?? (
      rawPurpose === 'logo' || rawPurpose === 'favicon'
        ? await processBrandImage(bytes, file.name, file.type, rawPurpose)
        : rawPurpose === 'album' || rawPurpose === 'vendor' || rawPurpose === 'story'
          ? await processGalleryImage(bytes, file.name, file.type)
          : rawPurpose === 'category'
            ? await processCategoryImage(bytes, file.name, file.type)
            : await processProductImage(bytes, file.name, file.type)
    );
    const assetId = crypto.randomUUID();
    let publicUrl: string;
    let storedPath: string;
    let storageDriver: 'supabase' | 'local';

    if (isSupabaseAdminConfigured()) {
      storedPath = `brand/${assetId}.webp`;
      const bucket = createSupabaseAdminClient().storage.from('public-catalog-media');
      const uploaded = await bucket.upload(storedPath, processed.bytes, { contentType: 'image/webp', upsert: false });
      if (uploaded.error) throw new Error('STORAGE_UPLOAD_FAILED');
      onRuntimeRollback(() => bucket.remove([storedPath]));
      publicUrl = bucket.getPublicUrl(storedPath).data.publicUrl;
      storageDriver = 'supabase';
    } else {
      publicUrl = await saveLocalBrandMedia(assetId, processed.bytes);
      storedPath = `local/${assetId}.webp`;
      onRuntimeRollback(() => removeLocalBrandMedia(assetId));
      storageDriver = 'local';
    }

    const audit = readAdminStore();
    appendImmutableAuditLog(audit, {
      actorUserId: actor.userId,
      actorUsername: actor.username,
      actorRole: actor.roleSlug,
      actionCode: 'BRAND_MEDIA_UPLOADED',
      targetType: 'system',
      targetId: assetId,
      summaryBn: 'সুপার অ্যাডমিন স্টোরের জন্য যাচাইকৃত ছবি আপলোড করেছেন।',
      metadata: {
        purpose: rawPurpose,
        storageDriver,
        path: storedPath,
        sha256: crypto.createHash('sha256').update(processed.bytes).digest('hex'),
      },
    });
    writeAdminStore(audit);
    return Response.json({
      success: true,
      url: publicUrl,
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
    if (error instanceof Error && error.message === 'INVALID_HERO_DIMENSIONS') return Response.json({ success: false, code: 'INVALID_HERO_DIMENSIONS', errorBn: 'হিরো ছবিটি কমপক্ষে ৩২ × ৩২ পিক্সেলের বৈধ ছবি হতে হবে।', errorEn: 'Hero images must be valid and at least 32 × 32 pixels.' }, { status: 422 });
    if (error instanceof Error && error.message === 'STORAGE_UPLOAD_FAILED') return Response.json({ success: false, code: 'STORAGE_UPLOAD_FAILED', errorBn: 'স্টোরেজে ছবি সংরক্ষণ করা যায়নি। স্টোরেজ কনফিগারেশন যাচাই করুন।', errorEn: 'Could not save the image. Check storage configuration.' }, { status: 503 });
    if (error instanceof Error && error.message === 'UPLOAD_TOO_LARGE') return Response.json({ success: false, code: 'UPLOAD_TOO_LARGE', errorBn: 'ছবির আকার ৫ এমবির কম হতে হবে।', errorEn: 'Image file must be under 5 MB.' }, { status: 413 });
    return Response.json({ success: false, code: 'INVALID_IMAGE', errorBn: '৫ এমবির মধ্যে বৈধ JPG, PNG বা WebP ছবি দিন।', errorEn: 'Choose a valid JPG, PNG or WebP image under 5 MB.' }, { status: 422 });
  }
});
