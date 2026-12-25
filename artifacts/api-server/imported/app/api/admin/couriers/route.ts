import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import {
  checkRateLimit,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import { canAccessAdminWorkspace, hasModulePermission } from '@/src/types/permissions';
import { backendRoute } from '@/src/lib/db/backend-route';
import {
  autoBookOrderWithCourier,
  listCourierProvidersPublic,
  listCourierWebhookLogs,
  rotateCourierWebhookSecret,
  syncCourierOrdersStatus,
  testCourierProviderConnection,
  upsertCourierProvider,
} from '@/src/lib/courier/courier-registry-service';
import { hasValidCourierEncryptionKey } from '@/src/lib/courier/courier-crypto';

export const dynamic = 'force-dynamic';

const UpsertProviderSchema = z.object({
  action: z.literal('upsert_provider'),
  slug: z.string().trim().min(2).max(49),
  name: z.string().trim().min(1).max(80).optional(),
  nameBn: z.string().trim().min(1).max(80).optional(),
  mode: z.enum(['api', 'manual']).optional(),
  adapterType: z
    .enum(['pathao', 'steadfast', 'redx', 'carrybee', 'paperfly', 'ecourier', 'manual'])
    .optional(),
  environment: z.enum(['sandbox', 'production']).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  credentials: z.record(z.string(), z.string().max(4000).optional()).optional(),
  clearCredentials: z.boolean().optional(),
  webhookSecret: z.string().max(500).optional(),
  defaultCodFeePercent: z.number().min(0).max(100).optional(),
  defaultDeliveryChargePoisha: z.number().int().min(0).max(10_000_000).optional(),
  trackingUrlTemplate: z.string().max(300).nullable().optional(),
  csvExportFormat: z.string().trim().max(40).optional(),
  settings: z
    .object({
      autoBookOnOutForDelivery: z.boolean().optional(),
      defaultStoreId: z.string().max(120).nullable().optional(),
      defaultItemType: z.number().int().min(1).max(10).nullable().optional(),
      defaultDeliveryType: z.number().int().min(1).max(100).nullable().optional(),
      defaultPackageCode: z.string().max(60).nullable().optional(),
    })
    .optional(),
});

const RotateWebhookSecretSchema = z.object({
  action: z.literal('rotate_webhook_secret'),
  slug: z.string().trim().min(2).max(49),
});

const TestConnectionSchema = z.object({
  action: z.literal('test_connection'),
  slug: z.string().trim().min(2).max(49),
});

const BookOrderSchema = z.object({
  action: z.literal('book_order'),
  orderNo: z.string().trim().min(3).max(64),
  courierSlug: z.string().trim().min(2).max(49).optional(),
  advanceToOutForDelivery: z.boolean().optional(),
});

const SyncStatusSchema = z.object({
  action: z.literal('sync_status'),
  orderNos: z.array(z.string().trim().min(3).max(64)).max(50).optional(),
});

const CourierHubPostSchema = z.discriminatedUnion('action', [
  UpsertProviderSchema,
  RotateWebhookSecretSchema,
  TestConnectionSchema,
  BookOrderSchema,
  SyncStatusSchema,
]);

function authenticateAdmin(request: NextRequest) {
  const token = extractAdminSessionTokenFromRequest(request);
  const session = verifyAdminSessionToken(token);
  if (!session || !session.userId) return null;
  const ctx = getActorSecurityContext(session.userId);
  if (!ctx || !canAccessAdminWorkspace(ctx)) return null;
  return ctx;
}

async function handleGET(request: NextRequest) {
  const ctx = authenticateAdmin(request);
  if (!ctx) {
    return NextResponse.json(
      { success: false, errorBn: 'অ্যাডমিন সেশন যাচাই হয়নি।', errorEn: 'Unauthorized.' },
      { status: 401 }
    );
  }
  if (
    ctx.roleSlug !== 'super_admin' &&
    !hasModulePermission(ctx, 'couriers', 'read') &&
    !hasModulePermission(ctx, 'orders', 'read')
  ) {
    return NextResponse.json(
      { success: false, errorBn: 'কুরিয়ার হাব দেখার অনুমতি নেই।', errorEn: 'Forbidden.' },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const providerSlug = url.searchParams.get('providerSlug')?.trim() || undefined;
  const limitParam = Number(url.searchParams.get('limit') || '50');
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : 50;

  return NextResponse.json({
    success: true,
    hasEncryptionKey: hasValidCourierEncryptionKey(),
    providers: listCourierProvidersPublic(),
    webhookLogs: ctx.roleSlug === 'super_admin' ? listCourierWebhookLogs({ providerSlug, limit }) : [],
  });
}

async function handlePOST(request: NextRequest) {
  const csrf = verifyOriginAndCsrf(request);
  if (!csrf.ok) {
    return NextResponse.json(
      { success: false, code: 'CSRF_FAILED', errorBn: csrf.errorBn ?? 'নিরাপত্তা যাচাই ব্যর্থ।' },
      { status: 403 }
    );
  }

  const ctx = authenticateAdmin(request);
  if (!ctx) {
    return NextResponse.json(
      { success: false, errorBn: 'অ্যাডমিন সেশন যাচাই হয়নি।', errorEn: 'Unauthorized.' },
      { status: 401 }
    );
  }

    const rate = checkRateLimit(`admin-couriers:${ctx.userId}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, code: 'RATE_LIMITED', errorBn: 'অতিরিক্ত অনুরোধ, কিছুক্ষণ পর চেষ্টা করুন।' },
        { status: 429 }
      );
    }

    let rawJson: unknown;
    try {
      rawJson = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, code: 'INVALID_JSON', errorBn: 'সঠিক JSON পেলোড পাঠান।' },
        { status: 400 }
      );
    }

    const parsed = CourierHubPostSchema.safeParse(rawJson);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: 'VALIDATION_ERROR',
          errorBn: 'অবৈধ ইনপুট ডেটা।',
          issues: parsed.error.issues.slice(0, 5),
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    if (payload.action === 'upsert_provider') {
      const res = await upsertCourierProvider(ctx, payload);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.action === 'rotate_webhook_secret') {
      const res = await rotateCourierWebhookSecret(ctx, payload.slug);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.action === 'test_connection') {
      const res = await testCourierProviderConnection(ctx, payload.slug);
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.action === 'book_order') {
      const res = await autoBookOrderWithCourier(ctx, payload.orderNo, {
        courierSlug: payload.courierSlug,
        advanceToOutForDelivery: payload.advanceToOutForDelivery,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    if (payload.action === 'sync_status') {
      const res = await syncCourierOrdersStatus(ctx, {
        orderNos: payload.orderNos,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 403 });
    }

  return NextResponse.json({ success: false, errorBn: 'অজানা অপারেশন।' }, { status: 400 });
}

export const GET = backendRoute(handleGET);
export const POST = backendRoute(handlePOST);
