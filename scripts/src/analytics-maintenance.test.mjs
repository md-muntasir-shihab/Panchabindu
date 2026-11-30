/**
 * Tests for the daily analytics maintenance helpers (rollup + purge + merge).
 * Run: pnpm run test:analytics
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  ANALYTICS_DAILY_MAX_DAYS,
  dayKeyDhaka,
  mergeDailyRows,
  purgeExpiredEvents,
  rollupDaily,
} = await import(
  new URL(
    '../../artifacts/api-server/imported/src/lib/analytics/analytics-maintenance.ts',
    import.meta.url,
  ).href
);

const DAY_MS = 24 * 60 * 60 * 1000;
// 2026-11-30 12:00 UTC = 18:00 Dhaka, same calendar day.
const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

test('day keys use the Asia/Dhaka (UTC+6) calendar day', () => {
  assert.equal(dayKeyDhaka(NOW), '2026-11-30');
  // 19:00 UTC is already the next day in Dhaka.
  assert.equal(dayKeyDhaka(Date.UTC(2026, 10, 30, 19, 0, 0)), '2026-12-01');
});

test('rollup counts each event type and distinct sessions per day', () => {
  const events = [
    { ts: NOW, euid: '1', type: 'page_view', sid: 's1' },
    { ts: NOW, euid: '2', type: 'page_view', sid: 's1' },
    { ts: NOW, euid: '3', type: 'page_view', sid: 's2' },
    { ts: NOW, euid: '4', type: 'add_to_cart', sid: 's2' },
    { ts: NOW, euid: '5', type: 'product_view', sid: 's2', product_id: 'p1' },
    { ts: NOW, euid: '6', type: 'product_dwell', sid: 's2', product_id: 'p1', dwell_ms: 4_500 },
    { ts: NOW, euid: '7', type: 'js_error', sid: 's3' },
  ];
  const [row] = rollupDaily(events);
  assert.equal(row.day, '2026-11-30');
  assert.equal(row.views, 3);
  assert.equal(row.sessions, 3);
  assert.equal(row.addToCarts, 1);
  assert.equal(row.productViews, 1);
  assert.equal(row.dwellMs, 4_500);
  assert.equal(row.errors, 1);
});

test('rollup ignores events without a usable timestamp', () => {
  assert.deepEqual(rollupDaily([{ euid: 'x', type: 'page_view' }]), []);
});

test('purge keeps events inside the retention window only', () => {
  const kept = purgeExpiredEvents(
    [
      { ts: NOW - 40 * DAY_MS, euid: 'old', type: 'page_view' },
      { ts: NOW - 1 * DAY_MS, euid: 'new', type: 'page_view' },
      { euid: 'broken', type: 'page_view' },
    ],
    NOW,
    35,
  );
  assert.deepEqual(kept.map((e) => e.euid), ['new']);
});

test('mergeDailyRows keeps the higher count per day and trims the horizon', () => {
  const merged = mergeDailyRows(
    [{ day: '2026-11-29', views: 5, sessions: 2, addToCarts: 0, productViews: 0, dwellMs: 0, errors: 0 }],
    [
      { day: '2026-11-29', views: 7, sessions: 3, addToCarts: 1, productViews: 2, dwellMs: 100, errors: 0 },
      { day: '2026-11-30', views: 1, sessions: 1, addToCarts: 0, productViews: 0, dwellMs: 0, errors: 0 },
    ],
    1,
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].day, '2026-11-30');
  assert.equal(ANALYTICS_DAILY_MAX_DAYS, 730);

  const untrimmed = mergeDailyRows([], [
    { day: '2026-11-29', views: 5, sessions: 2, addToCarts: 0, productViews: 0, dwellMs: 0, errors: 0 },
    { day: '2026-11-29', views: 9, sessions: 3, addToCarts: 0, productViews: 0, dwellMs: 0, errors: 0 },
  ]);
  assert.equal(untrimmed.length, 1);
  assert.equal(untrimmed[0].views, 9);
});
