import { backendRoute } from '@/src/lib/db/backend-route';
// app/api/orders/track/[secureToken]/route.ts
// Public Order Tracking API Endpoint (Phase 1 Hardened — Section 4.5 & 21.1)
// Enforces:
//   - Cryptographically random secureTrackingToken required (blocks sequential ORD-... enumeration)
//   - Zero-leak DTO (never exposes streetAddress, landmark, unmasked phone, raw TrxID, vendor identities, or costs)
//   - Rate limiting per IP

import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { getPublicOrderTrackingByToken } from '@/src/lib/db/repository';
import {
  checkRateLimit,
  getClientIpFromRequest,
} from '@/src/lib/security/crypto-session';
import { cryptoRandomBase36 } from '@/src/lib/security/secure-id';

function createRequestId(): string {
  return `req_${Date.now()}_${cryptoRandomBase36(6)}`;
}

async function handleGET(
  req: NextRequest,
  { params }: { params: Promise<{ secureToken: string }> }
) {
  const requestId = createRequestId();
  const clientIp = getClientIpFromRequest(req);
  const rateLimit = checkRateLimit(
    `public_order_track:${clientIp}`,
    30,
    60 * 1000
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'অতিরিক্ত ট্র্যাকিং অনুরোধ। কিছুক্ষণ পর আবার চেষ্টা করুন।',
          field_errors: {},
        },
        request_id: requestId,
      },
      { status: 429 }
    );
  }

  const { secureToken } = await params;
  let cleanToken: string;
  try {
    cleanToken = decodeURIComponent(secureToken || '').trim();
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'INVALID_TOKEN',
          message: 'অর্ডার ট্র্যাকিং সিকিউর টোকেনটি বৈধ নয়।',
          field_errors: {},
        },
        request_id: requestId,
      },
      { status: 400 }
    );
  }

  if (!cleanToken) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MISSING_TOKEN',
          message: 'অর্ডার ট্র্যাকিং সিকিউর টোকেন প্রদান করুন।',
          field_errors: {},
        },
        request_id: requestId,
      },
      { status: 400 }
    );
  }

  const result = getPublicOrderTrackingByToken(cleanToken);
  if (!result.allowed || !result.order) {
    const status =
      result.code === 'SEQUENTIAL_ORDER_NO_FORBIDDEN'
        ? 403
        : result.code === 'INVALID_TOKEN'
        ? 400
        : result.code === 'TOKEN_EXPIRED'
        ? 410
        : 404;

    return NextResponse.json(
      {
        success: false,
        error: {
          code: result.code ?? 'ORDER_NOT_FOUND',
          message:
            result.errorBn ??
            'এই ট্র্যাকিং টোকেন দিয়ে কোনো অর্ডার খুঁজে পাওয়া যায়নি।',
          field_errors: {},
        },
        request_id: requestId,
      },
      { status }
    );
  }

  const tracking = result.order;
  return NextResponse.json({
    success: true,
    data: {
      currency: 'BDT',
      order: {
        ...tracking,
        subtotal_paisa: String(tracking.subtotalPoisha),
        discount_paisa: String(tracking.discountPoisha),
        delivery_charge_paisa: String(tracking.deliveryChargePoisha),
        total_payable_paisa: String(tracking.totalPayablePoisha),
      },
    },
    request_id: requestId,
  });
}

export const GET = backendRoute(handleGET);
