/**
 * Admin analytics aggregation endpoint — GET /api/admin/analytics
 * Server-side RBAC (same pattern as system-health route), computes all 5 view
 * DTOs from the analyticsEvents array inside the phase6 runtime document.
 * Revenue numbers are NEVER taken from analytics events — only from orders
 * (normal business records), per docs/lean/tracking-plan.md.
 *
 * [ASSUMED] — not run yet. Verify: pnpm --filter @workspace/api-server run typecheck.
 */
import { ApiRequest } from '@/src/lib/http';
import { backendRoute } from '@/src/lib/db/backend-route';
import { getActorSecurityContext } from '@/src/lib/admin/phase4a-service';
import { canAccessAdminWorkspace } from '@/src/types/permissions';
import {
  ADMIN_SESSION_COOKIE_NAME,
  extractAdminSessionTokenFromRequest,
  verifyAdminSessionToken,
} from '@/src/lib/security/crypto-session';
import { divisionName } from '@/src/lib/analytics/analytics-geo';
import {
  ANALYTICS_MAX_EVENTS,
  ANALYTICS_RAW_RETENTION_DAYS,
  readAnalyticsEvents,
  type AnalyticsEventRecord,
} from '@/src/lib/analytics/analytics-repository';

interface AnalyticsOverviewDTO {
  success: boolean;
  generatedAt: string;
  rangeDays: number;
  views: number;
  uniqueVisitors: number;
  sessions: number;
  newVisitors: number;
  returningVisitors: number;
  liveNow: number; // distinct sessions with a heartbeat in the last 5 minutes
  addToCarts: number;
  jsErrors: number;
  eventsStored: number;
  retentionDays: number;
  /** Free-tier guardrail: document size vs the hard cap (see docs/lean/00-recon.md §5.1). */
  storage: {
    eventsStored: number;
    maxEvents: number;
    estimatedBytes: number;
    warningAt: number;
  };
  series: Array<{ day: string; views: number; sessions: number; addToCarts: number }>;
  topProducts: Array<{ productId: string; views: number; dwellMs: number; dwellCount: number }>;
  /** Browser families / OS families seen in the window — answers "which browser breaks". */
  browsers: Array<{ browser: string; sessions: number }>;
  operatingSystems: Array<{ os: string; sessions: number }>;
  /** Country + division rollup (coarse, network-derived) and how much geo evidence exists. */
  geo: {
    country: Array<{ key: string; sessions: number }>;
    division: Array<{ key: string; nameBn?: string; nameEn?: string; sessions: number }>;
    coverage: Array<{ source: string; sessions: number }>;
  };
  /** Locale split — tells us whether the Bangla storefront needs the bytes. */
  locales: Array<{ locale: string; sessions: number }>;
  /** Third-party pixel status as CONFIGURED on this deployment (ids masked, never secrets). */
  pixels: {
    meta: { configured: boolean; maskedId: string | null };
    ga4: { configured: boolean; maskedId: string | null };
    noteBn: string;
    noteEn: string;
  };
  topSources: Array<{ source: string; sessions: number }>;
  devices: Array<{ device: string; sessions: number }>;
  hourly: Array<{ hour: number; views: number }>;
  funnel: Array<{ step: string; count: number }>;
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
    // An unavailable identity store is an authorization failure, not a server error:
    // fail closed with 403 so callers never mistake it for a retryable outage.
    return null;
  }
}

/** Asia/Dhaka is UTC+6 — a fixed offset, no DST. [TRACED] from tracking-plan. */
function dayKeyDhaka(ts: number): string {
  return new Date(ts + 6 * 3_600_000).toISOString().slice(0, 10);
}

function hourDhaka(ts: number): number {
  return new Date(ts + 6 * 3_600_000).getUTCHours();
}

export const GET = backendRoute(async (req: ApiRequest) => {
  const auth = authorizedStaff(req);
  if (!auth) {
    return Response.json(
      {
        success: false,
        code: 'FORBIDDEN',
        errorBn: 'শুধুমাত্র অনুমোদিত স্টাফ অ্যানালিটিক্স দেখতে পারবেন।',
        errorEn: 'Only authorized staff can access analytics.',
      },
      { status: 403 }
    );
  }

  const url = new URL(req.url);
  const rangeDaysRaw = Number(url.searchParams.get('days'));
  const rangeDays = Number.isFinite(rangeDaysRaw) && rangeDaysRaw > 0 && rangeDaysRaw <= 90 ? Math.round(rangeDaysRaw) : 7;

  const events: AnalyticsEventRecord[] = readAnalyticsEvents();
  const now = Date.now();
  const rangeStart = now - rangeDays * 24 * 3_600_000;
  const inRange = events.filter((e) => e.ts >= rangeStart && e.ts <= now);

  const uniqueVisitors = new Set<string>();
  const sessions = new Set<string>();
  const newVisitors = new Set<string>();
  const devices = new Map<string, number>();
  const browsers = new Map<string, number>();
  const operatingSystems = new Map<string, number>();
  const locales = new Map<string, number>();
  const geoCountries = new Map<string, Set<string>>();
  const geoDivisions = new Map<string, Set<string>>();
  const geoCoverage = new Map<string, Set<string>>();

  // Geo is attributed per SESSION (best evidence wins), not per event: one visitor opening
  // ten pages must not count as ten visitors from that district.
  const sessionGeo = new Map<
    string,
    { country?: string; region?: string; regionId?: number; src: string }
  >();
  const sources = new Map<string, number>();
  const hourly = new Map<number, number>();
  const series = new Map<string, { views: number; sessions: number; addToCarts: number }>();
  const productViews = new Map<string, number>();
  const productDwell = new Map<string, { totalMs: number; count: number }>();
  const funnelSteps = new Map<string, number>();
  const liveWindow = new Set<string>();
  let views = 0;
  let addToCarts = 0;
  let jsErrors = 0;

  for (const e of inRange) {
    if (e.sid) {
      const prev = sessionGeo.get(e.sid) ?? { src: 'none' };
      const srcRank = { none: 0, edge: 1, account: 2, checkout: 3, gps: 4 } as const;
      const nextSrc = (e.geoSrc ?? 'none') as keyof typeof srcRank;
      const useIt = (srcRank[nextSrc] ?? 0) >= (srcRank[prev.src as keyof typeof srcRank] ?? 0);
      sessionGeo.set(e.sid, {
        country: useIt ? e.country ?? prev.country : prev.country,
        region: useIt ? e.region ?? prev.region : prev.region,
        regionId: useIt ? e.region_id ?? prev.regionId : prev.regionId,
        src: useIt ? nextSrc : prev.src,
      });
    }
    if (e.vid) uniqueVisitors.add(e.vid);
    if (e.sid) {
      sessions.add(e.sid);
      if (e.type === 'session_start') {
        if (e.device) devices.set(e.device, (devices.get(e.device) ?? 0) + 1);
        if (e.browser) browsers.set(e.browser, (browsers.get(e.browser) ?? 0) + 1);
        if (e.os) operatingSystems.set(e.os, (operatingSystems.get(e.os) ?? 0) + 1);
        if (e.locale) locales.set(e.locale, (locales.get(e.locale) ?? 0) + 1);
        const source = e.utm_source || e.ref || 'direct';
        sources.set(source, (sources.get(source) ?? 0) + 1);
        if (e.new_visitor && e.vid) newVisitors.add(e.vid);
      }
      if (e.type === 'heartbeat' && e.ts >= now - 5 * 60_000) liveWindow.add(e.sid);
    }
    if (e.type === 'page_view') {
      views += 1;
      const day = dayKeyDhaka(e.ts);
      const row = series.get(day) ?? { views: 0, sessions: 0, addToCarts: 0 };
      row.views += 1;
      series.set(day, row);
      hourly.set(hourDhaka(e.ts), (hourly.get(hourDhaka(e.ts) ?? 0) ?? 0) + 1);
    }
    if (e.type === 'product_view' && e.product_id) {
      productViews.set(e.product_id, (productViews.get(e.product_id) ?? 0) + 1);
      funnelSteps.set('product_view', (funnelSteps.get('product_view') ?? 0) + 1);
    }
    if (e.type === 'product_dwell' && e.product_id) {
      const agg = productDwell.get(e.product_id) ?? { totalMs: 0, count: 0 };
      agg.totalMs += e.dwell_ms ?? 0;
      agg.count += 1;
      productDwell.set(e.product_id, agg);
    }
    if (e.type === 'add_to_cart') {
      addToCarts += 1;
      funnelSteps.set('add_to_cart', (funnelSteps.get('add_to_cart') ?? 0) + 1);
      const day = dayKeyDhaka(e.ts);
      const row = series.get(day) ?? { views: 0, sessions: 0, addToCarts: 0 };
      row.addToCarts += 1;
      series.set(day, row);
    }
    if (e.type === 'checkout_step') funnelSteps.set('checkout', (funnelSteps.get('checkout') ?? 0) + 1);
    if (e.type === 'js_error' || e.type === 'api_failure') jsErrors += 1;
  }

  // Funnel purchase step is server truth: orders in range come from the ERP
  // orders document, never from browser events. Minimal read via phase6's own
  // order-derived helpers is out of scope here — purchase count is left to the
  // dashboard's existing order summaries [TRACED]; funnel shows view→cart→checkout.

  for (const [sid, geo] of sessionGeo) {
    if (geo.country) {
      const set = geoCountries.get(geo.country) ?? new Set<string>();
      set.add(sid);
      geoCountries.set(geo.country, set);
    }
    if (geo.region) {
      const key = geo.regionId ? `div:${geo.regionId}` : `name:${geo.region}`;
      const set = geoDivisions.get(key) ?? new Set<string>();
      set.add(sid);
      geoDivisions.set(key, set);
    }
    const cover = geoCoverage.get(geo.src) ?? new Set<string>();
    cover.add(sid);
    geoCoverage.set(geo.src, cover);
  }

  const divisionMeta = (key: string) =>
    key.startsWith('div:') ? divisionName(Number(key.slice(4))) : undefined;

  // Pixel identifiers are build-time public values; show only a masked tail so an admin can
  // confirm "the right pixel", without putting a full id in a screenshot or a support ticket.
  const maskPixel = (value: string | undefined, keep: number) =>
    value && value.length > keep ? `${'•'.repeat(Math.max(2, value.length - keep))}${value.slice(-keep)}` : value ?? null;
  const metaPixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? '';
  const ga4Id = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID?.trim() ?? '';

  const payload: AnalyticsOverviewDTO = {
    success: true,
    generatedAt: new Date().toISOString(),
    rangeDays,
    views,
    uniqueVisitors: uniqueVisitors.size,
    sessions: sessions.size,
    newVisitors: newVisitors.size,
    returningVisitors: Math.max(0, uniqueVisitors.size - newVisitors.size),
    liveNow: liveWindow.size,
    addToCarts,
    jsErrors,
    eventsStored: events.length,
    retentionDays: ANALYTICS_RAW_RETENTION_DAYS,
    storage: {
      eventsStored: events.length,
      maxEvents: ANALYTICS_MAX_EVENTS,
      // Measured on the stored array, so the widget reflects real document growth.
      estimatedBytes: JSON.stringify(events).length,
      warningAt: Math.round(ANALYTICS_MAX_EVENTS * 0.7),
    },
    series: [...series.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, v]) => ({ day, ...v })),
    topProducts: [...productViews.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 20)
      .map(([productId, count]) => ({
        productId,
        views: count,
        dwellMs: productDwell.get(productId)?.totalMs ?? 0,
        dwellCount: productDwell.get(productId)?.count ?? 0,
      })),
    topSources: [...sources.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([source, count]) => ({ source, sessions: count })),
    devices: [...devices.entries()]
      .sort(([, a], [, b]) => b - a)
      .map(([device, count]) => ({ device, sessions: count })),
    browsers: [...browsers.entries()]
      .sort(([, a], [, b]) => b - a)
      .map(([browser, count]) => ({ browser, sessions: count })),
    operatingSystems: [...operatingSystems.entries()]
      .sort(([, a], [, b]) => b - a)
      .map(([os, count]) => ({ os, sessions: count })),
    locales: [...locales.entries()]
      .sort(([, a], [, b]) => b - a)
      .map(([locale, count]) => ({ locale, sessions: count })),
    geo: {
      country: [...geoCountries.entries()]
        .sort(([, a], [, b]) => b.size - a.size)
        .slice(0, 20)
        .map(([key, set]) => ({ key, sessions: set.size })),
      division: [...geoDivisions.entries()]
        .sort(([, a], [, b]) => b.size - a.size)
        .slice(0, 20)
        .map(([key, set]) => {
          const meta = divisionMeta(key);
          return {
            key,
            ...(meta ? { nameBn: meta.nameBn, nameEn: meta.nameEn } : {}),
            sessions: set.size,
          };
        }),
      coverage: [...geoCoverage.entries()]
        .sort(([, a], [, b]) => b.size - a.size)
        .map(([source, set]) => ({ source, sessions: set.size })),
    },
    pixels: {
      meta: {
        configured: Boolean(metaPixelId),
        maskedId: maskPixel(metaPixelId, 4),
      },
      ga4: {
        configured: Boolean(ga4Id),
        maskedId: maskPixel(ga4Id, 4),
      },
      noteBn:
        'পিক্সেল আইডি শুধু বিল্ড-টাইম পাবলিক আইডি; শেষ ৪ অক্ষর দেখানো হয়। সম্মতি ছাড়া কোনো স্ক্রিপ্ট লোড হয় না।',
      noteEn:
        'Pixel ids are build-time public identifiers; only the last 4 characters are shown. Nothing loads without consent.',
    },
    hourly: [...hourly.entries()]
      .sort(([a], [b]) => a - b)
      .map(([hour, count]) => ({ hour, views: count })),
    funnel: [
      { step: 'product_view', count: funnelSteps.get('product_view') ?? 0 },
      { step: 'add_to_cart', count: funnelSteps.get('add_to_cart') ?? 0 },
      { step: 'checkout', count: funnelSteps.get('checkout') ?? 0 },
    ],
  };

  return Response.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
});
