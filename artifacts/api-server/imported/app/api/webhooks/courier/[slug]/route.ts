import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { checkRateLimit } from '@/src/lib/security/crypto-session';
import { withRuntimePersistence } from '@/src/lib/db/runtime-persistence';
import { processDynamicCourierWebhook } from '@/src/lib/courier/courier-registry-service';

export const dynamic = 'force-dynamic';

const MAX_WEBHOOK_BYTES = 128 * 1024;

function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug?: string }> }
) {
  const { slug } = await context.params;
  const providerSlug = (slug ?? '').trim().toLowerCase();
  if (!providerSlug) {
    return NextResponse.json(
      { success: false, code: 'MISSING_PROVIDER_SLUG' },
      { status: 400 }
    );
  }

  return withRuntimePersistence(async () => {
    const ip = extractClientIp(request);
    const rate = checkRateLimit(`courier-webhook:${providerSlug}:${ip}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, code: 'RATE_LIMITED' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(1, rate.retryAfterSeconds)) },
        }
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BYTES) {
      return NextResponse.json(
        { success: false, code: 'PAYLOAD_TOO_LARGE' },
        { status: 413 }
      );
    }

    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    const queryParams: Record<string, string> = {};
    try {
      const parsedUrl = new URL(request.url);
      parsedUrl.searchParams.forEach((value, key) => {
        queryParams[key] = value;
      });
    } catch {
      // ignore malformed URL
    }

    const result = await processDynamicCourierWebhook({
      providerSlug,
      rawBody,
      headers,
      queryParams,
    });

    return NextResponse.json(result.body, {
      status: result.httpStatus,
      headers: result.responseHeaders,
    });
  });
}
