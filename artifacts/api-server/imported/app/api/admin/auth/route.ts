import { backendRoute } from '@/src/lib/db/backend-route';
// app/api/admin/auth/route.ts
// Server-Side Admin Authentication & First-Login 2FA Gate Endpoint (Phase 1 Hardened)
// Enforces:
//   - Cryptographically signed & server-verified Session Token Cookie (bg_admin_session)
//   - HttpOnly, SameSite=lax, Secure in production, 8-hour expiry
//   - Session rotation on login & first-login completion, server-side revocation on logout
//   - Rate limiting, payload size cap, and CSRF/Origin protection
//
// AUTH-01 (2026-11-24): login responses no longer echo the session token in the
// response body. The HttpOnly cookie is the sole carrier of full-session tokens so
// an XSS payload reading fetch responses cannot steal a super-admin session. The
// first-login enrollment branch still returns its short-lived (10-minute,
// enrollment-purpose) token + csrfToken so the client can complete the gate flow;
// enrollment tokens are rejected by every other admin route (401/403).

import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import { hasDurableRuntimeContext } from '@/src/lib/db/runtime-persistence';
import {
  authenticateAdminUser,
  completeFirstLoginGate,
  readAdminStore,
  updateOwnSecurity,
} from '@/src/lib/admin/phase4a-service';
import {
  appendImmutableAuditLog,
  writeAdminStore,
} from '@/src/lib/admin/admin-store';
import {
  ADMIN_SESSION_COOKIE_NAME,
  assertJsonBodySize,
  buildSessionCookieHeader,
  checkRateLimit,
  createAdminSession,
  ADMIN_SESSION_TTL_MS,
  extractAdminSessionTokenFromRequest,
  getClientIpFromRequest,
  hashPassword,
  isAuthBypassEnabled,
  normalizeTotpInput,
  revokeAdminSession,
  verifyOriginAndCsrf,
  verifyAdminSessionToken,
} from '@/src/lib/security/crypto-session';

function isIsolatedOfflinePreview(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.PANCHABINDU_ISOLATED_PREVIEW === '1' &&
    process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1' &&
    !hasDurableRuntimeContext()
  );
}

const authActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('login'),
    username: z.string().trim().min(2).max(64),
    password: z.string().min(4).max(128),
    totpCode: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('complete_first_login'),
    userId: z.string().min(1).max(64),
    currentPassword: z.string().min(4).max(128),
    newPassword: z.string().max(128).optional(),
    totpCode: z.string().trim().max(16),
  }),
  z.object({
    action: z.enum(['start_mfa', 'enable_mfa', 'disable_mfa', 'change_password']),
    currentPassword: z.string().max(128).optional(),
    newPassword: z.string().max(128).optional(),
    totpCode: z.string().trim().max(16).optional(),
    rotate: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('update_profile'),
    displayNameBn: z.string().trim().min(2).max(120),
    displayNameEn: z.string().trim().max(120).optional(),
    email: z.string().trim().max(254).optional(),
    phone: z.string().trim().max(30).nullable().optional(),
  }),
  z.object({
    action: z.literal('logout'),
  }),
  z.object({
    action: z.literal('sandbox_totp_preview'),
    username: z.string().trim().min(2).max(64),
  }),
  z.object({
    action: z.literal('preview_setup_admin'),
    password: z.string().min(8).max(128),
  }),
]);

async function handlePOST(req: NextRequest) {
  try {
    const csrfCheck = verifyOriginAndCsrf(req);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        { success: false, errorBn: csrfCheck.errorBn },
        { status: 403 }
      );
    }

    const clientIp = getClientIpFromRequest(req);
    const rawBody = await req.text();
    const sizeCheck = assertJsonBodySize(rawBody, 16 * 1024);
    if (!sizeCheck.ok) {
      return NextResponse.json(
        { success: false, errorBn: sizeCheck.errorBn },
        { status: 413 }
      );
    }

    const body = JSON.parse(rawBody) as unknown;
    const parsed = authActionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          errorBn: 'লগইন তথ্য সঠিক নয়।',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    if (data.action === 'logout') {
      const existingToken =
        req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
        extractAdminSessionTokenFromRequest(req);
      const session = verifyAdminSessionToken(existingToken);
      if (session && !verifyOriginAndCsrf(req, session).ok) return NextResponse.json({ success: false }, { status: 403 });
      revokeAdminSession(existingToken);
      const res = NextResponse.json({ success: true });
      res.headers.append('set-cookie', buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, '', 0, req));
      res.headers.append('set-cookie', buildSessionCookieHeader('bg_admin_session_uid', '', 0, req));
      return res;
    }

    if (data.action === 'sandbox_totp_preview') {
      return NextResponse.json(
        { success: false, errorBn: 'TOTP প্রিভিউ নিষ্ক্রিয়। অথেনটিকেটর অ্যাপ ব্যবহার করুন।' },
        { status: 403 }
      );
    }

    if (data.action === 'preview_setup_admin') {
      if (!isIsolatedOfflinePreview()) {
        return NextResponse.json(
          { success: false, errorBn: 'এই অ্যাকশন শুধু আইসোলেটেড ডেমো প্রিভিউতেই অনুমোদিত।' },
          { status: 403 }
        );
      }
      const adminStore = readAdminStore();
      if (adminStore.previewAdminClaimedAt) {
        return NextResponse.json(
          { success: false, errorBn: 'প্রিভিউ অ্যাডমিন পাসওয়ার্ড ইতিমধ্যে সেট করা হয়েছে। লগইন ফর্ম ব্যবহার করুন।' },
          { status: 409 }
        );
      }
      const expectedUser = (process.env.PANCHABINDU_SANDBOX_ADMIN_USERNAME?.trim() || 'preview_admin').toLowerCase();
      const targetUser =
        adminStore.users.find((u) => u.username.toLowerCase() === expectedUser && u.isActive) ??
        adminStore.users.find((u) => u.roleSlug === 'super_admin' && u.isActive);
      if (!targetUser) {
        return NextResponse.json(
          { success: false, errorBn: 'ডেমো অ্যাডমিন অ্যাকাউন্ট পাওয়া যায়নি।' },
          { status: 404 }
        );
      }
      const nowIso = new Date().toISOString();
      targetUser.passwordHash = hashPassword(data.password);
      targetUser.mustChangePassword = false;
      targetUser.failedLoginAttempts = 0;
      targetUser.lockedUntilIso = null;
      targetUser.lastLoginAt = nowIso;
      adminStore.previewAdminClaimedAt = nowIso;
      appendImmutableAuditLog(adminStore, {
        actorUserId: targetUser.userId,
        actorUsername: targetUser.username,
        actorRole: targetUser.roleSlug,
        actionCode: 'PREVIEW_ADMIN_PASSWORD_CLAIMED',
        targetType: 'user',
        targetId: targetUser.userId,
        summaryBn: 'আইসোলেটেড ডেমো প্রিভিউ অ্যাডমিন পাসওয়ার্ড সেট করে প্রবেশ সম্পন্ন।',
        metadata: { isolatedPreview: true },
      });
      writeAdminStore(adminStore);

      const session = createAdminSession({
        userId: targetUser.userId,
        username: targetUser.username,
        roleSlug: targetUser.roleSlug,
        userAgent: req.headers.get('user-agent') ?? 'unknown',
        ip: clientIp,
      });
      const res = NextResponse.json({
        success: true,
        requiresFirstLoginGate: false,
        csrfToken: session.csrfToken,
        user: {
          userId: targetUser.userId,
          username: targetUser.username,
          displayNameBn: targetUser.displayNameBn,
          displayNameEn: targetUser.displayNameEn,
          email: targetUser.email ?? null,
          phone: targetUser.phone ?? null,
          roleSlug: targetUser.roleSlug,
          require2fa: targetUser.require2fa,
          totpEnrolled: targetUser.totpEnrolled,
          mustChangePassword: false,
          maxDiscountBp: targetUser.maxDiscountBp,
          maskCustomerPiiForVendor: targetUser.maskCustomerPiiForVendor,
          isActive: targetUser.isActive,
          lastLoginAt: targetUser.lastLoginAt,
          createdAt: targetUser.createdAt,
        },
      });
      res.headers.append(
        'set-cookie',
        buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, session.token, Math.floor(ADMIN_SESSION_TTL_MS / 1000), req)
      );
      res.headers.append('set-cookie', buildSessionCookieHeader('bg_admin_session_uid', '', 0, req));
      return res;
    }

    if (process.env.NODE_ENV === 'production' && !hasDurableRuntimeContext()) {
      return NextResponse.json({ success: false, code: 'NOT_INTEGRATED', errorBn: 'Production identity adapter এখনও সংযুক্ত নয়।' }, { status: 503 });
    }

    // Rate limit authentication attempts per IP
    const rateLimit = checkRateLimit(
      `admin_auth:${clientIp}`,
      25,
      15 * 60 * 1000
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          errorBn: `অতিরিক্ত লগইন প্রচেষ্টা। অনুগ্রহ করে ${rateLimit.retryAfterSeconds} সেকেন্ড পর চেষ্টা করুন।`,
        },
        { status: 429 }
      );
    }

    if (
      data.action === 'start_mfa' ||
      data.action === 'enable_mfa' ||
      data.action === 'disable_mfa' ||
      data.action === 'change_password' ||
      data.action === 'update_profile'
    ) {
      const token = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value || extractAdminSessionTokenFromRequest(req);
      const session = verifyAdminSessionToken(token);
      if (!session || session.purpose === 'enrollment' || !verifyOriginAndCsrf(req, session).ok) return NextResponse.json({ success: false, errorBn: 'সঠিক সেশন ও নিরাপত্তা যাচাই প্রয়োজন।' }, { status: 403 });
      const skipPasswordCheck =
        data.action !== 'change_password' &&
        isAuthBypassEnabled() &&
        session.sessionId === 'bypass-admin-session';
      const normalizedData =
        'totpCode' in data && typeof data.totpCode === 'string'
          ? { ...data, totpCode: normalizeTotpInput(data.totpCode) }
          : data;
      const result = updateOwnSecurity(session.userId, { ...normalizedData, skipPasswordCheck });
      if (
        result.success &&
        (data.action === 'enable_mfa' || data.action === 'disable_mfa') &&
        !skipPasswordCheck
      ) {
        // Prior sessions were revoked by updateOwnSecurity; issue a fresh rotated
        // session for this browser so the user stays signed in and can save backup codes.
        const rotated = createAdminSession({
          userId: session.userId,
          username: session.username,
          roleSlug: session.roleSlug,
          userAgent: req.headers.get('user-agent') ?? 'unknown',
          ip: clientIp,
        });
        const res = NextResponse.json(
          {
            ...result,
            sessionRevoked: false,
            sessionRotated: true,
            csrfToken: rotated.csrfToken,
          },
          { status: 200 }
        );
        res.headers.append(
          'set-cookie',
          buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, rotated.token, Math.floor(ADMIN_SESSION_TTL_MS / 1000), req),
        );
        res.headers.append('set-cookie', buildSessionCookieHeader('bg_admin_session_uid', '', 0, req));
        return res;
      }
      const res = NextResponse.json(result, { status: result.success ? 200 : 400 });
      if (result.sessionRevoked && !skipPasswordCheck) {
        res.headers.append('set-cookie', buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, '', 0, req));
      }
      return res;
    }

    if (data.action === 'login') {
      const result = authenticateAdminUser({
        username: data.username,
        password: data.password,
        totpCode: data.totpCode ? normalizeTotpInput(data.totpCode) : undefined,
      });

      if (!result.success || !result.user) {
        return NextResponse.json(result, { status: 401 });
      }

      // Rotate any prior session token
      const existingToken =
        req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
        extractAdminSessionTokenFromRequest(req);
      revokeAdminSession(existingToken);

      if (!result.requiresFirstLoginGate) {
        const session = createAdminSession({
          userId: result.user.userId,
          username: result.user.username,
          roleSlug: result.user.roleSlug,
          previousToken: existingToken,
          userAgent: req.headers.get('user-agent') ?? 'unknown',
          ip: clientIp,
        });

        // AUTH-01: the full session token lives ONLY in the HttpOnly cookie.
        // The response body intentionally omits sessionToken; csrfToken is
        // still returned because double-submit CSRF needs a readable token.
        const res = NextResponse.json({
          ...result,
          totpSetupUri: undefined,
          sessionToken: undefined,
          csrfToken: session.csrfToken,
        });

        res.headers.append(
          'set-cookie',
          buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, session.token, Math.floor(ADMIN_SESSION_TTL_MS / 1000), req),
        );
        res.headers.append('set-cookie', buildSessionCookieHeader('bg_admin_session_uid', '', 0, req));
        return res;
      }

      const enrollment = createAdminSession({ userId: result.user.userId, username: result.user.username, roleSlug: result.user.roleSlug, purpose: 'enrollment' });
      let totpManualSecret: string | undefined;
      if (result.totpSetupUri) {
        try {
          totpManualSecret = new URL(result.totpSetupUri).searchParams.get('secret') ?? undefined;
        } catch {
          totpManualSecret = undefined;
        }
      }
      const res = NextResponse.json({
        ...result,
        totpSetupUri: result.totpSetupUri,
        totpManualSecret,
        sessionToken: enrollment.token,
        csrfToken: enrollment.csrfToken,
      });
      res.headers.append('set-cookie', buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, enrollment.token, 600, req));
      res.headers.append('set-cookie', buildSessionCookieHeader('bg_admin_session_uid', '', 0, req));
      return res;
    }

    if (data.action === 'complete_first_login') {
      const gate = verifyAdminSessionToken(req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value || extractAdminSessionTokenFromRequest(req));
      if (!gate || gate.purpose !== 'enrollment' || gate.userId !== data.userId || !verifyOriginAndCsrf(req, gate).ok) {
        return NextResponse.json({ success: false, errorBn: 'নিরাপদ প্রথম-লগইন সেশন প্রয়োজন।' }, { status: 403 });
      }
      const result = completeFirstLoginGate({
        userId: gate.userId,
        currentPassword: data.currentPassword,
        newPassword: data.newPassword,
        totpCode: normalizeTotpInput(data.totpCode),
      });

      if (!result.success || !result.user) {
        return NextResponse.json(result, { status: 400 });
      }

      const existingToken =
        req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
        extractAdminSessionTokenFromRequest(req);
      revokeAdminSession(existingToken);

      const session = createAdminSession({
        userId: result.user.userId,
        username: result.user.username,
        roleSlug: result.user.roleSlug,
        previousToken: existingToken,
        userAgent: req.headers.get('user-agent') ?? 'unknown',
        ip: clientIp,
      });

      // AUTH-01: full session token only via the HttpOnly cookie.
      const res = NextResponse.json({
        ...result,
        sessionToken: undefined,
        csrfToken: session.csrfToken,
      });
      res.headers.append(
        'set-cookie',
        buildSessionCookieHeader(ADMIN_SESSION_COOKIE_NAME, session.token, Math.floor(ADMIN_SESSION_TTL_MS / 1000), req),
      );
      res.headers.append('set-cookie', buildSessionCookieHeader('bg_admin_session_uid', '', 0, req));
      return res;
    }

    return NextResponse.json(
      { success: false, errorBn: 'অবৈধ অনুরোধ।' },
      { status: 400 }
    );
  } catch (err) {
    const code = err instanceof Error ? err.message.split(':')[0].slice(0, 64) : 'UNKNOWN';
    console.error('[admin-auth] POST_FAILED:', code);
    return NextResponse.json(
      { success: false, errorBn: 'সার্ভার ত্রুটি।' },
      { status: 500 }
    );
  }
}

async function handleGET(req: NextRequest) {
  const localSandbox = process.env.NODE_ENV !== 'production' &&
    process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH === '1';
  const token =
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
    extractAdminSessionTokenFromRequest(req);
  const session = verifyAdminSessionToken(token);
  let user: {
    userId: string;
    username: string;
    displayNameBn: string;
    displayNameEn: string;
    email: string | null;
    phone: string | null;
    roleSlug: string;
    require2fa: boolean;
    roleRequire2fa: boolean;
    totpEnrolled: boolean;
    twoFactorActive: boolean;
  } | null = null;
  if (session && session.purpose !== 'enrollment') {
    const adminStore = readAdminStore();
    const matched = adminStore.users.find(
      (u) => u.userId === session.userId && u.isActive,
    );
    if (matched) {
      const matchedRole = adminStore.roles.find(
        (r) => r.roleSlug === matched.roleSlug,
      );
      user = {
        userId: matched.userId,
        username: matched.username,
        displayNameBn: matched.displayNameBn,
        displayNameEn: matched.displayNameEn,
        email: matched.email ?? null,
        phone: matched.phone ?? null,
        roleSlug: matched.roleSlug,
        require2fa: matched.require2fa,
        roleRequire2fa: matchedRole?.require2fa === true,
        totpEnrolled: matched.totpEnrolled,
        twoFactorActive: Boolean(matched.require2fa && matched.totpEnrolled),
      };
    }
  }
  const previewSetupAvailable =
    isIsolatedOfflinePreview() && !readAdminStore().previewAdminClaimedAt;
  return NextResponse.json({
    // Optional code field remains available even in local sandboxes if a user enables MFA.
    twoFactorLoginEnabled: true,
    defaultAdminUsername: localSandbox
      ? process.env.PANCHABINDU_SANDBOX_ADMIN_USERNAME?.trim() || 'admin'
      : 'admin',
    previewSetupAvailable,
    authenticated: Boolean(session && session.purpose !== 'enrollment'),
    csrfToken: session && session.purpose !== 'enrollment' ? session.csrfToken : undefined,
    isBypassSession: Boolean(
      session &&
        session.sessionId === 'bypass-admin-session' &&
        isAuthBypassEnabled(),
    ),
    user,
  });
}

export const GET = backendRoute(handleGET);
export const POST = backendRoute(handlePOST, { commitAuthFailure: true });
