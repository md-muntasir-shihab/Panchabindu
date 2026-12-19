// app/api/auth/password-reset/route.ts
// Self-service password recovery for staff roles, vendor logins and storefront customers.
//   POST { action: 'request',  email, scope }            → Supabase recovery mail
//   POST { action: 'complete', accessToken, newPassword } → verified token swaps the password
//   GET                                              → whether recovery is configured (UI hint)
// Every reply is enumeration-safe and rate limited; see lib/identity/password-reset.ts.

import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import {
  assertJsonBodySize,
  getClientIpFromRequest,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import { isRecoveryConfigured } from '@/src/lib/identity/recovery-gateway';
import {
  completePasswordReset,
  requestPasswordReset,
  type ResetScope,
} from '@/src/lib/identity/password-reset';

const resetSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('request'),
      email: z.string().trim().min(3).max(254),
      scope: z.enum(['staff', 'customer', 'any']).optional().default('any'),
    })
    .strict(),
  z
    .object({
      action: z.literal('complete'),
      accessToken: z.string().trim().max(4096).optional(),
      tokenHash: z.string().trim().max(512).optional(),
      newPassword: z.string().min(12).max(128),
    })
    .strict(),
]);

async function handlePOST(req: NextRequest) {
  try {
    const originCheck = verifyOriginAndCsrf(req);
    if (!originCheck.ok) {
      return NextResponse.json({ success: false, errorBn: originCheck.errorBn }, { status: 403 });
    }

    const rawBody = await req.text();
    const sizeCheck = assertJsonBodySize(rawBody, 8 * 1024);
    if (!sizeCheck.ok) {
      return NextResponse.json({ success: false, errorBn: sizeCheck.errorBn }, { status: 413 });
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody || '{}');
    } catch {
      return NextResponse.json(
        { success: false, errorBn: 'অনুরোধটি সঠিক ফরম্যাটে নয়।' },
        { status: 400 }
      );
    }

    const parsed = resetSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errorBn:
            'ইমেইল অথবা নতুন পাসওয়ার্ড সঠিকভাবে দিন (কমপক্ষে ১২ অক্ষর, বড়/ছোট হাতের অক্ষর, সংখ্যা ও বিশেষ চিহ্নসহ)।',
        },
        { status: 400 }
      );
    }

    if (parsed.data.action === 'request') {
      const allowedOrigins = new Set(
        [process.env.APP_URL, ...(process.env.CORS_ALLOWED_ORIGINS || '').split(',')]
          .map((item) => item?.trim())
          .filter((item): item is string => Boolean(item))
          .map((item) => {
            try {
              const u = new URL(item);
              if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return '';
              return u.origin;
            } catch {
              return '';
            }
          })
          .filter(Boolean)
      );
      const requestOrigin = req.headers.get('origin')?.trim();
      let matchedRequestOrigin: string | undefined;
      if (requestOrigin && requestOrigin !== 'null') {
        try {
          const parsedOrigin = new URL(requestOrigin).origin;
          if (allowedOrigins.has(parsedOrigin)) matchedRequestOrigin = parsedOrigin;
        } catch {
          matchedRequestOrigin = undefined;
        }
      }
      const configuredAppUrl = process.env.APP_URL?.trim();
      let derivedAppUrl = matchedRequestOrigin || configuredAppUrl || undefined;
      if (!derivedAppUrl && process.env.NODE_ENV !== 'production') {
        try {
          derivedAppUrl = new URL(req.url).origin;
        } catch {
          derivedAppUrl = undefined;
        }
      }
      const result = await requestPasswordReset(
        {
          email: parsed.data.email,
          scope: parsed.data.scope as ResetScope,
          ip: getClientIpFromRequest(req),
        },
        { appUrl: derivedAppUrl }
      );
      const status = result.success
        ? 200
        : result.reason === 'rate_limited'
          ? 429
          : result.reason === 'not_configured'
            ? 503
            : 400;
      return NextResponse.json(
        {
          success: result.success,
          messageBn: result.messageBn,
          errorBn: result.errorBn,
          reason: result.reason,
          recoveryConfigured: isRecoveryConfigured(),
        },
        { status }
      );
    }

    if (!parsed.data.accessToken && !parsed.data.tokenHash) {
      return NextResponse.json(
        { success: false, errorBn: 'রিসেট লিংকটি অসম্পূর্ণ। ইমেইলের লিংকটি আবার খুলুন।' },
        { status: 400 }
      );
    }
    const result = await completePasswordReset({
      accessToken: parsed.data.accessToken,
      tokenHash: parsed.data.tokenHash,
      newPassword: parsed.data.newPassword,
      ip: getClientIpFromRequest(req),
    });

    const completeStatus = result.success
      ? 200
      : result.reason === 'rate_limited'
        ? 429
        : 400;

    return NextResponse.json(
      {
        success: result.success,
        errorBn: result.errorBn,
        accountKind: result.accountKind,
        reason: result.reason,
        messageBn: result.success
          ? 'পাসওয়ার্ড পরিবর্তন হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।'
          : undefined,
      },
      { status: completeStatus }
    );
  } catch {
    return NextResponse.json(
      { success: false, errorBn: 'পাসওয়ার্ড রিসেট করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।' },
      { status: 500 }
    );
  }
}

async function handleGET() {
  return NextResponse.json({
    success: true,
    recoveryConfigured: isRecoveryConfigured(),
    redirectPath: '/reset-password',
  });
}

export const GET = backendRoute(handleGET);
export const POST = backendRoute(handlePOST, { commitAuthFailure: true });
