import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { authenticateVendorRequest } from '@/src/lib/vendor/vendor-auth';
import { auditKyc, findOwnKycRecord, isKycReferenceRecord, listKycRecords, privateKycStorage } from '@/src/lib/vendor/vendor-kyc';
import { checkRateLimit } from '@/src/lib/security/crypto-session';

/**
 * Read-only by design.
 *
 * The vendor portal no longer uploads KYC documents — the admin records the verification
 * reference from the vendors panel (`POST /api/admin/vendor-kyc`). Keeping only GET here means
 * there is exactly one way a KYC record comes into existence, so the two flows cannot disagree
 * about what "verified" means.
 */
export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authenticateVendorRequest(req);
  if (!auth.ok) return Response.json({ success: false, errorBn: auth.errorBn }, { status: auth.status });
  const id = new URL(req.url).searchParams.get('documentId');
  if (!id) return Response.json({ success: true, documents: listKycRecords(auth.actor) });
  const doc = findOwnKycRecord(auth.actor, id);
  if (!doc) return Response.json({ success: false }, { status: 404 });
  if (isKycReferenceRecord(doc)) return Response.json({ success: false, code: 'REFERENCE_ONLY' }, { status: 400 });
  if (!checkRateLimit(`kyc_read:${auth.actor.userId}`, 30, 60_000).allowed) return Response.json({ success: false }, { status: 429 });
  try {
    const bucket = await privateKycStorage(); const result = await bucket.download(doc.storagePath);
    if (result.error || !result.data) return Response.json({ success: false, code: 'DOCUMENT_UNAVAILABLE' }, { status: 503 });
    auditKyc(auth.actor, 'VENDOR_KYC_VIEWED', doc.documentId);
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
