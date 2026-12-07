/**
 * Admin visitor-visibility endpoint — GET /api/admin/analytics/visibility
 *
 * Answers the operational questions the aggregate analytics screen cannot:
 *   - who is on the shop right now, and for how long
 *   - which products each visitor read, and how far down they scrolled
 *   - which district / division / country they are in (and how we know)
 *   - what network they are on and which endpoints are failing them
 *   - a masked IP digest for support correlation — never a raw address
 *
 * Authorization mirrors the existing analytics route: a verified admin session whose role
 * still matches the stored actor AND who is a super admin. Fails closed with 403.
 *
 * Privacy: no name, phone, email or street address leaves this endpoint. Account handles are
 * masked here (the pure aggregation module never receives a raw identifier).
 */
import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { getActorSecurityContext, readAdminStore } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import {
  ADMIN_SESSION_COOKIE_NAME,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
} from '@/src/lib/security/crypto-session';
import {
  ANALYTICS_MAX_EVENTS,
  ANALYTICS_RAW_RETENTION_DAYS,
  readAnalyticsEvents,
  type AnalyticsEventRecord,
} from '@/src/lib/analytics/analytics-repository';
import {
  computeConnectivitySummary,
  computeGeoBreakdown,
  computeLiveVisitors,
  computeProductFunnel,
  computeVisitorJourneys,
  LIVE_WINDOW_MS,
} from '@/src/lib/analytics/analytics-visibility';
import { maskAccountHandle } from '@/src/lib/analytics/analytics-geo';
import { readErpState } from '@/src/lib/db/repository';
import type {
  AnalyticsConnectivitySummary,
  AnalyticsGeoBreakdown,
  AnalyticsLiveVisitorRow,
  AnalyticsProductFunnelRow,
  AnalyticsVisitorJourneyRow,
} from '@/src/lib/analytics/analytics-types';

interface VisibilityDTO {
  success: boolean;
  generatedAt: string;
  rangeDays: number;
  liveWindowSeconds: number;
  live: {
    liveNow: number;
    rows: AnalyticsLiveVisitorRow[];
  };
  products: AnalyticsProductFunnelRow[];
  geo: AnalyticsGeoBreakdown;
  journeys: {
    totalVisitors: number;
    rows: AnalyticsVisitorJourneyRow[];
  };
  connectivity: AnalyticsConnectivitySummary;
  privacy: {
    noteBn: string;
    noteEn: string;
    rawIpStored: false;
    geoPrecision: string[];
    retentionDays: number;
  };
  storage: { eventsStored: number; maxEvents: number };
}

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
      canAccessAdminWorkspace(actor) &&
      actor.roleSlug === 'super_admin'
      ? { actor, session }
      : null;
  } catch {
    return null;
  }
}

/** Best-effort account label: email first (easy to recognise), else the last digits of a phone. */
function buildAccountLabelResolver(): (customerId: string) => string | null {
  const byCustomer = new Map<string, string | null>();
  try {
    const state = readErpState();
    for (const [customerId, profile] of Object.entries(state.customerProfiles ?? {})) {
      byCustomer.set(customerId, maskAccountHandle(profile.email || profile.phone));
    }
  } catch {
    /* an unreadable order store must not break the board */
  }
  return (customerId: string) => {
    if (!byCustomer.has(customerId)) {
      // Unknown accounts are labelled, never revealed.
      byCustomer.set(customerId, `#${customerId.slice(-4)}`);
    }
    return byCustomer.get(customerId) ?? null;
  };
}

function catalogRefs() {
  try {
    return readErpState().products.map((p) => ({
      productId: p.productId,
      nameBn: p.nameBn,
      nameEn: p.nameEn,
      slug: p.slug,
    }));
  } catch {
    return [];
  }
}

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorizedStaff(req);
  if (!auth) {
    return Response.json(
      {
        success: false,
        code: 'FORBIDDEN',
        errorBn: 'শুধুমাত্র অনুমোদিত স্টাফ ভিজিটর ভিজিবিলিটি দেখতে পারবেন।',
        errorEn: 'Only authorized staff can access visitor visibility.',
      },
      { status: 403 },
    );
  }

  const url = new URL(req.url);
  const rangeDaysRaw = Number(url.searchParams.get('days'));
  const rangeDays =
    Number.isFinite(rangeDaysRaw) && rangeDaysRaw > 0 && rangeDaysRaw <= 90
      ? Math.round(rangeDaysRaw)
      : 1;
  const now = Date.now();
  const rangeStart = now - rangeDays * 24 * 3_600_000;

  const allEvents: AnalyticsEventRecord[] = readAnalyticsEvents();
  const inRange = allEvents.filter(
    (e) => Number.isFinite(e.ts) && e.ts >= rangeStart && e.ts <= now + 60_000,
  );

  const accountLabel = buildAccountLabelResolver();
  const catalog = catalogRefs();

  const live = computeLiveVisitors({ events: allEvents, now, accountLabel });
  const products = computeProductFunnel({ events: inRange, catalog });
  const geo = computeGeoBreakdown({ events: inRange });
  const journeys = computeVisitorJourneys({ events: inRange, accountLabel });
  const connectivity = computeConnectivitySummary({ events: inRange });

  const payload: VisibilityDTO = {
    success: true,
    generatedAt: new Date(now).toISOString(),
    rangeDays,
    liveWindowSeconds: Math.round(LIVE_WINDOW_MS / 1000),
    live,
    products,
    geo,
    journeys,
    connectivity,
    privacy: {
      noteBn:
        'কোনো নাম, ফোন বা ঠিকানা সংরক্ষণ করা হয় না। আইপি শুধু ঘূর্ণায়মান সল্ট দিয়ে হ্যাশ করা সংক্ষিপ্ত কোড হিসেবে থাকে; দেশ/বিভাগ নেটওয়ার্ক থেকে মোটাভাবে অনুমান করা, জেলা আসে গ্রাহকের নিজের দেওয়া ঠিকানা থেকে।',
      noteEn:
        'No name, phone or address is stored. The IP is only a short salted, rotating digest; country/division are coarse network estimates, while district comes from the address the customer typed themselves.',
      rawIpStored: false,
      geoPrecision: ['country', 'division', 'district (visitor-provided)', 'gps-2dp (opt-in)'],
      retentionDays: ANALYTICS_RAW_RETENTION_DAYS,
    },
    storage: { eventsStored: allEvents.length, maxEvents: ANALYTICS_MAX_EVENTS },
  };

  return Response.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
});
