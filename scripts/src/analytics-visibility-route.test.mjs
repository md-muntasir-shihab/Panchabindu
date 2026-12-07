/**
 * Route-level tests for the visitor-visibility feature:
 *   - POST /api/analytics/ingest persists server-resolved geography + salted IP digest
 *   - POST /api/analytics/ingest drops events without consent, with staff referer, or with a
 *     visitor-supplied district on a plain page view
 *   - GET /api/admin/analytics/visibility is super-admin only and returns a privacy-safe board
 *
 * Runs in a throwaway cwd with local JSON persistence, mirroring consent-link-route.test.mjs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-visibility-'));
process.chdir(TMP);
process.env.NODE_ENV = 'test';
process.env.PANCHABINDU_PERSISTENCE = 'json';
process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = '1';
process.env.PANCHABINDU_BYPASS_AUTH = '0';
process.env.CREDENTIALS_ENCRYPTION_KEY =
  process.env.CREDENTIALS_ENCRYPTION_KEY ||
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
// Simulate the trusted edge so geo headers and client-IP hashing are exercised.
process.env.VERCEL = '1';

const ingest = await import(
  new URL('../../artifacts/api-server/imported/app/api/analytics/ingest/route.ts', import.meta.url).href
);
const visibility = await import(
  new URL('../../artifacts/api-server/imported/app/api/admin/analytics/visibility/route.ts', import.meta.url).href
);
const repo = await import(
  new URL('../../artifacts/api-server/imported/src/lib/analytics/analytics-repository.ts', import.meta.url).href
);
const cryptoMod = await import(
  new URL('../../artifacts/api-server/imported/src/lib/security/crypto-session.ts', import.meta.url).href
);
const { readAdminStore } = await import(
  new URL('../../artifacts/api-server/imported/src/lib/admin/phase4a-service.ts', import.meta.url).href
);

const CONSENT = 'pb_analytics_consent=1';
const VID = 'aaaa1111-2222-3333-4444-555566667777';
const SID = 'bbbb1111-2222-3333-4444-555566667777';

function event(over = {}) {
  return {
    type: 'page_view',
    ts: Date.now(),
    event_uuid: `e-${Math.random().toString(16).slice(2, 12)}`,
    path: '/products/widget',
    ...over,
  };
}

function post(events, extraHeaders = {}) {
  return ingest.POST(
    new Request('http://127.0.0.1:3112/api/analytics/ingest', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:3112',
        cookie: CONSENT,
        'x-vercel-ip-country': 'BD',
        'x-vercel-ip-country-region': 'Khulna',
        'x-vercel-ip-city': 'Khulna',
        'x-vercel-forwarded-for': '203.0.113.44',
        ...extraHeaders,
      },
      body: JSON.stringify({ v: 1, vid: VID, sid: SID, locale: 'bn', events }),
    }),
  );
}

function adminSession() {
  const adminUser = readAdminStore().users.find((u) => u.roleSlug === 'super_admin');
  assert.ok(adminUser, 'fixture must seed a super_admin');
  const session = cryptoMod.createAdminSession({
    userId: adminUser.userId,
    username: adminUser.username,
    roleSlug: 'super_admin',
  });
  return session.token;
}

test('ingest stores server-resolved geo, a salted IP digest and client hints', async () => {
  const res = await post([
    event({ type: 'session_start', device: 'mobile', browser: 'Chrome', os: 'Android', net: 'slow', ttfb_ms: 780 }),
  ]);
  assert.equal(res.status, 204);

  const stored = repo.readAnalyticsEvents();
  const last = stored[stored.length - 1];
  assert.equal(last.country, 'BD');
  assert.equal(last.region, 'Khulna');
  assert.equal(last.geoSrc, 'edge');
  assert.equal(last.browser, 'Chrome');
  assert.equal(last.os, 'Android');
  assert.equal(last.net, 'slow');
  assert.equal(last.ttfb_ms, 780);
  assert.equal(last.locale, 'bn');
  // The digest exists but the raw address never does.
  assert.match(last.ip_hash, /^[0-9a-f]{32}$/);
  assert.ok(!JSON.stringify(stored).includes('203.0.113.44'));
});

test('a visitor-typed district is stored only on checkout-type events', async () => {
  await post([event({ type: 'page_view', district_id: 24 })]);
  let stored = repo.readAnalyticsEvents();
  assert.equal(stored[stored.length - 1].district_id, undefined);

  await post([event({ type: 'geo_resolved', district_id: 24, upazila_id: 2401 })]);
  stored = repo.readAnalyticsEvents();
  const last = stored[stored.length - 1];
  assert.equal(last.district_id, 24);
  assert.equal(last.geoSrc, 'checkout');
});

test('GPS coordinates are accepted only on an explicit geo_resolved event', async () => {
  await post([event({ type: 'page_view', lat: 23.81, lon: 90.41 })]);
  let stored = repo.readAnalyticsEvents();
  let last = stored[stored.length - 1];
  // A stray position on a page view is dropped, and the coarse geo source stays 'edge'.
  assert.equal(last.lat, undefined);
  assert.equal(last.lon, undefined);
  assert.equal(last.geoSrc, 'edge');

  await post([event({ type: 'geo_resolved', lat: 23.81034, lon: 90.41252 })]);
  stored = repo.readAnalyticsEvents();
  last = stored[stored.length - 1];
  assert.equal(last.lat, 23.81);
  assert.equal(last.lon, 90.41);
  assert.equal(last.geoSrc, 'gps');
});

test('ingest refuses batches without consent, from staff pages, or with a huge body', async () => {
  const before = repo.readAnalyticsEvents().length;

  const noConsent = await ingest.POST(
    new Request('http://127.0.0.1:3112/api/analytics/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-vercel-forwarded-for': '203.0.113.44' },
      body: JSON.stringify({ v: 1, vid: VID, sid: SID, events: [event()] }),
    }),
  );
  assert.equal(noConsent.status, 204);

  const staff = await post([event()], { referer: 'http://127.0.0.1:3112/admin/orders' });
  assert.equal(staff.status, 204);

  const huge = await post([event({ path: '/x'.repeat(40_000) })]);
  assert.equal(huge.status, 204);

  assert.equal(repo.readAnalyticsEvents().length, before);
});

test('ingest drops events whose timestamp is far outside the allowed skew', async () => {
  const before = repo.readAnalyticsEvents().length;
  await post([event({ ts: Date.now() - 60 * 60_000 })]);
  assert.equal(repo.readAnalyticsEvents().length, before);
});

test('visibility route is super-admin only', async () => {
  const anonymous = await visibility.GET(
    new Request('http://127.0.0.1:3112/api/admin/analytics/visibility?days=7'),
  );
  assert.equal(anonymous.status, 403);
  const body = await anonymous.json();
  assert.equal(body.success, false);
});

test('visibility route returns a privacy-safe board for a super admin', async () => {
  await post([
    event({ type: 'product_view', product_id: 'prod-1', path: '/p/prod-1' }),
    event({ type: 'product_dwell', product_id: 'prod-1', active_dwell_ms: 12_000, scroll_pct: 70 }),
    event({ type: 'heartbeat' }),
  ]);

  const token = adminSession();
  const res = await visibility.GET(
    new Request('http://127.0.0.1:3112/api/admin/analytics/visibility?days=7', {
      headers: { cookie: `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${token}` },
    }),
  );
  assert.equal(res.status, 200);
  const payload = await res.json();

  assert.equal(payload.success, true);
  assert.equal(payload.privacy.rawIpStored, false);
  assert.ok(payload.live.liveNow >= 1);
  const liveRow = payload.live.rows[0];
  assert.equal(liveRow.ipHint.length, 8);
  assert.ok(liveRow.net === 'slow' || liveRow.net === null);
  assert.ok(payload.geo.country.some((c) => c.key === 'BD'));
  assert.ok(payload.products.some((p) => p.productId === 'prod-1' && p.avgDwellMs === 12_000));
  assert.ok(payload.journeys.totalVisitors >= 1);
  assert.ok(payload.connectivity.network.length >= 1);

  // No raw address, phone or email anywhere in the response.
  const serialized = JSON.stringify(payload);
  assert.ok(!serialized.includes('203.0.113.44'));
  assert.ok(!/@[a-z]+\.(com|net)/i.test(serialized));
});

test('visibility route rejects an out-of-range range parameter by clamping to 1 day', async () => {
  const token = adminSession();
  const res = await visibility.GET(
    new Request('http://127.0.0.1:3112/api/admin/analytics/visibility?days=9999', {
      headers: { cookie: `${cryptoMod.ADMIN_SESSION_COOKIE_NAME}=${token}` },
    }),
  );
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.rangeDays, 1);
});
