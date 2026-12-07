/**
 * Lean first-party analytics tracker — the SINGLE place for all behavior tracking,
 * Core Web Vitals collection, API/JS error reporting, and consent-gated Meta Pixel / GA4 hooks.
 * Nothing fires before consent. Decline = no behavior tracking. Never throws into app code.
 */
import {
  ensureExternalTagsLoaded,
  forwardExternalAddToCart,
  forwardExternalCheckout,
  forwardExternalPageView,
  forwardExternalProductView,
  forwardExternalPurchase,
  revokeExternalConsent,
  setExternalTrackingConfig,
} from './external-hooks';

export interface AnalyticsEvent {
  type: string;
  ts: number; // epoch ms
  event_uuid: string;
  path?: string;
  [key: string]: unknown;
}

const CONSENT_KEY = 'pb_analytics_consent';
/** Read by the ingestion endpoint; set only after an explicit Accept. */
export const CONSENT_COOKIE = 'pb_analytics_consent';
const VISITOR_KEY = 'pb_visitor_id';
const SESSION_KEY = 'pb_session_id';
const IDLE_TIMEOUT_MS = 60_000;
const HEARTBEAT_MS = 60_000;
const MAX_BATCH = 20;
const MAX_BUFFER = 200;
const FLUSH_INTERVAL_MS = 15_000;
const MAX_EVENT_BYTES = 450;
const MAX_ERRORS_PER_MIN = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ConsentRecord {
  v: 1;
  choice: 'accept' | 'decline' | 'choose';
  detailed?: boolean; // "choose"-mode personalization flag
  ts: string;
}

export function getConsent(): ConsentRecord | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ConsentRecord;
    if (parsed.v !== 1 || !['accept', 'decline', 'choose'].includes(parsed.choice)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Mirrors the choice into a first-party cookie so the SERVER can verify consent instead of
 * trusting whatever a client posts. Set only on accept; cleared on decline/withdraw.
 */
function writeConsentCookie(choice: ConsentRecord['choice']): void {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    // 'choose' still means anonymous statistics; only an explicit decline withholds events.
    if (choice !== 'decline') {
      document.cookie = `${CONSENT_COOKIE}=1; Path=/; Max-Age=${60 * 60 * 24 * 180}; SameSite=Lax${secure}`;
    } else {
      document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    }
  } catch {
    /* cookie unavailable: the server will refuse events, which is the safe default */
  }
}

export function setConsent(choice: ConsentRecord['choice'], detailed = false): void {
  try {
    localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ v: 1, choice, detailed, ts: new Date().toISOString() } satisfies ConsentRecord),
    );
    writeConsentCookie(choice);
    // Changing consent changes live behavior immediately.
    if (choice === 'decline') {
      hardReset();
    } else if (typeof window !== 'undefined' && !isStaffPath()) {
      ensureExternalTagsLoaded(true);
      trackPageView(window.location.pathname || '/');
      window.setTimeout(() => void flush('consent-accept'), 500);
    }
  } catch {
    /* storage unavailable: no tracking, consistent with privacy-by-default */
  }
}

/**
 * Registers public Meta Pixel & GA4 IDs from storefront settings.
 * Tags never load until visitor consent is granted on non-staff routes.
 */
export function configureExternalAnalytics(cfg: {
  metaPixelId?: string;
  ga4MeasurementId?: string;
}): void {
  try {
    setExternalTrackingConfig(cfg, analyticsEnabled() && !isStaffPath());
  } catch {
    /* ignore */
  }
}

/**
 * The anonymous visitor id, or null when storage is blocked. Used at sign-in to attribute
 * this browser's consented history to the account — the server ignores it without consent.
 */
export function getAnalyticsVisitorId(): string | null {
  try {
    return getVisitorId();
  } catch {
    return null;
  }
}

export function analyticsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.VITE_ANALYTICS_OFF === '1') return false;
  const consent = getConsent();
  return consent !== null && consent.choice !== 'decline';
}

function uuid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    // Never fall back to a deterministic id for identity — no session if UUIDs unavailable.
    return '';
  }
}

function getVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY);
    if (existing && UUID_RE.test(existing)) return existing;
    const fresh = uuid();
    if (!fresh) return '';
    localStorage.setItem(VISITOR_KEY, fresh);
    return fresh;
  } catch {
    return '';
  }
}

function getSessionRecord(): { sid: string; lastSeen: number; seen: boolean } {
  try {
    const now = Date.now();
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { sid: string; lastSeen: number };
      if (UUID_RE.test(parsed.sid) && now - parsed.lastSeen < 30 * 60_000) {
        localStorage.setItem(SESSION_KEY, JSON.stringify({ sid: parsed.sid, lastSeen: now }));
        return { sid: parsed.sid, lastSeen: now, seen: true };
      }
    }
    const sid = uuid();
    if (!sid) return { sid: '', lastSeen: now, seen: false };
    localStorage.setItem(SESSION_KEY, JSON.stringify({ sid, lastSeen: now }));
    return { sid, lastSeen: now, seen: false };
  } catch {
    return { sid: '', lastSeen: Date.now(), seen: false };
  }
}

let buffer: AnalyticsEvent[] = [];
let lastPagePath = '';
let lastPageTs = 0;
let dwellTimer: ReturnType<typeof setInterval> | null = null;
let dwellActiveMs = 0;
let dwellStart: number | null = null;
let dwellProductId: string | null = null;
let dwellScrollPct = 0;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Page-level active dwell. The visitor's "how long on this page" comes from the time the
 * tab stayed visible, not from wall clock, so an idle background tab never inflates it.
 */
let pageDwellPath: string | null = null;
let pageDwellStartedAt = 0;
let pageDwellVisibleMs = 0;
let pageDwellScrollPct = 0;
let flushTimer: ReturnType<typeof setInterval> | null = null;
let idleResetTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleInstalled = false;

// Rate limiter for JS/API error events (max 5/min per client)
let errorWindowStart = 0;
let errorWindowCount = 0;

// Web Vitals accumulator (reported once on visibilitychange/pagehide)
let latestLcpMs: number | null = null;
let latestInpMs: number | null = null;
let latestCls = 0;
let clsSeen = false;
let vitalsFlushed = false;

function allowErrorReport(): boolean {
  const now = Date.now();
  if (now - errorWindowStart > 60_000) {
    errorWindowStart = now;
    errorWindowCount = 0;
  }
  errorWindowCount += 1;
  return errorWindowCount <= MAX_ERRORS_PER_MIN;
}

function queue(event: AnalyticsEvent): void {
  if (!analyticsEnabled()) return;
  if (buffer.length >= MAX_BUFFER) buffer.shift(); // oldest dropped, newest kept
  if (typeof event === 'object' && JSON.stringify(event).length <= MAX_EVENT_BYTES) {
    buffer.push(event);
    if (buffer.length >= MAX_BATCH) void flush('batch-full');
  }
}

function envelope(): { v: 1; vid: string; sid: string; locale?: string; events: AnalyticsEvent[] } {
  const session = getSessionRecord();
  const locale = currentLocale();
  return { v: 1, vid: getVisitorId(), sid: session.sid, ...(locale ? { locale } : {}), events: [] };
}

/** Storefront language, read from the same `pb_locale` key the i18n store persists. */
function currentLocale(): string | undefined {
  try {
    const raw = localStorage.getItem('pb_locale');
    if (raw === 'bn' || raw === 'en') return raw;
    const html = document.documentElement.getAttribute('lang');
    return html === 'bn' || html === 'en' ? html : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Coarse, non-identifying client hints. Browser, OS family and connection class are derived
 * from the UA string and the Network Information API — no fingerprinting, no plugins, no
 * canvas, no fonts. They answer "which browsers break for us" and "are rural 3G visitors
 * failing", which the admin connectivity board needs.
 */
function browserFamily(): string | undefined {
  try {
    const ua = navigator.userAgent || '';
    // Order matters: Edge/Opera/Samsung embed Chrome; Chrome embeds Safari.
    if (/FBAN|FBAV|Instagram|Line\/|Twitter/i.test(ua)) return 'InApp';
    if (/Edg\//.test(ua)) return 'Edge';
    if (/OPR\/|Opera/i.test(ua)) return 'Opera';
    if (/SamsungBrowser/.test(ua)) return 'Samsung';
    if (/Chrome\//.test(ua) || /CriOS/.test(ua)) return 'Chrome';
    if (/Firefox\//.test(ua) || /FxiOS/.test(ua)) return 'Firefox';
    if (/Safari\//.test(ua)) return 'Safari';
    return 'Other';
  } catch {
    return undefined;
  }
}

function osFamily(): string | undefined {
  try {
    const ua = navigator.userAgent || '';
    if (/Android/.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Mac OS X/.test(ua)) return 'macOS';
    if (/Linux/.test(ua)) return 'Linux';
    return 'Other';
  } catch {
    return undefined;
  }
}

function networkClass(): string | undefined {
  try {
    const conn = (navigator as Navigator & {
      connection?: { effectiveType?: string; type?: string };
    }).connection;
    if (!conn) return undefined;
    if (conn.type === 'wifi' || conn.type === 'ethernet') return conn.type;
    const effective = conn.effectiveType;
    if (effective === 'slow-2g' || effective === '2g' || effective === '3g') return 'slow';
    if (effective === '4g') return 'mobile';
    return undefined;
  } catch {
    return undefined;
  }
}

/** Time to first byte for THIS navigation, from the Navigation Timing entry. */
function navigationTtfbMs(): number | undefined {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (!nav || !Number.isFinite(nav.responseStart) || nav.responseStart <= 0) return undefined;
    return Math.round(nav.responseStart);
  } catch {
    return undefined;
  }
}

/** Fire-and-forget POST. Must never await on the critical path. */
function post(body: string, useBeacon: boolean): void {
  try {
    if (useBeacon && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon('/api/analytics/ingest', new Blob([body], { type: 'application/json' }));
      return;
    }
    void globalThis.fetch('/api/analytics/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      keepalive: true,
      credentials: 'same-origin',
      mode: 'same-origin',
    }).catch(() => {
      /* analytics failure must never affect the shop */
    });
  } catch {
    /* ignore */
  }
}

export async function flush(reason: string): Promise<void> {
  if (!analyticsEnabled()) return;
  if (buffer.length === 0) return;
  const pending = buffer;
  buffer = [];
  const useBeacon = reason === 'pagehide' || reason === 'visibilitychange';
  for (let i = 0; i < pending.length; i += MAX_BATCH) {
    const env = envelope();
    env.events = pending.slice(i, i + MAX_BATCH);
    if (!env.vid || !env.sid || env.events.length === 0) continue;
    post(JSON.stringify(env), useBeacon);
  }
}

function markActivity(): void {
  try {
    sessionStorage.setItem('pb_last_activity', String(Date.now()));
  } catch {
    /* ignore */
  }
  if (idleResetTimer) clearTimeout(idleResetTimer);
  idleResetTimer = setTimeout(() => {
    idleResetTimer = null;
  }, IDLE_TIMEOUT_MS);
}

function isIdle(): boolean {
  try {
    if (idleResetTimer !== null) return false;
    return Date.now() - (Number(sessionStorage.getItem('pb_last_activity')) || 0) > IDLE_TIMEOUT_MS;
  } catch {
    return true;
  }
}

function isStaffPath(): boolean {
  try {
    const p = location.pathname;
    return p.startsWith('/admin') || p.startsWith('/vendor');
  } catch {
    return true;
  }
}

function deviceBucket(): string {
  const w = window.innerWidth || 0;
  if (w <= 430) return 'mobile';
  if (w <= 1024) return 'tablet';
  return 'desktop';
}

function startSessionIfIdle(): void {
  if (!analyticsEnabled() || isStaffPath()) return;
  const session = getSessionRecord();
  if (session.sid && !session.seen) {
    let newVisitor = false;
    try {
      newVisitor = !localStorage.getItem(VISITOR_KEY);
    } catch {
      /* storage blocked: treat as a returning visitor, never invent a new one */
    }
    const sp = new URLSearchParams(location.search);
    queue({
      type: 'session_start',
      ts: Date.now(),
      event_uuid: uuid(),
      new_visitor: newVisitor,
      device: deviceBucket(),
      browser: browserFamily(),
      os: osFamily(),
      net: networkClass(),
      ttfb_ms: navigationTtfbMs(),
      locale: currentLocale(),
      ref: referrerHost(),
      utm_source: cap(sp.get('utm_source'), 60),
      utm_medium: cap(sp.get('utm_medium'), 40),
      utm_campaign: cap(sp.get('utm_campaign'), 60),
    });
  }
  if (!heartbeatTimer) {
    heartbeatTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && !isIdle()) queue({ type: 'heartbeat', ts: Date.now(), event_uuid: uuid() });
    }, HEARTBEAT_MS);
  }
}

function ensureFlushTimer(): void {
  if (!flushTimer) flushTimer = setInterval(() => void flush('interval'), FLUSH_INTERVAL_MS);
}

function startDwell(productId: string): void {
  if (!analyticsEnabled() || isStaffPath()) return;
  stopDwell();
  dwellProductId = productId;
  dwellActiveMs = 0;
  dwellScrollPct = 0;
  dwellStart = document.visibilityState === 'visible' && !isIdle() ? Date.now() : null;
  if (!dwellTimer) {
    dwellTimer = setInterval(() => {
      if (dwellProductId && dwellStart !== null && document.visibilityState === 'visible' && !isIdle()) {
        dwellActiveMs += 1_000;
        dwellStart = Date.now();
      }
    }, 1_000);
  }
}

function stopDwell(): void {
  if (dwellProductId && dwellActiveMs > 2_000) {
    queue({
      type: 'product_dwell',
      ts: Date.now(),
      event_uuid: uuid(),
      product_id: dwellProductId,
      active_dwell_ms: Math.round(dwellActiveMs),
      scroll_pct: Math.round(dwellScrollPct),
    });
  }
  dwellProductId = null;
  dwellActiveMs = 0;
  dwellStart = null;
  dwellScrollPct = 0;
}

function flushWebVitals(): void {
  if (vitalsFlushed || !analyticsEnabled() || isStaffPath()) return;
  if (latestLcpMs === null && latestInpMs === null && !clsSeen) return;
  vitalsFlushed = true;
  queue({
    type: 'web_vitals',
    ts: Date.now(),
    event_uuid: uuid(),
    path: cap(location.pathname, 120),
    ...(latestLcpMs !== null ? { lcp_ms: Math.round(latestLcpMs) } : {}),
    ...(latestInpMs !== null ? { inp_ms: Math.round(latestInpMs) } : {}),
    ...(clsSeen ? { cls_x1000: Math.round(latestCls * 1000) } : {}),
  });
}

function installWebVitalsObservers(): void {
  if (typeof PerformanceObserver === 'undefined') return;
  try {
    const supported = PerformanceObserver.supportedEntryTypes ?? [];

    if (supported.includes('largest-contentful-paint')) {
      const lcpObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last && Number.isFinite(last.startTime) && last.startTime > 0) {
          latestLcpMs = last.startTime;
        }
      });
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
    }

    if (supported.includes('layout-shift')) {
      const clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value?: number;
            hadRecentInput?: boolean;
          };
          if (!shift.hadRecentInput && typeof shift.value === 'number' && Number.isFinite(shift.value)) {
            latestCls += shift.value;
            clsSeen = true;
          }
        }
      });
      clsObserver.observe({ type: 'layout-shift', buffered: true });
    }

    if (supported.includes('event')) {
      const inpObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const ev = entry as PerformanceEntry & { interactionId?: number };
          if ((ev.interactionId ?? 0) > 0 && Number.isFinite(ev.duration)) {
            latestInpMs = Math.max(latestInpMs ?? 0, ev.duration);
          }
        }
      });
      inpObserver.observe({
        type: 'event',
        buffered: true,
        durationThreshold: 40,
      } as PerformanceObserverInit);
    }
  } catch {
    /* unsupported browser observer options are non-fatal */
  }
}


/**
 * Flushes the active time the visitor spent on the previous page as a `page_dwell` event.
 * Called on route change, on tab hide and on pagehide, so the number is always closed out.
 */
export function flushPageDwell(): void {
  try {
    if (!pageDwellPath || !analyticsEnabled()) return;
    const path = pageDwellPath;
    const visible = pageDwellVisibleMs;
    const scroll = pageDwellScrollPct;
    pageDwellPath = null;
    pageDwellVisibleMs = 0;
    pageDwellStartedAt = 0;
    pageDwellScrollPct = 0;
    if (visible < 1_000) return; // under a second is noise, not a visit
    queue({
      type: 'page_dwell',
      ts: Date.now(),
      event_uuid: uuid(),
      path,
      active_dwell_ms: Math.round(Math.min(visible, 3_600_000)),
      scroll_pct: Math.round(scroll),
      device: deviceBucket(),
    });
  } catch {
    /* ignore */
  }
}

export function trackPageView(path: string): void {
  try {
    if (!analyticsEnabled() || isStaffPath()) return;
    flushPageDwell();
    pageDwellPath = path.slice(0, 120);
    pageDwellStartedAt = Date.now();
    pageDwellVisibleMs = 0;
    pageDwellScrollPct = 0;
    startSessionIfIdle();
    ensureFlushTimer();
    markActivity();
    // De-dup: identical path within 3 s (route remount / StrictMode double-invoke).
    if (path === lastPagePath && Date.now() - lastPageTs < 3_000) return;
    lastPagePath = path;
    lastPageTs = Date.now();
    const sp = new URLSearchParams(location.search);
    queue({
      type: 'page_view',
      ts: Date.now(),
      event_uuid: uuid(),
      path: path.slice(0, 120),
      ref: referrerHost(),
      utm_source: cap(sp.get('utm_source'), 60),
      utm_medium: cap(sp.get('utm_medium'), 40),
      utm_campaign: cap(sp.get('utm_campaign'), 60),
      device: deviceBucket(),
    });
    forwardExternalPageView(path, true);
  } catch {
    /* ignore */
  }
}

function referrerHost(): string {
  try {
    if (!document.referrer) return '';
    const url = new URL(document.referrer);
    return cap(url.hostname, 60);
  } catch {
    return '';
  }
}

function cap(value: string | null, max: number): string {
  return (value ?? '').slice(0, max);
}

export function trackProductView(productId: string, pricePoisha?: number): void {
  try {
    if (!analyticsEnabled() || isStaffPath()) return;
    const safeId = String(productId).slice(0, 60);
    queue({
      type: 'product_view',
      ts: Date.now(),
      event_uuid: uuid(),
      product_id: safeId,
      price_poisha: typeof pricePoisha === 'number' && Number.isFinite(pricePoisha) ? Math.round(pricePoisha) : undefined,
    });
    startDwell(safeId);
    forwardExternalProductView(safeId, pricePoisha, true);
  } catch {
    /* ignore */
  }
}

export function trackEvent(type: string, props: Record<string, unknown> = {}): void {
  try {
    if (!analyticsEnabled() || isStaffPath()) return;
    queue({ type, ts: Date.now(), event_uuid: uuid(), ...props });
    if (type === 'add_to_cart' && typeof props.product_id === 'string') {
      forwardExternalAddToCart(props.product_id, true);
    } else if (type === 'checkout_step') {
      forwardExternalCheckout(true);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Forwards confirmed order placement to consent-gated external ad tags (Meta Pixel / GA4).
 * First-party purchase counts always remain server-truth from ERP orders (never browser events).
 */
export function trackPurchase(input: { orderNo: string; valuePoisha?: number }): void {
  try {
    if (!analyticsEnabled() || isStaffPath()) return;
    forwardExternalPurchase(input, true);
  } catch {
    /* ignore */
  }
}

export function trackError(message: string, stackTop: string, path: string): void {
  try {
    if (!analyticsEnabled() || isStaffPath()) return;
    if (!allowErrorReport()) return;
    queue({
      type: 'js_error',
      ts: Date.now(),
      event_uuid: uuid(),
      message: cap(message, 200),
      stack_top: cap(stackTop, 200),
      path: cap(path, 120),
    });
  } catch {
    /* ignore */
  }
}

export function trackApiFailure(
  path: string,
  httpStatus: number,
  latencyMs: number,
  message: string,
): void {
  try {
    if (!analyticsEnabled() || isStaffPath()) return;
    if (!allowErrorReport()) return;
    queue({
      type: 'api_failure',
      ts: Date.now(),
      event_uuid: uuid(),
      path: cap(path, 120),
      ...(httpStatus >= 100 && httpStatus <= 599 ? { http_status: Math.round(httpStatus) } : {}),
      latency_ms: Math.max(0, Math.round(latencyMs)),
      message: cap(message, 200),
    });
  } catch {
    /* ignore */
  }
}

// --- Lifecycle wiring (one call from the app bootstrap) ---

export function installLifecycle(): void {
  if (typeof window === 'undefined' || lifecycleInstalled) return;
  lifecycleInstalled = true;

  try {
    installWebVitalsObservers();

    window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stopDwell();
      if (pageDwellPath && pageDwellStartedAt > 0) {
        pageDwellVisibleMs += Date.now() - pageDwellStartedAt;
        pageDwellStartedAt = 0;
      }
      flushPageDwell();
      flushWebVitals();
      void flush('visibilitychange');
    } else {
      dwellStart = Date.now();
      if (pageDwellPath && pageDwellStartedAt === 0) pageDwellStartedAt = Date.now();
    }
  });
  window.addEventListener('pagehide', () => {
    stopDwell();
    if (pageDwellPath && pageDwellStartedAt > 0) {
      pageDwellVisibleMs += Date.now() - pageDwellStartedAt;
      pageDwellStartedAt = 0;
    }
    flushPageDwell();
    flushWebVitals();
    void flush('pagehide');
  });
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((evt) =>
    window.addEventListener(evt, () => markActivity(), { passive: true, capture: true }),
  );
  window.addEventListener(
    'scroll',
    () => {
      try {
        const doc = document.documentElement;
        const pct = Math.round((doc.scrollTop / Math.max(1, doc.scrollHeight - doc.clientHeight)) * 100);
        if (pct > dwellScrollPct) dwellScrollPct = pct;
        if (pct > pageDwellScrollPct) pageDwellScrollPct = pct;
      } catch {
        /* ignore */
      }
    },
    { passive: true },
  );
  window.addEventListener('error', (ev) => {
    trackError(String(ev.message ?? 'error'), String((ev.error?.stack ?? '').split('\n')[1] ?? ''), location.pathname);
  });
    window.addEventListener('unhandledrejection', (ev) => {
      trackError(`unhandledrejection:${String((ev.reason as Error)?.message ?? ev.reason).slice(0, 100)}`, '', location.pathname);
    });
  } catch {
    /* analytics lifecycle must never crash app startup */
  }
}

export function hardReset(): void {
  buffer = [];
  lastPagePath = '';
  lastPageTs = 0;
  dwellProductId = null;
  dwellActiveMs = 0;
  dwellStart = null;
  dwellScrollPct = 0;
  if (dwellTimer) clearInterval(dwellTimer);
  dwellTimer = null;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  revokeExternalConsent();
  try {
    localStorage.removeItem(SESSION_KEY);
    writeConsentCookie('decline');
  } catch {
    /* ignore */
  }
}
