/**
 * Pure aggregation for the admin visibility board: who is on the shop right now, which
 * products they are reading, where they come from, how long they stay, which networks are
 * healthy, and what a single visitor's journey looked like.
 *
 * Everything here is a pure function of (events, catalog, now) so the numbers are testable
 * without a server. Asia/Dhaka is UTC+6 with no DST.
 */
import type {
  AnalyticsConnectivitySummary,
  AnalyticsEventRecord,
  AnalyticsGeoBreakdown,
  AnalyticsGeoSource,
  AnalyticsLiveVisitorRow,
  AnalyticsProductFunnelRow,
  AnalyticsVisitorJourneyRow,
} from './analytics-types';
import { dayKeyDhaka } from './analytics-maintenance';
import { divisionName } from './analytics-geo';
import { BD_DISTRICTS } from '../geo/bd-geocode';

const DAY_MS = 24 * 3_600_000;

/** A visitor counts as "live" when any event landed inside this window. */
export const LIVE_WINDOW_MS = 5 * 60_000;

export interface AnalyticsCatalogRef {
  productId: string;
  nameBn: string;
  nameEn: string;
  slug?: string;
}

function districtNames(districtId: number | undefined | null): { nameBn?: string; nameEn?: string } {
  if (!districtId) return {};
  const d = BD_DISTRICTS.find((x) => x.id === districtId);
  return d ? { nameBn: d.name_bn, nameEn: d.name_en } : {};
}

function percentile(samples: number[], p: number): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

/** Per-session rollup reused by several views: one pass over the window. */
interface SessionAggregate {
  sid: string;
  vid: string;
  firstTs: number;
  lastTs: number;
  lastPath: string | null;
  lastProductId: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  locale: string | null;
  net: string | null;
  country: string | null;
  region: string | null;
  regionId: number | null;
  districtId: number | null;
  geoSrc: AnalyticsGeoSource;
  lat: number | null;
  lon: number | null;
  ipHash: string | null;
  customerId: string | null;
  events: number;
  pageViews: number;
  productViews: number;
  addToCarts: number;
  activeMs: number;
  paths: string[];
  productIds: string[];
  ttfb: number[];
  apiFailures: number;
  lastApiStatus: number | null;
}

function emptySession(sid: string, vid: string): SessionAggregate {
  return {
    sid,
    vid,
    firstTs: Infinity,
    lastTs: 0,
    lastPath: null,
    lastProductId: null,
    device: null,
    browser: null,
    os: null,
    locale: null,
    net: null,
    country: null,
    region: null,
    regionId: null,
    districtId: null,
    geoSrc: 'none',
    lat: null,
    lon: null,
    ipHash: null,
    customerId: null,
    events: 0,
    pageViews: 0,
    productViews: 0,
    addToCarts: 0,
    activeMs: 0,
    paths: [],
    productIds: [],
    ttfb: [],
    apiFailures: 0,
    lastApiStatus: null,
  };
}

interface SessionIndex {
  sessions: Map<string, SessionAggregate>;
  /** Best-known label per visitor, so a visitor's later session can show their account. */
  customerByVid: Map<string, string>;
}

/**
 * Builds the per-session index for a window of events.
 *
 * `dwell_ms` is the ACTIVE time the tracker measured for one page/product, so summing it
 * gives "how long this session actually paid attention", which is what the admin screen
 * reports. Wall-clock spans would overstate an idle tab.
 */
export function indexSessions(events: AnalyticsEventRecord[]): SessionIndex {
  const sessions = new Map<string, SessionAggregate>();
  const customerByVid = new Map<string, string>();

  for (const e of events) {
    if (!Number.isFinite(e.ts)) continue;
    const sid = e.sid || `vid:${e.vid ?? 'unknown'}`;
    const vid = e.vid || sid;
    const agg = sessions.get(sid) ?? emptySession(sid, vid);
    agg.firstTs = Math.min(agg.firstTs, e.ts);
    agg.lastTs = Math.max(agg.lastTs, e.ts);
    agg.events += 1;
    if (e.customer_id) {
      agg.customerId = e.customer_id;
      if (e.vid) customerByVid.set(e.vid, e.customer_id);
    }
    if (e.device) agg.device = e.device;
    if (e.browser) agg.browser = e.browser;
    if (e.os) agg.os = e.os;
    if (e.locale) agg.locale = e.locale;
    if (e.net) agg.net = e.net;
    if (e.country) agg.country = e.country;
    if (e.region) agg.region = e.region;
    if (typeof e.region_id === 'number') agg.regionId = e.region_id;
    if (typeof e.district_id === 'number') {
      // Explicit visitor input outranks a coarse edge hint.
      if (agg.geoSrc !== 'checkout') {
        agg.districtId = e.district_id;
        if (e.geoSrc === 'checkout' || e.geoSrc === 'account') agg.geoSrc = e.geoSrc;
      }
    }
    if (e.geoSrc && e.geoSrc !== 'none' && agg.geoSrc === 'none') agg.geoSrc = e.geoSrc;
    if (typeof e.lat === 'number' && typeof e.lon === 'number') {
      agg.lat = e.lat;
      agg.lon = e.lon;
      agg.geoSrc = 'gps';
    }
    if (e.ip_hash) agg.ipHash = e.ip_hash;
    if (e.path) {
      agg.lastPath = e.path;
      if (!agg.paths.includes(e.path) && agg.paths.length < 25) agg.paths.push(e.path);
    }
    if (e.product_id) {
      agg.lastProductId = e.product_id;
      if (!agg.productIds.includes(e.product_id) && agg.productIds.length < 50) {
        agg.productIds.push(e.product_id);
      }
    }
    if (e.type === 'page_view') agg.pageViews += 1;
    if (e.type === 'product_view') agg.productViews += 1;
    if (e.type === 'add_to_cart') agg.addToCarts += 1;
    if (
      (e.type === 'product_dwell' || e.type === 'page_dwell') &&
      typeof e.dwell_ms === 'number' &&
      e.dwell_ms > 0
    ) {
      agg.activeMs += Math.min(3_600_000, e.dwell_ms);
    }
    if (typeof e.ttfb_ms === 'number' && e.ttfb_ms >= 0) agg.ttfb.push(e.ttfb_ms);
    if (e.type === 'api_failure') {
      agg.apiFailures += 1;
      if (typeof e.http_status === 'number') agg.lastApiStatus = e.http_status;
    }
    sessions.set(sid, agg);
  }

  return { sessions, customerByVid };
}

/**
 * The "who is on the site right now" board. One row per live session, newest activity first.
 *
 * Account handles are masked by the caller-provided resolver: this module never sees a
 * raw phone or email, only whatever label was passed in.
 */
export function computeLiveVisitors(input: {
  events: AnalyticsEventRecord[];
  now?: number;
  liveWindowMs?: number;
  accountLabel?: (customerId: string) => string | null;
  maxRows?: number;
}): { liveNow: number; rows: AnalyticsLiveVisitorRow[] } {
  const now = input.now ?? Date.now();
  const windowMs = input.liveWindowMs ?? LIVE_WINDOW_MS;
  const cutoff = now - windowMs;
  const { sessions } = indexSessions(input.events.filter((e) => e.ts >= cutoff && e.ts <= now + 60_000));
  const rows: AnalyticsLiveVisitorRow[] = [];
  for (const agg of sessions.values()) {
    if (agg.lastTs < cutoff) continue;
    const activeMs = agg.activeMs > 0 ? agg.activeMs : Math.max(0, agg.lastTs - agg.firstTs);
    rows.push({
      vid: agg.vid,
      sid: agg.sid,
      lastSeenAt: new Date(agg.lastTs).toISOString(),
      activeSeconds: Math.round(Math.min(activeMs, windowMs) / 1000),
      currentPath: agg.lastPath,
      productId: agg.lastProductId,
      device: agg.device,
      browser: agg.browser,
      os: agg.os,
      locale: agg.locale,
      region: agg.region,
      country: agg.country,
      net: agg.net,
      signedIn: Boolean(agg.customerId),
      accountLabel: agg.customerId
        ? (input.accountLabel?.(agg.customerId) ?? null)
        : null,
      ipHint: agg.ipHash ? agg.ipHash.slice(0, 8) : null,
      events: agg.events,
    });
  }
  rows.sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : a.lastSeenAt > b.lastSeenAt ? -1 : 0));
  const max = Math.max(1, input.maxRows ?? 50);
  return { liveNow: rows.length, rows: rows.slice(0, max) };
}

/** Which products hold attention: views, distinct viewers, cart rate, dwell and scroll. */
export function computeProductFunnel(input: {
  events: AnalyticsEventRecord[];
  catalog?: AnalyticsCatalogRef[];
  maxRows?: number;
}): AnalyticsProductFunnelRow[] {
  const meta = new Map((input.catalog ?? []).map((p) => [p.productId, p]));
  const views = new Map<string, number>();
  const viewers = new Map<string, Set<string>>();
  const carted = new Map<string, Set<string>>();
  const dwell = new Map<string, { total: number; count: number; scroll: number; scrollCount: number }>();

  for (const e of input.events) {
    if (!e.product_id) continue;
    const pid = e.product_id;
    const viewerKey = e.vid || e.sid || 'anon';
    if (e.type === 'product_view') {
      views.set(pid, (views.get(pid) ?? 0) + 1);
      const set = viewers.get(pid) ?? new Set<string>();
      set.add(viewerKey);
      viewers.set(pid, set);
    }
    if (e.type === 'add_to_cart') {
      const set = carted.get(pid) ?? new Set<string>();
      set.add(viewerKey);
      carted.set(pid, set);
    }
    if (e.type === 'product_dwell') {
      const agg = dwell.get(pid) ?? { total: 0, count: 0, scroll: 0, scrollCount: 0 };
      agg.total += Math.max(0, e.dwell_ms ?? 0);
      agg.count += 1;
      if (typeof e.scroll === 'number') {
        agg.scroll += Math.min(100, Math.max(0, e.scroll));
        agg.scrollCount += 1;
      }
      dwell.set(pid, agg);
    }
  }

  const rows: AnalyticsProductFunnelRow[] = [];
  const ids = new Set([...views.keys(), ...carted.keys(), ...dwell.keys()]);
  for (const productId of ids) {
    const viewerSet = viewers.get(productId) ?? new Set<string>();
    const cartSet = carted.get(productId) ?? new Set<string>();
    const cartersWhoViewed = [...cartSet].filter((v) => viewerSet.has(v)).length;
    const d = dwell.get(productId);
    const m = meta.get(productId);
    rows.push({
      productId,
      ...(m ? { nameBn: m.nameBn, nameEn: m.nameEn, slug: m.slug } : {}),
      views: views.get(productId) ?? 0,
      uniqueViewers: viewerSet.size,
      addToCarts: cartSet.size,
      avgDwellMs: d && d.count > 0 ? Math.round(d.total / d.count) : 0,
      avgScrollPct: d && d.scrollCount > 0 ? Math.round(d.scroll / d.scrollCount) : 0,
      cartRatePct:
        viewerSet.size > 0 ? Math.round((cartersWhoViewed / viewerSet.size) * 100) : 0,
    });
  }
  rows.sort((a, b) => b.views - a.views || b.avgDwellMs - a.avgDwellMs);
  return rows.slice(0, Math.max(1, input.maxRows ?? 40));
}

/** Country / division / district breakdown, plus how much geo evidence exists at all. */
export function computeGeoBreakdown(input: {
  events: AnalyticsEventRecord[];
  maxRows?: number;
}): AnalyticsGeoBreakdown {
  const countrySessions = new Map<string, Set<string>>();
  const countryVisitors = new Map<string, Set<string>>();
  const divSessions = new Map<string, Set<string>>();
  const divVisitors = new Map<string, Set<string>>();
  const distSessions = new Map<string, Set<string>>();
  const distVisitors = new Map<string, Set<string>>();
  const coverage = new Map<AnalyticsGeoSource, Set<string>>();
  const divLabel = new Map<string, { nameBn?: string; nameEn?: string }>();
  const distLabel = new Map<string, { nameBn?: string; nameEn?: string }>();

  const { sessions } = indexSessions(input.events);
  for (const s of sessions.values()) {
    const visitorKey = s.vid || s.sid;
    const source: AnalyticsGeoSource = s.geoSrc ?? 'none';
    const cover = coverage.get(source) ?? new Set<string>();
    cover.add(s.sid);
    coverage.set(source, cover);

    if (s.country) {
      const set = countrySessions.get(s.country) ?? new Set<string>();
      set.add(s.sid);
      countrySessions.set(s.country, set);
      const vs = countryVisitors.get(s.country) ?? new Set<string>();
      vs.add(visitorKey);
      countryVisitors.set(s.country, vs);
    }
    const divKey = s.regionId ? `div:${s.regionId}` : s.region ? `name:${s.region}` : null;
    if (divKey) {
      const set = divSessions.get(divKey) ?? new Set<string>();
      set.add(s.sid);
      divSessions.set(divKey, set);
      const vs = divVisitors.get(divKey) ?? new Set<string>();
      vs.add(visitorKey);
      divVisitors.set(divKey, vs);
      const label = s.regionId ? divisionName(s.regionId) : undefined;
      divLabel.set(
        divKey,
        label
          ? { nameBn: label.nameBn, nameEn: label.nameEn }
          : { nameEn: s.region ?? undefined },
      );
    }
    if (s.districtId) {
      const key = `d:${s.districtId}`;
      const set = distSessions.get(key) ?? new Set<string>();
      set.add(s.sid);
      distSessions.set(key, set);
      const vs = distVisitors.get(key) ?? new Set<string>();
      vs.add(visitorKey);
      distVisitors.set(key, vs);
      distLabel.set(key, districtNames(s.districtId));
    }
  }

  const max = Math.max(1, input.maxRows ?? 20);
  const sortBySessions = <T extends { sessions: number }>(rows: T[]) =>
    rows.sort((a, b) => b.sessions - a.sessions).slice(0, max);

  return {
    country: sortBySessions(
      [...countrySessions.entries()].map(([key, set]) => ({
        key,
        sessions: set.size,
        visitors: countryVisitors.get(key)?.size ?? 0,
      })),
    ),
    division: sortBySessions(
      [...divSessions.entries()].map(([key, set]) => ({
        key,
        ...(divLabel.get(key)?.nameBn ? { nameBn: divLabel.get(key)!.nameBn } : {}),
        ...(divLabel.get(key)?.nameEn ? { nameEn: divLabel.get(key)!.nameEn } : {}),
        sessions: set.size,
        visitors: divVisitors.get(key)?.size ?? 0,
      })),
    ),
    district: sortBySessions(
      [...distSessions.entries()].map(([key, set]) => ({
        key,
        ...districtNames(Number(key.slice(2))),
        sessions: set.size,
        visitors: distVisitors.get(key)?.size ?? 0,
      })),
    ),
    coverage: [...coverage.entries()]
      .map(([source, set]) => ({ source, sessions: set.size }))
      .sort((a, b) => b.sessions - a.sessions),
  };
}

/** One row per visitor with their full journey, so an admin can follow a single thread. */
export function computeVisitorJourneys(input: {
  events: AnalyticsEventRecord[];
  accountLabel?: (customerId: string) => string | null;
  maxRows?: number;
  maxEventsPerVisitor?: number;
}): { totalVisitors: number; rows: AnalyticsVisitorJourneyRow[] } {
  const byVid = new Map<string, SessionAggregate[]>();
  const { sessions, customerByVid } = indexSessions(input.events);
  for (const agg of sessions.values()) {
    const list = byVid.get(agg.vid) ?? [];
    list.push(agg);
    byVid.set(agg.vid, list);
  }

  const rows: AnalyticsVisitorJourneyRow[] = [];
  for (const [vid, list] of byVid) {
    list.sort((a, b) => a.firstTs - b.firstTs);
    const first = list[0];
    const last = list[list.length - 1];
    const productIds: string[] = [];
    const paths: string[] = [];
    let totalActive = 0;
    let pageViews = 0;
    let productViews = 0;
    let addToCarts = 0;
    for (const s of list) {
      totalActive += s.activeMs;
      pageViews += s.pageViews;
      productViews += s.productViews;
      addToCarts += s.addToCarts;
      for (const pid of s.productIds) {
        if (!productIds.includes(pid) && productIds.length < 30) productIds.push(pid);
      }
      for (const p of s.paths) {
        if (!paths.includes(p) && paths.length < 30) paths.push(p);
      }
    }
    const customerId = last.customerId ?? customerByVid.get(vid) ?? null;
    const district = districtNames(last.districtId);
    rows.push({
      vid,
      sessions: list.length,
      firstSeenAt: new Date(first.firstTs).toISOString(),
      lastSeenAt: new Date(last.lastTs).toISOString(),
      totalActiveMs: Math.round(totalActive),
      pageViews,
      productViews,
      addToCarts,
      device: last.device,
      region: last.region,
      country: last.country,
      districtNameBn: district.nameBn ?? null,
      net: last.net,
      signedIn: Boolean(customerId),
      accountLabel: customerId ? (input.accountLabel?.(customerId) ?? null) : null,
      ipHint: last.ipHash ? last.ipHash.slice(0, 8) : null,
      productIds,
      paths,
      geoSrc: last.geoSrc,
      lat: last.lat,
      lon: last.lon,
    });
  }

  rows.sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1));
  return {
    totalVisitors: rows.length,
    rows: rows.slice(0, Math.max(1, input.maxRows ?? 100)),
  };
}

/**
 * Connectivity health: what kind of network visitors are on, how fast the first byte was,
 * and which endpoints are actually failing them.
 *
 * An "API-failing session" means the visitor saw at least one failed request — the metric
 * that matters, because the same session may otherwise have browsed normally.
 */
export function computeConnectivitySummary(input: {
  events: AnalyticsEventRecord[];
  maxRows?: number;
}): AnalyticsConnectivitySummary {
  const { sessions } = indexSessions(input.events);
  const netCounts = new Map<string, number>();
  const endpoint = new Map<
    string,
    {
      failures: number;
      sessions: Set<string>;
      latencySum: number;
      latencyCount: number;
      lastStatus: number | null;
      lastTs: number;
    }
  >();
  const dayRows = new Map<
    string,
    { sessions: Set<string>; failing: Set<string>; ttfb: number[] }
  >();
  const ttfbSamples: number[] = [];
  let totalSessions = 0;
  let failingSessions = 0;

  for (const s of sessions.values()) {
    totalSessions += 1;
    if (s.net) netCounts.set(s.net, (netCounts.get(s.net) ?? 0) + 1);
    ttfbSamples.push(...s.ttfb);
    if (s.apiFailures > 0) failingSessions += 1;
    const day = dayKeyDhaka(s.lastTs);
    const row = dayRows.get(day) ?? { sessions: new Set<string>(), failing: new Set<string>(), ttfb: [] };
    row.sessions.add(s.sid);
    if (s.apiFailures > 0) row.failing.add(s.sid);
    row.ttfb.push(...s.ttfb);
    dayRows.set(day, row);
  }

  for (const e of input.events) {
    if (e.type !== 'api_failure') continue;
    const path = (e.path ?? '/api').split(/[?#]/, 1)[0] || '/api';
    const agg = endpoint.get(path) ?? {
      failures: 0,
      sessions: new Set<string>(),
      latencySum: 0,
      latencyCount: 0,
      lastStatus: null,
      lastTs: 0,
    };
    agg.failures += 1;
    if (e.sid) agg.sessions.add(e.sid);
    if (typeof e.latency_ms === 'number' && e.latency_ms >= 0) {
      agg.latencySum += e.latency_ms;
      agg.latencyCount += 1;
    }
    if (e.ts >= agg.lastTs) {
      agg.lastTs = e.ts;
      if (typeof e.http_status === 'number') agg.lastStatus = Math.round(e.http_status);
    }
    endpoint.set(path, agg);
  }

  const max = Math.max(1, input.maxRows ?? 15);
  return {
    network: [...netCounts.entries()]
      .map(([key, sessions]) => ({ key, sessions }))
      .sort((a, b) => b.sessions - a.sessions),
    ttfb: { p75: percentile(ttfbSamples, 0.75), count: ttfbSamples.length },
    apiFailureSessionPct:
      totalSessions > 0 ? Math.round((failingSessions / totalSessions) * 100) : 0,
    failingEndpoints: [...endpoint.entries()]
      .map(([path, agg]) => ({
        path,
        failures: agg.failures,
        sessions: agg.sessions.size,
        avgLatencyMs: agg.latencyCount > 0 ? Math.round(agg.latencySum / agg.latencyCount) : null,
        lastStatus: agg.lastStatus,
      }))
      .sort((a, b) => b.failures - a.failures)
      .slice(0, max),
    daily: [...dayRows.entries()]
      .map(([day, row]) => ({
        day,
        sessions: row.sessions.size,
        apiFailureSessions: row.failing.size,
        ttfbP75: percentile(row.ttfb, 0.75),
      }))
      .sort((a, b) => (a.day < b.day ? -1 : 1)),
  };
}

/** Exported for tests and for the dashboard's sparkline math. */
export { DAY_MS };
