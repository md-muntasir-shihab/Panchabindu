import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { readErpState } from '@/src/lib/db/repository';
import { backendRoute } from '@/src/lib/db/backend-route';
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  checkRateLimit,
  isAuthBypassEnabled,
  verifyCustomerSessionToken,
} from '@/src/lib/security/crypto-session';
import { buildCustomerInvoicePdf } from '@/src/lib/admin/print-v2-service';

/**
 * The signed-in customer downloads their own invoice (Page 1 only).
 *
 * Ownership is proved here, on the server, from the session cookie. A missing order and an
 * order that belongs to someone else return the same 404 so the route cannot be used to probe
 * which order numbers exist.
 */

const PDF_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
} as const;

export const dynamic = 'force-dynamic';

async function handleGET(
  request: NextRequest,
  context: { params: Promise<{ orderNo: string }> },
): Promise<Response> {
  const session = verifyCustomerSessionToken(
    request.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value,
  );
  if (!session) {
    return NextResponse.json(
      { success: false, errorBn: 'ইনভয়েস ডাউনলোড করতে অ্যাকাউন্টে লগইন করুন।', errorEn: 'Sign in to download your invoice.' },
      { status: 401, headers: PDF_HEADERS },
    );
  }

  const limit = checkRateLimit(`customer-invoice:${session.sessionId}`, 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { success: false, errorBn: 'অনেকবার অনুরোধ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।', errorEn: 'Too many requests. Please try again shortly.' },
      { status: 429, headers: { ...PDF_HEADERS, 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  const { orderNo: rawOrderNo } = await context.params;
  const orderNo = (rawOrderNo ?? '').trim().toUpperCase();
  if (!orderNo || orderNo.length > 64) {
    return NextResponse.json(
      { success: false, errorBn: 'অর্ডারটি পাওয়া যায়নি।', errorEn: 'Order not found.' },
      { status: 404, headers: PDF_HEADERS },
    );
  }

  const order = readErpState().orders.find((entry) => entry.orderNo.toUpperCase() === orderNo);
  // A phone entered at registration is not proof of ownership. Guest orders and
  // orders linked to another account cannot be claimed by matching the phone.
  // In local isolated preview bypass mode, mirror getAuthenticatedCustomerOrders so every
  // order shown in the preview account list remains downloadable.
  const isBypass = isAuthBypassEnabled() && session.sessionId === 'bypass-customer-session';
  const owned =
    !!order &&
    (isBypass
      ? order.customerId === session.customerId || order.customerPhone === session.phone || !order.customerId
      : Boolean(session.customerId) && order.customerId === session.customerId);
  if (!order || !owned) {
    return NextResponse.json(
      { success: false, errorBn: 'অর্ডারটি পাওয়া যায়নি।', errorEn: 'Order not found.' },
      { status: 404, headers: PDF_HEADERS },
    );
  }

  try {
    const built = await buildCustomerInvoicePdf(order.orderNo);
    return new Response(new Uint8Array(built.bytes), {
      status: 200,
      headers: {
        ...PDF_HEADERS,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${built.fileName}"`,
        'X-PB-Sha256': built.sha256,
      },
    });
  } catch (error) {
    console.error('[customer-invoice]', error instanceof Error ? error.message : 'PDF_BUILD_FAILED');
    return NextResponse.json(
      { success: false, errorBn: 'ইনভয়েস তৈরি করা যায়নি। পরে আবার চেষ্টা করুন।', errorEn: 'Could not generate invoice. Please try again shortly.' },
      { status: 500, headers: PDF_HEADERS },
    );
  }
}

export const GET = backendRoute(handleGET);
