import { backendRoute } from '@/src/lib/db/backend-route';
// app/api/webhooks/courier/route.ts
// Courier webhook endpoint: authenticated requests still fail closed until provider integration is verified.
// It verifies its legacy HMAC envelope but cannot mutate orders until a
// provider-specific contract and safe order/financial mapping are verified.

import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import {
  isCourierWebhookLiveSyncEnabled,
  recordRejectedCourierWebhookAttempt,
  syncVerifiedCourierWebhookEvent,
  verifyCourierWebhookHmac,
} from '@/src/lib/admin/phase6-service';
import { WEBHOOK_SERVICE_CONTEXT } from '@/src/types/permissions';
import {
  assertJsonBodySize,
  checkRateLimit,
  getClientIpFromRequest,
} from '@/src/lib/security/crypto-session';

const courierWebhookBodySchema = z.object({
  provider: z.enum(['steadfast', 'pathao', 'redx']),
  orderNo: z.string().min(3).max(40),
  consignmentId: z.string().max(64).optional(),
  eventId: z.string().max(128).optional(),
  rawStatus: z.enum([
    'delivered',
    'partial_delivered',
    'returned',
    'cancelled',
    'in_transit',
    'out_for_delivery',
    'hold',
  ]),
  collectedCodPoisha: z.number().int().min(0).optional(),
});

async function handlePOST(req: NextRequest) {
  try {
    const clientIp = getClientIpFromRequest(req);
    const rateLimit = checkRateLimit(
      `courier_webhook:${clientIp}`,
      60,
      60 * 1000
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          errorBn: 'অতিরিক্ত ওয়েবহুক অনুরোধ (429 Too Many Requests)।',
        },
        { status: 429 }
      );
    }

    const rawBody = await req.text();
    const sizeCheck = assertJsonBodySize(rawBody, 64 * 1024);
    if (!sizeCheck.ok) {
      return NextResponse.json(
        { success: false, errorBn: sizeCheck.errorBn },
        { status: 413 }
      );
    }

    const parsedJson = JSON.parse(rawBody) as unknown;
    const validated = courierWebhookBodySchema.safeParse(parsedJson);

    if (!validated.success) {
      return NextResponse.json(
        {
          success: false,
          errorBn: 'ওয়েবহুক পেলোড ফরম্যাট সঠিক নয়।',
        },
        { status: 400 }
      );
    }

    const payload = validated.data;
    const signatureHeader = req.headers.get('x-webhook-signature') ?? '';
    const timestampHeader = req.headers.get('x-webhook-timestamp');

    const secretEnvMap: Record<string, string | undefined> = {
      steadfast: process.env.STEADFAST_WEBHOOK_SECRET,
      pathao: process.env.PATHAO_WEBHOOK_SECRET,
      redx: process.env.REDX_WEBHOOK_SECRET,
    };

    const configuredSecret = secretEnvMap[payload.provider];

    // Fail closed when secret or signature is missing, expired, or invalid.
    const hmacVerification = verifyCourierWebhookHmac({
      rawPayload: rawBody,
      signatureHeader,
      secret: configuredSecret,
      timestampHeader,
      requireSignedTimestamp: true,
    });

    if (!hmacVerification.valid) {
      recordRejectedCourierWebhookAttempt({
        provider: payload.provider,
        orderNo: payload.orderNo,
        rawStatus: payload.rawStatus,
        reasonBn: hmacVerification.reasonBn ?? 'ওয়েবহুক স্বাক্ষর যাচাই ব্যর্থ।',
      });

      const status = hmacVerification.code === 'MISSING_SECRET' ? 503 : 401;
      return NextResponse.json(
        {
          success: false,
          code: hmacVerification.code,
          errorBn: hmacVerification.reasonBn,
        },
        { status }
      );
    }

    // Fail closed unless COURIER_WEBHOOK_SYNC_ENABLED=true is explicitly opted in.
    if (!isCourierWebhookLiveSyncEnabled()) {
      return NextResponse.json(
        {
          success: false,
          code: 'NOT_INTEGRATED',
          errorBn: 'কুরিয়ার ওয়েবহুক সংযোগ চালু নেই।',
          errorEn: 'Courier webhook integration is not available.',
        },
        { status: 503 }
      );
    }

    const synced = syncVerifiedCourierWebhookEvent(WEBHOOK_SERVICE_CONTEXT, {
      provider: payload.provider,
      orderNo: payload.orderNo,
      consignmentId: payload.consignmentId,
      rawStatus: payload.rawStatus,
      collectedCodPoisha: payload.collectedCodPoisha,
      eventId: payload.eventId,
      signatureVerified: true,
      enforceReplayDeduplication: true,
    });

    if (!synced.success) {
      const status =
        synced.code === 'ORDER_NOT_FOUND'
          ? 404
          : synced.code === 'CONSIGNMENT_MISMATCH' || synced.code === 'TERMINAL_STATUS_CONFLICT'
            ? 409
            : 400;
      return NextResponse.json(synced, { status });
    }

    return NextResponse.json(synced, { status: 200 });
  } catch {
    return NextResponse.json(
      {
        success: false,
        errorBn: 'কুরিয়ার ওয়েবহুক প্রসেসিংয়ে ত্রুটি ঘটেছে।',
      },
      { status: 500 }
    );
  }
}

export const POST = backendRoute(handlePOST, { commitAuthFailure: true });
