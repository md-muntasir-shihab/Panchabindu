import { ApiRequest as NextRequest } from '@/src/lib/http';
import { z } from 'zod';
import { backendRoute } from '@/src/lib/db/backend-route';
import { extractAdminSessionTokenFromRequest, verifyAdminSessionToken, verifyOriginAndCsrf, checkRateLimit } from '@/src/lib/security/crypto-session';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { isFirstLoginGateCleared } from '@/src/types/permissions';
import { CATALOG_IMPORT_COLUMNS, commitCatalogImport, planCatalogImport } from '@/src/lib/media/catalog-import';

const CATALOG_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

function hasAsciiControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const schema = z
  .object({
    mode: z.enum(['preview', 'commit']),
    csv: z.string().max(256 * 1024),
    previewHash: z.string().length(64).regex(/^[a-f0-9]+$/i).optional(),
    mapping: z
      .record(
        z.string().trim().max(64).refine((k) => !hasAsciiControlChars(k)),
        z.string().trim().max(120).refine((v) => !hasAsciiControlChars(v))
      )
      .optional(),
  })
  .strict();

export const POST = backendRoute(async (request: NextRequest) => {
  const session = verifyAdminSessionToken(extractAdminSessionTokenFromRequest(request));
  const actor = session && session.purpose !== 'enrollment' ? getActorSecurityContext(session.userId) : null;
  if (!actor || actor.roleSlug !== session?.roleSlug || !isFirstLoginGateCleared(actor)) {
    return Response.json({ success: false }, { status: 401, headers: CATALOG_HEADERS });
  }
  if (actor.roleSlug !== 'super_admin' || !verifyOriginAndCsrf(request, session).ok) {
    return Response.json({ success: false }, { status: 403, headers: CATALOG_HEADERS });
  }
  if (!checkRateLimit(`catalog-import:${actor.userId}`, 10, 60_000).allowed) {
    return Response.json({ success: false }, { status: 429, headers: CATALOG_HEADERS });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 300 * 1024) {
    return Response.json({ success: false }, { status: 413, headers: CATALOG_HEADERS });
  }
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(raw);
  } catch {
    return Response.json(
      { success: false, code: 'INVALID_JSON', errorBn: 'অনুরোধের ফরম্যাট সঠিক নয়।', errorEn: 'Invalid JSON request payload.' },
      { status: 400, headers: CATALOG_HEADERS }
    );
  }
  const parsedBody = schema.safeParse(rawJson);
  if (!parsedBody.success) {
    return Response.json(
      { success: false, code: 'INVALID_IMPORT_REQUEST', errorBn: 'আমদানি অনুরোধের তথ্য সঠিক নয়।', errorEn: 'Invalid catalog import request.' },
      { status: 400, headers: CATALOG_HEADERS }
    );
  }
  const body = parsedBody.data;
  try {
    if (body.mode === 'commit') {
      return Response.json(commitCatalogImport(actor, body.csv, body.previewHash ?? '', body.mapping), { headers: CATALOG_HEADERS });
    }
    const plan = planCatalogImport(body.csv, actor.userId, body.mapping);
    return Response.json(
      {
        success: true,
        columns: CATALOG_IMPORT_COLUMNS,
        previewHash: plan.previewHash,
        errors: plan.errors,
        rowCount: plan.rowCount,
        items: plan.items.map((item) => ({ nameBn: item.nameBn, nameEn: item.nameEn, sku: item.variants[0].publicSku, status: 'draft' })),
      },
      { headers: CATALOG_HEADERS }
    );
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_CSV';
    return Response.json(
      { success: false, code, errorBn: 'সিএসভি যাচাই করে আবার প্রিভিউ দেখুন।', errorEn: 'Check the CSV and review a fresh preview.' },
      { status: 422, headers: CATALOG_HEADERS }
    );
  }
});
