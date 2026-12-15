import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import { getAuthenticatedCustomerOrders, getCustomerLastDeliveryProfile, saveCustomerDeliveryProfile } from '@/src/lib/db/repository';
import {
  assertJsonBodySize, checkRateLimit, completeCustomerMfaLogin, CUSTOMER_SESSION_COOKIE_NAME, CUSTOMER_SESSION_TTL_MS,
  disableCustomerMfa, enableCustomerMfa, getClientIpFromRequest, isAuthBypassEnabled, registerPasswordCustomer,
  loginPasswordCustomer, getCustomerSessionProfile, changeCustomerPassword, revokeCustomerSession,
  startCustomerMfaSetup, verifyCustomerSessionToken, verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import { normalizeBdPhone } from '@/src/lib/validators';
import { linkVisitorOnSignIn } from '@/src/lib/analytics/analytics-link';

const password = z
  .string()
  .min(10, 'পাসওয়ার্ড কমপক্ষে ১০ অক্ষরের হতে হবে।')
  .max(128)
  .refine(
    (v) => new Set(v).size >= 4 && ((/[a-zA-Z]/.test(v) && /\d/.test(v)) || v.length >= 12),
    'দুর্বল পাসওয়ার্ড। কমপক্ষে ১০ অক্ষরে অক্ষর ও সংখ্যা দিন অথবা কমপক্ষে ১২ অক্ষরের নিরাপদ পাসফ্রেজ দিন।'
  );
const schema = z.discriminatedUnion('action', [
  // `vid` is the anonymous analytics visitor id from the browser. It is a linkage key only:
  // it grants nothing, and it is used only when the request carries an explicit consent cookie.
  z.object({ action: z.literal('register'), phone: z.string().trim().max(30).optional(), email: z.string().trim().email().max(254), password, vid: z.string().trim().max(64).optional(), consentChoice: z.enum(['accept', 'choose']).optional() }),
  z.object({ action: z.literal('login'), identifier: z.string().trim().min(1).max(254), password: z.string().min(1).max(128), totpCode: z.string().trim().max(16).optional(), vid: z.string().trim().max(64).optional(), consentChoice: z.enum(['accept', 'choose']).optional() }),
  z.object({ action: z.literal('verify_mfa_login'), mfaChallengeToken: z.string().min(10).max(512), totpCode: z.string().trim().min(4).max(16), vid: z.string().trim().max(64).optional(), consentChoice: z.enum(['accept', 'choose']).optional() }),
  z.object({ action: z.literal('start_mfa'), currentPassword: z.string().max(128).optional(), rotate: z.boolean().optional() }),
  z.object({ action: z.literal('enable_mfa'), currentPassword: z.string().max(128).optional(), totpCode: z.string().trim().min(4).max(16) }),
  z.object({ action: z.literal('disable_mfa'), currentPassword: z.string().max(128).optional(), totpCode: z.string().trim().min(4).max(16) }),
  z.object({ action: z.literal('change_password'), currentPassword: z.string().min(1).max(128), newPassword: password, totpCode: z.string().trim().max(16).optional() }),
  z.object({
    action: z.literal('update_personal_profile'),
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z.string().trim().max(30).optional(),
    customerEmail: z.string().trim().max(254).nullable().optional(),
  }),
  z.object({
    action: z.literal('update_delivery_profile'),
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z.string().trim().max(30).optional(),
    customerEmail: z.string().trim().max(254).nullable().optional(),
    divisionId: z.number().int().min(1).max(8).optional(),
    districtId: z.number().int().positive(),
    upazilaId: z.number().int().positive(),
    postCode: z.string().trim().max(10).optional(),
    postOffice: z.string().trim().max(120).optional(),
    recipientCity: z.string().trim().max(120).optional(),
    recipientZone: z.string().trim().max(120).optional(),
    recipientArea: z.string().trim().max(300).optional(),
    streetAddress: z.string().trim().min(6).max(500),
    landmark: z.string().trim().max(200).optional(),
  }),
  z.object({ action: z.literal('get_orders') }),
  z.object({ action: z.literal('logout') }),
]);

function sessionResponse(
  token: string,
  session: { phone: string },
  identifier: string,
  analyticsLinked = false,
  totpEnabled = false,
) {
  const res = NextResponse.json({
    success: true,
    customerPhone: session.phone,
    identifier,
    totpEnabled,
    analyticsLinked,
    deliveryProfile: getCustomerLastDeliveryProfile(token),
    orders: getAuthenticatedCustomerOrders(token),
  });
  res.cookies.set(CUSTOMER_SESSION_COOKIE_NAME, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: CUSTOMER_SESSION_TTL_MS / 1000,
  });
  return res;
}

/**
 * Attributes this browser's anonymous history to the account that just signed in. The consent
 * cookie is the gate (no cookie = nothing happens); `consentChoice` only labels the record, so a
 * "choose" user is not later shown as having plainly accepted. A failure here must never break
 * sign-in, so it is swallowed.
 */
function linkAnalyticsOnSignIn(
  req: NextRequest,
  customerId: string,
  analytics: { vid?: string; consentChoice?: 'accept' | 'choose' }
): boolean {
  try {
    return linkVisitorOnSignIn(req, { customerId, vid: analytics.vid, choice: analytics.consentChoice }).linked;
  } catch {
    return false;
  }
}

async function handleGET(req: NextRequest) {
  const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
  const session = verifyCustomerSessionToken(token);
  if (!session) return NextResponse.json({ authenticated: false, orders: [] });
  const profile = getCustomerSessionProfile(session);
  return NextResponse.json({
    authenticated: true,
    authBypassed: session.sessionId === 'bypass-customer-session',
    customerPhone: session.phone,
    identifier: profile?.identifier ?? session.phone,
    customerEmail: profile?.email ?? null,
    totpEnabled: profile?.totpEnabled ?? false,
    deliveryProfile: getCustomerLastDeliveryProfile(token),
    orders: getAuthenticatedCustomerOrders(token),
  });
}

async function handlePOST(req: NextRequest) {
  if (!verifyOriginAndCsrf(req).ok) return NextResponse.json({ success: false, errorBn: 'অনুরোধ অনুমোদিত নয়।' }, { status: 403 });
  const raw = await req.text();
  if (!assertJsonBodySize(raw, 16 * 1024).ok) return NextResponse.json({ success: false, errorBn: 'অনুরোধটি অতিরিক্ত বড়।' }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ success: false, errorBn: 'অনুরোধের তথ্য সঠিক নয়।' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ success: false, errorBn: parsed.error.issues[0]?.message ?? 'তথ্য সঠিক নয়।' }, { status: 400 });
  const data = parsed.data;
  if (data.action === 'logout') {
    revokeCustomerSession(req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value);
    const res = NextResponse.json({ success: true }); res.cookies.delete(CUSTOMER_SESSION_COOKIE_NAME); return res;
  }
  if (data.action === 'get_orders') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    return NextResponse.json({ success: true, customerPhone: session.phone, deliveryProfile: getCustomerLastDeliveryProfile(token), orders: getAuthenticatedCustomerOrders(token) });
  }
  if (data.action === 'update_personal_profile') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const normalizedPhone = data.customerPhone?.trim() ? normalizeBdPhone(data.customerPhone.trim()) : session.phone;
    if (data.customerPhone?.trim() && !normalizedPhone) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ১১ ডিজিট বাংলাদেশি মোবাইল নম্বর দিন।' }, { status: 400 });
    }
    const cleanEmail = data.customerEmail?.trim() ? data.customerEmail.trim().toLowerCase() : null;
    if (cleanEmail && !z.email().safeParse(cleanEmail).success) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ইমেইল ঠিকানা দিন।' }, { status: 400 });
    }
    const existing = getCustomerLastDeliveryProfile(token);
    const saved = saveCustomerDeliveryProfile(token, {
      customerName: data.customerName,
      customerPhone: normalizedPhone ?? session.phone,
      customerEmail: cleanEmail,
      divisionId: existing?.divisionId,
      districtId: existing?.districtId ?? 47,
      upazilaId: existing?.upazilaId ?? 365,
      postCode: existing?.postCode,
      postOffice: existing?.postOffice,
      recipientCity: existing?.recipientCity,
      recipientZone: existing?.recipientZone,
      recipientArea: existing?.recipientArea,
      streetAddress: existing?.streetAddress ?? '',
      landmark: existing?.landmark ?? '',
      allowEmptyAddress: true,
    });
    if (!saved.success) {
      return NextResponse.json(saved, { status: 400 });
    }
    return NextResponse.json({
      success: true,
      deliveryProfile: saved.deliveryProfile,
    });
  }
  if (data.action === 'update_delivery_profile') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const normalizedPhone = data.customerPhone ? normalizeBdPhone(data.customerPhone) : session.phone;
    if (data.customerPhone && !normalizedPhone) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ১১ ডিজিট বাংলাদেশি মোবাইল নম্বর দিন।' }, { status: 400 });
    }
    const saved = saveCustomerDeliveryProfile(token, {
      customerName: data.customerName,
      customerPhone: normalizedPhone ?? session.phone,
      customerEmail: data.customerEmail ?? null,
      divisionId: data.divisionId,
      districtId: data.districtId,
      upazilaId: data.upazilaId,
      postCode: data.postCode,
      postOffice: data.postOffice,
      recipientCity: data.recipientCity,
      recipientZone: data.recipientZone,
      recipientArea: data.recipientArea,
      streetAddress: data.streetAddress,
      landmark: data.landmark,
    });
    if (!saved.success) {
      return NextResponse.json(saved, { status: 400 });
    }
    return NextResponse.json({
      success: true,
      deliveryProfile: saved.deliveryProfile,
    });
  }
  const ip = getClientIpFromRequest(req);
  const limit = checkRateLimit(`customer-password-ip:${ip}`, 100, 15 * 60_000);
  if (!limit.allowed) return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
  if (data.action === 'start_mfa' || data.action === 'enable_mfa' || data.action === 'disable_mfa') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    if (!checkRateLimit(`customer-mfa:${session.customerId}`, 20, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const skipPasswordCheckForBypass =
      session.sessionId === 'bypass-customer-session' && isAuthBypassEnabled();
    if (data.action === 'start_mfa') {
      const started = startCustomerMfaSetup(session, {
        currentPassword: data.currentPassword,
        rotate: data.rotate,
        skipPasswordCheckForBypass,
      });
      return NextResponse.json(started, { status: started.success ? 200 : 400 });
    }
    if (data.action === 'enable_mfa') {
      const enabled = enableCustomerMfa(session, {
        currentPassword: data.currentPassword,
        totpCode: data.totpCode,
        skipPasswordCheckForBypass,
      });
      if (!enabled.success) return NextResponse.json(enabled, { status: 400 });
      const res = NextResponse.json({
        success: true,
        recoveryBackupCodes: enabled.recoveryBackupCodes,
        totpEnabled: true,
      });
      if (enabled.refreshedSessionToken) {
        res.cookies.set(CUSTOMER_SESSION_COOKIE_NAME, enabled.refreshedSessionToken, {
          httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: CUSTOMER_SESSION_TTL_MS / 1000,
        });
      }
      return res;
    }
    const disabled = disableCustomerMfa(session, {
      currentPassword: data.currentPassword,
      totpCode: data.totpCode,
      skipPasswordCheckForBypass,
    });
    if (!disabled.success) return NextResponse.json(disabled, { status: 400 });
    const res = NextResponse.json({ success: true, totpEnabled: false });
    if (disabled.refreshedSessionToken) {
      res.cookies.set(CUSTOMER_SESSION_COOKIE_NAME, disabled.refreshedSessionToken, {
        httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: CUSTOMER_SESSION_TTL_MS / 1000,
      });
    }
    return res;
  }
  if (data.action === 'change_password') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    if (!checkRateLimit(`customer-password-change:${session.customerId}`, 5, 15 * 60_000).allowed) return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    if (!changeCustomerPassword(session, data.currentPassword, data.newPassword, data.totpCode)) {
      return NextResponse.json({ success: false, errorBn: 'বর্তমান পাসওয়ার্ড বা 2FA কোড সঠিক নয়।' }, { status: 401 });
    }
    const res = NextResponse.json({ success: true }); res.cookies.delete(CUSTOMER_SESSION_COOKIE_NAME); return res;
  }
  if (data.action === 'verify_mfa_login') {
    if (!checkRateLimit(`customer-mfa-login:${ip}`, 20, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const verified = completeCustomerMfaLogin(data.mfaChallengeToken, data.totpCode);
    if (!verified.success) return NextResponse.json(verified, { status: 401 });
    return sessionResponse(
      verified.sessionToken,
      verified.session,
      verified.identifier,
      linkAnalyticsOnSignIn(req, verified.session.customerId, { vid: data.vid, consentChoice: data.consentChoice }),
      true,
    );
  }
  if (data.action === 'register') {
    if (!checkRateLimit(`customer-register:${ip}`, 20, 60 * 60_000).allowed) return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    const phone = data.phone ? normalizeBdPhone(data.phone) : undefined;
    const email = data.email.trim().toLowerCase();
    // Email is mandatory: it is the only self-service password recovery channel.
    if ((data.phone && !phone) || !email) return NextResponse.json({ success: false, errorBn: 'সঠিক বাংলাদেশি ফোন নম্বর ও ইমেইল — দুটোই দিন।' }, { status: 400 });
    const result = registerPasswordCustomer({ phone: phone || undefined, email, password: data.password });
    if (!result.success) return NextResponse.json(result, { status: 409 });
    return sessionResponse(
      result.sessionToken,
      result.session,
      result.identifier,
      linkAnalyticsOnSignIn(req, result.session.customerId, { vid: data.vid, consentChoice: data.consentChoice }),
      false,
    );
  }
  const identifier = data.identifier.includes('@') ? data.identifier.toLowerCase() : normalizeBdPhone(data.identifier);
  if (!identifier) return NextResponse.json({ success: false, errorBn: 'নম্বর/ইমেইল বা পাসওয়ার্ড সঠিক নয়।' }, { status: 401 });
  if (!checkRateLimit(`customer-password-identifier:${identifier}`, 10, 15 * 60_000).allowed) return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
  const result = loginPasswordCustomer(identifier, data.password, data.totpCode);
  if (!result.success) {
    if ('requiresTotp' in result && result.requiresTotp) {
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: 401 });
  }
  const profile = getCustomerSessionProfile(result.session);
  return sessionResponse(
    result.sessionToken,
    result.session,
    result.identifier,
    linkAnalyticsOnSignIn(req, result.session.customerId, { vid: data.vid, consentChoice: data.consentChoice }),
    profile?.totpEnabled ?? false,
  );
}
export const GET = backendRoute(handleGET, { commitAuthFailure: true });
export const POST = backendRoute(handlePOST, { commitAuthFailure: true });
