/**
 * Customer 360 privacy route.
 *
 *   GET  ?phoneKey=…            → consent record + linked analytics activity (server-assembled)
 *   POST { action: 'reveal' }    → audited full-phone reveal
 *   POST { action: 'export' }    → audited, server-assembled data-subject access payload
 *   POST { action: 'anonymize' } → audited erasure of identity fields; orders/tax stay intact
 *
 * The consent record itself is written at sign-in (see lib/analytics/analytics-link.ts); this
 * route only reads it back, so there is no manual "record consent" action to misuse.
 *
 * Authorization: every action requires a staff admin session. `export` and `anonymize`
 * additionally require super-admin, because they either hand out a full copy of a person's
 * data or destroy identity — the same bar as the system-level admin actions.
 * A missing/unavailable identity store answers 403, never 503.
 *
 * Money is never recomputed here: order totals keep whatever the order recorded
 * (revenue stays order-derived). Anonymise touches only identifying strings.
 */
import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import {
  ADMIN_SESSION_COOKIE_NAME,
  assertJsonBodySize,
  checkRateLimit,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
  verifyOriginAndCsrf,
} from '@/src/lib/security/crypto-session';
import {
  activityForCustomerIds,
  consentRecordForCustomer,
  customerIdsForPhoneKey,
  scrubAnalyticsForCustomerIds,
} from '@/src/lib/analytics/analytics-link';

const ANONYMIZED_NAME = 'ANONYMIZED CUSTOMER';
/** Shared placeholder for every string identity field (street, landmark, notes). */
const ANONYMIZED_TEXT = 'ANONYMIZED';
const ANONYMIZED_PHONE = '01000000000';

interface CustomerPrivacyRequest {
  action: 'reveal' | 'export' | 'anonymize';
  /** normalized BD phone key, as used across the CRM panels */
  phoneKey: string;
  /** client acknowledgement; the erasure itself is irreversible */
  confirm?: string;
}

interface CustomerActivityEntryDTO {
  ts: number;
  type: string;
  path: string | null;
  productId: string | null;
  dwellSeconds: number | null;
  scrollPct: number | null;
}

interface CustomerPrivacyResponse {
  success: boolean;
  code?: string;
  errorBn?: string;
  errorEn?: string;
  /** reveal action only: the full phone for the operator, never stored */
  fullPhone?: string;
  /** export action only: the customer's own data payload */
  exportPayload?: Record<string, unknown>;
  /** activity/export: linked first-party analytics, newest first */
  activity?: CustomerActivityEntryDTO[];
  consent?: { choice: string; version: number; recordedAt: string } | null;
  /** anonymize only */
  anonymized?: {
    ordersScrubbed: number;
    profilesScrubbed: number;
    principalsScrubbed: number;
    eventsUnlinked: number;
    linksRemoved: number;
  };
}

type AuthorizedActor = NonNullable<ReturnType<typeof getActorSecurityContext>>;

function authorizedStaff(req: ApiRequest) {
  try {
    const rawToken =
      req.cookies?.get?.(ADMIN_SESSION_COOKIE_NAME)?.value ??
      extractAdminSessionTokenFromRequest(req);
    const session = verifyAdminSessionToken(rawToken);
    const actor =
      session && session.purpose !== 'enrollment'
        ? getActorSecurityContext(session.userId)
        : null;
    return session &&
      actor &&
      session.roleSlug === actor.roleSlug &&
      canAccessAdminWorkspace(actor)
      ? { actor, session }
      : null;
  } catch {
    // Fail closed with 403 when the identity store is unavailable, never 503.
    return null;
  }
}

function isSuperAdmin(actor: AuthorizedActor): boolean {
  return actor.roleSlug === 'super_admin';
}

const forbidden = (messageBn: string, messageEn: string) =>
  Response.json(
    { success: false, code: 'FORBIDDEN', errorBn: messageBn, errorEn: messageEn } satisfies CustomerPrivacyResponse,
    { status: 403 }
  );

function parsePhoneKey(raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.slice(0, 20) : '';
  return /^[0-9]{11}$/.test(value) ? value : null;
}

/** Names/emails/addresses of this customer, read from real order history and the profile store. */
async function assembleCustomerData(phoneKey: string) {
  const { readErpState } = await import('@/src/lib/db/repository');
  const { normalizeBdPhone } = await import('@/src/lib/validators');
  const state = readErpState();

  // The raw fallback keeps anonymised orders (placeholder phone) resolvable for the operator.
  const orders = state.orders.filter(
    (order) => (normalizeBdPhone(order.customerPhone) ?? order.customerPhone) === phoneKey
  );
  const orderIds = new Set(orders.map((order) => order.id));
  const lines = state.orderLines.filter((line) => orderIds.has(line.orderId));

  const addresses = new Map<string, Record<string, unknown>>();
  for (const order of orders) {
    const key = [order.districtNameBn, order.upazilaNameBn, order.streetAddress, order.landmark].join('|');
    if (!addresses.has(key)) {
      addresses.set(key, {
        districtNameBn: order.districtNameBn,
        upazilaNameBn: order.upazilaNameBn,
        streetAddress: order.streetAddress,
        landmark: order.landmark,
        postCode: order.postCode ?? null,
        recipientCity: order.recipientCity ?? null,
      });
    }
  }

  const profiles = Object.entries(state.customerProfiles ?? {})
    .filter(([, profile]) => normalizeBdPhone(profile.phone) === phoneKey)
    .map(([customerId, profile]) => ({ ...profile, customerId }));

  const emails = new Set<string>();
  for (const order of orders) if (order.customerEmail) emails.add(order.customerEmail);
  for (const profile of profiles) if (profile.email) emails.add(profile.email);

  return {
    orders,
    lines,
    addresses: [...addresses.values()],
    profiles,
    emails: [...emails],
    names: [...new Set(orders.map((order) => order.customerName))],
  };
}

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorizedStaff(req);
  if (!auth) return forbidden('শুধুমাত্র অনুমোদিত স্টাফ গ্রাহকের তথ্য দেখতে পারবেন।', 'Only authorized staff can access customer privacy data.');

  const phoneKey = parsePhoneKey(new URL(req.url).searchParams.get('phoneKey'));
  if (!phoneKey) {
    return Response.json(
      { success: false, code: 'INVALID_PHONE_KEY', errorEn: 'A valid phone key is required.' } satisfies CustomerPrivacyResponse,
      { status: 400 }
    );
  }

  const customerIds = customerIdsForPhoneKey(phoneKey);

  return Response.json(
    {
      success: true,
      consent: customerIds.map(consentRecordForCustomer).find((record) => record !== null) ?? null,
      activity: activityForCustomerIds(customerIds, { sinceMs: Date.now() - 90 * 24 * 60 * 60_000, limit: 50 }),
    } satisfies CustomerPrivacyResponse,
    { status: 200 }
  );
});

export const POST = backendRoute(async (req: ApiRequest) => {
  const auth = authorizedStaff(req);
  if (!auth) {
    return forbidden('শুধুমাত্র অনুমোদিত স্টাফ গ্রাহকের তথ্য দেখতে পারবেন।', 'Only authorized staff can access customer privacy actions.');
  }
  const csrf = verifyOriginAndCsrf(req, auth.session);
  if (!csrf.ok) {
    return forbidden(
      csrf.errorBn ?? 'উৎস এবং CSRF যাচাইকরণ ব্যর্থ হয়েছে।',
      'Origin and CSRF verification failed.'
    );
  }

  const raw = await req.text();
  if (!assertJsonBodySize(raw, 8 * 1024).ok) {
    return Response.json({ success: false, code: 'PAYLOAD_TOO_LARGE' } satisfies CustomerPrivacyResponse, { status: 413 });
  }

  let body: CustomerPrivacyRequest;
  try {
    body = JSON.parse(raw) as CustomerPrivacyRequest;
  } catch {
    return Response.json({ success: false, code: 'INVALID_JSON' } satisfies CustomerPrivacyResponse, { status: 400 });
  }

  const phoneKey = parsePhoneKey(body.phoneKey);
  if (!phoneKey) {
    return Response.json(
      { success: false, code: 'INVALID_PHONE_KEY', errorBn: 'সঠিক ফোন কী প্রয়োজন।', errorEn: 'A valid phone key is required.' } satisfies CustomerPrivacyResponse,
      { status: 400 }
    );
  }

  if (!checkRateLimit(`cust-privacy:${auth.actor.userId}`, 20, 60_000).allowed) {
    return Response.json({ success: false, code: 'RATE_LIMITED' } satisfies CustomerPrivacyResponse, { status: 429 });
  }

  // Lazy import avoids cycles: phase4a exports the audit + admin-store helpers.
  const { appendImmutableAuditLog, readAdminStore, writeAdminStore } = await import('@/src/lib/admin/phase4a-service');
  const { normalizeBdPhone } = await import('@/src/lib/validators');
  const { createHash } = await import('node:crypto');

  const audit = (actionCode: string, targetId: string, summaryBn: string, metadata: Record<string, unknown>) => {
    const store = readAdminStore();
    appendImmutableAuditLog(store, {
      actorUserId: auth.actor.userId,
      actorUsername: auth.session.username,
      actorRole: auth.actor.roleSlug,
      actionCode,
      targetType: 'user',
      targetId,
      summaryBn,
      metadata,
    });
    writeAdminStore(store);
  };

  if (body.action === 'reveal') {
    const full = normalizeBdPhone(phoneKey) || phoneKey;
    audit('CUSTOMER_PII_REVEALED', phoneKey, `স্টাফ গ্রাহকের সম্পূর্ণ ফোন নম্বর দেখেছেন (${phoneKey.slice(0, 4)}•••••)।`, { phoneKey });
    return Response.json({ success: true, fullPhone: full } satisfies CustomerPrivacyResponse, { status: 200 });
  }

  if (body.action === 'export') {
    if (!isSuperAdmin(auth.actor)) {
      return forbidden('ডেটা এক্সপোর্ট শুধুমাত্র সুপার অ্যাডমিন করতে পারবেন।', 'Only a super admin can export customer data.');
    }
    const customerIds = customerIdsForPhoneKey(phoneKey);
    const data = await assembleCustomerData(phoneKey);
    const activity = activityForCustomerIds(customerIds, { limit: 200 });
    const consent = customerIds.map(consentRecordForCustomer).find((record) => record !== null) ?? null;

    const exportPayload = {
      generatedAt: new Date().toISOString(),
      phoneKey,
      customerIds,
      customer: {
        names: data.names,
        emails: data.emails,
        phone: normalizeBdPhone(phoneKey) || phoneKey,
        profiles: data.profiles,
      },
      orders: data.orders.map((order) => ({
        id: order.id,
        orderNo: order.orderNo,
        createdAt: order.createdAt,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        deliveryMethod: order.deliveryMethod,
        districtNameBn: order.districtNameBn,
        upazilaNameBn: order.upazilaNameBn,
        streetAddress: order.streetAddress,
        landmark: order.landmark,
        subtotalPoisha: order.subtotalPoisha,
        discountPoisha: order.discountPoisha,
        deliveryChargePoisha: order.deliveryChargePoisha,
        totalPayablePoisha: order.totalPayablePoisha,
        advancePaidPoisha: order.advancePaidPoisha,
        codCollectablePoisha: order.codCollectablePoisha,
      })),
      orderLines: data.lines.map((line) => ({
        orderId: line.orderId,
        productNameBn: line.productNameBn,
        publicSku: line.publicSku,
        quantity: line.quantity,
        weightGrams: line.weightGrams,
      })),
      addresses: data.addresses,
      analytics: activity,
      consent,
    };

    audit('CUSTOMER_DATA_EXPORTED', phoneKey, 'গ্রাহকের নিজের তথ্য সার্ভার থেকে এক্সপোর্ট করা হয়েছে (DSR)।', {
      phoneKey,
      orders: exportPayload.orders.length,
      events: activity.length,
    });
    return Response.json({ success: true, exportPayload } satisfies CustomerPrivacyResponse, { status: 200 });
  }

  if (body.action === 'anonymize') {
    if (!isSuperAdmin(auth.actor)) {
      return forbidden('গ্রাহকের পরিচয় মুছে ফেলা শুধুমাত্র সুপার অ্যাডমিন করতে পারবেন।', 'Only a super admin can anonymize a customer.');
    }
    if (body.confirm !== 'ANONYMIZE') {
      return Response.json(
        {
          success: false,
          code: 'CONFIRMATION_REQUIRED',
          errorBn: 'নিশ্চিত করতে confirm = "ANONYMIZE" পাঠান।',
          errorEn: 'Send confirm = "ANONYMIZE" to proceed.',
        } satisfies CustomerPrivacyResponse,
        { status: 400 }
      );
    }

    const { readErpState, writeErpState } = await import('@/src/lib/db/repository');
    const customerIds = customerIdsForPhoneKey(phoneKey);
    const state = readErpState();
    let ordersScrubbed = 0;

    state.orders = state.orders.map((order) => {
      if (normalizeBdPhone(order.customerPhone) !== phoneKey) return order;
      ordersScrubbed += 1;
      // Identity fields only: totals, statuses, courier and tax-relevant amounts stay as recorded.
      return {
        ...order,
        customerName: ANONYMIZED_NAME,
        customerPhone: ANONYMIZED_PHONE,
        customerEmail: null,
        streetAddress: ANONYMIZED_TEXT,
        landmark: ANONYMIZED_TEXT,
        specialInstruction: undefined,
        customerNote: undefined,
        internalStaffNote: undefined,
        manualPaymentTrxId: null,
        customerId: null,
      };
    });

    let profilesScrubbed = 0;
    const profiles = state.customerProfiles ?? {};
    for (const [customerId, profile] of Object.entries(profiles)) {
      if (normalizeBdPhone(profile.phone) !== phoneKey) continue;
      profilesScrubbed += 1;
      profiles[customerId] = {
        ...profile,
        fullName: ANONYMIZED_NAME,
        phone: ANONYMIZED_PHONE,
        email: null,
        streetAddress: ANONYMIZED_TEXT,
        landmark: ANONYMIZED_TEXT,
        updatedAt: new Date().toISOString(),
      };
    }
    state.customerProfiles = profiles;
    writeErpState(state);

    // Accounts are identity too: strip the phone/email, disable sign-in, revoke sessions.
    const { anonymizeCustomerPrincipals } = await import('@/src/lib/security/crypto-session');
    const principalsScrubbed = anonymizeCustomerPrincipals(normalizeBdPhone(phoneKey) || phoneKey, ANONYMIZED_PHONE);

    // The phone must not survive anywhere else in the admin store either.
    const adminStore = readAdminStore();
    if (adminStore.blacklistedPhones && phoneKey in adminStore.blacklistedPhones) {
      delete adminStore.blacklistedPhones[phoneKey];
      writeAdminStore(adminStore);
    }

    const analyticsResult = scrubAnalyticsForCustomerIds(customerIds);

    // The audit row must not re-store the erased identifier.
    const targetHash = createHash('sha256').update(phoneKey).digest('hex').slice(0, 16);
    audit(
      'CUSTOMER_ANONYMIZED',
      `anonymized:${targetHash}`,
      'গ্রাহকের পরিচয় (নাম, ফোন, ঠিকানা) মুছে ফেলা হয়েছে; অর্ডার ও আর্থিক রেকর্ড অপরিবর্তিত।',
      {
        targetHash,
        ordersScrubbed,
        profilesScrubbed,
        principalsScrubbed,
        eventsUnlinked: analyticsResult.eventsUnlinked,
        orderHistoryPreserved: true,
      }
    );

    return Response.json(
      {
        success: true,
        anonymized: {
          ordersScrubbed,
          profilesScrubbed,
          principalsScrubbed,
          eventsUnlinked: analyticsResult.eventsUnlinked,
          linksRemoved: analyticsResult.linksRemoved,
        },
      } satisfies CustomerPrivacyResponse,
      { status: 200 }
    );
  }

  return Response.json(
    { success: false, code: 'UNKNOWN_ACTION', errorBn: 'অজানা অ্যাকশন।', errorEn: 'Unknown action.' } satisfies CustomerPrivacyResponse,
    { status: 400 }
  );
});
