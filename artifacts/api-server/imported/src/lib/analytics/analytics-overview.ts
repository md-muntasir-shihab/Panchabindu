/**
 * Pure aggregation engine for GET /api/admin/analytics.
 * Extracted from the route handler so every metric (live window, daily series,
 * previous-period comparison, visitor split, funnel, top products, sources,
 * devices, hourly distribution, Core Web Vitals p75, grouped JS/API errors)
 * is deterministic and directly unit-testable.
 *
 * Asia/Dhaka is UTC+6 with no DST.
 */
import {
  ANALYTICS_MAX_EVENTS,
  ANALYTICS_RAW_RETENTION_DAYS,
  type AnalyticsEventRecord,
} from './analytics-repository';
import { dayKeyDhaka } from './analytics-maintenance';

export const LIVE_WINDOW_MS = 5 * 60_000;
const DAY_MS = 24 * 3_600_000;

export interface AnalyticsCatalogProductRef {
  productId: string;
  nameBn: string;
  nameEn: string;
  slug?: string;
}

export interface AnalyticsOrderRef {
  createdAt?: string;
  status?: string;
}

export type WebVitalRating = 'good' | 'needs_improvement' | 'poor' | 'no_data';

export interface WebVitalMetricSummary {
  p75: number | null;
  count: number;
  goodPct: number;
  rating: WebVitalRating;
}

export interface GroupedAnalyticsError {
  id: string;
  kind: 'js_error' | 'api_failure';
  signature: string;
  path: string;
  status: number | null;
  count: number;
  affectedSessions: number;
  lastSeen: string;
  avgLatencyMs: number | null;
  sampleStack: string | null;
}

export interface AnalyticsSeriesPoint {
  day: string;
  views: number;
  sessions: number;
  addToCarts: number;
}

export interface AnalyticsPreviousPeriodDTO {
  views: number;
  uniqueVisitors: number;
  sessions: number;
  newVisitors: number;
  returningVisitors: number;
  addToCarts: number;
  jsErrors: number;
  purchases: number;
  series: AnalyticsSeriesPoint[];
}

export interface AnalyticsOverviewDTO {
  success: boolean;
  generatedAt: string;
  rangeDays: number;
  views: number;
  uniqueVisitors: number;
  sessions: number;
  newVisitors: number;
  returningVisitors: number;
  liveNow: number;
  addToCarts: number;
  jsErrors: number;
  eventsStored: number;
  retentionDays: number;
  storage: {
    eventsStored: number;
    maxEvents: number;
    estimatedBytes: number;
    warningAt: number;
  };
  previous: AnalyticsPreviousPeriodDTO;
  series: AnalyticsSeriesPoint[];
  topProducts: Array<{
    productId: string;
    nameBn?: string;
    nameEn?: string;
    slug?: string;
    views: number;
    addToCarts: number;
    dwellMs: number;
    dwellCount: number;
    scrollSum: number;
    scrollCount: number;
  }>;
  topSources: Array<{ source: string; sessions: number }>;
  devices: Array<{ device: string; sessions: number }>;
  hourly: Array<{ hour: number; views: number }>;
  funnel: Array<{ step: string; count: number }>;
  webVitals: {
    lcp: WebVitalMetricSummary;
    inp: WebVitalMetricSummary;
    cls: WebVitalMetricSummary;
  };
  errorGroups: GroupedAnalyticsError[];
}

function hourDhaka(ts: number): number {
  return new Date(ts + 6 * 3_600_000).getUTCHours();
}

function buildDayKeys(endTs: number, rangeDays: number): string[] {
  const keys: string[] = [];
  for (let offset = rangeDays - 1; offset >= 0; offset -= 1) {
    keys.push(dayKeyDhaka(endTs - offset * DAY_MS));
  }
  return keys;
}

function percentile75(samples: number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.75) - 1);
  return sorted[idx];
}

function summarizeVital(
  samples: number[],
  goodThreshold: number,
  poorThreshold: number,
  roundDecimals = 0,
): WebVitalMetricSummary {
  if (samples.length === 0) {
    return { p75: null, count: 0, goodPct: 0, rating: 'no_data' };
  }
  const rawP75 = percentile75(samples) ?? 0;
  const factor = 10 ** roundDecimals;
  const p75 = Math.round(rawP75 * factor) / factor;
  const goodCount = samples.filter((v) => v <= goodThreshold).length;
  const goodPct = Math.round((goodCount / samples.length) * 100);
  const rating: WebVitalRating =
    p75 <= goodThreshold
      ? 'good'
      : p75 <= poorThreshold
      ? 'needs_improvement'
      : 'poor';
  return { p75, count: samples.length, goodPct, rating };
}

function countOrdersInDayWindow(
  orders: AnalyticsOrderRef[],
  dayKeySet: Set<string>,
): number {
  let count = 0;
  for (const order of orders) {
    if (!order.createdAt) continue;
    if (order.status === 'cancelled') continue;
    const createdMs = Date.parse(order.createdAt);
    if (!Number.isFinite(createdMs)) continue;
    if (dayKeySet.has(dayKeyDhaka(createdMs))) {
      count += 1;
    }
  }
  return count;
}

function aggregateWindowMetrics(
  windowEvents: AnalyticsEventRecord[],
  dayKeys: string[],
  orders: AnalyticsOrderRef[],
): AnalyticsPreviousPeriodDTO {
  const uniqueVisitors = new Set<string>();
  const sessions = new Set<string>();
  const newVisitors = new Set<string>();
  const seriesMap = new Map<
    string,
    { views: number; sessions: Set<string>; addToCarts: number }
  >();
  for (const day of dayKeys) {
    seriesMap.set(day, { views: 0, sessions: new Set<string>(), addToCarts: 0 });
  }

  let views = 0;
  let addToCarts = 0;
  let jsErrors = 0;

  for (const e of windowEvents) {
    const day = dayKeyDhaka(e.ts);
    const dayRow = seriesMap.get(day);
    if (e.vid) uniqueVisitors.add(e.vid);
    if (e.sid) {
      sessions.add(e.sid);
      if (dayRow) dayRow.sessions.add(e.sid);
      if (e.type === 'session_start' && e.new_visitor && e.vid) {
        newVisitors.add(e.vid);
      }
    }
    if (e.type === 'page_view') {
      views += 1;
      if (dayRow) dayRow.views += 1;
    }
    if (e.type === 'add_to_cart') {
      addToCarts += 1;
      if (dayRow) dayRow.addToCarts += 1;
    }
    if (e.type === 'js_error' || e.type === 'api_failure') {
      jsErrors += 1;
    }
  }

  const dayKeySet = new Set(dayKeys);
  const purchases = countOrdersInDayWindow(orders, dayKeySet);

  return {
    views,
    uniqueVisitors: uniqueVisitors.size,
    sessions: sessions.size,
    newVisitors: newVisitors.size,
    returningVisitors: Math.max(0, uniqueVisitors.size - newVisitors.size),
    addToCarts,
    jsErrors,
    purchases,
    series: dayKeys.map((day) => {
      const row = seriesMap.get(day)!;
      return {
        day,
        views: row.views,
        sessions: row.sessions.size,
        addToCarts: row.addToCarts,
      };
    }),
  };
}

export function computeAnalyticsOverview(input: {
  events: AnalyticsEventRecord[];
  rangeDays: number;
  now?: number;
  catalogProducts?: AnalyticsCatalogProductRef[];
  orders?: AnalyticsOrderRef[];
}): AnalyticsOverviewDTO {
  const now = input.now ?? Date.now();
  const rangeDays =
    Number.isFinite(input.rangeDays) && input.rangeDays > 0 && input.rangeDays <= 90
      ? Math.round(input.rangeDays)
      : 7;

  const events = input.events;
  const orders = input.orders ?? [];

  const dayKeys = buildDayKeys(now, rangeDays);
  const currentDaySet = new Set(dayKeys);
  const oldestDayKey = dayKeys[0];
  const rangeStart = now - rangeDays * DAY_MS;

  const prevEndTs = now - rangeDays * DAY_MS;
  const prevDayKeys = buildDayKeys(prevEndTs, rangeDays);
  const prevDaySet = new Set(prevDayKeys);

  const liveCutoff = now - LIVE_WINDOW_MS;

  const inRange = events.filter(
    (e) =>
      Number.isFinite(e.ts) &&
      (currentDaySet.has(dayKeyDhaka(e.ts)) ||
        (e.ts >= rangeStart && dayKeyDhaka(e.ts) >= oldestDayKey)),
  );

  const inPrevRange = events.filter(
    (e) =>
      Number.isFinite(e.ts) &&
      prevDaySet.has(dayKeyDhaka(e.ts)) &&
      !currentDaySet.has(dayKeyDhaka(e.ts)),
  );

  const previous = aggregateWindowMetrics(inPrevRange, prevDayKeys, orders);

  const uniqueVisitors = new Set<string>();
  const sessions = new Set<string>();
  const newVisitors = new Set<string>();
  const liveWindow = new Set<string>();

  // Per-session attribution so sessions missing session_start still resolve device/source
  const sessionDevice = new Map<string, string>();
  const sessionSource = new Map<string, string>();
  const sessionHasStart = new Set<string>();

  const hourlyCounts = new Map<number, number>();
  for (let h = 0; h < 24; h += 1) hourlyCounts.set(h, 0);

  const seriesMap = new Map<
    string,
    { views: number; sessions: Set<string>; addToCarts: number }
  >();
  for (const day of dayKeys) {
    seriesMap.set(day, { views: 0, sessions: new Set<string>(), addToCarts: 0 });
  }

  const productViews = new Map<string, number>();
  const productAddToCarts = new Map<string, number>();
  const productDwell = new Map<
    string,
    { totalMs: number; count: number; scrollSum: number; scrollCount: number }
  >();
  const funnelSteps = new Map<string, number>();

  const lcpSamples: number[] = [];
  const inpSamples: number[] = [];
  const clsSamples: number[] = [];

  const errorBucketMap = new Map<
    string,
    {
      kind: 'js_error' | 'api_failure';
      signature: string;
      path: string;
      status: number | null;
      count: number;
      sessions: Set<string>;
      lastSeenMs: number;
      latencySum: number;
      latencyCount: number;
      sampleStack: string | null;
    }
  >();

  let views = 0;
  let addToCarts = 0;
  let jsErrors = 0;

  for (const e of inRange) {
    const day = dayKeyDhaka(e.ts);
    const dayRow = seriesMap.get(day);

    if (e.vid) uniqueVisitors.add(e.vid);

    if (e.sid) {
      sessions.add(e.sid);
      if (dayRow) dayRow.sessions.add(e.sid);

      if (e.ts >= liveCutoff && e.ts <= now + 60_000) {
        liveWindow.add(e.sid);
      }

      if (e.type === 'session_start') {
        sessionHasStart.add(e.sid);
        if (e.device) sessionDevice.set(e.sid, e.device);
        const src = e.utm_source || e.ref || 'direct';
        sessionSource.set(e.sid, src);
        if (e.new_visitor && e.vid) newVisitors.add(e.vid);
      } else if (e.type === 'page_view') {
        if (e.device && !sessionDevice.has(e.sid)) {
          sessionDevice.set(e.sid, e.device);
        }
        if (!sessionHasStart.has(e.sid) && !sessionSource.has(e.sid)) {
          const src = e.utm_source || e.ref || 'direct';
          sessionSource.set(e.sid, src);
        } else if (
          (e.utm_source || e.ref) &&
          sessionSource.get(e.sid) === 'direct'
        ) {
          sessionSource.set(e.sid, e.utm_source || e.ref || 'direct');
        }
      }
    }

    if (e.type === 'page_view') {
      views += 1;
      if (dayRow) dayRow.views += 1;
      const h = hourDhaka(e.ts);
      hourlyCounts.set(h, (hourlyCounts.get(h) ?? 0) + 1);
    }

    if (e.type === 'product_view' && e.product_id) {
      productViews.set(e.product_id, (productViews.get(e.product_id) ?? 0) + 1);
      funnelSteps.set('product_view', (funnelSteps.get('product_view') ?? 0) + 1);
    }

    if (e.type === 'product_dwell' && e.product_id) {
      const agg = productDwell.get(e.product_id) ?? {
        totalMs: 0,
        count: 0,
        scrollSum: 0,
        scrollCount: 0,
      };
      agg.totalMs += Math.max(0, e.dwell_ms ?? 0);
      agg.count += 1;
      if (typeof e.scroll === 'number' && Number.isFinite(e.scroll)) {
        agg.scrollSum += Math.min(100, Math.max(0, e.scroll));
        agg.scrollCount += 1;
      }
      productDwell.set(e.product_id, agg);
    }

    if (e.type === 'add_to_cart') {
      addToCarts += 1;
      funnelSteps.set('add_to_cart', (funnelSteps.get('add_to_cart') ?? 0) + 1);
      if (dayRow) dayRow.addToCarts += 1;
      if (e.product_id) {
        productAddToCarts.set(
          e.product_id,
          (productAddToCarts.get(e.product_id) ?? 0) + 1,
        );
      }
    }

    if (e.type === 'checkout_step') {
      funnelSteps.set('checkout', (funnelSteps.get('checkout') ?? 0) + 1);
    }

    if (e.type === 'web_vitals') {
      if (typeof e.lcp_ms === 'number' && Number.isFinite(e.lcp_ms) && e.lcp_ms > 0) {
        lcpSamples.push(e.lcp_ms);
      }
      if (typeof e.inp_ms === 'number' && Number.isFinite(e.inp_ms) && e.inp_ms >= 0) {
        inpSamples.push(e.inp_ms);
      }
      if (
        typeof e.cls_x1000 === 'number' &&
        Number.isFinite(e.cls_x1000) &&
        e.cls_x1000 >= 0
      ) {
        clsSamples.push(e.cls_x1000 / 1000);
      }
    }

    if (e.type === 'js_error' || e.type === 'api_failure') {
      jsErrors += 1;
      const kind = e.type;
      const errPath = (e.path || '/').split(/[?#]/, 1)[0] || '/';
      const status =
        typeof e.http_status === 'number' && Number.isFinite(e.http_status)
          ? Math.round(e.http_status)
          : null;
      const signature =
        e.msg?.trim() ||
        (kind === 'api_failure'
          ? `HTTP ${status ?? 'ERR'} ${errPath}`
          : 'Unhandled JavaScript error');
      const key = `${kind}|${errPath}|${status ?? ''}|${signature.slice(0, 120)}`;
      const existing = errorBucketMap.get(key) ?? {
        kind,
        signature,
        path: errPath,
        status,
        count: 0,
        sessions: new Set<string>(),
        lastSeenMs: e.ts,
        latencySum: 0,
        latencyCount: 0,
        sampleStack: null,
      };
      existing.count += 1;
      if (e.sid) existing.sessions.add(e.sid);
      if (e.ts > existing.lastSeenMs) existing.lastSeenMs = e.ts;
      if (
        typeof e.latency_ms === 'number' &&
        Number.isFinite(e.latency_ms) &&
        e.latency_ms >= 0
      ) {
        existing.latencySum += e.latency_ms;
        existing.latencyCount += 1;
      }
      if (!existing.sampleStack && e.stack) {
        existing.sampleStack = e.stack;
      }
      errorBucketMap.set(key, existing);
    }
  }

  const devices = new Map<string, number>();
  for (const device of sessionDevice.values()) {
    devices.set(device, (devices.get(device) ?? 0) + 1);
  }

  const sources = new Map<string, number>();
  for (const sid of sessions) {
    const src = sessionSource.get(sid) ?? 'direct';
    sources.set(src, (sources.get(src) ?? 0) + 1);
  }

  const productLookup = new Map<string, AnalyticsCatalogProductRef>();
  for (const prod of input.catalogProducts ?? []) {
    productLookup.set(prod.productId, prod);
  }

  // Server-truth purchase count from ERP orders (never browser events)
  const purchaseCount = countOrdersInDayWindow(orders, currentDaySet);

  const errorGroups: GroupedAnalyticsError[] = [...errorBucketMap.entries()]
    .sort(([, a], [, b]) => b.count - a.count || b.lastSeenMs - a.lastSeenMs)
    .slice(0, 50)
    .map(([id, g]) => ({
      id,
      kind: g.kind,
      signature: g.signature,
      path: g.path,
      status: g.status,
      count: g.count,
      affectedSessions: g.sessions.size,
      lastSeen: new Date(g.lastSeenMs).toISOString(),
      avgLatencyMs:
        g.latencyCount > 0 ? Math.round(g.latencySum / g.latencyCount) : null,
      sampleStack: g.sampleStack,
    }));

  return {
    success: true,
    generatedAt: new Date(now).toISOString(),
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
      estimatedBytes: JSON.stringify(events).length,
      warningAt: Math.round(ANALYTICS_MAX_EVENTS * 0.7),
    },
    previous,
    series: dayKeys.map((day) => {
      const row = seriesMap.get(day)!;
      return {
        day,
        views: row.views,
        sessions: row.sessions.size,
        addToCarts: row.addToCarts,
      };
    }),
    topProducts: [...productViews.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 20)
      .map(([productId, count]) => {
        const meta = productLookup.get(productId);
        const dwell = productDwell.get(productId);
        return {
          productId,
          ...(meta ? { nameBn: meta.nameBn, nameEn: meta.nameEn, slug: meta.slug } : {}),
          views: count,
          addToCarts: productAddToCarts.get(productId) ?? 0,
          dwellMs: dwell?.totalMs ?? 0,
          dwellCount: dwell?.count ?? 0,
          scrollSum: dwell?.scrollSum ?? 0,
          scrollCount: dwell?.scrollCount ?? 0,
        };
      }),
    topSources: [...sources.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([source, count]) => ({ source, sessions: count })),
    devices: [...devices.entries()]
      .sort(([, a], [, b]) => b - a)
      .map(([device, count]) => ({ device, sessions: count })),
    hourly: [...hourlyCounts.entries()]
      .sort(([a], [b]) => a - b)
      .map(([hour, count]) => ({ hour, views: count })),
    funnel: [
      { step: 'product_view', count: funnelSteps.get('product_view') ?? 0 },
      { step: 'add_to_cart', count: funnelSteps.get('add_to_cart') ?? 0 },
      { step: 'checkout', count: funnelSteps.get('checkout') ?? 0 },
      { step: 'purchase', count: purchaseCount },
    ],
    webVitals: {
      lcp: summarizeVital(lcpSamples, 2500, 4000, 0),
      inp: summarizeVital(inpSamples, 200, 500, 0),
      cls: summarizeVital(clsSamples, 0.1, 0.25, 3),
    },
    errorGroups,
  };
}
