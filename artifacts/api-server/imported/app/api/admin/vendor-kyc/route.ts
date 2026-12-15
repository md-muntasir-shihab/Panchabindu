import { z } from 'zod';
import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit } from '@/src/lib/security/crypto-session';
import {
  auditKyc,
  findOwnKycRecord,
  isKycReferenceRecord,
  KYC_DOCUMENT_CATEGORIES,
  listKycRecords,
  privateKycStorage,
  recordKycReferenceByAdmin,
  reviewKycRecord,
} from '@/src/lib/vendor/vendor-kyc';

function authorized(req: ApiRequest) {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(req));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  return session && actor && actor.roleSlug === 'super_admin' && session.roleSlug === actor.roleSlug && canAccessAdminWorkspace(actor) ? { actor, session } : null;
}
export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorized(req); if (!auth) return Response.json({ success: false }, { status: 403 });
  const id = new URL(req.url).searchParams.get('documentId');
  if (!id) return Response.json({ success: true, documents: listKycRecords(auth.actor) });
  const doc = findOwnKycRecord(auth.actor, id);
  if (!doc) return Response.json({ success: false }, { status: 404 });
  // Admin-recorded references carry no object in storage; the reference text is already in
  // the list payload, so asking for a "file" must fail loudly instead of 503-ing on Supabase.
  if (isKycReferenceRecord(doc)) return Response.json({ success: false, code: 'REFERENCE_ONLY' }, { status: 400 });
  if (!checkRateLimit(`kyc_read:${auth.actor.userId}`, 30, 60_000).allowed) return Response.json({ success: false }, { status: 429 });
  try {
    const bucket = await privateKycStorage(); const result = await bucket.download(doc.storagePath);
    if (result.error || !result.data) return Response.json({ success: false, code: 'DOCUMENT_UNAVAILABLE' }, { status: 503 });
    auditKyc(auth.actor, 'ADMIN_KYC_VIEWED', doc.documentId);
    const mimeRaw = (result.data.type || '').toLowerCase().split(';')[0]!.trim();
    const extLower = doc.storagePath.toLowerCase();
    const [contentType, ext] =
      mimeRaw === 'application/pdf' || extLower.endsWith('.pdf')
        ? ['application/pdf', 'pdf']
        : mimeRaw === 'image/jpeg' || extLower.endsWith('.jpg') || extLower.endsWith('.jpeg')
          ? ['image/jpeg', 'jpg']
          : mimeRaw === 'image/png' || extLower.endsWith('.png')
            ? ['image/png', 'png']
            : mimeRaw === 'image/webp' || extLower.endsWith('.webp')
              ? ['image/webp', 'webp']
              : ['application/octet-stream', 'bin'];
    return new Response(await result.data.arrayBuffer(), { headers: { 'Content-Type': contentType, 'Content-Disposition': `attachment; filename="document.${ext}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' } });
  } catch { return Response.json({ success: false, code: 'PRIVATE_STORAGE_UNAVAILABLE' }, { status: 503 }); }
});
const reviewSchema = z.object({
  documentId: z.string().uuid(),
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(400),
}).strict().refine(x => x.decision !== 'rejected' || x.note.length >= 3);
/**
 * Recording a document reference is the primary admin path: the vendor uploads nothing.
 * The admin verifies the physical paper and logs what was checked, which is enough for the
 * onboarding file and keeps scanned IDs out of storage.
 */
const referenceSchema = z.object({
  vendorId: z.string().min(1).max(64),
  category: z.enum(KYC_DOCUMENT_CATEGORIES),
  reference: z.string().trim().min(4).max(120),
  note: z.string().trim().max(400).optional(),
}).strict();
export const POST = backendRoute(async (req: ApiRequest) => {
  const auth = authorized(req); if (!auth || !verifyOriginAndCsrf(req, auth.session).ok) return Response.json({ success: false }, { status: 403 });
  if (!checkRateLimit(`kyc_review:${auth.actor.userId}`, 30, 60_000).allowed) return Response.json({ success: false }, { status: 429 });
  let body: unknown; try { body = await req.json(); } catch { return Response.json({ success: false }, { status: 400 }); }
  // One endpoint, two payload shapes: a `vendorId` means "record a reference for this vendor";
  // otherwise it is a review of an existing record. Keeping both here avoids a parallel route.
  if (body && typeof body === 'object' && 'vendorId' in body) {
    const ref = referenceSchema.safeParse(body);
    if (!ref.success) return Response.json({ success: false, errorBn: 'নথির ধরন ও রেফারেন্স নম্বর সঠিকভাবে দিন।' }, { status: 400 });
    const result = recordKycReferenceByAdmin(auth.actor, {
      vendorId: ref.data.vendorId,
      category: ref.data.category,
      reference: ref.data.reference,
      noteBn: ref.data.note,
    });
    return result.success
      ? Response.json({ success: true, documentId: result.documentId }, { status: 201 })
      : Response.json({ success: false, errorBn: result.errorBn }, { status: 400 });
  }
  const parsed = reviewSchema.safeParse(body); if (!parsed.success) return Response.json({ success: false, errorBn: 'প্রত্যাখ্যানের কারণসহ সঠিক তথ্য দিন।' }, { status: 400 });
  return reviewKycRecord(auth.actor, parsed.data.documentId, parsed.data.decision, parsed.data.note) ? Response.json({ success: true }) : Response.json({ success: false, errorBn: 'অপেক্ষমাণ নথি পাওয়া যায়নি।' }, { status: 404 });
});
