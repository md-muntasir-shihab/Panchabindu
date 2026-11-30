/**
 * Pure maintenance helpers for the analytics document (rollup + purge).
 * Kept side-effect free so the daily cron route stays thin and the math is testable.
 *
 * Asia/Dhaka is UTC+6 with no DST, so a fixed offset is sufficient for day keys.
 */
import {
  ANALYTICS_RAW_RETENTION_DAYS,
  type AnalyticsEventRecord,
} from './analytics-repository';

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

/** Longest rollup history kept: two years of daily rows is a few tens of KB. */
export const ANALYTICS_DAILY_MAX_DAYS = 730;

export function dayKeyDhaka(ts: number): string {
  return new Date(ts + 6 * 3_600_000).toISOString().slice(0, 10);
}

/** Aggregates raw events into one row per Dhaka day (no per-user data). */
export function rollupDaily(events: AnalyticsEventRecord[]): AnalyticsDailyRow[] {
  const rows = new Map<string, AnalyticsDailyRow>();
  const sessionDays = new Map<string, Set<string>>();

  for (const event of events) {
    if (!Number.isFinite(event.ts)) continue;
    const day = dayKeyDhaka(event.ts);
    const row =
      rows.get(day) ??
      { day, views: 0, sessions: 0, addToCarts: 0, productViews: 0, dwellMs: 0, errors: 0 };
    if (event.type === 'page_view') row.views += 1;
    if (event.type === 'add_to_cart') row.addToCarts += 1;
    if (event.type === 'product_view') row.productViews += 1;
    if (event.type === 'product_dwell' && Number.isFinite(event.dwell_ms)) {
      row.dwellMs += Math.max(0, Math.round(event.dwell_ms as number));
    }
    if (event.type === 'js_error' || event.type === 'api_failure') row.errors += 1;
    if (event.sid) {
      const key = `${day}:${event.sid}`;
      const bucket = sessionDays.get(day) ?? new Set<string>();
      bucket.add(key);
      sessionDays.set(day, bucket);
    }
    rows.set(day, row);
  }

  for (const [day, row] of rows) row.sessions = sessionDays.get(day)?.size ?? 0;
  return [...rows.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** Drops raw events older than the retention window (default 35 days). */
export function purgeExpiredEvents(
  events: AnalyticsEventRecord[],
  now: number,
  retentionDays: number = ANALYTICS_RAW_RETENTION_DAYS,
): AnalyticsEventRecord[] {
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  return events.filter((event) => Number.isFinite(event.ts) && event.ts >= cutoff);
}

/** Merges new rollup rows over existing ones and trims to the retention horizon. */
export function mergeDailyRows(
  existing: AnalyticsDailyRow[],
  incoming: AnalyticsDailyRow[],
  maxDays: number = ANALYTICS_DAILY_MAX_DAYS,
): AnalyticsDailyRow[] {
  const byDay = new Map<string, AnalyticsDailyRow>();
  for (const row of existing) if (row?.day) byDay.set(row.day, row);
  for (const row of incoming) {
    const previous = byDay.get(row.day);
    byDay.set(
      row.day,
      previous
        ? {
            day: row.day,
            views: Math.max(previous.views, row.views),
            sessions: Math.max(previous.sessions, row.sessions),
            addToCarts: Math.max(previous.addToCarts, row.addToCarts),
            productViews: Math.max(previous.productViews, row.productViews),
            dwellMs: Math.max(previous.dwellMs, row.dwellMs),
            errors: Math.max(previous.errors, row.errors),
          }
        : row,
    );
  }
  return [...byDay.values()]
    .sort((a, b) => (a.day < b.day ? -1 : 1))
    .slice(-maxDays);
}
