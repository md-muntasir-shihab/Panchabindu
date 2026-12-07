/**
 * Tests for the visitor-visibility aggregation (live board, geo, journeys, connectivity)
 * and the geo/network resolution helpers. Pure functions only — no server, no store.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeConnectivitySummary,
  computeGeoBreakdown,
  computeLiveVisitors,
  computeProductFunnel,
  computeVisitorJourneys,
  indexSessions,
  LIVE_WINDOW_MS,
} from '../../artifacts/api-server/imported/src/lib/analytics/analytics-visibility.ts';
import {
  ipHintFromHash,
  maskAccountHandle,
  matchDivisionByName,
  normalizeCountryCode,
  normalizeNetworkClass,
  resolveEdgeGeo,
  roundGpsCoordinate,
  roundGpsLongitude,
} from '../../artifacts/api-server/imported/src/lib/analytics/analytics-geo.ts';
import { BD_DIVISIONS } from '../../artifacts/api-server/imported/src/lib/geo/bd-address-directory.ts';

const NOW = Date.UTC(2026, 11, 6, 10, 0, 0);

function ev(over = {}) {
  return {
    ts: NOW,
    euid: `e-${Math.random().toString(16).slice(2, 10)}`,
    type: 'page_view',
    vid: 'vid-aaaa1111',
    sid: 'sid-aaaa1111',
    ...over,
  };
}

function headers(map) {
  return { get: (name) => map[name] ?? null };
}

test('normalizeCountryCode handles names, Bangla and bare codes', () => {
  assert.equal(normalizeCountryCode('bd'), 'BD');
  assert.equal(normalizeCountryCode('Bangladesh'), 'BD');
  assert.equal(normalizeCountryCode('বাংলাদেশ'), 'BD');
  assert.equal(normalizeCountryCode('us'), 'US');
  assert.equal(normalizeCountryCode(''), undefined);
  assert.equal(normalizeCountryCode(null), undefined);
});

test('matchDivisionByName maps edge strings onto real divisions only', () => {
  const dhaka = BD_DIVISIONS.find((d) => d.name_en === 'Dhaka');
  assert.ok(dhaka);
  assert.equal(matchDivisionByName('dhaka')?.id, dhaka.id);
  // A city that is not a division must not be coerced into one.
  assert.equal(matchDivisionByName('Gazipur'), undefined);
});

test('resolveEdgeGeo trusts the edge only when told to', () => {
  const h = headers({
    'x-vercel-ip-country': 'BD',
    'x-vercel-ip-country-region': 'Dhaka',
    'x-vercel-ip-city': 'Dhaka',
  });
  const trusted = resolveEdgeGeo(h, true);
  assert.equal(trusted.country, 'BD');
  assert.equal(trusted.region, 'Dhaka');
  assert.equal(trusted.geoSrc, 'edge');
  assert.equal(resolveEdgeGeo(h, false).geoSrc, 'none');
  assert.equal(resolveEdgeGeo(h, false).country, undefined);
});

test('resolveEdgeGeo never invents a region from an unknown string', () => {
  const geo = resolveEdgeGeo(
    headers({ 'x-vercel-ip-country': 'BD', 'x-vercel-ip-country-region': 'Chattogram' }),
    true,
  );
  assert.equal(geo.country, 'BD');
  assert.equal(geo.geoSrc, 'edge');
  assert.ok(geo.region === 'Chattogram' || geo.region_id !== undefined);
});

test('network class normalisation keeps only the coarse buckets', () => {
  assert.equal(normalizeNetworkClass('4g'), 'mobile');
  assert.equal(normalizeNetworkClass('3g'), 'slow');
  assert.equal(normalizeNetworkClass('slow-2g'), 'slow');
  assert.equal(normalizeNetworkClass('wifi'), 'wifi');
  // Already-normalised buckets from the tracker are accepted too.
  assert.equal(normalizeNetworkClass('slow'), 'slow');
  assert.equal(normalizeNetworkClass('mobile'), 'mobile');
  assert.equal(normalizeNetworkClass('5g'), undefined);
  assert.equal(normalizeNetworkClass(42), undefined);
});

test('GPS coordinates are rounded to ~1 km and range-checked', () => {
  assert.equal(roundGpsCoordinate(23.81034), 23.81);
  assert.equal(roundGpsCoordinate(123.4), undefined);
  assert.equal(roundGpsLongitude(90.41252), 90.41);
  assert.equal(roundGpsLongitude(200), undefined);
  assert.equal(roundGpsLongitude('nope'), undefined);
});

test('account handles are masked, never echoed', () => {
  // Local part is masked to 2–4 stars: the address is recognisable, not recoverable.
  assert.equal(maskAccountHandle('muntasir@example.com'), 'm****@example.com');
  assert.equal(maskAccountHandle('ab@example.com'), 'a**@example.com');
  assert.equal(maskAccountHandle('01712345678'), '017*****678');
  assert.equal(maskAccountHandle(''), null);
  assert.equal(maskAccountHandle(null), null);
  const masked = maskAccountHandle('verylonglocalpart@example.com');
  assert.ok(!masked.includes('verylonglocalpart'));
});

test('ipHintFromHash exposes only a short digest prefix', () => {
  const hash = 'abcdef0123456789abcdef0123456789';
  assert.equal(ipHintFromHash(hash), 'abcdef01');
  assert.equal(ipHintFromHash(undefined), undefined);
});

test('indexSessions sums active dwell and keeps the best geo evidence', () => {
  const { sessions } = indexSessions([
    ev({ type: 'product_dwell', product_id: 'p1', dwell_ms: 4_000 }),
    ev({ type: 'page_dwell', dwell_ms: 2_000 }),
    ev({ ts: NOW + 1_000, type: 'page_view', geoSrc: 'edge', country: 'BD', region: 'Khulna' }),
    ev({ ts: NOW + 2_000, type: 'geo_resolved', geoSrc: 'checkout', district_id: 24 }),
  ]);
  const s = sessions.get('sid-aaaa1111');
  assert.ok(s);
  assert.equal(s.activeMs, 6_000);
  assert.equal(s.districtId, 24);
  assert.equal(s.geoSrc, 'checkout');
  assert.equal(s.country, 'BD');
  assert.equal(s.region, 'Khulna');
});

test('live board counts only sessions inside the live window, newest first', () => {
  const events = [
    ev({ vid: 'vid-live1111', sid: 'sid-live1111', ts: NOW - 30_000, type: 'heartbeat' }),
    ev({ vid: 'vid-old11111', sid: 'sid-old11111', ts: NOW - LIVE_WINDOW_MS - 60_000 }),
    ev({ vid: 'vid-signed11', sid: 'sid-signed11', ts: NOW - 10_000, type: 'page_view', customer_id: 'cust-9' }),
  ];
  const { liveNow, rows } = computeLiveVisitors({
    events,
    now: NOW,
    accountLabel: (id) => `#${id.slice(-4)}`,
  });
  assert.equal(liveNow, 2);
  assert.equal(rows[0].sid, 'sid-signed11');
  assert.equal(rows[0].signedIn, true);
  assert.equal(rows[0].accountLabel, '#st-9');
  assert.equal(rows.some((r) => r.sid === 'sid-old11111'), false);
});

test('live rows never expose a raw IP — only the digest prefix', () => {
  const { rows } = computeLiveVisitors({
    events: [ev({ sid: 'sid-ip111111', vid: 'vid-ip111111', ip_hash: 'deadbeefcafe1234' })],
    now: NOW,
  });
  assert.equal(rows[0].ipHint, 'deadbeef');
  assert.ok(!JSON.stringify(rows).includes('deadbeefcafe1234'));
});

test('product funnel dedupes viewers, computes cart rate and averages', () => {
  const rows = computeProductFunnel({
    events: [
      ev({ type: 'product_view', product_id: 'p1', vid: 'v1' }),
      ev({ type: 'product_view', product_id: 'p1', vid: 'v1' }),
      ev({ type: 'product_view', product_id: 'p1', vid: 'v2' }),
      ev({ type: 'add_to_cart', product_id: 'p1', vid: 'v1' }),
      ev({ type: 'product_dwell', product_id: 'p1', dwell_ms: 3_000, scroll: 80 }),
      ev({ type: 'product_dwell', product_id: 'p1', dwell_ms: 5_000, scroll: 40 }),
    ],
    catalog: [{ productId: 'p1', nameBn: 'পণ্য', nameEn: 'Product' }],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].views, 3);
  assert.equal(rows[0].uniqueViewers, 2);
  assert.equal(rows[0].addToCarts, 1);
  assert.equal(rows[0].cartRatePct, 50);
  assert.equal(rows[0].avgDwellMs, 4_000);
  assert.equal(rows[0].avgScrollPct, 60);
  assert.equal(rows[0].nameEn, 'Product');
});

test('geo breakdown separates country, division and visitor-provided district', () => {
  const events = [
    ev({ sid: 's1', vid: 'v1', country: 'BD', region: 'Khulna', region_id: 4, geoSrc: 'edge' }),
    ev({ sid: 's1', vid: 'v1', district_id: 24, geoSrc: 'checkout', country: 'BD', region_id: 4 }),
    ev({ sid: 's2', vid: 'v2', country: 'BD', region: 'Dhaka', region_id: 6, geoSrc: 'edge' }),
    ev({ sid: 's3', vid: 'v3' }),
  ];
  const geo = computeGeoBreakdown({ events });
  assert.equal(geo.country[0].key, 'BD');
  assert.equal(geo.country[0].sessions, 2);
  assert.equal(geo.division.length, 2);
  const khulna = geo.division.find((d) => d.key === 'div:4');
  assert.ok(khulna);
  assert.equal(khulna.sessions, 1);
  assert.equal(geo.district.length, 1);
  assert.equal(geo.district[0].sessions, 1);
  // Every session is accounted for in the coverage bar, including "unknown".
  const covered = geo.coverage.reduce((sum, c) => sum + c.sessions, 0);
  assert.equal(covered, 3);
  assert.ok(geo.coverage.some((c) => c.source === 'none'));
});

test('journeys aggregate sessions per visitor', () => {
  const events = [
    ev({ vid: 'v1', sid: 's1', ts: NOW - 3_600_000, path: '/', type: 'page_view' }),
    ev({ vid: 'v1', sid: 's1', ts: NOW - 3_500_000, type: 'page_dwell', dwell_ms: 30_000 }),
    ev({ vid: 'v1', sid: 's2', ts: NOW - 60_000, path: '/p/1', type: 'product_view', product_id: 'p1' }),
    ev({ vid: 'v2', sid: 's3', ts: NOW - 120_000, type: 'add_to_cart', product_id: 'p1' }),
  ];
  const { totalVisitors, rows } = computeVisitorJourneys({ events });
  assert.equal(totalVisitors, 2);
  const v1 = rows.find((r) => r.vid === 'v1');
  assert.ok(v1);
  assert.equal(v1.sessions, 2);
  assert.equal(v1.totalActiveMs, 30_000);
  assert.equal(v1.productViews, 1);
  assert.deepEqual(v1.productIds, ['p1']);
  assert.ok(v1.paths.includes('/'));
});

test('connectivity summarises network mix, TTFB p75 and failing endpoints', () => {
  const events = [
    ev({ sid: 's1', type: 'session_start', net: 'slow', ttfb_ms: 900, browser: 'Chrome' }),
    ev({ sid: 's2', type: 'session_start', net: 'wifi', ttfb_ms: 300 }),
    ev({ sid: 's1', type: 'api_failure', path: '/api/orders', http_status: 503, latency_ms: 2_000 }),
    ev({ sid: 's2', type: 'api_failure', path: '/api/orders', http_status: 500, latency_ms: 1_000 }),
  ];
  const summary = computeConnectivitySummary({ events });
  assert.equal(summary.network.find((n) => n.key === 'slow')?.sessions, 1);
  assert.equal(summary.ttfb.count, 2);
  assert.equal(summary.ttfb.p75, 900);
  assert.equal(summary.apiFailureSessionPct, 100);
  const endpoint = summary.failingEndpoints[0];
  assert.equal(endpoint.path, '/api/orders');
  assert.equal(endpoint.failures, 2);
  assert.equal(endpoint.sessions, 2);
  assert.equal(endpoint.avgLatencyMs, 1_500);
  assert.equal(summary.daily.length, 1);
});

test('connectivity is empty-but-valid with no events', () => {
  const summary = computeConnectivitySummary({ events: [] });
  assert.equal(summary.ttfb.p75, null);
  assert.equal(summary.apiFailureSessionPct, 0);
  assert.deepEqual(summary.failingEndpoints, []);
  assert.deepEqual(summary.daily, []);
});
