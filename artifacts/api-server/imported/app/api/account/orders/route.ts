import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest as NextRequest, ApiResponse as NextResponse } from '@/src/lib/http';
import { z } from 'zod';
import {
  claimGuestOrdersForCustomer,
  deleteCustomerSavedAddress,
  findClaimableGuestOrdersForPhone,
  getAuthenticatedCustomerOrders,
  getCustomerLastDeliveryProfile,
  getPublicGuestOrderStatus,
  getPublicOrderTrackingByToken,
  listCustomerSavedAddresses,
  readErpState,
  saveCustomerDeliveryProfile,
  submitProductReview,
  syncCustomerIdentityInStore,
  upsertCustomerSavedAddress,
} from '@/src/lib/db/repository';
import {
  assertJsonBodySize,
  buildSessionCookieHeader,
  changeCustomerPassword,
  checkRateLimit,
  completeCustomerMfaLogin,
  CUSTOMER_SESSION_COOKIE_NAME,
  CUSTOMER_SESSION_TTL_MS,
  disableCustomerMfa,
  enableCustomerMfa,
  findPasswordCustomerByPhoneOrEmail,
  getClientIpFromRequest,
  getCustomerSessionProfile,
  isAuthBypassEnabled,
  loginPasswordCustomer,
  normalizeTotpInput,
  registerPasswordCustomer,
  resetCustomerPasswordById,
  revokeCustomerSession,
  startCustomerMfaSetup,
  updateCustomerEmailVerified,
  verifyCustomerSessionToken,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import { dispatchCustomerOtp, verifyCustomerOtp } from '@/src/lib/identity/customer-otp-service';
import { normalizeBdPhone, safeEvidenceImageUrlSchema } from '@/src/lib/validators';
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
  z.object({
    action: z.literal('register'),
    fullName: z.string().trim().min(2, 'পূর্ণ নাম আবশ্যক (কমপক্ষে ২ অক্ষর)।').max(120),
    phone: z.string().trim().min(8, 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।').max(30),
    email: z.string().trim().email('সঠিক ইমেইল ঠিকানা দিন।').max(254).optional().or(z.literal('')),
    password,
    vid: z.string().trim().max(64).optional(),
    consentChoice: z.enum(['accept', 'choose']).optional(),
  }),
  z.object({
    action: z.literal('login'),
    identifier: z.string().trim().min(1).max(254),
    password: z.string().min(1).max(128),
    totpCode: z.string().trim().max(16).optional(),
    vid: z.string().trim().max(64).optional(),
    consentChoice: z.enum(['accept', 'choose']).optional(),
  }),
  z.object({
    action: z.literal('verify_mfa_login'),
    mfaChallengeToken: z.string().min(10).max(512),
    totpCode: z.string().trim().min(4).max(16),
    vid: z.string().trim().max(64).optional(),
    consentChoice: z.enum(['accept', 'choose']).optional(),
  }),
  z.object({ action: z.literal('start_mfa'), currentPassword: z.string().max(128).optional(), rotate: z.boolean().optional() }),
  z.object({ action: z.literal('enable_mfa'), currentPassword: z.string().max(128).optional(), totpCode: z.string().trim().min(4).max(16) }),
  z.object({ action: z.literal('disable_mfa'), currentPassword: z.string().max(128).optional(), totpCode: z.string().trim().min(4).max(16) }),
  z.object({ action: z.literal('change_password'), currentPassword: z.string().min(1).max(128), newPassword: password, totpCode: z.string().trim().max(16).optional() }),
  z.object({
    action: z.literal('update_personal_profile'),
    fullName: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().max(30).optional(),
    customerName: z.string().trim().min(1).max(120).optional(),
    customerPhone: z.string().trim().max(30).optional(),
    customerEmail: z.string().trim().max(254).nullable().optional(),
  }),
  z.object({
    action: z.literal('update_delivery_profile'),
    customerName: z.string().trim().min(2).max(120).optional(),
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
  z.object({
    action: z.literal('guest_order_status'),
    trackingToken: z.string().trim().max(128).optional(),
    orderNo: z.string().trim().max(40).optional(),
    phone: z.string().trim().max(30).optional(),
  }),
  z.object({
    action: z.literal('request_claim_guest_orders_otp'),
    phone: z.string().trim().max(30).optional(),
    orderNo: z.string().trim().max(40).optional(),
  }),
  z.object({
    action: z.literal('claim_guest_orders'),
    phone: z.string().trim().max(30).optional(),
    orderNo: z.string().trim().max(40).optional(),
    otpCode: z.string().trim().min(4).max(10),
  }),
  z.object({
    action: z.literal('request_password_reset_otp'),
    identifier: z.string().trim().min(3).max(254),
  }),
  z.object({
    action: z.literal('reset_password_with_otp'),
    identifier: z.string().trim().min(3).max(254),
    otpCode: z.string().trim().min(4).max(10),
    newPassword: password,
  }),
  z.object({
    action: z.literal('request_email_change_otp'),
    newEmail: z.string().trim().email('সঠিক ইমেইল ঠিকানা দিন।').max(254),
  }),
  z.object({
    action: z.literal('verify_email_change'),
    newEmail: z.string().trim().email('সঠিক ইমেইল ঠিকানা দিন।').max(254),
    otpCode: z.string().trim().min(4).max(10),
  }),
  z.object({ action: z.literal('list_addresses') }),
  z.object({
    action: z.literal('upsert_address'),
    id: z.string().trim().max(80).optional(),
    addressType: z.enum(['home', 'office', 'business', 'other']).optional(),
    label: z.string().trim().min(1).max(80).optional(),
    recipientName: z.string().trim().max(120).optional(),
    deliveryPhone: z.string().trim().max(30).optional(),
    divisionId: z.number().int().min(1).max(8).optional(),
    districtId: z.number().int().positive().optional(),
    upazilaId: z.number().int().positive().optional(),
    postCode: z.string().trim().max(10).optional(),
    postOffice: z.string().trim().max(120).optional(),
    recipientCity: z.string().trim().max(120).optional(),
    recipientZone: z.string().trim().max(120).optional(),
    recipientArea: z.string().trim().max(300).optional(),
    streetAddress: z.string().trim().min(6).max(500).optional(),
    landmark: z.string().trim().max(200).optional(),
    isDefault: z.boolean().optional(),
    address: z.object({
      id: z.string().trim().max(80).optional(),
      addressType: z.enum(['home', 'office', 'business', 'other']),
      label: z.string().trim().min(1).max(80),
      recipientName: z.string().trim().max(120).optional(),
      deliveryPhone: z.string().trim().max(30).optional(),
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
      isDefault: z.boolean().optional(),
    }).optional(),
  }),
  z.object({
    action: z.literal('delete_address'),
    addressId: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal('submit_review'),
    productId: z.string().trim().min(1).max(80),
    orderNo: z.string().trim().max(40).optional(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(5, 'রিভিউ কমপক্ষে ৫ অক্ষরের হতে হবে।').max(1000),
    evidenceImageUrls: z.array(safeEvidenceImageUrlSchema).max(5).optional(),
  }),
  z.object({ action: z.literal('get_orders') }),
  z.object({ action: z.literal('logout') }),
]);

function appendCustomerSessionCookie(res: NextResponse, token: string, req: NextRequest): void {
  res.headers.append(
    'set-cookie',
    buildSessionCookieHeader(
      CUSTOMER_SESSION_COOKIE_NAME,
      token,
      Math.floor(CUSTOMER_SESSION_TTL_MS / 1000),
      req,
    ),
  );
}

function clearCustomerSessionCookie(res: NextResponse, req: NextRequest): void {
  res.headers.append(
    'set-cookie',
    buildSessionCookieHeader(CUSTOMER_SESSION_COOKIE_NAME, '', 0, req),
  );
}

function sessionResponse(
  req: NextRequest,
  token: string,
  session: { customerId: string; phone: string },
  identifier: string,
  analyticsLinked = false,
  totpEnabled = false,
) {
  const verifiedSession = verifyCustomerSessionToken(token);
  const profile = verifiedSession ? getCustomerSessionProfile(verifiedSession) : null;
  const erpState = readErpState();
  const res = NextResponse.json({
    success: true,
    customerPublicId: profile?.customerPublicId ?? '',
    fullName: profile?.fullName ?? '',
    phone: profile?.phone ?? session.phone,
    customerPhone: profile?.phone ?? session.phone,
    customerEmail: profile?.email ?? null,
    mustChangePassword: profile?.mustChangePassword ?? false,
    identifier,
    totpEnabled,
    analyticsLinked,
    returnWindowHours: erpState.siteSettings?.returnWindowHours ?? 24,
    savedAddresses: listCustomerSavedAddresses(token),
    deliveryProfile: getCustomerLastDeliveryProfile(token),
    orders: getAuthenticatedCustomerOrders(token),
  });
  appendCustomerSessionCookie(res, token, req);
  return res;
}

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
  const erpState = readErpState();
  const returnWindowHours = erpState.siteSettings?.returnWindowHours ?? 24;
  if (!session) {
    return NextResponse.json({ authenticated: false, returnWindowHours, orders: [] });
  }
  const profile = getCustomerSessionProfile(session);
  if (!profile) {
    return NextResponse.json({ authenticated: false, returnWindowHours, orders: [] });
  }
  return NextResponse.json({
    authenticated: true,
    authBypassed: session.sessionId === 'bypass-customer-session',
    customerPublicId: profile.customerPublicId,
    fullName: profile.fullName,
    phone: profile.phone,
    customerPhone: profile.phone,
    identifier: profile.identifier ?? session.phone,
    customerEmail: profile.email ?? null,
    mustChangePassword: profile.mustChangePassword,
    totpEnabled: profile.totpEnabled ?? false,
    returnWindowHours,
    savedAddresses: listCustomerSavedAddresses(token),
    deliveryProfile: getCustomerLastDeliveryProfile(token),
    orders: getAuthenticatedCustomerOrders(token),
  });
}

async function handlePOST(req: NextRequest) {
  if (!verifyOriginAndCsrf(req).ok) {
    return NextResponse.json({ success: false, errorBn: 'অনুরোধ অনুমোদিত নয়।' }, { status: 403 });
  }
  const raw = await req.text();
  if (!assertJsonBodySize(raw, 24 * 1024).ok) {
    return NextResponse.json({ success: false, errorBn: 'অনুরোধটি অতিরিক্ত বড়।' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ success: false, errorBn: 'অনুরোধের তথ্য সঠিক নয়।' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, errorBn: parsed.error.issues[0]?.message ?? 'তথ্য সঠিক নয়।' },
      { status: 400 }
    );
  }
  const data = parsed.data;
  const ip = getClientIpFromRequest(req);

  if (data.action === 'logout') {
    revokeCustomerSession(req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value);
    const res = NextResponse.json({ success: true });
    clearCustomerSessionCookie(res, req);
    return res;
  }

  if (data.action === 'guest_order_status') {
    if (!checkRateLimit(`guest-order-lookup:${ip}`, 30, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    if (data.trackingToken?.trim()) {
      const lookup = getPublicOrderTrackingByToken(data.trackingToken.trim());
      if (!lookup.allowed || !lookup.order) {
        return NextResponse.json(
          { success: false, code: lookup.code, errorBn: lookup.errorBn ?? 'অর্ডার খুঁজে পাওয়া যায়নি।' },
          { status: lookup.code === 'SEQUENTIAL_ORDER_NO_FORBIDDEN' ? 403 : 404 },
        );
      }
      return NextResponse.json({ success: true, order: lookup.order });
    }
    if (!data.orderNo?.trim() || !data.phone?.trim()) {
      return NextResponse.json(
        { success: false, errorBn: 'অর্ডার নম্বর ও অর্ডারের মোবাইল নম্বর দিন।' },
        { status: 400 },
      );
    }
    const order = getPublicGuestOrderStatus(data.orderNo, data.phone);
    if (!order) {
      return NextResponse.json(
        { success: false, errorBn: 'প্রদত্ত অর্ডার নম্বর ও মোবাইল নম্বরের সাথে মিলছে এমন কোনো অর্ডার পাওয়া যায়নি।' },
        { status: 404 },
      );
    }
    return NextResponse.json({ success: true, order });
  }

  if (data.action === 'get_orders') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const profile = getCustomerSessionProfile(session);
    return NextResponse.json({
      success: true,
      customerPublicId: profile?.customerPublicId ?? '',
      fullName: profile?.fullName ?? '',
      phone: profile?.phone ?? session.phone,
      customerPhone: profile?.phone ?? session.phone,
      customerEmail: profile?.email ?? null,
      mustChangePassword: profile?.mustChangePassword ?? false,
      returnWindowHours: readErpState().siteSettings?.returnWindowHours ?? 24,
      savedAddresses: listCustomerSavedAddresses(token),
      deliveryProfile: getCustomerLastDeliveryProfile(token),
      orders: getAuthenticatedCustomerOrders(token),
    });
  }

  if (data.action === 'update_personal_profile') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    return NextResponse.json(
      {
        success: false,
        code: 'CUSTOMER_IDENTITY_LOCKED',
        errorBn: 'নিরাপত্তার কারণে নিবন্ধিত নাম ও প্রাইমারি মোবাইল নম্বর স্বয়ংক্রিয়ভাবে পরিবর্তন করা যায় না। পরিবর্তনের জন্য কাস্টমার সাপোর্টে যোগাযোগ করুন।',
      },
      { status: 403 },
    );
  }

  if (data.action === 'update_delivery_profile') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const profile = getCustomerSessionProfile(session);
    const normalizedPhone = data.customerPhone ? normalizeBdPhone(data.customerPhone) : session.phone;
    if (data.customerPhone && !normalizedPhone) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ১১ ডিজিট বাংলাদেশি মোবাইল নম্বর দিন।' }, { status: 400 });
    }
    const saved = saveCustomerDeliveryProfile(token, {
      customerName: profile?.fullName || data.customerName || 'গ্রাহক',
      customerPhone: profile?.phone || session.phone,
      customerEmail: profile?.email ?? null,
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
      savedAddresses: listCustomerSavedAddresses(token),
    });
  }

  if (data.action === 'list_addresses') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    return NextResponse.json({
      success: true,
      savedAddresses: listCustomerSavedAddresses(token),
      deliveryProfile: getCustomerLastDeliveryProfile(token),
    });
  }

  if (data.action === 'upsert_address') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const addr = data.address ?? data;
    if (
      !addr.addressType ||
      !addr.label ||
      typeof addr.districtId !== 'number' ||
      typeof addr.upazilaId !== 'number' ||
      !addr.streetAddress
    ) {
      return NextResponse.json({ success: false, errorBn: 'ঠিকানার প্রয়োজনীয় তথ্য অসম্পূর্ণ।' }, { status: 400 });
    }
    const res = upsertCustomerSavedAddress(token, {
      id: addr.id,
      addressType: addr.addressType,
      label: addr.label,
      recipientName: addr.recipientName,
      deliveryPhone: addr.deliveryPhone,
      divisionId: addr.divisionId,
      districtId: addr.districtId,
      upazilaId: addr.upazilaId,
      postCode: addr.postCode,
      postOffice: addr.postOffice,
      recipientCity: addr.recipientCity,
      recipientZone: addr.recipientZone,
      recipientArea: addr.recipientArea,
      streetAddress: addr.streetAddress,
      landmark: addr.landmark,
      isDefault: addr.isDefault,
    });
    if (!res.success) return NextResponse.json(res, { status: 400 });
    return NextResponse.json({
      success: true,
      address: res.address,
      savedAddresses: res.savedAddresses,
      deliveryProfile: getCustomerLastDeliveryProfile(token),
    });
  }

  if (data.action === 'delete_address') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const res = deleteCustomerSavedAddress(token, data.addressId);
    if (!res.success) return NextResponse.json(res, { status: 400 });
    return NextResponse.json({
      success: true,
      savedAddresses: res.savedAddresses,
      deliveryProfile: getCustomerLastDeliveryProfile(token),
    });
  }

  if (data.action === 'submit_review') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'আগে অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    if (!checkRateLimit(`review:${session.customerId}`, 8, 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const profile = getCustomerSessionProfile(session);
    const res = submitProductReview(
      {
        productId: data.productId,
        customerName: profile?.fullName || 'গ্রাহক',
        customerPhone: profile?.phone || session.phone,
        rating: data.rating,
        comment: data.comment,
        orderNo: data.orderNo,
        evidenceImageUrls: data.evidenceImageUrls,
      },
      token,
    );
    if (!res.success) return NextResponse.json(res, { status: 400 });
    return NextResponse.json(
      {
        ...res,
        review: res.review ? { ...res.review, reviewId: res.review.id } : undefined,
      },
      { status: 200 },
    );
  }

  const limit = checkRateLimit(`customer-password-ip:${ip}`, 100, 15 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
  }

  if (data.action === 'request_claim_guest_orders_otp') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const targetPhone = data.phone?.trim() ? normalizeBdPhone(data.phone.trim()) : normalizeBdPhone(session.phone);
    if (!targetPhone) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' }, { status: 400 });
    }
    const claimable = findClaimableGuestOrdersForPhone(targetPhone, data.orderNo);
    if (claimable.length === 0) {
      return NextResponse.json(
        { success: false, errorBn: 'এই নম্বরে যুক্ত করার মতো কোনো পুরনো গেস্ট অর্ডার পাওয়া যায়নি।' },
        { status: 404 },
      );
    }
    const profile = getCustomerSessionProfile(session);
    const dispatched = await dispatchCustomerOtp({
      purpose: 'claim_order',
      targetKey: `${session.customerId}:${targetPhone}`,
      phone: targetPhone,
      email: targetPhone === normalizeBdPhone(session.phone) ? profile?.email ?? null : null,
      customerId: session.customerId,
    });
    if (!dispatched.success) {
      return NextResponse.json(dispatched, { status: dispatched.retryAfterSeconds ? 429 : 503 });
    }
    return NextResponse.json({
      ...dispatched,
      claimableCount: claimable.length,
    });
  }

  if (data.action === 'claim_guest_orders') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const targetPhone = data.phone?.trim() ? normalizeBdPhone(data.phone.trim()) : normalizeBdPhone(session.phone);
    if (!targetPhone) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।' }, { status: 400 });
    }
    const check = verifyCustomerOtp({
      purpose: 'claim_order',
      targetKey: `${session.customerId}:${targetPhone}`,
      submittedOtp: data.otpCode,
      customerId: session.customerId,
    });
    if (!check.valid) {
      return NextResponse.json({ success: false, errorBn: check.errorBn ?? 'ওটিপি যাচাই ব্যর্থ হয়েছে।' }, { status: 400 });
    }
    const claimed = claimGuestOrdersForCustomer(token, targetPhone, data.orderNo);
    if (!claimed.success) return NextResponse.json(claimed, { status: 404 });
    return NextResponse.json({
      success: true,
      claimedOrderNos: claimed.claimedOrderNos,
      orders: getAuthenticatedCustomerOrders(token),
    });
  }

  if (data.action === 'request_password_reset_otp') {
    if (!checkRateLimit(`customer-pw-reset-req:${ip}`, 15, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const normalized = data.identifier.includes('@')
      ? data.identifier.trim().toLowerCase()
      : (normalizeBdPhone(data.identifier) ?? data.identifier.trim());
    const target = findPasswordCustomerByPhoneOrEmail(normalized);
    if (!target) {
      return NextResponse.json({
        success: true,
        messageBn: 'তথ্যটি নিবন্ধিত থাকলে ওটিপি কোড পাঠানো হয়েছে।',
      });
    }
    const preferChannel = data.identifier.includes('@') ? 'email' : 'sms';
    const dispatched = await dispatchCustomerOtp({
      purpose: 'password_reset',
      targetKey: target.customerId,
      phone: target.phone,
      email: target.email,
      customerId: target.customerId,
      preferChannel,
    });
    if (!dispatched.success) {
      return NextResponse.json(dispatched, { status: dispatched.retryAfterSeconds ? 429 : 503 });
    }
    return NextResponse.json({
      success: true,
      channelUsed: dispatched.channelUsed,
      deliveryStatus: dispatched.deliveryStatus,
      fallbackUsed: dispatched.fallbackUsed,
      expiresInSeconds: dispatched.expiresInSeconds,
      sandboxOtpCode: dispatched.sandboxOtpCode,
      messageBn:
        dispatched.channelUsed === 'email'
          ? 'আপনার নিবন্ধিত ইমেইলে পাসওয়ার্ড রিসেট ওটিপি কোড পাঠানো হয়েছে।'
          : 'আপনার নিবন্ধিত মোবাইলে পাসওয়ার্ড রিসেট ওটিপি কোড পাঠানো হয়েছে।',
    });
  }

  if (data.action === 'reset_password_with_otp') {
    if (!checkRateLimit(`customer-pw-reset-verify:${ip}`, 15, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const normalized = data.identifier.includes('@')
      ? data.identifier.trim().toLowerCase()
      : (normalizeBdPhone(data.identifier) ?? data.identifier.trim());
    const target = findPasswordCustomerByPhoneOrEmail(normalized);
    if (!target) {
      return NextResponse.json({ success: false, errorBn: 'ওটিপি কোড সঠিক নয় বা মেয়াদ শেষ হয়েছে।' }, { status: 400 });
    }
    const check = verifyCustomerOtp({
      purpose: 'password_reset',
      targetKey: target.customerId,
      submittedOtp: data.otpCode,
      customerId: target.customerId,
    });
    if (!check.valid) {
      return NextResponse.json({ success: false, errorBn: check.errorBn ?? 'ওটিপি কোড সঠিক নয়।' }, { status: 400 });
    }
    const resetOk = resetCustomerPasswordById(target.customerId, data.newPassword);
    if (!resetOk) {
      return NextResponse.json({ success: false, errorBn: 'পাসওয়ার্ড আপডেট করা যায়নি।' }, { status: 400 });
    }
    return NextResponse.json({
      success: true,
      messageBn: 'পাসওয়ার্ড সফলভাবে রিসেট হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
    });
  }

  if (data.action === 'request_email_change_otp') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const profile = getCustomerSessionProfile(session);
    const cleanEmail = data.newEmail.trim().toLowerCase();
    const dispatched = await dispatchCustomerOtp({
      purpose: 'email_change',
      targetKey: `${session.customerId}:${cleanEmail}`,
      phone: profile?.phone ?? session.phone,
      email: cleanEmail,
      customerId: session.customerId,
      preferChannel: 'email',
    });
    if (!dispatched.success) {
      return NextResponse.json(dispatched, { status: dispatched.retryAfterSeconds ? 429 : 503 });
    }
    return NextResponse.json(dispatched);
  }

  if (data.action === 'verify_email_change') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    const cleanEmail = data.newEmail.trim().toLowerCase();
    const check = verifyCustomerOtp({
      purpose: 'email_change',
      targetKey: `${session.customerId}:${cleanEmail}`,
      submittedOtp: data.otpCode,
      customerId: session.customerId,
    });
    if (!check.valid) {
      return NextResponse.json({ success: false, errorBn: check.errorBn ?? 'ওটিপি কোড সঠিক নয়।' }, { status: 400 });
    }
    const updated = updateCustomerEmailVerified(session.customerId, cleanEmail);
    if (!updated.success) {
      return NextResponse.json(updated, { status: 409 });
    }
    return NextResponse.json({
      success: true,
      customerEmail: updated.email,
      messageBn: 'নতুন ইমেইল সফলভাবে যাচাই ও সংরক্ষণ করা হয়েছে।',
    });
  }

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
        totpCode: normalizeTotpInput(data.totpCode),
        skipPasswordCheckForBypass,
      });
      if (!enabled.success) return NextResponse.json(enabled, { status: 400 });
      const res = NextResponse.json({
        success: true,
        recoveryBackupCodes: enabled.recoveryBackupCodes,
        totpEnabled: true,
      });
      if (enabled.refreshedSessionToken) {
        appendCustomerSessionCookie(res, enabled.refreshedSessionToken, req);
      }
      return res;
    }
    const disabled = disableCustomerMfa(session, {
      currentPassword: data.currentPassword,
      totpCode: normalizeTotpInput(data.totpCode),
      skipPasswordCheckForBypass,
    });
    if (!disabled.success) return NextResponse.json(disabled, { status: 400 });
    const res = NextResponse.json({ success: true, totpEnabled: false });
    if (disabled.refreshedSessionToken) {
      appendCustomerSessionCookie(res, disabled.refreshedSessionToken, req);
    }
    return res;
  }

  if (data.action === 'change_password') {
    const token = req.cookies.get(CUSTOMER_SESSION_COOKIE_NAME)?.value;
    const session = verifyCustomerSessionToken(token);
    if (!session) return NextResponse.json({ success: false, errorBn: 'অ্যাকাউন্টে লগইন করুন।' }, { status: 401 });
    if (!checkRateLimit(`customer-password-change:${session.customerId}`, 5, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    if (
      !changeCustomerPassword(
        session,
        data.currentPassword,
        data.newPassword,
        data.totpCode ? normalizeTotpInput(data.totpCode) : undefined
      )
    ) {
      return NextResponse.json({ success: false, errorBn: 'বর্তমান পাসওয়ার্ড বা 2FA কোড সঠিক নয়।' }, { status: 401 });
    }
    const res = NextResponse.json({ success: true });
    clearCustomerSessionCookie(res, req);
    return res;
  }

  if (data.action === 'verify_mfa_login') {
    if (!checkRateLimit(`customer-mfa-login:${ip}`, 20, 15 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const verified = completeCustomerMfaLogin(
      data.mfaChallengeToken,
      normalizeTotpInput(data.totpCode)
    );
    if (!verified.success) return NextResponse.json(verified, { status: 401 });
    return sessionResponse(
      req,
      verified.sessionToken,
      verified.session,
      verified.identifier,
      linkAnalyticsOnSignIn(req, verified.session.customerId, { vid: data.vid, consentChoice: data.consentChoice }),
      true,
    );
  }

  if (data.action === 'register') {
    if (!checkRateLimit(`customer-register:${ip}`, 20, 60 * 60_000).allowed) {
      return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
    }
    const cleanPhone = normalizeBdPhone(data.phone);
    if (!cleanPhone) {
      return NextResponse.json({ success: false, errorBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।' }, { status: 400 });
    }
    const cleanEmail = data.email?.trim() ? data.email.trim().toLowerCase() : null;
    const result = registerPasswordCustomer({
      fullName: data.fullName,
      phone: cleanPhone,
      email: cleanEmail,
      password: data.password,
    });
    if (!result.success) {
      return NextResponse.json(result, { status: result.statusCode ?? 400 });
    }
    syncCustomerIdentityInStore({
      customerId: result.session.customerId,
      customerPublicId: result.customerPublicId,
      fullName: result.fullName,
      phone: result.phone,
    });
    return sessionResponse(
      req,
      result.sessionToken,
      result.session,
      result.identifier,
      linkAnalyticsOnSignIn(req, result.session.customerId, { vid: data.vid, consentChoice: data.consentChoice }),
      false,
    );
  }

  const identifier = data.identifier.includes('@')
    ? data.identifier.toLowerCase()
    : normalizeBdPhone(data.identifier);
  if (!identifier) {
    return NextResponse.json({ success: false, errorBn: 'নম্বর/ইমেইল বা পাসওয়ার্ড সঠিক নয়।' }, { status: 401 });
  }
  if (!checkRateLimit(`customer-password-identifier:${identifier}`, 10, 15 * 60_000).allowed) {
    return NextResponse.json({ success: false, errorBn: 'অনেক চেষ্টা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' }, { status: 429 });
  }
  const result = loginPasswordCustomer(
    identifier,
    data.password,
    data.totpCode ? normalizeTotpInput(data.totpCode) : undefined
  );
  if (!result.success) {
    if ('requiresTotp' in result && result.requiresTotp) {
      return NextResponse.json(result, { status: 200 });
    }
    if ('accountBlocked' in result && result.accountBlocked) {
      return NextResponse.json(result, { status: 403 });
    }
    return NextResponse.json(result, { status: 401 });
  }
  const profile = getCustomerSessionProfile(result.session);
  return sessionResponse(
    req,
    result.sessionToken,
    result.session,
    result.identifier,
    linkAnalyticsOnSignIn(req, result.session.customerId, { vid: data.vid, consentChoice: data.consentChoice }),
    profile?.totpEnabled ?? false,
  );
}

export const GET = backendRoute(handleGET, { commitAuthFailure: true });
export const POST = backendRoute(handlePOST, { commitAuthFailure: true });
