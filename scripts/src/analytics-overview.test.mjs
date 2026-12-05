/**
 * Unit tests for computeAnalyticsOverview (GET /api/admin/analytics).
 * Covers live 5-minute window, visitor new/returning split, continuous Dhaka
 * daily series with per-day sessions, source/device fallback, catalog product
 * name resolution, and server-truth ERP purchase funnel counts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const mod = await import(
  new URL(
    '../../artifacts/api-server/imported/src/lib/analytics/analytics-overview.ts',
    import.meta.url,
  ).href
);
const { computeAnalyticsOverview, LIVE_WINDOW_MS } = mod;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// 2026-12-04 12:00:00 UTC = 2026-12-04 18:00:00 Asia/Dhaka
const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);

test('liveNow counts only sessions active inside the 5-minute window', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      { ts: NOW - 2 * 60_000, euid: 'e1', type: 'heartbeat', vid: 'v1', sid: 's-live' },
      { ts: NOW - 10 * 60_000, euid: 'e2', type: 'heartbeat', vid: 'v2', sid: 's-stale' },
      { ts: NOW - 30_000, euid: 'e3', type: 'page_view', vid: 'v3', sid: 's-just-arrived' },
    ],
  });
  assert.equal(LIVE_WINDOW_MS, 5 * 60_000);
  assert.equal(result.liveNow, 2);
});

test('returningVisitors compares uniqueVisitors against newVisitors, never sessions', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      // One new visitor with 3 distinct sessions must be 1 new / 0 returning
      { ts: NOW - 3 * HOUR_MS, euid: 'e1', type: 'session_start', vid: 'v-new', sid: 's1', new_visitor: true, device: 'mobile' },
      { ts: NOW - 2 * HOUR_MS, euid: 'e2', type: 'session_start', vid: 'v-new', sid: 's2', new_visitor: false, device: 'mobile' },
      { ts: NOW - 1 * HOUR_MS, euid: 'e3', type: 'session_start', vid: 'v-new', sid: 's3', new_visitor: false, device: 'mobile' },
      // One returning visitor
      { ts: NOW - 30 * 60_000, euid: 'e4', type: 'session_start', vid: 'v-ret', sid: 's4', new_visitor: false, device: 'desktop' },
    ],
  });
  assert.equal(result.uniqueVisitors, 2);
  assert.equal(result.sessions, 4);
  assert.equal(result.newVisitors, 1);
  assert.equal(result.returningVisitors, 1);
});

test('series fills all rangeDays in Dhaka time and counts distinct sessions per day', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      { ts: NOW - 2 * DAY_MS, euid: 'e1', type: 'page_view', vid: 'v1', sid: 's1' },
      { ts: NOW - 2 * DAY_MS + 1000, euid: 'e2', type: 'page_view', vid: 'v1', sid: 's1' },
      { ts: NOW - 2 * DAY_MS + 2000, euid: 'e3', type: 'add_to_cart', vid: 'v1', sid: 's1', product_id: 'p1' },
      { ts: NOW - 10_000, euid: 'e4', type: 'page_view', vid: 'v2', sid: 's2' },
    ],
  });

  assert.equal(result.series.length, 7);
  const twoDaysAgo = result.series.find((r) => r.day === '2026-12-02');
  const today = result.series.find((r) => r.day === '2026-12-04');
  assert.deepEqual(twoDaysAgo, { day: '2026-12-02', views: 2, sessions: 1, addToCarts: 1 });
  assert.deepEqual(today, { day: '2026-12-04', views: 1, sessions: 1, addToCarts: 0 });
  assert.equal(result.hourly.length, 24);
  // NOW is 18:00:00 Dhaka time, so NOW - 10_000 falls at 17:59:50 (hour 17)
  assert.equal(result.hourly.find((h) => h.hour === 18)?.views, 2);
  assert.equal(result.hourly.find((h) => h.hour === 17)?.views, 1);
});

test('falls back to page_view device/source, resolves product titles, and counts non-cancelled ERP orders', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      { ts: NOW - 5_000, euid: 'e1', type: 'page_view', vid: 'v1', sid: 's1', device: 'mobile', utm_source: 'facebook' },
      { ts: NOW - 4_000, euid: 'e2', type: 'product_view', vid: 'v1', sid: 's1', product_id: 'prod-1' },
      { ts: NOW - 3_000, euid: 'e3', type: 'product_dwell', vid: 'v1', sid: 's1', product_id: 'prod-1', dwell_ms: 12_000 },
      { ts: NOW - 2_000, euid: 'e4', type: 'add_to_cart', vid: 'v1', sid: 's1', product_id: 'prod-1' },
      { ts: NOW - 1_000, euid: 'e5', type: 'checkout_step', vid: 'v1', sid: 's1', path: '/checkout' },
      { ts: NOW - 500, euid: 'e6', type: 'js_error', vid: 'v1', sid: 's1', msg: 'boom' },
    ],
    catalogProducts: [
      { productId: 'prod-1', nameBn: 'খাঁটি সুন্দরবনের মধু', nameEn: 'Pure Sundarban Honey', slug: 'sundarban-honey' },
    ],
    orders: [
      { createdAt: new Date(NOW - DAY_MS).toISOString(), status: 'confirmed' },
      { createdAt: new Date(NOW - DAY_MS).toISOString(), status: 'cancelled' },
      { createdAt: new Date(NOW - 20 * DAY_MS).toISOString(), status: 'delivered' },
    ],
  });

  assert.deepEqual(result.devices, [{ device: 'mobile', sessions: 1 }]);
  assert.deepEqual(result.topSources, [{ source: 'facebook', sessions: 1 }]);
  assert.equal(result.jsErrors, 1);
  assert.equal(result.topProducts[0]?.nameBn, 'খাঁটি সুন্দরবনের মধু');
  assert.equal(result.topProducts[0]?.nameEn, 'Pure Sundarban Honey');
  assert.equal(result.topProducts[0]?.dwellMs, 12_000);
  assert.equal(result.topProducts[0]?.dwellCount, 1);
  assert.equal(result.topProducts[0]?.addToCarts, 1);
  assert.deepEqual(result.funnel, [
    { step: 'product_view', count: 1 },
    { step: 'add_to_cart', count: 1 },
    { step: 'checkout', count: 1 },
    { step: 'purchase', count: 1 },
  ]);
});

test('computes previous-period totals, aligned series, and ERP purchase delta window', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      // Current 7-day window (2026-11-28 .. 2026-12-04 Dhaka)
      { ts: NOW - DAY_MS, euid: 'c1', type: 'page_view', vid: 'v1', sid: 's1' },
      { ts: NOW - DAY_MS + 500, euid: 'c2', type: 'add_to_cart', vid: 'v1', sid: 's1', product_id: 'p1' },
      // Previous 7-day window (2026-11-21 .. 2026-11-27 Dhaka) -> NOW - 8 days = 2026-11-26
      { ts: NOW - 8 * DAY_MS, euid: 'p1', type: 'session_start', vid: 'v-prev-1', sid: 'sp1', new_visitor: true },
      { ts: NOW - 8 * DAY_MS + 1000, euid: 'p2', type: 'page_view', vid: 'v-prev-1', sid: 'sp1' },
      { ts: NOW - 8 * DAY_MS + 2000, euid: 'p3', type: 'page_view', vid: 'v-prev-2', sid: 'sp2' },
      { ts: NOW - 8 * DAY_MS + 3000, euid: 'p4', type: 'js_error', vid: 'v-prev-2', sid: 'sp2', msg: 'prev err' },
      // Older than previous window (must be excluded)
      { ts: NOW - 20 * DAY_MS, euid: 'old1', type: 'page_view', vid: 'v-old', sid: 's-old' },
    ],
    orders: [
      { createdAt: new Date(NOW - DAY_MS).toISOString(), status: 'confirmed' },
      { createdAt: new Date(NOW - 9 * DAY_MS).toISOString(), status: 'delivered' },
      { createdAt: new Date(NOW - 9 * DAY_MS).toISOString(), status: 'cancelled' },
      { createdAt: new Date(NOW - 20 * DAY_MS).toISOString(), status: 'delivered' },
    ],
  });

  assert.equal(result.previous.views, 2);
  assert.equal(result.previous.sessions, 2);
  assert.equal(result.previous.uniqueVisitors, 2);
  assert.equal(result.previous.newVisitors, 1);
  assert.equal(result.previous.returningVisitors, 1);
  assert.equal(result.previous.jsErrors, 1);
  assert.equal(result.previous.purchases, 1);
  assert.equal(result.previous.series.length, 7);
  const prevDay = result.previous.series.find((r) => r.day === '2026-11-26');
  assert.deepEqual(prevDay, { day: '2026-11-26', views: 2, sessions: 2, addToCarts: 0 });
});

test('computes Core Web Vitals p75, goodPct, and rating thresholds', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      // 4 LCP samples: 1200, 1800, 2100, 3100 -> p75 index ceil(0.75*4)-1 = 2 -> 2100 (good), goodPct = 75
      { ts: NOW - 4000, euid: 'w1', type: 'web_vitals', vid: 'v1', sid: 's1', lcp_ms: 1200, inp_ms: 180, cls_x1000: 50 },
      { ts: NOW - 3000, euid: 'w2', type: 'web_vitals', vid: 'v2', sid: 's2', lcp_ms: 1800, inp_ms: 320, cls_x1000: 150 },
      { ts: NOW - 2000, euid: 'w3', type: 'web_vitals', vid: 'v3', sid: 's3', lcp_ms: 2100, inp_ms: 350, cls_x1000: 300 },
      { ts: NOW - 1000, euid: 'w4', type: 'web_vitals', vid: 'v4', sid: 's4', lcp_ms: 3100, inp_ms: 600, cls_x1000: 400 },
    ],
  });

  assert.equal(result.webVitals.lcp.p75, 2100);
  assert.equal(result.webVitals.lcp.count, 4);
  assert.equal(result.webVitals.lcp.goodPct, 75);
  assert.equal(result.webVitals.lcp.rating, 'good');

  // INP p75 = 350 -> needs_improvement (200..500)
  assert.equal(result.webVitals.inp.p75, 350);
  assert.equal(result.webVitals.inp.rating, 'needs_improvement');

  // CLS p75 = 300/1000 = 0.3 -> poor (> 0.25)
  assert.equal(result.webVitals.cls.p75, 0.3);
  assert.equal(result.webVitals.cls.rating, 'poor');
});

test('groups JS and API errors by signature, path, and status with affectedSessions and avgLatencyMs', () => {
  const result = computeAnalyticsOverview({
    now: NOW,
    rangeDays: 7,
    events: [
      { ts: NOW - 5000, euid: 'e1', type: 'js_error', vid: 'v1', sid: 's1', path: '/checkout', msg: 'TypeError: Cannot read x', stack: 'at line 10' },
      { ts: NOW - 4000, euid: 'e2', type: 'js_error', vid: 'v2', sid: 's2', path: '/checkout', msg: 'TypeError: Cannot read x', stack: 'at line 12' },
      { ts: NOW - 3000, euid: 'e3', type: 'api_failure', vid: 'v1', sid: 's1', path: '/api/orders', http_status: 500, latency_ms: 800, msg: 'POST /api/orders' },
      { ts: NOW - 2000, euid: 'e4', type: 'api_failure', vid: 'v1', sid: 's1', path: '/api/orders', http_status: 500, latency_ms: 1200, msg: 'POST /api/orders' },
      { ts: NOW - 1000, euid: 'e5', type: 'api_failure', vid: 'v3', sid: 's3', path: '/api/orders', http_status: 500, latency_ms: 1000, msg: 'POST /api/orders' },
      { ts: NOW - 500, euid: 'pd1', type: 'product_dwell', vid: 'v1', sid: 's1', product_id: 'prod-1', dwell_ms: 9000, scroll: 80 },
      { ts: NOW - 400, euid: 'pv1', type: 'product_view', vid: 'v1', sid: 's1', product_id: 'prod-1' },
    ],
  });

  // jsErrors counts both js_error (2) and api_failure (3)
  assert.equal(result.jsErrors, 5);
  assert.equal(result.errorGroups.length, 2);
  // Sorted by count desc -> api_failure (3) first, then js_error (2)
  assert.equal(result.errorGroups[0].kind, 'api_failure');
  assert.equal(result.errorGroups[0].count, 3);
  assert.equal(result.errorGroups[0].affectedSessions, 2);
  assert.equal(result.errorGroups[0].status, 500);
  assert.equal(result.errorGroups[0].avgLatencyMs, 1000);

  assert.equal(result.errorGroups[1].kind, 'js_error');
  assert.equal(result.errorGroups[1].count, 2);
  assert.equal(result.errorGroups[1].affectedSessions, 2);
  assert.equal(result.errorGroups[1].signature, 'TypeError: Cannot read x');
  assert.equal(result.errorGroups[1].sampleStack, 'at line 10');

  assert.equal(result.topProducts[0].scrollSum, 80);
  assert.equal(result.topProducts[0].scrollCount, 1);
});

