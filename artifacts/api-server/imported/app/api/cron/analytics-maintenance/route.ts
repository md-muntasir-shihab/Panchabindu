/**
 * Daily analytics maintenance — GET /api/cron/analytics-maintenance
 *
 * Scheduled once per day (Vercel Hobby allows a single daily cron), it:
 *   1. rolls raw events into per-day rows (`analyticsDaily`), which outlive the raw data,
 *   2. purges raw events older than the retention window,
 *   3. touches the database, which also keeps a Supabase Free project from pausing.
 *
 * Auth: `Authorization: Bearer $CRON_SECRET`. Fails closed in production when the secret
 * is missing, so an unconfigured deployment cannot be triggered by strangers.
 */
import crypto from 'node:crypto';
import { backendRoute } from '@/src/lib/db/backend-route';
import { ApiRequest, ApiResponse } from '@/src/lib/http';
import { readPhase6Store, writePhase6Store } from '@/src/lib/admin/phase6-service';
import {
  ANALYTICS_RAW_RETENTION_DAYS,
  type AnalyticsEventRecord,
} from '@/src/lib/analytics/analytics-repository';
import {
  mergeDailyRows,
  purgeExpiredEvents,
  rollupDaily,
  type AnalyticsDailyRow,
} from '@/src/lib/analytics/analytics-maintenance';

interface MaintenanceResult {
  success: boolean;
  code?: string;
  rawBefore: number;
  rawAfter: number;
  purged: number;
  dailyRows: number;
  retentionDays: number;
  errorBn?: string;
  errorEn?: string;
}

export const GET = backendRoute(async (request: ApiRequest) => {
  const secret = process.env.CRON_SECRET?.trim();
  const provided = request.headers.get('authorization')?.trim() ?? '';
  const expected = secret ? `Bearer ${secret}` : '';
  const authorized =
    Boolean(secret) &&
    Buffer.byteLength(provided, 'utf8') === Buffer.byteLength(expected, 'utf8') &&
    crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(expected, 'utf8'));
  if (!authorized) {
    return ApiResponse.json(
      {
        success: false,
        code: 'UNAUTHORIZED',
        errorBn: 'অনুমোদিত নয়।',
        errorEn: 'Unauthorized.',
      },
      { status: 401 },
    );
  }

  const store = readPhase6Store();
  const events: AnalyticsEventRecord[] = store.analyticsEvents ?? [];
  const now = Date.now();
  const retained = purgeExpiredEvents(events, now);
  const daily: AnalyticsDailyRow[] = mergeDailyRows(store.analyticsDaily ?? [], rollupDaily(retained));

  writePhase6Store({ ...store, analyticsEvents: retained, analyticsDaily: daily });

  return ApiResponse.json(
    {
      success: true,
      rawBefore: events.length,
      rawAfter: retained.length,
      purged: events.length - retained.length,
      dailyRows: daily.length,
      retentionDays: ANALYTICS_RAW_RETENTION_DAYS,
    } satisfies MaintenanceResult,
    { status: 200 },
  );
});
