/**
 * Characterization tests for the analytics repository budget/dedup logic.
 * Run: pnpm run test:analytics   (tsx --test, same convention as test:dashboard)
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const repo = await import(
  new URL(
    '../../artifacts/api-server/imported/src/lib/analytics/analytics-repository.ts',
    import.meta.url,
  ).href
);
const { ANALYTICS_MAX_EVENTS, ANALYTICS_RAW_RETENTION_DAYS, appendWithBudget } = repo;

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

function event(overrides = {}) {
  return { ts: NOW, euid: `e-${Math.random().toString(16).slice(2, 10)}`, type: 'page_view', ...overrides };
}

test('exported budget constants are the documented values', () => {
  assert.equal(ANALYTICS_MAX_EVENTS, 20_000);
  assert.equal(ANALYTICS_RAW_RETENTION_DAYS, 35);
});

test('appends new events', () => {
  const next = appendWithBudget([event({ euid: 'a' })], [event({ euid: 'b' })], NOW);
  assert.deepEqual(next.map((e) => e.euid), ['a', 'b']);
});

test('drops an incoming duplicate euid and events without one', () => {
  const next = appendWithBudget(
    [event({ euid: 'a' })],
    [event({ euid: 'a' }), event({ euid: 'b' }), { ts: NOW, type: 'page_view' }],
    NOW,
  );
  assert.deepEqual(next.map((e) => e.euid), ['a', 'b']);
});

test('purges raw events older than the retention window', () => {
  const stale = event({ euid: 'old', ts: NOW - 40 * DAY_MS });
  const fresh = event({ euid: 'new', ts: NOW - 2 * DAY_MS });
  const next = appendWithBudget([stale, fresh], [], NOW);
  assert.deepEqual(next.map((e) => e.euid), ['new']);
});

test('keeps the newest events when the cap is exceeded', () => {
  const full = Array.from({ length: 5 }, (_, i) => event({ euid: `e${i}` }));
  const next = appendWithBudget(full, [event({ euid: 'newest' })], NOW);
  assert.equal(next.at(-1).euid, 'newest');
  assert.equal(next.length, 6);
});
