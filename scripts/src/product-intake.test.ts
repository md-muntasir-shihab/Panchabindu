import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatIntakeDate,
  formatIntakeMonth,
  formatIntakeRelative,
  intakeAgeDays,
  intakeDayKey,
  intakeMonthKey,
  isNewlyAdded,
  monthOverMonthDelta,
  summarizeProductIntake,
  toBnDigits,
} from '../../artifacts/panchabindu/src/lib/catalog/product-intake';

const NOW = '2026-11-19T12:00:00.000Z';

const product = (
  productId: string,
  createdAt: string | null,
  extra: { vendorId?: string; vendorNameBn?: string; nameBn?: string; status?: string } = {}
) => ({
  productId,
  createdAt,
  nameBn: extra.nameBn ?? `পণ্য ${productId}`,
  vendorId: extra.vendorId ?? 'v-1',
  vendorNameBn: extra.vendorNameBn ?? 'রূপগঞ্জ উইভার্স',
  status: extra.status ?? 'active',
});

test('day keys are UTC based so a late-night save never shifts day', () => {
  assert.equal(intakeDayKey('2026-11-19T23:59:59.999Z'), '2026-11-19');
  assert.equal(intakeDayKey('2026-11-20T00:00:00.000Z'), '2026-11-20');
  assert.equal(intakeMonthKey('2026-11-20T00:00:00.000Z'), '2026-11');
  assert.equal(intakeDayKey(null), null);
  assert.equal(intakeDayKey('not-a-date'), null);
});

test('daily buckets fill empty days and stay oldest → newest', () => {
  const summary = summarizeProductIntake(
    [
      product('p-1', '2026-11-19T09:00:00.000Z'),
      product('p-2', '2026-11-19T10:00:00.000Z'),
      product('p-3', '2026-11-17T05:00:00.000Z'),
      product('p-4', '2026-09-01T05:00:00.000Z'), // outside the 30-day window
    ],
    { now: NOW, dayWindow: 30 }
  );

  assert.equal(summary.days.length, 30);
  assert.equal(summary.days[summary.days.length - 1]?.key, '2026-11-19');
  assert.equal(summary.days[summary.days.length - 1]?.count, 2);
  assert.equal(summary.days.find((day) => day.key === '2026-11-17')?.count, 1);
  assert.equal(summary.days.find((day) => day.key === '2026-11-18')?.count, 0);
  assert.equal(summary.today, 2);
  assert.equal(summary.last7Days, 3);
  assert.deepEqual(summary.peakDay, { key: '2026-11-19', count: 2 });
});

test('monthly buckets run newest → oldest and split this-month vs last-month', () => {
  const summary = summarizeProductIntake(
    [
      product('p-1', '2026-11-02T09:00:00.000Z'),
      product('p-2', '2026-11-12T09:00:00.000Z'),
      product('p-3', '2026-10-14T09:00:00.000Z'),
      product('p-4', '2026-08-01T09:00:00.000Z'),
    ],
    { now: NOW, monthWindow: 6 }
  );

  assert.deepEqual(
    summary.months.map((month) => month.key),
    ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06']
  );
  assert.equal(summary.months[0]?.count, 2);
  assert.equal(summary.thisMonth, 2);
  assert.equal(summary.lastMonth, 1);
  assert.equal(monthOverMonthDelta(summary), 100);
});

test('month window crosses the year boundary without duplicates', () => {
  const summary = summarizeProductIntake([product('p-1', '2026-12-31T18:00:00.000Z')], {
    now: '2027-01-05T00:00:00.000Z',
    monthWindow: 3,
  });
  assert.deepEqual(
    summary.months.map((month) => month.key),
    ['2027-01', '2026-12', '2026-11']
  );
  assert.equal(summary.months[1]?.count, 1);
  assert.equal(summary.thisMonth, 0);
  assert.equal(summary.lastMonth, 1);
  assert.equal(monthOverMonthDelta(summary), -100);
});

test('products without a timestamp are counted but never bucketed', () => {
  const summary = summarizeProductIntake(
    [product('p-1', null), product('p-2', '2026-11-18T09:00:00.000Z')],
    { now: NOW }
  );

  assert.equal(summary.total, 2);
  assert.equal(summary.dated, 1);
  assert.equal(summary.undated, 1);
  assert.equal(summary.thisMonth, 1);
  assert.ok(summary.days.every((day) => day.count <= 1));
});

test('per-vendor roll-up ranks by this month then lifetime', () => {
  const summary = summarizeProductIntake(
    [
      product('p-1', '2026-11-05T09:00:00.000Z', { vendorId: 'v-1', vendorNameBn: 'রূপগঞ্জ উইভার্স' }),
      product('p-2', '2026-11-06T09:00:00.000Z', { vendorId: 'v-1', vendorNameBn: 'রূপগঞ্জ উইভার্স' }),
      product('p-3', '2026-10-06T09:00:00.000Z', { vendorId: 'v-1', vendorNameBn: 'রূপগঞ্জ উইভার্স' }),
      product('p-4', '2026-11-08T09:00:00.000Z', { vendorId: 'v-2', vendorNameBn: 'সুন্দরবন মধু' }),
      product('p-5', '2026-09-08T09:00:00.000Z', { vendorId: 'v-2', vendorNameBn: 'সুন্দরবন মধু' }),
    ],
    { now: NOW }
  );

  assert.equal(summary.byVendor[0]?.vendorId, 'v-1');
  assert.equal(summary.byVendor[0]?.total, 3);
  assert.equal(summary.byVendor[0]?.thisMonth, 2);
  assert.equal(summary.byVendor[0]?.lastAddedAt, '2026-11-06T09:00:00.000Z');
  assert.equal(summary.byVendor[1]?.vendorId, 'v-2');
  assert.equal(summary.byVendor[1]?.thisMonth, 1);
});

test('recent list is newest first and respects the limit', () => {
  const summary = summarizeProductIntake(
    [
      product('p-old', '2026-10-01T09:00:00.000Z'),
      product('p-new', '2026-11-19T08:00:00.000Z'),
      product('p-mid', '2026-11-10T08:00:00.000Z'),
    ],
    { now: NOW, recentLimit: 2 }
  );

  assert.deepEqual(
    summary.recent.map((row) => row.productId),
    ['p-new', 'p-mid']
  );
  assert.equal(summary.recent[0]?.vendorNameBn, 'রূপগঞ্জ উইভার্স');
});

test('Bangla formatting keeps digits localised and falls back honestly', () => {
  assert.equal(toBnDigits(2026), '২০২৬');
  assert.equal(formatIntakeDate('2026-11-12T09:00:00.000Z', true), '১২ নভেম্বর ২০২৬');
  assert.equal(formatIntakeDate('2026-11-12T09:00:00.000Z', false), '12 November 2026');
  assert.equal(formatIntakeDate(null, true), 'তারিখ নেই');
  assert.equal(formatIntakeMonth('2026-11', true), 'নভেম্বর ২০২৬');
  assert.equal(formatIntakeMonth('2026-11', false), 'November 2026');
  assert.equal(formatIntakeRelative('2026-11-19T01:00:00.000Z', { now: NOW }), 'আজ');
  assert.equal(formatIntakeRelative('2026-11-18T01:00:00.000Z', { now: NOW }), 'গতকাল');
  assert.equal(formatIntakeRelative('2026-11-15T01:00:00.000Z', { now: NOW }), '৪ দিন আগে');
  assert.equal(
    formatIntakeRelative('2026-08-15T01:00:00.000Z', { now: NOW }),
    '১৫ আগস্ট ২০২৬'
  );
});

test('empty catalog produces a calm, zeroed summary', () => {
  const summary = summarizeProductIntake([], { now: NOW, recentLimit: 5 });
  assert.equal(summary.total, 0);
  assert.equal(summary.thisMonth, 0);
  assert.equal(summary.peakDay, null);
  assert.equal(summary.days.length, 30);
  assert.equal(summary.months.length, 6);
  assert.deepEqual(summary.byVendor, []);
  assert.deepEqual(summary.recent, []);
  assert.equal(monthOverMonthDelta(summary), 0);
});

test('newly-added badge window is inclusive and ignores undated rows', () => {
  assert.equal(isNewlyAdded('2026-11-19T00:00:00.000Z', { now: NOW }), true);
  assert.equal(isNewlyAdded('2026-11-12T09:00:00.000Z', { now: NOW }), true);
  assert.equal(isNewlyAdded('2026-11-11T09:00:00.000Z', { now: NOW }), false);
  assert.equal(isNewlyAdded(null, { now: NOW }), false);
  assert.equal(intakeAgeDays('2026-11-18T09:00:00.000Z', { now: NOW }), 1);
  assert.equal(intakeAgeDays(null, { now: NOW }), null);
});
