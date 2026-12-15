import { withRuntimePersistence, readRuntimeDocument } from './runtime-persistence';
import { drainPostResponseTasks } from '../notifications/post-response-tasks';
import { dispatchDueOwnerAlerts } from '../notifications/owner-notification-worker';
import { uiText } from '../i18n/ui-text';
import { ApiRequest as NextRequest } from '@/src/lib/http';

const BANGLA_TEXT = /[\u0980-\u09ff]/;

const STATUS_FAILURE_MESSAGES: Record<number, string> = {
  400: 'The request could not be processed. Please check the submitted details and try again.',
  401: 'Please log in again to continue.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested record was not found.',
  409: 'The record changed in the meantime. Refresh and try again.',
  413: 'The request is too large.',
  422: 'Please check the submitted details and try again.',
  429: 'Too many attempts. Please wait a moment and try again.',
};

// Every API error is written in Bangla first; when the message has no English translation yet,
// answer with the failure class (never one blanket sentence that hides auth and permission errors).
function englishMessage(text: string, status: number): string {
  const translated = uiText(text, 'en');
  if (!BANGLA_TEXT.test(translated)) return translated;
  if (status >= 500) return 'The service is unavailable right now. Please try again shortly.';
  if (status < 400) return 'Your request was completed.';
  return STATUS_FAILURE_MESSAGES[status] ?? 'Please check the request details and try again.';
}

function localizedResponse(response: Response, request: unknown): Promise<Response> {
  if (!response.headers.get('content-type')?.includes('application/json')) return Promise.resolve(response);
  const locale = request instanceof Request && request.headers.get('accept-language')?.toLowerCase().startsWith('en') ? 'en' : 'bn';
  return response.clone().json().then(body => {
    const decorate = (value: unknown): void => {
      if (Array.isArray(value)) { value.forEach(decorate); return; }
      if (!value || typeof value !== 'object') return;
      const record = value as Record<string, unknown>;
      const effectiveStatus =
        (record.success === false || record.ok === false) && response.status < 400
          ? 400
          : response.status;
      for (const stem of ['error', 'message']) {
        const original = record[`${stem}Bn`];
        if (typeof original === 'string') {
          const explicit = record[`${stem}En`];
          record[`${stem}En`] = englishMessage(typeof explicit === 'string' && explicit ? explicit : original, effectiveStatus);
        }
      }
      if (typeof record.message === 'string') {
        record.message = locale === 'en' ? englishMessage(record.message, effectiveStatus) : uiText(record.message, 'bn');
      }
      Object.values(record).forEach(decorate);
    };
    decorate(body);
    if (response.status >= 400 && body && typeof body === 'object' && !Array.isArray(body)) {
      const record = body as Record<string, unknown>;
      if (!record.code) record.code = ({ 400: 'INVALID_REQUEST', 401: 'AUTH_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 422: 'VALIDATION_FAILED', 429: 'RATE_LIMITED' } as Record<number, string>)[response.status] ?? 'SERVICE_UNAVAILABLE';
    }
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return Response.json(body, { status: response.status, headers });
  });
}

export function backendRoute<A extends unknown[]>(handler: (...args: A) => Promise<Response>, options?: { commitAuthFailure?: boolean }) {
  return async (...args: A): Promise<Response> => {
    try {
      const request = args[0];
      if (request instanceof Request && request.body && !['GET', 'HEAD'].includes(request.method)) {
        const pathname = new URL(request.url).pathname;
        // Analytics ingest has its own, smaller cap (32 KB) and MUST answer 204 even when the
        // body is oversized: a 413 would surface as a console error on the storefront.
        if (pathname === '/api/analytics/ingest') {
          args[0] = new NextRequest(request.url, {
            method: request.method,
            headers: request.headers,
            body: Buffer.from(await request.arrayBuffer()),
            signal: request.signal,
          });
          const analyticsResponse = await withRuntimePersistence(async () => handler(...args), options);
          analyticsResponse.headers.set('Cache-Control', 'private, no-store');
          return analyticsResponse;
        }
        // /api/media carries bulk image batches (12 x 5 MB + form overhead); the route
        // re-validates every file individually after this coarse transport cap.
        const limit = pathname === '/api/media'
          ? 63 * 1024 * 1024
          : ['/api/admin/brand-media', '/api/vendor/kyc'].includes(pathname)
            ? 6 * 1024 * 1024
            : pathname === '/api/admin/vendors'
              ? 560 * 1024
              : pathname === '/api/admin/workspace'
                ? 512 * 1024
                : pathname === '/api/catalog/import'
                  ? 300 * 1024
                  : pathname === '/api/vendor/products'
                    ? 128 * 1024
                    : 64 * 1024;
        const reader = request.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > limit) {
            await reader.cancel();
            return Response.json({ success: false, code: 'PAYLOAD_TOO_LARGE', errorBn: 'অনুরোধের তথ্যের আকার অতিরিক্ত বড়।', errorEn: 'The request is too large.' }, { status: 413 });
          }
          chunks.push(chunk.value);
        }
        args[0] = new NextRequest(request.url, {
          method: request.method, headers: request.headers, body: Buffer.concat(chunks), signal: request.signal,
        });
      }
      const response = await withRuntimePersistence(async () => {
        const current = args[0];
        if (current instanceof Request && (!['GET', 'HEAD', 'OPTIONS'].includes(current.method) || (current.method === 'GET' && new URL(current.url).pathname.startsWith('/api/cron/')))) {
          const state = readRuntimeDocument('erp-phase4c-store.json').value as { emergencyStopActive?: unknown } | null;
          if (state?.emergencyStopActive !== undefined && typeof state.emergencyStopActive !== 'boolean') throw new Error('INVALID_EMERGENCY_STATE');
          if (state?.emergencyStopActive === true) {
            const path = new URL(current.url).pathname;
            let allowed = path === '/api/admin/auth' || path === '/api/admin/emergency';
            if (path === '/api/account/orders') {
              try {
                const body = await current.clone().json() as { action?: unknown };
                allowed = ['login', 'verify_mfa_login', 'logout', 'change_password', 'get_orders'].includes(String(body.action));
              } catch { allowed = false; }
            }
            if (!allowed) return Response.json({ success: false, code: 'EMERGENCY_STOP', errorBn: 'জরুরি রক্ষণাবেক্ষণের কারণে নতুন কার্যক্রম সাময়িকভাবে বন্ধ।', errorEn: 'New operations are temporarily unavailable during emergency maintenance.' }, { status: 503 });
          }
        }
        return handler(...args);
      }, options);
      // Side effects (e.g. order-status emails) must finish before the serverless
      // invocation may freeze; draining can never fail the request itself.
      await drainPostResponseTasks().catch(() => undefined);
      const completed = args[0];
      if (response.ok && completed instanceof Request && !['GET', 'HEAD', 'OPTIONS'].includes(completed.method) &&
        !['/api/admin/notifications', '/api/webhooks/resend', '/api/analytics/ingest'].includes(new URL(completed.url).pathname)) {
        // The business write is already durable. Delivery failure must never change its response.
        await dispatchDueOwnerAlerts().catch(() => console.error('[owner-notifications] post-commit dispatch unavailable'));
      }
      response.headers.set('Cache-Control', 'private, no-store');
      return await localizedResponse(response, args[0]);
    } catch (error) {
      await drainPostResponseTasks().catch(() => undefined);
      const message = error instanceof Error ? error.message : '';
      const known = ['DATABASE_WRITE_CONFLICT', 'DATABASE_NOT_CONFIGURED', 'DATABASE_READ_FAILED', 'DATABASE_INITIALIZATION_REQUIRED', 'PRODUCTION_DATABASE_REQUIRED', 'DATABASE_COMMIT_FAILED', 'DATABASE_TRANSACTION_REQUIRED'];
      // Only log a fixed diagnostic code, never credentials or database error details.
      console.error('[backend-route]', known.includes(message) ? message : 'UNEXPECTED_FAILURE');
      if (process.env.PB_DEBUG) console.error('[backend-route] STACK:', (error as Error)?.stack ?? String(error));
      const conflict = message === 'DATABASE_WRITE_CONFLICT';
      return Response.json({
        success: false,
        code: conflict ? 'WRITE_CONFLICT' : 'SERVICE_UNAVAILABLE',
        errorBn: conflict ? 'তথ্য পরিবর্তিত হয়েছে। রিফ্রেশ করে আবার চেষ্টা করুন।' : 'সার্ভিস প্রস্তুত নয়। কিছুক্ষণ পরে আবার চেষ্টা করুন।',
        errorEn: conflict ? 'The data changed. Refresh and try again.' : 'The service is unavailable. Please try again later.',
      }, { status: conflict ? 409 : 503, headers: { 'Cache-Control': 'private, no-store' } });
    }
  };
}
