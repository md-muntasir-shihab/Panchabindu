/**
 * Shared shapes for the lean first-party analytics layer.
 *
 * Consent-gated visitor, product, geography and connectivity telemetry. Raw events live in
 * the phase6 runtime document for {@link ANALYTICS_RAW_RETENTION_DAYS} days; everything the
 * admin screen shows is derived from those events plus server records (orders, catalog).
 *
 * Privacy invariants that the field list below encodes:
 *   - No name, phone, email or street address is ever stored on an event.
 *   - Geo is a COARSE hint (`geoSrc` says how coarse): IP-derived region/city/country are
 *     country/division-level only, while district/upazila are what the visitor themselves
 *     typed into the checkout form.
 *   - `ip_hash` is a salted, rotating digest — never a raw address.
 */

/** The cookie records a positive choice only, so a decline can never reach the storage layer. */
export type AnalyticsConsentChoice = 'accept' | 'choose';

/** How an event's geography was established. */
export type AnalyticsGeoSource =
  /** Country/region/city read from the edge geo headers (Vercel). Coarse. */
  | 'edge'
  /** Derived from the visitor's own checkout district choice. */
  | 'checkout'
  /** Derived from the signed-in customer's saved delivery profile. */
  | 'account'
  /** Consent-gated browser geolocation, rounded to 2 decimals. */
  | 'gps'
  /** No usable signal. */
  | 'none';

export interface AnalyticsEventRecord {
  /** epoch ms, server-normalized */
  ts: number;
  /** client-generated uuid for dedup; not a stable identity */
  euid: string;
  type: string;
  vid?: string;
  sid?: string;
  path?: string;
  product_id?: string;
  dwell_ms?: number;
  scroll?: number;
  device?: string;
  /** Browser family, e.g. `Chrome`, `Safari`, `InApp`. */
  browser?: string;
  /** Operating system family, e.g. `Android`, `iOS`, `Windows`. */
  os?: string;
  /** `en` | `bn` — the storefront locale the visitor was reading. */
  locale?: string;
  ref?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  msg?: string;
  stack?: string;
  /** Core Web Vitals (rounded integers; cls_x1000 stores CLS * 1000). */
  lcp_ms?: number;
  inp_ms?: number;
  cls_x1000?: number;
  /** `mobile` (4g) | `wifi` | `slow` | `offline` — coarse connection class. */
  net?: string;
  /** Navigation Timing: time to first byte for the page the visitor loaded. */
  ttfb_ms?: number;
  /** API failure diagnostics (status code and round-trip latency in ms). */
  http_status?: number;
  latency_ms?: number;
  /** ISO-3166 alpha-2 country, from the edge or the browser locale. */
  country?: string;
  /** Division / state name (English), e.g. `Khulna`. */
  region?: string;
  /** Division id 1–8 when the value comes from the shop's own BD directory. */
  region_id?: number;
  city?: string;
  /** District id 1–64 from the shop directory; only set from explicit visitor input. */
  district_id?: number;
  /** Upazila id; only set from explicit visitor input. */
  upazila_id?: number;
  geoSrc?: AnalyticsGeoSource;
  /** Consent-gated browser geolocation, rounded to 2 decimals (~1.1 km). */
  lat?: number;
  lon?: number;
  /** Salted digest of the request IP (rotates with the salt, never reversible). */
  ip_hash?: string;
  /** Network operator/organisation from the edge, when the host provides it. */
  asn_org?: string;
  /** Set only when a consented visitor is linked to a signed-in customer. */
  customer_id?: string;
  new_visitor?: boolean;
}

export interface AnalyticsDailyRow {
  /** YYYY-MM-DD in Asia/Dhaka */
  day: string;
  views: number;
  sessions: number;
  addToCarts: number;
  productViews: number;
  dwellMs: number;
  errors: number;
}

export interface AnalyticsVisitorLink {
  customerId: string;
  linkedAt: string;
}

export interface AnalyticsConsentRecord {
  choice: AnalyticsConsentChoice;
  version: number;
  recordedAt: string;
}

/** One live visitor row on the admin "now" board. No PII — anonymous ids only. */
export interface AnalyticsLiveVisitorRow {
  vid: string;
  sid: string;
  /** ISO timestamp of the most recent event. */
  lastSeenAt: string;
  /** Seconds of activity observed inside the live window. */
  activeSeconds: number;
  currentPath: string | null;
  productId: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  locale: string | null;
  region: string | null;
  country: string | null;
  net: string | null;
  /** True when the visitor is linked to a signed-in account (id is not exposed). */
  signedIn: boolean;
  /** Masked account handle, e.g. `01***678` or `a***@example.com`. */
  accountLabel: string | null;
  /** Masked short IP digest, safe for display and support correlation. */
  ipHint: string | null;
  events: number;
}

/** Aggregate row for one product in the selected window. */
export interface AnalyticsProductFunnelRow {
  productId: string;
  nameBn?: string;
  nameEn?: string;
  slug?: string;
  views: number;
  uniqueViewers: number;
  addToCarts: number;
  /** Average active dwell per `product_dwell` event, ms. */
  avgDwellMs: number;
  /** Average scroll depth percent. */
  avgScrollPct: number;
  /** Distinct sessions that both viewed and carted this product. */
  cartRatePct: number;
}

/** One visitor's whole journey, for the drill-down table. */
export interface AnalyticsVisitorJourneyRow {
  vid: string;
  sessions: number;
  firstSeenAt: string;
  lastSeenAt: string;
  totalActiveMs: number;
  pageViews: number;
  productViews: number;
  addToCarts: number;
  device: string | null;
  region: string | null;
  country: string | null;
  districtNameBn: string | null;
  net: string | null;
  signedIn: boolean;
  accountLabel: string | null;
  ipHint: string | null;
  /** The products this visitor looked at, in order of first view. */
  productIds: string[];
  /** The paths this visitor walked, in order of first view. */
  paths: string[];
  geoSrc: AnalyticsGeoSource;
  lat: number | null;
  lon: number | null;
}

export interface AnalyticsGeoBreakdown {
  country: Array<{ key: string; sessions: number; visitors: number }>;
  division: Array<{
    key: string;
    nameBn?: string;
    nameEn?: string;
    sessions: number;
    visitors: number;
  }>;
  district: Array<{
    key: string;
    nameBn?: string;
    nameEn?: string;
    sessions: number;
    visitors: number;
  }>;
  /** How many sessions had each kind of geo evidence. */
  coverage: Array<{ source: AnalyticsGeoSource; sessions: number }>;
}

export interface AnalyticsConnectivitySummary {
  /** Connectivity of today's visitors, worst first. */
  network: Array<{ key: string; sessions: number }>;
  /** TTFB p75 and sample count for the window. */
  ttfb: { p75: number | null; count: number };
  /** Share of sessions that experienced at least one API failure. */
  apiFailureSessionPct: number;
  /** API failures grouped by endpoint, worst first. */
  failingEndpoints: Array<{
    path: string;
    failures: number;
    sessions: number;
    avgLatencyMs: number | null;
    lastStatus: number | null;
  }>;
  /** Per-day connectivity health so an admin sees an ISP/CDN problem early. */
  daily: Array<{ day: string; sessions: number; apiFailureSessions: number; ttfbP75: number | null }>;
}
