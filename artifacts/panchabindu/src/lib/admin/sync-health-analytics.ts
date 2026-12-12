export type HealthStatus = 'healthy' | 'unverified' | 'warning' | 'degraded' | 'not_configured';
export type HealthCategory = 'infrastructure' | 'integrations' | 'automation';
export type HealthCategoryFilter = 'all' | HealthCategory;
export type HealthStatusFilter = 'all' | 'healthy' | 'attention';

export interface SyncHealthCheckItem {
  key: string;
  labelBn: string;
  labelEn: string;
  category: HealthCategory;
  status: HealthStatus;
  detailBn: string;
  detailEn: string;
  latencyMs?: number | null;
  actionHintBn?: string;
  actionHintEn?: string;
}

export interface HealthSummaryCounts {
  healthy: number;
  unverified?: number;
  warning: number;
  degraded: number;
  notConfigured: number;
}

export function computeHealthReadinessPercent(
  summary: HealthSummaryCounts | null | undefined,
): {
  readinessPercent: number;
  totalChecks: number;
  attentionCount: number;
  overallState: 'operational' | 'warning' | 'degraded' | 'unknown';
} {
  if (!summary) {
    return {
      readinessPercent: 0,
      totalChecks: 0,
      attentionCount: 0,
      overallState: 'unknown',
    };
  }
  const totalChecks =
    summary.healthy + (summary.unverified ?? 0) + summary.warning + summary.degraded + summary.notConfigured;
  if (totalChecks <= 0) {
    return {
      readinessPercent: 0,
      totalChecks: 0,
      attentionCount: 0,
      overallState: 'unknown',
    };
  }
  const readinessPercent = Math.round((summary.healthy / totalChecks) * 100);
  const attentionCount = totalChecks - summary.healthy;
  const overallState: 'operational' | 'warning' | 'degraded' =
    summary.degraded > 0
      ? 'degraded'
      : attentionCount > 0
        ? 'warning'
        : 'operational';

  return { readinessPercent, totalChecks, attentionCount, overallState };
}

export function computeStorageBudget(
  storage:
    | {
        eventsStored: number;
        maxEvents: number;
        estimatedBytes: number;
        warningAt: number;
      }
    | null
    | undefined,
): {
  usagePercent: number;
  remainingEvents: number;
  estimatedKb: number;
  isNearCap: boolean;
} {
  if (!storage) {
    return {
      usagePercent: 0,
      remainingEvents: 0,
      estimatedKb: 0,
      isNearCap: false,
    };
  }
  const safeMax = Math.max(1, storage.maxEvents);
  const usagePercent = Math.min(100, Math.round((storage.eventsStored / safeMax) * 100));
  const remainingEvents = Math.max(0, storage.maxEvents - storage.eventsStored);
  const estimatedKb = Math.round(storage.estimatedBytes / 1024);
  const isNearCap = storage.eventsStored >= storage.warningAt;

  return { usagePercent, remainingEvents, estimatedKb, isNearCap };
}

export function filterHealthChecks<T extends SyncHealthCheckItem>(
  checks: readonly T[],
  options: {
    category: HealthCategoryFilter;
    status: HealthStatusFilter;
    query: string;
  },
): T[] {
  const q = options.query.trim().toLowerCase();
  return checks.filter((item) => {
    if (options.category !== 'all' && item.category !== options.category) {
      return false;
    }
    if (options.status === 'healthy' && item.status !== 'healthy') {
      return false;
    }
    if (options.status === 'attention' && item.status === 'healthy') {
      return false;
    }
    if (q) {
      const hay = `${item.key} ${item.labelBn} ${item.labelEn} ${item.detailBn} ${item.detailEn}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface AnalyticsConversionSummary {
  viewToCartPercent: number;
  cartToOrderPercent: number;
  visitorToOrderPercent: number;
  returningSharePercent: number;
  funnelWithRates: Array<{
    step: string;
    count: number;
    shareOfMaxPercent: number;
    stepConversionPercent: number | null;
  }>;
}

export function buildAnalyticsConversionMetrics(params: {
  views: number;
  uniqueVisitors: number;
  newVisitors: number;
  returningVisitors: number;
  addToCarts: number;
  serverOrdersCount: number;
  funnel: Array<{ step: string; count: number }>;
}): AnalyticsConversionSummary {
  const safeViews = Math.max(0, params.views);
  const safeAtc = Math.max(0, params.addToCarts);
  const safeVisitors = Math.max(0, params.newVisitors + params.returningVisitors);

  const viewToCartPercent =
    safeViews > 0 ? Number(Math.min(100, (safeAtc / safeViews) * 100).toFixed(1)) : 0;
  const cartToOrderPercent =
    safeAtc > 0
      ? Number(Math.min(100, (params.serverOrdersCount / safeAtc) * 100).toFixed(1))
      : 0;
  const visitorToOrderPercent =
    params.uniqueVisitors > 0
      ? Number(
          Math.min(100, (params.serverOrdersCount / params.uniqueVisitors) * 100).toFixed(1),
        )
      : 0;
  const returningSharePercent =
    safeVisitors > 0
      ? Number(((params.returningVisitors / safeVisitors) * 100).toFixed(1))
      : 0;

  const maxCount = Math.max(1, ...params.funnel.map((f) => f.count));
  const funnelWithRates = params.funnel.map((f, idx) => {
    const prev = idx > 0 ? params.funnel[idx - 1].count : 0;
    const stepConversionPercent =
      idx > 0 && prev > 0
        ? Number(Math.min(100, (f.count / prev) * 100).toFixed(1))
        : null;

    return {
      step: f.step,
      count: f.count,
      shareOfMaxPercent: Math.round((f.count / maxCount) * 100),
      stepConversionPercent,
    };
  });

  return {
    viewToCartPercent,
    cartToOrderPercent,
    visitorToOrderPercent,
    returningSharePercent,
    funnelWithRates,
  };
}

export interface HourlyActivityPoint {
  hour: number;
  label: string;
  views: number;
  intensity: number;
}

export function buildHourlyActivityMetrics(
  hourly: ReadonlyArray<{ hour: number; views: number }>,
): {
  points: HourlyActivityPoint[];
  peakHour: number;
  peakViews: number;
  totalHourlyViews: number;
} {
  const byHour = new Map<number, number>();
  for (const h of hourly) {
    byHour.set(h.hour, Math.max(0, h.views));
  }

  let peakHour = 0;
  let peakViews = 0;
  let totalHourlyViews = 0;

  for (let hour = 0; hour < 24; hour += 1) {
    const views = byHour.get(hour) ?? 0;
    totalHourlyViews += views;
    if (views > peakViews) {
      peakViews = views;
      peakHour = hour;
    }
  }

  const denom = Math.max(1, peakViews);
  const points: HourlyActivityPoint[] = Array.from({ length: 24 }, (_, hour) => {
    const views = byHour.get(hour) ?? 0;
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}h`,
      views,
      intensity: views === 0 ? 0.08 : Number((0.25 + (views / denom) * 0.75).toFixed(2)),
    };
  });

  return { points, peakHour, peakViews, totalHourlyViews };
}
