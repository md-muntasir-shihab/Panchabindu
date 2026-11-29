/**
 * Catalog intake ledger — "নতুন কতগুলো পণ্য যোগ হলো" (how many products were added).
 *
 * Pure, dependency-free helpers shared by the vendor panel (`/vendor` dashboard +
 * products tab) and the admin command dashboard. Everything is derived from the
 * product's own `createdAt` timestamp, which the repository stamps on the first
 * save and never overwrites afterwards.
 *
 * Rules that matter:
 *  - Buckets are UTC based, matching the ISO timestamps written by the server, so
 *    the same product never lands in two different days on two different screens.
 *  - Empty days/months are still emitted (count 0) so the mini bar chart has a
 *    stable width and a quiet week reads as quiet instead of missing.
 *  - A product without `createdAt` is *not* guessed into a bucket. It is counted
 *    in `undated` and surfaced as "তারিখ নেই" so legacy rows stay honest.
 */

export type ProductIntakeStatus = 'draft' | 'active' | 'archived' | string;

export interface ProductIntakeSource {
  productId: string;
  /** ISO timestamp of the first save, `null`/absent for legacy rows. */
  createdAt?: string | null;
  status?: ProductIntakeStatus;
  vendorId?: string;
  vendorNameBn?: string;
  /** Admin-side records carry the same name under this key. */
  vendorBusinessName?: string;
  nameBn?: string;
}

export interface IntakeBucket {
  /** `YYYY-MM-DD` for days, `YYYY-MM` for months. */
  key: string;
  count: number;
}

export interface IntakeVendorRow {
  vendorId: string;
  vendorNameBn: string;
  total: number;
  thisMonth: number;
  lastAddedAt: string | null;
}

export interface IntakeProductRow {
  productId: string;
  nameBn: string;
  createdAt: string;
  vendorNameBn: string | null;
  status: ProductIntakeStatus | null;
}

export interface ProductIntakeSummary {
  /** Every product in scope, dated or not. */
  total: number;
  dated: number;
  undated: number;
  today: number;
  last7Days: number;
  thisMonth: number;
  lastMonth: number;
  /** Busiest day inside the day window, `null` when nothing was added. */
  peakDay: IntakeBucket | null;
  /** Oldest → newest, `dayWindow` entries including zero-count days. */
  days: IntakeBucket[];
  /** Newest → oldest, `monthWindow` entries including zero-count months. */
  months: IntakeBucket[];
  /** Newest → oldest. */
  byVendor: IntakeVendorRow[];
  /** Newest → oldest, capped by `recentLimit`. */
  recent: IntakeProductRow[];
}

export interface ProductIntakeOptions {
  /** Reference clock, injectable for tests. Defaults to now. */
  now?: Date | string;
  /** Number of trailing days in `days` (default 30). */
  dayWindow?: number;
  /** Number of trailing months in `months` (default 6). */
  monthWindow?: number;
  /** How many rows `recent` keeps (default 5). */
  recentLimit?: number;
}

const MS_PER_DAY = 86_400_000;

const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (digit) => BN_DIGITS[Number(digit)] ?? digit);
}

/** `YYYY-MM-DD` in UTC, or `null` when the value is missing/unparseable. */
export function intakeDayKey(value?: string | null): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  if (Number.isNaN(time)) return null;
  return new Date(time).toISOString().slice(0, 10);
}

/** `YYYY-MM` in UTC, or `null` when the value is missing/unparseable. */
export function intakeMonthKey(value?: string | null): string | null {
  const day = intakeDayKey(value);
  return day ? day.slice(0, 7) : null;
}

function referenceDate(now?: Date | string): Date {
  const source = now ?? new Date();
  const time = source instanceof Date ? source.getTime() : Date.parse(source);
  return new Date(Number.isNaN(time) ? Date.now() : time);
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** `'নভেম্বর ২০২৬'` / `'November 2026'`. */
export function formatIntakeMonth(monthKey: string, bn = true): string {
  const [year, month] = monthKey.split('-');
  const index = Number(month) - 1;
  const label = bn ? BN_MONTHS[index] : EN_MONTHS[index];
  if (!label || !year) return monthKey;
  return bn ? `${label} ${toBnDigits(year)}` : `${label} ${year}`;
}

/** `'১২ নভেম্বর ২০২৬'` / `'12 November 2026'`, `'তারিখ নেই'` when unknown. */
export function formatIntakeDate(iso: string | null | undefined, bn = true): string {
  const key = intakeDayKey(iso);
  if (!key) return bn ? 'তারিখ নেই' : 'No date';
  const [year, month, day] = key.split('-');
  const monthIndex = Number(month) - 1;
  const monthLabel = bn ? BN_MONTHS[monthIndex] : EN_MONTHS[monthIndex];
  if (!monthLabel) return key;
  return bn
    ? `${toBnDigits(Number(day))} ${monthLabel} ${toBnDigits(year)}`
    : `${Number(day)} ${monthLabel} ${year}`;
}

/** `'আজ'`, `'গতকাল'`, `'৩ দিন আগে'`, else the absolute date. */
export function formatIntakeRelative(
  iso: string | null | undefined,
  options: { bn?: boolean; now?: Date | string } = {}
): string {
  const bn = options.bn ?? true;
  const key = intakeDayKey(iso);
  if (!key) return bn ? 'তারিখ নেই' : 'No date';
  const todayKey = intakeDayKey(referenceDate(options.now).toISOString());
  if (key === todayKey) return bn ? 'আজ' : 'Today';
  const diff = Math.round(
    (Date.parse(`${todayKey}T00:00:00.000Z`) - Date.parse(`${key}T00:00:00.000Z`)) / MS_PER_DAY
  );
  if (diff === 1) return bn ? 'গতকাল' : 'Yesterday';
  if (diff > 1 && diff <= 30) {
    return bn ? `${toBnDigits(diff)} দিন আগে` : `${diff} days ago`;
  }
  return formatIntakeDate(iso, bn);
}

/** Whole days since the product was added (UTC), `null` when undated. */
export function intakeAgeDays(
  iso: string | null | undefined,
  options: { now?: Date | string } = {}
): number | null {
  const key = intakeDayKey(iso);
  if (!key) return null;
  const todayKey = intakeDayKey(referenceDate(options.now).toISOString());
  if (!todayKey) return null;
  return Math.round(
    (Date.parse(`${todayKey}T00:00:00.000Z`) - Date.parse(`${key}T00:00:00.000Z`)) / MS_PER_DAY
  );
}

/** True when the product was added within `withinDays` (default 7) — used for the "নতুন" badge. */
export function isNewlyAdded(
  iso: string | null | undefined,
  options: { now?: Date | string; withinDays?: number } = {}
): boolean {
  const age = intakeAgeDays(iso, { now: options.now });
  if (age === null) return false;
  return age >= 0 && age <= (options.withinDays ?? 7);
}

export function summarizeProductIntake(
  items: readonly ProductIntakeSource[],
  options: ProductIntakeOptions = {}
): ProductIntakeSummary {
  const dayWindow = Math.max(1, Math.floor(options.dayWindow ?? 30));
  const monthWindow = Math.max(1, Math.floor(options.monthWindow ?? 6));
  const recentLimit = Math.max(0, Math.floor(options.recentLimit ?? 5));
  const now = referenceDate(options.now);
  const todayStart = startOfUtcDay(now);
  const todayKey = new Date(todayStart).toISOString().slice(0, 10);
  const monthKey = todayKey.slice(0, 7);

  const dayCounts = new Map<string, number>();
  const monthCounts = new Map<string, number>();
  const vendorMap = new Map<string, IntakeVendorRow>();
  const dated: Array<ProductIntakeSource & { createdAt: string }> = [];
  let undated = 0;

  for (const item of items) {
    const day = intakeDayKey(item.createdAt);
    if (!day || !item.createdAt) {
      undated += 1;
      continue;
    }
    const createdAt = item.createdAt;
    dated.push({ ...item, createdAt });
    dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
    const monthOfItem = day.slice(0, 7);
    monthCounts.set(monthOfItem, (monthCounts.get(monthOfItem) ?? 0) + 1);

    const vendorId = item.vendorId ?? 'unknown';
    const existing = vendorMap.get(vendorId);
    if (existing) {
      existing.total += 1;
      if (monthOfItem === monthKey) existing.thisMonth += 1;
      if (!existing.lastAddedAt || Date.parse(createdAt) > Date.parse(existing.lastAddedAt)) {
        existing.lastAddedAt = createdAt;
      }
    } else {
      vendorMap.set(vendorId, {
        vendorId,
        vendorNameBn:
          item.vendorNameBn ?? item.vendorBusinessName ?? (item.vendorId ? item.vendorId : '—'),
        total: 1,
        thisMonth: monthOfItem === monthKey ? 1 : 0,
        lastAddedAt: createdAt,
      });
    }
  }

  const days: IntakeBucket[] = [];
  for (let offset = dayWindow - 1; offset >= 0; offset -= 1) {
    const key = new Date(todayStart - offset * MS_PER_DAY).toISOString().slice(0, 10);
    days.push({ key, count: dayCounts.get(key) ?? 0 });
  }

  const months: IntakeBucket[] = [];
  for (let offset = 0; offset < monthWindow; offset += 1) {
    const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
    const key = cursor.toISOString().slice(0, 7);
    months.push({ key, count: monthCounts.get(key) ?? 0 });
  }

  const previousMonthKey = months[1]?.key ?? null;
  let last7Days = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = new Date(todayStart - offset * MS_PER_DAY).toISOString().slice(0, 10);
    last7Days += dayCounts.get(key) ?? 0;
  }

  const peakDay = days.reduce<IntakeBucket | null>((best, bucket) => {
    if (bucket.count === 0) return best;
    if (!best || bucket.count > best.count) return bucket;
    return best;
  }, null);

  const recent: IntakeProductRow[] = dated
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, recentLimit)
    .map((item) => ({
      productId: item.productId,
      nameBn: item.nameBn ?? item.productId,
      createdAt: item.createdAt,
      vendorNameBn: item.vendorNameBn ?? null,
      status: item.status ?? null,
    }));

  const byVendor = Array.from(vendorMap.values()).sort((a, b) => {
    if (b.thisMonth !== a.thisMonth) return b.thisMonth - a.thisMonth;
    if (b.total !== a.total) return b.total - a.total;
    return a.vendorNameBn.localeCompare(b.vendorNameBn);
  });

  return {
    total: items.length,
    dated: dated.length,
    undated,
    today: dayCounts.get(todayKey) ?? 0,
    last7Days,
    thisMonth: monthCounts.get(monthKey) ?? 0,
    lastMonth: previousMonthKey ? monthCounts.get(previousMonthKey) ?? 0 : 0,
    peakDay,
    days,
    months,
    byVendor,
    recent,
  };
}

/** Percentage change vs. last month, rounded — `null` when there is no baseline. */
export function monthOverMonthDelta(summary: ProductIntakeSummary): number | null {
  if (summary.lastMonth === 0) {
    return summary.thisMonth === 0 ? 0 : null;
  }
  return Math.round(((summary.thisMonth - summary.lastMonth) / summary.lastMonth) * 100);
}
