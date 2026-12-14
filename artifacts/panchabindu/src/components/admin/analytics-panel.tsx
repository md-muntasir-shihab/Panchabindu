'use client';

/**
 * Admin Analytics view — first-party consent-gated visitor, funnel & product interest metrics.
 * Uses `.admin-theme` semantic tokens, Recharts visualizations, Motion reveals, and server order counts.
 */
import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Clock,
  ShieldCheck,
  Download,
  Eye,
  Filter,
  Globe,
  Monitor,
  RefreshCw,
  ShoppingCart,
  Smartphone,
  Tablet,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { adminFetch as fetch } from '@/lib/admin/admin-fetch';
import { downloadCsv } from '@/lib/analytics/csv';
import {
  buildAnalyticsConversionMetrics,
  buildHourlyActivityMetrics,
} from '@/lib/admin/sync-health-analytics';
import { VisitorVisibilityPanel } from './visitor-visibility-panel';
import { formatLocaleDateTime, formatLocaleNumber } from '@/lib/i18n/dictionaries';
import { Badge, Button, Card } from '../ui/primitives';

type Locale = 'bn' | 'en';

export interface AnalyticsOverviewDTO {
  success: boolean;
  generatedAt: string;
  rangeDays: number;
  views: number;
  uniqueVisitors: number;
  sessions: number;
  newVisitors: number;
  returningVisitors: number;
  liveNow: number;
  addToCarts: number;
  jsErrors: number;
  eventsStored: number;
  retentionDays: number;
  storage?: {
    eventsStored: number;
    maxEvents: number;
    estimatedBytes: number;
    warningAt: number;
  };
  series: Array<{ day: string; views: number; sessions: number; addToCarts: number }>;
  topProducts: Array<{ productId: string; views: number; dwellMs: number; dwellCount: number }>;
  topSources: Array<{ source: string; sessions: number }>;
  devices: Array<{ device: string; sessions: number }>;
  hourly: Array<{ hour: number; views: number }>;
  funnel: Array<{ step: string; count: number }>;
  /** Optional: newer servers add these; older payloads simply omit them. */
  browsers?: Array<{ browser: string; sessions: number }>;
  operatingSystems?: Array<{ os: string; sessions: number }>;
  locales?: Array<{ locale: string; sessions: number }>;
  geo?: {
    country: Array<{ key: string; sessions: number }>;
    division: Array<{ key: string; nameBn?: string; nameEn?: string; sessions: number }>;
    coverage: Array<{ source: string; sessions: number }>;
  };
  pixels?: {
    meta: { configured: boolean; maskedId: string | null };
    ga4: { configured: boolean; maskedId: string | null };
    noteBn: string;
    noteEn: string;
  };
}

export interface AnalyticsProductLookup {
  productId?: string;
  nameBn?: string;
  nameEn?: string;
  variants?: Array<{ publicSku?: string }>;
}

export interface AnalyticsOrderLookup {
  status?: string;
  createdAt?: string;
}

export interface AnalyticsPanelProps {
  locale: Locale;
  isSuperAdmin: boolean;
  embedded?: boolean;
  products?: AnalyticsProductLookup[];
  orders?: AnalyticsOrderLookup[];
  rangeDays?: number;
  onRangeDaysChange?: (days: number) => void;
  externalData?: AnalyticsOverviewDTO | null;
  externalState?: 'loading' | 'ready' | 'error';
  onExternalReload?: () => Promise<void> | void;
}

const RANGE_OPTIONS = [
  { days: 1, bn: 'আজ', en: 'Today' },
  { days: 7, bn: '৭ দিন', en: '7 days' },
  { days: 30, bn: '৩০ দিন', en: '30 days' },
] as const;

const FUNNEL_LABELS: Record<string, { bn: string; en: string }> = {
  product_view: { bn: 'পণ্য দেখা (Product View)', en: 'Product View' },
  add_to_cart: { bn: 'কার্টে যোগ (Add to Cart)', en: 'Add to Cart' },
  checkout: { bn: 'চেকআউট শুরু (Checkout)', en: 'Checkout Started' },
  server_orders: { bn: 'বৈধ অর্ডার (সার্ভার সত্য)', en: 'Confirmed / Valid Orders (Server)' },
};

const T = {
  title: { bn: 'ভিজিটর ও পণ্য অ্যানালিটিক্স', en: 'Visitor & Product Analytics' },
  subtitle: {
    bn: 'প্রথম-পক্ষের কনসেন্ট-গেটেড ট্রাফিক, প্রোডাক্ট আগ্রহ ও ফানেল (অর্ডার সংখ্যা সার্ভার থেকে)',
    en: 'First-party consent-gated traffic, product interest & funnel (order counts from server truth)',
  },
  liveNow: { bn: 'সক্রিয় সেশন (৫ মিনিট)', en: 'Active sessions (5 min)' },
  views: { bn: 'পেজ ভিউ', en: 'Page views' },
  visitors: { bn: 'অনন্য ভিজিটর', en: 'Unique visitors' },
  sessions: { bn: 'সেশন', en: 'Sessions' },
  newVisitors: { bn: 'নতুন', en: 'New' },
  returning: { bn: 'পুরনো', en: 'Returning' },
  atc: { bn: 'কার্টে যোগ', en: 'Add to cart' },
  errors: { bn: 'জেএস/এপিআই ত্রুটি', en: 'JS / API errors' },
  eventsStored: { bn: 'সংরক্ষিত ইভেন্ট', en: 'Events stored' },
  retention: { bn: 'দিন রিটেনশন', en: 'd retention' },
  products: { bn: 'সর্বাধিক দেখা পণ্য', en: 'Top viewed products' },
  sources: { bn: 'ট্রাফিক সোর্স', en: 'Traffic sources' },
  devices: { bn: 'ডিভাইস বিভাজন', en: 'Device breakdown' },
  funnel: { bn: 'কনভার্সন ফানেল', en: 'Conversion funnel' },
  hoursHeatmap: { bn: '২৪-ঘণ্টা অ্যাক্টিভিটি (ঢাকা সময়)', en: '24h activity (Dhaka UTC+6)' },
  storage: { bn: 'ইভেন্ট স্টোরেজ হেলথ', en: 'Event storage health' },
  storageOk: { bn: 'স্বাভাবিক', en: 'Within budget' },
  storageWarn: { bn: 'সতর্কতা: ৭০%+', en: 'Warning: 70%+' },
  csv: { bn: 'CSV ডাউনলোড', en: 'Download CSV' },
  empty: {
    bn: 'এই সময়ে কোনো ভিজিটর ইভেন্ট নেই (সম্মতি ছাড়া ট্র্যাকিং হয় না)।',
    en: 'No visitor events recorded in this range (tracking runs only after consent).',
  },
  failed: { bn: 'অ্যানালিটিক্স লোড করা যায়নি', en: 'Failed to load analytics' },
  retry: { bn: 'পুনরায় চেষ্টা', en: 'Retry' },
} as const;

function t(key: keyof typeof T, locale: Locale): string {
  return T[key][locale];
}

function AnimatedCount({
  value,
  locale,
  className = '',
}: {
  value: number;
  locale: Locale;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = React.useState(value);
  const prevRef = React.useRef(value);

  React.useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }
    const startVal = prevRef.current;
    const endVal = value;
    if (startVal === endVal) {
      setDisplay(endVal);
      return;
    }
    let rafId = 0;
    const duration = 500;
    const startTime = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + (endVal - startVal) * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      prevRef.current = endVal;
    };
  }, [value, prefersReduced]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {formatLocaleNumber(display, locale)}
    </span>
  );
}

export function AnalyticsPanel({
  locale,
  isSuperAdmin,
  embedded = false,
  products = [],
  orders = [],
  rangeDays: controlledRange,
  onRangeDaysChange,
  externalData,
  externalState,
  onExternalReload,
}: AnalyticsPanelProps) {
  const prefersReduced = useReducedMotion();
  const bn = locale === 'bn';
  const [internalRange, setInternalRange] = React.useState(7);
  const rangeDays = controlledRange ?? internalRange;
  const setRangeDays = onRangeDaysChange ?? setInternalRange;

  const [internalData, setInternalData] = React.useState<AnalyticsOverviewDTO | null>(null);
  const [internalState, setInternalState] = React.useState<'loading' | 'ready' | 'error'>(
    'loading',
  );

  const usesExternal = externalData !== undefined || externalState !== undefined;
  const data = usesExternal ? (externalData ?? null) : internalData;
  const state = usesExternal ? (externalState ?? 'loading') : internalState;

  const loadInternal = React.useCallback(async () => {
    setInternalState('loading');
    try {
      const res = await fetch(`/api/admin/analytics?days=${rangeDays}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error('LOAD_FAILED');
      const body = (await res.json()) as AnalyticsOverviewDTO;
      setInternalData(body);
      setInternalState('ready');
    } catch {
      setInternalState('error');
    }
  }, [rangeDays]);

  React.useEffect(() => {
    if (!usesExternal && isSuperAdmin) {
      void loadInternal();
    }
  }, [usesExternal, isSuperAdmin, loadInternal]);

  const reload = React.useCallback(() => {
    // One refresh button for the whole screen: the visibility board inside this panel
    // reloads itself from the range change, so route both through the same handler.
    if (usesExternal && onExternalReload) return onExternalReload();
    return loadInternal();
  }, [usesExternal, onExternalReload, loadInternal]);

  const productMap = React.useMemo(() => {
    const map = new Map<string, { name: string; sku: string }>();
    for (const p of products) {
      if (!p.productId) continue;
      map.set(p.productId, {
        name: (bn ? p.nameBn : p.nameEn) || p.nameBn || p.nameEn || p.productId,
        sku: p.variants?.[0]?.publicSku ?? '',
      });
    }
    return map;
  }, [products, bn]);

  const serverOrdersInRange = React.useMemo(() => {
    const cutoff = Date.now() - rangeDays * 24 * 3_600_000;
    return orders.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'returned') return false;
      if (!o.createdAt) return false;
      const ms = Date.parse(o.createdAt);
      return Number.isFinite(ms) && ms >= cutoff;
    }).length;
  }, [orders, rangeDays]);

  const enrichedFunnel = React.useMemo(() => {
    const base = data?.funnel ?? [];
    if (orders.length === 0) return base;
    return [...base, { step: 'server_orders', count: serverOrdersInRange }];
  }, [data?.funnel, orders.length, serverOrdersInRange]);

  const conversionSummary = React.useMemo(
    () =>
      buildAnalyticsConversionMetrics({
        views: data?.views ?? 0,
        uniqueVisitors: data?.uniqueVisitors ?? 0,
        newVisitors: data?.newVisitors ?? 0,
        returningVisitors: data?.returningVisitors ?? 0,
        addToCarts: data?.addToCarts ?? 0,
        serverOrdersCount: serverOrdersInRange,
        funnel: enrichedFunnel,
      }),
    [data, serverOrdersInRange, enrichedFunnel],
  );

  const hourlyMetrics = React.useMemo(
    () => buildHourlyActivityMetrics(data?.hourly ?? []),
    [data?.hourly],
  );

  const trendSeries = React.useMemo(
    () =>
      (data?.series ?? []).map((s) => ({
        ...s,
        dayShort: s.day.slice(5),
      })),
    [data?.series],
  );

  const totalSourceSessions = React.useMemo(
    () => Math.max(1, (data?.topSources ?? []).reduce((sum, s) => sum + s.sessions, 0)),
    [data?.topSources],
  );

  const totalDeviceSessions = React.useMemo(
    () => Math.max(1, (data?.devices ?? []).reduce((sum, d) => sum + d.sessions, 0)),
    [data?.devices],
  );

  const maxProductViews = React.useMemo(
    () => Math.max(1, ...(data?.topProducts ?? []).map((p) => p.views)),
    [data?.topProducts],
  );

  if (!isSuperAdmin) {
    return (
      <Card surface="bg" padding="md">
        <p className="text-sm text-muted">{t('failed', locale)}</p>
      </Card>
    );
  }

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-5'}>
      {!embedded && (
        <header className="relative isolate overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-xs)] sm:p-7">
          <div className="pointer-events-none absolute -right-14 -top-20 -z-10 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" aria-hidden="true" />
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-ink text-bg shadow-sm">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1.5">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
                  {bn ? 'সিস্টেম ও নিরাপত্তা · ভিজিটর ইনসাইটস' : 'System & Security · Visitor Insights'}
                </p>
                <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{t('title', locale)}</h1>
                <p className="max-w-3xl text-sm leading-relaxed text-muted">{t('subtitle', locale)}</p>
              </div>
            </div>
            <div className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-emerald-700/20 bg-emerald-700/5 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {bn ? 'সম্মতিভিত্তিক · ফার্স্ট-পার্টি' : 'Consent-based · First-party'}
            </div>
          </div>
        </header>
      )}

      {/* Controls bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-[var(--shadow-xs)]">
        <div>
          <p className="text-xs font-semibold text-ink">
            {embedded ? t('subtitle', locale) : (bn ? 'রিপোর্টের সময়সীমা' : 'Report period')}
          </p>
          {!embedded && data?.generatedAt && (
            <p className="mt-1 text-[11px] text-muted">
              {bn ? 'সর্বশেষ আপডেট' : 'Last updated'} · {formatLocaleDateTime(data.generatedAt, locale)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label={bn ? 'সময়সীমা নির্বাচন' : 'Select time window'}
            className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-bg p-1"
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = rangeDays === opt.days;
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setRangeDays(opt.days)}
                  aria-pressed={active}
                  className={`relative min-h-[38px] px-3 rounded-[var(--radius-sm)] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-bg font-semibold' : 'text-muted hover:text-ink'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="analytics-range-pill"
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : { type: 'spring', stiffness: 450, damping: 32 }
                      }
                      className="absolute inset-0 rounded-[var(--radius-sm)] bg-ink z-0"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{opt[locale]}</span>
                </button>
              );
            })}
          </div>

          {!embedded && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void reload()}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {bn ? 'রিফ্রেশ' : 'Refresh'}
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              data &&
              downloadCsv(`analytics-${rangeDays}d.csv`, [
                ['day', 'views', 'sessions', 'addToCarts'],
                ...data.series.map((s) => [s.day, s.views, s.sessions, s.addToCarts]),
              ])
            }
            disabled={!data}
            leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t('csv', locale)}
          </Button>
        </div>
      </div>

      {state === 'loading' && (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="h-24 rounded-[var(--radius-md)] border border-border bg-surface animate-pulse"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 h-64 rounded-[var(--radius-md)] border border-border bg-surface animate-pulse" />
            <div className="lg:col-span-5 h-64 rounded-[var(--radius-md)] border border-border bg-surface animate-pulse" />
          </div>
        </div>
      )}

      {state === 'error' && (
        <Card surface="surface" padding="md" className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-danger font-medium">{t('failed', locale)}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void reload()}>
            {t('retry', locale)}
          </Button>
        </Card>
      )}

      {state === 'ready' && data && (
        <>
          {data.views === 0 && data.sessions === 0 ? (
            <Card surface="surface" padding="md">
              <p className="text-xs text-muted">{t('empty', locale)}</p>
            </Card>
          ) : null}

          {/* 6 KPI Telemetry Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Card surface="surface" padding="md" className="space-y-1.5 transition-shadow duration-200 hover:shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('liveNow', locale)}</span>
                <Activity className="w-3.5 h-3.5 text-success" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-success">
                <AnimatedCount value={data.liveNow} locale={locale} />
              </p>
              <p className="text-[11px] font-mono text-muted tabular-nums">
                {formatLocaleNumber(data.sessions, locale)} {t('sessions', locale)}
              </p>
            </Card>

            <Card surface="surface" padding="md" className="space-y-1.5 transition-shadow duration-200 hover:shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('views', locale)}</span>
                <Eye className="w-3.5 h-3.5 text-ink" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-ink">
                <AnimatedCount value={data.views} locale={locale} />
              </p>
              <p className="text-[11px] font-mono text-muted tabular-nums">
                {formatLocaleNumber(data.eventsStored, locale)} {bn ? 'ইভেন্ট' : 'events'}
              </p>
            </Card>

            <Card surface="surface" padding="md" className="space-y-1.5 transition-shadow duration-200 hover:shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('visitors', locale)}</span>
                <Users className="w-3.5 h-3.5 text-info" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-ink">
                <AnimatedCount value={data.uniqueVisitors} locale={locale} />
              </p>
              <p className="text-[11px] font-mono text-muted tabular-nums">
                {bn ? 'অর্ডার কনভার্সন' : 'Order Conv.'}: {conversionSummary.visitorToOrderPercent}%
              </p>
            </Card>

            <Card surface="surface" padding="md" className="space-y-1.5 transition-shadow duration-200 hover:shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>
                  {t('newVisitors', locale)} / {t('returning', locale)}
                </span>
                <UserCheck className="w-3.5 h-3.5 text-ink" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold font-mono tabular-nums text-ink">
                {formatLocaleNumber(data.newVisitors, locale)} /{' '}
                {formatLocaleNumber(data.returningVisitors, locale)}
              </p>
              <div className="h-1.5 w-full rounded-[var(--radius-sm)] bg-bg overflow-hidden flex">
                <div
                  className="h-full bg-info"
                  style={{ width: `${Math.max(0, 100 - conversionSummary.returningSharePercent)}%` }}
                />
                <div
                  className="h-full bg-success"
                  style={{ width: `${conversionSummary.returningSharePercent}%` }}
                />
              </div>
            </Card>

            <Card surface="surface" padding="md" className="space-y-1.5 transition-shadow duration-200 hover:shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('atc', locale)}</span>
                <ShoppingCart className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
              </div>
              <p className="text-xl font-bold text-ink">
                <AnimatedCount value={data.addToCarts} locale={locale} />
              </p>
              <p className="text-[11px] font-mono text-muted tabular-nums">
                {bn ? 'ভিউ→কার্ট' : 'View→Cart'}: {conversionSummary.viewToCartPercent}%
              </p>
            </Card>

            <Card surface="surface" padding="md" className="space-y-1.5 transition-shadow duration-200 hover:shadow-[var(--shadow-sm)]">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>{t('errors', locale)}</span>
                <AlertTriangle
                  className={`w-3.5 h-3.5 ${data.jsErrors > 0 ? 'text-danger' : 'text-success'}`}
                  aria-hidden="true"
                />
              </div>
              <p className={`text-xl font-bold ${data.jsErrors > 0 ? 'text-danger' : 'text-success'}`}>
                <AnimatedCount value={data.jsErrors} locale={locale} />
              </p>
              <p className="text-[11px] text-muted">
                {data.jsErrors === 0
                  ? bn
                    ? 'কোনো ফ্রন্টএন্ড ত্রুটি নেই'
                    : 'Zero UI errors'
                  : bn
                    ? 'ক্লায়েন্ট ত্রুটি পর্যবেক্ষণ করুন'
                    : 'Inspect storefront errors'}
              </p>
            </Card>
          </div>

          {/* Standalone storage health only when NOT embedded inside SyncHealthPanel */}
          {!embedded && data.storage && (
            <Card surface="surface" padding="md" className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-ink">{t('storage', locale)}</p>
                <Badge
                  status={
                    data.storage.eventsStored >= data.storage.warningAt ? 'warning' : 'success'
                  }
                >
                  {data.storage.eventsStored >= data.storage.warningAt
                    ? t('storageWarn', locale)
                    : t('storageOk', locale)}
                </Badge>
              </div>
              <div className="h-2 rounded-[var(--radius-sm)] border border-border bg-bg overflow-hidden">
                <div
                  className={`h-full ${
                    data.storage.eventsStored >= data.storage.warningAt ? 'bg-warning' : 'bg-ink'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((data.storage.eventsStored / Math.max(1, data.storage.maxEvents)) * 100))}%`,
                  }}
                />
              </div>
              <p className="text-xs font-mono text-muted tabular-nums">
                {data.storage.eventsStored} / {data.storage.maxEvents} ·{' '}
                {Math.round(data.storage.estimatedBytes / 1024)} KB
              </p>
            </Card>
          )}

          {/* Browser / OS / locale mix + third-party pixel configuration status */}
          {(data.browsers?.length || data.locales?.length || data.pixels) && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card surface="surface" padding="md" className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                  <h3 className="text-sm font-bold text-ink">
                    {bn ? 'ব্রাউজার, ডিভাইস ও ভাষা' : 'Browser, OS & Language'}
                  </h3>
                  <span className="text-[11px] font-mono text-muted">{t('sessions', locale)}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wide text-muted">
                      {bn ? 'ব্রাউজার' : 'Browser'}
                    </p>
                    {(data.browsers ?? []).slice(0, 6).map((b) => (
                      <div key={b.browser} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink truncate">{b.browser}</span>
                        <span className="font-mono tabular-nums text-muted">
                          {formatLocaleNumber(b.sessions, locale)}
                        </span>
                      </div>
                    ))}
                    {(data.browsers ?? []).length === 0 && (
                      <p className="text-xs text-muted">{t('empty', locale)}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wide text-muted">
                      {bn ? 'অপারেটিং সিস্টেম' : 'Operating system'}
                    </p>
                    {(data.operatingSystems ?? []).slice(0, 6).map((o) => (
                      <div key={o.os} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink truncate">{o.os}</span>
                        <span className="font-mono tabular-nums text-muted">
                          {formatLocaleNumber(o.sessions, locale)}
                        </span>
                      </div>
                    ))}
                    {(data.operatingSystems ?? []).length === 0 && (
                      <p className="text-xs text-muted">{t('empty', locale)}</p>
                    )}
                  </div>
                </div>
                {(data.locales ?? []).length > 0 && (
                  <div className="flex items-center gap-2 pt-1 border-t border-border">
                    <span className="text-[11px] text-muted">{bn ? 'ভাষা' : 'Language'}</span>
                    {(data.locales ?? []).map((l) => (
                      <Badge key={l.locale} status="neutral">
                        {l.locale}: {formatLocaleNumber(l.sessions, locale)}
                      </Badge>
                    ))}
                  </div>
                )}
              </Card>

              <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                  <h3 className="text-sm font-bold text-ink">
                    {bn ? 'পিক্সেল স্ট্যাটাস' : 'Pixel status'}
                  </h3>
                  <Badge
                    status={
                      data.pixels?.meta.configured || data.pixels?.ga4.configured
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {data.pixels?.meta.configured || data.pixels?.ga4.configured
                      ? bn
                        ? 'কনফিগার্ড'
                        : 'Configured'
                      : bn
                        ? 'কনফিগার হয়নি'
                        : 'Not configured'}
                  </Badge>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-ink">Meta Pixel</span>
                    <span className="font-mono text-muted">
                      {data.pixels?.meta.maskedId ?? '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-ink">GA4</span>
                    <span className="font-mono text-muted">{data.pixels?.ga4.maskedId ?? '—'}</span>
                  </div>
                </div>
                {data.pixels && (
                  <p className="text-[11px] leading-relaxed text-muted">
                    {bn ? data.pixels.noteBn : data.pixels.noteEn}
                  </p>
                )}
                {(data.geo?.division ?? []).length > 0 && (
                  <div className="pt-2 border-t border-border">
                    <p className="text-[11px] uppercase tracking-wide text-muted mb-1.5">
                      {bn ? 'বিভাগ' : 'Division'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(data.geo?.division ?? []).slice(0, 6).map((d) => (
                        <Badge key={d.key} status="neutral">
                          {(bn ? d.nameBn : d.nameEn) || d.nameEn || d.key}: {d.sessions}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* Row 1: Recharts Daily Trend + Animated Conversion Funnel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Card surface="surface" padding="md" className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <div className="flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-ink">
                    {bn ? 'দৈনিক ভিজিট ও কার্ট ট্রেন্ড' : 'Daily Traffic & Add-to-Cart Trend'}
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-muted tabular-nums">
                  {t('eventsStored', locale)}: {formatLocaleNumber(data.eventsStored, locale)} ·{' '}
                  {data.retentionDays}
                  {t('retention', locale)}
                </span>
              </div>

              {trendSeries.length === 0 ? (
                <div className="h-[230px] flex items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border text-xs text-muted p-4 text-center">
                  {t('empty', locale)}
                </div>
              ) : (
                <div className="h-[240px] w-full min-w-[220px]">
                  <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={210}>
                    <AreaChart
                      data={trendSeries}
                      margin={{ top: 10, right: 10, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="var(--color-border)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="dayShort"
                        tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--color-border)' }}
                      />
                      <YAxis
                        tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const pt = payload[0].payload as (typeof trendSeries)[number];
                          return (
                            <div className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg text-xs space-y-1">
                              <p className="font-mono font-bold text-ink">{pt.day}</p>
                              <p className="font-mono tabular-nums text-ink">
                                {t('views', locale)}: <strong>{formatLocaleNumber(pt.views, locale)}</strong>
                              </p>
                              <p className="font-mono tabular-nums text-info">
                                {t('sessions', locale)}:{' '}
                                <strong>{formatLocaleNumber(pt.sessions, locale)}</strong>
                              </p>
                              <p className="font-mono tabular-nums text-success">
                                {t('atc', locale)}:{' '}
                                <strong>{formatLocaleNumber(pt.addToCarts, locale)}</strong>
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="views"
                        stroke="var(--color-ink)"
                        strokeWidth={2}
                        fill="var(--color-border)"
                        fillOpacity={0.35}
                        isAnimationActive={!prefersReduced}
                      />
                      <Area
                        type="monotone"
                        dataKey="sessions"
                        stroke="var(--color-info)"
                        strokeWidth={1.75}
                        fill="var(--color-info)"
                        fillOpacity={0.12}
                        isAnimationActive={!prefersReduced}
                      />
                      <Area
                        type="monotone"
                        dataKey="addToCarts"
                        stroke="var(--color-success)"
                        strokeWidth={2}
                        fill="var(--color-success)"
                        fillOpacity={0.15}
                        isAnimationActive={!prefersReduced}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            {/* Conversion Funnel */}
            <Card surface="surface" padding="md" className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                <div className="flex items-center gap-1.5">
                  <Filter className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-ink">{t('funnel', locale)}</h3>
                </div>
                <span className="text-[11px] font-mono text-muted">
                  {bn ? `সর্বশেষ ${rangeDays} দিন` : `Last ${rangeDays}d`}
                </span>
              </div>

              <div className="space-y-3">
                {conversionSummary.funnelWithRates.map((f, idx) => {
                  const lbl = FUNNEL_LABELS[f.step]?.[locale] ?? f.step;
                  const barWidth = Math.max(f.count > 0 ? 4 : 0, f.shareOfMaxPercent);
                  return (
                    <div key={f.step} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink font-medium truncate">{lbl}</span>
                        <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                          {f.stepConversionPercent !== null && (
                            <span className="text-[11px] text-muted">
                              → {f.stepConversionPercent}%
                            </span>
                          )}
                          <strong className="text-ink">
                            {formatLocaleNumber(f.count, locale)}
                          </strong>
                        </div>
                      </div>
                      <div className="h-2.5 rounded-[var(--radius-sm)] border border-border bg-bg overflow-hidden">
                        <motion.div
                          className={`h-full ${
                            f.step === 'server_orders' ? 'bg-success' : 'bg-ink'
                          }`}
                          initial={
                            prefersReduced ? { width: `${barWidth}%` } : { width: '0%' }
                          }
                          animate={{ width: `${barWidth}%` }}
                          transition={{ duration: 0.5, delay: idx * 0.06 }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted tabular-nums">
                <span>
                  {bn ? 'ভিউ → কার্ট' : 'View → Cart'}:{' '}
                  <strong className="text-ink">{conversionSummary.viewToCartPercent}%</strong>
                </span>
                <span>
                  {bn ? 'কার্ট → অর্ডার' : 'Cart → Order'}:{' '}
                  <strong className="text-success">{conversionSummary.cartToOrderPercent}%</strong>
                </span>
              </div>
            </Card>
          </div>

          {/* Row 2: Top Products, Traffic Sources, Devices, 24h Dhaka Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Top Viewed Products */}
            <Card surface="surface" padding="md" className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <h3 className="text-sm font-bold text-ink">{t('products', locale)}</h3>
                <span className="font-mono text-[11px] text-muted tabular-nums">
                  {formatLocaleNumber(data.topProducts.length, locale)}
                </span>
              </div>

              {data.topProducts.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">{t('empty', locale)}</p>
              ) : (
                <div className="space-y-2.5">
                  {data.topProducts.slice(0, 7).map((p) => {
                    const meta = productMap.get(p.productId);
                    const avgDwellSec =
                      p.dwellCount > 0 ? Math.round(p.dwellMs / p.dwellCount / 1000) : 0;
                    const barPct = Math.max(4, Math.round((p.views / maxProductViews) * 100));
                    return (
                      <div
                        key={p.productId}
                        className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="block truncate font-semibold text-ink">
                              {meta?.name ?? p.productId}
                            </span>
                            {meta?.sku && (
                              <span className="font-mono text-[10px] text-muted">{meta.sku}</span>
                            )}
                          </div>
                          <span className="shrink-0 font-mono tabular-nums text-muted">
                            <strong className="text-ink">
                              {formatLocaleNumber(p.views, locale)}
                            </strong>{' '}
                            {bn ? 'ভিউ' : 'views'} · {avgDwellSec}s {bn ? 'গড়' : 'avg'}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-[var(--radius-sm)] bg-surface overflow-hidden">
                          <div className="h-full bg-ink" style={{ width: `${barPct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* 24h Dhaka Activity Bar Chart */}
            <Card surface="surface" padding="md" className="lg:col-span-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-ink">{t('hoursHeatmap', locale)}</h3>
                </div>
                <span className="text-[11px] font-mono text-muted tabular-nums">
                  {bn ? 'পিক সময়:' : 'Peak:'} {String(hourlyMetrics.peakHour).padStart(2, '0')}:00 (
                  {formatLocaleNumber(hourlyMetrics.peakViews, locale)})
                </span>
              </div>

              <div className="h-[190px] w-full min-w-[220px]">
                <ResponsiveContainer width="100%" height="100%" minWidth={220} minHeight={170}>
                  <BarChart
                    data={hourlyMetrics.points}
                    margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--color-border)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
                      tickLine={false}
                      axisLine={{ stroke: 'var(--color-border)' }}
                      interval={3}
                    />
                    <YAxis
                      tick={{ fill: 'var(--color-muted)', fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--color-bg)', opacity: 0.6 }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const item = payload[0].payload as (typeof hourlyMetrics.points)[number];
                        return (
                          <div className="p-2 rounded-[var(--radius-sm)] border border-border bg-bg text-xs font-mono">
                            {String(item.hour).padStart(2, '0')}:00 UTC+6 —{' '}
                            <strong>{formatLocaleNumber(item.views, locale)}</strong>{' '}
                            {bn ? 'ভিউ' : 'views'}
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="views"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={!prefersReduced}
                    >
                      {hourlyMetrics.points.map((pt) => (
                        <Cell
                          key={pt.hour}
                          fill={
                            pt.hour === hourlyMetrics.peakHour && pt.views > 0
                              ? 'var(--color-success)'
                              : 'var(--color-ink)'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-12 gap-1 pt-1">
                {hourlyMetrics.points.map((pt) => (
                  <div
                    key={pt.hour}
                    title={`${String(pt.hour).padStart(2, '0')}:00 — ${pt.views} views`}
                    className="h-2.5 rounded-[var(--radius-sm)] border border-border/50 bg-ink"
                    style={{ opacity: pt.intensity }}
                  />
                ))}
              </div>
            </Card>

            {/* Traffic Sources */}
            <Card surface="surface" padding="md" className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-ink">{t('sources', locale)}</h3>
                </div>
                <span className="font-mono text-[11px] text-muted tabular-nums">
                  {formatLocaleNumber(data.topSources.length, locale)}
                </span>
              </div>

              {data.topSources.length === 0 ? (
                <p className="text-xs text-muted py-5 text-center">{t('empty', locale)}</p>
              ) : (
                <div className="space-y-2">
                  {data.topSources.slice(0, 8).map((s) => {
                    const pct = Math.round((s.sessions / totalSourceSessions) * 100);
                    return (
                      <div key={s.source} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-ink">{s.source}</span>
                          <span className="font-mono tabular-nums text-muted shrink-0">
                            {formatLocaleNumber(s.sessions, locale)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-[var(--radius-sm)] bg-bg overflow-hidden">
                          <div className="h-full bg-info" style={{ width: `${Math.max(3, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* Devices Breakdown */}
            <Card surface="surface" padding="md" className="lg:col-span-6 space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-ink shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-ink">{t('devices', locale)}</h3>
                </div>
                <span className="font-mono text-[11px] text-muted tabular-nums">
                  {formatLocaleNumber(totalDeviceSessions === 1 && data.devices.length === 0 ? 0 : data.devices.reduce((sum, d) => sum + d.sessions, 0), locale)}{' '}
                  {t('sessions', locale)}
                </span>
              </div>

              {data.devices.length === 0 ? (
                <p className="text-xs text-muted py-5 text-center">{t('empty', locale)}</p>
              ) : (
                <div className="space-y-2.5">
                  {data.devices.map((d) => {
                    const pct = Math.round((d.sessions / totalDeviceSessions) * 100);
                    const normalized = d.device.toLowerCase();
                    const DeviceIcon = normalized.includes('mobile')
                      ? Smartphone
                      : normalized.includes('tablet')
                        ? Tablet
                        : Monitor;
                    return (
                      <div
                        key={d.device}
                        className="p-2.5 rounded-[var(--radius-md)] border border-border bg-bg space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 capitalize font-semibold text-ink">
                            <DeviceIcon className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                            {d.device}
                          </span>
                          <span className="font-mono tabular-nums text-muted">
                            {formatLocaleNumber(d.sessions, locale)} {bn ? 'সেশন' : 'sessions'} ·{' '}
                            <strong className="text-ink">{pct}%</strong>
                          </span>
                        </div>
                        <div className="h-1.5 rounded-[var(--radius-sm)] bg-surface overflow-hidden">
                          <div className="h-full bg-ink" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* ============================================================
              ONE SCREEN: live visitors, per-product interest, geography,
              journeys and connectivity all live inside this dashboard.
             ============================================================ */}
          <div className="pt-2 border-t border-border">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-ink">
                {bn ? 'এখন কারা দেখছে — বিস্তারিত' : 'Who is here — in detail'}
              </h3>
              <span className="text-[11px] text-muted">
                {bn
                  ? 'নাম/ফোন ছাড়া; আইপি শুধু হ্যাশড কোড'
                  : 'No names or phones; the IP is a hashed code only'}
              </span>
            </div>
            <VisitorVisibilityPanel
              locale={locale}
              isSuperAdmin={isSuperAdmin}
              products={products}
              rangeDays={rangeDays}
              onRangeDaysChange={setRangeDays}
              embedded
            />
          </div>
        </>
      )}
    </div>
  );
}
