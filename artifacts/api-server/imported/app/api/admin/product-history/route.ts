// app/api/admin/product-history/route.ts
// GET /api/admin/product-history?productId=...&category=...&variantId=...&q=...
// Admin-only Product 360 A-to-Z History & Financials endpoint with role-based field isolation.

import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import {
  ADMIN_SESSION_COOKIE_NAME,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
} from '@/src/lib/security/crypto-session';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import {
  getProductAdminHistory,
  type ProductHistoryCategory,
} from '@/src/lib/admin/product-history-service';

const VALID_CATEGORIES = new Set<ProductHistoryCategory | 'all'>([
  'all',
  'orders',
  'stock',
  'consignment',
  'returns',
  'pricing',
  'reviews',
  'audit',
]);

export const GET = backendRoute(async function handleGET(req: NextRequest) {
  const rawToken =
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
    extractAdminSessionTokenFromRequest(req);
  const session = verifyAdminSessionToken(rawToken);
  if (!session || session.purpose === 'enrollment') {
    return NextResponse.json(
      {
        authorized: false,
        errorBn: 'অনুগ্রহ করে অ্যাডমিন প্যানেলে লগইন করুন (401 Unauthorized)।',
        errorEn: 'Please sign in to the admin panel (401 Unauthorized).',
      },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const actor = getActorSecurityContext(session.userId);
  if (!actor || session.roleSlug !== actor.roleSlug) {
    return NextResponse.json(
      {
        authorized: false,
        errorBn: 'অ্যাডমিন সেশন যাচাই ব্যর্থ হয়েছে।',
        errorEn: 'Admin session verification failed.',
      },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const url = new URL(req.url);
  const productId = (url.searchParams.get('productId') || '').trim();
  const rawCategory = (url.searchParams.get('category') || 'all').trim() as ProductHistoryCategory | 'all';
  const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'all';
  const variantId = (url.searchParams.get('variantId') || '').trim() || undefined;
  const q = (url.searchParams.get('q') || '').trim() || undefined;
  const rawLimit = Number(url.searchParams.get('limit'));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 250;

  const result = getProductAdminHistory(actor, {
    productId,
    category,
    variantId,
    q,
    limit,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        success: false,
        errorBn: result.errorBn,
        errorEn: result.errorEn,
      },
      { status: result.status, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  return NextResponse.json(
    {
      success: true,
      history: result.data,
    },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
  );
});
